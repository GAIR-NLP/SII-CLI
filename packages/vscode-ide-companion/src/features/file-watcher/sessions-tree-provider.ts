/**
 * SII CLI 会话树视图提供器
 * 显示活跃的SII CLI会话和相关的文件变更
 */

import * as path from 'path';
import * as vscode from 'vscode';
import { SIICommandSession } from './sii-cli-types';

interface SessionTreeItem extends vscode.TreeItem {
  sessionId?: string;
  session?: SIICommandSession;
  fileChange?: any;
}

export class SessionsTreeProvider implements vscode.TreeDataProvider<SessionTreeItem> {
  private _onDidChangeTreeData = new vscode.EventEmitter<SessionTreeItem | undefined | null | void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  private activeSessions: SIICommandSession[] = [];

  constructor(
    private readonly logger: (message: string) => void
  ) {}

  refresh(): void {
    this._onDidChangeTreeData.fire();
  }

  setActiveSessions(sessions: SIICommandSession[]): void {
    this.activeSessions = sessions;
    this.refresh();
  }

  getTreeItem(element: SessionTreeItem): vscode.TreeItem {
    return element;
  }

  getChildren(element?: SessionTreeItem): Thenable<SessionTreeItem[]> {
    if (!element) {
      // 根级别 - 显示活跃会话
      return Promise.resolve(this.getSessionItems());
    } else if (element.sessionId) {
      // 会话级别 - 显示该会话的文件变更
      return Promise.resolve(this.getSessionChildren(element.sessionId));
    } else {
      // 叶子节点
      return Promise.resolve([]);
    }
  }

  private getSessionItems(): SessionTreeItem[] {
    if (this.activeSessions.length === 0) {
      const emptyItem = new vscode.TreeItem('No active sessions', vscode.TreeItemCollapsibleState.None);
      emptyItem.description = 'SII CLI sessions will appear here';
      emptyItem.contextValue = 'empty';
      return [emptyItem as SessionTreeItem];
    }

    return this.activeSessions.map((session, index) => {
      const item = new vscode.TreeItem(
        this.getSessionDisplayName(session),
        vscode.TreeItemCollapsibleState.Expanded
      );

      item.description = `${session.fileChanges.length} files`;
      item.tooltip = this.getSessionTooltip(session);
      item.contextValue = 'session';
      item.iconPath = this.getSessionIcon(session);

      (item as SessionTreeItem).sessionId = `session-${index}`;
      (item as SessionTreeItem).session = session;

      return item as SessionTreeItem;
    }).sort((a, b) => {
      // 按开始时间排序，最新的在前
      const timeA = a.session?.startTime || 0;
      const timeB = b.session?.startTime || 0;
      return timeB - timeA;
    });
  }

  private getSessionChildren(sessionId: string): SessionTreeItem[] {
    // 从sessionId中提取索引
    const index = parseInt(sessionId.replace('session-', ''));
    const session = this.activeSessions[index];
    if (!session) {
      return [];
    }

    return session.fileChanges.map((fileChange: any) => {
      const fileName = path.basename(fileChange.filePath);
      const relativePath = vscode.workspace.asRelativePath(fileChange.filePath);

      const item = new vscode.TreeItem(fileName, vscode.TreeItemCollapsibleState.None);
      item.description = this.getChangeTypeDescription(fileChange.type);
      item.tooltip = `${relativePath}\nType: ${fileChange.type}\nPath: ${fileChange.relativePath}`;
      item.contextValue = 'sessionFileChange';
      item.iconPath = this.getChangeTypeIcon(fileChange.type);
      item.resourceUri = vscode.Uri.file(fileChange.filePath);

      (item as SessionTreeItem).fileChange = fileChange;

      return item as SessionTreeItem;
    });
  }

  private getSessionDisplayName(session: SIICommandSession): string {
    // 提取命令的主要部分
    const command = session.command;
    const maxLength = 30;

    if (command.length <= maxLength) {
      return command;
    }

    return command.substring(0, maxLength - 3) + '...';
  }

  private getSessionTooltip(session: SIICommandSession): string {
    const startTime = new Date(session.startTime).toLocaleTimeString();
    const duration = session.endTime
      ? `${Math.round((session.endTime - session.startTime) / 1000)}s`
      : 'ongoing';

    return [
      `Command: ${session.command}`,
      `Started: ${startTime}`,
      `Duration: ${duration}`,
      `Status: ${session.status}`,
      `Files: ${session.fileChanges.length}`
    ].join('\n');
  }

  private getSessionIcon(session: SIICommandSession): vscode.ThemeIcon {
    switch (session.status) {
      case 'active':
        return new vscode.ThemeIcon('pulse', new vscode.ThemeColor('terminal.ansiGreen'));
      case 'completed':
        return new vscode.ThemeIcon('check', new vscode.ThemeColor('terminal.ansiBlue'));
      case 'failed':
        return new vscode.ThemeIcon('error', new vscode.ThemeColor('terminal.ansiRed'));
      default:
        return new vscode.ThemeIcon('circle-outline');
    }
  }

  private getChangeTypeDescription(type: string): string {
    switch (type.toLowerCase()) {
      case 'created':
        return 'Created';
      case 'modified':
        return 'Modified';
      case 'deleted':
        return 'Deleted';
      default:
        return type;
    }
  }

  private getChangeTypeIcon(type: string): vscode.ThemeIcon {
    switch (type.toLowerCase()) {
      case 'created':
        return new vscode.ThemeIcon('add', new vscode.ThemeColor('gitDecoration.addedResourceForeground'));
      case 'modified':
        return new vscode.ThemeIcon('edit', new vscode.ThemeColor('gitDecoration.modifiedResourceForeground'));
      case 'deleted':
        return new vscode.ThemeIcon('trash', new vscode.ThemeColor('gitDecoration.deletedResourceForeground'));
      default:
        return new vscode.ThemeIcon('file');
    }
  }

  getParent(element: SessionTreeItem): vscode.ProviderResult<SessionTreeItem> {
    // 简化实现，返回null表示没有父项
    return null;
  }
}
