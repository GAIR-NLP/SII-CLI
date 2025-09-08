/**
 * Global Session Filter - 全局会话筛选器
 * 统一管理所有视图的会话筛选状态，实现设计文档中的全局会话选择器功能
 */

import * as vscode from 'vscode';
import { IActivityStore } from './activity-store-types';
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
    // 创建状态栏项目 - 提高优先级，放在更显眼的位置
    this.statusBarItem = vscode.window.createStatusBarItem(
      vscode.StatusBarAlignment.Left,
      1000 // 更高的优先级，显示在左侧前面
    );
    this.statusBarItem.command = 'sii-cli.sessionFilter.showQuickPick';
    this.statusBarItem.backgroundColor = new vscode.ThemeColor('statusBarItem.prominentBackground');
    this.disposables.push(this.statusBarItem);

    this.setupEventListeners();
    this.updateStatusBar();
    // 🔧 简化UI：隐藏状态栏筛选器，实现统一时间序列显示
    // this.show(); // 注释掉，隐藏会话筛选UI
    this.hide();

    this.logger('Global Session Filter initialized - UI simplified (hidden)');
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
    const currentSession = this.sessionManager.getSelectedSessionForUI();
    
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
    const currentSession = this.sessionManager.getSelectedSessionForUI();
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
        tooltip = `SII CLI 会话管理 - 显示所有 ${sessions.length} 个会话\n点击切换会话或筛选模式`;
        break;

      case GlobalFilterMode.CURRENT_SESSION:
        const currentSession = this.sessionManager.getSelectedSessionForUI();
        if (currentSession) {
          const sessionName = currentSession.metadata.name || `会话 ${currentSession.id.slice(-8)}`;
          text = `$(pulse) ${sessionName}`;
          tooltip = `SII CLI 当前会话: ${sessionName}\n工作目录: ${currentSession.rootUri.fsPath}\n点击切换到其他会话`;
        } else {
          text = '$(pulse) 无活跃会话';
          tooltip = 'SII CLI - 当前没有活跃会话\n点击创建或选择会话';
        }
        break;

      case GlobalFilterMode.SELECTED_SESSION:
        const selectedName = this.currentFilterState.selectedSessionName || '已选择会话';
        text = `$(circle-filled) ${selectedName}`;
        tooltip = `SII CLI 选中会话: ${selectedName}\n点击切换到其他会话`;
        break;

      case GlobalFilterMode.UNASSIGNED:
        text = '$(question) 未分配数据';
        tooltip = 'SII CLI - 显示未分配给任何会话的数据\n点击切换会话筛选';
        break;

      default:
        text = '$(gear) SII CLI 会话';
        tooltip = 'SII CLI 会话管理\n点击选择会话或筛选模式';
    }

    this.statusBarItem.text = text;
    this.statusBarItem.tooltip = tooltip;

    // 根据会话状态调整颜色
    if (this.currentFilterState.mode === GlobalFilterMode.CURRENT_SESSION) {
      const currentSession = this.sessionManager.getSelectedSessionForUI();
      if (currentSession) {
        // 有活跃会话时使用突出显示
        this.statusBarItem.backgroundColor = new vscode.ThemeColor('statusBarItem.prominentBackground');
      } else {
        // 无活跃会话时使用警告色
        this.statusBarItem.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
      }
    } else {
      // 其他模式使用默认背景
      this.statusBarItem.backgroundColor = undefined;
    }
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
        const currentSession = this.sessionManager.getSelectedSessionForUI();
        return currentSession ? [currentSession.id] : [];
        
      case GlobalFilterMode.SELECTED_SESSION:
        return this.currentFilterState.selectedSessionId ? [this.currentFilterState.selectedSessionId] : [];
        
      default:
        return [];
    }
  }

  /**
   * 根据当前筛选获取文件变更
   * SIMPLIFIED: 统一显示所有文件变更，按时间排序
   */
  getFilteredFileChanges() {
    // 🔧 简化逻辑：直接返回所有文件变更，实现时间序列显示
    return this.activityStore.getFileChanges();
    
    // 注释掉的原有复杂筛选逻辑（保留用于回滚）
    /*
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
    */
  }

  /**
   * 根据当前筛选获取命令
   * SIMPLIFIED: 统一显示所有命令历史，按时间排序
   */
  getFilteredCommands() {
    // 🔧 简化逻辑：直接返回所有命令历史，实现时间序列显示
    return this.activityStore.getCommands();
    
    // 注释掉的原有复杂筛选逻辑（保留用于回滚）
    /*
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
    */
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
   * 通用数据筛选方法 - 支持任何包含 sessionId 字段的对象
   */
  filterItems<T extends { sessionId?: string }>(items: T[]): T[] {
    const sessionIds = this.getFilteredSessionIds();
    
    if (sessionIds === 'ALL') {
      return items;
    }
    
    if (sessionIds === 'UNASSIGNED') {
      return items.filter(item => !item.sessionId);
    }
    
    if (Array.isArray(sessionIds) && sessionIds.length > 0) {
      return items.filter(item => item.sessionId && sessionIds.includes(item.sessionId));
    }
    
    return [];
  }

  /**
   * 检查指定会话是否应该被显示
   */
  shouldShowSession(sessionId: string): boolean {
    const sessionIds = this.getFilteredSessionIds();
    
    if (sessionIds === 'ALL') {
      return true;
    }
    
    if (sessionIds === 'UNASSIGNED') {
      return false; // 未分配模式下不显示任何会话
    }
    
    if (Array.isArray(sessionIds)) {
      return sessionIds.includes(sessionId);
    }
    
    return false;
  }

  /**
   * 获取当前筛选描述（用于UI显示）
   */
  getFilterDescription(): string {
    switch (this.currentFilterState.mode) {
      case GlobalFilterMode.ALL_SESSIONS:
        const totalSessions = this.activityStore.getSessions().length;
        return `显示所有会话 (${totalSessions})`;
        
      case GlobalFilterMode.CURRENT_SESSION:
        const currentSession = this.sessionManager.getSelectedSessionForUI();
        return currentSession 
          ? `仅显示当前会话: ${currentSession.metadata.name || currentSession.id.slice(-8)}`
          : '仅显示当前会话（无活跃会话）';
        
      case GlobalFilterMode.SELECTED_SESSION:
        return this.currentFilterState.selectedSessionName
          ? `仅显示会话: ${this.currentFilterState.selectedSessionName}`
          : '仅显示选定会话';
        
      case GlobalFilterMode.UNASSIGNED:
        return '仅显示未分配数据';
        
      default:
        return '未知筛选模式';
    }
  }

  /**
   * 获取筛选状态摘要（用于调试）
   */
  getFilterSummary(): {
    mode: string;
    targetSessionId?: string;
    totalSessions: number;
    visibleSessions: number;
    description: string;
  } {
    const allSessions = this.activityStore.getSessions();
    const filteredSessions = this.getFilteredSessions();
    
    return {
      mode: this.currentFilterState.mode,
      targetSessionId: this.currentFilterState.selectedSessionId,
      totalSessions: allSessions.length,
      visibleSessions: filteredSessions.length,
      description: this.getFilterDescription()
    };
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