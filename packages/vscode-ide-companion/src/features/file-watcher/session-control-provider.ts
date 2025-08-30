/**
 * Session Control Provider - 会话控制中心
 * 提供顶部会话选择器和全局控制功能
 */

import * as vscode from 'vscode';
import { IActivityStore } from './activity-store-types';
import { GlobalSessionFilter } from './global-session-filter';
import { ISessionManager } from './session-manager';

interface SessionControlItem extends vscode.TreeItem {
  itemType: 'current_session' | 'filter_status' | 'session_list' | 'session_item' | 'actions' | 'action_button';
  sessionId?: string;
  actionCommand?: string;
}

export class SessionControlProvider implements vscode.TreeDataProvider<SessionControlItem> {
  private readonly _onDidChangeTreeData = new vscode.EventEmitter<SessionControlItem | undefined | void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  constructor(
    private readonly activityStore: IActivityStore,
    private readonly sessionManager: ISessionManager,
    private readonly globalSessionFilter: GlobalSessionFilter,
    private readonly logger: (message: string) => void
  ) {
    // 监听数据变化
    this.activityStore.on('sessionCreated', () => this.refresh());
    this.activityStore.on('sessionUpdated', () => this.refresh());
    this.activityStore.on('sessionClosed', () => this.refresh());
    
    this.sessionManager.onSessionChanged(() => this.refresh());
    this.globalSessionFilter.onFilterChanged(() => this.refresh());
    
    this.logger('SessionControlProvider initialized');
  }

  refresh(): void {
    this._onDidChangeTreeData.fire();
  }

  getTreeItem(element: SessionControlItem): vscode.TreeItem {
    return element;
  }

  async getChildren(element?: SessionControlItem): Promise<SessionControlItem[]> {
    if (!element) {
      return this.getRootItems();
    }

    switch (element.itemType) {
      case 'session_list':
        return this.getSessionListItems();
      case 'actions':
        return this.getActionItems();
      default:
        return [];
    }
  }

  private getRootItems(): SessionControlItem[] {
    const items: SessionControlItem[] = [];

    // 1. 当前会话状态
    items.push(this.getCurrentSessionItem());

    // 2. 筛选状态显示
    items.push(this.getFilterStatusItem());

    // 3. 会话列表（可折叠）
    items.push(this.getSessionListHeader());

    // 4. 快速操作（可折叠）
    items.push(this.getActionsHeader());

    return items;
  }

  private getCurrentSessionItem(): SessionControlItem {
    const currentSession = this.sessionManager.getSelectedSessionForUI();
    
    if (currentSession) {
      const runningCommands = this.activityStore.getCommands({ sessionId: currentSession.id })
        .filter(cmd => cmd.status === 'running').length;
      
      return {
        id: 'current_session',
        label: `${currentSession.metadata.name || 'Current Session'}`,
        description: `${currentSession.type} • ${currentSession.status}`,
        tooltip: [
          `Current Session: ${currentSession.metadata.name || currentSession.id}`,
          `Type: ${currentSession.type}`,
          `Status: ${currentSession.status}`,
          `Root: ${currentSession.rootUri.fsPath}`,
          `Running Commands: ${runningCommands}`,
          `Created: ${new Date(currentSession.createdAt).toLocaleString()}`
        ].join('\n'),
        iconPath: new vscode.ThemeIcon(
          currentSession.status === 'active' ? 'pulse' : 'circle-outline',
          new vscode.ThemeColor(currentSession.status === 'active' ? 'testing.iconPassed' : 'testing.iconQueued')
        ),
        contextValue: 'currentSession',
        collapsibleState: vscode.TreeItemCollapsibleState.None,
        itemType: 'current_session',
        sessionId: currentSession.id
      };
    } else {
      return {
        id: 'no_current_session',
        label: 'No Active Session',
        description: 'Click to create or select',
        tooltip: 'No session is currently active. Create a new session or switch to an existing one.',
        iconPath: new vscode.ThemeIcon('add', new vscode.ThemeColor('list.deemphasizedForeground')),
        contextValue: 'noCurrentSession',
        collapsibleState: vscode.TreeItemCollapsibleState.None,
        itemType: 'current_session',
        command: {
          command: 'sii-cli.sessionFilter.showQuickPick',
          title: 'Select Session'
        }
      };
    }
  }

  private getFilterStatusItem(): SessionControlItem {
    const filterState = this.globalSessionFilter.getCurrentFilter();
    const sessions = this.activityStore.getSessions();
    
    let label = 'Filter: ';
    let description = '';
    let icon = 'filter';
    
    switch (filterState.mode) {
      case 'allSessions':
        label += 'All Sessions';
        description = `${sessions.length} total`;
        break;
      case 'currentSession':
        label += 'Current Session';
        description = filterState.selectedSessionName || 'none active';
        break;
      case 'selectedSession':
        label += 'Selected Session';
        description = filterState.selectedSessionName || 'none';
        icon = 'circle-filled';
        break;
      case 'unassigned':
        label += 'Unassigned';
        description = 'orphaned data';
        icon = 'question';
        break;
    }

    return {
      id: 'filter_status',
      label,
      description,
      tooltip: `Current filter mode affects all views below.\nClick to change filter settings.`,
      iconPath: new vscode.ThemeIcon(icon, new vscode.ThemeColor('symbolIcon.colorForeground')),
      contextValue: 'filterStatus',
      collapsibleState: vscode.TreeItemCollapsibleState.None,
      itemType: 'filter_status',
      command: {
        command: 'sii-cli.sessionFilter.showQuickPick',
        title: 'Change Filter'
      }
    };
  }

  private getSessionListHeader(): SessionControlItem {
    const sessions = this.activityStore.getSessions();
    const activeSessions = sessions.filter(s => s.status === 'active').length;

    return {
      id: 'session_list_header',
      label: `Sessions (${sessions.length})`,
      description: `${activeSessions} active`,
      tooltip: 'All available sessions. Expand to see details.',
      iconPath: new vscode.ThemeIcon('list-tree'),
      contextValue: 'sessionListHeader',
      collapsibleState: sessions.length > 0 ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None,
      itemType: 'session_list'
    };
  }

  private getActionsHeader(): SessionControlItem {
    return {
      id: 'actions_header',
      label: 'Quick Actions',
      description: 'Create, manage sessions',
      tooltip: 'Common session management actions',
      iconPath: new vscode.ThemeIcon('tools'),
      contextValue: 'actionsHeader',
      collapsibleState: vscode.TreeItemCollapsibleState.Expanded,
      itemType: 'actions'
    };
  }

  private getSessionListItems(): SessionControlItem[] {
    const sessions = this.activityStore.getSessions();
    const currentSession = this.sessionManager.getSelectedSessionForUI();
    
    return sessions
      .sort((a, b) => {
        // Active sessions first, then by creation time
        if (a.status === 'active' && b.status !== 'active') {return -1;}
        if (a.status !== 'active' && b.status === 'active') {return 1;}
        return b.createdAt - a.createdAt;
      })
      .map(session => {
        const isCurrent = currentSession?.id === session.id;
        const commands = this.activityStore.getCommands({ sessionId: session.id });
        const runningCommands = commands.filter(cmd => cmd.status === 'running').length;
        const fileChanges = this.activityStore.getFileChanges({ sessionId: session.id }).length;

        const statusIcon = session.status === 'active' ? 'pulse' : 'circle-outline';
        const typeIcon = session.type === 'terminal' ? 'terminal' : 'comment-discussion';
        const icon = isCurrent ? 'star-full' : (session.status === 'active' ? statusIcon : typeIcon);
        
        return {
          id: `session_${session.id}`,
          label: `${isCurrent ? '⭐ ' : ''}${session.metadata.name || session.id.slice(-8)}`,
          description: `${session.type} • ${runningCommands}cmd • ${fileChanges}files`,
          tooltip: [
            `${isCurrent ? '★ CURRENT SESSION\n' : ''}`,
            `Name: ${session.metadata.name || 'Unnamed'}`,
            `Type: ${session.type}`,
            `Status: ${session.status}`,
            `Commands: ${commands.length} (${runningCommands} running)`,
            `File Changes: ${fileChanges}`,
            `Root: ${session.rootUri.fsPath}`,
            `Created: ${new Date(session.createdAt).toLocaleString()}`,
            `${session.endedAt ? `Ended: ${new Date(session.endedAt).toLocaleString()}` : ''}`
          ].filter(Boolean).join('\n'),
          iconPath: new vscode.ThemeIcon(
            icon,
            new vscode.ThemeColor(
              isCurrent ? 'charts.yellow' : 
              (session.status === 'active' ? 'testing.iconPassed' : 'list.deemphasizedForeground')
            )
          ),
          contextValue: isCurrent ? 'currentSessionItem' : 'sessionItem',
          collapsibleState: vscode.TreeItemCollapsibleState.None,
          itemType: 'session_item',
          sessionId: session.id,
          command: isCurrent ? undefined : {
            command: 'sii-cli.sessions.switch',
            title: 'Switch to Session',
            arguments: [session.id]
          }
        };
      });
  }

  private getActionItems(): SessionControlItem[] {
    return [
      {
        id: 'action_create_terminal',
        label: 'New Terminal Session',
        description: 'Create terminal session',
        tooltip: 'Create a new terminal-based session for command execution',
        iconPath: new vscode.ThemeIcon('terminal', new vscode.ThemeColor('terminal.ansiGreen')),
        contextValue: 'actionButton',
        collapsibleState: vscode.TreeItemCollapsibleState.None,
        itemType: 'action_button',
        actionCommand: 'sii-cli.sessions.createTerminal',
        command: {
          command: 'sii-cli.sessions.createTerminal',
          title: 'Create Terminal Session'
        }
      },
      {
        id: 'action_create_chat',
        label: 'New Chat Session',
        description: 'Create chat session',
        tooltip: 'Create a new chat-based session for AI conversations',
        iconPath: new vscode.ThemeIcon('comment-discussion', new vscode.ThemeColor('charts.blue')),
        contextValue: 'actionButton',
        collapsibleState: vscode.TreeItemCollapsibleState.None,
        itemType: 'action_button',
        actionCommand: 'sii-cli.sessions.createChat',
        command: {
          command: 'sii-cli.sessions.createChat',
          title: 'Create Chat Session'
        }
      },
      {
        id: 'action_switch_session',
        label: 'Switch Session',
        description: 'Change active session',
        tooltip: 'Switch between existing sessions or create a new one',
        iconPath: new vscode.ThemeIcon('arrow-swap', new vscode.ThemeColor('symbolIcon.colorForeground')),
        contextValue: 'actionButton',
        collapsibleState: vscode.TreeItemCollapsibleState.None,
        itemType: 'action_button',
        actionCommand: 'sii-cli.sessionFilter.showQuickPick',
        command: {
          command: 'sii-cli.sessionFilter.showQuickPick',
          title: 'Switch Session'
        }
      },
      {
        id: 'action_export_history',
        label: 'Export History',
        description: 'Export session data',
        tooltip: 'Export current session history and data',
        iconPath: new vscode.ThemeIcon('export', new vscode.ThemeColor('charts.orange')),
        contextValue: 'actionButton',
        collapsibleState: vscode.TreeItemCollapsibleState.None,
        itemType: 'action_button',
        actionCommand: 'sii-cli.fileWatcher.exportHistory',
        command: {
          command: 'sii-cli.fileWatcher.exportHistory',
          title: 'Export History'
        }
      }
    ];
  }

  /**
   * 切换会话
   */
  async switchToSession(sessionId: string): Promise<void> {
    try {
      await this.sessionManager.setUISelectedSession(sessionId);
      this.logger(`Switched to session: ${sessionId}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      vscode.window.showErrorMessage(`Failed to switch session: ${message}`);
      this.logger(`Error switching session: ${message}`);
    }
  }
}