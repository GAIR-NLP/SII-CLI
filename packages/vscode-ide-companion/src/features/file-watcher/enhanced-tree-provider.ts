/**
 * 增强的文件变化树视图提供程序 - 支持SII CLI特定信息显示
 */

import * as vscode from 'vscode';
import * as path from 'path';
import { 
  FileChange, 
  FileChangeType, 
  FileChangeTreeItem, 
  IFileChangeHistory,
  EnhancedChangeSource
} from './types';
import { SIICommandSession } from './sii-cli-types';

/**
 * 增强的树项，包含更多SII CLI上下文信息
 */
interface EnhancedTreeItem extends vscode.TreeItem {
  // SII CLI相关信息
  sessionId?: string;
  siiCommand?: string;  // 改名避免与vscode.TreeItem.command冲突
  operation?: string;
  isHighPriority?: boolean;
  changeSource?: EnhancedChangeSource;
  
  // 原有信息
  fileChange?: FileChange;
  fileChanges?: FileChange[];
}

export class EnhancedTreeProvider implements vscode.TreeDataProvider<EnhancedTreeItem> {
  private _onDidChangeTreeData = new vscode.EventEmitter<EnhancedTreeItem | undefined | null | void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  private groupByFile = true;
  private groupBySession = false; // 新增：按SII CLI会话分组
  private maxDisplayItems = 50;
  private activeSessions = new Map<string, SIICommandSession>();

  constructor(
    private readonly history: IFileChangeHistory,
    private readonly logger: (message: string) => void
  ) {}

  refresh(): void {
    this._onDidChangeTreeData.fire();
  }

  toggleGrouping(): void {
    if (this.groupByFile && !this.groupBySession) {
      // 文件分组 -> 会话分组
      this.groupByFile = false;
      this.groupBySession = true;
    } else if (!this.groupByFile && this.groupBySession) {
      // 会话分组 -> 时间排序
      this.groupBySession = false;
    } else {
      // 时间排序 -> 文件分组
      this.groupByFile = true;
    }
    this.refresh();
  }

  setActiveSessions(sessions: SIICommandSession[]): void {
    this.activeSessions.clear();
    sessions.forEach(session => {
      this.activeSessions.set(session.id, session);
    });
    this.refresh();
  }

  setMaxDisplayItems(count: number): void {
    this.maxDisplayItems = count;
    this.refresh();
  }

  getTreeItem(element: EnhancedTreeItem): vscode.TreeItem {
    return element;
  }

  getChildren(element?: EnhancedTreeItem): Thenable<EnhancedTreeItem[]> {
    if (!element) {
      // 根级别
      return Promise.resolve(this.getRootItems());
    } else if (element.contextValue === 'siiSession') {
      // SII CLI会话的子项
      return Promise.resolve(this.getSessionChildren(element));
    } else if (element.contextValue === 'fileGroup') {
      // 文件分组的子项
      return Promise.resolve(this.getFileGroupChildren(element));
    } else {
      // 叶子节点，没有子项
      return Promise.resolve([]);
    }
  }

  private getRootItems(): EnhancedTreeItem[] {
    const changes = this.history.getLatestChanges(this.maxDisplayItems);
    
    if (changes.length === 0) {
      const emptyItem: EnhancedTreeItem = new vscode.TreeItem('No file changes', vscode.TreeItemCollapsibleState.None);
      emptyItem.description = 'Start SII CLI to see file changes';
      emptyItem.contextValue = 'empty';
      emptyItem.iconPath = new vscode.ThemeIcon('info');
      return [emptyItem];
    }

    if (this.groupBySession) {
      return this.createSessionGroups(changes);
    } else if (this.groupByFile) {
      return this.createFileGroups(changes);
    } else {
      return this.createTimeBasedItems(changes);
    }
  }

  /**
   * 按SII CLI会话分组显示
   */
  private createSessionGroups(changes: FileChange[]): EnhancedTreeItem[] {
    const sessionGroups = new Map<string, FileChange[]>();
    const unknownSessionChanges: FileChange[] = [];

    // 分组变化
    changes.forEach(change => {
      // 尝试从变化中提取会话信息（这需要在FileChange中存储会话ID）
      const sessionId = this.extractSessionId(change);
      if (sessionId) {
        if (!sessionGroups.has(sessionId)) {
          sessionGroups.set(sessionId, []);
        }
        sessionGroups.get(sessionId)!.push(change);
      } else {
        unknownSessionChanges.push(change);
      }
    });

    const items: EnhancedTreeItem[] = [];

    // 创建会话分组项
    for (const [sessionId, sessionChanges] of sessionGroups.entries()) {
      const session = this.activeSessions.get(sessionId);
      const sessionItem: EnhancedTreeItem = new vscode.TreeItem(
        session ? this.getSessionDisplayName(session) : `Session ${sessionId.substring(0, 8)}`,
        vscode.TreeItemCollapsibleState.Collapsed
      );

      sessionItem.description = `${sessionChanges.length} files changed`;
      sessionItem.contextValue = 'siiSession';
      sessionItem.iconPath = new vscode.ThemeIcon('terminal');
      sessionItem.sessionId = sessionId;
      sessionItem.siiCommand = session?.command;
      
      if (session) {
        sessionItem.tooltip = this.createSessionTooltip(session, sessionChanges.length);
      }

      // 存储会话变化
      (sessionItem as any).sessionChanges = sessionChanges;
      (sessionItem as any).session = session;

      items.push(sessionItem);
    }

    // 添加非会话相关的变化
    if (unknownSessionChanges.length > 0) {
      const otherItem: EnhancedTreeItem = new vscode.TreeItem(
        'Other Changes',
        vscode.TreeItemCollapsibleState.Collapsed
      );
      otherItem.description = `${unknownSessionChanges.length} changes`;
      otherItem.contextValue = 'otherGroup';
      otherItem.iconPath = new vscode.ThemeIcon('file-directory');
      
      (otherItem as any).fileChanges = unknownSessionChanges;
      items.push(otherItem);
    }

    return items.sort((a, b) => {
      // 按时间排序，最新的在前
      const aTime = this.getLatestChangeTime((a as any).sessionChanges || (a as any).fileChanges || []);
      const bTime = this.getLatestChangeTime((b as any).sessionChanges || (b as any).fileChanges || []);
      return bTime - aTime;
    });
  }

  /**
   * 按文件分组显示（增强版）
   */
  private createFileGroups(changes: FileChange[]): EnhancedTreeItem[] {
    const groupedChanges = new Map<string, FileChange[]>();

    // 按文件路径分组
    changes.forEach(change => {
      const filePath = change.filePath;
      if (!groupedChanges.has(filePath)) {
        groupedChanges.set(filePath, []);
      }
      groupedChanges.get(filePath)!.push(change);
    });

    // 创建文件分组项
    return Array.from(groupedChanges.entries()).map(([filePath, fileChanges]) => {
      const fileName = path.basename(filePath);
      const relativePath = vscode.workspace.asRelativePath(filePath);
      const latestChange = fileChanges[0]; // 假设已按时间排序

      const item: EnhancedTreeItem = new vscode.TreeItem(
        fileName,
        fileChanges.length > 1 ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None
      );

      // 增强描述信息
      const siiChanges = fileChanges.filter(c => c.source === 'sii-cli').length;
      const description = siiChanges > 0 
        ? `${fileChanges.length} changes (${siiChanges} from SII CLI)`
        : `${fileChanges.length} changes`;
      
      item.description = description;
      item.tooltip = this.createFileTooltip(relativePath, fileChanges);
      item.contextValue = 'fileGroup';
      item.iconPath = this.getEnhancedFileIcon(latestChange);
      item.resourceUri = vscode.Uri.file(filePath);

      // 标记高优先级文件
      item.isHighPriority = this.isHighPriorityFile(filePath);
      
      // 存储数据
      (item as any).filePath = filePath;
      (item as any).fileChanges = fileChanges;

      return item;
    }).sort((a, b) => {
      // 优先显示SII CLI相关变化和高优先级文件
      const aPriority = this.getFilePriority(a);
      const bPriority = this.getFilePriority(b);
      if (aPriority !== bPriority) {
        return bPriority - aPriority;
      }
      
      return path.basename(a.resourceUri!.fsPath).localeCompare(
        path.basename(b.resourceUri!.fsPath)
      );
    });
  }

  /**
   * 时间排序显示（增强版）
   */
  private createTimeBasedItems(changes: FileChange[]): EnhancedTreeItem[] {
    return changes.map(change => {
      const fileName = path.basename(change.filePath);
      const relativePath = vscode.workspace.asRelativePath(change.filePath);
      
      const item: EnhancedTreeItem = new vscode.TreeItem(fileName, vscode.TreeItemCollapsibleState.None);
      item.description = this.getEnhancedChangeDescription(change);
      item.tooltip = this.createChangeTooltip(relativePath, change);
      item.contextValue = 'fileChange';
      item.iconPath = this.getEnhancedFileIcon(change);
      item.resourceUri = vscode.Uri.file(change.filePath);

      // 存储变化信息
      item.fileChange = change;
      item.isHighPriority = this.isHighPriorityFile(change.filePath);

      return item;
    });
  }

  private getSessionChildren(element: EnhancedTreeItem): EnhancedTreeItem[] {
    const sessionChanges = (element as any).sessionChanges as FileChange[];
    
    // 按文件分组显示会话内的变化
    const groupedChanges = new Map<string, FileChange[]>();
    sessionChanges.forEach(change => {
      const filePath = change.filePath;
      if (!groupedChanges.has(filePath)) {
        groupedChanges.set(filePath, []);
      }
      groupedChanges.get(filePath)!.push(change);
    });

    return Array.from(groupedChanges.entries()).map(([filePath, changes]) => {
      const fileName = path.basename(filePath);
      const latestChange = changes[0];
      
      const item: EnhancedTreeItem = new vscode.TreeItem(
        fileName,
        changes.length > 1 ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None
      );

      item.description = changes.length > 1 ? `${changes.length} changes` : this.getEnhancedChangeDescription(latestChange);
      item.contextValue = changes.length > 1 ? 'fileGroup' : 'fileChange';
      item.iconPath = this.getEnhancedFileIcon(latestChange);
      item.resourceUri = vscode.Uri.file(filePath);
      
      if (changes.length === 1) {
        item.fileChange = latestChange;
      } else {
        (item as any).fileChanges = changes;
      }

      return item;
    });
  }

  private getFileGroupChildren(element: EnhancedTreeItem): EnhancedTreeItem[] {
    const fileChanges = (element as any).fileChanges as FileChange[];
    
    return fileChanges.map(change => {
      const item: EnhancedTreeItem = new vscode.TreeItem(
        this.formatTimestamp(change.timestamp),
        vscode.TreeItemCollapsibleState.None
      );

      item.description = this.getEnhancedChangeDescription(change);
      item.tooltip = this.createChangeTooltip('', change);
      item.contextValue = 'fileChange';
      item.iconPath = this.getEnhancedFileIcon(change);
      item.resourceUri = vscode.Uri.file(change.filePath);

      item.fileChange = change;
      return item;
    });
  }

  private getEnhancedChangeDescription(change: FileChange): string {
    const timeStr = this.formatTimestamp(change.timestamp);
    let desc = `${change.changeType} • ${timeStr}`;
    
    if (change.source === 'sii-cli') {
      desc = `🤖 ${desc}`;
    } else if (change.source === 'user') {
      desc = `👤 ${desc}`;
    }
    
    return desc;
  }

  private getEnhancedFileIcon(change: FileChange): vscode.ThemeIcon {
    // 根据变化类型和来源选择图标
    if (change.source === 'sii-cli') {
      switch (change.changeType) {
        case FileChangeType.CREATED:
          return new vscode.ThemeIcon('robot', new vscode.ThemeColor('gitDecoration.addedResourceForeground'));
        case FileChangeType.MODIFIED:
          return new vscode.ThemeIcon('robot', new vscode.ThemeColor('gitDecoration.modifiedResourceForeground'));
        case FileChangeType.DELETED:
          return new vscode.ThemeIcon('robot', new vscode.ThemeColor('gitDecoration.deletedResourceForeground'));
      }
    }

    // 默认图标
    switch (change.changeType) {
      case FileChangeType.CREATED:
        return new vscode.ThemeIcon('add', new vscode.ThemeColor('gitDecoration.addedResourceForeground'));
      case FileChangeType.MODIFIED:
        return new vscode.ThemeIcon('edit', new vscode.ThemeColor('gitDecoration.modifiedResourceForeground'));
      case FileChangeType.DELETED:
        return new vscode.ThemeIcon('remove', new vscode.ThemeColor('gitDecoration.deletedResourceForeground'));
      default:
        return new vscode.ThemeIcon('file');
    }
  }

  private createSessionTooltip(session: SIICommandSession, changeCount: number): string {
    return [
      `Command: ${session.command}`,
      `Files changed: ${changeCount}`,
      `Started: ${this.formatTimestamp(session.startTime)}`,
      `Status: ${session.status}`,
      session.endTime ? `Ended: ${this.formatTimestamp(session.endTime)}` : undefined
    ].filter(Boolean).join('\n');
  }

  private createFileTooltip(relativePath: string, changes: FileChange[]): string {
    const latestChange = changes[0];
    const siiChanges = changes.filter(c => c.source === 'sii-cli').length;
    
    return [
      relativePath,
      `Total changes: ${changes.length}`,
      siiChanges > 0 ? `SII CLI changes: ${siiChanges}` : undefined,
      `Latest: ${this.formatTimestamp(latestChange.timestamp)}`,
      `Source: ${latestChange.source}`
    ].filter(Boolean).join('\n');
  }

  private createChangeTooltip(relativePath: string, change: FileChange): string {
    return [
      relativePath || vscode.workspace.asRelativePath(change.filePath),
      `Type: ${change.changeType}`,
      `Time: ${this.formatTimestamp(change.timestamp)}`,
      `Source: ${change.source}`,
      `Size: ${this.formatFileSize(change.size)}`
    ].join('\n');
  }

  private getSessionDisplayName(session: SIICommandSession): string {
    // 从命令中提取简短描述
    const command = session.command;
    const parts = command.split(' ');
    const mainCommand = parts.length > 1 ? parts.slice(0, 2).join(' ') : command;
    
    return `${mainCommand} (${session.id.substring(0, 8)})`;
  }

  private extractSessionId(change: FileChange): string | undefined {
    // 这需要在FileChange中存储会话ID，或者通过其他方式关联
    // 临时实现：可能需要扩展FileChange接口
    return (change as any).sessionId;
  }

  private getFilePriority(item: EnhancedTreeItem): number {
    const fileChanges = (item as any).fileChanges as FileChange[];
    const hasSIIChanges = fileChanges.some(c => c.source === 'sii-cli');
    const isHighPriority = item.isHighPriority;
    
    return (hasSIIChanges ? 2 : 0) + (isHighPriority ? 1 : 0);
  }

  private getLatestChangeTime(changes: FileChange[]): number {
    return changes.length > 0 ? Math.max(...changes.map(c => c.timestamp)) : 0;
  }

  private isHighPriorityFile(filePath: string): boolean {
    const importantExtensions = ['.ts', '.js', '.py', '.md', '.json'];
    const ext = path.extname(filePath).toLowerCase();
    return importantExtensions.includes(ext) || path.basename(filePath) === 'package.json';
  }

  private formatTimestamp(timestamp: number): string {
    const date = new Date(timestamp);
    return date.toLocaleString();
  }

  private formatFileSize(size: number): string {
    if (size < 1024) {
      return `${size} B`;
    }
    if (size < 1024 * 1024) {
      return `${(size / 1024).toFixed(1)} KB`;
    }
    return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  }
}