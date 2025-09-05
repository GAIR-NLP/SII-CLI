/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import * as vscode from 'vscode';
import { FeatureManager } from './features/feature-manager';
import { EnhancedFileWatcherManager } from './features/file-watcher/enhanced-file-watcher-manager';
import { FileWatcherManager } from './features/file-watcher/file-watcher-manager';
import { IDEServer } from './ide-server';
import { VSCodeDiffService } from './services/vscode-diff-service';
import { createLogger } from './utils/logger';

let ideServer: IDEServer;
let logger: vscode.OutputChannel;
let log: (message: string) => void = () => {};
let featureManager: FeatureManager;
let diffService: VSCodeDiffService;

export async function activate(context: vscode.ExtensionContext) {
  logger = vscode.window.createOutputChannel('SII CLI IDE Companion');
  log = createLogger(context, logger);
  
  // 立即输出到控制台确保我们能看到
  console.log('🚀 SII CLI IDE Companion EXTENSION IS STARTING!!!');
  log('🚀 SII CLI IDE Companion Extension activated - Version 0.1.0');
  
  // 显示一个明显的通知
  vscode.window.showInformationMessage('SII CLI IDE Companion is now active!');

  // 初始化diff服务
  diffService = new VSCodeDiffService(log);
  log('VSCode Diff Service initialized');

  // 初始化功能管理器
  featureManager = new FeatureManager(log, context);
  featureManager.registerFeatureCommands();

  // 启动IDE服务器
  ideServer = new IDEServer(log);
  try {
    await ideServer.start(context, diffService);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log(`Failed to start IDE server: ${message}`);
  }

  // 注册文件监控功能（传递IDE服务器用于SII CLI通信）
  // 检查是否启用新架构 - 默认启用增强架构
  const config = vscode.workspace.getConfiguration('siiCli');
  const useEnhancedArchitecture = config.get<boolean>('experimental.enhancedArchitecture', true);

  log(`Configuration check: useEnhancedArchitecture = ${useEnhancedArchitecture}`);

  let fileWatcherManager;
  if (useEnhancedArchitecture) {
    log('Using Enhanced File Watcher Manager (new architecture)');
    fileWatcherManager = new EnhancedFileWatcherManager(log, context, ideServer);
  } else {
    log('Using Legacy File Watcher Manager (current architecture)');
    fileWatcherManager = new FileWatcherManager(log, context, ideServer);
  }

  // 🔧 关键修复：将fileWatcherManager设置给IDE server以支持工具调用通知
  if (useEnhancedArchitecture && fileWatcherManager) {
    ideServer.fileWatcherManager = fileWatcherManager as EnhancedFileWatcherManager;
    log('✅ Enhanced File Watcher Manager connected to IDE Server for tool call notifications');
  } else {
    log('⚠️ Legacy File Watcher Manager does not support tool call notifications');
  }

  featureManager.registerFeature(fileWatcherManager);

  // 激活所有功能
  try {
    await featureManager.activateAllFeatures();
    log('All features activated successfully');

    // 额外验证：检查关键命令是否已注册
    const commands = await vscode.commands.getCommands();
    const siiCommands = commands.filter(cmd => cmd.startsWith('sii-cli.'));
    log(`Registered SII CLI commands: ${siiCommands.length}`);
    log(`Commands: ${siiCommands.slice(0, 10).join(', ')}${siiCommands.length > 10 ? '...' : ''}`);

    // 特别检查关键命令
    const keyCommands = [
      'sii-cli.sessionFilter.showQuickPick',
      'sii-cli.sessions.createTerminal',
      'sii-cli.sessions.createChat'
    ];

    for (const cmd of keyCommands) {
      if (commands.includes(cmd)) {
        log(`✅ Command registered: ${cmd}`);
      } else {
        log(`❌ Command NOT registered: ${cmd}`);
      }
    }

  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log(`Failed to activate some features: ${message}`);
  }

  // 注册核心命令（只保留不冲突的命令）
  context.subscriptions.push(

    // 测试命令
    vscode.commands.registerCommand('sii-cli.test', () => {
      log('🧪 Test command executed!');
      vscode.window.showInformationMessage('SII CLI test command works!');
    }),

    // 注册diff测试命令
    vscode.commands.registerCommand('sii-cli.test-diff', async () => {
      try {
        const testFilePath = '/tmp/test-diff.txt';
        const originalContent = 'Original content\nLine 2\nLine 3';
        const newContent = 'Modified content\nLine 2 modified\nLine 3\nNew line 4';

        await diffService.showFileDiff(
          testFilePath,
          originalContent,
          newContent,
          { title: 'Test Diff ( Modified)' }
        );

        log('✅ Diff test executed successfully!');
        vscode.window.showInformationMessage('Diff test completed!');
      } catch (error) {
        const errorMsg = error instanceof Error ? error.message : String(error);
        log(`❌ Diff test failed: ${errorMsg}`);
        vscode.window.showErrorMessage(`Diff test failed: ${errorMsg}`);
      }
    }),

    // 注册诊断命令
    vscode.commands.registerCommand('sii-cli.diagnose', async () => {
      try {
        const diagnostics = [];

        // 检查diff服务状态
        if (diffService) {
          diagnostics.push('✅ Diff service initialized');
        } else {
          diagnostics.push('❌ Diff service not initialized');
        }

        // 检查IDE服务器状态
        if (ideServer) {
          diagnostics.push('✅ IDE server initialized');
        } else {
          diagnostics.push('❌ IDE server not initialized');
        }

        // 检查端口文件和环境变量
        const fs = require('fs');
        const os = require('os');
        const path = require('path');
        const portFile = path.join(os.tmpdir(), 'sii-cli-ide-port');

        let portFromFile: string | undefined;
        if (fs.existsSync(portFile)) {
          portFromFile = fs.readFileSync(portFile, 'utf8').trim();
          diagnostics.push(`✅ Port file exists: ${portFromFile}`);
        } else {
          diagnostics.push('❌ Port file not found');
        }

        // 检查端口范围安全性
        if (portFromFile) {
          const port = parseInt(portFromFile, 10);
          if (port >= 30000 && port <= 39999) {
            diagnostics.push('🔒 Using safe port range (30000-39999)');
          } else if (port >= 1024 && port <= 65535) {
            diagnostics.push(`⚠️  Using system-assigned port: ${port} (outside safe range)`);
          } else {
            diagnostics.push(`❌ Invalid port: ${port}`);
          }
        }

        // 检查文档保存监听器配置
        const config = vscode.workspace.getConfiguration('siiCli');
        const disableDocumentSaveWatcher = config.get<boolean>('diff.disableDocumentSaveWatcher', true);
        const disableFileWatcherDiff = config.get<boolean>('diff.disableFileWatcherDiff', true);

        if (disableDocumentSaveWatcher) {
          diagnostics.push('✅ Document save watcher disabled (recommended)');
        } else {
          diagnostics.push('⚠️  Document save watcher enabled (may cause unwanted diff popups)');
        }

        if (disableFileWatcherDiff) {
          diagnostics.push('✅ File watcher diff disabled (recommended)');
        } else {
          diagnostics.push('⚠️  File watcher diff enabled (may conflict with CLI diff)');
        }

        // 测试连通性
        const testPort = portFromFile;
        if (testPort) {
          try {
            const response = await fetch(`http://localhost:${testPort}/health`);
            if (response.ok) {
              diagnostics.push(`✅ Server connectivity test passed (port ${testPort})`);
            } else {
              diagnostics.push(`❌ Server responded with error: ${response.status}`);
            }
          } catch (error) {
            diagnostics.push(`❌ Server connectivity test failed: ${error instanceof Error ? error.message : String(error)}`);
          }
        }

        // 检查去重器状态
        if (ideServer) {
          try {
            const deduplicationStats = await fetch(`http://localhost:${testPort}/api/deduplication-stats`);
            if (deduplicationStats.ok) {
              const stats = await deduplicationStats.json();
              diagnostics.push(`✅ Operation deduplicator active - ${stats.totalOperations} operations tracked`);
              for (const [source, count] of Object.entries(stats.sourceBreakdown)) {
                diagnostics.push(`  └─ ${source}: ${count} operations`);
              }
            } else {
              diagnostics.push(`⚠️  Could not retrieve deduplication stats`);
            }
          } catch (error) {
            diagnostics.push(`⚠️  Deduplication stats check failed: ${error instanceof Error ? error.message : String(error)}`);
          }
        }

        const report = diagnostics.join('\n');
        log(`🔍 Enhanced Diagnostic Report:\n${report}`);

        vscode.window.showInformationMessage(
          'Diagnostic completed. Check output panel for details.',
          'Show Output'
        ).then(selection => {
          if (selection === 'Show Output') {
            logger.show();
          }
        });

      } catch (error) {
        const errorMsg = error instanceof Error ? error.message : String(error);
        log(`❌ Diagnostic failed: ${errorMsg}`);
        vscode.window.showErrorMessage(`Diagnostic failed: ${errorMsg}`);
      }
    }),

    // 注册命令输出查看命令
    vscode.commands.registerCommand('siiCli.showCommandOutput', async (commandId: string) => {
      try {
        if (!fileWatcherManager) {
          vscode.window.showErrorMessage('File watcher manager not available');
          return;
        }

        // 从ActivityStore获取命令数据
        const activityStore = (fileWatcherManager as any).activityStore;
        if (!activityStore) {
          vscode.window.showErrorMessage('Activity store not available');
          return;
        }
        const command = activityStore.getCommand(commandId);
        if (!command) {
          vscode.window.showErrorMessage(`Command not found: ${commandId}`);
          return;
        }

        // 提取信息
        const duration = command.endedAt ? command.endedAt - command.startedAt : 0;
        const rawToolCall = command.metadata.rawToolCall;
        const rawToolResult = command.metadata.rawToolResult;

        // 创建完整的工具调用信息文档
        const sections = [
          `=== COMMAND OVERVIEW ===`,
          `Display Text: ${command.text}`,
          `Status: ${command.status}`,
          `Duration: ${duration}ms`,
          `Started: ${new Date(command.startedAt).toLocaleString()}`,
          command.endedAt ? `Ended: ${new Date(command.endedAt).toLocaleString()}` : '',
          ``
        ];

        if (rawToolCall) {
          sections.push(
            `=== TOOL CALL DETAILS ===`,
            `Tool Name: ${rawToolCall.toolName}`,
            `Call ID: ${rawToolCall.callId}`,
            `Parameters:`,
            JSON.stringify(rawToolCall.parameters, null, 2),
            ``
          );
        }

        if (rawToolResult) {
          sections.push(
            `=== TOOL RESULT ===`,
            `Status: ${rawToolResult.status}`,
            rawToolResult.error ? `Error: ${rawToolResult.error}` : '',
            `Result:`,
            JSON.stringify(rawToolResult.result, null, 2),
            ``
          );
        }

        const outputContent = sections.filter(s => s !== '').join('\n');

        // 创建虚拟文档并显示
        const doc = await vscode.workspace.openTextDocument({
          content: outputContent,
          language: 'json'
        });
        
        await vscode.window.showTextDocument(doc, {
          preview: true,
          viewColumn: vscode.ViewColumn.Beside
        });

        log(`✅ Showed command output for: ${commandId}`);
      } catch (error) {
        const errorMsg = error instanceof Error ? error.message : String(error);
        log(`❌ Failed to show command output: ${errorMsg}`);
        vscode.window.showErrorMessage(`Failed to show command output: ${errorMsg}`);
      }
    }),
    
    // 注册原有命令（保持向后兼容）
    vscode.commands.registerCommand('sii-cli.runSIICli', () => {
      const siiCmd = 'sii';
      const terminal = vscode.window.createTerminal(`SII CLI`);
      terminal.show();
      terminal.sendText(siiCmd);
    }),
    // 兼容旧命令名
    vscode.commands.registerCommand('gemini-cli.runGeminiCLI', () => {
      const geminiCmd = 'gemini';
      const terminal = vscode.window.createTerminal(`Gemini CLI`);
      terminal.show();
      terminal.sendText(geminiCmd);
    }),
  );

  log('SII CLI IDE Companion extension fully activated');
}

export async function deactivate(): Promise<void> {
  log('Extension deactivated');
  try {
    // 停用所有功能
    if (featureManager) {
      await featureManager.deactivateAllFeatures();
      featureManager.dispose();
      log('All features deactivated');
    }

    // 停止IDE服务器
    if (ideServer) {
      await ideServer.stop();
    }

    // 清理diff服务
    if (diffService) {
      diffService.dispose();
      log('Diff service disposed');
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log(`Failed to stop services during deactivation: ${message}`);
  } finally {
    if (logger) {
      logger.dispose();
    }
  }
}
