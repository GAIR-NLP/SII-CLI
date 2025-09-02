/**
 * Enhanced Commands Provider - 基于 ActivityStore 的增强命令历史视图
 * 支持按会话分组显示命令、受影响文件统计和状态追踪
 */

import * as vscode from 'vscode';
import { Command, FileChange, IActivityStore, Session } from './activity-store-types';
import { GlobalSessionFilter } from './global-session-filter';
import { ISessionManager } from './session-manager';
// 🔧 新增：导入统一差异显示服务
import { UnifiedDiffService } from './unified-diff-service';

export enum CommandsViewMode {
  BY_SESSION = 'bySession',     // 按会话分组显示（默认）
  BY_TIME = 'byTime',           // 按时间顺序显示
  BY_STATUS = 'byStatus',       // 按状态分组显示
  CURRENT_SESSION_ONLY = 'currentSessionOnly' // 只显示当前会话
}

export enum CommandsFilterMode {
  ALL = 'all',                  // 所有命令
  RUNNING = 'running',          // 运行中的命令
  COMPLETED = 'completed',      // 已完成的命令（成功+失败）
  SUCCESS_ONLY = 'successOnly', // 只显示成功的命令
  FAILED_ONLY = 'failedOnly'    // 只显示失败的命令
}

interface CommandTreeItem extends vscode.TreeItem {
  itemType: 'command' | 'session' | 'file' | 'category' | 'info';
  commandData?: Command;
  session?: Session;
  fileChange?: FileChange;
  category?: string;
  commands?: Command[];
}

export class EnhancedCommandsProvider implements vscode.TreeDataProvider<CommandTreeItem> {
  private _onDidChangeTreeData = new vscode.EventEmitter<CommandTreeItem | undefined | null | void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  private viewMode: CommandsViewMode = CommandsViewMode.BY_SESSION;
  private filterMode: CommandsFilterMode = CommandsFilterMode.ALL;
  private currentSessionId?: string;
  // 🔧 新增：统一差异显示服务
  private unifiedDiffService: UnifiedDiffService;

  constructor(
    private readonly activityStore: IActivityStore,
    private readonly sessionManager: ISessionManager,
    private readonly logger: (message: string) => void,
    private readonly globalFilter?: GlobalSessionFilter
  ) {
    // 🔧 初始化统一差异显示服务
    this.unifiedDiffService = new UnifiedDiffService(activityStore, logger);
    // 监听会话变化
    this.sessionManager.onSessionChanged(({ action, session }) => {
      if (action === 'activated' || action === 'created') {
        this.currentSessionId = session.id;
      }
      this.refresh();
    });

    // 监听数据变化
    this.activityStore.on('dataChanged', ({ type }) => {
      if (type === 'command' || type === 'session' || type === 'fileChange') {
        this.refresh();
      }
    });

    // 监听命令变化 - 使用数据变化事件
    // 注意：具体的命令事件名称可能不同，这里使用通用的数据变化事件

    // 获取当前会话（仅用于UI初始状态）
    this.currentSessionId = this.sessionManager.getSelectedSessionForUI()?.id;

    // 监听全局会话筛选器变化
    if (this.globalFilter) {
      this.globalFilter.onFilterChanged(() => {
        this.refresh();
      });
    }
  }

  getTreeItem(element: CommandTreeItem): vscode.TreeItem {
    const item = new vscode.TreeItem(element.label!, element.collapsibleState);
    
    item.iconPath = element.iconPath;
    item.tooltip = element.tooltip;
    item.description = element.description;
    item.contextValue = element.contextValue;
    item.command = element.command;

    return item;
  }

  async getChildren(element?: CommandTreeItem): Promise<CommandTreeItem[]> {
    if (!element) {
      return this.getRootItems();
    }

    switch (element.itemType) {
      case 'session':
        return this.getCommandsForSession(element.session!);
      case 'command':
        return this.getFilesForCommand(element.commandData!);
      case 'category':
        return this.getCommandsForCategory(element.category!, element.commands!);
      default:
        return [];
    }
  }

  private async getRootItems(): Promise<CommandTreeItem[]> {
    const commands = this.getFilteredCommands();
    
    if (commands.length === 0) {
      return [{
        itemType: 'info',
        label: '暂无命令历史',
        iconPath: new vscode.ThemeIcon('info'),
        collapsibleState: vscode.TreeItemCollapsibleState.None,
        tooltip: '当没有执行任何命令时显示此消息'
      }];
    }

    switch (this.viewMode) {
      case CommandsViewMode.BY_SESSION:
        return this.groupCommandsBySession(commands);
      case CommandsViewMode.BY_TIME:
        return this.sortCommandsByTime(commands);
      case CommandsViewMode.BY_STATUS:
        return this.groupCommandsByStatus(commands);
      case CommandsViewMode.CURRENT_SESSION_ONLY:
        return this.getCurrentSessionCommands(commands);
      default:
        return this.sortCommandsByTime(commands);
    }
  }

  private getFilteredCommands(): Command[] {
    let baseCommands: Command[];
    
    // 首先应用全局会话筛选器（最重要的筛选）
    if (this.globalFilter) {
      baseCommands = this.globalFilter.getFilteredCommands();
      this.logger(`[COMMANDS] Global filter applied, ${baseCommands.length} commands`);
    } else {
      // 回退到本地筛选逻辑
      const filter: any = {};
      
      // 如果是当前会话模式，添加会话ID筛选
      if (this.viewMode === CommandsViewMode.CURRENT_SESSION_ONLY && this.currentSessionId) {
        filter.sessionId = this.currentSessionId;
      }
      
      baseCommands = this.activityStore.getCommands(filter);
    }

    // 然后应用本地状态筛选（在全局筛选的基础上进一步筛选）
    switch (this.filterMode) {
      case CommandsFilterMode.RUNNING:
        baseCommands = baseCommands.filter(cmd => cmd.status === 'running');
        break;
      case CommandsFilterMode.SUCCESS_ONLY:
        baseCommands = baseCommands.filter(cmd => cmd.status === 'success');
        break;
      case CommandsFilterMode.FAILED_ONLY:
        baseCommands = baseCommands.filter(cmd => cmd.status === 'failed');
        break;
      case CommandsFilterMode.COMPLETED:
        baseCommands = baseCommands.filter(cmd => cmd.status === 'success' || cmd.status === 'failed');
        break;
    }

    let commands = baseCommands;

    // 对于 COMPLETED 模式，需要手动筛选
    if (this.filterMode === CommandsFilterMode.COMPLETED) {
      commands = commands.filter(cmd => cmd.status === 'success' || cmd.status === 'failed');
    }

    return commands;
  }

  private async groupCommandsBySession(commands: Command[]): Promise<CommandTreeItem[]> {
    const sessionGroups = new Map<string, { session: Session; commands: Command[] }>();
    const sessions = this.activityStore.getSessions();
    const sessionMap = new Map(sessions.map(s => [s.id, s]));

    // 按会话分组
    for (const command of commands) {
      const session = sessionMap.get(command.sessionId);
      if (session) {
        if (!sessionGroups.has(command.sessionId)) {
          sessionGroups.set(command.sessionId, { session, commands: [] });
        }
        sessionGroups.get(command.sessionId)!.commands.push(command);
      }
    }

    const items: CommandTreeItem[] = [];

    // 按会话状态和时间排序：活跃会话在前，然后按创建时间倒序
    const sortedGroups = Array.from(sessionGroups.values()).sort((a, b) => {
      // 活跃会话在前
      if (a.session.status === 'active' && b.session.status !== 'active') {return -1;}
      if (a.session.status !== 'active' && b.session.status === 'active') {return 1;}
      
      // 相同状态按创建时间倒序
      return b.session.createdAt - a.session.createdAt;
    });

    for (const { session, commands: sessionCommands } of sortedGroups) {
      const runningCount = sessionCommands.filter(c => c.status === 'running').length;
      const successCount = sessionCommands.filter(c => c.status === 'success').length;
      const failedCount = sessionCommands.filter(c => c.status === 'failed').length;

      const sessionItem: CommandTreeItem = {
        itemType: 'session',
        session,
        label: session.metadata.name || `会话 ${session.id.slice(0, 8)}`,
        description: `${sessionCommands.length}条命令`,
        tooltip: this.formatSessionTooltip(session, runningCount, successCount, failedCount),
        iconPath: this.getSessionIcon(session),
        contextValue: 'session',
        collapsibleState: sessionCommands.length > 0 
          ? vscode.TreeItemCollapsibleState.Expanded 
          : vscode.TreeItemCollapsibleState.None
      };

      items.push(sessionItem);
    }

    return items;
  }

  private async getCommandsForSession(session: Session): Promise<CommandTreeItem[]> {
    const commands = this.activityStore.getCommands({ sessionId: session.id });
    
    // 按开始时间倒序排列
    commands.sort((a, b) => b.startedAt - a.startedAt);

    return commands.map(command => this.createCommandTreeItem(command));
  }

  private async sortCommandsByTime(commands: Command[]): Promise<CommandTreeItem[]> {
    // 按开始时间倒序排列
    commands.sort((a, b) => b.startedAt - a.startedAt);
    
    return commands.map(command => this.createCommandTreeItem(command));
  }

  private async groupCommandsByStatus(commands: Command[]): Promise<CommandTreeItem[]> {
    const statusGroups = {
      running: commands.filter(c => c.status === 'running'),
      success: commands.filter(c => c.status === 'success'),
      failed: commands.filter(c => c.status === 'failed')
    };

    const items: CommandTreeItem[] = [];

    // 添加各状态分组
    if (statusGroups.running.length > 0) {
      items.push({
        itemType: 'category',
        category: 'running',
        commands: statusGroups.running,
        label: `运行中 (${statusGroups.running.length})`,
        iconPath: new vscode.ThemeIcon('loading~spin'),
        collapsibleState: vscode.TreeItemCollapsibleState.Expanded,
        contextValue: 'statusCategory'
      });
    }

    if (statusGroups.success.length > 0) {
      items.push({
        itemType: 'category',
        category: 'success',
        commands: statusGroups.success,
        label: `已成功 (${statusGroups.success.length})`,
        iconPath: new vscode.ThemeIcon('check', new vscode.ThemeColor('testing.iconPassed')),
        collapsibleState: vscode.TreeItemCollapsibleState.Collapsed,
        contextValue: 'statusCategory'
      });
    }

    if (statusGroups.failed.length > 0) {
      items.push({
        itemType: 'category',
        category: 'failed',
        commands: statusGroups.failed,
        label: `已失败 (${statusGroups.failed.length})`,
        iconPath: new vscode.ThemeIcon('error', new vscode.ThemeColor('testing.iconFailed')),
        collapsibleState: vscode.TreeItemCollapsibleState.Collapsed,
        contextValue: 'statusCategory'
      });
    }

    return items;
  }

  private async getCurrentSessionCommands(commands: Command[]): Promise<CommandTreeItem[]> {
    if (!this.currentSessionId) {
      return [{
        itemType: 'info',
        label: '没有当前活跃会话',
        iconPath: new vscode.ThemeIcon('info'),
        collapsibleState: vscode.TreeItemCollapsibleState.None
      }];
    }

    const sessionCommands = commands.filter(c => c.sessionId === this.currentSessionId);
    
    if (sessionCommands.length === 0) {
      return [{
        itemType: 'info',
        label: '当前会话没有命令历史',
        iconPath: new vscode.ThemeIcon('info'),
        collapsibleState: vscode.TreeItemCollapsibleState.None
      }];
    }

    // 按开始时间倒序排列
    sessionCommands.sort((a, b) => b.startedAt - a.startedAt);
    
    return sessionCommands.map(command => this.createCommandTreeItem(command));
  }

  private async getCommandsForCategory(category: string, commands: Command[]): Promise<CommandTreeItem[]> {
    // 按开始时间倒序排列
    commands.sort((a, b) => b.startedAt - a.startedAt);
    
    return commands.map(command => this.createCommandTreeItem(command));
  }

  private async getFilesForCommand(command: Command): Promise<CommandTreeItem[]> {
    if (command.affectedFileIds.length === 0) {
      return [{
        itemType: 'info',
        label: '没有影响的文件',
        iconPath: new vscode.ThemeIcon('file'),
        collapsibleState: vscode.TreeItemCollapsibleState.None,
        tooltip: '此命令没有导致文件变更'
      }];
    }

    const fileChanges: FileChange[] = [];
    
    // 获取相关的文件变更
    for (const fileId of command.affectedFileIds) {
      const changes = this.activityStore.getFileChanges({ commandId: command.id });
      fileChanges.push(...changes);
    }

    // 去重并按文件路径分组
    const fileMap = new Map<string, FileChange[]>();
    for (const change of fileChanges) {
      const path = change.fileUri.fsPath;
      if (!fileMap.has(path)) {
        fileMap.set(path, []);
      }
      fileMap.get(path)!.push(change);
    }

    const items: CommandTreeItem[] = [];
    
    for (const [filePath, changes] of fileMap.entries()) {
      const latestChange = changes.sort((a, b) => b.timestamp - a.timestamp)[0];
      const changeCount = changes.length;
      
      items.push({
        itemType: 'file',
        fileChange: latestChange,
        label: this.getFileName(filePath),
        description: changeCount > 1 ? `${changeCount}次变更` : this.getChangeTypeLabel(latestChange.changeType),
        tooltip: `${filePath}\n${this.formatFileChangeTooltip(changes)}`,
        iconPath: this.getFileChangeIcon(latestChange.changeType),
        contextValue: 'fileChange',
        collapsibleState: vscode.TreeItemCollapsibleState.None,
        command: {
          command: 'siiCli.showCommandDiff',
          title: '查看文件差异',
          arguments: [command.id]
        }
      });
    }

    // 按文件名排序
    items.sort((a, b) => (a.label as string).localeCompare(b.label as string));

    return items;
  }

  private createCommandTreeItem(command: Command): CommandTreeItem {
    const hasFiles = command.affectedFileIds.length > 0;
    const duration = command.endedAt ? command.endedAt - command.startedAt : Date.now() - command.startedAt;
    
    // ✅ 根据操作类型添加点击行为
    let clickCommand: vscode.Command | undefined;
    const operationType = command.metadata.operationType;
    
    if (operationType === 'run_shell' && command.metadata.output) {
      // 显示命令输出
      clickCommand = {
        command: 'siiCli.showCommandOutput',
        title: '查看命令输出',
        arguments: [command.id]
      };
    } else if ((operationType === 'write_file' || operationType === 'edit_file') && hasFiles) {
      // 显示文件差异
      clickCommand = {
        command: 'siiCli.showCommandDiff',
        title: '查看文件差异',
        arguments: [command.id]
      };
    }
    
    return {
      itemType: 'command',
      commandData: command,
      label: this.formatCommandLabel(command),
      description: this.formatCommandDescription(command, duration),
      tooltip: this.formatCommandTooltip(command, duration),
      iconPath: this.getCommandIcon(command.status),
      contextValue: `command-${command.status}`,
      collapsibleState: hasFiles 
        ? vscode.TreeItemCollapsibleState.Collapsed 
        : vscode.TreeItemCollapsibleState.None,
      command: clickCommand
    };
  }

  // === 格式化方法 ===

  private formatCommandLabel(command: Command): string {
    // ✅ 显示操作类型图标
    const operationType = command.metadata.operationType;
    let icon = '';
    
    switch (operationType) {
      case 'write_file':
        icon = '📝 ';
        break;
      case 'edit_file':
        icon = '✏️ ';
        break;
      case 'run_shell':
        icon = '⚙️ ';
        break;
      default:
        icon = '🔧 ';
    }
    
    // 截断过长的命令，显示主要部分
    const text = command.text.length > 40 
      ? command.text.substring(0, 37) + '...' 
      : command.text;
    
    return `${icon}${text}`;
  }

  private formatCommandDescription(command: Command, duration: number): string {
    const durationStr = this.formatDuration(duration);
    const fileCount = command.affectedFileIds.length;
    const parts: string[] = [];
    
    // ✅ 添加操作类型标识
    const operationType = command.metadata.operationType;
    if (operationType && operationType !== 'other') {
      parts.push(this.getOperationTypeLabel(operationType));
    }
    
    // 添加状态信息
    if (command.status === 'running') {
      parts.push('运行中');
    }
    
    // 添加持续时间
    parts.push(durationStr);
    
    // ✅ 根据操作类型显示不同信息
    if (operationType === 'run_shell' && command.metadata.output) {
      const outputLines = (command.metadata.output.stdout?.length || 0) + (command.metadata.output.stderr?.length || 0);
      if (outputLines > 0) {
        parts.push(`${outputLines}行输出`);
      }
    } else {
      parts.push(`${fileCount}个文件`);
    }
    
    return parts.join(' • ');
  }

  private formatCommandTooltip(command: Command, duration: number): string {
    const lines = [
      `命令: ${command.text}`,
      `状态: ${this.getStatusLabel(command.status)}`,
    ];

    // ✅ 显示操作类型详情
    const operationType = command.metadata.operationType;
    if (operationType) {
      lines.push(`操作类型: ${this.getOperationTypeLabel(operationType)}`);
    }

    lines.push(`开始: ${new Date(command.startedAt).toLocaleString()}`);

    if (command.endedAt) {
      lines.push(`结束: ${new Date(command.endedAt).toLocaleString()}`);
    }
    
    lines.push(`耗时: ${this.formatDuration(duration)}`);

    // ✅ 显示文件操作详情
    if (command.metadata.fileOperations) {
      const fileOp = command.metadata.fileOperations;
      lines.push(`文件操作: ${fileOp.operationType} (${fileOp.targetFiles.length}个文件)`);
      if (fileOp.description) {
        lines.push(`操作描述: ${fileOp.description}`);
      }
    } else {
      lines.push(`影响文件: ${command.affectedFileIds.length}个`);
    }

    // ✅ 显示输出摘要
    if (command.metadata.output) {
      const output = command.metadata.output;
      const stdoutCount = output.stdout?.length || 0;
      const stderrCount = output.stderr?.length || 0;
      
      if (stdoutCount > 0 || stderrCount > 0) {
        lines.push(`输出: ${stdoutCount}行stdout, ${stderrCount}行stderr`);
        if (output.truncated) {
          lines.push(`输出已截断 (显示最后100行)`);
        }
      }
    }

    if (command.metadata.exitCode !== undefined) {
      lines.push(`退出码: ${command.metadata.exitCode}`);
    }

    if (command.metadata.error) {
      lines.push(`错误: ${command.metadata.error}`);
    }

    return lines.join('\n');
  }

  private formatSessionTooltip(session: Session, running: number, success: number, failed: number): string {
    const lines = [
      `会话ID: ${session.id}`,
      `类型: ${session.type === 'terminal' ? '终端会话' : '聊天会话'}`,
      `状态: ${session.status === 'active' ? '活跃' : '已关闭'}`,
      `工作目录: ${session.rootUri.fsPath}`,
      `创建时间: ${new Date(session.createdAt).toLocaleString()}`,
      '',
      `命令统计:`,
      `  运行中: ${running}`,
      `  成功: ${success}`,
      `  失败: ${failed}`,
      `  总计: ${running + success + failed}`
    ];

    return lines.join('\n');
  }

  private formatFileChangeTooltip(changes: FileChange[]): string {
    const changeTypes = changes.map(c => this.getChangeTypeLabel(c.changeType));
    const sources = changes.map(c => c.source);
    
    const lines = [
      `变更次数: ${changes.length}`,
      `变更类型: ${[...new Set(changeTypes)].join(', ')}`,
      `变更来源: ${[...new Set(sources)].join(', ')}`,
    ];

    return lines.join('\n');
  }

  private formatDuration(ms: number): string {
    if (ms < 1000) {return `${ms}ms`;}
    if (ms < 60000) {return `${(ms / 1000).toFixed(1)}s`;}
    if (ms < 3600000) {return `${Math.floor(ms / 60000)}m ${Math.floor((ms % 60000) / 1000)}s`;}
    return `${Math.floor(ms / 3600000)}h ${Math.floor((ms % 3600000) / 60000)}m`;
  }

  private getStatusLabel(status: 'pending_confirmation' | 'awaiting_approval' | 'approved' | 'running' | 'executing' | 'success' | 'failed' | 'cancelled'): string {
    switch (status) {
      case 'pending_confirmation': return '等待确认';
      case 'awaiting_approval': return '等待批准';
      case 'approved': return '已确认';
      case 'running': return '运行中';
      case 'executing': return '执行中';
      case 'success': return '成功';
      case 'failed': return '失败';
      case 'cancelled': return '已取消';
      default: return status;
    }
  }

  private getChangeTypeLabel(changeType: string): string {
    switch (changeType) {
      case 'add': return '新增';
      case 'modify': return '修改';
      case 'delete': return '删除';
      case 'rename': return '重命名';
      default: return changeType;
    }
  }

  private getFileName(filePath: string): string {
    return filePath.split(/[/\\]/).pop() || filePath;
  }

  private getOperationTypeLabel(operationType: 'write_file' | 'edit_file' | 'run_shell' | 'other' | 'pending'): string {
    switch (operationType) {
      case 'write_file':
        return '创建文件';
      case 'edit_file':
        return '编辑文件';
      case 'pending':
        return '等待确认';
      case 'run_shell':
        return '执行命令';
      case 'other':
        return '其他操作';
      default:
        return operationType;
    }
  }

  // === 图标方法 ===

  private getCommandIcon(status: 'pending_confirmation' | 'awaiting_approval' | 'approved' | 'running' | 'executing' | 'success' | 'failed' | 'cancelled'): vscode.ThemeIcon {
    switch (status) {
      case 'pending_confirmation':
        return new vscode.ThemeIcon('question', new vscode.ThemeColor('charts.yellow'));
      case 'awaiting_approval':
        return new vscode.ThemeIcon('clock', new vscode.ThemeColor('charts.orange'));
      case 'approved':
        return new vscode.ThemeIcon('check-all', new vscode.ThemeColor('charts.green'));
      case 'running':
        return new vscode.ThemeIcon('loading~spin');
      case 'executing':
        return new vscode.ThemeIcon('gear~spin', new vscode.ThemeColor('charts.blue'));
      case 'success':
        return new vscode.ThemeIcon('check', new vscode.ThemeColor('testing.iconPassed'));
      case 'failed':
        return new vscode.ThemeIcon('error', new vscode.ThemeColor('testing.iconFailed'));
      case 'cancelled':
        return new vscode.ThemeIcon('circle-slash', new vscode.ThemeColor('charts.red'));
      default:
        return new vscode.ThemeIcon('terminal');
    }
  }

  private getSessionIcon(session: Session): vscode.ThemeIcon {
    if (session.type === 'chat') {
      return new vscode.ThemeIcon('comment-discussion');
    }
    
    return session.status === 'active' 
      ? new vscode.ThemeIcon('terminal', new vscode.ThemeColor('terminal.ansiGreen'))
      : new vscode.ThemeIcon('terminal');
  }

  private getFileChangeIcon(changeType: string): vscode.ThemeIcon {
    switch (changeType) {
      case 'add':
        return new vscode.ThemeIcon('diff-added', new vscode.ThemeColor('gitDecoration.addedResourceForeground'));
      case 'modify':
        return new vscode.ThemeIcon('diff-modified', new vscode.ThemeColor('gitDecoration.modifiedResourceForeground'));
      case 'delete':
        return new vscode.ThemeIcon('diff-removed', new vscode.ThemeColor('gitDecoration.deletedResourceForeground'));
      case 'rename':
        return new vscode.ThemeIcon('diff-renamed', new vscode.ThemeColor('gitDecoration.renamedResourceForeground'));
      default:
        return new vscode.ThemeIcon('file');
    }
  }

  // === 公共方法 ===

  refresh(): void {
    this._onDidChangeTreeData.fire();
  }

  setViewMode(mode: CommandsViewMode): void {
    this.viewMode = mode;
    this.refresh();
  }

  setFilterMode(mode: CommandsFilterMode): void {
    this.filterMode = mode;
    this.refresh();
  }

  getCurrentViewMode(): CommandsViewMode {
    return this.viewMode;
  }

  getCurrentFilterMode(): CommandsFilterMode {
    return this.filterMode;
  }

  // 🔧 新增：显示命令差异
  async showCommandDiff(commandId: string): Promise<void> {
    this.logger(`[COMMANDS-PROVIDER] Showing diff for command: ${commandId}`);
    await this.unifiedDiffService.showCommandDiff(commandId, {
      title: 'Command File Changes',
      autoFocus: false,
      preserveFocus: true
    });
  }

  // 获取统计信息
  getStats(): {
    totalCommands: number;
    runningCommands: number;
    successCommands: number;
    failedCommands: number;
    sessionsWithCommands: number;
  } {
    const allCommands = this.activityStore.getCommands();
    const sessionsWithCommands = new Set(allCommands.map(c => c.sessionId)).size;

    return {
      totalCommands: allCommands.length,
      runningCommands: allCommands.filter(c => c.status === 'running').length,
      successCommands: allCommands.filter(c => c.status === 'success').length,
      failedCommands: allCommands.filter(c => c.status === 'failed').length,
      sessionsWithCommands
    };
  }
}