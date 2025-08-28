/**
 * SII CLI 专用文件变化管理器
 * 专注于处理来自SII CLI的文件变化通知，避免通用文件监控的噪音
 */

import * as vscode from 'vscode';
import { FileChangeHistory } from './file-change-history';
import { FileChangesTreeProvider } from './file-changes-tree-provider';
import { DiffDisplayManager } from './diff-display-manager';
import { FileChange, FileChangeType, ChangeSource, IFeature } from './types';

// SII CLI文件变化事件
interface SIIFileChangeEvent {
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

export class SIIFileChangeManager implements IFeature {
  readonly id = 'sii-file-watcher';
  readonly name = 'SII File Watcher';
  readonly description = 'Monitor file changes specifically from SII CLI operations';

  private history: FileChangeHistory;
  private treeProvider: FileChangesTreeProvider;
  private diffManager: DiffDisplayManager;
  private treeView: vscode.TreeView<any>;
  private disposables: vscode.Disposable[] = [];
  private _isActive = false;

  // MCP通信相关
  private mcpTransports = new Map<string, any>();

  constructor(
    private readonly logger: (message: string) => void,
    private readonly context: vscode.ExtensionContext
  ) {
    this.history = new FileChangeHistory();
    this.diffManager = new DiffDisplayManager(this.logger);
    this.treeProvider = new FileChangesTreeProvider(this.history, this.logger);

    // 创建树视图
    this.treeView = vscode.window.createTreeView('siiCliFileChanges', {
      treeDataProvider: this.treeProvider,
      showCollapseAll: true
    });
  }

  get isActive(): boolean {
    return this._isActive;
  }

  async activate(context: vscode.ExtensionContext): Promise<void> {
    if (this._isActive) {
      return;
    }

    this.logger('Activating SII File Change Manager');
    this._isActive = true;

    // 注册命令
    this.registerCommands();

    // 设置上下文变量
    await this.updateContextVariables();

    // 保存disposables到context
    this.disposables.forEach(disposable => context.subscriptions.push(disposable));

    this.logger('SII File Change Manager activated successfully');
  }

  async deactivate(): Promise<void> {
    if (!this._isActive) {
      return;
    }

    this.logger('Deactivating SII File Change Manager');
    this._isActive = false;

    // 清理diff管理器
    await this.diffManager.cleanup();

    // 清理disposables
    this.disposables.forEach(disposable => disposable.dispose());
    this.disposables = [];

    // 清理树视图
    this.treeView.dispose();

    this.logger('SII File Change Manager deactivated');
  }

  /**
   * 处理来自SII CLI的文件变化通知
   */
  handleSIIFileChange(event: SIIFileChangeEvent): void {
    this.logger(`Received SII file change: ${event.changeType} ${event.filePath} by ${event.toolName || 'unknown'}`);

    // 转换为内部格式
    const fileChange: FileChange = {
      filePath: event.filePath,
      changeType: this.mapChangeType(event.changeType),
      timestamp: event.timestamp,
      originalContent: event.originalContent,
      newContent: event.newContent,
      source: this.mapSource(event.source),
      size: event.newContent?.length || event.originalContent?.length || 0
    };

    // 添加到历史记录
    this.history.addChange(fileChange);

    // 刷新树视图
    this.treeProvider.refresh();

    // 更新状态栏
    this.updateStatusBar();

    // 显示通知（可选）
    this.showChangeNotification(fileChange);

    // 自动打开diff（如果配置开启）
    const config = vscode.workspace.getConfiguration('siiCli');
    if (config.get<boolean>('fileWatcher.autoOpenDiff', false)) {
      this.diffManager.showDiff(fileChange);
    }
  }

  /**
   * 注册MCP传输，用于接收SII CLI的通知
   */
  registerMCPTransport(sessionId: string, transport: any): void {
    this.mcpTransports.set(sessionId, transport);
    this.logger(`Registered MCP transport for session: ${sessionId}`);
  }

  /**
   * 注销MCP传输
   */
  unregisterMCPTransport(sessionId: string): void {
    this.mcpTransports.delete(sessionId);
    this.logger(`Unregistered MCP transport for session: ${sessionId}`);
  }

  private mapChangeType(type: string): FileChangeType {
    switch (type) {
      case 'created': return FileChangeType.CREATED;
      case 'modified': return FileChangeType.MODIFIED;
      case 'deleted': return FileChangeType.DELETED;
      default: return FileChangeType.MODIFIED;
    }
  }

  private mapSource(source: string): ChangeSource {
    switch (source) {
      case 'sii-cli': return ChangeSource.SII_CLI;
      case 'user': return ChangeSource.USER;
      case 'external': return ChangeSource.EXTERNAL;
      default: return ChangeSource.EXTERNAL;
    }
  }

  private registerCommands(): void {
    // 显示文件变化
    const showChangesCmd = vscode.commands.registerCommand(
      'sii-cli.fileWatcher.showChanges',
      async () => {
        const changes = this.history.getLatestChanges(20);
        await this.diffManager.showChangeSummary(changes);
      }
    );

    // 清除历史记录
    const clearHistoryCmd = vscode.commands.registerCommand(
      'sii-cli.fileWatcher.clearHistory',
      async () => {
        const result = await vscode.window.showWarningMessage(
          'Are you sure you want to clear all SII CLI file change history?',
          { modal: true },
          'Clear History'
        );
        
        if (result === 'Clear History') {
          this.history.clear();
          this.treeProvider.refresh();
          this.updateStatusBar();
          vscode.window.showInformationMessage('SII CLI file change history cleared');
        }
      }
    );

    // 打开差异视图
    const openDiffCmd = vscode.commands.registerCommand(
      'sii-cli.fileWatcher.openDiff',
      async (item?: any) => {
        if (item && item.fileChange) {
          await this.diffManager.showDiff(item.fileChange);
        } else if (item && item.fileChanges) {
          const latestChange = item.fileChanges[0];
          if (latestChange) {
            await this.diffManager.showDiff(latestChange);
          }
        }
      }
    );

    // 刷新树视图
    const refreshCmd = vscode.commands.registerCommand(
      'sii-cli.fileWatcher.refresh',
      () => {
        this.treeProvider.refresh();
      }
    );

    this.disposables.push(
      showChangesCmd,
      clearHistoryCmd,
      openDiffCmd,
      refreshCmd
    );
  }

  private async updateContextVariables(): Promise<void> {
    await vscode.commands.executeCommand('setContext', 'siiCli.fileWatcher.enabled', true);
    await vscode.commands.executeCommand('setContext', 'siiCli.fileWatcher.active', this._isActive);
  }

  private updateStatusBar(): void {
    const stats = this.history.getStats();
    // 这里可以更新状态栏显示
    this.logger(`SII CLI changes: ${stats.total}`);
  }

  private showChangeNotification(change: FileChange): void {
    const config = vscode.workspace.getConfiguration('siiCli');
    const showNotifications = config.get<boolean>('fileWatcher.showNotifications', true);
    
    if (!showNotifications) {
      return;
    }

    const fileName = change.filePath.split('/').pop() || 'Unknown file';
    const toolName = 'SII CLI';
    const typeText = change.changeType === FileChangeType.CREATED ? 'created' : 
                    change.changeType === FileChangeType.MODIFIED ? 'modified' : 'deleted';
    
    const message = `${toolName} ${typeText}: ${fileName}`;
    
    vscode.window.showInformationMessage(message, 'Show Diff').then(selection => {
      if (selection === 'Show Diff') {
        this.diffManager.showDiff(change);
      }
    });
  }

  // 公共API方法
  public getHistory(): FileChangeHistory {
    return this.history;
  }

  public getDiffManager(): DiffDisplayManager {
    return this.diffManager;
  }

  public getTreeProvider(): FileChangesTreeProvider {
    return this.treeProvider;
  }
}
