/**
 * Enhanced File Watcher Manager - 基于新架构的简化实现
 * 移除冗余的向后兼容代码，专注于核心功能：
 * 1. 统一会话管理
 * 2. 文件变更追踪  
 * 3. CLI diff 展示（核心功能）
 */

import * as vscode from 'vscode';
import { ActivityStore } from './activity-store';
import { SessionManager, ISessionManager, SessionCreationOptions } from './session-manager';
import { IActivityStore, Session, FileChange } from './activity-store-types';
import { EnhancedFileChangesProvider } from './enhanced-file-changes-provider';
import { EnhancedSessionsProvider } from './enhanced-sessions-provider';
import { EnhancedCommandsProvider } from './enhanced-commands-provider';
import { GlobalSessionFilter } from './global-session-filter';
import { EnhancedDiffDisplayManager } from './enhanced-diff-display-manager';
import { EnhancedFileChangeDetector } from './enhanced-file-change-detector';
import { SmartNotificationManager } from './smart-notification-manager';
import { SIIEnhancedFileChange } from './sii-cli-types';
import { FileChange as LegacyFileChange, IFeature, EnhancedChangeSource } from './types';
import { Command } from './activity-store-types';


export class EnhancedFileWatcherManager implements IFeature {
  readonly id = 'enhanced-file-watcher';
  readonly name = 'Enhanced File Watcher';
  readonly description = 'Session-centric file monitoring with simplified architecture';

  // 核心组件
  private activityStore: IActivityStore;
  private sessionManager: ISessionManager;
  
  // 完整的 UI 组件
  private fileChangesProvider: EnhancedFileChangesProvider;
  private sessionsProvider: EnhancedSessionsProvider;
  private commandsProvider: EnhancedCommandsProvider;
  private globalSessionFilter: GlobalSessionFilter;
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
    private readonly ideServer?: { onSIIFileChange: vscode.Event<SIIEnhancedFileChange> }
  ) {
    this.logger('Enhanced File Watcher Manager initializing (simplified architecture)...');

    // 初始化核心架构
    this.activityStore = new ActivityStore(this.logger);
    this.sessionManager = new SessionManager(this.activityStore, this.logger, this._context);

    // 初始化完整的 UI 组件
    this.fileChangesProvider = new EnhancedFileChangesProvider(this.activityStore, this.sessionManager, this.logger);
    this.sessionsProvider = new EnhancedSessionsProvider(this.activityStore, this.sessionManager, this.logger);
    this.commandsProvider = new EnhancedCommandsProvider(this.activityStore, this.sessionManager, this.logger);
    this.globalSessionFilter = new GlobalSessionFilter(this.activityStore, this.sessionManager, this.logger);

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
    
    // 设置全局会话筛选器事件监听
    this.setupGlobalFilterEvents();

    // 启动文件监控
    await this.startFileWatching();

    // 启动定期清理任务
    this.startPeriodicCleanup();

    // 保存disposables
    this.disposables.forEach(disposable => context.subscriptions.push(disposable));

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
    this.fileChangesView = vscode.window.createTreeView('siiCliFileChanges', {
      treeDataProvider: this.fileChangesProvider,
      showCollapseAll: true
    });

    this.sessionsView = vscode.window.createTreeView('siiCliSessions', {
      treeDataProvider: this.sessionsProvider,
      showCollapseAll: true
    });

    this.commandsView = vscode.window.createTreeView('siiCliCommands', {
      treeDataProvider: this.commandsProvider,
      showCollapseAll: true
    });
  }

  private setupEventListeners(): void {
    // 监听会话变化
    this.sessionManager.onSessionChanged(({ session, action }) => {
      this.logger(`Session ${action}: ${session.id}`);
      this.updateContextVariables();
    });

    // 监听数据变化
    this.activityStore.on('fileChanged', (change) => {
      this.logger(`File changed: ${change.fileUri.fsPath} (${change.changeType})`);
    });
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
    const currentSession = this.sessionManager.getCurrentSession();
    
    // 使用增强的源识别逻辑
    const standardizedSource = this.standardizeEventSource(legacyChange.source, legacyChange.filePath);
    
    const change: FileChange = {
      id: this.generateId('fc'),
      fileUri: vscode.Uri.file(legacyChange.filePath),
      changeType: this.mapLegacyChangeType(legacyChange.changeType),
      timestamp: legacyChange.timestamp,
      source: standardizedSource,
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

  private handleEnhancedFileChange(enhancedChange: any): void {
    // 这里处理来自 SII CLI 的增强文件变化
    this.logger(`Enhanced SII CLI file change: ${JSON.stringify(enhancedChange, null, 2)}`);
    
    // 获取或创建会话
    const sessionId = enhancedChange.sourceDetails?.sessionId;
    let session: Session;
    if (sessionId) {
      // 在所有会话中查找
      const allSessions = this.sessionManager.getAllSessions();
      session = allSessions.find(s => s.id === sessionId) || 
                this.sessionManager.getCurrentSession() || 
                this.createDefaultSession();
    } else {
      session = this.sessionManager.getCurrentSession() || this.createDefaultSession();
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
          this.sessionManager.setCurrentSession(selected.sessionId);
        }
      }
    );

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

    // 全局会话筛选器命令
    const showSessionFilterCmd = vscode.commands.registerCommand(
      'sii-cli.sessionFilter.showQuickPick',
      async () => {
        await this.globalSessionFilter.showSessionFilterQuickPick();
      }
    );

    this.disposables.push(createSessionCmd, switchSessionCmd, showDiffCmd, showSessionFilterCmd);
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
    
    if (enabled) {
      try {
        await this.detector.startWatching();
        this.logger('File detector started');
      } catch (error) {
        this.logger(`Error starting file detector: ${error}`);
      }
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
    const currentSession = this.sessionManager.getCurrentSession();
    vscode.commands.executeCommand('setContext', 'siiCli.session.current', currentSession?.id);
    vscode.commands.executeCommand('setContext', 'siiCli.session.hasActive', !!currentSession);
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
      this.sessionManager.setCurrentSession(sessionId);
    });

    this.disposables.push(filterChangedDisposable, sessionSelectedDisposable);
  }

  // === 辅助方法 ===

  private generateId(prefix: string): string {
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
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
    const currentSession = this.sessionManager.getCurrentSession();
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
}