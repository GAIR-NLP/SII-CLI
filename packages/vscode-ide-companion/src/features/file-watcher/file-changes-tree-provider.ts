/**
 * 文件变化树视图提供程序 - 为VSCode树视图提供数据
 */

import * as vscode from 'vscode';
import * as path from 'path';
import { FileChange, FileChangeType, FileChangeTreeItem, IFileChangeHistory } from './types';

export class FileChangesTreeProvider implements vscode.TreeDataProvider<FileChangeTreeItem> {
  private _onDidChangeTreeData = new vscode.EventEmitter<FileChangeTreeItem | undefined | null | void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  private groupByFile = true;
  private maxDisplayItems = 50;

  constructor(
    private readonly history: IFileChangeHistory,
    private readonly logger: (message: string) => void
  ) {}

  refresh(): void {
    this._onDidChangeTreeData.fire();
  }

  toggleGrouping(): void {
    this.groupByFile = !this.groupByFile;
    this.refresh();
  }

  getTreeItem(element: FileChangeTreeItem): vscode.TreeItem {
    return element;
  }

  getChildren(element?: FileChangeTreeItem): Thenable<FileChangeTreeItem[]> {
    if (!element) {
      // 根级别
      return Promise.resolve(this.getRootItems());
    } else if (element.contextValue === 'fileGroup') {
      // 文件分组的子项
      return Promise.resolve(this.getFileGroupChildren(element));
    } else {
      // 叶子节点，没有子项
      return Promise.resolve([]);
    }
  }

  private getRootItems(): FileChangeTreeItem[] {
    const changes = this.history.getLatestChanges(this.maxDisplayItems);
    
    if (changes.length === 0) {
      const emptyItem = new vscode.TreeItem('No file changes', vscode.TreeItemCollapsibleState.None);
      emptyItem.description = 'Start SII CLI to see file changes';
      emptyItem.contextValue = 'empty';
      return [emptyItem as FileChangeTreeItem];
    }

    if (this.groupByFile) {
      return this.createFileGroups(changes);
    } else {
      return this.createTimeBasedItems(changes);
    }
  }

  private createFileGroups(changes: FileChange[]): FileChangeTreeItem[] {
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

      const item = new vscode.TreeItem(
        fileName,
        fileChanges.length > 1 ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None
      );

      item.description = `${fileChanges.length} changes`;
      item.tooltip = `${relativePath}\nLatest: ${this.formatTimestamp(latestChange.timestamp)}\nSource: ${latestChange.source}`;
      item.contextValue = 'fileGroup';
      item.iconPath = this.getFileIcon(latestChange.changeType);
      item.resourceUri = vscode.Uri.file(filePath);

      // 存储文件路径用于获取子项
      (item as any).filePath = filePath;
      (item as any).fileChanges = fileChanges;

      return item as FileChangeTreeItem;
    }).sort((a, b) => {
      // 按文件名排序
      return path.basename(a.resourceUri!.fsPath).localeCompare(
        path.basename(b.resourceUri!.fsPath)
      );
    });
  }

  private createTimeBasedItems(changes: FileChange[]): FileChangeTreeItem[] {
    return changes.map(change => {
      const fileName = path.basename(change.filePath);
      const relativePath = vscode.workspace.asRelativePath(change.filePath);
      
      const item = new vscode.TreeItem(fileName, vscode.TreeItemCollapsibleState.None);
      item.description = this.getChangeDescription(change);
      item.tooltip = `${relativePath}\n${this.formatTimestamp(change.timestamp)}\nType: ${change.changeType}\nSource: ${change.source}`;
      item.contextValue = 'fileChange';
      item.iconPath = this.getFileIcon(change.changeType);
      item.resourceUri = vscode.Uri.file(change.filePath);

      // 存储变化信息
      (item as any).fileChange = change;

      return item as FileChangeTreeItem;
    });
  }

  private getFileGroupChildren(element: FileChangeTreeItem): FileChangeTreeItem[] {
    const fileChanges = (element as any).fileChanges as FileChange[];
    
    return fileChanges.map((change, index) => {
      const item = new vscode.TreeItem(
        `${this.formatTimestamp(change.timestamp)}`,
        vscode.TreeItemCollapsibleState.None
      );

      item.description = this.getChangeDescription(change);
      item.tooltip = `${change.changeType} at ${this.formatTimestamp(change.timestamp)}\nSource: ${change.source}`;
      item.contextValue = 'fileChange';
      item.iconPath = this.getFileIcon(change.changeType);
      item.resourceUri = vscode.Uri.file(change.filePath);

      (item as any).fileChange = change;

      return item as FileChangeTreeItem;
    });
  }

  private getChangeDescription(change: FileChange): string {
    const timeStr = this.formatTimestamp(change.timestamp);
    const typeStr = change.changeType;
    
    return `${typeStr} • ${timeStr}`;
  }

  private formatTimestamp(timestamp: number): string {
    const date = new Date(timestamp);
    const now = new Date();
    
    if (date.toDateString() === now.toDateString()) {
      // 今天，只显示时间
      return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } else {
      // 其他日期，显示日期和时间
      return date.toLocaleString([], { 
        month: 'short', 
        day: 'numeric', 
        hour: '2-digit', 
        minute: '2-digit' 
      });
    }
  }

  private getFileIcon(changeType: FileChangeType): vscode.ThemeIcon {
    switch (changeType) {
      case FileChangeType.CREATED:
        return new vscode.ThemeIcon('add', new vscode.ThemeColor('gitDecoration.addedResourceForeground'));
      case FileChangeType.MODIFIED:
        return new vscode.ThemeIcon('edit', new vscode.ThemeColor('gitDecoration.modifiedResourceForeground'));
      case FileChangeType.DELETED:
        return new vscode.ThemeIcon('trash', new vscode.ThemeColor('gitDecoration.deletedResourceForeground'));
      default:
        return new vscode.ThemeIcon('file');
    }
  }

  setMaxDisplayItems(count: number): void {
    this.maxDisplayItems = Math.max(1, count);
    this.refresh();
  }

  getParent(element: FileChangeTreeItem): vscode.ProviderResult<FileChangeTreeItem> {
    // 简化实现，返回null表示没有父项
    return null;
  }
}