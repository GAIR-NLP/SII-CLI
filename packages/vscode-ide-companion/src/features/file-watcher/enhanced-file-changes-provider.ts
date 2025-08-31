/**
 * Enhanced File Changes Provider - 基于 ActivityStore 的增强文件变更视图
 * 支持会话筛选、源标识、多种显示模式
 */

import * as path from 'path';
import * as vscode from 'vscode';
import { FileChange, IActivityStore, Session } from './activity-store-types';
import { GlobalSessionFilter } from './global-session-filter';
import { ISessionManager } from './session-manager';
// 🔧 新增：导入统一差异显示服务
import { UnifiedDiffService } from './unified-diff-service';

export enum FileChangesViewMode {
  BY_TIME = 'byTime',           // 按时间排序
  BY_FILE = 'byFile',           // 按文件分组
  BY_SOURCE = 'bySource',       // 按来源分组
  BY_SESSION = 'bySession'      // 按会话分组
}

export enum FileChangesFilter {
  ALL = 'all',
  CURRENT_SESSION = 'currentSession',
  CLI_ONLY = 'cliOnly',
  USER_ONLY = 'userOnly'
}

interface FileChangeTreeItem extends vscode.TreeItem {
  itemType: 'category' | 'file' | 'fileGroup' | 'session' | 'change';
  fileChange?: FileChange;
  fileChanges?: FileChange[];
  category?: string;
  sessionId?: string;
  filePath?: string;
  metadata?: {
    sessionName?: string;
    commandCount?: number;
    changeCount?: number;
  };
}

export class EnhancedFileChangesProvider implements vscode.TreeDataProvider<FileChangeTreeItem> {
  private _onDidChangeTreeData = new vscode.EventEmitter<FileChangeTreeItem | undefined | null | void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  private viewMode: FileChangesViewMode = FileChangesViewMode.BY_FILE;
  private filter: FileChangesFilter = FileChangesFilter.ALL;
  private maxDisplayItems = 100;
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
    // 监听数据变化
    this.activityStore.on('dataChanged', ({ type }) => {
      if (type === 'fileChange' || type === 'session' || type === 'command') {
        this.refresh();
      }
    });

    // 监听会话变化
    this.sessionManager.onSessionChanged(() => {
      if (this.filter === FileChangesFilter.CURRENT_SESSION) {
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

  // === 视图模式控制 ===

  setViewMode(mode: FileChangesViewMode): void {
    this.viewMode = mode;
    this.refresh();
    this.logger(`File changes view mode changed to: ${mode}`);
  }

  setFilter(filter: FileChangesFilter): void {
    this.filter = filter;
    this.refresh();
    this.logger(`File changes filter changed to: ${filter}`);
  }

  getViewMode(): FileChangesViewMode {
    return this.viewMode;
  }

  getFilter(): FileChangesFilter {
    return this.filter;
  }

  setMaxDisplayItems(max: number): void {
    this.maxDisplayItems = max;
    this.refresh();
  }

  // === TreeDataProvider 实现 ===

  getTreeItem(element: FileChangeTreeItem): vscode.TreeItem {
    return element;
  }

  getChildren(element?: FileChangeTreeItem): Thenable<FileChangeTreeItem[]> {
    if (!element) {
      // 根级别
      return Promise.resolve(this.getRootItems());
    } else {
      // 子级别
      return Promise.resolve(this.getChildItems(element));
    }
  }

  getParent(element: FileChangeTreeItem): vscode.ProviderResult<FileChangeTreeItem> {
    // 简化实现，不支持父项导航
    return null;
  }

  // === 私有方法 ===

  private getRootItems(): FileChangeTreeItem[] {
    const changes = this.getFilteredFileChanges();
    
    if (changes.length === 0) {
      return this.createEmptyStateItems();
    }

    switch (this.viewMode) {
      case FileChangesViewMode.BY_TIME:
        return this.createTimeBasedItems(changes);
      case FileChangesViewMode.BY_FILE:
        return this.createFileBasedItems(changes);
      case FileChangesViewMode.BY_SOURCE:
        return this.createSourceBasedItems(changes);
      case FileChangesViewMode.BY_SESSION:
        return this.createSessionBasedItems(changes);
      default:
        return this.createTimeBasedItems(changes);
    }
  }

  private getChildItems(parent: FileChangeTreeItem): FileChangeTreeItem[] {
    switch (parent.itemType) {
      case 'category':
        return this.getCategoryChildren(parent);
      case 'fileGroup':
        return this.getFileGroupChildren(parent);
      case 'session':
        return this.getSessionChildren(parent);
      default:
        return [];
    }
  }

  private getFilteredFileChanges(): FileChange[] {
    let baseChanges: FileChange[];
    
    // 首先应用全局会话筛选器（最重要的筛选）
    if (this.globalFilter) {
      baseChanges = this.globalFilter.getFilteredFileChanges();
      this.logger(`[FILE-CHANGES] Global filter applied, ${baseChanges.length} changes`);
    } else {
      // 回退到本地筛选逻辑
      let filter: any = { limit: this.maxDisplayItems };

      // 应用会话筛选
      if (this.filter === FileChangesFilter.CURRENT_SESSION) {
        const currentSession = this.sessionManager.getSelectedSessionForUI();
        if (currentSession) {
          filter.sessionId = currentSession.id;
        } else {
          return []; // 没有当前会话时返回空
        }
      }
      
      baseChanges = this.activityStore.getFileChanges(filter);
    }

    // 然后应用本地源筛选（在全局筛选的基础上进一步筛选）
    if (this.filter === FileChangesFilter.CLI_ONLY) {
      baseChanges = baseChanges.filter(change => change.source === 'CLI');
    } else if (this.filter === FileChangesFilter.USER_ONLY) {
      baseChanges = baseChanges.filter(change => change.source === 'USER');
    }

    // 最终限制数量
    const limitedChanges = baseChanges.slice(0, this.maxDisplayItems);
    
    this.logger(`[FILE-CHANGES] Final filtered result: ${limitedChanges.length} changes`);
    if (this.globalFilter) {
      const filterSummary = this.globalFilter.getFilterSummary();
      this.logger(`[FILE-CHANGES] Filter summary: ${filterSummary.description}`);
    }
    
    return limitedChanges;
  }

  // === 不同视图模式的实现 ===

  private createTimeBasedItems(changes: FileChange[]): FileChangeTreeItem[] {
    // 按时间直接显示，最新的在前
    return changes
      .sort((a, b) => b.timestamp - a.timestamp)
      .map(change => this.createFileChangeItem(change));
  }

  private createFileBasedItems(changes: FileChange[]): FileChangeTreeItem[] {
    // 按文件路径分组
    const fileGroups = new Map<string, FileChange[]>();
    
    changes.forEach(change => {
      const filePath = change.fileUri.fsPath;
      if (!fileGroups.has(filePath)) {
        fileGroups.set(filePath, []);
      }
      fileGroups.get(filePath)!.push(change);
    });

    return Array.from(fileGroups.entries()).map(([filePath, fileChanges]) => {
      // ✅ 按时间排序，获取最早和最晚的变更
      const sortedChanges = fileChanges.sort((a, b) => a.timestamp - b.timestamp);
      const firstChange = sortedChanges[0];
      const latestChange = sortedChanges[sortedChanges.length - 1];
      const fileName = path.basename(filePath);
      
      // ✅ 增强文件组视图：显示来源和会话信息
      const sources = [...new Set(fileChanges.map(c => c.source))];
      const sessions = [...new Set(fileChanges.filter(c => c.sessionId).map(c => c.sessionId))];
      const cliChanges = fileChanges.filter(c => c.source === 'CLI');
      
      // ✅ 改进描述信息，区分CLI和USER变更
      let description = `${fileChanges.length}次变更`;
      if (cliChanges.length > 0 && cliChanges.length !== fileChanges.length) {
        description = `${cliChanges.length}次CLI • ${fileChanges.length - cliChanges.length}次USER`;
      } else if (sources.length > 0) {
        description += ` • ${sources.join('/')}`;
      }
      if (sessions.length > 0) {
        description += ` • ${sessions.length}会话`;
      }
      
      // ✅ 增强点击行为：支持会话内初始/最终对比
      let clickCommand: vscode.Command | undefined;
      if (sessions.length > 1) {
        // 多会话间的文件比较
        clickCommand = {
          command: 'siiCli.compareFileAcrossSessions',
          title: '跨会话文件比较',
          arguments: [filePath, sessions]
        };
      } else if (cliChanges.length > 1) {
        // ✅ 会话内CLI变更的初始/最终对比
        clickCommand = {
          command: 'siiCli.compareSessionFileChanges',
          title: '会话内文件变更对比',
          arguments: [filePath, firstChange.id, latestChange.id]
        };
      } else if (fileChanges.length > 1) {
        // 同文件的历史变更比较
        clickCommand = {
          command: 'siiCli.showFileHistory',
          title: '查看文件变更历史',
          arguments: [filePath, fileChanges]
        };
      } else {
        // 单个文件变更的diff
        clickCommand = {
          command: 'vscode.diff',
          title: '查看变更',
          arguments: [
            vscode.Uri.file(filePath + '.before'),
            vscode.Uri.file(filePath),
            `${fileName} - 变更对比`
          ]
        };
      }
      
      return {
        label: fileName,
        description,
        tooltip: this.createEnhancedFileGroupTooltip(filePath, fileChanges, sessions),
        collapsibleState: fileChanges.length > 1 ? 
          vscode.TreeItemCollapsibleState.Collapsed : 
          vscode.TreeItemCollapsibleState.None,
        contextValue: sessions.length > 1 ? 'fileGroupMultiSession' : 'fileGroup',
        resourceUri: latestChange.fileUri,
        iconPath: this.getEnhancedFileIcon(latestChange.changeType, sessions.length > 1),
        itemType: 'fileGroup',
        filePath,
        fileChanges,
        command: clickCommand
      } as FileChangeTreeItem;
    }).sort((a, b) => {
      const labelA = typeof a.label === 'string' ? a.label : (a.label?.label || '');
      const labelB = typeof b.label === 'string' ? b.label : (b.label?.label || '');
      return labelA.localeCompare(labelB);
    });
  }

  private createSourceBasedItems(changes: FileChange[]): FileChangeTreeItem[] {
    const sourceGroups = new Map<string, FileChange[]>();
    
    changes.forEach(change => {
      const source = change.source;
      if (!sourceGroups.has(source)) {
        sourceGroups.set(source, []);
      }
      sourceGroups.get(source)!.push(change);
    });

    return Array.from(sourceGroups.entries()).map(([source, sourceChanges]) => ({
      label: this.getSourceDisplayName(source),
      description: `${sourceChanges.length} changes`,
      tooltip: `File changes from ${source} source`,
      collapsibleState: vscode.TreeItemCollapsibleState.Expanded,
      contextValue: 'sourceCategory',
      iconPath: this.getSourceIcon(source),
      itemType: 'category',
      category: source,
      fileChanges: sourceChanges.sort((a, b) => b.timestamp - a.timestamp)
    } as FileChangeTreeItem));
  }

  private createSessionBasedItems(changes: FileChange[]): FileChangeTreeItem[] {
    const sessionGroups = new Map<string, FileChange[]>();
    const unassignedChanges: FileChange[] = [];

    changes.forEach(change => {
      if (change.sessionId) {
        if (!sessionGroups.has(change.sessionId)) {
          sessionGroups.set(change.sessionId, []);
        }
        sessionGroups.get(change.sessionId)!.push(change);
      } else {
        unassignedChanges.push(change);
      }
    });

    const items: FileChangeTreeItem[] = [];

    // 按会话分组的项目
    sessionGroups.forEach((sessionChanges, sessionId) => {
      const session = this.activityStore.getSession(sessionId);
      const sessionName = session?.metadata.name || `Session ${sessionId.slice(-8)}`;
      
      items.push({
        label: sessionName,
        description: `${sessionChanges.length} changes`,
        tooltip: this.createSessionTooltip(session, sessionChanges),
        collapsibleState: vscode.TreeItemCollapsibleState.Expanded,
        contextValue: 'sessionCategory',
        iconPath: this.getSessionIcon(session),
        itemType: 'session',
        sessionId,
        fileChanges: sessionChanges.sort((a, b) => b.timestamp - a.timestamp),
        metadata: {
          sessionName,
          changeCount: sessionChanges.length
        }
      } as FileChangeTreeItem);
    });

    // 未分配的变更
    if (unassignedChanges.length > 0) {
      items.push({
        label: 'Unassigned Changes',
        description: `${unassignedChanges.length} changes`,
        tooltip: 'File changes not associated with any session',
        collapsibleState: vscode.TreeItemCollapsibleState.Expanded,
        contextValue: 'unassignedCategory',
        iconPath: new vscode.ThemeIcon('question'),
        itemType: 'category',
        category: 'unassigned',
        fileChanges: unassignedChanges.sort((a, b) => b.timestamp - a.timestamp)
      } as FileChangeTreeItem);
    }

    return items;
  }

  private createEmptyStateItems(): FileChangeTreeItem[] {
    const message = this.getEmptyStateMessage();
    
    return [{
      label: message,
      description: 'No file changes found',
      tooltip: 'No file changes match the current filter criteria',
      collapsibleState: vscode.TreeItemCollapsibleState.None,
      contextValue: 'emptyState',
      iconPath: new vscode.ThemeIcon('info'),
      itemType: 'category'
    } as FileChangeTreeItem];
  }

  private getEmptyStateMessage(): string {
    switch (this.filter) {
      case FileChangesFilter.CURRENT_SESSION:
        return 'No changes in current session';
      case FileChangesFilter.CLI_ONLY:
        return 'No CLI changes found';
      case FileChangesFilter.USER_ONLY:
        return 'No user changes found';
      default:
        return 'No file changes found';
    }
  }

  // === 子项目获取 ===

  private getCategoryChildren(parent: FileChangeTreeItem): FileChangeTreeItem[] {
    if (!parent.fileChanges) {return [];}
    
    return parent.fileChanges.map(change => this.createFileChangeItem(change));
  }

  private getFileGroupChildren(parent: FileChangeTreeItem): FileChangeTreeItem[] {
    if (!parent.fileChanges) {return [];}
    
    return parent.fileChanges
      .sort((a, b) => b.timestamp - a.timestamp)
      .map(change => this.createFileChangeItem(change));
  }

  private getSessionChildren(parent: FileChangeTreeItem): FileChangeTreeItem[] {
    if (!parent.fileChanges) {return [];}
    
    return parent.fileChanges
      .sort((a, b) => b.timestamp - a.timestamp)
      .map(change => this.createFileChangeItem(change));
  }

  // === 创建单个文件变更项 ===

  private createFileChangeItem(change: FileChange): FileChangeTreeItem {
    const fileName = path.basename(change.fileUri.fsPath);
    
    // 构建描述信息
    const parts = [
      this.getChangeTypeLabel(change.changeType),
      `(${change.source})`
    ];

    if (change.sessionId) {
      const session = this.activityStore.getSession(change.sessionId);
      if (session) {
        parts.push(`[${session.metadata.name || session.id.slice(-8)}]`);
      }
    }

    return {
      label: fileName,
      description: parts.join(' '),
      tooltip: this.createFileChangeTooltip(change),
      collapsibleState: vscode.TreeItemCollapsibleState.None,
      contextValue: 'fileChange',
      resourceUri: change.fileUri,
      iconPath: this.getFileChangeIcon(change.changeType),
      itemType: 'change',
      fileChange: change,
      command: {
        command: 'sii-cli.fileChange.showDiff',
        title: 'Show Diff',
        arguments: [change]
      }
    } as FileChangeTreeItem;
  }

  // === 辅助方法 ===

  private createFileChangeTooltip(change: FileChange): string {
    const lines = [
      `File: ${change.fileUri.fsPath}`,
      `Type: ${this.getChangeTypeLabel(change.changeType)}`,
      `Source: ${change.source}`,
      `Time: ${new Date(change.timestamp).toLocaleString()}`,
      `Size: ${this.formatFileSize(change.size)}`
    ];

    if (change.sessionId) {
      const session = this.activityStore.getSession(change.sessionId);
      lines.push(`Session: ${session?.metadata.name || change.sessionId}`);
    }

    if (change.commandId) {
      const command = this.activityStore.getCommand(change.commandId);
      lines.push(`Command: ${command?.text || change.commandId}`);
    }

    return lines.join('\n');
  }

  private createFileGroupTooltip(filePath: string, changes: FileChange[]): string {
    const latestChange = changes[0];
    const oldestChange = changes[changes.length - 1];
    
    return [
      `File: ${filePath}`,
      `Changes: ${changes.length}`,
      `First: ${new Date(oldestChange.timestamp).toLocaleString()}`,
      `Latest: ${new Date(latestChange.timestamp).toLocaleString()}`,
      `Sources: ${[...new Set(changes.map(c => c.source))].join(', ')}`
    ].join('\n');
  }

  private createEnhancedFileGroupTooltip(filePath: string, changes: FileChange[], sessions: (string | undefined)[]): string {
    const latestChange = changes.sort((a, b) => b.timestamp - a.timestamp)[0];
    const oldestChange = changes.sort((a, b) => a.timestamp - b.timestamp)[0];
    const sources = [...new Set(changes.map(c => c.source))];
    const validSessions = sessions.filter(s => s !== undefined) as string[];
    
    const lines = [
      `文件: ${filePath}`,
      `变更次数: ${changes.length}`,
      `首次变更: ${new Date(oldestChange.timestamp).toLocaleString()}`,
      `最新变更: ${new Date(latestChange.timestamp).toLocaleString()}`,
      `变更来源: ${sources.join(', ')}`
    ];
    
    // ✅ 显示会话信息
    if (validSessions.length > 0) {
      lines.push(`涉及会话: ${validSessions.length}个`);
      
      // 显示每个会话的详细信息
      validSessions.forEach(sessionId => {
        const session = this.activityStore.getSession(sessionId);
        const sessionChanges = changes.filter(c => c.sessionId === sessionId);
        const sessionName = session?.metadata.name || sessionId.slice(-8);
        lines.push(`  • ${sessionName}: ${sessionChanges.length}次变更`);
      });
      
      // ✅ 多会话提示
      if (validSessions.length > 1) {
        lines.push('');
        lines.push('💡 点击可进行跨会话文件比较');
      }
    }
    
    return lines.join('\n');
  }

  private createSessionTooltip(session: Session | undefined, changes: FileChange[]): string {
    if (!session) {return `${changes.length} changes`;}
    
    return [
      `Session: ${session.metadata.name}`,
      `Type: ${session.type}`,
      `Status: ${session.status}`,
      `Changes: ${changes.length}`,
      `Root: ${session.rootUri.fsPath}`,
      `Created: ${new Date(session.createdAt).toLocaleString()}`
    ].join('\n');
  }

  private getSourceDisplayName(source: string): string {
    switch (source) {
      case 'CLI': return 'SII CLI Changes';
      case 'USER': return 'User Changes';
      default: return `${source} Changes`;
    }
  }

  private getChangeTypeLabel(type: FileChange['changeType']): string {
    switch (type) {
      case 'add': return 'Added';
      case 'modify': return 'Modified';
      case 'delete': return 'Deleted';
      case 'rename': return 'Renamed';
      default: return type;
    }
  }

  private getFileChangeIcon(type: FileChange['changeType']): vscode.ThemeIcon {
    switch (type) {
      case 'add':
        return new vscode.ThemeIcon('add', new vscode.ThemeColor('gitDecoration.addedResourceForeground'));
      case 'modify':
        return new vscode.ThemeIcon('edit', new vscode.ThemeColor('gitDecoration.modifiedResourceForeground'));
      case 'delete':
        return new vscode.ThemeIcon('trash', new vscode.ThemeColor('gitDecoration.deletedResourceForeground'));
      case 'rename':
        return new vscode.ThemeIcon('file-moved', new vscode.ThemeColor('gitDecoration.renamedResourceForeground'));
      default:
        return new vscode.ThemeIcon('file');
    }
  }

  private getEnhancedFileIcon(type: FileChange['changeType'], isMultiSession: boolean): vscode.ThemeIcon {
    if (isMultiSession) {
      // ✅ 多会话文件特殊图标
      switch (type) {
        case 'add':
          return new vscode.ThemeIcon('diff-added', new vscode.ThemeColor('gitDecoration.addedResourceForeground'));
        case 'modify':
          return new vscode.ThemeIcon('git-merge', new vscode.ThemeColor('gitDecoration.modifiedResourceForeground'));
        case 'delete':
          return new vscode.ThemeIcon('diff-removed', new vscode.ThemeColor('gitDecoration.deletedResourceForeground'));
        case 'rename':
          return new vscode.ThemeIcon('diff-renamed', new vscode.ThemeColor('gitDecoration.renamedResourceForeground'));
        default:
          return new vscode.ThemeIcon('files', new vscode.ThemeColor('charts.purple'));
      }
    } else {
      // 单会话使用标准图标
      return this.getFileChangeIcon(type);
    }
  }

  private getSourceIcon(source: string): vscode.ThemeIcon {
    switch (source) {
      case 'CLI':
        return new vscode.ThemeIcon('terminal', new vscode.ThemeColor('terminal.ansiBlue'));
      case 'USER':
        return new vscode.ThemeIcon('person', new vscode.ThemeColor('terminal.ansiGreen'));
      default:
        return new vscode.ThemeIcon('question');
    }
  }

  private getSessionIcon(session: Session | undefined): vscode.ThemeIcon {
    if (!session) {
      return new vscode.ThemeIcon('circle-outline');
    }

    const color = session.status === 'active' ? 'terminal.ansiGreen' : 'terminal.ansiYellow';
    const icon = session.type === 'terminal' ? 'terminal' : 'comment-discussion';
    
    return new vscode.ThemeIcon(icon, new vscode.ThemeColor(color));
  }

  private formatFileSize(bytes: number): string {
    if (bytes === 0) {return '0 B';}

    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));

    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  }

  // 🔧 新增：显示文件差异
  async showFileDiff(change: FileChange): Promise<void> {
    this.logger(`[FILE-CHANGES-PROVIDER] Showing diff for file: ${change.fileUri.fsPath}`);
    await this.unifiedDiffService.showFileDiff(change, {
      title: 'File Change Diff',
      autoFocus: false,
      preserveFocus: true
    });
  }
}