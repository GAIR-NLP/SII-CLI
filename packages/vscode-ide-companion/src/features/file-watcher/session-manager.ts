/**
 * SessionManager - 统一会话生命周期管理
 * 负责终端会话和聊天会话的创建、管理和状态监控
 */

import * as vscode from 'vscode';
import { Command, IActivityStore, Session } from './activity-store-types';

export interface SessionCreationOptions {
  /** 会话名称 */
  name?: string;
  /** 工作目录 */
  workspaceUri?: vscode.Uri;
  /** 是否立即激活 */
  activate?: boolean;
  /** 附加元数据 */
  metadata?: Record<string, any>;
}

export interface ISessionManager {
  /** 创建新的终端会话 */
  createTerminalSession(options?: SessionCreationOptions): Promise<Session>;

  /** 创建新的聊天会话 */
  createChatSession(options?: SessionCreationOptions): Promise<Session>;

  /** 创建来自CLI的会话（使用CLI提供的sessionId） */
  createCliSession(cliSessionId: string, workingDirectory: string, sessionType?: 'terminal' | 'chat'): Promise<Session>;

  /**
   * 仅用于UI筛选：获取用户当前选中的会话
   * 不影响数据关联逻辑，仅用于UI显示
   */
  getSelectedSessionForUI(): Session | undefined;

  /**
   * 纯数据查找：根据ID获取会话
   * 用于数据关联验证，与UI状态无关
   */
  getSessionById(sessionId: string): Session | undefined;

  /**
   * 仅影响UI状态：设置用户选中的会话
   * 不影响数据收集和关联逻辑
   */
  setUISelectedSession(sessionId: string): void;

  /** 关闭会话 */
  closeSession(sessionId: string): void;

  /** 获取所有会话 */
  getAllSessions(): Session[];

  /** 获取活跃会话列表 */
  getActiveSessions(): Session[];

  /** 监控终端会话状态 */
  startTerminalMonitoring(): void;

  /** 停止监控 */
  stopMonitoring(): void;

  /** 根据工作目录查找或创建会话 */
  getOrCreateSessionForWorkspace(workspaceUri: vscode.Uri, sessionType?: 'terminal' | 'chat'): Promise<Session>;

  /** 开始跟踪命令执行 */
  startCommand(sessionId: string, commandText: string, correlationKey?: string): Command | undefined;

  /** 结束命令跟踪 */
  endCommand(commandId: string, success: boolean, exitCode?: number, error?: string): void;

  /** 释放资源 */
  dispose(): void;

  /** 启用/禁用命令生命周期自动管理 */
  setAutoCommandManagement(enabled: boolean): void;

  /** 手动触发命令检测（用于测试） */
  triggerCommandDetection(): void;

  /** 事件：会话变化 */
  onSessionChanged: vscode.Event<{ session: Session; action: 'created' | 'activated' | 'closed' }>;
}

export class SessionManager implements ISessionManager {
  private readonly _onSessionChanged = new vscode.EventEmitter<{ session: Session; action: 'created' | 'activated' | 'closed' }>();
  readonly onSessionChanged = this._onSessionChanged.event;
  
  private uiSelectedSessionId?: string;
  private terminalDisposables: vscode.Disposable[] = [];
  private isMonitoring = false;
  
  // 命令生命周期自动管理
  private autoCommandManagement = true;
  private commandCheckInterval?: NodeJS.Timeout;
  private activeCommands = new Map<string, { commandId: string; startTime: number; lastActivity: number }>();

  constructor(
    private readonly activityStore: IActivityStore,
    private readonly logger: (message: string) => void,
    // Keep context available for future use
    private readonly _context?: vscode.ExtensionContext  // Keep context available for future use
  ) {
    this.logger('SessionManager initialized');
    
    // 监听 ActivityStore 的会话事件
    this.activityStore.on('sessionCreated', (session) => {
      this._onSessionChanged.fire({ session, action: 'created' });
    });
    
    this.activityStore.on('sessionClosed', (session) => {
      this._onSessionChanged.fire({ session, action: 'closed' });
      // 如果关闭的是当前UI选择的会话，自动切换到其他活跃会话
      if (this.uiSelectedSessionId === session.id) {
        this.autoSwitchToActiveSession();
      }
    });
  }

  // === 接口实现方法 ===

  /**
   * 仅用于UI筛选：获取用户当前选中的会话
   * 这个方法与数据记录逻辑完全无关，只用于UI显示过滤
   */
  getSelectedSessionForUI(): Session | undefined {
    if (!this.uiSelectedSessionId) {
      return undefined;
    }
    return this.activityStore.getSession(this.uiSelectedSessionId);
  }

  /**
   * 纯数据查找：根据ID获取会话
   */
  getSessionById(sessionId: string): Session | undefined {
    return this.activityStore.getSession(sessionId);
  }

  /**
   * 仅影响UI状态：设置用户选中的会话
   * 这个操作不会影响数据记录逻辑，只改变UI显示过滤
   */
  setUISelectedSession(sessionId: string): void {
    const session = this.activityStore.getSession(sessionId);
    if (!session) {
      this.logger(`Cannot set UI selected session: ${sessionId} not found`);
      return;
    }

    const previousSessionId = this.uiSelectedSessionId;
    this.uiSelectedSessionId = sessionId;
    
    // 🔧 注意：这里不再更新会话的lastActiveAt
    // 因为UI选择不代表会话真正活跃，只是用户想查看这个会话
    
    // 更新 VSCode 上下文变量
    this.updateContextVariables();
    
    this._onSessionChanged.fire({ session, action: 'activated' });
    this.logger(`UI selected session set to: ${sessionId} (previous: ${previousSessionId || 'none'})`);
  }

  async createTerminalSession(options: SessionCreationOptions = {}): Promise<Session> {
    const workspaceUri = options.workspaceUri || this.getDefaultWorkspaceUri();
    
    // 如果是来自CLI的会话，立即创建并记录
    if (options.metadata?.startedFromCLI) {
      return this.createActualSession(options, 'terminal');
    }
    
    // 如果是用户手动创建的终端，只准备环境，不记录会话
    const sessionName = options.name || `Terminal ${new Date().toLocaleTimeString()}`;
    
    // 创建终端准备环境
    await this.createTerminalForUser(sessionName, workspaceUri.fsPath);
    
    this.logger(`Terminal prepared: ${sessionName} at ${workspaceUri.fsPath}`);
    
    // 返回临时会话对象，但不存储到 ActivityStore
    return {
      id: `temp-terminal-${Date.now()}`,
      rootUri: workspaceUri,
      type: 'terminal',
      status: 'preparing',
      createdAt: Date.now(),
      metadata: {
        name: sessionName,
        lastActiveAt: Date.now(),
        commandCount: 0,
        fileChangeCount: 0,
        isTemporary: true
      }
    };
  }

  /**
   * 创建实际的会话记录（来自CLI或系统内部调用）
   */
  private createActualSession(options: SessionCreationOptions, type: 'terminal' | 'chat'): Session {
    const sessionId = options.metadata?.cliSessionId || this.generateSessionId();
    const workspaceUri = options.workspaceUri || this.getDefaultWorkspaceUri();

    const session: Session = {
      id: sessionId,
      rootUri: workspaceUri,
      type,
      status: 'active',
      createdAt: Date.now(),
      metadata: {
        name: options.name || `${type === 'terminal' ? 'Terminal' : 'Chat'} Session ${new Date().toLocaleTimeString()}`,
        lastActiveAt: Date.now(),
        commandCount: 0,
        fileChangeCount: 0,
        ...options.metadata
      }
    };

    this.activityStore.upsertSession(session);

    if (options.activate !== false) {
      this.setUISelectedSession(sessionId);
    }

    this.logger(`${type} session created: ${sessionId} at ${workspaceUri.fsPath}${options.metadata?.startedFromCLI ? ' (from CLI)' : ''}`);
    return session;
  }

  /**
   * 为用户创建终端（不记录会话）
   */
  private async createTerminalForUser(sessionName: string, workspaceRoot: string): Promise<void> {
    try {
      // 创建终端，为命令执行做准备
      const terminal = vscode.window.createTerminal({
        name: `${sessionName}`,
        cwd: workspaceRoot,
        iconPath: new vscode.ThemeIcon('terminal')
      });
      
      // 显示终端
      terminal.show(true);
      
      // 显示指导信息
      const instructions = [
        `echo "Terminal Ready: ${sessionName}"`,
        `echo "Workspace: ${workspaceRoot}"`,
        `echo ""`,
        `echo "To start a session, run: sii"`,
        `echo "The SII CLI will automatically track your commands"`
      ].join(' && ');
      
      terminal.sendText(instructions);
      
      this.logger(`Terminal created: ${sessionName}`);
      
    } catch (error) {
      this.logger(`Failed to create terminal: ${error}`);
      vscode.window.showErrorMessage(`Failed to create terminal: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * 创建来自CLI的会话（使用CLI提供的sessionId）
   */
  async createCliSession(cliSessionId: string, workingDirectory: string, sessionType: 'terminal' | 'chat' = 'terminal'): Promise<Session> {
    this.logger(`[CREATE-CLI-SESSION] Starting creation: ${cliSessionId}`);
    this.logger(`  - Working Directory: ${workingDirectory}`);
    this.logger(`  - Session Type: ${sessionType}`);

    // 检查是否已存在相同ID的会话 - 新会话启动时需要处理旧会话
    const existingSession = this.activityStore.getSession(cliSessionId);
    if (existingSession) {
      this.logger(`[CREATE-CLI-SESSION] Found existing session: ${cliSessionId} (status: ${existingSession.status})`);
      
      if (existingSession.status === 'active') {
        this.logger(`[CREATE-CLI-SESSION] 🔄 Closing old active session before creating new one: ${cliSessionId}`);
        // 先关闭旧的活跃会话，然后创建新会话
        this.closeSession(cliSessionId);
        // 为了避免ID冲突，给新会话一个带时间戳的ID
        const newSessionId = `${cliSessionId}-${Date.now()}`;
        this.logger(`[CREATE-CLI-SESSION] Creating new session with ID: ${newSessionId}`);
        return this.createNewCliSession(newSessionId, workingDirectory, sessionType);
      } else if (existingSession.status === 'closed') {
        this.logger(`[CREATE-CLI-SESSION] Found closed session, will create new session with new ID`);
        // 如果找到已关闭的会话，创建一个新的会话ID避免冲突
        const newSessionId = `${cliSessionId}-${Date.now()}`;
        this.logger(`[CREATE-CLI-SESSION] New session ID: ${newSessionId}`);
        return this.createNewCliSession(newSessionId, workingDirectory, sessionType);
      }
    }

    // 创建全新会话
    this.logger(`[CREATE-CLI-SESSION] Creating new session: ${cliSessionId}`);
    return this.createNewCliSession(cliSessionId, workingDirectory, sessionType);
  }

  /**
   * 创建新的CLI会话记录
   */
  private createNewCliSession(sessionId: string, workingDirectory: string, sessionType: 'terminal' | 'chat' = 'terminal'): Session {
    const workspaceUri = vscode.Uri.file(workingDirectory);

    const options: SessionCreationOptions = {
      workspaceUri,
      name: `CLI Session ${sessionId.slice(-8)}`,
      activate: true,
      metadata: {
        cliSessionId: sessionId,
        startedFromCLI: true,
        sessionType,
        workingDirectory
      }
    };

    // CLI会话直接创建实际会话记录
    const session = this.createActualSession(options, sessionType);
    
    this.logger(`[CREATE-CLI-SESSION] ✅ Successfully created: ${sessionId}`);
    this.logger(`  - Session Record ID: ${session.id}`);
    this.logger(`  - Type: ${session.type}`);
    this.logger(`  - Status: ${session.status}`);
    
    // 同步状态，确保UI组件能及时更新
    this.synchronizeSessionStates();
    
    return session;
  }

  async createChatSession(options: SessionCreationOptions = {}): Promise<Session> {
    // 聊天会话实际上只是准备环境，不立即创建会话记录
    // 只有当 CLI 真正启动时才会创建实际的 Session
    const workspaceUri = options.workspaceUri || this.getDefaultWorkspaceUri();
    const sessionName = options.name || `Chat ${new Date().toLocaleTimeString()}`;
    
    // 创建聊天准备终端
    await this.createChatTerminal(sessionName, workspaceUri.fsPath);
    
    this.logger(`Chat terminal prepared: ${sessionName} at ${workspaceUri.fsPath}`);
    
    // 返回一个临时的会话对象，但不存储到 ActivityStore
    // 实际的会话会在 CLI 启动时通过 IDE Server 事件创建
    return {
      id: `temp-chat-${Date.now()}`,
      rootUri: workspaceUri,
      type: 'chat',
      status: 'preparing',
      createdAt: Date.now(),
      metadata: {
        name: sessionName,
        lastActiveAt: Date.now(),
        commandCount: 0,
        fileChangeCount: 0,
        isTemporary: true
      }
    };
  }

  /**
   * 创建聊天准备终端
   */
  private async createChatTerminal(sessionName: string, workspaceRoot: string): Promise<void> {
    try {
      // 创建终端，为聊天做准备
      const terminal = vscode.window.createTerminal({
        name: `${sessionName}`,
        cwd: workspaceRoot,
        iconPath: new vscode.ThemeIcon('comment-discussion')
      });
      
      // 显示终端
      terminal.show(true);
      
      // 显示指导信息，而不是自动运行命令
      const instructions = [
        `echo "Chat Terminal Ready: ${sessionName}"`,
        `echo "Workspace: ${workspaceRoot}"`,
        `echo ""`,
        `echo "To start chatting, run: sii"`,
        `echo "The SII CLI will detect this is a chat-focused session"`
      ].join(' && ');
      
      terminal.sendText(instructions);
      
      this.logger(`Chat terminal created: ${sessionName}`);
      
    } catch (error) {
      this.logger(`Failed to create chat terminal: ${error}`);
      vscode.window.showErrorMessage(`Failed to create chat terminal: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  closeSession(sessionId: string): void {
    const session = this.activityStore.getSession(sessionId);
    if (!session) {
      this.logger(`Cannot close session: ${sessionId} not found`);
      return;
    }

    this.logger(`[CLOSE-SESSION] Closing session: ${sessionId}`);

    // 关闭关联的终端（如果是终端会话）
    if (session.type === 'terminal' && session.metadata.terminalId) {
      const terminal = vscode.window.terminals.find(t => 
        t.name === session.metadata.terminalId
      );
      if (terminal) {
        terminal.dispose();
        this.logger(`[CLOSE-SESSION] Disposed terminal: ${session.metadata.terminalId}`);
      }
    }

    // 🔧 会话关闭不影响UI选择状态
    // 用户可能想继续查看已关闭会话的历史数据
    // UI选择状态与会话生命周期完全独立

    // 结束会话并同步状态
    this.activityStore.endSession(sessionId);
    this.synchronizeSessionStates(); // 确保状态同步
    
    this.logger(`[CLOSE-SESSION] ✅ Session closed and states synchronized: ${sessionId}`);
  }

  getAllSessions(): Session[] {
    return this.activityStore.getSessions();
  }

  getActiveSessions(): Session[] {
    return this.activityStore.getSessions({ status: 'active' });
  }

  startTerminalMonitoring(): void {
    if (this.isMonitoring) {
      return;
    }

    this.isMonitoring = true;
    this.logger('Starting terminal monitoring...');

    // 监听终端创建
    const terminalCreateDisposable = vscode.window.onDidOpenTerminal(terminal => {
      this.handleTerminalCreated(terminal);
    });

    // 监听终端关闭
    const terminalCloseDisposable = vscode.window.onDidCloseTerminal(terminal => {
      this.handleTerminalClosed(terminal);
    });

    // 监听活跃终端变化
    const activeTerminalDisposable = vscode.window.onDidChangeActiveTerminal(terminal => {
      if (terminal) {
        this.handleActiveTerminalChanged(terminal);
      }
    });

    this.terminalDisposables.push(
      terminalCreateDisposable,
      terminalCloseDisposable,
      activeTerminalDisposable
    );

    // 初始化现有终端
    vscode.window.terminals.forEach(terminal => {
      this.handleTerminalCreated(terminal, false);
    });

    this.logger(`Terminal monitoring started. Found ${vscode.window.terminals.length} existing terminals`);
  }

  stopMonitoring(): void {
    if (!this.isMonitoring) {
      return;
    }

    this.isMonitoring = false;
    this.terminalDisposables.forEach(disposable => disposable.dispose());
    this.terminalDisposables = [];
    
    this.logger('Terminal monitoring stopped');
  }

  // === 公共工具方法 ===

  /**
   * 开始跟踪命令执行
   */
  startCommand(sessionId: string, commandText: string, correlationKey?: string): Command | undefined {
    const session = this.activityStore.getSession(sessionId);
    if (!session || session.status !== 'active') {
      this.logger(`Cannot start command in session ${sessionId}: session not active`);
      return undefined;
    }

    const command: Omit<Command, 'status' | 'affectedFileIds'> = {
      id: this.generateCommandId(),
      sessionId,
      text: commandText,
      startedAt: Date.now(),
      correlationKey,
      metadata: {
        commandType: this.extractCommandType(commandText)
      }
    };

    const createdCommand = this.activityStore.startCommand(command);
    this.logger(`Command started: ${createdCommand.id} in session ${sessionId}`);
    return createdCommand;
  }

  /**
   * 结束命令跟踪
   */
  endCommand(commandId: string, success: boolean, exitCode?: number, error?: string): void {
    const status = success ? 'success' : 'failed';
    const metadata = { exitCode, error };
    
    this.activityStore.endCommand(commandId, status, metadata);
    this.logger(`Command ended: ${commandId} with status ${status}`);
  }

  /**
   * 根据工作目录查找或创建会话
   */
  async getOrCreateSessionForWorkspace(workspaceUri: vscode.Uri, sessionType: 'terminal' | 'chat' = 'terminal'): Promise<Session> {
    // 查找现有的活跃会话
    const existingSessions = this.getActiveSessions().filter(session => 
      session.rootUri.fsPath === workspaceUri.fsPath && session.type === sessionType
    );

    if (existingSessions.length > 0) {
      // 返回最近活跃的会话
      const mostRecent = existingSessions.sort((a, b) => 
        b.metadata.lastActiveAt - a.metadata.lastActiveAt
      )[0];
      
      this.logger(`Found existing session for workspace: ${mostRecent.id}`);
      return mostRecent;
    }

    // 创建新会话
    const session = sessionType === 'terminal' 
      ? await this.createTerminalSession({ workspaceUri, activate: false })
      : await this.createChatSession({ workspaceUri, activate: false });
    
    this.logger(`Created new ${sessionType} session for workspace: ${session.id}`);
    return session;
  }

  // === 私有方法 ===

  private generateSessionId(): string {
    return `session-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
  }

  private generateCommandId(): string {
    return `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
  }

  private getDefaultWorkspaceUri(): vscode.Uri {
    const workspaceFolders = vscode.workspace.workspaceFolders;
    if (workspaceFolders && workspaceFolders.length > 0) {
      return workspaceFolders[0].uri;
    }
    return vscode.Uri.file(require('os').homedir());
  }

  private async createVSCodeTerminal(session: Session): Promise<vscode.Terminal> {
    const terminalOptions: vscode.TerminalOptions = {
      name: session.metadata.name || `SII CLI ${session.id.slice(-8)}`,
      cwd: session.rootUri.fsPath
    };

    const terminal = vscode.window.createTerminal(terminalOptions);
    
    // 显示终端但不强制聚焦（除非用户明确要求）
    const config = vscode.workspace.getConfiguration('siiCli.session');
    const autoFocus = config.get<boolean>('autoFocusNewTerminal', false);
    
    if (autoFocus) {
      terminal.show();
    }

    return terminal;
  }

  private handleTerminalCreated(terminal: vscode.Terminal, autoAssociate = true): void {
    this.logger(`Terminal created: ${terminal.name}`);
    
    // 如果是 SII CLI 相关的终端，尝试关联到会话
    if (autoAssociate && this.isSIICliTerminal(terminal)) {
      this.associateTerminalWithSession(terminal);
    }
  }

  private handleTerminalClosed(terminal: vscode.Terminal): void {
    this.logger(`[TERMINAL-CLOSED] Terminal closed: ${terminal.name}`);
    
    // 不再自动关闭会话 - 允许终端重用
    // 会话的生命周期应该由CLI控制，而不是终端生命周期
    const relatedSessions = this.getAllSessions().filter(session => 
      session.type === 'terminal' && 
      session.metadata.terminalId === terminal.name &&
      session.status === 'active'
    );

    this.logger(`[TERMINAL-CLOSED] Found ${relatedSessions.length} related sessions, but NOT auto-closing them`);
    this.logger(`[TERMINAL-CLOSED] Sessions will be closed by CLI end events or manual closure`);
    
    // 如果当前会话关联到这个终端，可以考虑切换到其他活跃会话
    const currentSession = this.getSelectedSessionForUI();
    if (currentSession && currentSession.metadata.terminalId === terminal.name) {
      // 寻找其他活跃会话
      const otherActiveSessions = this.getActiveSessions().filter(s => 
        s.id !== currentSession.id && s.metadata.terminalId !== terminal.name
      );
      
      if (otherActiveSessions.length > 0) {
        this.setUISelectedSession(otherActiveSessions[0].id);
        this.logger(`[TERMINAL-CLOSED] Switched current session to: ${otherActiveSessions[0].id}`);
      } else {
        this.logger(`[TERMINAL-CLOSED] No other active sessions to switch to`);
      }
    }
  }

  private handleActiveTerminalChanged(terminal: vscode.Terminal): void {
    // 查找关联的会话并设置为当前会话
    const session = this.getAllSessions().find(session => 
      session.type === 'terminal' && 
      session.metadata.terminalId === terminal.name &&
      session.status === 'active'
    );

    if (session) {
      this.setUISelectedSession(session.id);
    }
  }

  private isSIICliTerminal(terminal: vscode.Terminal): boolean {
    // 检查终端名称是否包含 SII CLI 相关关键词
    const name = terminal.name.toLowerCase();
    return name.includes('sii') || name.includes('cli') || name.includes('gemini');
  }

  private associateTerminalWithSession(terminal: vscode.Terminal): void {
    this.logger(`[TERMINAL-ASSOCIATE] Attempting to associate terminal: ${terminal.name}`);
    
    // 寻找最近创建的未关联终端的活跃会话
    const unassociatedSessions = this.getActiveSessions().filter(session => 
      session.type === 'terminal' && 
      !session.metadata.terminalId && 
      session.status === 'active'
    );
    
    if (unassociatedSessions.length > 0) {
      // 选择最近创建的会话
      const targetSession = unassociatedSessions.sort((a, b) => b.createdAt - a.createdAt)[0];
      
      // 关联终端到会话
      targetSession.metadata.terminalId = terminal.name;
      this.activityStore.upsertSession(targetSession);
      
      this.logger(`[TERMINAL-ASSOCIATE] ✅ Associated terminal '${terminal.name}' with session: ${targetSession.id}`);
    } else {
      this.logger(`[TERMINAL-ASSOCIATE] No unassociated active sessions found for terminal: ${terminal.name}`);
      this.logger(`[TERMINAL-ASSOCIATE] This terminal is available for future CLI session creation`);
    }
  }

  private autoSwitchToActiveSession(): void {
    const activeSessions = this.getActiveSessions();
    if (activeSessions.length > 0) {
      const mostRecent = activeSessions.sort((a, b) => 
        b.metadata.lastActiveAt - a.metadata.lastActiveAt
      )[0];
      this.setUISelectedSession(mostRecent.id);
    } else {
      this.uiSelectedSessionId = undefined;
      this.updateContextVariables();
    }
  }

  private extractCommandType(commandText: string): string {
    const firstWord = commandText.trim().split(' ')[0].toLowerCase();
    
    // 识别常见命令类型
    if (firstWord === 'sii' || firstWord === 'gemini') {
      return 'sii-cli';
    } else if (['git', 'npm', 'yarn', 'pnpm', 'pip', 'cargo', 'go'].includes(firstWord)) {
      return firstWord;
    }
    
    return 'other';
  }

  private updateContextVariables(): void {
    const currentSession = this.getSelectedSessionForUI();
    vscode.commands.executeCommand('setContext', 'siiCli.session.current', currentSession?.id);
    vscode.commands.executeCommand('setContext', 'siiCli.session.hasActive', !!currentSession);
    vscode.commands.executeCommand('setContext', 'siiCli.session.type', currentSession?.type);
  }

  dispose(): void {
    this.stopMonitoring();
    this.stopAutoCommandManagement();
    this._onSessionChanged.dispose();
  }
  
  setAutoCommandManagement(enabled: boolean): void {
    this.autoCommandManagement = enabled;
    
    if (enabled) {
      this.startAutoCommandManagement();
    } else {
      this.stopAutoCommandManagement();
    }
    
    this.logger(`Auto command management ${enabled ? 'enabled' : 'disabled'}`);
  }
  
  triggerCommandDetection(): void {
    if (this.autoCommandManagement) {
      this.checkActiveCommands();
    }
  }
  
  // === 命令生命周期自动管理私有方法 ===
  
  private startAutoCommandManagement(): void {
    if (this.commandCheckInterval) {
      return; // 已经在运行
    }
    
    // 每30秒检查一次命令状态
    this.commandCheckInterval = setInterval(() => {
      this.checkActiveCommands();
    }, 30000);
    
    this.logger('Auto command management started');
  }
  
  private stopAutoCommandManagement(): void {
    if (this.commandCheckInterval) {
      clearInterval(this.commandCheckInterval);
      this.commandCheckInterval = undefined;
    }
    
    this.activeCommands.clear();
    this.logger('Auto command management stopped');
  }
  
  /**
   * 检查活跃命令状态并自动结束过期的命令
   */
  private checkActiveCommands(): void {
    const now = Date.now();
    const staleThreshold = 2 * 60 * 1000; // 2分钟无活动则认为命令可能已结束
    
    // 获取所有运行中的命令
    const runningCommands = this.activityStore.getCommands().filter(cmd => cmd.status === 'running');
    
    for (const command of runningCommands) {
      const activeInfo = this.activeCommands.get(command.id);
      
      if (!activeInfo) {
        // 新发现的运行中命令，开始跟踪
        this.activeCommands.set(command.id, {
          commandId: command.id,
          startTime: command.startedAt,
          lastActivity: command.startedAt
        });
        continue;
      }
      
      // 检查命令是否有最近的文件变更活动
      const recentFileChanges = this.activityStore.getFileChanges({
        commandId: command.id,
        timeRange: { start: activeInfo.lastActivity, end: now }
      });
      
      if (recentFileChanges.length > 0) {
        // 有文件变更活动，更新最后活动时间
        activeInfo.lastActivity = Math.max(...recentFileChanges.map(c => c.timestamp));
      } else if ((now - activeInfo.lastActivity) > staleThreshold) {
        // 长时间无活动，自动结束命令
        this.endCommand(command.id, true, 0, 'Auto-ended due to inactivity');
        this.activeCommands.delete(command.id);
        this.logger(`Auto-ended stale command: ${command.text} (${command.id})`);
      }
    }
    
    // 清理已结束命令的跟踪信息
    for (const [commandId] of this.activeCommands) {
      const command = this.activityStore.getCommand(commandId);
      if (!command || command.status !== 'running') {
        this.activeCommands.delete(commandId);
      }
    }
  }
  
  /**
   * 智能检测和创建命令（当检测到可能的命令执行时调用）
   */
  private detectAndCreateCommand(sessionId: string, possibleCommand: string): string | undefined {
    // 只在启用自动管理时创建命令
    if (!this.autoCommandManagement) {
      return undefined;
    }
    
    // 检查是否是有效的命令文本
    if (!possibleCommand || possibleCommand.trim().length < 2) {
      return undefined;
    }
    
    // 避免重复创建相同的命令
    const recentCommands = this.activityStore.getCommands({
      sessionId,
      timeRange: { start: Date.now() - 10000, end: Date.now() } // 10秒内
    });
    
    const duplicateCommand = recentCommands.find(cmd => 
      cmd.text === possibleCommand && cmd.status === 'running'
    );
    
    if (duplicateCommand) {
      this.logger(`Skipping duplicate command detection: ${possibleCommand}`);
      return duplicateCommand.id;
    }
    
    // 创建新的命令跟踪
    const command: Command = {
      id: this.generateId('cmd'),
      sessionId,
      text: possibleCommand,
      startedAt: Date.now(),
      status: 'running',
      affectedFileIds: [],
      metadata: {
        commandType: this.extractCommandType(possibleCommand)
      }
    };
    
    const createdCommand = this.activityStore.startCommand(command);
    
    // 开始跟踪这个命令
    this.activeCommands.set(createdCommand.id, {
      commandId: createdCommand.id,
      startTime: createdCommand.startedAt,
      lastActivity: createdCommand.startedAt
    });
    
    this.logger(`Auto-created command: ${possibleCommand} (${createdCommand.id})`);
    return createdCommand.id;
  }
  
  private generateId(prefix: string): string {
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
  }

  /**
   * 同步ActivityStore和SessionManager的状态
   * 确保两个组件的会话状态一致
   */
  private synchronizeSessionStates(): void {
    try {
      this.logger('[SYNC-STATES] Starting session state synchronization...');
      
      // 获取ActivityStore中的所有会话
      const activitySessions = this.activityStore.getSessions();
      const currentSessionFromManager = this.getSelectedSessionForUI();
      
      this.logger(`[SYNC-STATES] ActivityStore sessions: ${activitySessions.length}`);
      this.logger(`[SYNC-STATES] Current session: ${currentSessionFromManager ? currentSessionFromManager.id : 'None'}`);
      
      // 检查状态一致性
      let inconsistenciesFound = false;
      
      // 检查ActivityStore中closed状态的会话，确保它们不再是当前会话
      for (const session of activitySessions) {
        if (session.status === 'closed' && this.uiSelectedSessionId === session.id) {
          this.logger(`[SYNC-STATES] ⚠️ Found closed session as UI selected: ${session.id}, will clear`);
          this.uiSelectedSessionId = undefined;
          inconsistenciesFound = true;
        }
      }
      
      // 如果UI选择的会话被清空，尝试设置最近活跃的会话
      if (!this.uiSelectedSessionId) {
        const activeSessions = activitySessions.filter(s => s.status === 'active');
        if (activeSessions.length > 0) {
          const mostRecent = activeSessions.sort((a, b) => 
            (b.metadata.lastActiveAt || b.createdAt) - (a.metadata.lastActiveAt || a.createdAt)
          )[0];
          this.setUISelectedSession(mostRecent.id);
          this.logger(`[SYNC-STATES] Auto-selected most recent active session: ${mostRecent.id}`);
        }
      }
      
      // 更新上下文变量
      this.updateContextVariables();
      
      if (inconsistenciesFound) {
        this.logger('[SYNC-STATES] ✅ Fixed state inconsistencies and updated context');
      } else {
        this.logger('[SYNC-STATES] ✅ Session states are consistent');
      }
      
    } catch (error) {
      this.logger(`[SYNC-STATES] ❌ Error during synchronization: ${error}`);
    }
  }

  // =============================
  // Phase 4: 会话恢复和对话轨迹接口预留
  // =============================

  /**
   * 创建会话恢复点 (Phase 4 预留)
   * @param sessionId 会话ID
   * @param name 恢复点名称
   * @param type 恢复点类型
   * @returns 恢复点ID
   */
  async createSessionRestorePoint(sessionId: string, name: string, type: 'manual' | 'auto' | 'checkpoint' = 'manual'): Promise<string> {
    // TODO: Phase 4 实现
    // 1. 收集当前会话状态
    // 2. 创建文件系统快照
    // 3. 保存对话轨迹
    // 4. 存储恢复点信息
    this.logger(`[Phase 4 Placeholder] Creating restore point: ${name} for session ${sessionId}`);
    throw new Error('createSessionRestorePoint will be implemented in Phase 4');
  }

  /**
   * 恢复会话状态 (Phase 4 预留)
   * @param restorePointId 恢复点ID
   * @param options 恢复选项
   * @returns 恢复后的会话
   */
  async restoreSessionFromPoint(restorePointId: string, options: any = {}): Promise<Session | null> {
    // TODO: Phase 4 实现
    // 1. 加载恢复点数据
    // 2. 恢复文件系统状态
    // 3. 恢复环境变量和上下文
    // 4. 重建会话状态
    // 5. 可选择性恢复对话历史
    this.logger(`[Phase 4 Placeholder] Restoring session from point: ${restorePointId}`);
    throw new Error('restoreSessionFromPoint will be implemented in Phase 4');
  }

  /**
   * 开始记录对话轨迹 (Phase 4 预留)
   * @param sessionId 会话ID
   * @param trajectoryName 轨迹名称
   * @returns 轨迹ID
   */
  startConversationRecording(sessionId: string, trajectoryName?: string): string {
    // TODO: Phase 4 实现
    // 1. 创建轨迹记录器
    // 2. 设置消息拦截
    // 3. 开始记录用户输入和AI响应
    // 4. 关联命令和文件变更
    const trajectoryId = this.generateId('traj');
    this.logger(`[Phase 4 Placeholder] Starting conversation recording: ${trajectoryName || trajectoryId} for session ${sessionId}`);
    throw new Error('startConversationRecording will be implemented in Phase 4');
  }

  /**
   * 停止记录对话轨迹 (Phase 4 预留)
   * @param trajectoryId 轨迹ID
   */
  stopConversationRecording(trajectoryId: string): void {
    // TODO: Phase 4 实现
    // 1. 停止消息拦截
    // 2. 完成轨迹数据
    // 3. 生成轨迹摘要
    // 4. 持久化轨迹数据
    this.logger(`[Phase 4 Placeholder] Stopping conversation recording: ${trajectoryId}`);
    throw new Error('stopConversationRecording will be implemented in Phase 4');
  }

  /**
   * 回放对话轨迹 (Phase 4 预留)
   * @param trajectoryId 轨迹ID
   * @param options 回放选项
   */
  async replayConversationTrajectory(trajectoryId: string, options: any = {}): Promise<void> {
    // TODO: Phase 4 实现
    // 1. 加载轨迹数据
    // 2. 按时间顺序回放消息
    // 3. 可选择性执行命令
    // 4. 实时显示文件变更
    // 5. 支持暂停、快进、倒退
    this.logger(`[Phase 4 Placeholder] Replaying trajectory: ${trajectoryId}`);
    throw new Error('replayConversationTrajectory will be implemented in Phase 4');
  }

  /**
   * 获取会话的对话轨迹列表 (Phase 4 预留)
   * @param sessionId 会话ID
   * @returns 轨迹列表
   */
  getSessionTrajectories(sessionId: string): Array<{id: string, name: string, createdAt: number}> {
    // TODO: Phase 4 实现
    // 1. 查询该会话的所有轨迹
    // 2. 返回轨迹基本信息
    this.logger(`[Phase 4 Placeholder] Getting trajectories for session: ${sessionId}`);
    return [];
  }

  /**
   * 导出会话数据（包含轨迹和恢复点） (Phase 4 预留)
   * @param sessionId 会话ID
   * @param format 导出格式
   * @returns 导出的数据
   */
  async exportSessionData(sessionId: string, format: 'json' | 'markdown' = 'json'): Promise<string> {
    // TODO: Phase 4 实现
    // 1. 收集会话完整信息
    // 2. 包含所有命令和文件变更
    // 3. 包含对话轨迹
    // 4. 包含恢复点信息
    // 5. 按指定格式导出
    this.logger(`[Phase 4 Placeholder] Exporting session data: ${sessionId} as ${format}`);
    throw new Error('exportSessionData will be implemented in Phase 4');
  }

  /**
   * 检查会话是否可以恢复 (Phase 4 预留)
   * @param restorePointId 恢复点ID
   * @returns 是否可以恢复
   */
  async canRestoreSession(restorePointId: string): Promise<boolean> {
    // TODO: Phase 4 实现
    // 1. 检查恢复点数据完整性
    // 2. 验证文件系统快照可用性
    // 3. 检查依赖的资源是否存在
    this.logger(`[Phase 4 Placeholder] Checking if session can be restored: ${restorePointId}`);
    return false;
  }
}