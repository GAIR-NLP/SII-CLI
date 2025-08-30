/**
 * Enhanced File Watcher Manager - 基于新架构的简化实现
 * 移除冗余的向后兼容代码，专注于核心功能：
 * 1. 统一会话管理
 * 2. 文件变更追踪  
 * 3. CLI diff 展示（核心功能）
 */

import * as vscode from 'vscode';
import { ActivityStore } from './activity-store';
import { Command, FileChange, IActivityStore, Session } from './activity-store-types';
import { EnhancedCommandsProvider } from './enhanced-commands-provider';
import { EnhancedDiffDisplayManager } from './enhanced-diff-display-manager';
import { EnhancedFileChangeDetector } from './enhanced-file-change-detector';
import { EnhancedFileChangesProvider } from './enhanced-file-changes-provider';
import { EnhancedSessionsProvider } from './enhanced-sessions-provider';
import { GlobalSessionFilter } from './global-session-filter';
import { SessionControlProvider } from './session-control-provider';
import { ISessionManager, SessionCreationOptions, SessionManager } from './session-manager';
import { SIIEnhancedFileChange } from './sii-cli-types';
import { SmartNotificationManager } from './smart-notification-manager';
import { EnhancedChangeSource, IFeature, FileChange as LegacyFileChange } from './types';


export class EnhancedFileWatcherManager implements IFeature {
  readonly id = 'enhanced-file-watcher';
  readonly name = 'Enhanced File Watcher';
  readonly description = 'Session-centric file monitoring with simplified architecture';

  // 核心组件
  private activityStore: IActivityStore;
  private sessionManager: ISessionManager;
  
  // 完整的 UI 组件
  private sessionControlProvider: SessionControlProvider;
  private fileChangesProvider: EnhancedFileChangesProvider;
  private sessionsProvider: EnhancedSessionsProvider;
  private commandsProvider: EnhancedCommandsProvider;
  private globalSessionFilter: GlobalSessionFilter;
  private sessionControlView!: vscode.TreeView<any>;
  private fileChangesView!: vscode.TreeView<any>;
  private sessionsView!: vscode.TreeView<any>;
  private commandsView!: vscode.TreeView<any>;
  
  // 保留的核心功能
  private detector: EnhancedFileChangeDetector;
  private diffManager: EnhancedDiffDisplayManager;
  private notificationManager: SmartNotificationManager;
  
  // 定期清理任务
  private cleanupInterval?: NodeJS.Timeout;
  
  private disposables: vscode.Disposable[] = [];
  private _isActive = false;

  constructor(
    private readonly logger: (message: string) => void,
    private readonly _context: vscode.ExtensionContext,   
    private readonly ideServer?: { 
      onSIIFileChange: vscode.Event<SIIEnhancedFileChange>;
      getPort(): number | undefined;
    }
  ) {
    this.logger('Enhanced File Watcher Manager initializing (simplified architecture)...');

    // 初始化核心架构
    this.activityStore = new ActivityStore(this.logger);
    this.sessionManager = new SessionManager(this.activityStore, this.logger, this._context);

    // 初始化完整的 UI 组件
    this.globalSessionFilter = new GlobalSessionFilter(this.activityStore, this.sessionManager, this.logger);
    this.sessionControlProvider = new SessionControlProvider(this.activityStore, this.sessionManager, this.globalSessionFilter, this.logger);
    this.fileChangesProvider = new EnhancedFileChangesProvider(this.activityStore, this.sessionManager, this.logger, this.globalSessionFilter);
    this.sessionsProvider = new EnhancedSessionsProvider(this.activityStore, this.sessionManager, this.logger, this.globalSessionFilter);
    this.commandsProvider = new EnhancedCommandsProvider(this.activityStore, this.sessionManager, this.logger, this.globalSessionFilter);

    // 保留核心功能组件
    this.diffManager = new EnhancedDiffDisplayManager(this.logger);
    this.notificationManager = new SmartNotificationManager(this.logger);
    this.detector = new EnhancedFileChangeDetector(
      () => vscode.workspace.getConfiguration('siiCli'),
      this.logger,
      this.ideServer
    );

    this.setupTreeViews();
    this.setupEventListeners();

    this.logger('Enhanced File Watcher Manager initialized');
  }

  get isActive(): boolean {
    return this._isActive;
  }

  async activate(context: vscode.ExtensionContext): Promise<void> {
    if (this._isActive) {
      return;
    }

    this.logger('Activating Enhanced File Watcher Manager');
    this._isActive = true;

    // 启动会话监控
    this.sessionManager.startTerminalMonitoring();

    // 启用命令生命周期自动管理
    this.sessionManager.setAutoCommandManagement(true);

    // 设置文件变化监听
    this.setupFileChangeHandling();

    // 注册简化的命令
    this.registerCommands();

    // 立即保存命令相关的disposables到context
    this.disposables.forEach(disposable => context.subscriptions.push(disposable));

    // 设置全局会话筛选器事件监听
    this.setupGlobalFilterEvents();

    // 启动文件监控
    await this.startFileWatching();

    // 启动定期清理任务
    this.startPeriodicCleanup();

    this.logger('Enhanced File Watcher Manager activated successfully');
  }

  async deactivate(): Promise<void> {
    if (!this._isActive) {
      return;
    }

    this.logger('Deactivating Enhanced File Watcher Manager');
    this._isActive = false;

    // 停止监控
    this.sessionManager.stopMonitoring();
    this.detector.stopWatching();

    // 停止定期清理任务
    this.stopPeriodicCleanup();

    // 清理组件
    await this.diffManager.cleanup();
    this.notificationManager.dispose();
    this.sessionManager.dispose();
    this.globalSessionFilter.dispose();

    // 清理disposables
    this.disposables.forEach(disposable => disposable.dispose());
    this.disposables = [];

    // 清理树视图
    this.fileChangesView.dispose();
    this.sessionsView.dispose();
    this.commandsView.dispose();

    this.logger('Enhanced File Watcher Manager deactivated');
  }

  // === 公共 API ===

  public getActivityStore(): IActivityStore {
    return this.activityStore;
  }

  public getSessionManager(): ISessionManager {
    return this.sessionManager;
  }

  public getDiffManager(): EnhancedDiffDisplayManager {
    return this.diffManager;
  }

  // === 私有方法 ===

  private setupTreeViews(): void {
    // 1. Session Control (顶部控制中心)
    this.sessionControlView = vscode.window.createTreeView('siiCliSessionControl', {
      treeDataProvider: this.sessionControlProvider,
      showCollapseAll: false // 保持展开状态
    });

    // 2. File Changes (主要内容区域)
    this.fileChangesView = vscode.window.createTreeView('siiCliFileChanges', {
      treeDataProvider: this.fileChangesProvider,
      showCollapseAll: true
    });

    // 3. Commands History (按使用频率排序)
    this.commandsView = vscode.window.createTreeView('siiCliCommands', {
      treeDataProvider: this.commandsProvider,
      showCollapseAll: true
    });

    // 4. Sessions Manager (管理界面)
    this.sessionsView = vscode.window.createTreeView('siiCliSessions', {
      treeDataProvider: this.sessionsProvider,
      showCollapseAll: true
    });

    // 设置上下文变量
    this.updateContextVariables();

    this.logger('Tree views setup completed');
  }

  private setupEventListeners(): void {
    // 监听会话变化
    this.sessionManager.onSessionChanged(({ session, action }) => {
      this.logger(`Session ${action}: ${session.id}`);
      this.updateContextVariables();
      
      // 会话状态变化时刷新UI
      if (action === 'created' || action === 'closed') {
        this.refreshAllProviders();
      }
    });

    // 监听ActivityStore数据变化
    this.activityStore.on('fileChanged', (change) => {
      this.logger(`File changed: ${change.fileUri.fsPath} (${change.changeType})`);
      // 文件变化时只刷新文件变更相关的UI
      this.fileChangesProvider.refresh();
    });

    this.activityStore.on('sessionCreated', (session) => {
      this.logger(`ActivityStore session created: ${session.id}`);
      this.refreshAllProviders();
    });

    this.activityStore.on('sessionClosed', (session) => {
      this.logger(`ActivityStore session closed: ${session.id}`);
      this.refreshAllProviders();
    });

    this.activityStore.on('dataChanged', (event) => {
      this.logger(`ActivityStore data changed: ${event.type} ${event.operation} ${event.id}`);
      // 根据数据类型有选择性地刷新
      if (event.type === 'session') {
        this.sessionControlProvider.refresh();
        this.sessionsProvider.refresh();
      } else if (event.type === 'command') {
        this.commandsProvider.refresh();
      } else if (event.type === 'fileChange') {
        this.fileChangesProvider.refresh();
      }
    });

    // 监听IDE Server的CLI会话事件
    if (this.ideServer?.onSIIFileChange) {
      const ideServerDisposable = this.ideServer.onSIIFileChange(event => {
        this.handleIDEServerEvent(event);
      });
      this.disposables.push(ideServerDisposable);
    }
  }

  private setupFileChangeHandling(): void {
    // 监听基础文件变化
    const fileChangeDisposable = this.detector.onFileChange(change => {
      this.handleLegacyFileChange(change);
    });
    this.disposables.push(fileChangeDisposable);

    // 监听增强的文件变化（SII CLI）
    if (this.detector.onEnhancedFileChange) {
      const enhancedChangeDisposable = this.detector.onEnhancedFileChange(change => {
        this.handleEnhancedFileChange(change);
      });
      this.disposables.push(enhancedChangeDisposable);
    }

    // 监听配置变化
    const configDisposable = vscode.workspace.onDidChangeConfiguration(event => {
      if (event.affectsConfiguration('siiCli.fileWatcher')) {
        this.handleConfigurationChange();
      }
    });
    this.disposables.push(configDisposable);
  }

  private handleLegacyFileChange(legacyChange: LegacyFileChange): void {
    const currentSession = this.sessionManager.getSelectedSessionForUI();
    
    // 使用增强的源识别逻辑
    const standardizedSource = this.standardizeEventSource(legacyChange.source, legacyChange.filePath);
    
    const change: FileChange = {
      id: this.generateId('fc'),
      fileUri: vscode.Uri.file(legacyChange.filePath),
      changeType: this.mapLegacyChangeType(legacyChange.changeType),
      timestamp: legacyChange.timestamp,
      source: standardizedSource,
      trustLevel: standardizedSource === 'CLI' ? 'CLI_CONFIRMED' : 'USER_MANUAL',
      size: legacyChange.size,
      sessionId: currentSession?.id,
      // 自动关联到当前活跃的命令（如果有）
      commandId: this.findActiveCommandForSession(currentSession?.id)
    };

    this.activityStore.recordFileChange(change);
    
    // 记录源识别日志
    this.logger(`File change source standardized: ${legacyChange.filePath} -> ${standardizedSource} (original: ${legacyChange.source})`);
    
    // 只对用户手动修改显示通知
    if (change.source === 'USER') {
      this.notificationManager.notifyUserFileChange(legacyChange);
    }
  }

  /**
   * 处理来自IDE Server的事件（包括CLI会话通知和文件变化）
   */
  private handleIDEServerEvent(event: any): void {
    this.logger(`[IDE-SERVER-EVENT] Received event: ${event.type || 'unknown'}`);

    if (event.type === 'cli-session-start') {
      this.handleCliSessionStart(event);
    } else if (event.type === 'cli-session-end') {
      this.handleCliSessionEnd(event);
    } else {
      // 处理文件变化事件
      this.handleEnhancedFileChange(event);
    }
  }

  /**
   * 处理CLI会话启动事件
   */
  private async handleCliSessionStart(event: any): Promise<void> {
    this.logger(`[CLI-SESSION-START] Processing session start: ${event.sessionId}`);
    this.logger(`  - Working Directory: ${event.workingDirectory}`);
    this.logger(`  - Session Type: ${event.sessionType || 'terminal'}`);

    try {
      // 使用新的createCliSession方法，确保sessionId同步
      const session = await this.sessionManager.createCliSession(
        event.sessionId,
        event.workingDirectory,
        event.sessionType || 'terminal'
      );

      this.logger(`[CLI-SESSION-START] ✅ Session created: ${session.id}`);

    } catch (error) {
      this.logger(`[CLI-SESSION-START] ❌ Failed to create session: ${error}`);
    }
  }

  /**
   * 处理CLI会话结束事件
   */
  private handleCliSessionEnd(event: any): void {
    this.logger(`[CLI-SESSION-END] Processing session end: ${event.sessionId}`);
    this.logger(`  - Exit Code: ${event.exitCode || 0}`);

    try {
      // 使用SessionManager的closeSession方法来确保状态同步
      this.sessionManager.closeSession(event.sessionId);
      
      // 刷新所有UI组件以反映状态变化
      this.refreshAllProviders();
      
      this.logger(`[CLI-SESSION-END] ✅ Session closed via SessionManager: ${event.sessionId}`);
    } catch (error) {
      this.logger(`[CLI-SESSION-END] ❌ Failed to close session: ${error}`);
    }
  }

  private handleEnhancedFileChange(enhancedChange: any): void {
    // 这里处理来自 SII CLI 的增强文件变化
    this.logger(`🔥 Enhanced SII CLI file change received:`);
    this.logger(`  - File: ${enhancedChange.filePath || enhancedChange.base?.filePath || 'unknown'}`);
    this.logger(`  - Change Type: ${enhancedChange.changeType || enhancedChange.base?.changeType || 'unknown'}`);
    this.logger(`  - Source: ${enhancedChange.source || enhancedChange.base?.source || 'unknown'}`);
    this.logger(`  - Session ID: ${enhancedChange.sourceDetails?.sessionId || enhancedChange.siiContext?.sessionId || 'none'}`);
    this.logger(`  - Command: ${enhancedChange.sourceDetails?.command || enhancedChange.siiContext?.command || 'unknown'}`);
    this.logger(`  - Operation: ${enhancedChange.sourceDetails?.operation || enhancedChange.siiContext?.operation || 'unknown'}`);
    this.logger(`  - Full data: ${JSON.stringify(enhancedChange, null, 2)}`);

    // 获取或创建会话
    const sessionId = enhancedChange.sourceDetails?.sessionId || enhancedChange.siiContext?.sessionId;
    let session: Session;
    if (sessionId) {
      // 在所有会话中查找
      const allSessions = this.sessionManager.getAllSessions();
      session = allSessions.find(s => s.id === sessionId) ||
                this.sessionManager.getSelectedSessionForUI() ||
                this.createDefaultSession();
    } else {
      session = this.sessionManager.getSelectedSessionForUI() || this.createDefaultSession();
    }

    // 获取或创建命令记录
    const commandText = enhancedChange.sourceDetails?.command || 'Unknown Command';
    const commandId = this.getOrCreateCommandForChange(session.id, commandText);

    // 创建标准化的文件变更记录
    const change: FileChange = {
      id: this.generateId('fc'),
      fileUri: vscode.Uri.file(enhancedChange.filePath || enhancedChange.base?.filePath || 'unknown'),
      changeType: this.mapLegacyChangeType(enhancedChange.changeType || enhancedChange.base?.changeType || 'modified'),
      timestamp: enhancedChange.timestamp || Date.now(),
      source: 'CLI', // 增强变更都来自 CLI
      trustLevel: 'CLI_CONFIRMED', // 增强变更都来自 CLI，设为已确认
      size: enhancedChange.size || this.calculateContentSize(enhancedChange.newContent),
      sessionId: session.id,
      commandId: commandId
      // 注意：FileChange 接口不包含 metadata 字段
      // diff 内容可以通过其他方式存储
    };

    this.activityStore.recordFileChange(change);
    
    this.logger(`Enhanced file change recorded: ${change.fileUri.fsPath} (session: ${session.id}, command: ${commandId})`);

    // 显示 diff（核心功能）
    this.showSIICliDiff(enhancedChange);
  }

  private async showSIICliDiff(enhancedChange: any): Promise<void> {
    try {
      // 这里实现核心的 diff 显示功能
      // 转换为 Legacy 格式以复用现有的 diff 逻辑
      const legacyChange: LegacyFileChange = {
        filePath: enhancedChange.base?.filePath || 'unknown',
        changeType: 'modified' as any,
        timestamp: Date.now(),
        source: 'sii-cli' as any,
        size: 0
      };

      await this.diffManager.showDiff(legacyChange, {
        title: 'SII CLI File Change',
        autoFocus: true
      });

    } catch (error) {
      this.logger(`Error showing SII CLI diff: ${error}`);
    }
  }

  private createDefaultSession(): Session {
    // 创建默认会话
    const workspaceUri = vscode.workspace.workspaceFolders?.[0]?.uri || 
                        vscode.Uri.file(require('os').homedir());
    
    return this.sessionManager.createTerminalSession({
      name: 'Default Session',
      workspaceUri
    }) as any; // 简化处理，返回 Promise 但这里同步使用
  }

  private registerCommands(): void {
    // 创建会话
    const createSessionCmd = vscode.commands.registerCommand(
      'sii-cli.session.create',
      async () => {
        const options = await this.promptSessionOptions();
        if (options) {
          const session = await this.sessionManager.createTerminalSession(options);
          vscode.window.showInformationMessage(`Created session: ${session.metadata.name}`);
        }
      }
    );
    this.disposables.push(createSessionCmd);

    // 切换会话
    const switchSessionCmd = vscode.commands.registerCommand(
      'sii-cli.session.switch',
      async () => {
        const sessions = this.sessionManager.getActiveSessions();
        const items = sessions.map(s => ({
          label: s.metadata.name || s.id,
          sessionId: s.id
        }));

        const selected = await vscode.window.showQuickPick(items, {
          placeHolder: 'Select session to switch to'
        });

        if (selected) {
          this.sessionManager.setUISelectedSession(selected.sessionId);
        }
      }
    );
    this.disposables.push(switchSessionCmd);

    // 显示文件变更的 diff
    const showDiffCmd = vscode.commands.registerCommand(
      'sii-cli.fileChange.showDiff',
      async (fileChange: FileChange) => {
        const legacyChange: LegacyFileChange = {
          filePath: fileChange.fileUri.fsPath,
          changeType: 'modified' as any,
          timestamp: fileChange.timestamp,
          source: fileChange.source.toLowerCase() as any,
          size: fileChange.size
        };

        await this.diffManager.showDiff(legacyChange);
      }
    );
    this.disposables.push(showDiffCmd);

    // 全局会话筛选器命令
    const showSessionFilterCmd = vscode.commands.registerCommand(
      'sii-cli.sessionFilter.showQuickPick',
      async () => {
        await this.globalSessionFilter.showSessionFilterQuickPick();
      }
    );
    this.disposables.push(showSessionFilterCmd);

    // 创建终端会话
    const createTerminalSessionCmd = vscode.commands.registerCommand(
      'sii-cli.sessions.createTerminal',
      async () => {
        try {
          const name = await vscode.window.showInputBox({
            prompt: 'Enter terminal name (optional)',
            placeHolder: 'My Terminal',
            value: `Terminal ${new Date().toLocaleTimeString()}`
          });

          if (name !== undefined) { // 允许空名称
            const terminalName = name || `Terminal ${new Date().toLocaleTimeString()}`;
            await this.sessionManager.createTerminalSession({ name: terminalName });
            
            // 显示更清晰的指导消息
            const message = await vscode.window.showInformationMessage(
              `Terminal "${terminalName}" created! Run 'sii' in the terminal to start your session.`,
              'Got it', 'Show Terminal'
            );
            
            if (message === 'Show Terminal') {
              // 如果用户选择显示终端，聚焦到终端
              vscode.commands.executeCommand('workbench.action.terminal.focus');
            }
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          vscode.window.showErrorMessage(`Failed to create terminal: ${message}`);
        }
      }
    );
    this.disposables.push(createTerminalSessionCmd);

    // 创建聊天会话
    const createChatSessionCmd = vscode.commands.registerCommand(
      'sii-cli.sessions.createChat',
      async () => {
        try {
          const name = await vscode.window.showInputBox({
            prompt: 'Enter chat terminal name (optional)',
            placeHolder: 'My Chat',
            value: `Chat ${new Date().toLocaleTimeString()}`
          });

          if (name !== undefined) { // 允许空名称
            const terminalName = name || `Chat ${new Date().toLocaleTimeString()}`;
            await this.sessionManager.createChatSession({ name: terminalName });
            
            // 显示更清晰的指导消息
            const message = await vscode.window.showInformationMessage(
              `Chat terminal "${terminalName}" created! Run 'sii' in the terminal to start your session.`,
              'Got it', 'Show Terminal'
            );
            
            if (message === 'Show Terminal') {
              // 如果用户选择显示终端，聚焦到终端
              vscode.commands.executeCommand('workbench.action.terminal.focus');
            }
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          vscode.window.showErrorMessage(`Failed to create chat terminal: ${message}`);
        }
      }
    );
    this.disposables.push(createChatSessionCmd);

    // 切换到指定会话
    const switchToSessionCmd = vscode.commands.registerCommand(
      'sii-cli.sessions.switch',
      async (sessionId?: string) => {
        try {
          if (sessionId) {
            // 直接切换到指定会话
            await this.sessionControlProvider.switchToSession(sessionId);
          } else {
            // 显示会话选择器
            await this.globalSessionFilter.showSessionFilterQuickPick();
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          vscode.window.showErrorMessage(`Failed to switch session: ${message}`);
        }
      }
    );
    this.disposables.push(switchToSessionCmd);

    // 重命名会话
    const renameSessionCmd = vscode.commands.registerCommand(
      'sii-cli.sessions.rename',
      async (sessionId?: string) => {
        try {
          if (!sessionId) {
            // 如果没有提供 sessionId，使用当前会话
            const currentSession = this.sessionManager.getSelectedSessionForUI();
            if (!currentSession) {
              vscode.window.showErrorMessage('No active session to rename');
              return;
            }
            sessionId = currentSession.id;
          }
          await this.sessionsProvider.renameSession(sessionId);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          vscode.window.showErrorMessage(`Failed to rename session: ${message}`);
        }
      }
    );
    this.disposables.push(renameSessionCmd);

    // 复制会话
    const duplicateSessionCmd = vscode.commands.registerCommand(
      'sii-cli.sessions.duplicate',
      async (sessionId?: string) => {
        try {
          if (!sessionId) {
            // 如果没有提供 sessionId，使用当前会话
            const currentSession = this.sessionManager.getSelectedSessionForUI();
            if (!currentSession) {
              vscode.window.showErrorMessage('No active session to duplicate');
              return;
            }
            sessionId = currentSession.id;
          }
          await this.sessionsProvider.duplicateSession(sessionId);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          vscode.window.showErrorMessage(`Failed to duplicate session: ${message}`);
        }
      }
    );
    this.disposables.push(duplicateSessionCmd);

    // 文件监控相关命令
    const toggleWatcherCmd = vscode.commands.registerCommand(
      'sii-cli.fileWatcher.toggleWatcher',
      async () => {
        try {
          const config = vscode.workspace.getConfiguration('siiCli');
          const enabled = config.get<boolean>('fileWatcher.enabled', true);
          await config.update('fileWatcher.enabled', !enabled, vscode.ConfigurationTarget.Workspace);
          vscode.window.showInformationMessage(`File watcher ${!enabled ? 'enabled' : 'disabled'}`);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          vscode.window.showErrorMessage(`Failed to toggle file watcher: ${message}`);
        }
      }
    );
    this.disposables.push(toggleWatcherCmd);

    const clearHistoryCmd = vscode.commands.registerCommand(
      'sii-cli.fileWatcher.clearHistory',
      async () => {
        try {
          const result = await vscode.window.showWarningMessage(
            'Are you sure you want to clear all file change history?',
            { modal: true },
            'Clear History'
          );

          if (result === 'Clear History') {
            this.activityStore.clear();
            vscode.window.showInformationMessage('File change history cleared');
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          vscode.window.showErrorMessage(`Failed to clear history: ${message}`);
        }
      }
    );
    this.disposables.push(clearHistoryCmd);

    const refreshCmd = vscode.commands.registerCommand(
      'sii-cli.fileWatcher.refresh',
      async () => {
        try {
          this.fileChangesProvider.refresh();
          this.commandsProvider.refresh();
          this.sessionsProvider.refresh();
          this.sessionControlProvider.refresh();
          vscode.window.showInformationMessage('Views refreshed');
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          vscode.window.showErrorMessage(`Failed to refresh views: ${message}`);
        }
      }
    );
    this.disposables.push(refreshCmd);

    const toggleGroupingCmd = vscode.commands.registerCommand(
      'sii-cli.fileWatcher.toggleGrouping',
      async () => {
        try {
          const config = vscode.workspace.getConfiguration('siiCli');
          const groupByFile = config.get<boolean>('fileWatcher.groupByFile', true);
          await config.update('fileWatcher.groupByFile', !groupByFile, vscode.ConfigurationTarget.Workspace);
          this.fileChangesProvider.refresh();
          vscode.window.showInformationMessage(`File grouping ${!groupByFile ? 'enabled' : 'disabled'}`);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          vscode.window.showErrorMessage(`Failed to toggle grouping: ${message}`);
        }
      }
    );
    this.disposables.push(toggleGroupingCmd);

    // 调试命令
    const testCommunicationCmd = vscode.commands.registerCommand(
      'sii-cli.debug.testCommunication',
      async () => {
        await this.testSIICliCommunication();
      }
    );
    this.disposables.push(testCommunicationCmd);

    const showLogsCmd = vscode.commands.registerCommand(
      'sii-cli.debug.showLogs',
      async () => {
        this.showDebugInfo();
      }
    );
    this.disposables.push(showLogsCmd);

    // 调试会话状态命令
    const debugSessionsCmd = vscode.commands.registerCommand(
      'sii-cli.debug.sessions',
      async () => {
        this.debugSessionState();
      }
    );
    this.disposables.push(debugSessionsCmd);
  }

  private async promptSessionOptions(): Promise<SessionCreationOptions | undefined> {
    const name = await vscode.window.showInputBox({
      prompt: 'Enter session name',
      placeHolder: 'My Session'
    });

    return name ? { name } : undefined;
  }

  private async startFileWatching(): Promise<void> {
    const config = vscode.workspace.getConfiguration('siiCli');
    const enabled = config.get<boolean>('fileWatcher.enabled', true);
    
    this.logger(`Starting file watching... enabled: ${enabled}`);
    this.logger(`IDE Server available: ${this.ideServer ? 'YES' : 'NO'}`);
    
    if (enabled) {
      try {
        await this.detector.startWatching();
        this.logger('✅ File detector started successfully');
        this.logger(`  - VSCode file watchers: enabled`);
        this.logger(`  - SII CLI event source: ${this.ideServer ? 'available' : 'NOT AVAILABLE'}`);
        this.logger(`  - Document watchers: enabled`);
      } catch (error) {
        this.logger(`❌ Error starting file detector: ${error}`);
      }
    } else {
      this.logger('⚠️ File watching is disabled in configuration');
    }
  }

  private async handleConfigurationChange(): Promise<void> {
    const config = vscode.workspace.getConfiguration('siiCli');
    const enabled = config.get<boolean>('fileWatcher.enabled', true);
    
    if (enabled && !this.detector.isWatching) {
      await this.detector.startWatching();
    } else if (!enabled && this.detector.isWatching) {
      this.detector.stopWatching();
    }

    this.updateContextVariables();
  }

  private updateContextVariables(): void {
    // 设置文件监控状态 - 这是显示侧边栏面板的关键
    vscode.commands.executeCommand('setContext', 'siiCli.fileWatcher.enabled', true);
    
    // 设置活跃状态
    vscode.commands.executeCommand('setContext', 'siiCli.fileWatcher.active', this._isActive);
    
    // 设置会话相关上下文
    const currentSession = this.sessionManager.getSelectedSessionForUI();
    vscode.commands.executeCommand('setContext', 'siiCli.session.current', currentSession?.id);
    vscode.commands.executeCommand('setContext', 'siiCli.session.hasActive', !!currentSession);
    
    // 设置数据状态上下文
    const allSessions = this.activityStore.getSessions();
    const allCommands = this.activityStore.getCommands();
    const allFileChanges = this.activityStore.getFileChanges();
    
    vscode.commands.executeCommand('setContext', 'siiCli.sessions.empty', allSessions.length === 0);
    vscode.commands.executeCommand('setContext', 'siiCli.commands.empty', allCommands.length === 0);
    vscode.commands.executeCommand('setContext', 'siiCli.fileChanges.empty', allFileChanges.length === 0);
    
    this.logger(`Context variables updated: sessions=${allSessions.length}, commands=${allCommands.length}, changes=${allFileChanges.length}`);
  }

  /**
   * 设置全局会话筛选器事件监听
   */
  private setupGlobalFilterEvents(): void {
    // 监听筛选器变化，刷新所有视图
    const filterChangedDisposable = this.globalSessionFilter.onFilterChanged((filterState) => {
      this.logger(`Global session filter changed: ${JSON.stringify(filterState)}`);
      
      // 刷新所有视图以应用新的筛选条件
      this.fileChangesProvider.refresh();
      this.sessionsProvider.refresh();
      this.commandsProvider.refresh();
      
      // 更新上下文变量
      vscode.commands.executeCommand('setContext', 'siiCli.filter.mode', filterState.mode);
      vscode.commands.executeCommand('setContext', 'siiCli.filter.hasSelectedSession', !!filterState.selectedSessionId);
    });

    // 监听会话选择事件
    const sessionSelectedDisposable = this.globalSessionFilter.onSessionSelected(({ sessionId, sessionName }) => {
      this.logger(`Session selected via global filter: ${sessionName} (${sessionId})`);
      
      // 可以在这里添加额外的会话选择处理逻辑
      // 例如：自动切换到选中的会话
      this.sessionManager.setUISelectedSession(sessionId);
    });

    this.disposables.push(filterChangedDisposable, sessionSelectedDisposable);
  }

  // === 辅助方法 ===

  private generateId(prefix: string): string {
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
  }

  /**
   * 刷新所有UI提供程序以反映数据变化
   */
  private refreshAllProviders(): void {
    this.logger('[REFRESH-UI] Refreshing all providers...');
    
    try {
      this.sessionControlProvider.refresh();
      this.fileChangesProvider.refresh();
      this.sessionsProvider.refresh();
      this.commandsProvider.refresh();
      
      this.logger('[REFRESH-UI] ✅ All providers refreshed successfully');
    } catch (error) {
      this.logger(`[REFRESH-UI] ❌ Error refreshing providers: ${error}`);
    }
  }

  private mapLegacyChangeType(type: LegacyFileChange['changeType']): FileChange['changeType'] {
    switch (type) {
      case 'created': return 'add';
      case 'modified': return 'modify';
      case 'deleted': return 'delete';
      default: return 'modify';
    }
  }

  /**
   * 标准化事件源 - 统一识别 CLI/USER
   * 这是事件标准化的核心逻辑
   */
  private standardizeEventSource(originalSource: LegacyFileChange['source'], filePath: string): FileChange['source'] {
    // 明确的 SII CLI 源
    if (originalSource === 'sii-cli') {
      return 'CLI';
    }
    
    // 检查是否为近期的 SII CLI 操作
    if (this.isRecentSIIActivity(filePath)) {
      this.logger(`Detected recent SII CLI activity for ${filePath}, marking as CLI source`);
      return 'CLI';
    }
    
    // 检查其他工具源
    const enhancedSource = this.detectEnhancedSource(originalSource, filePath);
    switch (enhancedSource) {
      case EnhancedChangeSource.SII_CLI:
        return 'CLI';
      case EnhancedChangeSource.USER_MANUAL:
        return 'USER';
      case EnhancedChangeSource.GIT_OPERATION:
      case EnhancedChangeSource.EXTERNAL_TOOL:
      case EnhancedChangeSource.VSCODE_EXTENSION:
        // 外部工具的变更默认归类为 USER（因为是用户主动触发）
        return 'USER';
      default:
        // 默认情况下，未知源归类为 USER
        return 'USER';
    }
  }
  
  /**
   * 检测增强的事件源类型
   */
  private detectEnhancedSource(originalSource: any, filePath: string): EnhancedChangeSource {
    // 基于文件路径和源类型进行高级检测
    
    // 检查是否为 Git 操作
    if (originalSource === 'git' || this.isGitOperation(filePath)) {
      return EnhancedChangeSource.GIT_OPERATION;
    }
    
    // 检查是否为 VSCode 扩展
    if (this.isVSCodeExtensionOperation(originalSource)) {
      return EnhancedChangeSource.VSCODE_EXTENSION;
    }
    
    // 检查是否为外部工具
    if (this.isExternalToolOperation(originalSource, filePath)) {
      return EnhancedChangeSource.EXTERNAL_TOOL;
    }
    
    // 默认为用户手动操作
    return EnhancedChangeSource.USER_MANUAL;
  }
  
  /**
   * 检查是否为近期的 SII CLI 活动
   */
  private isRecentSIIActivity(filePath: string): boolean {
    // 从detector 获取 SII CLI 活动信息
    if (this.detector && typeof (this.detector as any).isRecentSIIChange === 'function') {
      return (this.detector as any).isRecentSIIChange(filePath);
    }
    
    // 备用逻辑：检查最近的会话活动
    const currentSession = this.sessionManager.getSelectedSessionForUI();
    if (!currentSession) {
      return false;
    }
    
    // 检查最近 5 秒内是否有命令活动
    const recentCommands = this.activityStore.getCommands({
      sessionId: currentSession.id,
      limit: 5
    }).filter(cmd => (Date.now() - cmd.startedAt) < 5000);
    
    return recentCommands.length > 0;
  }
  
  /**
   * 检查是否为 Git 操作
   */
  private isGitOperation(filePath: string): boolean {
    // Git 相关文件路径特征
    return filePath.includes('/.git/') || filePath.endsWith('.git');
  }
  
  /**
   * 检查是否为 VSCode 扩展操作
   */
  private isVSCodeExtensionOperation(source: any): boolean {
    return typeof source === 'string' && 
           (source.includes('vscode') || source.includes('extension'));
  }
  
  /**
   * 检查是否为外部工具操作
   */
  private isExternalToolOperation(source: any, filePath: string): boolean {
    const externalToolIndicators = [
      'npm', 'yarn', 'webpack', 'tsc', 'babel',
      'eslint', 'prettier', 'jest', 'mocha'
    ];
    
    const sourceStr = String(source).toLowerCase();
    return externalToolIndicators.some(tool => sourceStr.includes(tool)) ||
           filePath.includes('node_modules/');
  }
  
  /**
   * 查找会话的活跃命令ID
   */
  private findActiveCommandForSession(sessionId?: string): string | undefined {
    if (!sessionId) {
      return undefined;
    }
    
    const runningCommands = this.activityStore.getCommands({
      sessionId,
      status: 'running'
    });
    
    // 返回最新的运行中命令ID
    if (runningCommands.length > 0) {
      runningCommands.sort((a, b) => b.startedAt - a.startedAt);
      return runningCommands[0].id;
    }
    
    return undefined;
  }
  
  /**
   * 获取或创建命令记录
   */
  private getOrCreateCommandForChange(sessionId: string, commandText: string): string {
    // 查找最近的相同命令
    const recentCommands = this.activityStore.getCommands({
      sessionId,
      limit: 10
    });
    
    const matchingCommand = recentCommands.find(cmd => 
      cmd.text === commandText && 
      cmd.status === 'running' &&
      (Date.now() - cmd.startedAt) < 30000 // 30秒内
    );
    
    if (matchingCommand) {
      return matchingCommand.id;
    }
    
    // 创建新命令
    const command: Command = {
      id: this.generateId('cmd'),
      sessionId,
      text: commandText,
      startedAt: Date.now(),
      status: 'running',
      affectedFileIds: [],
      metadata: {
        commandType: 'sii-cli'
        // 注意：operation 字段可能不支持，可以放在 error 或其他字段中
      }
    };
    
    this.activityStore.startCommand(command);
    this.logger(`Created command record: ${command.id} for session ${sessionId}`);
    
    return command.id;
  }
  
  /**
   * 计算内容大小
   */
  private calculateContentSize(content?: string): number {
    if (!content) {
      return 0;
    }
    return Buffer.from(content, 'utf-8').length;
  }
  
  /**
   * 启动定期清理任务
   */
  private startPeriodicCleanup(): void {
    // 每5分钟执行一次清理任务
    this.cleanupInterval = setInterval(() => {
      try {
        this.logger('Running periodic cleanup tasks...');
        
        // 自动结束过期的命令
        this.activityStore.autoEndStaleCommands();
        
        // 清理过期的去重记录
        this.activityStore.cleanupExpiredDedupeRecords();
        
        // 可以在这里添加其他清理任务
        // 例如：清理过期的会话、文件快照等
        
      } catch (error) {
        this.logger(`Error in periodic cleanup: ${error}`);
      }
    }, 5 * 60 * 1000); // 5分钟
    
    this.logger('Periodic cleanup tasks started (5 minute interval)');
  }
  
  /**
   * 停止定期清理任务
   */
  private stopPeriodicCleanup(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = undefined;
      this.logger('Periodic cleanup tasks stopped');
    }
  }

  // === 调试方法 ===

  /**
   * 测试 SII CLI 通信
   */
  private async testSIICliCommunication(): Promise<void> {
    this.logger('🧪 Testing SII CLI communication...');
    
    try {
      // 检查 IDE Server 状态
      if (!this.ideServer) {
        vscode.window.showErrorMessage('❌ IDE Server is not available');
        this.logger('❌ IDE Server is not available');
        return;
      }

      this.logger('✅ IDE Server is available');
      
      // 动态获取正确的端口
      const port = this.ideServer.getPort();
      if (!port) {
        vscode.window.showErrorMessage('❌ IDE Server port is not available');
        this.logger('❌ IDE Server port is not available');
        return;
      }

      // 发送测试请求到 IDE Server
      const testUrl = `http://localhost:${port}/api/test-sii-communication`;
      this.logger(`🚀 Sending test request to: ${testUrl}`);
      
      const response = await fetch(testUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ test: 'communication' })
      });

      if (response.ok) {
        const data = await response.json();
        this.logger('✅ Test communication successful!');
        this.logger(`Response: ${JSON.stringify(data, null, 2)}`);
        vscode.window.showInformationMessage('✅ SII CLI communication test successful!');
      } else {
        this.logger(`❌ Test communication failed: ${response.status} ${response.statusText}`);
        vscode.window.showErrorMessage(`❌ Communication test failed: ${response.status}`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger(`❌ Test communication error: ${message}`);
      vscode.window.showErrorMessage(`❌ Communication test error: ${message}`);
    }
  }

  /**
   * 显示调试信息
   */
  private showDebugInfo(): void {
    const debugInfo = [
      '=== SII CLI Debug Info ===',
      `Extension Active: ${this._isActive}`,
      `IDE Server Available: ${this.ideServer ? 'YES' : 'NO'}`,
      `File Detector Watching: ${this.detector.isWatching}`,
      `Current Session: ${this.sessionManager.getSelectedSessionForUI()?.metadata.name || 'None'}`,
      `Total Sessions: ${this.activityStore.getSessions().length}`,
      `Total Commands: ${this.activityStore.getCommands().length}`,
      `Total File Changes: ${this.activityStore.getFileChanges().length}`,
      '',
      '=== Recent Activity ===',
      ...this.getRecentActivity()
    ];
    
    // 将调试信息显示在输出面板中
    const outputChannel = vscode.window.createOutputChannel('SII CLI Debug');
    outputChannel.clear();
    outputChannel.appendLine(debugInfo.join('\n'));
    outputChannel.show();
    
    this.logger('Debug info displayed in output channel');
  }

  private getRecentActivity(): string[] {
    const activity: string[] = [];
    
    // 最近的命令
    const recentCommands = this.activityStore.getCommands()
      .sort((a, b) => b.startedAt - a.startedAt)
      .slice(0, 5);
    
    if (recentCommands.length > 0) {
      activity.push('Recent Commands:');
      recentCommands.forEach((cmd, i) => {
        const timeStr = new Date(cmd.startedAt).toLocaleTimeString();
        activity.push(`  ${i + 1}. [${timeStr}] ${cmd.text} (${cmd.status})`);
      });
    } else {
      activity.push('No recent commands found');
    }
    
    activity.push('');
    
    // 最近的文件变更
    const recentChanges = this.activityStore.getFileChanges()
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, 5);
    
    if (recentChanges.length > 0) {
      activity.push('Recent File Changes:');
      recentChanges.forEach((change, i) => {
        const timeStr = new Date(change.timestamp).toLocaleTimeString();
        const fileName = change.fileUri.fsPath.split('/').pop() || 'unknown';
        activity.push(`  ${i + 1}. [${timeStr}] ${fileName} (${change.changeType}, ${change.source})`);
      });
    } else {
      activity.push('No recent file changes found');
    }
    
    return activity;
  }

  /**
   * 调试会话状态
   */
  private debugSessionState(): void {
    const allSessions = this.sessionManager.getAllSessions();
    const currentSession = this.sessionManager.getSelectedSessionForUI();
    const activityStoreSessions = this.activityStore.getSessions();
    const activeSessions = this.sessionManager.getActiveSessions();
    
    // 获取全局筛选状态
    const globalFilterSummary = this.globalSessionFilter.getFilterSummary();

    const debugInfo = [
      '=== 会话状态调试信息 ===',
      '',
      '🎯 SessionManager状态:',
      `  - 当前会话: ${currentSession ? `${currentSession.metadata.name || currentSession.id} (${currentSession.status})` : 'None'}`,
      `  - 总会话数: ${allSessions.length}`,
      `  - 活跃会话数: ${activeSessions.length}`,
      '',
      '📊 ActivityStore状态:',
      `  - 存储的会话数: ${activityStoreSessions.length}`,
      `  - 总命令数: ${this.activityStore.getCommands().length}`,
      `  - 总文件变更数: ${this.activityStore.getFileChanges().length}`,
      '',
      '🔍 全局会话筛选器状态:',
      `  - 筛选模式: ${globalFilterSummary.mode}`,
      `  - 目标会话ID: ${globalFilterSummary.targetSessionId || 'N/A'}`,
      `  - 可见会话数: ${globalFilterSummary.visibleSessions}`,
      `  - 筛选描述: ${globalFilterSummary.description}`,
      '',
      '📋 详细会话列表:',
      allSessions.length > 0 ? allSessions.map((session, index) => {
        const commands = this.activityStore.getCommands({ sessionId: session.id });
        const fileChanges = this.activityStore.getFileChanges({ sessionId: session.id });
        const lastActiveTime = new Date(session.metadata.lastActiveAt || session.createdAt).toLocaleString();
        const isVisible = this.globalSessionFilter.shouldShowSession(session.id);
        
        return [
          `  ${index + 1}. ${session.metadata.name || session.id.slice(-8)} ${isVisible ? '👁️' : '🚫'}`,
          `     - ID: ${session.id}`,
          `     - Type: ${session.type}`,
          `     - Status: ${session.status}`,
          `     - CLI Session: ${(session.metadata as any).startedFromCLI ? 'Yes' : 'No'}`,
          `     - Root: ${session.rootUri.fsPath}`,
          `     - Created: ${new Date(session.createdAt).toLocaleString()}`,
          `     - Last Active: ${lastActiveTime}`,
          `     - Commands: ${commands.length} (${commands.filter(c => c.status === 'running').length} running)`,
          `     - File Changes: ${fileChanges.length}`,
          `     - Terminal ID: ${session.metadata.terminalId || 'None'}`,
          `     - Working Dir: ${(session.metadata as any).workingDirectory || session.rootUri.fsPath}`,
          `     - Visible in Filter: ${isVisible ? 'Yes' : 'No'}`
        ].join('\n');
      }).join('\n\n') : '  - 没有找到会话',
      '',
      '🔧 系统配置状态:',
      `  - 增强架构启用: ${vscode.workspace.getConfiguration('siiCli').get('experimental.enhancedArchitecture', false)}`,
      `  - IDE Server可用: ${this.ideServer ? 'Yes' : 'No'}`,
      `  - IDE Server端口: ${this.ideServer?.getPort() || 'Unknown'}`,
      `  - 文件监控启用: ${vscode.workspace.getConfiguration('siiCli').get('fileWatcher.enabled', true)}`,
      `  - 文件检测器监控中: ${this.detector.isWatching}`,
      `  - 扩展活跃状态: ${this._isActive}`,
      '',
      '⚡ 近期活动概览:',
      ...this.getRecentActivityForDebug(),
      '',
      '💡 故障排除建议:',
      '  1. 如果没有会话记录：',
      '     - 确保在终端中运行 `sii` 命令启动CLI',
      '     - 检查OUTPUT面板中的SII CLI日志是否显示会话创建',
      '     - 验证IDE Server是否正常运行',
      '  2. 如果会话隔离不正常：',
      '     - 点击状态栏的会话筛选器切换筛选模式',
      '     - 检查文件变更是否正确关联到会话ID',
      '  3. 如果终端重用有问题：',
      '     - 会话生命周期现在由CLI控制，不再依赖终端关闭',
      '     - 同一终端可以连续启动多个CLI会话',
      '  4. 一般故障排除：',
      '     - 重新加载VSCode窗口 (Ctrl+Shift+P -> Reload Window)',
      '     - 检查VSCode设置中的 siiCli.experimental.enhancedArchitecture',
      '     - 查看终端中是否有错误信息',
      '',
      '=== 调试信息结束 ==='
    ].join('\n');

    // 显示调试信息
    vscode.workspace.openTextDocument({
      content: debugInfo,
      language: 'plaintext'
    }).then(doc => {
      vscode.window.showTextDocument(doc);
    });

    // 详细的控制台日志
    this.logger('=== 详细会话状态调试 ===');
    this.logger(`SessionManager会话数: ${allSessions.length}`);
    this.logger(`ActivityStore会话数: ${activityStoreSessions.length}`);
    this.logger(`当前会话: ${currentSession ? currentSession.id : 'None'}`);
    this.logger(`增强架构: ${vscode.workspace.getConfiguration('siiCli').get('experimental.enhancedArchitecture', false)}`);
    this.logger(`全局筛选: ${globalFilterSummary.description}`);
    this.logger(`IDE Server端口: ${this.ideServer?.getPort() || 'Unknown'}`);

    // 强制刷新所有视图
    this.refreshAllProviders();
    this.logger('✅ 已刷新所有UI组件');
  }

  /**
   * 获取近期活动用于调试
   */
  private getRecentActivityForDebug(): string[] {
    const activity: string[] = [];
    
    // 最近的会话创建
    const recentSessions = this.activityStore.getSessions()
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 3);
    
    if (recentSessions.length > 0) {
      activity.push('最近会话:');
      recentSessions.forEach((session, i) => {
        const timeStr = new Date(session.createdAt).toLocaleString();
        activity.push(`  ${i + 1}. [${timeStr}] ${session.metadata.name || session.id.slice(-8)} (${session.status})`);
      });
    }
    
    activity.push('');
    
    // 最近的命令
    const recentCommands = this.activityStore.getCommands()
      .sort((a, b) => b.startedAt - a.startedAt)
      .slice(0, 3);
    
    if (recentCommands.length > 0) {
      activity.push('最近命令:');
      recentCommands.forEach((cmd, i) => {
        const timeStr = new Date(cmd.startedAt).toLocaleString();
        const sessionName = this.activityStore.getSession(cmd.sessionId)?.metadata.name || 'Unknown';
        activity.push(`  ${i + 1}. [${timeStr}] ${cmd.text} (${cmd.status}, ${sessionName})`);
      });
    } else {
      activity.push('最近命令: 无');
    }
    
    return activity;
  }
}