/**
 * 文件变化监控管理器 - 统一管理所有文件监控功能
 */

import * as vscode from 'vscode';
import { CategorizedTreeProvider } from './categorized-tree-provider';
import { DiffInteractionManager } from './diff-interaction-manager';
import { EnhancedDiffDisplayManager } from './enhanced-diff-display-manager';
import { EnhancedFileChangeDetector } from './enhanced-file-change-detector';
import { EnhancedTreeProvider } from './enhanced-tree-provider';
import { FileChangeHistory } from './file-change-history';
import { SessionsTreeProvider } from './sessions-tree-provider';
import { SIIEnhancedFileChange } from './sii-cli-types';
import { SmartNotificationManager } from './smart-notification-manager';
import { FileChange, IFeature } from './types';

export class FileWatcherManager implements IFeature {
  readonly id = 'file-watcher';
  readonly name = 'File Watcher';
  readonly description = 'Monitor and visualize file changes made by SII CLI';

  private detector: EnhancedFileChangeDetector;
  private diffManager: EnhancedDiffDisplayManager;
  private diffInteractionManager: DiffInteractionManager;
  private smartNotificationManager: SmartNotificationManager;
  private history: FileChangeHistory;
  private treeProvider: EnhancedTreeProvider;
  private categorizedTreeProvider: CategorizedTreeProvider;
  private sessionsTreeProvider: SessionsTreeProvider;
  private treeView: vscode.TreeView<any>;
  private categorizedTreeView: vscode.TreeView<any>;
  private sessionsTreeView: vscode.TreeView<any>;
  private disposables: vscode.Disposable[] = [];
  private _isActive = false;

  constructor(
    private readonly logger: (message: string) => void,
    private readonly context: vscode.ExtensionContext,
    private readonly ideServer?: { onSIIFileChange: vscode.Event<SIIEnhancedFileChange> }
  ) {
    // 初始化组件
    this.history = new FileChangeHistory();
    this.diffManager = new EnhancedDiffDisplayManager(this.logger);
    this.diffInteractionManager = new DiffInteractionManager(this.logger, this.diffManager);
    this.smartNotificationManager = new SmartNotificationManager(this.logger);
    this.detector = new EnhancedFileChangeDetector(
      () => vscode.workspace.getConfiguration('siiCli'),
      this.logger,
      this.ideServer
    );
    this.treeProvider = new EnhancedTreeProvider(this.history, this.logger);
    this.categorizedTreeProvider = new CategorizedTreeProvider(this.history, this.logger);
    this.sessionsTreeProvider = new SessionsTreeProvider(this.logger);

    // 创建树视图
    this.treeView = vscode.window.createTreeView('siiCliFileChanges', {
      treeDataProvider: this.categorizedTreeProvider,
      showCollapseAll: true
    });

    // 创建会话树视图
    this.sessionsTreeView = vscode.window.createTreeView('siiCliSessions', {
      treeDataProvider: this.sessionsTreeProvider,
      showCollapseAll: true
    });

    // 创建历史树视图（使用原有的增强树提供器）
    this.categorizedTreeView = vscode.window.createTreeView('siiCliCommands', {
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

    this.logger('Activating File Watcher Manager');
    this._isActive = true;

    // 设置文件变化监听
    this.setupFileChangeHandling();

    // 注册命令
    this.registerCommands();

    // 设置上下文变量
    await this.updateContextVariables();

    // 启动文件监控
    const config = vscode.workspace.getConfiguration('siiCli');
    const enabled = config.get<boolean>('fileWatcher.enabled', true);
    this.logger(`File watcher enabled config: ${enabled}`);

    // 如果配置为false，但这是首次运行，则重置为true
    if (!enabled) {
      this.logger('File watcher is disabled, checking if this is first run...');
      const hasBeenConfigured = config.inspect('fileWatcher.enabled')?.workspaceValue !== undefined ||
                                config.inspect('fileWatcher.enabled')?.globalValue !== undefined;

      if (!hasBeenConfigured) {
        this.logger('First run detected, enabling file watcher by default');
        await config.update('fileWatcher.enabled', true, vscode.ConfigurationTarget.Workspace);
        this.logger('Starting file detector...');
        try {
          await this.detector.startWatching();
          this.logger('File detector started successfully');
        } catch (error) {
          this.logger(`Error starting file detector: ${error}`);
        }
      } else {
        this.logger('File watcher is explicitly disabled in configuration');
      }
    } else {
      this.logger('Starting file detector...');
      try {
        await this.detector.startWatching();
        this.logger('File detector started successfully');
      } catch (error) {
        this.logger(`Error starting file detector: ${error}`);
      }
    }

    // 保存disposables到context
    this.disposables.forEach(disposable => context.subscriptions.push(disposable));

    this.logger('File Watcher Manager activated successfully');
  }

  async deactivate(): Promise<void> {
    if (!this._isActive) {
      return;
    }

    this.logger('Deactivating File Watcher Manager');
    this._isActive = false;

    // 停止文件监控
    this.detector.stopWatching();

    // 清理diff管理器
    await this.diffManager.cleanup();

    // 清理diff交互管理器
    this.diffInteractionManager.dispose();
    
    // 清理智能通知管理器
    this.smartNotificationManager.dispose();

    // 清理disposables
    this.disposables.forEach(disposable => disposable.dispose());
    this.disposables = [];

    // 清理所有树视图
    this.treeView.dispose();
    this.categorizedTreeView.dispose();
    this.sessionsTreeView.dispose();

    this.logger('File Watcher Manager deactivated');
  }

  private setupFileChangeHandling(): void {
    const fileChangeDisposable = this.detector.onFileChange(change => {
      this.handleFileChange(change);
    });
    this.disposables.push(fileChangeDisposable);

    // 监听增强的文件变化事件（如果可用）
    if (this.detector.onEnhancedFileChange) {
      const enhancedFileChangeDisposable = this.detector.onEnhancedFileChange(change => {
        this.handleEnhancedFileChange(change);
      });
      this.disposables.push(enhancedFileChangeDisposable);
    }

    // 监听配置变化
    const configChangeDisposable = vscode.workspace.onDidChangeConfiguration(event => {
      if (event.affectsConfiguration('siiCli.fileWatcher')) {
        this.handleConfigurationChange();
      }
    });
    this.disposables.push(configChangeDisposable);
  }

  private async handleFileChange(change: FileChange): Promise<void> {
    try {
      // 轻量去重：检查最近一次记录是否与当前变化高度相同，若是则跳过记录
      try {
        const lastChanges = this.history.getLatestChanges(1);
        if (lastChanges && lastChanges.length > 0) {
          const last = lastChanges[0];
          const samePath = last.filePath === change.filePath;
          const sameType = last.changeType === change.changeType;
          const timeDiff = Math.abs(last.timestamp - change.timestamp);
          const sameSource = last.source === change.source;

          // 如果路径、类型、来源都相同且时间差小于1s，则认为是重复记录，跳过
          if (samePath && sameType && sameSource && timeDiff < 1000) {
            this.logger(`Skipping near-duplicate file change for history: ${change.filePath}`);
          } else {
            this.history.addChange(change);
          }
        } else {
          this.history.addChange(change);
        }
      } catch (err) {
        this.logger(`Error during near-duplicate check, falling back to addChange: ${err}`);
        this.history.addChange(change);
      }

      // 刷新所有树视图
      this.treeProvider.refresh();
      this.categorizedTreeProvider.refresh();

      // 更新状态栏
      await this.updateStatusBar();

      // **架构简化**: 完全禁用文件系统监视器的diff功能
      // 只记录文件变化，不显示任何diff窗口
      this.logger(`File change recorded (diff disabled for file system watcher): ${change.filePath}`);

      // 显示通知（如果不是来自增强处理器的重复事件）
      this.showChangeNotification(change);

    } catch (error) {
      this.logger(`Error handling file change: ${error}`);
    }
  }

  private async handleEnhancedFileChange(change: any): Promise<void> {
    try {
      this.logger(`Enhanced file change: ${change.filePath} (${change.changeType}), source: ${change.sourceDetails.type}`);
      
      // 更新树视图的活跃会话信息
      if (this.detector.getActiveSessions) {
        const sessions = this.detector.getActiveSessions();
        this.treeProvider.setActiveSessions(sessions);
        this.sessionsTreeProvider.setActiveSessions(sessions);
      }

      // 刷新所有树视图
      this.treeProvider.refresh();
      this.categorizedTreeProvider.refresh();
      this.sessionsTreeProvider.refresh();

      // **架构简化**: 根据变化源类型决定处理方式
      if (change.sourceDetails.type === 'sii-cli') {
        // **架构简化**: 完全禁用文件监视器的diff功能，包括SII CLI变化
        // 只记录变化，所有diff显示由HTTP API统一处理
        this.logger(`SII CLI change recorded (diff disabled for file watcher): ${change.filePath}`);

        // 显示SII CLI特殊通知
        if (change.sourceDetails.operation) {
          this.showSIICliChangeNotification(change);
        }

      } else {
        // 用户手动修改或其他工具修改: 只记录，不自动弹窗
        this.logger(`Non-SII CLI change (${change.sourceDetails.type}), recording only: ${change.filePath}`);
        // 这里可以显示一个不突兀的状态栏通知
        await this.updateStatusBar();
      }

    } catch (error) {
      this.logger(`Error handling enhanced file change: ${error}`);
    }
  }

  private async handleConfigurationChange(): Promise<void> {
    const config = vscode.workspace.getConfiguration('siiCli');
    
    // 更新历史记录大小限制
    const maxEntries = config.get<number>('fileWatcher.maxHistoryEntries', 100);
    this.history = new FileChangeHistory(maxEntries);

    // 更新树视图显示设置
    const maxDisplayItems = config.get<number>('fileWatcher.maxDisplayItems', 50);
    this.treeProvider.setMaxDisplayItems(maxDisplayItems);

    // 重新启动/停止监控
    const enabled = config.get<boolean>('fileWatcher.enabled', true);
    if (enabled && !this.detector.isWatching) {
      await this.detector.startWatching();
    } else if (!enabled && this.detector.isWatching) {
      this.detector.stopWatching();
    }

    await this.updateContextVariables();
    this.treeProvider.refresh();
  }

  private registerCommands(): void {
    // 显示文件变化
    const showChangesCmd = vscode.commands.registerCommand(
      'sii-cli.fileWatcher.showChanges',
      async () => {
        const changes = this.history.getLatestChanges(20);
        // 使用增强的摘要显示
        await this.diffManager.showChangeSummary(changes);
      }
    );

    // 清除历史记录
    const clearHistoryCmd = vscode.commands.registerCommand(
      'sii-cli.fileWatcher.clearHistory',
      async () => {
        const result = await vscode.window.showWarningMessage(
          'Are you sure you want to clear all file change history?',
          { modal: true },
          'Clear History'
        );
        
        if (result === 'Clear History') {
          this.history.clear();
          this.treeProvider.refresh();
          await this.updateStatusBar();
          vscode.window.showInformationMessage('File change history cleared');
        }
      }
    );

    // 切换文件监控
    const toggleWatcherCmd = vscode.commands.registerCommand(
      'sii-cli.fileWatcher.toggleWatcher',
      async () => {
        const config = vscode.workspace.getConfiguration('siiCli');
        const currentEnabled = config.get<boolean>('fileWatcher.enabled', true);
        
        await config.update('fileWatcher.enabled', !currentEnabled, vscode.ConfigurationTarget.Workspace);
        
        const status = currentEnabled ? 'disabled' : 'enabled';
        vscode.window.showInformationMessage(`File watcher ${status}`);
      }
    );

    // 打开差异视图
    const openDiffCmd = vscode.commands.registerCommand(
      'sii-cli.fileWatcher.openDiff',
      async (item?: any) => {
        if (item && item.fileChange) {
          // 如果是SII CLI变化，使用增强diff
          if (item.fileChange.source === 'sii-cli' && item.siiCommand && item.sessionId) {
            // 构造增强文件变化对象
            const enhancedChange = {
              base: {
                filePath: item.fileChange.filePath,
                changeType: item.fileChange.changeType,
                timestamp: item.fileChange.timestamp,
                source: item.fileChange.source
              },
              siiContext: {
                sessionId: item.sessionId,
                command: item.siiCommand,
                operation: item.operation,
                diff: undefined // 将从文件内容生成
              }
            };
            await this.diffManager.showEnhancedDiff(enhancedChange, {
              autoFocus: false,  // 用户主动点击时也保持焦点，除非配置要求跳转
              preview: false
            });
          } else {
            // 标准diff显示
            await this.diffManager.showDiff(item.fileChange);
          }
        } else if (item && item.fileChanges) {
          // 文件组 - 显示最新的变化
          const latestChange = item.fileChanges[0];
          if (latestChange) {
            if (latestChange.source === 'sii-cli' && item.siiCommand && item.sessionId) {
              const enhancedChange = {
                base: {
                  filePath: latestChange.filePath,
                  changeType: latestChange.changeType,
                  timestamp: latestChange.timestamp,
                  source: latestChange.source
                },
                siiContext: {
                  sessionId: item.sessionId,
                  command: item.siiCommand,
                  operation: item.operation,
                  diff: undefined
                }
              };
              await this.diffManager.showEnhancedDiff(enhancedChange, {
                autoFocus: false,  // 用户主动点击时也保持焦点，除非配置要求跳转
                preview: false
              });
            } else {
              await this.diffManager.showDiff(latestChange);
            }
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

    // 切换分组方式
    const toggleGroupingCmd = vscode.commands.registerCommand(
      'sii-cli.fileWatcher.toggleGrouping',
      () => {
        this.treeProvider.toggleGrouping();
        vscode.window.showInformationMessage('File grouping toggled');
      }
    );

    // 导出历史记录
    const exportHistoryCmd = vscode.commands.registerCommand(
      'sii-cli.fileWatcher.exportHistory',
      async () => {
        try {
          const jsonData = this.history.exportToJson();
          const fileName = `sii-cli-file-changes-${Date.now()}.json`;
          
          const saveUri = await vscode.window.showSaveDialog({
            defaultUri: vscode.Uri.file(fileName),
            filters: {
              'JSON Files': ['json']
            }
          });

          if (saveUri) {
            await vscode.workspace.fs.writeFile(saveUri, Buffer.from(jsonData, 'utf-8'));
            vscode.window.showInformationMessage('File change history exported successfully');
          }
        } catch (error) {
          vscode.window.showErrorMessage(`Failed to export history: ${error}`);
        }
      }
    );

    this.disposables.push(
      showChangesCmd,
      clearHistoryCmd,
      toggleWatcherCmd,
      openDiffCmd,
      refreshCmd,
      toggleGroupingCmd,
      exportHistoryCmd
    );
  }

  private async updateContextVariables(): Promise<void> {
    const config = vscode.workspace.getConfiguration('siiCli');
    const enabled = config.get<boolean>('fileWatcher.enabled', true);
    const active = enabled && this.detector.isWatching;

    await vscode.commands.executeCommand('setContext', 'siiCli.fileWatcher.enabled', enabled);
    await vscode.commands.executeCommand('setContext', 'siiCli.fileWatcher.active', active);
  }

  private async updateStatusBar(): Promise<void> {
    // 更新状态栏显示（可选实现）
    const stats = this.history.getStats();
    const message = `SII CLI: ${stats.total} changes`;
    // 这里可以实现状态栏项目的更新
  }

  private async showChangeNotification(change: FileChange): Promise<void> {
    // 使用智能通知管理器替代原有的弹窗通知
    await this.smartNotificationManager.notifyUserFileChange(change);
  }

  private async showSIICliChangeNotification(change: SIIEnhancedFileChange): Promise<void> {
    // 使用智能通知管理器替代原有的弹窗通知
    await this.smartNotificationManager.notifySIIFileChange(change);
  }

  // 公共API方法
  public getHistory(): FileChangeHistory {
    return this.history;
  }

  public getDiffManager(): EnhancedDiffDisplayManager {
    return this.diffManager;
  }

  public getDetector(): EnhancedFileChangeDetector {
    return this.detector;
  }

  public getTreeProvider(): EnhancedTreeProvider {
    return this.treeProvider;
  }
}