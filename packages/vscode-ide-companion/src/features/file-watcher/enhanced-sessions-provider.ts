/**
 * Enhanced Sessions Provider - 基于 ActivityStore 的增强会话管理视图
 * 支持完整的会话生命周期管理、状态显示和操作
 */

import * as path from 'path';
import * as vscode from 'vscode';
import { IActivityStore, Session } from './activity-store-types';
import { ISessionManager, SessionCreationOptions } from './session-manager';
import { GlobalSessionFilter } from './global-session-filter';

export enum SessionsViewMode {
  ALL = 'all',                 // 显示所有会话（活跃+历史）
  ACTIVE_ONLY = 'activeOnly',  // 只显示活跃会话
  BY_TYPE = 'byType',         // 按类型分组（终端/聊天）
  BY_WORKSPACE = 'byWorkspace' // 按工作区分组
}

interface SessionTreeItem extends vscode.TreeItem {
  itemType: 'session' | 'category' | 'action' | 'info';
  session?: Session;
  sessions?: Session[];
  category?: string;
  actionType?: 'createTerminal' | 'createChat' | 'refresh';
}

export class EnhancedSessionsProvider implements vscode.TreeDataProvider<SessionTreeItem> {
  private _onDidChangeTreeData = new vscode.EventEmitter<SessionTreeItem | undefined | null | void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  private viewMode: SessionsViewMode = SessionsViewMode.ALL;

  constructor(
    private readonly activityStore: IActivityStore,
    private readonly sessionManager: ISessionManager,
    private readonly logger: (message: string) => void,
    private readonly globalFilter?: GlobalSessionFilter
  ) {
    // 监听会话变化
    this.sessionManager.onSessionChanged(({ action, session }) => {
      this.logger(`Session ${action}: ${session.metadata.name || session.id}`);
      this.refresh();
    });

    // 监听数据变化
    this.activityStore.on('dataChanged', ({ type }) => {
      if (type === 'session' || type === 'command' || type === 'fileChange') {
        this.refresh();
      }
    });

    // 监听全局会话筛选器变化
    if (this.globalFilter) {
      this.globalFilter.onFilterChanged(() => {
        this.refresh();
      });
    }
  }

  refresh(): void {
    this._onDidChangeTreeData.fire();
  }

  // === 视图控制 ===

  setViewMode(mode: SessionsViewMode): void {
    this.viewMode = mode;
    this.refresh();
    this.logger(`Sessions view mode changed to: ${mode}`);
  }

  getViewMode(): SessionsViewMode {
    return this.viewMode;
  }

  // === TreeDataProvider 实现 ===

  getTreeItem(element: SessionTreeItem): vscode.TreeItem {
    return element;
  }

  getChildren(element?: SessionTreeItem): Thenable<SessionTreeItem[]> {
    if (!element) {
      return Promise.resolve(this.getRootItems());
    } else {
      return Promise.resolve(this.getChildItems(element));
    }
  }

  getParent(element: SessionTreeItem): vscode.ProviderResult<SessionTreeItem> {
    return null;
  }

  // === 私有方法 ===

  private getRootItems(): SessionTreeItem[] {
    const items: SessionTreeItem[] = [];

    // 添加操作按钮
    items.push(...this.createActionItems());

    // 添加会话列表
    const sessions = this.getFilteredSessions();
    
    if (sessions.length === 0) {
      items.push(this.createEmptyStateItem());
    } else {
      items.push(...this.createSessionItems(sessions));
    }

    return items;
  }

  private getChildItems(parent: SessionTreeItem): SessionTreeItem[] {
    switch (parent.itemType) {
      case 'category':
        return this.getCategoryChildren(parent);
      default:
        return [];
    }
  }

  private createActionItems(): SessionTreeItem[] {
    const currentSession = this.sessionManager.getSelectedSessionForUI();
    
    return [
      {
        label: '$(add) New Terminal Session',
        tooltip: 'Create a new terminal session',
        collapsibleState: vscode.TreeItemCollapsibleState.None,
        contextValue: 'newTerminalAction',
        iconPath: new vscode.ThemeIcon('terminal'),
        itemType: 'action',
        actionType: 'createTerminal',
        command: {
          command: 'sii-cli.session.createTerminal',
          title: 'Create Terminal Session'
        }
      } as SessionTreeItem,
      
      {
        label: '$(comment-discussion) New Chat Session',
        tooltip: 'Create a new chat session',
        collapsibleState: vscode.TreeItemCollapsibleState.None,
        contextValue: 'newChatAction',
        iconPath: new vscode.ThemeIcon('comment-discussion'),
        itemType: 'action',
        actionType: 'createChat',
        command: {
          command: 'sii-cli.sessions.createChat',
          title: 'Create Chat Session'
        }
      } as SessionTreeItem,

      // 当前会话指示器
      ...(currentSession ? [{
        label: `Current: ${currentSession.metadata.name || currentSession.id.slice(-8)}`,
        description: `${currentSession.type} session`,
        tooltip: `Current active session: ${currentSession.metadata.name}`,
        collapsibleState: vscode.TreeItemCollapsibleState.None,
        contextValue: 'currentSessionInfo',
        iconPath: new vscode.ThemeIcon('arrow-right', new vscode.ThemeColor('terminal.ansiGreen')),
        itemType: 'info'
      } as SessionTreeItem] : []),

      // 分隔线
      {
        label: '─'.repeat(30),
        collapsibleState: vscode.TreeItemCollapsibleState.None,
        contextValue: 'separator',
        itemType: 'info'
      } as SessionTreeItem
    ];
  }

  private getFilteredSessions(): Session[] {
    let sessions: Session[];

    switch (this.viewMode) {
      case SessionsViewMode.ACTIVE_ONLY:
        sessions = this.sessionManager.getActiveSessions();
        break;
      case SessionsViewMode.ALL:
      default:
        sessions = this.sessionManager.getAllSessions();
        break;
    }

    // 按最后活跃时间排序
    return sessions.sort((a, b) => {
      // 活跃会话优先
      if (a.status !== b.status) {
        return a.status === 'active' ? -1 : 1;
      }
      // 然后按最后活跃时间
      return b.metadata.lastActiveAt - a.metadata.lastActiveAt;
    });
  }

  private createSessionItems(sessions: Session[]): SessionTreeItem[] {
    switch (this.viewMode) {
      case SessionsViewMode.BY_TYPE:
        return this.createTypeBasedItems(sessions);
      case SessionsViewMode.BY_WORKSPACE:
        return this.createWorkspaceBasedItems(sessions);
      default:
        return sessions.map(session => this.createSessionItem(session));
    }
  }

  private createTypeBasedItems(sessions: Session[]): SessionTreeItem[] {
    const terminalSessions = sessions.filter(s => s.type === 'terminal');
    const chatSessions = sessions.filter(s => s.type === 'chat');
    
    const items: SessionTreeItem[] = [];

    if (terminalSessions.length > 0) {
      items.push({
        label: `Terminal Sessions (${terminalSessions.length})`,
        collapsibleState: vscode.TreeItemCollapsibleState.Expanded,
        contextValue: 'sessionTypeCategory',
        iconPath: new vscode.ThemeIcon('terminal'),
        itemType: 'category',
        category: 'terminal',
        sessions: terminalSessions
      } as SessionTreeItem);
    }

    if (chatSessions.length > 0) {
      items.push({
        label: `Chat Sessions (${chatSessions.length})`,
        collapsibleState: vscode.TreeItemCollapsibleState.Expanded,
        contextValue: 'sessionTypeCategory',
        iconPath: new vscode.ThemeIcon('comment-discussion'),
        itemType: 'category',
        category: 'chat',
        sessions: chatSessions
      } as SessionTreeItem);
    }

    return items;
  }

  private createWorkspaceBasedItems(sessions: Session[]): SessionTreeItem[] {
    const workspaceGroups = new Map<string, Session[]>();
    
    sessions.forEach(session => {
      const workspacePath = session.rootUri.fsPath;
      if (!workspaceGroups.has(workspacePath)) {
        workspaceGroups.set(workspacePath, []);
      }
      workspaceGroups.get(workspacePath)!.push(session);
    });

    return Array.from(workspaceGroups.entries()).map(([workspacePath, workspaceSessions]) => {
      const workspaceName = path.basename(workspacePath);
      
      return {
        label: workspaceName,
        description: `${workspaceSessions.length} sessions`,
        tooltip: `Workspace: ${workspacePath}`,
        collapsibleState: vscode.TreeItemCollapsibleState.Expanded,
        contextValue: 'workspaceCategory',
        iconPath: new vscode.ThemeIcon('folder'),
        itemType: 'category',
        category: workspacePath,
        sessions: workspaceSessions
      } as SessionTreeItem;
    });
  }

  private getCategoryChildren(parent: SessionTreeItem): SessionTreeItem[] {
    if (!parent.sessions) {return [];}
    
    return parent.sessions.map(session => this.createSessionItem(session));
  }

  private createSessionItem(session: Session): SessionTreeItem {
    const currentSession = this.sessionManager.getSelectedSessionForUI();
    const isCurrent = currentSession?.id === session.id;
    const isFiltered = this.globalFilter ? this.globalFilter.shouldShowSession(session.id) : true;
    
    // 构建描述信息
    const parts: string[] = [];
    
    if (isCurrent) {
      parts.push('(current)');
    }
    
    // 添加全局筛选状态
    if (this.globalFilter && !isFiltered) {
      parts.push('(filtered out)');
    }
    
    // 为聊天会话添加特殊状态信息
    if (session.type === 'chat') {
      parts.push(session.status);
      const terminalId = session.metadata.terminalId;
      if (terminalId && session.status === 'active') {
        parts.push('Chat active');
      } else if (session.status === 'closed') {
        parts.push('Chat ended');
      } else {
        parts.push('Ready');
      }
    } else {
      parts.push(session.status);
    }
    
    if (session.metadata.commandCount > 0) {
      parts.push(`${session.metadata.commandCount} cmds`);
    }
    
    if (session.metadata.fileChangeCount > 0) {
      parts.push(`${session.metadata.fileChangeCount} files`);
    }

    return {
      label: session.metadata.name || `Session ${session.id.slice(-8)}`,
      description: parts.join(', '),
      tooltip: this.createSessionTooltip(session),
      collapsibleState: vscode.TreeItemCollapsibleState.None,
      contextValue: this.getSessionContextValue(session, isCurrent),
      iconPath: this.getSessionIcon(session, isCurrent),
      itemType: 'session',
      session,
      command: isCurrent ? undefined : {
        command: 'sii-cli.sessions.switch',
        title: 'Switch to Session',
        arguments: [session.id]
      }
    } as SessionTreeItem;
  }

  private createEmptyStateItem(): SessionTreeItem {
    return {
      label: 'No sessions found',
      description: 'Create a new session to get started',
      tooltip: 'Click the "+" buttons above to create your first session',
      collapsibleState: vscode.TreeItemCollapsibleState.None,
      contextValue: 'emptyState',
      iconPath: new vscode.ThemeIcon('info'),
      itemType: 'info'
    } as SessionTreeItem;
  }

  // === 辅助方法 ===

  private createSessionTooltip(session: Session): string {
    const lines = [
      `Name: ${session.metadata.name || session.id}`,
      `Type: ${session.type}`,
      `Status: ${session.status}`,
      `Root: ${session.rootUri.fsPath}`,
      `Created: ${new Date(session.createdAt).toLocaleString()}`,
      `Commands: ${session.metadata.commandCount}`,
      `File Changes: ${session.metadata.fileChangeCount}`
    ];

    if (session.endedAt) {
      lines.push(`Ended: ${new Date(session.endedAt).toLocaleString()}`);
      const duration = Math.round((session.endedAt - session.createdAt) / 1000);
      lines.push(`Duration: ${this.formatDuration(duration)}`);
    } else {
      const duration = Math.round((Date.now() - session.createdAt) / 1000);
      lines.push(`Running for: ${this.formatDuration(duration)}`);
    }

    return lines.join('\n');
  }

  private getSessionIcon(session: Session, isCurrent: boolean): vscode.ThemeIcon {
    let icon: string;
    let color: string;

    // 选择图标
    if (session.type === 'terminal') {
      icon = 'terminal';
    } else {
      icon = 'comment-discussion';
    }

    // 选择颜色
    if (isCurrent) {
      color = 'terminal.ansiGreen';
    } else if (session.status === 'active') {
      color = 'terminal.ansiBlue';
    } else {
      color = 'terminal.ansiYellow';
    }

    return new vscode.ThemeIcon(icon, new vscode.ThemeColor(color));
  }

  private getSessionContextValue(session: Session, isCurrent: boolean): string {
    const parts = ['session'];
    
    parts.push(session.type);
    parts.push(session.status);
    
    if (isCurrent) {
      parts.push('current');
    }

    return parts.join('.');
  }

  private formatDuration(seconds: number): string {
    if (seconds < 60) {
      return `${seconds}s`;
    } else if (seconds < 3600) {
      const minutes = Math.floor(seconds / 60);
      return `${minutes}m ${seconds % 60}s`;
    } else {
      const hours = Math.floor(seconds / 3600);
      const minutes = Math.floor((seconds % 3600) / 60);
      return `${hours}h ${minutes}m`;
    }
  }

  // === 公共API方法 ===

  /**
   * 创建新的终端会话
   */
  async createTerminalSession(): Promise<void> {
    try {
      const options = await this.promptSessionCreationOptions('terminal');
      if (options) {
        const session = await this.sessionManager.createTerminalSession(options);
        vscode.window.showInformationMessage(`Created terminal session: ${session.metadata.name}`);
        this.refresh();
      }
    } catch (error) {
      vscode.window.showErrorMessage(`Failed to create terminal session: ${error}`);
    }
  }

  /**
   * 创建新的聊天会话
   */
  async createChatSession(): Promise<void> {
    try {
      const options = await this.promptSessionCreationOptions('chat');
      if (options) {
        const session = await this.sessionManager.createChatSession(options);
        vscode.window.showInformationMessage(`Created chat session: ${session.metadata.name}`);
        this.refresh();
      }
    } catch (error) {
      vscode.window.showErrorMessage(`Failed to create chat session: ${error}`);
    }
  }

  /**
   * 设置活跃会话
   */
  setActiveSession(sessionId: string): void {
    try {
      this.sessionManager.setUISelectedSession(sessionId);
      const session = this.activityStore.getSession(sessionId);
      const name = session?.metadata.name || sessionId;
      vscode.window.showInformationMessage(`Switched to session: ${name}`);
    } catch (error) {
      vscode.window.showErrorMessage(`Failed to switch session: ${error}`);
    }
  }

  /**
   * 关闭会话
   */
  closeSession(sessionId: string): void {
    try {
      const session = this.activityStore.getSession(sessionId);
      const name = session?.metadata.name || sessionId;
      
      vscode.window.showWarningMessage(
        `Are you sure you want to close session "${name}"?`,
        { modal: true },
        'Close Session'
      ).then(result => {
        if (result === 'Close Session') {
          this.sessionManager.closeSession(sessionId);
          vscode.window.showInformationMessage(`Closed session: ${name}`);
        }
      });
    } catch (error) {
      vscode.window.showErrorMessage(`Failed to close session: ${error}`);
    }
  }

  /**
   * 重命名会话
   */
  async renameSession(sessionId: string): Promise<void> {
    try {
      const session = this.activityStore.getSession(sessionId);
      if (!session) {return;}

      const newName = await vscode.window.showInputBox({
        prompt: 'Enter new session name',
        value: session.metadata.name || '',
        validateInput: (value) => {
          if (!value.trim()) {
            return 'Session name cannot be empty';
          }
          return null;
        }
      });

      if (newName && newName.trim() !== session.metadata.name) {
        const updatedSession = {
          ...session,
          metadata: {
            ...session.metadata,
            name: newName.trim()
          }
        };
        
        this.activityStore.upsertSession(updatedSession);
        vscode.window.showInformationMessage(`Renamed session to: ${newName}`);
      }
    } catch (error) {
      vscode.window.showErrorMessage(`Failed to rename session: ${error}`);
    }
  }

  /**
   * 复制会话
   */
  async duplicateSession(sessionId: string): Promise<void> {
    try {
      const originalSession = this.activityStore.getSession(sessionId);
      if (!originalSession) {
        vscode.window.showErrorMessage('Session not found');
        return;
      }

      const newName = await vscode.window.showInputBox({
        prompt: 'Enter name for duplicated session',
        value: `${originalSession.metadata.name || 'Session'} (Copy)`,
        validateInput: (value) => {
          if (!value.trim()) {
            return 'Session name cannot be empty';
          }
          return null;
        }
      });

      if (!newName) {
        return;
      }

      // 创建新会话（使用相同的类型和工作目录）
      const sessionOptions: SessionCreationOptions = {
        name: newName.trim(),
        workspaceUri: originalSession.rootUri
      };

      let newSession: Session;
      if (originalSession.type === 'terminal') {
        newSession = await this.sessionManager.createTerminalSession(sessionOptions);
      } else {
        newSession = await this.sessionManager.createChatSession(sessionOptions);
      }

      // 显示成功消息并提供切换选项
      const result = await vscode.window.showInformationMessage(
        `✨ Created duplicate session: ${newName}`,
        'Switch to New Session',
        'Keep Current'
      );

      if (result === 'Switch to New Session') {
        await this.sessionManager.setUISelectedSession(newSession.id);
      }

      this.logger(`Duplicated session ${originalSession.id} to ${newSession.id}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      vscode.window.showErrorMessage(`Failed to duplicate session: ${message}`);
      this.logger(`Error duplicating session: ${message}`);
    }
  }

  /**
   * 切换到指定会话
   */
  async switchToSession(sessionId: string): Promise<void> {
    try {
      const session = this.activityStore.getSession(sessionId);
      if (!session) {
        vscode.window.showErrorMessage('Session not found');
        return;
      }

      await this.sessionManager.setUISelectedSession(sessionId);
      vscode.window.showInformationMessage(`🔄 Switched to session: ${session.metadata.name || sessionId}`);
      this.logger(`Switched to session: ${sessionId}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      vscode.window.showErrorMessage(`Failed to switch session: ${message}`);
      this.logger(`Error switching session: ${message}`);
    }
  }

  private async promptSessionCreationOptions(type: 'terminal' | 'chat'): Promise<SessionCreationOptions | undefined> {
    const name = await vscode.window.showInputBox({
      prompt: `Enter ${type} session name`,
      placeHolder: `My ${type} session`
    });

    if (!name) {return undefined;}

    let workspaceUri: vscode.Uri | undefined;

    // 选择工作目录
    const workspaceFolders = vscode.workspace.workspaceFolders;
    if (workspaceFolders && workspaceFolders.length > 1) {
      const items = workspaceFolders.map(folder => ({
        label: folder.name,
        description: folder.uri.fsPath,
        uri: folder.uri
      }));

      const selected = await vscode.window.showQuickPick(items, {
        placeHolder: 'Select workspace folder'
      });

      workspaceUri = selected?.uri;
    } else if (workspaceFolders && workspaceFolders.length === 1) {
      workspaceUri = workspaceFolders[0].uri;
    }

    return {
      name,
      workspaceUri,
      activate: true
    };
  }
}