/**
 * 分类文件变更树视图提供器
 * 支持按来源（SII CLI vs 用户手动）分类显示文件变更
 */

import * as vscode from 'vscode';
import * as path from 'path';
import { 
  FileChange, 
  FileChangeType, 
  ChangeSource,
  IFileChangeHistory
} from './types';

interface CategoryTreeItem extends vscode.TreeItem {
  category?: 'sii-cli' | 'user-manual' | 'external';
  fileChange?: FileChange;
  fileChanges?: FileChange[];
}

export class CategorizedTreeProvider implements vscode.TreeDataProvider<CategoryTreeItem> {
  private _onDidChangeTreeData = new vscode.EventEmitter<CategoryTreeItem | undefined | null | void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  private maxDisplayItems = 50;

  constructor(
    private readonly history: IFileChangeHistory,
    private readonly logger: (message: string) => void
  ) {}

  refresh(): void {
    this._onDidChangeTreeData.fire();
  }

  getTreeItem(element: CategoryTreeItem): vscode.TreeItem {
    return element;
  }

  getChildren(element?: CategoryTreeItem): Thenable<CategoryTreeItem[]> {
    if (!element) {
      // 根级别 - 显示分类
      return Promise.resolve(this.getCategoryItems());
    } else if (element.category) {
      // 分类级别 - 显示该分类下的文件变更
      return Promise.resolve(this.getCategoryChildren(element.category));
    } else {
      // 叶子节点
      return Promise.resolve([]);
    }
  }

  private getCategoryItems(): CategoryTreeItem[] {
    const changes = this.history.getLatestChanges(this.maxDisplayItems);
    
    if (changes.length === 0) {
      const emptyItem = new vscode.TreeItem('No file changes', vscode.TreeItemCollapsibleState.None);
      emptyItem.description = 'Start SII CLI to see file changes';
      emptyItem.contextValue = 'empty';
      return [emptyItem as CategoryTreeItem];
    }

    // 按来源分类
    const siiCliChanges = changes.filter(c => c.source === ChangeSource.SII_CLI);
    const userChanges = changes.filter(c => c.source === ChangeSource.USER);
    const externalChanges = changes.filter(c => c.source === ChangeSource.EXTERNAL);

    const categories: CategoryTreeItem[] = [];

    // SII CLI 分类
    if (siiCliChanges.length > 0) {
      const siiItem = new vscode.TreeItem(
        'SII CLI Operations',
        vscode.TreeItemCollapsibleState.Expanded
      );
      siiItem.description = `${siiCliChanges.length} changes`;
      siiItem.tooltip = `File changes made by SII CLI tools`;
      siiItem.contextValue = 'category';
      siiItem.iconPath = new vscode.ThemeIcon('terminal', new vscode.ThemeColor('terminal.ansiGreen'));
      (siiItem as CategoryTreeItem).category = 'sii-cli';
      categories.push(siiItem as CategoryTreeItem);
    }

    // 用户手动分类
    if (userChanges.length > 0) {
      const userItem = new vscode.TreeItem(
        'Manual Changes',
        vscode.TreeItemCollapsibleState.Collapsed
      );
      userItem.description = `${userChanges.length} changes`;
      userItem.tooltip = `File changes made manually by user`;
      userItem.contextValue = 'category';
      userItem.iconPath = new vscode.ThemeIcon('person', new vscode.ThemeColor('terminal.ansiBlue'));
      (userItem as CategoryTreeItem).category = 'user-manual';
      categories.push(userItem as CategoryTreeItem);
    }

    // 外部工具分类
    if (externalChanges.length > 0) {
      const externalItem = new vscode.TreeItem(
        'External Tools',
        vscode.TreeItemCollapsibleState.Collapsed
      );
      externalItem.description = `${externalChanges.length} changes`;
      externalItem.tooltip = `File changes made by external tools`;
      externalItem.contextValue = 'category';
      externalItem.iconPath = new vscode.ThemeIcon('tools', new vscode.ThemeColor('terminal.ansiYellow'));
      (externalItem as CategoryTreeItem).category = 'external';
      categories.push(externalItem as CategoryTreeItem);
    }

    return categories;
  }

  private getCategoryChildren(category: 'sii-cli' | 'user-manual' | 'external'): CategoryTreeItem[] {
    const changes = this.history.getLatestChanges(this.maxDisplayItems);
    
    let filteredChanges: FileChange[];
    switch (category) {
      case 'sii-cli':
        filteredChanges = changes.filter(c => c.source === ChangeSource.SII_CLI);
        break;
      case 'user-manual':
        filteredChanges = changes.filter(c => c.source === ChangeSource.USER);
        break;
      case 'external':
        filteredChanges = changes.filter(c => c.source === ChangeSource.EXTERNAL);
        break;
    }

    // 按文件分组
    const fileGroups = new Map<string, FileChange[]>();
    filteredChanges.forEach(change => {
      const filePath = change.filePath;
      if (!fileGroups.has(filePath)) {
        fileGroups.set(filePath, []);
      }
      fileGroups.get(filePath)!.push(change);
    });

    return Array.from(fileGroups.entries()).map(([filePath, fileChanges]) => {
      const fileName = path.basename(filePath);
      const relativePath = vscode.workspace.asRelativePath(filePath);
      const latestChange = fileChanges[0]; // 最新的变更

      const item = new vscode.TreeItem(fileName, vscode.TreeItemCollapsibleState.None);
      item.description = `${fileChanges.length > 1 ? `${fileChanges.length} changes` : this.getChangeDescription(latestChange)}`;
      item.tooltip = `${relativePath}\nLatest: ${this.formatTimestamp(latestChange.timestamp)}\nSource: ${this.getSourceDisplayName(latestChange.source)}`;
      item.contextValue = 'fileChange';
      item.iconPath = this.getFileIcon(latestChange.changeType);
      item.resourceUri = vscode.Uri.file(filePath);

      // 存储变化信息
      (item as CategoryTreeItem).fileChange = latestChange;
      (item as CategoryTreeItem).fileChanges = fileChanges;

      return item as CategoryTreeItem;
    }).sort((a, b) => {
      // 按文件名排序
      return path.basename(a.resourceUri!.fsPath).localeCompare(
        path.basename(b.resourceUri!.fsPath)
      );
    });
  }

  private getChangeDescription(change: FileChange): string {
    const time = this.formatTimestamp(change.timestamp);
    const type = change.changeType.toLowerCase();
    return `${type} ${time}`;
  }

  private formatTimestamp(timestamp: number): string {
    const date = new Date(timestamp);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / (1000 * 60));
    
    if (diffMins < 1) {
      return 'just now';
    } else if (diffMins < 60) {
      return `${diffMins}m ago`;
    } else if (diffMins < 24 * 60) {
      const hours = Math.floor(diffMins / 60);
      return `${hours}h ago`;
    } else {
      return date.toLocaleDateString();
    }
  }

  private getSourceDisplayName(source: ChangeSource): string {
    switch (source) {
      case ChangeSource.SII_CLI:
        return 'SII CLI';
      case ChangeSource.USER:
        return 'User Manual';
      case ChangeSource.EXTERNAL:
        return 'External Tool';
      default:
        return 'Unknown';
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

  getParent(element: CategoryTreeItem): vscode.ProviderResult<CategoryTreeItem> {
    // 简化实现，返回null表示没有父项
    return null;
  }
}
