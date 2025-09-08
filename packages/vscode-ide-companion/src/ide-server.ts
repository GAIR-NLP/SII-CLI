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
import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import { Server as HTTPServer } from 'node:http';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { EnhancedFileWatcherManager } from './features/file-watcher/enhanced-file-watcher-manager.js';
import { OperationDeduplicator } from './features/file-watcher/operation-deduplicator.js';
import {
  SIIEnhancedFileChange,
  SIIFileChangeNotification,
  SIIFileChangeRequest,
  SIIFileChangeResponse
} from './features/file-watcher/sii-cli-types.js';
import { ChangeSource, FileChangeType } from './features/file-watcher/types.js';
import { RecentFilesManager } from './recent-files-manager.js';
import { VSCodeDiffService } from './services/vscode-diff-service.js';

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

// 工具调用事件类型定义（本地定义，对应core包中的ToolCallNotificationEvent）
interface ToolCallEvent {
  callId: string;
  sessionId?: string;
  toolName: string;
  status: 'started' | 'awaiting_approval' | 'approved' | 'cancelled' | 'executing' | 'completed' | 'failed';
  timestamp: number;
  parameters?: Record<string, any>;
  result?: any;
  error?: string;
  durationMs?: number;
  metadata?: Record<string, any>;
}

const MCP_SESSION_ID_HEADER = 'mcp-session-id';
const IDE_SERVER_PORT_ENV_VAR = 'GEMINI_CLI_IDE_SERVER_PORT';
const MAX_SELECTED_TEXT_LENGTH = 16384; // 16 KiB limit

// 安全端口范围：30000-39999
const PORT_RANGE_START = 30000;
const PORT_RANGE_END = 39999;

// 🔧 新增：Operation实体定义，按照GPT-5的设计
interface OperationRecord {
  operationId: string;
  callId?: string;
  sessionId?: string;
  filePath: string;
  beforeHash: string;
  afterHash: string;
  beforeContent?: string;
  afterContent?: string;
  status: 'previewed' | 'approved' | 'applied' | 'cancelled';
  timestamps: {
    proposedAt: number;
    approvedAt?: number;
    appliedAt?: number;
  };
}

/**
 * 检测指定端口是否可用
 */
function isPortAvailable(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    
    server.listen(port, () => {
      server.once('close', () => resolve(true));
      server.close();
    });
    
    server.on('error', () => resolve(false));
  });
}

/**
 * 在指定范围内查找可用端口
 */
async function findAvailablePort(startPort = PORT_RANGE_START, endPort = PORT_RANGE_END): Promise<number> {
  for (let port = startPort; port <= endPort; port++) {
    if (await isPortAvailable(port)) {
      return port;
    }
  }
  throw new Error(`No available port found in range ${startPort}-${endPort}`);
}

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
  public fileWatcherManager: EnhancedFileWatcherManager | undefined;

  // 公开文件变化事件供其他组件监听
  readonly onSIIFileChange = this.fileChangeEmitter.event;

  // 幂等性控制：基于内容哈希的可靠去重机制
  private operationDeduplicator: OperationDeduplicator;

  // 旧的操作ID机制（保留用于兼容性）
  private processedOperations = new Set<string>();
  
  // 🔧 新增：OperationRegistry，按照GPT-5设计的核心存储
  private operationRegistry = new Map<string, OperationRecord>();
  
  // 🔧 新增：pending操作映射，用于哈希匹配兜底
  private pendingOperations = new Map<string, { filePath: string; afterHash: string }>();

  // 移除复杂的去重机制，通过统一事件源解决重复问题

  constructor(log: (message: string) => void) {
    this.log = log;
    this.operationDeduplicator = new OperationDeduplicator(log);
  }

  // 移除复杂的去重方法，通过统一事件源解决重复问题

  /**
   * 获取当前IDE服务器端口
   */
  getPort(): number | undefined {
    if (this.server) {
      const address = this.server.address();
      if (address && typeof address !== 'string') {
        return address.port;
      }
    }
    
    // 如果服务器未运行，尝试从文件读取
    try {
      const portFile = path.join(vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd(), '.sii', 'ide-port');
      if (fs.existsSync(portFile)) {
        const portStr = fs.readFileSync(portFile, 'utf8').trim();
        const port = parseInt(portStr, 10);
        if (!isNaN(port)) {
          return port;
        }
      }
    } catch (error) {
      this.log(`Failed to read port from file: ${error}`);
    }
    
    return undefined;
  }

  async start(context: vscode.ExtensionContext, diffService?: VSCodeDiffService) {
    this.context = context;
    this.diffService = diffService;

    // 清理可能存在的旧端口文件
    try {
      const portFile = path.join(vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd(), '.sii', 'ide-port');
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
        // 拦截MCP通知 - 检查是否是文件变化通知或工具调用通知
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

              // 🔧 Linus式修复：MCP拦截只收集数据，不发射事件
              // 数据会通过SII通知统一处理，避免重复事件
              this.log(`[MCP-INTERCEPT] Data collected, will be processed via SII notification: ${fileChangeEvent.filePath}`);

              // 🔧 调试：检查原始内容数据
              this.log(`[MCP-INTERCEPT] Original content available: ${!!fileChangeEvent.originalContent} (${fileChangeEvent.originalContent?.length || 0} chars)`);
              this.log(`[MCP-INTERCEPT] New content available: ${!!fileChangeEvent.newContent} (${fileChangeEvent.newContent?.length || 0} chars)`);
              this.log(`[MCP-INTERCEPT] Original content value: ${JSON.stringify(fileChangeEvent.originalContent?.substring(0, 100) || 'undefined')}`);
              this.log(`[MCP-INTERCEPT] New content value: ${JSON.stringify(fileChangeEvent.newContent?.substring(0, 100) || 'undefined')}`);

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
                  // 🔧 修复：正确处理新文件创建（originalContent可能是空字符串）
                  diff: (fileChangeEvent.originalContent !== undefined && fileChangeEvent.newContent !== undefined) ? {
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
              // 🔧 调试：检查转换后的SII通知
              const diffCreated = siiNotification.changes[0].diff !== undefined;
              this.log(`[MCP-INTERCEPT] SII notification diff created: ${diffCreated}`);
              if (diffCreated) {
                this.log(`[MCP-INTERCEPT] SII diff before: ${!!siiNotification.changes[0].diff?.before} (${siiNotification.changes[0].diff?.before?.length || 0} chars)`);
                this.log(`[MCP-INTERCEPT] SII diff after: ${!!siiNotification.changes[0].diff?.after} (${siiNotification.changes[0].diff?.after?.length || 0} chars)`);
              }
              this.handleSIIFileChangeNotification(siiNotification);
            }
            
          } catch (error) {
            this.log(`[MCP-INTERCEPT] Error processing intercepted notification: ${error}`);
          }
        }

        // 🔧 处理工具调用通知
        if (req.body && req.body.method === 'ide/toolCalled') {
          this.log(`[MCP-INTERCEPT] Intercepted tool call notification: ${JSON.stringify(req.body.params)}`);
          
          try {
            const toolCallEvent: ToolCallEvent = req.body.params;
            
            // 发送工具调用事件给增强文件监视器
            if (this.fileWatcherManager) {
              await this.fileWatcherManager.handleToolCallEvent(toolCallEvent);
            }
            
            this.log(`[MCP-INTERCEPT] Successfully processed tool call event: ${toolCallEvent.callId} (${toolCallEvent.status})`);
          } catch (error) {
            this.log(`[MCP-INTERCEPT] Error processing tool call notification: ${error}`);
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
        const { filePath, originalContent, newContent, operation, title, operationId, callId } = req.body;

        if (!this.diffService) {
          res.status(500).json({
            success: false,
            error: 'Diff service not initialized'
          });
          return;
        }

        this.log(`[DIFF] Showing diff for ${operation} operation on: ${filePath} (operationId: ${operationId || 'none'}, callId: ${callId || 'none'})`);

        // 🔧 关键修复：建立operationId映射，按照GPT-5的设计
        if (operationId) {
          const afterHash = createHash('sha256').update(newContent || '').digest('hex');
          const beforeHash = createHash('sha256').update(originalContent || '').digest('hex');
          
          const operationRecord: OperationRecord = {
            operationId,
            callId,
            sessionId: undefined, // 将在后续通过callId查找
            filePath,
            beforeHash,
            afterHash,
            beforeContent: originalContent,
            afterContent: newContent,
            status: 'previewed',
            timestamps: {
              proposedAt: Date.now()
            }
          };
          
          this.operationRegistry.set(operationId, operationRecord);
          this.log(`[OPERATION-REGISTRY] Registered operation: ${operationId} → callId: ${callId || 'none'}, filePath: ${filePath}`);
          
          // 如果没有callId，建立基于哈希的兜底映射
          if (!callId) {
            this.pendingOperations.set(`${filePath}:${afterHash}`, { filePath, afterHash });
            this.log(`[OPERATION-REGISTRY] Added pending hash mapping: ${filePath}:${afterHash}`);
          }
        }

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

          // 🔧 Linus式修复：直接发射事件，不通过SII通知处理
          // 避免重复处理导致的双重命令创建
          const tempSessionId = `cli-diff-session-${Date.now()}`;

          const enhancedChange: SIIEnhancedFileChange = {
            base: {
              filePath: filePath,
              changeType: operation === 'create' ? FileChangeType.CREATED : operation === 'modify' ? FileChangeType.MODIFIED : FileChangeType.DELETED,
              timestamp: Date.now(),
              source: ChangeSource.SII_CLI
            },
            siiContext: {
              sessionId: tempSessionId,
              command: `SII CLI ${operation} operation`,
              operation: operation === 'create' ? 'WriteFile' : operation === 'modify' ? 'EditFile' : 'DeleteFile',
              diff: (originalContent !== undefined && newContent !== undefined) ? {
                before: originalContent,
                after: newContent
              } : undefined,
              reason: `SII CLI ${operation} operation via diff API`,
              // 🔧 关键添加：传递operationId和callId到siiContext
              operationId,
              callId
            }
          };

          this.log(`[DIFF-API] 📨 Firing enhanced file change event for: ${filePath}`);
          this.fileChangeEmitter.fire(enhancedChange);
          this.log(`[DIFF-API] ✅ Event fired directly, avoiding duplicate processing`);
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

    // 🔧 新增：CLI命令记录端点
    app.post('/api/command/record', (req: Request, res: Response) => {
      try {
        const commandData = req.body;
        this.log(`[COMMAND] CLI command record notification received:`);
        this.log(`   - Command: ${commandData.command}`);
        this.log(`   - Operation Type: ${commandData.operationType}`);
        this.log(`   - Session ID: ${commandData.sessionId || 'none'}`);

        // 通知文件监控器记录命令
        this.handleCliCommandRecord(commandData);

        res.json({
          success: true,
          message: 'Command record notification processed successfully',
          commandId: commandData.commandId || `cmd-${Date.now()}`
        });
        this.log(`[COMMAND] ✅ Command record processed: ${commandData.command}`);
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';
        this.log(`[COMMAND] ❌ Command record failed: ${errorMessage}`);
        res.status(500).json({
          success: false,
          message: errorMessage
        });
      }
    });

    // CLI会话管理端点
    app.post('/api/session/start', (req: Request, res: Response) => {
      try {
        const sessionData = req.body;
        this.log(`[SESSION] CLI session start notification received:`);
        this.log(`   - Session ID: ${sessionData.sessionId}`);
        this.log(`   - Working Directory: ${sessionData.workingDirectory}`);
        this.log(`   - Session Type: ${sessionData.sessionType || 'terminal'}`);

        // 通知SessionManager创建会话
        this.handleCliSessionStart(sessionData);

        res.json({
          success: true,
          message: 'Session start notification processed successfully',
          sessionId: sessionData.sessionId
        });
        this.log(`[SESSION] ✅ Session start processed: ${sessionData.sessionId}`);
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';
        this.log(`[SESSION] ❌ Session start failed: ${errorMessage}`);
        res.status(500).json({
          success: false,
          message: errorMessage
        });
      }
    });

    app.post('/api/session/end', (req: Request, res: Response) => {
      try {
        const sessionData = req.body;
        this.log(`[SESSION] CLI session end notification received:`);
        this.log(`   - Session ID: ${sessionData.sessionId}`);
        this.log(`   - Exit Code: ${sessionData.exitCode || 0}`);

        // 通知SessionManager结束会话
        this.handleCliSessionEnd(sessionData);

        res.json({
          success: true,
          message: 'Session end notification processed successfully',
          sessionId: sessionData.sessionId
        });
        this.log(`[SESSION] ✅ Session end processed: ${sessionData.sessionId}`);
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';
        this.log(`[SESSION] ❌ Session end failed: ${errorMessage}`);
        res.status(500).json({
          success: false,
          message: errorMessage
        });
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

    // 动态查找安全端口范围内的可用端口
    let selectedPort: number;
    try {
      selectedPort = await findAvailablePort();
      this.log(`Found available port: ${selectedPort} in safe range ${PORT_RANGE_START}-${PORT_RANGE_END}`);
    } catch (error) {
      this.log(`Failed to find available port in safe range: ${error}`);
      this.log('Falling back to system-assigned port (0)');
      selectedPort = 0; // 系统自动分配
    }

    this.server = app.listen(selectedPort, () => {
      const address = (this.server as HTTPServer).address();
      if (address && typeof address !== 'string') {
        const actualPort = address.port;

        // 只写入端口信息到.sii目录（CLI工具读取）
        try {
          const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
          const siiDir = path.join(workspaceRoot, '.sii');
          const portFile = path.join(siiDir, 'ide-port');
          
          // 确保.sii目录存在
          if (!fs.existsSync(siiDir)) {
            fs.mkdirSync(siiDir, { recursive: true });
          }
          
          fs.writeFileSync(portFile, actualPort.toString(), 'utf8');
          this.log(`✅ IDE server listening on port ${actualPort}, written to ${portFile}`);
          
          // 如果使用了安全端口范围，记录成功信息
          if (actualPort >= PORT_RANGE_START && actualPort <= PORT_RANGE_END) {
            this.log(`🔒 Using safe port range: ${actualPort}`);
          }
        } catch (error) {
          this.log(`Failed to write port file: ${error}`);
        }
      }
    });
  }

  /**
   * 处理CLI会话启动通知
   */
  private handleCliSessionStart(sessionData: any): void {
    this.log(`[SESSION] Processing CLI session start: ${sessionData.sessionId}`);

    // 发射会话启动事件给文件监控器
    this.fileChangeEmitter.fire({
      type: 'cli-session-start',
      sessionId: sessionData.sessionId,
      workingDirectory: sessionData.workingDirectory,
      sessionType: sessionData.sessionType || 'terminal',
      timestamp: Date.now()
    } as any);
  }

  /**
   * 处理CLI会话结束通知
   */
  private handleCliSessionEnd(sessionData: any): void {
    this.log(`[SESSION] Processing CLI session end: ${sessionData.sessionId}`);

    // 发射会话结束事件给文件监控器
    this.fileChangeEmitter.fire({
      type: 'cli-session-end',
      sessionId: sessionData.sessionId,
      exitCode: sessionData.exitCode || 0,
      timestamp: Date.now()
    } as any);
  }

  /**
   * 🔧 新增：处理CLI命令记录通知
   */
  private handleCliCommandRecord(commandData: any): void {
    this.log(`[COMMAND] Processing CLI command record: ${commandData.command}`);

    // 发射命令记录事件给文件监控器
    this.fileChangeEmitter.fire({
      type: 'cli-command-record',
      sessionId: commandData.sessionId,
      command: commandData.command,
      operationType: commandData.operationType,
      output: commandData.output,
      status: commandData.status || 'success',
      timestamp: Date.now(),
      workingDirectory: commandData.workingDirectory
    } as any);
  }

  /**
   * 处理来自SII CLI的文件变化通知
   */
  private handleSIIFileChangeNotification(notification: SIIFileChangeNotification): void {
    this.log(`🔥 Received SII CLI file change notification:`);
    this.log(`   - Session: ${notification.sessionId}`);
    this.log(`   - Status: ${notification.status}`);
    this.log(`   - Command: ${notification.command.full}`);
    this.log(`   - Operation: ${notification.command.operation}`);
    this.log(`   - Changes: ${notification.changes.length}`);
    
    // 转换为增强的文件变化事件并发射
    for (let i = 0; i < notification.changes.length; i++) {
      const change = notification.changes[i];
      this.log(`   - Change ${i + 1}: ${change.filePath} (${change.type})`);

      // 🔧 Linus式修复：SII通知是权威事件源，不需要去重
      // 如果有重复，说明其他路径有问题，应该修复其他路径而不是在这里去重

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
      this.log(`📨 Firing enhanced file change event for: ${change.filePath}`);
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
      const portFile = path.join(vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd(), '.sii', 'ide-port');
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
