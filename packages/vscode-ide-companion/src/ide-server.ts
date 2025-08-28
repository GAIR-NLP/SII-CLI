/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {
  isInitializeRequest,
  type JSONRPCNotification,
} from '@modelcontextprotocol/sdk/types.js';
import express, { Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import { Server as HTTPServer } from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  SIIEnhancedFileChange,
  SIIFileChangeNotification,
  SIIFileChangeRequest,
  SIIFileChangeResponse
} from './features/file-watcher/sii-cli-types.js';
import { ChangeSource } from './features/file-watcher/types.js';
import { RecentFilesManager } from './recent-files-manager.js';
import { VSCodeDiffService } from './services/vscode-diff-service.js';
import { OperationDeduplicator } from './features/file-watcher/operation-deduplicator.js';

// 文件变化事件类型定义
interface FileChangeEvent {
  filePath: string;
  changeType: 'created' | 'modified' | 'deleted';
  source: 'sii-cli' | 'user' | 'external';
  timestamp: number;
  toolName?: string;
  diff?: string;
  originalContent?: string;
  newContent?: string;
  metadata?: Record<string, any>;
}

const MCP_SESSION_ID_HEADER = 'mcp-session-id';
const IDE_SERVER_PORT_ENV_VAR = 'GEMINI_CLI_IDE_SERVER_PORT';
const MAX_SELECTED_TEXT_LENGTH = 16384; // 16 KiB limit

function sendOpenFilesChangedNotification(
  transport: StreamableHTTPServerTransport,
  log: (message: string) => void,
  recentFilesManager: RecentFilesManager,
) {
  const editor = vscode.window.activeTextEditor;
  const filePath =
    editor && editor.document.uri.scheme === 'file'
      ? editor.document.uri.fsPath
      : '';
  const selection = editor?.selection;
  const cursor = selection
    ? {
        // This value is a zero-based index, but the vscode IDE is one-based.
        line: selection.active.line + 1,
        character: selection.active.character,
      }
    : undefined;
  let selectedText = editor?.document.getText(selection) ?? undefined;
  if (selectedText && selectedText.length > MAX_SELECTED_TEXT_LENGTH) {
    selectedText =
      selectedText.substring(0, MAX_SELECTED_TEXT_LENGTH) + '... [TRUNCATED]';
  }
  const notification: JSONRPCNotification = {
    jsonrpc: '2.0',
    method: 'ide/openFilesChanged',
    params: {
      activeFile: filePath,
      recentOpenFiles: recentFilesManager.recentFiles.filter(
        (file) => file.filePath !== filePath,
      ),
      cursor,
      selectedText,
    },
  };
  log(
    `Sending active file changed notification: ${JSON.stringify(
      notification,
      null,
      2,
    )}`,
  );
  transport.send(notification);
}

export class IDEServer {
  private server: HTTPServer | undefined;
  private context: vscode.ExtensionContext | undefined;
  private log: (message: string) => void;
  private fileChangeEmitter: vscode.EventEmitter<SIIEnhancedFileChange> = new vscode.EventEmitter();
  private diffService: VSCodeDiffService | undefined;

  // 公开文件变化事件供其他组件监听
  readonly onSIIFileChange = this.fileChangeEmitter.event;

  // 幂等性控制：基于内容哈希的可靠去重机制
  private operationDeduplicator: OperationDeduplicator;

  // 旧的操作ID机制（保留用于兼容性）
  private processedOperations = new Set<string>();

  constructor(log: (message: string) => void) {
    this.log = log;
    this.operationDeduplicator = new OperationDeduplicator(log);
  }

  async start(context: vscode.ExtensionContext, diffService?: VSCodeDiffService) {
    this.context = context;
    this.diffService = diffService;

    // 清理可能存在的旧端口文件
    try {
      const portFile = path.join(os.tmpdir(), 'sii-cli-ide-port');
      if (fs.existsSync(portFile)) {
        fs.unlinkSync(portFile);
        this.log(`Cleaned up old port file: ${portFile}`);
      }
    } catch (error) {
      this.log(`Failed to clean up old port file: ${error}`);
    }
    const transports: { [sessionId: string]: StreamableHTTPServerTransport } =
      {};
    const sessionsWithInitialNotification = new Set<string>();

    const app = express();
    app.use(express.json());
    const mcpServer = createMcpServer();

    const recentFilesManager = new RecentFilesManager(context);
    const onDidChangeSubscription = recentFilesManager.onDidChange(() => {
      for (const transport of Object.values(transports)) {
        sendOpenFilesChangedNotification(
          transport,
          this.log.bind(this),
          recentFilesManager,
        );
      }
    });
    context.subscriptions.push(onDidChangeSubscription);

    app.post('/mcp', async (req: Request, res: Response) => {
      const sessionId = req.headers[MCP_SESSION_ID_HEADER] as
        | string
        | undefined;
      let transport: StreamableHTTPServerTransport;

      if (sessionId && transports[sessionId]) {
        transport = transports[sessionId];
      } else if (!sessionId && isInitializeRequest(req.body)) {
        transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          onsessioninitialized: (newSessionId) => {
            this.log(`New session initialized: ${newSessionId}`);
            transports[newSessionId] = transport;
          },
        });

        const keepAlive = setInterval(() => {
          try {
            transport.send({ jsonrpc: '2.0', method: 'ping' });
          } catch (e) {
            this.log(
              'Failed to send keep-alive ping, cleaning up interval.' + e,
            );
            clearInterval(keepAlive);
          }
        }, 60000); // 60 sec

        transport.onclose = () => {
          clearInterval(keepAlive);
          if (transport.sessionId) {
            this.log(`Session closed: ${transport.sessionId}`);
            sessionsWithInitialNotification.delete(transport.sessionId);
            delete transports[transport.sessionId];
          }
        };
        mcpServer.connect(transport);
      } else {
        this.log(
          'Bad Request: No valid session ID provided for non-initialize request.',
        );
        res.status(400).json({
          jsonrpc: '2.0',
          error: {
            code: -128000,
            message:
              'Bad Request: No valid session ID provided for non-initialize request.',
          },
          id: null,
        });
        return;
      }

      try {
        // 拦截MCP通知 - 检查是否是文件变化通知
        if (req.body && req.body.method === 'ide/fileChanged') {
          this.log(`[MCP-INTERCEPT] Intercepted file change notification: ${JSON.stringify(req.body.params)}`);
          
          try {
            // 转换为SII格式并处理
            const fileChangeEvent = req.body.params;

            // 使用新的去重机制检查重复操作
            const operationContext = {
              filePath: fileChangeEvent.filePath,
              operationType: fileChangeEvent.changeType,
              originalContent: fileChangeEvent.originalContent,
              newContent: fileChangeEvent.newContent,
              source: 'mcp' as const,
              sessionId: `mcp-session-${Date.now()}`,
              toolName: fileChangeEvent.toolName
            };

            const deduplicationResult = this.operationDeduplicator.processOperation(operationContext);

            if (deduplicationResult.isDuplicate) {
              this.log(`[MCP-INTERCEPT] Skipping duplicate MCP operation for file: ${fileChangeEvent.filePath}`);
              // 重复操作，直接跳过，不进行后续处理
            } else {
              this.log(`[MCP-INTERCEPT] Processing new MCP operation (${deduplicationResult.operationKey}) for file: ${fileChangeEvent.filePath}`);

              const siiNotification: SIIFileChangeNotification = {
                type: 'sii-cli-file-change',
                sessionId: operationContext.sessionId!,
                timestamp: fileChangeEvent.timestamp || Date.now(),
                status: 'complete',
                command: {
                  full: fileChangeEvent.toolName || 'Unknown tool',
                  operation: fileChangeEvent.toolName || 'FileOperation',
                  workingDirectory: process.cwd()
                },
                changes: [{
                  filePath: fileChangeEvent.filePath,
                  relativePath: fileChangeEvent.filePath.replace(process.cwd(), '').slice(1),
                  type: fileChangeEvent.changeType as any,
                  reason: 'SII CLI operation via MCP',
                  diff: fileChangeEvent.originalContent && fileChangeEvent.newContent ? {
                    before: fileChangeEvent.originalContent,
                    after: fileChangeEvent.newContent,
                    unified: fileChangeEvent.diff
                  } : undefined,
                  stats: fileChangeEvent.metadata ? {
                    size: fileChangeEvent.metadata.lines || 0,
                    modifiedTime: fileChangeEvent.timestamp || Date.now()
                  } : undefined
                }]
              };

              this.log(`[MCP-INTERCEPT] Converting to SII notification format for file: ${fileChangeEvent.filePath}`);
              this.handleSIIFileChangeNotification(siiNotification);
            }
            
          } catch (error) {
            this.log(`[MCP-INTERCEPT] Error processing intercepted notification: ${error}`);
          }
        }
        
        await transport.handleRequest(req, res, req.body);
      } catch (error) {
        const errorMessage =
          error instanceof Error ? error.message : 'Unknown error';
        this.log(`Error handling MCP request: ${errorMessage}`);
        if (!res.headersSent) {
          res.status(500).json({
            jsonrpc: '2.0' as const,
            error: {
              code: -32603,
              message: 'Internal server error',
            },
            id: null,
          });
        }
      }
    });

    const handleSessionRequest = async (req: Request, res: Response) => {
      const sessionId = req.headers[MCP_SESSION_ID_HEADER] as
        | string
        | undefined;
      if (!sessionId || !transports[sessionId]) {
        this.log('Invalid or missing session ID');
        res.status(400).send('Invalid or missing session ID');
        return;
      }

      const transport = transports[sessionId];
      try {
        await transport.handleRequest(req, res);
      } catch (error) {
        const errorMessage =
          error instanceof Error ? error.message : 'Unknown error';
        this.log(`Error handling session request: ${errorMessage}`);
        if (!res.headersSent) {
          res.status(400).send('Bad Request');
        }
      }

      if (!sessionsWithInitialNotification.has(sessionId)) {
        sendOpenFilesChangedNotification(
          transport,
          this.log.bind(this),
          recentFilesManager,
        );
        sessionsWithInitialNotification.add(sessionId);
      }
    };

    app.get('/mcp', handleSessionRequest);

    // SII CLI文件变化通知端点 - 增强调试
    app.post('/api/file-changes', (req: Request, res: Response) => {
      this.log(`[SII-CLI] Received file change request: ${JSON.stringify({
        headers: req.headers,
        bodySize: JSON.stringify(req.body).length,
        timestamp: new Date().toISOString()
      })}`);
      
      try {
        if (!req.body) {
          throw new Error('Request body is empty');
        }
        
        const request: SIIFileChangeRequest = req.body;
        
        if (!request.notification) {
          throw new Error('Missing notification in request body');
        }
        
        this.log(`[SII-CLI] Processing notification: session=${request.notification.sessionId}, changes=${request.notification.changes?.length || 0}`);
        
        // 检查每个文件变更是否是重复操作
        const filteredChanges = request.notification.changes.filter(change => {
          const operationContext = {
            filePath: change.filePath,
            operationType: change.type,
            originalContent: change.diff?.before,
            newContent: change.diff?.after,
            source: 'sii-cli' as const,
            sessionId: request.notification.sessionId
          };

          const deduplicationResult = this.operationDeduplicator.processOperation(operationContext);
          
          if (deduplicationResult.isDuplicate) {
            this.log(`[SII-CLI] Skipping duplicate file change: ${change.filePath} (${change.type})`);
            return false;
          } else {
            this.log(`[SII-CLI] Processing new file change (${deduplicationResult.operationKey}): ${change.filePath} (${change.type})`);
            return true;
          }
        });

        // 只处理非重复的变更
        if (filteredChanges.length > 0) {
          const filteredNotification: SIIFileChangeNotification = {
            ...request.notification,
            changes: filteredChanges
          };
          this.handleSIIFileChangeNotification(filteredNotification);
        } else {
          this.log(`[SII-CLI] All file changes were duplicates, skipping notification processing`);
        }
        
        const response: SIIFileChangeResponse = {
          success: true,
          message: 'File changes processed successfully',
          processedChanges: filteredChanges.length
        };
        
        res.json(response);
        this.log(`[SII-CLI] ✅ Successfully processed ${filteredChanges.length}/${request.notification.changes?.length || 0} file changes`);
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';
        this.log(`[SII-CLI] ❌ Error processing file changes: ${errorMessage}`);
        this.log(`[SII-CLI] Request body: ${JSON.stringify(req.body, null, 2)}`);
        
        const response: SIIFileChangeResponse = {
          success: false,
          message: errorMessage
        };
        
        res.status(400).json(response);
      }
    });

    // Diff显示端点
    app.post('/api/show-diff', async (req: Request, res: Response) => {
      try {
        const { filePath, originalContent, newContent, operation, title, operationId } = req.body;

        if (!this.diffService) {
          res.status(500).json({
            success: false,
            error: 'Diff service not initialized'
          });
          return;
        }

        this.log(`[DIFF] Showing diff for ${operation} operation on: ${filePath} (operationId: ${operationId || 'none'})`);

        // 使用新的去重机制检查重复操作
        const operationContext = {
          filePath: filePath,
          operationType: operation,
          originalContent: originalContent,
          newContent: newContent,
          source: 'diff-api' as const,
          operationId: operationId
        };

        const deduplicationResult = this.operationDeduplicator.processOperation(operationContext);
        
        // 向后兼容：仍然检查旧的operationId机制
        const isAlreadyProcessedOld = operationId && this.processedOperations.has(operationId);

        const isAlreadyProcessed = deduplicationResult.isDuplicate || isAlreadyProcessedOld;

        if (isAlreadyProcessed) {
          this.log(`[DIFF] Operation already processed (${deduplicationResult.isDuplicate ? 'content-based' : 'operationId-based'}), skipping file change recording`);
        }

        // 显示diff
        switch (operation) {
          case 'create':
            await this.diffService.showFileCreation(filePath, newContent || '', { title });
            break;
          case 'modify':
            await this.diffService.showFileDiff(filePath, originalContent, newContent, { title });
            break;
          case 'delete':
            await this.diffService.showFileDeletion(filePath, originalContent, { title });
            break;
          default:
            await this.diffService.showFileDiff(filePath, originalContent, newContent, { title });
        }

        // 只有在操作未被处理过时才记录文件变更
        if (!isAlreadyProcessed) {
          // 标记操作为已处理（保留旧机制用于向后兼容）
          if (operationId) {
            this.processedOperations.add(operationId);
          }

          const siiNotification: SIIFileChangeNotification = {
          type: 'sii-cli-file-change',
          sessionId: `cli-diff-session-${Date.now()}`,
          timestamp: Date.now(),
          status: 'complete',
          command: {
            full: `SII CLI ${operation} operation`,
            operation: operation === 'create' ? 'WriteFile' : operation === 'modify' ? 'EditFile' : 'DeleteFile',
            workingDirectory: process.cwd()
          },
          changes: [{
            filePath: filePath,
            relativePath: filePath.replace(process.cwd(), '').slice(1) || filePath,
            type: operation === 'create' ? 'created' as any : operation === 'modify' ? 'modified' as any : 'deleted' as any,
            reason: `SII CLI ${operation} operation via diff API`,
            diff: originalContent && newContent ? {
              before: originalContent,
              after: newContent
            } : undefined,
            stats: {
              size: newContent?.length || originalContent?.length || 0,
              modifiedTime: Date.now()
            }
          }]
        };

          this.log(`[DIFF] Recording file change to history: ${filePath}`);
          this.handleSIIFileChangeNotification(siiNotification);
          this.log(`[DIFF] Diff displayed and recorded for file: ${filePath}`);
        } else {
          this.log(`[DIFF] Diff displayed (duplicate operation skipped) for file: ${filePath}`);
        }

        res.json({ success: true });
      } catch (error) {
        const errorMsg = error instanceof Error ? error.message : String(error);
        this.log(`[DIFF] Error showing diff: ${errorMsg}`);
        res.status(500).json({ success: false, error: errorMsg });
      }
    });

    // 健康检查端点
    app.get('/health', (_req: Request, res: Response) => {
      res.json({ status: 'healthy', timestamp: new Date().toISOString() });
    });

    // 去重器状态端点
    app.get('/api/deduplication-stats', (_req: Request, res: Response) => {
      try {
        const stats = this.operationDeduplicator.getStats();
        res.json(stats);
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';
        this.log(`[DEDUP-STATS] Error getting deduplication stats: ${errorMessage}`);
        res.status(500).json({ error: errorMessage });
      }
    });

    // SII CLI通信测试端点
    app.post('/api/test-sii-communication', (_req: Request, res: Response) => {
      this.log(`[TEST] SII CLI communication test received`);
      
      // 模拟一个文件变化通知
      const testNotification: SIIFileChangeNotification = {
        type: 'sii-cli-file-change',
        sessionId: 'test-session-' + Date.now(),
        timestamp: Date.now(),
        status: 'complete',
        command: {
          full: 'test command',
          operation: 'WriteFile',
          workingDirectory: process.cwd()
        },
        changes: [{
          filePath: '/test/file.txt',
          relativePath: 'test/file.txt',
          type: 'created' as any,
          reason: 'Test file creation',
          diff: {
            before: '',
            after: 'Test content'
          },
          stats: {
            size: 12,
            modifiedTime: Date.now()
          }
        }]
      };

      try {
        this.handleSIIFileChangeNotification(testNotification);
        res.json({ 
          success: true, 
          message: 'Test notification processed successfully',
          testData: testNotification
        });
        this.log(`[TEST] ✅ Test notification processed successfully`);
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';
        this.log(`[TEST] ❌ Test notification failed: ${errorMessage}`);
        res.status(500).json({
          success: false,
          message: errorMessage
        });
      }
    });

    this.server = app.listen(0, () => {
      const address = (this.server as HTTPServer).address();
      if (address && typeof address !== 'string') {
        const port = address.port;

        // 设置环境变量（用于当前进程）
        context.environmentVariableCollection.replace(
          IDE_SERVER_PORT_ENV_VAR,
          port.toString(),
        );

        // 写入端口信息到临时文件（用于CLI工具读取）
        try {
          const portFile = path.join(os.tmpdir(), 'sii-cli-ide-port');
          fs.writeFileSync(portFile, port.toString(), 'utf8');
          this.log(`IDE server port ${port} written to ${portFile}`);
        } catch (error) {
          this.log(`Failed to write port file: ${error}`);
        }

        this.log(`IDE server listening on port ${port}`);
      }
    });
  }

  /**
   * 处理来自SII CLI的文件变化通知
   */
  private handleSIIFileChangeNotification(notification: SIIFileChangeNotification): void {
    this.log(`Received SII CLI file change notification: session=${notification.sessionId}, status=${notification.status}, changes=${notification.changes.length}`);
    
    // 转换为增强的文件变化事件并发射
    for (const change of notification.changes) {
      const enhancedChange: SIIEnhancedFileChange = {
        base: {
          filePath: change.filePath,
          changeType: change.type,
          timestamp: notification.timestamp,
          source: ChangeSource.SII_CLI
        },
        siiContext: {
          sessionId: notification.sessionId,
          command: notification.command.full,
          operation: notification.command.operation,
          diff: change.diff,
          reason: change.reason
        }
      };
      
      // 发射文件变化事件
      this.fileChangeEmitter.fire(enhancedChange);
    }
    
    // 记录详细信息
    if (notification.status === 'complete') {
      this.log(`SII CLI session ${notification.sessionId} completed with ${notification.changes.length} file changes`);
    } else if (notification.status === 'error' && notification.error) {
      this.log(`SII CLI session ${notification.sessionId} failed: ${notification.error}`);
    }
  }

  async stop(): Promise<void> {
    if (this.server) {
      await new Promise<void>((resolve, reject) => {
        this.server!.close((err?: Error) => {
          if (err) {
            this.log(`Error shutting down IDE server: ${err.message}`);
            return reject(err);
          }
          this.log(`IDE server shut down`);
          resolve();
        });
      });
      this.server = undefined;
    }

    // 清理端口文件
    try {
      const portFile = path.join(os.tmpdir(), 'sii-cli-ide-port');
      if (fs.existsSync(portFile)) {
        fs.unlinkSync(portFile);
        this.log(`Cleaned up port file: ${portFile}`);
      }
    } catch (error) {
      this.log(`Failed to clean up port file: ${error}`);
    }

    if (this.context) {
      this.context.environmentVariableCollection.clear();
    }
    
    // 清理去重器
    if (this.operationDeduplicator) {
      this.operationDeduplicator.dispose();
    }
    
    // 清理事件发射器
    this.fileChangeEmitter.dispose();
  }
}

const createMcpServer = () => {
  const server = new McpServer(
    {
      name: 'gemini-cli-companion-mcp-server',
      version: '1.0.0',
    },
    { capabilities: { logging: {} } },
  );

  return server;
};
