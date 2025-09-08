/**
 * Enhanced File Watcher Manager - 基于新架构的简化实现
 * 移除冗余的向后兼容代码，专注于核心功能：
 * 1. 统一会话管理
 * 2. 文件变更追踪  
 * 3. CLI diff 展示（核心功能）
 */

import * as path from 'path';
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
import { ChangeSource, EnhancedChangeSource, FileChangeType, IFeature, FileChange as TypesFileChange } from './types';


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
  
  // 🔧 新增：pending操作映射，用于operationId→callId关联
  private pendingOperations = new Map<string, { filePath: string; afterHash: string }>();
  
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

    // 保留核心功能组件，尝试获取VSCodeDiffService实例
    const vscodeService = this.getVSCodeDiffService();
    this.diffManager = new EnhancedDiffDisplayManager(this.logger, vscodeService);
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

  /**
   * 尝试获取VSCodeDiffService实例（优化diff显示，无临时文件）
   */
  private getVSCodeDiffService(): any | undefined {
    try {
      // ✅ 修复：直接创建VSCodeDiffService实例，使用VSCode官方API
      const { VSCodeDiffService } = require('../../services/vscode-diff-service');
      const vscodeService = new VSCodeDiffService(this.logger);
      
      this.logger('✅ VSCodeDiffService创建成功: 使用虚拟文档提供器（无临时文件）');
      return vscodeService;
    } catch (error) {
      this.logger(`❌ VSCodeDiffService创建失败，回退到临时文件方案: ${error}`);
      return undefined;
    }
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
    // ❌ 临时注释Legacy事件监听，避免与Enhanced重复处理
    // 监听基础文件变化
    // const fileChangeDisposable = this.detector.onFileChange(change => {
    //   this.handleLegacyFileChange(change);
    // });
    // this.disposables.push(fileChangeDisposable);

    // 监听增强的文件变化（SII CLI）
    if (this.detector.onEnhancedFileChange) {
      const enhancedChangeDisposable = this.detector.onEnhancedFileChange(change => {
        this.handleEnhancedFileChange(change);
      });
      this.disposables.push(enhancedChangeDisposable);
      this.logger('✅ Enhanced file change handler setup complete - Legacy handler disabled to avoid duplicates');
    }

    // 监听配置变化
    const configDisposable = vscode.workspace.onDidChangeConfiguration(event => {
      if (event.affectsConfiguration('siiCli.fileWatcher')) {
        this.handleConfigurationChange();
      }
    });
    this.disposables.push(configDisposable);
  }

  private handleLegacyFileChange(legacyChange: TypesFileChange): void {
    // ❌ 临时注释：Legacy事件通常没有明确的sessionId，不要使用UI状态
    // const currentSession = this.sessionManager.getSelectedSessionForUI();
    
    // 使用增强的源识别逻辑  
    const sourceForStandardization = this.mapChangeSourceToLegacyString(legacyChange.source);
    const standardizedSource = this.standardizeEventSource(sourceForStandardization, legacyChange.filePath);
    
    const change: FileChange = {
      id: this.generateId('fc'),
      fileUri: vscode.Uri.file(legacyChange.filePath),
      changeType: this.mapFileChangeTypeToActivityStore(legacyChange.changeType),
      timestamp: legacyChange.timestamp,
      source: standardizedSource,
      trustLevel: standardizedSource === 'CLI' ? 'CLI_CONFIRMED' : 'USER_MANUAL',
      size: legacyChange.size,
      // ✅ 修复：Legacy事件设为undefined，因为没有明确的sessionId
      sessionId: undefined,
      // ✅ 修复：没有明确sessionId就不创建命令关联
      commandId: undefined
      // commandId: this.findActiveCommandForSession(currentSession?.id)
    };

    this.activityStore.recordFileChange(change);
    
    // 记录源识别日志
    this.logger(`Legacy file change recorded: ${legacyChange.filePath} -> ${standardizedSource} (session: undefined, command: none)`);
    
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
    } else if (event.type === 'cli-command-record') {
      // 🔧 新增：处理CLI命令记录事件
      this.handleCliCommandRecord(event);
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

  /**
   * 🔧 新增：处理CLI命令记录事件
   */
  private handleCliCommandRecord(event: any): void {
    this.logger(`[CLI-COMMAND-RECORD] Processing command record: ${event.command}`);
    this.logger(`  - Operation Type: ${event.operationType}`);
    this.logger(`  - Session ID: ${event.sessionId || 'none'}`);
    this.logger(`  - Status: ${event.status || 'unknown'}`);
    this.logger(`  - Working Directory: ${event.workingDirectory || 'unknown'}`);

    try {
      // 确保会话存在
      let sessionId = event.sessionId;
      if (!sessionId) {
        // 如果没有sessionId，尝试获取当前活跃会话或创建默认会话
        const activeSessions = this.activityStore.getSessions().filter(s => s.status === 'active');
        if (activeSessions.length > 0) {
          sessionId = activeSessions[0].id;
          this.logger(`[CLI-COMMAND-RECORD] Using active session: ${sessionId}`);
        } else {
          // 创建临时会话
          sessionId = `cli-session-${Date.now()}`;
          this.logger(`[CLI-COMMAND-RECORD] Creating temporary session: ${sessionId}`);
        }
      }

      // 记录命令到ActivityStore
      const command = this.activityStore.startCommand({
        id: `cmd-${Date.now()}-${Math.random().toString(36).substring(2, 11)}`,
        sessionId: sessionId,
        text: event.command,
        startedAt: event.timestamp || Date.now(),
        completedAt: event.timestamp || Date.now(),
        metadata: {
          operationType: event.operationType
        }
      });

      // 立即结束命令（因为shell命令已经执行完成）
      this.activityStore.endCommand(
        command.id,
        event.status === 'success' ? 'success' : 'failed'
      );

      this.logger(`[CLI-COMMAND-RECORD] ✅ Command recorded: ${command.id}`);

      // 刷新命令历史视图
      this.commandsProvider.refresh();

    } catch (error) {
      this.logger(`[CLI-COMMAND-RECORD] ❌ Failed to record command: ${error}`);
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

    // ✅ 修复：严格基于CLI事件中的sessionId，不回退到UI状态
    const sessionId = enhancedChange.sourceDetails?.sessionId || enhancedChange.siiContext?.sessionId;
    let actualSessionId: string | undefined;
    
    if (sessionId) {
      // 验证sessionId是否存在于已知会话中
      const allSessions = this.sessionManager.getAllSessions();
      const session = allSessions.find(s => s.id === sessionId);
      if (session) {
        actualSessionId = sessionId;
        this.logger(`✅ Found existing session for sessionId: ${sessionId}`);
      } else {
        // 🔧 修复：对于虚假CLI sessionId，尝试映射到真实VSCode会话
        if (sessionId && sessionId.startsWith('cli-diff-session-')) {
          // 这是diff-api生成的虚假sessionId，映射到最近的CLI会话
          const activeSessions = this.sessionManager.getActiveSessions()
            .filter(s => s.metadata.startedFromCLI && s.type === 'terminal');
          if (activeSessions.length > 0) {
            const mostRecent = activeSessions.sort((a, b) => b.createdAt - a.createdAt)[0];
            actualSessionId = mostRecent.id;
            this.logger(`🔧 Mapped fake sessionId ${sessionId} to most recent CLI session: ${actualSessionId}`);
          } else {
            actualSessionId = undefined;
            this.logger(`⚠️ Fake sessionId ${sessionId} cannot be mapped, no CLI sessions active`);
          }
        } else {
          actualSessionId = undefined;
          this.logger(`⚠️ SessionId ${sessionId} not found in existing sessions, setting to undefined`);
        }
      }
    } else {
      // 没有sessionId就设为undefined，不要猜测
      actualSessionId = undefined;
      this.logger(`⚠️ No sessionId in CLI event, setting to undefined`);
    }

    // 🔧 关键重构：按照GPT-5设计，优先使用operationId→callId映射
    let callId: string | undefined;
    
    // 第一优先级：直接从siiContext获取callId
    if (enhancedChange.siiContext?.callId) {
      callId = enhancedChange.siiContext.callId;
      this.logger(`🔧 [OPERATION-MAPPING] Found direct callId: ${callId}`);
    }
    // 第二优先级：通过operationId在IDE server的registry中查找
    else if (enhancedChange.siiContext?.operationId && this.ideServer) {
      // IDE server会维护operationId→callId映射，这里暂时先记录
      this.logger(`🔧 [OPERATION-MAPPING] Found operationId: ${enhancedChange.siiContext.operationId}, callId lookup needed`);
    }
    // 第三优先级：基于文件路径+内容哈希的兜底匹配
    else {
      const filePath = enhancedChange.filePath || enhancedChange.base?.filePath;
      const newContent = enhancedChange.newContent || enhancedChange.siiContext?.diff?.after || '';
      if (filePath && newContent) {
        const afterHash = require('crypto').createHash('sha256').update(newContent).digest('hex');
        
        // 在pendingOperations中查找匹配的callId
        for (const [pendingCallId, pendingInfo] of this.pendingOperations.entries()) {
          if (pendingInfo.filePath === filePath && pendingInfo.afterHash === afterHash) {
            callId = pendingCallId;
            this.logger(`🔧 [HASH-MAPPING] Found callId via hash: ${callId} (${afterHash.substring(0, 8)}...)`);
            // 清理已匹配的pending项
            this.pendingOperations.delete(pendingCallId);
            break;
          }
        }
      }
    }
    
    // 如果找到了callId，更新现有命令而不是创建新命令
    let commandId: string | undefined;
    if (callId) {
      const existingCommand = this.activityStore.getCommand(callId);
      if (existingCommand) {
        // 🔧 关键：更新现有命令的operationDiff，不创建新命令
        existingCommand.metadata.operationDiff = this.extractOperationDiff(enhancedChange);
        commandId = callId;
        this.logger(`🔧 [COMMAND-UPDATE] Updated existing command ${callId} with operationDiff`);
      } else {
        this.logger(`⚠️ [COMMAND-UPDATE] Command ${callId} not found, falling back to old logic`);
      }
    }
    
    // 只有在没有找到callId时才使用旧的命令创建逻辑（降级兜底）
    if (!commandId && actualSessionId) {
      const commandText = this.extractRealCommandText(enhancedChange);
      commandId = this.getOrCreateCommandForChange(actualSessionId, commandText, enhancedChange);
      this.logger(`🔧 [FALLBACK] Used time-window matching as fallback: ${commandId}`);
      
      // 🔧 关键修复：确保降级路径创建的命令也有operationDiff兜底
      if (commandId) {
        const fallbackCommand = this.activityStore.getCommand(commandId);
        if (fallbackCommand) {
          fallbackCommand.metadata.operationDiff = this.extractOperationDiff(enhancedChange);
          this.logger(`🔧 [FALLBACK-DIFF] Added operationDiff to fallback command: ${commandId}`);
        }
      }
    }

    // 🔧 调试：检查增强变更数据
    this.logger(`[ENHANCED-CHANGE] Processing file: ${enhancedChange.filePath || enhancedChange.base?.filePath}`);
    this.logger(`[ENHANCED-CHANGE] Direct originalContent: ${!!enhancedChange.originalContent} (${enhancedChange.originalContent?.length || 0} chars)`);
    this.logger(`[ENHANCED-CHANGE] Direct newContent: ${!!enhancedChange.newContent} (${enhancedChange.newContent?.length || 0} chars)`);
    this.logger(`[ENHANCED-CHANGE] SII diff.before: ${!!enhancedChange.siiContext?.diff?.before} (${enhancedChange.siiContext?.diff?.before?.length || 0} chars)`);
    this.logger(`[ENHANCED-CHANGE] SII diff.after: ${!!enhancedChange.siiContext?.diff?.after} (${enhancedChange.siiContext?.diff?.after?.length || 0} chars)`);

    // 创建标准化的文件变更记录
    const originalContent = enhancedChange.originalContent || enhancedChange.siiContext?.diff?.before;
    const newContent = enhancedChange.newContent || enhancedChange.siiContext?.diff?.after;

    this.logger(`[ENHANCED-CHANGE] Final originalContent: ${!!originalContent} (${originalContent?.length || 0} chars)`);
    this.logger(`[ENHANCED-CHANGE] Final newContent: ${!!newContent} (${newContent?.length || 0} chars)`);

    // 🔧 修复：确保文件路径正确处理
    const filePath = enhancedChange.filePath || enhancedChange.base?.filePath;
    if (!filePath || filePath === 'unknown') {
      this.logger(`❌ [ENHANCED-CHANGE] Invalid file path, skipping: ${JSON.stringify(enhancedChange)}`);
      return;
    }

    const change: FileChange = {
      id: this.generateId('fc'),
      fileUri: vscode.Uri.file(filePath),
      changeType: this.mapLegacyChangeType(enhancedChange.changeType || enhancedChange.base?.changeType || 'modified'),
      timestamp: enhancedChange.timestamp || Date.now(),
      source: 'CLI', // 增强变更都来自 CLI
      trustLevel: 'CLI_CONFIRMED', // 增强变更都来自 CLI，设为已确认
      size: enhancedChange.size || this.calculateContentSize(enhancedChange.newContent),
      sessionId: actualSessionId,  // ✅ 使用明确的sessionId或undefined
      commandId: callId,  // 🔧 关键：使用找到的callId作为commandId
      originalContent: originalContent,
      newContent: newContent
    };

    this.activityStore.recordFileChange(change);
    
    this.logger(`Enhanced file change recorded: ${change.fileUri.fsPath} (session: ${actualSessionId || 'undefined'}, command: ${commandId || 'none'})`);

    // 显示 diff（核心功能）
    this.showSIICliDiff(enhancedChange);
  }

  private async showSIICliDiff(enhancedChange: any): Promise<void> {
    try {
      // 🔧 修复：确保文件路径有效
      const filePath = enhancedChange.filePath || enhancedChange.base?.filePath;
      if (!filePath || filePath === 'unknown') {
        this.logger(`❌ Cannot show diff for invalid file path: ${JSON.stringify(enhancedChange)}`);
        return;
      }

      // 🔧 修复：获取原始内容和新内容
      const originalContent = enhancedChange.originalContent || enhancedChange.siiContext?.diff?.before;
      const newContent = enhancedChange.newContent || enhancedChange.siiContext?.diff?.after;

      this.logger(`🔍 显示${filePath}的差异：`);
      this.logger(`  - 原始内容可用：${!!originalContent} (${originalContent?.length || 0} chars)`);
      this.logger(`  - 新内容可用：${!!newContent} (${newContent?.length || 0} chars)`);

      // 转换为 Legacy 格式，包含完整的内容数据
      // 🔧 修复：根据原始内容判断是创建还是修改
      const isNewFile = !originalContent || originalContent.length === 0;
      const changeType = isNewFile ? FileChangeType.CREATED : FileChangeType.MODIFIED;

      const legacyChange: TypesFileChange = {
        filePath: filePath,
        changeType: changeType,
        timestamp: enhancedChange.timestamp || Date.now(),
        source: ChangeSource.SII_CLI,
        size: newContent?.length || 0,
        // 🔧 关键修复：包含原始内容和新内容
        originalContent: originalContent,
        newContent: newContent
      };

      await this.diffManager.showDiff(legacyChange, {
        title: `${path.basename(filePath)} - SII CLI Changes`,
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
        try {
          this.logger(`🔍 显示文件变更diff: ${fileChange.fileUri.fsPath} (${fileChange.changeType})`);
          
          // 🔧 关键修复：优先使用FileChange中的原始内容和新内容进行增量显示
          if (fileChange.originalContent !== undefined && fileChange.newContent !== undefined) {
            this.logger(`  - 使用FileChange中的增量数据显示diff`);
            this.logger(`  - 原始内容: ${fileChange.originalContent?.length || 0} chars`);
            this.logger(`  - 新内容: ${fileChange.newContent?.length || 0} chars`);
            
            // 创建包含具体内容的变更对象
            const typesDotTsChange: TypesFileChange = {
              filePath: fileChange.fileUri.fsPath,
              changeType: this.mapActivityStoreChangeTypeToTypesEnum(fileChange.changeType),
              timestamp: fileChange.timestamp,
              source: this.mapActivityStoreSourceToTypesEnum(fileChange.source),
              size: fileChange.size,
              // 🔧 关键：包含具体的增量内容数据
              originalContent: fileChange.originalContent,
              newContent: fileChange.newContent
            };

            await this.diffManager.showDiff(typesDotTsChange, {
              title: `${require('path').basename(fileChange.fileUri.fsPath)} - SII CLI Changes`,
              autoFocus: true
            });
          } 
          // 🔧 回退方案：如果FileChange没有内容数据，尝试从关联的Command获取
          else if (fileChange.commandId) {
            const command = this.activityStore.getCommand(fileChange.commandId);
            if (command?.metadata.operationDiff) {
              this.logger(`  - 使用关联Command中的operationDiff数据显示diff`);
              await this.showOperationDiff(command.metadata.operationDiff, command.text);
            } else {
              this.logger(`  - 没有找到增量数据，回退到文件系统比较`);
              // 回退到原有逻辑
              const typesDotTsChange: TypesFileChange = {
                filePath: fileChange.fileUri.fsPath,
                changeType: this.mapActivityStoreChangeTypeToTypesEnum(fileChange.changeType),
                timestamp: fileChange.timestamp,
                source: this.mapActivityStoreSourceToTypesEnum(fileChange.source),
                size: fileChange.size
              };
              await this.diffManager.showDiff(typesDotTsChange);
            }
          } 
          // 最后的回退方案：使用文件系统比较
          else {
            this.logger(`  - 没有增量数据，回退到文件系统比较`);
            const typesDotTsChange: TypesFileChange = {
              filePath: fileChange.fileUri.fsPath,
              changeType: this.mapActivityStoreChangeTypeToTypesEnum(fileChange.changeType),
              timestamp: fileChange.timestamp,
              source: this.mapActivityStoreSourceToTypesEnum(fileChange.source),
              size: fileChange.size
            };
            await this.diffManager.showDiff(typesDotTsChange);
          }
        } catch (error) {
          this.logger(`❌ 显示diff失败: ${error}`);
          vscode.window.showErrorMessage(`Failed to show diff: ${error}`);
        }
      }
    );
    this.disposables.push(showDiffCmd);

    // ✅ 新增：会话内文件变更对比
    const compareSessionFileChangesCmd = vscode.commands.registerCommand(
      'siiCli.compareSessionFileChanges',
      async (filePath: string, firstChangeId: string, lastChangeId: string) => {
        try {
          this.logger(`会话内文件对比: ${filePath} (${firstChangeId} -> ${lastChangeId})`);
          
          const firstChange = this.activityStore.getFileChange(firstChangeId);
          const lastChange = this.activityStore.getFileChange(lastChangeId);
          
          if (!firstChange || !lastChange) {
            vscode.window.showErrorMessage('无法找到对应的文件变更记录');
            return;
          }
          
          // 创建对比用的文件变更对象
          const sessionCompareChange: TypesFileChange = {
            filePath: filePath,
            changeType: FileChangeType.MODIFIED,
            timestamp: Date.now(),
            source: ChangeSource.SII_CLI,
            size: 0,
            originalContent: firstChange.originalContent || '',
            newContent: lastChange.newContent || '(最终状态)'
          };

          await this.diffManager.showDiff(sessionCompareChange, {
            title: `${path.basename(filePath)} - 会话内变更 (${new Date(firstChange.timestamp).toLocaleTimeString()} → ${new Date(lastChange.timestamp).toLocaleTimeString()})`,
            leftTitle: '会话开始',
            rightTitle: '会话结束'
          });
          
        } catch (error) {
          this.logger(`会话内文件对比失败: ${error}`);
          vscode.window.showErrorMessage(`会话内文件对比失败: ${error}`);
        }
      }
    );
    this.disposables.push(compareSessionFileChangesCmd);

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

    // ✅ 添加文件变更视图模式切换命令
    const switchFileChangesViewCmd = vscode.commands.registerCommand(
      'sii-cli.fileChanges.switchViewMode',
      async () => {
        try {
          const currentMode = this.fileChangesProvider.getViewMode();
          const options = [
            { label: '📁 按文件分组', description: '相同文件的变更归类在一起', value: 'BY_FILE' },
            { label: '⏰ 按时间排序', description: '按变更时间倒序显示', value: 'BY_TIME' },
            { label: '🔍 按来源分组', description: '按变更来源(CLI/USER)分组', value: 'BY_SOURCE' },
            { label: '🎯 按会话分组', description: '按CLI会话分组显示', value: 'BY_SESSION' }
          ];

          const current = options.find(opt => opt.value === currentMode);
          if (current) {
            current.label = `✅ ${current.label}`;
          }

          const selected = await vscode.window.showQuickPick(options, {
            placeHolder: '选择文件变更的显示模式',
            title: '文件变更视图模式'
          });

          if (selected && selected.value !== currentMode) {
            this.fileChangesProvider.setViewMode(selected.value as any);
            vscode.window.showInformationMessage(`已切换到: ${selected.label.replace('✅ ', '')}`);
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          vscode.window.showErrorMessage(`Failed to switch view mode: ${message}`);
        }
      }
    );
    this.disposables.push(switchFileChangesViewCmd);

    // ✅ 添加文件变更筛选器命令
    const switchFileChangesFilterCmd = vscode.commands.registerCommand(
      'sii-cli.fileChanges.switchFilter',
      async () => {
        try {
          const currentFilter = this.fileChangesProvider.getFilter();
          const options = [
            { label: '🌍 显示所有变更', description: '显示来自CLI和用户的所有文件变更', value: 'ALL' },
            { label: '🤖 仅CLI变更', description: '只显示来自SII CLI的文件变更', value: 'CLI_ONLY' },
            { label: '👤 仅用户变更', description: '只显示用户手动的文件变更', value: 'USER_ONLY' },
            { label: '🎯 当前会话', description: '只显示当前选中会话的变更', value: 'CURRENT_SESSION' }
          ];

          const current = options.find(opt => opt.value === currentFilter);
          if (current) {
            current.label = `✅ ${current.label}`;
          }

          const selected = await vscode.window.showQuickPick(options, {
            placeHolder: '选择要显示的文件变更类型',
            title: '文件变更筛选器'
          });

          if (selected && selected.value !== currentFilter) {
            this.fileChangesProvider.setFilter(selected.value as any);
            vscode.window.showInformationMessage(`已切换到: ${selected.label.replace('✅ ', '')}`);
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          vscode.window.showErrorMessage(`Failed to switch filter: ${message}`);
        }
      }
    );
    this.disposables.push(switchFileChangesFilterCmd);

    // 🔧 新增：用户确认工具调用命令
    const approveToolCallCmd = vscode.commands.registerCommand(
      'siiCli.approveToolCall',
      async (commandId: string) => {
        await this.handleApproveToolCall(commandId);
      }
    );
    this.disposables.push(approveToolCallCmd);

    // 🔧 新增：用户取消工具调用命令
    const cancelToolCallCmd = vscode.commands.registerCommand(
      'siiCli.cancelToolCall', 
      async (commandId: string) => {
        await this.handleCancelToolCall(commandId);
      }
    );
    this.disposables.push(cancelToolCallCmd);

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

    // ✅ 显示命令输出（run_shell 命令）
    const showCommandOutputCmd = vscode.commands.registerCommand(
      'siiCli.showCommandOutput',
      async (commandId: string) => {
        const command = this.activityStore.getCommand(commandId);
        if (!command) {
          vscode.window.showErrorMessage(`Command not found: ${commandId}`);
          return;
        }

        // 🔧 "好品味"方案：直接展示完整的工具调用和结果数据，无复杂解析
        const sections = [];
        
        sections.push('=== COMMAND OVERVIEW ===');
        sections.push(`Display Text: ${command.text}`);
        sections.push(`Status: ${command.status}`);
        const duration = command.endedAt ? command.endedAt - command.startedAt : 0;
        sections.push(`Duration: ${duration}ms`);
        sections.push(`Started: ${new Date(command.startedAt).toLocaleString()}`);
        if (command.endedAt) {
          sections.push(`Ended: ${new Date(command.endedAt).toLocaleString()}`);
        }
        sections.push('');

        // 显示原始工具调用数据
        if (command.metadata.rawToolCall) {
          sections.push('=== TOOL CALL DETAILS ===');
          sections.push(JSON.stringify(command.metadata.rawToolCall, null, 2));
          sections.push('');
        }

        // 显示原始工具结果数据  
        if (command.metadata.rawToolResult) {
          sections.push('=== TOOL RESULT ===');
          sections.push(JSON.stringify(command.metadata.rawToolResult, null, 2));
        } else {
          sections.push('=== TOOL RESULT ===');
          sections.push('No tool result data available');
        }

        const outputText = sections.join('\n');

        // 直接显示JSON格式的完整数据，无需复杂处理
        const doc = await vscode.workspace.openTextDocument({
          content: outputText,
          language: 'json'
        });
        await vscode.window.showTextDocument(doc, {
          preview: true,
          viewColumn: vscode.ViewColumn.Beside
        });
      }
    );
    this.disposables.push(showCommandOutputCmd);

    // ✅ 显示命令文件差异（write_file/edit_file 命令）
    const showCommandDiffCmd = vscode.commands.registerCommand(
      'siiCli.showCommandDiff',
      async (commandId: string) => {
        const command = this.activityStore.getCommand(commandId);
        if (!command) {
          vscode.window.showErrorMessage(`Command not found: ${commandId}`);
          return;
        }

        // 🔧 关键修复：使用Command中存储的operationDiff而不是FileChange的总状态
        this.logger(`🔧 [SHOW-COMMAND-DIFF] Processing command: ${command.text} (${commandId})`);
        this.logger(`🔧 [SHOW-COMMAND-DIFF] Command metadata keys: ${Object.keys(command.metadata)}`);
        this.logger(`🔧 [SHOW-COMMAND-DIFF] operationType: ${command.metadata.operationType}`);
        
        const operationDiff = command.metadata.operationDiff;
        this.logger(`🔧 [SHOW-COMMAND-DIFF] operationDiff available: ${!!operationDiff}`);
        
        if (!operationDiff) {
          this.logger(`🔧 [SHOW-COMMAND-DIFF] ❌ No operationDiff found in command metadata`);
          this.logger(`🔧 [SHOW-COMMAND-DIFF] Full metadata: ${JSON.stringify(command.metadata, null, 2)}`);
          vscode.window.showInformationMessage('No operation diff data available for this command');
          return;
        }

        this.logger(`🔍 显示命令${command.text}的具体操作差异：`);
        this.logger(`  - 文件路径: ${operationDiff.filePath}`);
        this.logger(`  - 变更类型: ${operationDiff.changeType}`);
        this.logger(`  - 操作前内容: ${!!operationDiff.before} (${operationDiff.before?.length || 0} chars)`);
        this.logger(`  - 操作后内容: ${!!operationDiff.after} (${operationDiff.after?.length || 0} chars)`);

        // 使用operationDiff中的具体数据创建虚拟diff显示
        await this.showOperationDiff(operationDiff, command.text);
      }
    );
    this.disposables.push(showCommandDiffCmd);

    // ✅ 跨会话文件比较
    const compareFileAcrossSessionsCmd = vscode.commands.registerCommand(
      'siiCli.compareFileAcrossSessions',
      async (filePath: string, sessionIds: string[]) => {
        const sessions = sessionIds.map(id => this.activityStore.getSession(id)).filter((s): s is NonNullable<typeof s> => s !== undefined);
        
        if (sessions.length < 2) {
          vscode.window.showErrorMessage('Need at least 2 sessions to compare');
          return;
        }

        // 显示会话选择器
        const items = sessions.map(session => ({
          label: session.metadata.name || session.id.slice(-8),
          description: `${session.type} • ${session.status}`,
          detail: session.rootUri.fsPath,
          sessionId: session.id
        }));

        const firstSession = await vscode.window.showQuickPick(items, {
          placeHolder: 'Select first session (baseline)'
        });

        if (!firstSession) {
          return;
        }

        const remainingItems = items.filter(item => item.sessionId !== firstSession.sessionId);
        const secondSession = await vscode.window.showQuickPick(remainingItems, {
          placeHolder: 'Select second session (comparison)'
        });

        if (!secondSession) {
          return;
        }

        // 目前显示信息提示，实际的跨会话diff需要更复杂的实现
        vscode.window.showInformationMessage(
          `File comparison between sessions:\n` +
          `File: ${require('path').basename(filePath)}\n` +
          `Session 1: ${firstSession.label}\n` +
          `Session 2: ${secondSession.label}\n\n` +
          `Cross-session diff is not yet implemented.`
        );
      }
    );
    this.disposables.push(compareFileAcrossSessionsCmd);

    // ✅ 显示文件变更历史
    const showFileHistoryCmd = vscode.commands.registerCommand(
      'siiCli.showFileHistory',
      async (filePath: string, changes: any[]) => {
        const fileName = require('path').basename(filePath);
        const sortedChanges = changes.sort((a, b) => b.timestamp - a.timestamp);
        
        const items = sortedChanges.map((change, index) => ({
          label: `#${index + 1} ${new Date(change.timestamp).toLocaleString()}`,
          description: `${change.changeType} • ${change.source}`,
          detail: change.sessionId ? 
            `Session: ${this.activityStore.getSession(change.sessionId)?.metadata.name || change.sessionId.slice(-8)}` :
            'No session',
          change
        }));

        const selected = await vscode.window.showQuickPick(items, {
          placeHolder: `Select version of ${fileName} to view diff`
        });

        if (selected) {
          const legacyChange = {
            filePath: selected.change.fileUri.fsPath,
            changeType: 'modified' as any,
            timestamp: selected.change.timestamp,
            source: selected.change.source.toLowerCase() as any,
            size: selected.change.size
          };
          await this.diffManager.showDiff(legacyChange);
        }
      }
    );
    this.disposables.push(showFileHistoryCmd);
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

  private mapLegacyChangeType(type: 'created' | 'modified' | 'deleted'): FileChange['changeType'] {
    switch (type) {
      case 'created': return 'add';
      case 'modified': return 'modify';
      case 'deleted': return 'delete';
      default: return 'modify';
    }
  }

  /**
   * 将ActivityStore的changeType转换为Legacy格式
   */
  private mapActivityStoreChangeType(type: 'add' | 'modify' | 'delete' | 'rename'): 'created' | 'modified' | 'deleted' {
    switch (type) {
      case 'add': return 'created';
      case 'modify': return 'modified';
      case 'delete': return 'deleted';
      case 'rename': return 'modified'; // 重命名视为修改
      default: return 'modified';
    }
  }

  /**
   * 将ActivityStore的source转换为Legacy格式
   */
  private mapActivityStoreSource(source: 'CLI' | 'USER'): 'sii-cli' | 'user' | 'external' {
    switch (source) {
      case 'CLI': return 'sii-cli';
      case 'USER': return 'user';
      default: return 'user';
    }
  }

  /**
   * 将ActivityStore的changeType转换为types.ts中的FileChangeType枚举
   */
  private mapActivityStoreChangeTypeToTypesEnum(type: 'add' | 'modify' | 'delete' | 'rename'): FileChangeType {
    switch (type) {
      case 'add': return FileChangeType.CREATED;
      case 'modify': return FileChangeType.MODIFIED;
      case 'delete': return FileChangeType.DELETED;
      case 'rename': return FileChangeType.MODIFIED; // 重命名视为修改
      default: return FileChangeType.MODIFIED;
    }
  }

  /**
   * 将ActivityStore的source转换为types.ts中的ChangeSource枚举
   */
  private mapActivityStoreSourceToTypesEnum(source: 'CLI' | 'USER'): ChangeSource {
    switch (source) {
      case 'CLI': return ChangeSource.SII_CLI;
      case 'USER': return ChangeSource.USER;
      default: return ChangeSource.USER;
    }
  }

  /**
   * 将types.ts中的ChangeSource枚举转换为legacy字符串格式
   */
  private mapChangeSourceToLegacyString(source: ChangeSource): 'sii-cli' | 'user' | 'external' {
    switch (source) {
      case ChangeSource.SII_CLI: return 'sii-cli';
      case ChangeSource.USER: return 'user';
      case ChangeSource.EXTERNAL: return 'external';
      default: return 'user';
    }
  }

  /**
   * 将types.ts中的FileChangeType枚举转换为ActivityStore格式
   */
  private mapFileChangeTypeToActivityStore(type: FileChangeType): 'add' | 'modify' | 'delete' | 'rename' {
    switch (type) {
      case FileChangeType.CREATED: return 'add';
      case FileChangeType.MODIFIED: return 'modify';
      case FileChangeType.DELETED: return 'delete';
      default: return 'modify';
    }
  }

  /**
   * 标准化事件源 - 统一识别 CLI/USER
   * 这是事件标准化的核心逻辑
   */
  private standardizeEventSource(originalSource: 'sii-cli' | 'user' | 'external', filePath: string): FileChange['source'] {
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
   * 从增强变更数据中提取真实的命令文本
   */
  private extractRealCommandText(enhancedChange: any): string {
    // 尝试从多个来源获取命令文本
    if (enhancedChange.sourceDetails?.command) {
      return enhancedChange.sourceDetails.command;
    }

    // 从MCP通知中提取
    if (enhancedChange.mcpNotification?.command) {
      return enhancedChange.mcpNotification.command;
    }

    // 从操作类型推断命令文本
    if (enhancedChange.operationType) {
      const fileName = this.getFileNameFromPath(enhancedChange.filePath || enhancedChange.base?.filePath || '');
      switch (enhancedChange.operationType) {
        case 'write_file':
          return `SII CLI create operation (${fileName})`;
        case 'edit_file':
          return `SII CLI modify operation (${fileName})`;
        case 'run_shell':
          return `SII CLI shell operation`;
        default:
          return `SII CLI ${enhancedChange.operationType} operation (${fileName})`;
      }
    }

    // 最后的回退选项
    const fileName = this.getFileNameFromPath(enhancedChange.filePath || enhancedChange.base?.filePath || '');
    return `SII CLI operation (${fileName})`;
  }

  /**
   * 从文件路径中提取文件名
   */
  private getFileNameFromPath(filePath: string): string {
    if (!filePath) {
      return 'unknown';
    }
    return filePath.split('/').pop() || filePath.split('\\').pop() || 'unknown';
  }

  /**
   * 获取或创建命令记录
   */
  private getOrCreateCommandForChange(sessionId: string, commandText: string, enhancedChange?: any): string {
    // ✅ 修复：改进命令匹配逻辑，大幅缩短时间窗口防止重复
    const recentCommands = this.activityStore.getCommands({
      sessionId,
      limit: 3 // 进一步减少查找范围
    });

    // 🔧 修复：进一步缩短到20毫秒时间窗口，避免重复命令创建
    const matchingCommand = recentCommands.find(cmd => {
      const timeDiff = Date.now() - cmd.startedAt;
      const isVeryRecent = timeDiff < 20; // 进一步缩短到20毫秒
      const isSameCommand = cmd.text === commandText;

      // 🔧 增强：基于文件路径+操作类型+内容hash的精确匹配
      const operationType = this.identifyCommandType(commandText);
      const isSameOperationType = cmd.metadata.operationType === operationType;

      // 🔧 新增：基于文件路径的精确匹配
      const filePath = enhancedChange?.filePath || enhancedChange?.base?.filePath;
      const isSameFile = filePath && cmd.metadata.fileOperations?.targetFiles?.includes(filePath);

      return isSameCommand && isVeryRecent && isSameOperationType && (isSameFile || !filePath);
    });
    
    if (matchingCommand) {
      // 更新现有命令的输出信息（如果有）
      if (enhancedChange && enhancedChange.output) {
        this.updateCommandOutput(matchingCommand.id, enhancedChange.output);
      }
      this.logger(`✅ Reusing existing command: ${matchingCommand.text} (${matchingCommand.id})`);
      return matchingCommand.id;
    }
    
    // ✅ 识别命令类型
    const operationType = this.identifyCommandType(commandText);
    
    // ✅ 收集输出日志 
    const output = enhancedChange ? this.collectCommandOutput(enhancedChange) : undefined;
    
    // ✅ 收集文件操作信息
    const fileOperations = enhancedChange ? this.extractFileOperations(enhancedChange, operationType) : undefined;
    
    // ✅ 改进：基于操作类型确定初始状态
    const initialStatus = this.determineInitialCommandStatus(operationType, enhancedChange);
    const now = Date.now();
    
    // 创建新命令 - 每次操作独立记录
    const command: Command = {
      id: this.generateId('cmd'),
      sessionId,
      text: commandText,
      startedAt: now,
      status: initialStatus.status,
      completedAt: initialStatus.status === 'success' ? now : undefined,
      affectedFileIds: [],
      metadata: {
        commandType: 'sii-cli',
        operationType,
        fileOperations,
        processingNote: initialStatus.note,
        // 🔧 关键修复：添加operationDiff用于记录该次操作的具体增量变更
        operationDiff: enhancedChange ? this.extractOperationDiff(enhancedChange) : undefined
      }
    };
    
    this.activityStore.startCommand(command);
    this.logger(`📝 Created new command record: ${commandText} (${command.id}, status: ${command.status}) for session ${sessionId}`);
    
    // ✅ 如果是已完成的操作，立即结束命令
    if (command.status === 'success') {
      setTimeout(() => {
        this.activityStore.endCommand(command.id, 'success', {
          exitCode: 0,
          note: 'File operation completed successfully'
        });
      }, 100); // 短暂延迟确保UI更新
    }
    
    return command.id;
  }
  
  /**
   * 从增强文件变更事件中提取操作的具体diff数据
   */
  private extractOperationDiff(enhancedChange: any): any | undefined {
    this.logger(`🔧 [OPERATION-DIFF] Extracting diff data from enhanced change...`);
    
    const filePath = enhancedChange.filePath || enhancedChange.base?.filePath;
    this.logger(`🔧 [OPERATION-DIFF] File path: ${filePath}`);
    
    if (!filePath || filePath === 'unknown') {
      this.logger(`🔧 [OPERATION-DIFF] ❌ Invalid file path, skipping diff extraction`);
      return undefined;
    }

    // 获取操作前后的内容
    const originalContent = enhancedChange.originalContent || enhancedChange.siiContext?.diff?.before;
    const newContent = enhancedChange.newContent || enhancedChange.siiContext?.diff?.after;
    
    this.logger(`🔧 [OPERATION-DIFF] originalContent available: ${originalContent !== undefined} (${originalContent?.length || 0} chars)`);
    this.logger(`🔧 [OPERATION-DIFF] newContent available: ${newContent !== undefined} (${newContent?.length || 0} chars)`);
    this.logger(`🔧 [OPERATION-DIFF] enhancedChange.siiContext?.diff?.before: ${!!enhancedChange.siiContext?.diff?.before} (${enhancedChange.siiContext?.diff?.before?.length || 0} chars)`);
    this.logger(`🔧 [OPERATION-DIFF] enhancedChange.siiContext?.diff?.after: ${!!enhancedChange.siiContext?.diff?.after} (${enhancedChange.siiContext?.diff?.after?.length || 0} chars)`);
    
    // 确定变更类型
    const isNewFile = !originalContent || originalContent.length === 0;
    const changeType = isNewFile ? 'created' : 'modified';
    
    this.logger(`🔧 [OPERATION-DIFF] Determined changeType: ${changeType} (isNewFile: ${isNewFile})`);
    
    // 只有在有具体内容数据时才返回diff
    if (originalContent !== undefined && newContent !== undefined) {
      const result = {
        filePath: filePath,
        before: originalContent,
        after: newContent,
        changeType: changeType,
        isNewFile: isNewFile,
        timestamp: enhancedChange.timestamp || Date.now()
      };
      this.logger(`🔧 [OPERATION-DIFF] ✅ Successfully extracted operationDiff for ${filePath}`);
      return result;
    }
    
    this.logger(`🔧 [OPERATION-DIFF] ❌ Missing content data, cannot extract operationDiff`);
    return undefined;
  }

  /**
   * 显示操作的具体增量diff（使用虚拟文档方式）
   */
  private async showOperationDiff(operationDiff: any, commandText: string): Promise<void> {
    try {
      const path = require('path');
      const fileName = path.basename(operationDiff.filePath);
      
      // 🔧 关键：使用与SII CLI Changes相同的标题格式确保统一显示
      const title = `${fileName} - SII CLI Changes`;
      
      this.logger(`🔍 显示操作差异: ${title}`);
      this.logger(`  - 命令: ${commandText}`);
      this.logger(`  - 文件: ${operationDiff.filePath}`);
      this.logger(`  - 变更类型: ${operationDiff.changeType}`);
      
      // 创建符合现有机制的legacyChange对象，包含完整的操作前后内容
      const legacyChange: any = {
        filePath: operationDiff.filePath,
        changeType: operationDiff.changeType === 'created' ? 'created' : 'modified',
        timestamp: operationDiff.timestamp,
        source: 'sii-cli',
        size: operationDiff.after?.length || 0,
        // 🔧 关键：包含operationDiff中的具体前后内容，而不是文件系统的当前状态
        originalContent: operationDiff.before,
        newContent: operationDiff.after
      };
      
      // 使用现有的diffManager，它会使用虚拟文档方式显示
      await this.diffManager.showDiff(legacyChange, {
        title: title,
        autoFocus: true
      });
      
    } catch (error) {
      this.logger(`❌ Error showing operation diff: ${error}`);
      vscode.window.showErrorMessage(`Failed to show operation diff: ${error}`);
    }
  }
  
  /**
   * ✅ 根据操作类型确定命令初始状态
   */
  private determineInitialCommandStatus(operationType: string, enhancedChange?: any): { status: 'running' | 'success'; note?: string } {
    // 🔧 修复：所有文件操作都应该立即完成，不保持running状态
    if (operationType === 'write_file' || operationType === 'edit_file') {
      return {
        status: 'success',
        note: 'File operation completed immediately'
      };
    }

    // 🔧 修复：shell命令如果已经有输出，说明已完成
    if (operationType === 'run_shell') {
      const hasOutput = enhancedChange?.output || enhancedChange?.sourceDetails?.output;
      return {
        status: hasOutput ? 'success' : 'running',
        note: hasOutput ? 'Shell command completed' : 'Shell command in progress'
      };
    }

    // 🔧 修复：其他操作默认为立即完成，避免长期pending
    return {
      status: 'success',
      note: 'Operation completed immediately'
    };
  }

  /**
   * ✅ 识别命令操作类型 - 基于实际工具名称
   */
  private identifyCommandType(commandText: string): 'write_file' | 'edit_file' | 'run_shell' | 'other' {
    const lowerText = commandText.toLowerCase();
    
    // 🔧 修复：基于实际CLI工具名称识别
    if (lowerText.includes('write_file')) {  // WriteFileTool.Name = 'write_file'
      return 'write_file';
    }
    
    if (lowerText.includes('replace')) {  // EditTool.Name = 'replace'
      return 'edit_file';
    }
    
    if (lowerText.includes('run_shell_command') || lowerText.includes('shell') || lowerText.includes('bash') || lowerText.includes('exec')) {
      return 'run_shell';
    }
    
    return 'other';
  }

  /**
   * ✅ 收集命令输出日志
   */
  private collectCommandOutput(enhancedChange: any): { stdout: string[], stderr: string[], truncated?: boolean, lastUpdated?: number } | undefined {
    try {
      const stdout: string[] = [];
      const stderr: string[] = [];
      let truncated = false;

      // 从CLI事件中提取输出信息
      const output = enhancedChange.output || enhancedChange.result || enhancedChange.response;
      if (output) {
        if (typeof output === 'string') {
          stdout.push(...this.splitAndLimitOutput(output, 100));
        } else if (output.stdout) {
          stdout.push(...this.splitAndLimitOutput(output.stdout, 100));
        }
        
        if (output.stderr) {
          stderr.push(...this.splitAndLimitOutput(output.stderr, 100));
        }
      }

      // 检查是否被截断
      if (stdout.length >= 100 || stderr.length >= 100) {
        truncated = true;
      }

      if (stdout.length > 0 || stderr.length > 0) {
        return {
          stdout,
          stderr,
          truncated,
          lastUpdated: Date.now()
        };
      }
    } catch (error) {
      this.logger(`Error collecting command output: ${error}`);
    }

    return undefined;
  }

  /**
   * ✅ 分割和限制输出行数
   */
  private splitAndLimitOutput(text: string, maxLines: number): string[] {
    const lines = text.split('\n');
    return lines.slice(-maxLines); // 保留最后N行
  }

  /**
   * ✅ 提取文件操作信息
   */
  private extractFileOperations(enhancedChange: any, operationType: 'write_file' | 'edit_file' | 'run_shell' | 'other'): { targetFiles: string[], operationType: 'create' | 'modify' | 'delete' | 'rename', description?: string } | undefined {
    try {
      const targetFiles: string[] = [];
      let description: string | undefined;

      // 从文件路径提取目标文件
      const filePath = enhancedChange.filePath || enhancedChange.base?.filePath;
      if (filePath) {
        targetFiles.push(filePath);
      }

      // 根据操作类型确定文件操作类型
      let fileOpType: 'create' | 'modify' | 'delete' | 'rename' = 'modify';
      
      if (operationType === 'write_file') {
        fileOpType = enhancedChange.changeType === 'add' ? 'create' : 'modify';
        description = `Write content to file`;
      } else if (operationType === 'edit_file') {
        fileOpType = 'modify';
        description = `Edit file content`;
      } else if (operationType === 'run_shell') {
        // shell命令可能影响多个文件，暂时标记为modify
        fileOpType = 'modify';
        description = `Shell command execution`;
      }

      if (targetFiles.length > 0) {
        return {
          targetFiles,
          operationType: fileOpType,
          description
        };
      }
    } catch (error) {
      this.logger(`Error extracting file operations: ${error}`);
    }

    return undefined;
  }

  /**
   * ✅ 更新命令输出信息
   */
  private updateCommandOutput(commandId: string, newOutput: any): void {
    try {
      const command = this.activityStore.getCommand(commandId);
      if (command && command.metadata) {
        const currentOutput = command.metadata.rawToolResult?.result;
        const updatedOutput = this.mergeCommandOutput(currentOutput, newOutput);
        
        // 更新命令元数据（只有非running状态才能调用endCommand）
        if (command.status !== 'running') {
          this.activityStore.endCommand(commandId, command.status, {
            ...command.metadata,
            rawToolResult: {
              ...command.metadata.rawToolResult,
              result: updatedOutput,
              timestamp: Date.now(),
              status: 'completed'
            }
          });
        } else {
          // 对于running状态，需要直接更新Command对象的metadata
          // 🔧 对于running状态，暂不支持更新输出
          // 这里需要一个updateCommand方法，暂时记录日志
          this.logger(`Cannot update running command ${commandId} through endCommand, need updateCommand method`);
        }
        
        this.logger(`Updated output for command: ${commandId}`);
      }
    } catch (error) {
      this.logger(`Error updating command output: ${error}`);
    }
  }

  /**
   * ✅ 合并命令输出
   */
  private mergeCommandOutput(existing?: any, newOutput?: any): any {
    if (!existing && !newOutput) {return undefined;}
    if (!existing) {return this.collectCommandOutput({ output: newOutput });}
    if (!newOutput) {return existing;}

    // 合并输出，保持行数限制
    const mergedStdout = [...(existing.stdout || [])];
    const mergedStderr = [...(existing.stderr || [])];

    if (newOutput.stdout) {
      mergedStdout.push(...this.splitAndLimitOutput(newOutput.stdout, 50));
    }
    if (newOutput.stderr) {
      mergedStderr.push(...this.splitAndLimitOutput(newOutput.stderr, 50));
    }

    return {
      stdout: mergedStdout.slice(-100), // 保留最后100行
      stderr: mergedStderr.slice(-100),
      truncated: mergedStdout.length > 100 || mergedStderr.length > 100,
      lastUpdated: Date.now()
    };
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

  /**
   * 🔧 新增：处理工具调用事件
   */
  async handleToolCallEvent(toolCallEvent: any): Promise<void> {
    this.logger(`[TOOL-CALL-EVENT] Processing tool call: ${toolCallEvent.callId} (${toolCallEvent.status})`);
    this.logger(`  - Tool Name: ${toolCallEvent.toolName}`);
    this.logger(`  - Session ID: ${toolCallEvent.sessionId || 'none'}`);
    this.logger(`  - Status: ${toolCallEvent.status}`);
    this.logger(`  - Timestamp: ${new Date(toolCallEvent.timestamp).toLocaleString()}`);

    try {
      // 🔧 映射会话ID - 处理多种会话ID格式
      let actualSessionId = toolCallEvent.sessionId;
      
      // 处理假会话ID（如cli-diff-session-xxx） 
      // 🔧 重要：不再依赖UI选择状态，而是寻找真实的活跃CLI会话
      if (actualSessionId && actualSessionId.startsWith('cli-diff-session-')) {
        const activeSessions = this.sessionManager.getActiveSessions()
          .filter(s => s.metadata.startedFromCLI && s.type === 'terminal');
        if (activeSessions.length > 0) {
          // 选择最近创建的CLI会话
          const mostRecent = activeSessions.sort((a, b) => b.createdAt - a.createdAt)[0];
          actualSessionId = mostRecent.id;
          this.logger(`🔧 Mapped fake sessionId ${toolCallEvent.sessionId} to most recent CLI session: ${actualSessionId}`);
        }
      }
      
      // 处理带掩码的CLI会话ID（如shell-session-xxx########0）
      if (actualSessionId && actualSessionId.includes('########')) {
        const cleanSessionId = actualSessionId.split('########')[0];
        this.logger(`🔧 Cleaned masked sessionId ${toolCallEvent.sessionId} to: ${cleanSessionId}`);
        actualSessionId = cleanSessionId;
      }
      
      // 确保会话存在，如果不存在则创建占位符会话
      if (actualSessionId && !this.sessionManager.getSessionById(actualSessionId)) {
        this.logger(`⚠️ Session ${actualSessionId} not found, creating it to avoid data loss`);
        // 🔧 重要：直接创建会话而不依赖UI状态
        // 每个工具调用都必须有明确的会话归属，即使会话不存在也要创建
        this.ensureSessionExists(actualSessionId);
        this.logger(`✅ Created placeholder session for data integrity: ${actualSessionId}`);
      }

      // 🔧 基于工具调用状态处理
      switch (toolCallEvent.status) {
        case 'awaiting_approval':
          await this.handleToolCallAwaitingApproval(toolCallEvent, actualSessionId);
          break;
        case 'approved':
          await this.handleToolCallApproved(toolCallEvent, actualSessionId);
          break;
        case 'cancelled':
          await this.handleToolCallCancelled(toolCallEvent, actualSessionId);
          break;
        case 'executing':
          await this.handleToolCallExecuting(toolCallEvent, actualSessionId);
          break;
        case 'completed':
          await this.handleToolCallCompleted(toolCallEvent, actualSessionId);
          break;
        case 'failed':
          await this.handleToolCallFailed(toolCallEvent, actualSessionId);
          break;
        default:
          this.logger(`[TOOL-CALL-EVENT] Unknown status: ${toolCallEvent.status}`);
      }

    } catch (error) {
      this.logger(`[TOOL-CALL-EVENT] Error processing tool call event: ${error}`);
    }
  }

  /**
   * 处理工具调用等待确认
   */
  private async handleToolCallAwaitingApproval(toolCallEvent: any, sessionId?: string): Promise<void> {
    this.logger(`🔧 [TOOL-CALL] Creating pending command: ${toolCallEvent.callId}`);
    
    // 🔧 确保会话存在
    if (sessionId) {
      this.ensureSessionExists(sessionId);
    }
    
    // 🔧 关键新增：记录pending操作，用于operationId→callId映射
    // 按照GPT-5的设计，从parameters中提取文件信息建立哈希映射
    if (toolCallEvent.parameters && toolCallEvent.parameters.file_path) {
      const filePath = toolCallEvent.parameters.file_path;
      const content = toolCallEvent.parameters.content || '';
      const afterHash = require('crypto').createHash('sha256').update(content).digest('hex');
      
      // 建立callId→{filePath, afterHash}的pending映射
      const pendingKey = toolCallEvent.callId;
      this.pendingOperations.set(pendingKey, { filePath, afterHash });
      
      this.logger(`🔧 [PENDING-REGISTRY] Recorded pending operation: ${pendingKey} → filePath: ${filePath}, afterHash: ${afterHash.substring(0, 8)}...`);
    }

    // 🔧 创建等待确认的命令记录 - 保存完整原始数据
    const displayText = this.getDisplayText(toolCallEvent.toolName, toolCallEvent.parameters);
    const command = this.activityStore.startCommand({
      id: toolCallEvent.callId,
      sessionId: sessionId || 'unknown',
      text: `${displayText} (awaiting confirmation)`,
      startedAt: toolCallEvent.timestamp,
      metadata: {
        toolName: toolCallEvent.toolName,
        status: 'awaiting_approval',
        parameters: toolCallEvent.parameters,
        operationType: this.getOperationType(toolCallEvent.toolName),
        // 🔧 保存完整的原始工具调用数据
        rawToolCall: {
          toolName: toolCallEvent.toolName,
          parameters: toolCallEvent.parameters,
          timestamp: toolCallEvent.timestamp,
          callId: toolCallEvent.callId
        }
      }
    });

    this.logger(`📝 Created pending command record: ${command.text} (${command.id}) for session ${sessionId}`);
  }

  /**
   * 处理工具调用确认
   */
  private async handleToolCallApproved(toolCallEvent: any, sessionId?: string): Promise<void> {
    this.logger(`🔧 [TOOL-CALL] Approving command: ${toolCallEvent.callId}`);
    
    // 🔧 更新命令状态为已确认，等待执行
    const existingCommand = this.activityStore.getCommand(toolCallEvent.callId);
    if (existingCommand) {
      existingCommand.metadata.status = 'approved';
      const displayText = this.getDisplayText(toolCallEvent.toolName, toolCallEvent.parameters);
      existingCommand.text = `${displayText} (approved, waiting for execution)`;
      this.logger(`📝 Updated command status to approved: ${existingCommand.id}`);
    }
  }

  /**
   * 处理工具调用取消
   */
  private async handleToolCallCancelled(toolCallEvent: any, sessionId?: string): Promise<void> {
    this.logger(`🔧 [TOOL-CALL] Cancelling command: ${toolCallEvent.callId}`);
    
    // 🔧 结束命令并标记为取消
    this.activityStore.endCommand(toolCallEvent.callId, 'cancelled', {
      error: toolCallEvent.error || 'User cancelled',
      cancelledAt: toolCallEvent.timestamp
    });

    this.logger(`📝 Marked command as cancelled: ${toolCallEvent.callId}`);
  }

  /**
   * 处理工具调用执行中
   */
  private async handleToolCallExecuting(toolCallEvent: any, sessionId?: string): Promise<void> {
    this.logger(`🔧 [TOOL-CALL] Executing command: ${toolCallEvent.callId}`);
    
    // 🔧 更新命令状态为执行中
    const existingCommand = this.activityStore.getCommand(toolCallEvent.callId);
    if (existingCommand) {
      existingCommand.metadata.status = 'executing';
      const displayText = this.getDisplayText(toolCallEvent.toolName, toolCallEvent.parameters);
      existingCommand.text = `${displayText} (executing...)`;
      this.logger(`📝 Updated command status to executing: ${existingCommand.id}`);
    }
  }

  /**
   * 处理工具调用完成
   */
  private async handleToolCallCompleted(toolCallEvent: any, sessionId?: string): Promise<void> {
    this.logger(`🔧 [TOOL-CALL] Completing command: ${toolCallEvent.callId}`);
    
    // 获取现有命令以更新最终状态
    const existingCommand = this.activityStore.getCommand(toolCallEvent.callId);
    const displayText = this.getDisplayText(toolCallEvent.toolName, toolCallEvent.parameters);
    
    // 🔧 关键修复：保留现有的operationDiff，按照GPT-5的设计
    const preservedMetadata = existingCommand?.metadata || {};
    
    // 🔧 结束命令并标记为成功，保存完整的原始数据
    this.activityStore.endCommand(toolCallEvent.callId, 'success', {
      ...preservedMetadata,  // 保留现有metadata，包括operationDiff
      result: toolCallEvent.result,
      durationMs: toolCallEvent.durationMs,
      completedAt: toolCallEvent.timestamp,
      // 🔧 保存完整的工具调用结果数据
      rawToolResult: {
        result: toolCallEvent.result,
        durationMs: toolCallEvent.durationMs,
        timestamp: toolCallEvent.timestamp,
        status: 'completed'
      }
    });

    // 更新命令文本为最终状态
    if (existingCommand) {
      existingCommand.text = `${displayText} ✅`;
    }

    this.logger(`📝 Marked command as completed: ${toolCallEvent.callId}`);
  }

  /**
   * 处理工具调用失败
   */
  private async handleToolCallFailed(toolCallEvent: any, sessionId?: string): Promise<void> {
    this.logger(`🔧 [TOOL-CALL] Failing command: ${toolCallEvent.callId}`);
    
    // 获取现有命令以更新最终状态
    const existingCommand = this.activityStore.getCommand(toolCallEvent.callId);
    const displayText = this.getDisplayText(toolCallEvent.toolName, toolCallEvent.parameters);
    
    // 🔧 结束命令并标记为失败，保存完整的原始数据
    this.activityStore.endCommand(toolCallEvent.callId, 'failed', {
      error: toolCallEvent.error,
      durationMs: toolCallEvent.durationMs,
      failedAt: toolCallEvent.timestamp,
      // 🔧 保存完整的工具调用失败数据
      rawToolResult: {
        result: toolCallEvent.result,
        error: toolCallEvent.error,
        durationMs: toolCallEvent.durationMs,
        timestamp: toolCallEvent.timestamp,
        status: 'failed'
      }
    });

    // 更新命令文本为失败状态
    if (existingCommand) {
      existingCommand.text = `${displayText} ❌`;
    }

    this.logger(`📝 Marked command as failed: ${toolCallEvent.callId} - ${toolCallEvent.error}`);
  }

  /**
   * 获取工具调用的简单显示文本
   */
  private getDisplayText(toolName: string, parameters: any): string {
    try {
      switch (toolName) {
        case 'run_shell_command':
        case 'Bash':
          return parameters?.command || `Shell Command`;
          
        case 'Edit':
        case 'MultiEdit':
          const filePath = parameters?.file_path || parameters?.filePath;
          return filePath ? `Edit: ${this.getFileName(filePath)}` : 'Edit File';
          
        case 'Write':
          const writeFile = parameters?.file_path || parameters?.filePath;
          return writeFile ? `Write: ${this.getFileName(writeFile)}` : 'Write File';
          
        case 'Read':
          const readFile = parameters?.file_path || parameters?.filePath;
          return readFile ? `Read: ${this.getFileName(readFile)}` : 'Read File';
          
        case 'Grep':
          return parameters?.pattern ? `Search: "${parameters.pattern}"` : 'Search';
          
        case 'WebSearch':
          return parameters?.query ? `Web Search: "${parameters.query}"` : 'Web Search';
          
        default:
          return toolName;
      }
    } catch (error) {
      this.logger(`⚠️ Error getting display text: ${error}`);
      return toolName;
    }
  }

  /**
   * 获取操作类型
   */
  private getOperationType(toolName: string): 'write_file' | 'edit_file' | 'run_shell' | 'other' {
    switch (toolName) {
      case 'run_shell_command':
      case 'Bash':
        return 'run_shell';
      case 'Write':
        return 'write_file';
      case 'Edit':
      case 'MultiEdit':
        return 'edit_file';
      default:
        return 'other';
    }
  }

  /**
   * 获取文件名（不含路径）
   */
  private getFileName(filePath: string): string {
    try {
      return filePath.split('/').pop() || filePath;
    } catch {
      return filePath;
    }
  }

  /**
   * 确保会话存在
   */
  private ensureSessionExists(sessionId: string): void {
    const existingSession = this.activityStore.getSession(sessionId);
    if (!existingSession) {
      this.logger(`[TOOL-CALL] Creating session: ${sessionId}`);
      this.activityStore.upsertSession({
        id: sessionId,
        rootUri: vscode.Uri.file(process.cwd()),
        type: 'terminal',
        status: 'active',
        createdAt: Date.now(),
        metadata: {
          name: `CLI Session -${sessionId.slice(-7)}`,
          terminalId: sessionId,
          lastActiveAt: Date.now(),
          commandCount: 0,
          fileChangeCount: 0,
          startedFromCLI: true,
          cliSessionId: sessionId,
          sessionType: 'terminal'
        }
      });
    }
  }

  /**
   * 🔧 处理用户确认工具调用
   */
  private async handleApproveToolCall(commandId: string): Promise<void> {
    this.logger(`[APPROVE-TOOL-CALL] Approving command: ${commandId}`);
    
    try {
      const command = this.activityStore.getCommand(commandId);
      if (!command) {
        vscode.window.showErrorMessage(`Command not found: ${commandId}`);
        return;
      }

      if (command.status !== 'pending_confirmation') {
        vscode.window.showWarningMessage(`Command ${commandId} is not pending confirmation (current status: ${command.status})`);
        return;
      }

      // 🔧 这里需要发送确认消息给CLI
      // TODO: 实现与CLI的通信机制来发送确认
      this.logger(`[APPROVE-TOOL-CALL] ✅ User approved command: ${commandId}`);
      
      // 🔧 临时：直接更新状态为已确认
      command.status = 'approved';
      command.metadata.status = 'approved';
      command.text = `${command.metadata.toolName || 'Tool'} (approved, waiting for execution)`;
      
      // 刷新UI
      this.commandsProvider.refresh();
      
      vscode.window.showInformationMessage(`已确认执行命令: ${command.metadata.toolName || 'Tool'}`);
      
    } catch (error) {
      this.logger(`[APPROVE-TOOL-CALL] Error: ${error}`);
      vscode.window.showErrorMessage(`Failed to approve command: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * 🔧 处理用户取消工具调用
   */
  private async handleCancelToolCall(commandId: string): Promise<void> {
    this.logger(`[CANCEL-TOOL-CALL] Cancelling command: ${commandId}`);
    
    try {
      const command = this.activityStore.getCommand(commandId);
      if (!command) {
        vscode.window.showErrorMessage(`Command not found: ${commandId}`);
        return;
      }

      if (command.status !== 'pending_confirmation') {
        vscode.window.showWarningMessage(`Command ${commandId} is not pending confirmation (current status: ${command.status})`);
        return;
      }

      // 🔧 这里需要发送取消消息给CLI
      // TODO: 实现与CLI的通信机制来发送取消
      this.logger(`[CANCEL-TOOL-CALL] ❌ User cancelled command: ${commandId}`);
      
      // 🔧 直接更新状态为已取消
      this.activityStore.endCommand(commandId, 'cancelled', {
        error: 'User cancelled',
        cancelledAt: Date.now()
      });
      
      // 刷新UI
      this.commandsProvider.refresh();
      
      vscode.window.showInformationMessage(`已取消命令: ${command.metadata.toolName || 'Tool'}`);
      
    } catch (error) {
      this.logger(`[CANCEL-TOOL-CALL] Error: ${error}`);
      vscode.window.showErrorMessage(`Failed to cancel command: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}