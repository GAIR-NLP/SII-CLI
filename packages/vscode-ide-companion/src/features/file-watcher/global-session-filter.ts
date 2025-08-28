/**
 * Global Session Filter - 全局会话筛选器
 * 统一管理所有视图的会话筛选状态，实现设计文档中的全局会话选择器功能
 */

import * as vscode from 'vscode';
import { IActivityStore, Session } from './activity-store-types';
import { ISessionManager } from './session-manager';

export enum GlobalFilterMode {
  ALL_SESSIONS = 'allSessions',         // 显示所有会话的数据
  CURRENT_SESSION = 'currentSession',   // 只显示当前活跃会话的数据
  SELECTED_SESSION = 'selectedSession', // 显示用户选择的特定会话
  UNASSIGNED = 'unassigned'            // 显示未分配会话的数据
}

export interface SessionFilterState {
  mode: GlobalFilterMode;
  selectedSessionId?: string;
  selectedSessionName?: string;
}

export interface ISessionFilterEvents {
  filterChanged: SessionFilterState;
  sessionSelected: { sessionId: string; sessionName: string };
}

export class GlobalSessionFilter {
  private _onFilterChanged = new vscode.EventEmitter<SessionFilterState>();
  readonly onFilterChanged = this._onFilterChanged.event;
  
  private _onSessionSelected = new vscode.EventEmitter<{ sessionId: string; sessionName: string }>();
  readonly onSessionSelected = this._onSessionSelected.event;

  private currentFilterState: SessionFilterState = {
    mode: GlobalFilterMode.CURRENT_SESSION
  };

  // 状态栏项目
  private statusBarItem: vscode.StatusBarItem;
  private disposables: vscode.Disposable[] = [];

  constructor(
    private readonly activityStore: IActivityStore,
    private readonly sessionManager: ISessionManager,
    private readonly logger: (message: string) => void
  ) {
    // 创建状态栏项目
    this.statusBarItem = vscode.window.createStatusBarItem(
      vscode.StatusBarAlignment.Left,
      100 // 优先级
    );
    this.statusBarItem.command = 'sii-cli.sessionFilter.showQuickPick';
    this.disposables.push(this.statusBarItem);

    this.setupEventListeners();
    this.updateStatusBar();
    this.show();

    this.logger('Global Session Filter initialized');
  }

  private setupEventListeners(): void {
    // 监听会话变化
    this.sessionManager.onSessionChanged(({ action, session }) => {
      if (action === 'activated' || action === 'created') {
        // 如果当前是 CURRENT_SESSION 模式，更新筛选
        if (this.currentFilterState.mode === GlobalFilterMode.CURRENT_SESSION) {
          this.applyCurrentSessionFilter();
        }
      }
      
      this.updateStatusBar();
    });

    // 监听数据变化
    this.activityStore.on('sessionCreated', () => {
      this.updateStatusBar();
    });

    this.activityStore.on('sessionClosed', () => {
      this.updateStatusBar();
    });
  }

  /**
   * 显示会话筛选快速选择
   */
  async showSessionFilterQuickPick(): Promise<void> {
    const sessions = this.activityStore.getSessions();
    const currentSession = this.sessionManager.getCurrentSession();
    
    const items: (vscode.QuickPickItem & { mode?: GlobalFilterMode; sessionId?: string })[] = [
      {
        label: '$(list-tree) 所有会话',
        description: '显示所有会话的数据',
        mode: GlobalFilterMode.ALL_SESSIONS,
        picked: this.currentFilterState.mode === GlobalFilterMode.ALL_SESSIONS
      },
      {
        label: '$(pulse) 当前活跃会话',
        description: currentSession ? `当前：${currentSession.metadata.name || currentSession.id}` : '无活跃会话',
        mode: GlobalFilterMode.CURRENT_SESSION,
        picked: this.currentFilterState.mode === GlobalFilterMode.CURRENT_SESSION
      },
      {
        label: '$(question) 未分配会话',
        description: '显示未分配给任何会话的数据',
        mode: GlobalFilterMode.UNASSIGNED,
        picked: this.currentFilterState.mode === GlobalFilterMode.UNASSIGNED
      }
    ];

    // 添加分隔符
    if (sessions.length > 0) {
      items.push({
        label: '',
        kind: vscode.QuickPickItemKind.Separator
      });

      // 添加特定会话选项
      for (const session of sessions) {
        const isActive = session.status === 'active';
        const isCurrent = currentSession?.id === session.id;
        const isSelected = this.currentFilterState.selectedSessionId === session.id;
        
        items.push({
          label: `$(${isActive ? 'pulse' : 'circle-outline'}) ${session.metadata.name || session.id.slice(0, 8)}`,
          description: `${session.type} 会话${isCurrent ? ' (当前)' : ''}${isActive ? ' (活跃)' : ' (已关闭)'}`,
          detail: `工作目录: ${session.rootUri.fsPath}`,
          mode: GlobalFilterMode.SELECTED_SESSION,
          sessionId: session.id,
          picked: isSelected
        });
      }
    }

    const selected = await vscode.window.showQuickPick(items, {
      placeHolder: '选择会话筛选模式',
      canPickMany: false,
      ignoreFocusOut: false
    });

    if (selected) {
      if (selected.mode === GlobalFilterMode.SELECTED_SESSION && selected.sessionId) {
        this.setSelectedSessionFilter(selected.sessionId);
      } else if (selected.mode) {
        this.setFilterMode(selected.mode);
      }
    }
  }

  /**
   * 设置筛选模式
   */
  setFilterMode(mode: GlobalFilterMode): void {
    this.currentFilterState = { mode };
    
    switch (mode) {
      case GlobalFilterMode.CURRENT_SESSION:
        this.applyCurrentSessionFilter();
        break;
      case GlobalFilterMode.ALL_SESSIONS:
        this.applyAllSessionsFilter();
        break;
      case GlobalFilterMode.UNASSIGNED:
        this.applyUnassignedFilter();
        break;
    }

    this.updateStatusBar();
    this.emitFilterChange();
    this.logger(`Session filter mode changed to: ${mode}`);
  }

  /**
   * 设置选中特定会话的筛选
   */
  setSelectedSessionFilter(sessionId: string): void {
    const session = this.activityStore.getSession(sessionId);
    if (!session) {
      vscode.window.showWarningMessage(`Session ${sessionId} not found`);
      return;
    }

    this.currentFilterState = {
      mode: GlobalFilterMode.SELECTED_SESSION,
      selectedSessionId: sessionId,
      selectedSessionName: session.metadata.name || sessionId.slice(0, 8)
    };

    this.updateStatusBar();
    this.emitFilterChange();
    this._onSessionSelected.fire({
      sessionId,
      sessionName: session.metadata.name || sessionId.slice(0, 8)
    });

    this.logger(`Session filter set to specific session: ${sessionId}`);
  }

  private applyCurrentSessionFilter(): void {
    const currentSession = this.sessionManager.getCurrentSession();
    if (currentSession && this.currentFilterState.mode === GlobalFilterMode.CURRENT_SESSION) {
      this.currentFilterState.selectedSessionId = currentSession.id;
      this.currentFilterState.selectedSessionName = currentSession.metadata.name || currentSession.id.slice(0, 8);
    }
  }

  private applyAllSessionsFilter(): void {
    this.currentFilterState.selectedSessionId = undefined;
    this.currentFilterState.selectedSessionName = undefined;
  }

  private applyUnassignedFilter(): void {
    this.currentFilterState.selectedSessionId = undefined;
    this.currentFilterState.selectedSessionName = undefined;
  }

  private emitFilterChange(): void {
    this._onFilterChanged.fire({ ...this.currentFilterState });
  }

  /**
   * 更新状态栏显示
   */
  private updateStatusBar(): void {
    const sessions = this.activityStore.getSessions();
    const activeSessions = sessions.filter(s => s.status === 'active');
    
    let text: string;
    let tooltip: string;

    switch (this.currentFilterState.mode) {
      case GlobalFilterMode.ALL_SESSIONS:
        text = `$(list-tree) 所有会话 (${sessions.length})`;
        tooltip = `显示所有 ${sessions.length} 个会话的数据`;
        break;
        
      case GlobalFilterMode.CURRENT_SESSION:
        const currentSession = this.sessionManager.getCurrentSession();
        if (currentSession) {
          text = `$(pulse) ${currentSession.metadata.name || '当前会话'}`;
          tooltip = `显示当前会话的数据: ${currentSession.metadata.name || currentSession.id}`;
        } else {
          text = '$(pulse) 无当前会话';
          tooltip = '当前没有活跃会话';
        }
        break;
        
      case GlobalFilterMode.SELECTED_SESSION:
        text = `$(circle-filled) ${this.currentFilterState.selectedSessionName || '已选择会话'}`;
        tooltip = `显示选中会话的数据: ${this.currentFilterState.selectedSessionName}`;
        break;
        
      case GlobalFilterMode.UNASSIGNED:
        text = '$(question) 未分配';
        tooltip = '显示未分配给任何会话的数据';
        break;
    }

    this.statusBarItem.text = text;
    this.statusBarItem.tooltip = tooltip;
  }

  /**
   * 显示状态栏
   */
  show(): void {
    this.statusBarItem.show();
  }

  /**
   * 隐藏状态栏
   */
  hide(): void {
    this.statusBarItem.hide();
  }

  /**
   * 获取当前筛选状态
   */
  getCurrentFilter(): SessionFilterState {
    return { ...this.currentFilterState };
  }

  /**
   * 获取筛选后的会话ID列表
   */
  getFilteredSessionIds(): string[] | 'ALL' | 'UNASSIGNED' {
    switch (this.currentFilterState.mode) {
      case GlobalFilterMode.ALL_SESSIONS:
        return 'ALL';
        
      case GlobalFilterMode.UNASSIGNED:
        return 'UNASSIGNED';
        
      case GlobalFilterMode.CURRENT_SESSION:
        const currentSession = this.sessionManager.getCurrentSession();
        return currentSession ? [currentSession.id] : [];
        
      case GlobalFilterMode.SELECTED_SESSION:
        return this.currentFilterState.selectedSessionId ? [this.currentFilterState.selectedSessionId] : [];
        
      default:
        return [];
    }
  }

  /**
   * 根据当前筛选获取文件变更
   */
  getFilteredFileChanges() {
    const sessionIds = this.getFilteredSessionIds();
    
    if (sessionIds === 'ALL') {
      return this.activityStore.getFileChanges();
    }
    
    if (sessionIds === 'UNASSIGNED') {
      return this.activityStore.getFileChanges().filter(change => !change.sessionId);
    }
    
    if (Array.isArray(sessionIds) && sessionIds.length === 1) {
      return this.activityStore.getFileChanges({ sessionId: sessionIds[0] });
    }
    
    return [];
  }

  /**
   * 根据当前筛选获取命令
   */
  getFilteredCommands() {
    const sessionIds = this.getFilteredSessionIds();
    
    if (sessionIds === 'ALL') {
      return this.activityStore.getCommands();
    }
    
    if (sessionIds === 'UNASSIGNED') {
      return this.activityStore.getCommands().filter(command => !command.sessionId);
    }
    
    if (Array.isArray(sessionIds) && sessionIds.length === 1) {
      return this.activityStore.getCommands({ sessionId: sessionIds[0] });
    }
    
    return [];
  }

  /**
   * 根据当前筛选获取会话
   */
  getFilteredSessions() {
    const sessionIds = this.getFilteredSessionIds();
    
    if (sessionIds === 'ALL' || sessionIds === 'UNASSIGNED') {
      return this.activityStore.getSessions();
    }
    
    if (Array.isArray(sessionIds) && sessionIds.length === 1) {
      const session = this.activityStore.getSession(sessionIds[0]);
      return session ? [session] : [];
    }
    
    return this.activityStore.getSessions();
  }

  /**
   * 清理资源
   */
  dispose(): void {
    this.disposables.forEach(disposable => disposable.dispose());
    this.disposables = [];
    this.statusBarItem.dispose();
    this.logger('Global Session Filter disposed');
  }
}