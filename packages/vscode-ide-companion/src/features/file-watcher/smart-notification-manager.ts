/**
 * 智能通知管理器 - 减少烦人弹窗，使用状态栏和轻量通知
 * 参考Cline的用户体验设计
 */

import * as vscode from 'vscode';
import { FileChange, FileChangeType } from './types';
import { SIIEnhancedFileChange } from './sii-cli-types';

/**
 * 通知优先级
 */
export enum NotificationPriority {
  /** 静默 - 仅记录到输出通道 */
  SILENT = 'silent',
  /** 状态栏 - 在状态栏显示简短信息 */
  STATUS_BAR = 'status_bar',
  /** 轻量通知 - 不会阻塞用户操作 */
  LIGHT = 'light',
  /** 重要通知 - 需要用户注意但不阻塞 */
  IMPORTANT = 'important',
  /** 关键通知 - 需要用户立即处理 */
  CRITICAL = 'critical'
}

/**
 * 通知配置
 */
interface NotificationConfig {
  /** 通知优先级 */
  priority: NotificationPriority;
  /** 是否显示操作按钮 */
  showActions?: boolean;
  /** 自动消失时间（毫秒），0表示不自动消失 */
  autoHide?: number;
  /** 是否可以被其他通知覆盖 */
  canOverride?: boolean;
}

export class SmartNotificationManager {
  private statusBarItem: vscode.StatusBarItem;
  private activeNotifications = new Map<string, vscode.Disposable>();
  private notificationHistory: Array<{
    message: string;
    priority: NotificationPriority;
    timestamp: number;
  }> = [];

  constructor(
    private readonly logger: (message: string) => void
  ) {
    // 创建状态栏项
    this.statusBarItem = vscode.window.createStatusBarItem(
      vscode.StatusBarAlignment.Right,
      100
    );
    this.statusBarItem.command = 'siiCli.showNotificationHistory';
    this.statusBarItem.tooltip = 'SII CLI Notifications - Click to view history';
    this.statusBarItem.show();

    // 注册命令显示通知历史
    vscode.commands.registerCommand('siiCli.showNotificationHistory', () => {
      this.showNotificationHistory();
    });
  }

  /**
   * 通知SII CLI文件变化 - 智能选择通知方式
   */
  async notifySIIFileChange(change: SIIEnhancedFileChange): Promise<void> {
    const fileName = this.getFileName(change.base.filePath);
    const operation = change.siiContext.operation || 'Modified';
    
    // 根据文件类型和操作确定通知优先级
    const priority = this.determineNotificationPriority(change);
    
    let message: string;
    let config: NotificationConfig;

    switch (change.base.changeType) {
      case FileChangeType.CREATED:
        message = `✨ ${operation}: ${fileName}`;
        config = { 
          priority, 
          showActions: true, 
          autoHide: 3000,
          canOverride: true 
        };
        break;

      case FileChangeType.MODIFIED:
        message = `📝 ${operation}: ${fileName}`;
        config = { 
          priority, 
          showActions: true, 
          autoHide: 2000,
          canOverride: true 
        };
        break;

      case FileChangeType.DELETED:
        message = `🗑️ ${operation}: ${fileName}`;
        config = { 
          priority: NotificationPriority.IMPORTANT, 
          showActions: true, 
          autoHide: 0,
          canOverride: false 
        };
        break;

      default:
        message = `${operation}: ${fileName}`;
        config = { 
          priority: NotificationPriority.STATUS_BAR, 
          autoHide: 1000,
          canOverride: true 
        };
        break;
    }

    await this.showSmartNotification(message, config, {
      'View Diff': () => this.showDiffForChange(change),
      'Focus File': () => this.focusFile(change.base.filePath)
    });
  }

  /**
   * 通知用户手动文件变化 - 使用更轻量的通知
   */
  async notifyUserFileChange(change: FileChange): Promise<void> {
    const fileName = this.getFileName(change.filePath);
    const message = `📄 User modified: ${fileName}`;
    
    // 用户修改使用静默或状态栏通知
    await this.showSmartNotification(message, {
      priority: NotificationPriority.STATUS_BAR,
      autoHide: 1500,
      canOverride: true
    });
  }

  /**
   * 显示智能通知
   */
  private async showSmartNotification(
    message: string,
    config: NotificationConfig,
    actions?: Record<string, () => void>
  ): Promise<void> {
    // 记录到历史
    this.addToHistory(message, config.priority);

    switch (config.priority) {
      case NotificationPriority.SILENT:
        this.logger(message);
        break;

      case NotificationPriority.STATUS_BAR:
        this.showStatusBarNotification(message, config.autoHide);
        break;

      case NotificationPriority.LIGHT:
        await this.showLightNotification(message, actions);
        break;

      case NotificationPriority.IMPORTANT:
        await this.showImportantNotification(message, actions);
        break;

      case NotificationPriority.CRITICAL:
        await this.showCriticalNotification(message, actions);
        break;
    }
  }

  /**
   * 显示状态栏通知
   */
  private showStatusBarNotification(message: string, autoHide?: number): void {
    this.statusBarItem.text = `$(file-code) ${message}`;
    this.statusBarItem.backgroundColor = undefined;

    if (autoHide && autoHide > 0) {
      setTimeout(() => {
        this.statusBarItem.text = `$(file-code) SII CLI`;
      }, autoHide);
    }
  }

  /**
   * 显示轻量通知（不阻塞用户）
   */
  private async showLightNotification(
    message: string,
    actions?: Record<string, () => void>
  ): Promise<void> {
    if (!actions || Object.keys(actions).length === 0) {
      // 仅更新状态栏
      this.showStatusBarNotification(message, 2000);
      return;
    }

    const actionKeys = Object.keys(actions);
    const result = await vscode.window.showInformationMessage(
      message,
      ...actionKeys
    );

    if (result && actions[result]) {
      actions[result]();
    }
  }

  /**
   * 显示重要通知
   */
  private async showImportantNotification(
    message: string,
    actions?: Record<string, () => void>
  ): Promise<void> {
    this.statusBarItem.text = `$(warning) ${message}`;
    this.statusBarItem.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');

    if (actions && Object.keys(actions).length > 0) {
      const actionKeys = Object.keys(actions);
      const result = await vscode.window.showWarningMessage(
        message,
        ...actionKeys
      );

      if (result && actions[result]) {
        actions[result]();
      }
    }

    // 30秒后恢复状态栏
    setTimeout(() => {
      this.statusBarItem.text = `$(file-code) SII CLI`;
      this.statusBarItem.backgroundColor = undefined;
    }, 30000);
  }

  /**
   * 显示关键通知（需要立即处理）
   */
  private async showCriticalNotification(
    message: string,
    actions?: Record<string, () => void>
  ): Promise<void> {
    this.statusBarItem.text = `$(error) ${message}`;
    this.statusBarItem.backgroundColor = new vscode.ThemeColor('statusBarItem.errorBackground');

    const actionKeys = actions ? Object.keys(actions) : [];
    const result = await vscode.window.showErrorMessage(
      message,
      { modal: true },
      ...actionKeys
    );

    if (result && actions && actions[result]) {
      actions[result]();
    }

    // 1分钟后恢复状态栏
    setTimeout(() => {
      this.statusBarItem.text = `$(file-code) SII CLI`;
      this.statusBarItem.backgroundColor = undefined;
    }, 60000);
  }

  /**
   * 确定通知优先级
   */
  private determineNotificationPriority(change: SIIEnhancedFileChange): NotificationPriority {
    const fileName = this.getFileName(change.base.filePath);
    
    // 重要文件类型
    const importantFiles = [
      'package.json', 'tsconfig.json', 'README.md', 
      '.gitignore', 'Dockerfile', 'docker-compose.yml'
    ];
    
    // 代码文件扩展名
    const codeExtensions = ['.ts', '.js', '.tsx', '.jsx', '.py', '.java', '.go', '.rs'];
    
    // 配置文件扩展名
    const configExtensions = ['.json', '.yaml', '.yml', '.toml', '.ini'];

    if (importantFiles.some(f => fileName.toLowerCase().includes(f.toLowerCase()))) {
      return NotificationPriority.IMPORTANT;
    }

    if (codeExtensions.some(ext => fileName.toLowerCase().endsWith(ext))) {
      return NotificationPriority.LIGHT;
    }

    if (configExtensions.some(ext => fileName.toLowerCase().endsWith(ext))) {
      return NotificationPriority.IMPORTANT;
    }

    // 删除操作总是重要的
    if (change.base.changeType === FileChangeType.DELETED) {
      return NotificationPriority.IMPORTANT;
    }

    return NotificationPriority.STATUS_BAR;
  }

  /**
   * 显示差异
   */
  private showDiffForChange(change: SIIEnhancedFileChange): void {
    // 这里应该调用diff显示管理器
    vscode.commands.executeCommand('siiCli.showDiff', change);
  }

  /**
   * 聚焦到文件
   */
  private async focusFile(filePath: string): Promise<void> {
    try {
      const uri = vscode.Uri.file(filePath);
      const document = await vscode.workspace.openTextDocument(uri);
      await vscode.window.showTextDocument(document, vscode.ViewColumn.Active);
    } catch (error) {
      this.logger(`Failed to focus file ${filePath}: ${error}`);
    }
  }

  /**
   * 显示通知历史
   */
  private async showNotificationHistory(): Promise<void> {
    if (this.notificationHistory.length === 0) {
      vscode.window.showInformationMessage('No notification history available');
      return;
    }

    const items = this.notificationHistory
      .slice(-20) // 显示最近20条
      .reverse()
      .map(entry => ({
        label: entry.message,
        description: `${entry.priority} - ${new Date(entry.timestamp).toLocaleTimeString()}`,
        priority: entry.priority
      }));

    const selected = await vscode.window.showQuickPick(items, {
      placeHolder: 'Recent notifications',
      matchOnDescription: true
    });

    if (selected) {
      this.logger(`Selected notification: ${selected.label}`);
    }
  }

  /**
   * 添加到通知历史
   */
  private addToHistory(message: string, priority: NotificationPriority): void {
    this.notificationHistory.push({
      message,
      priority,
      timestamp: Date.now()
    });

    // 保持历史记录在合理大小
    if (this.notificationHistory.length > 100) {
      this.notificationHistory = this.notificationHistory.slice(-50);
    }
  }

  /**
   * 获取文件名
   */
  private getFileName(filePath: string): string {
    return filePath.split(/[\\/]/).pop() || filePath;
  }

  /**
   * 获取统计信息
   */
  getStats(): {
    totalNotifications: number;
    byPriority: Record<NotificationPriority, number>;
    recentCount: number;
  } {
    const byPriority = {} as Record<NotificationPriority, number>;
    Object.values(NotificationPriority).forEach(p => {
      byPriority[p] = 0;
    });

    this.notificationHistory.forEach(entry => {
      byPriority[entry.priority]++;
    });

    const recentCount = this.notificationHistory.filter(
      entry => Date.now() - entry.timestamp < 300000 // 5 minutes
    ).length;

    return {
      totalNotifications: this.notificationHistory.length,
      byPriority,
      recentCount
    };
  }

  /**
   * 清理资源
   */
  dispose(): void {
    this.statusBarItem.dispose();
    this.activeNotifications.forEach(disposable => disposable.dispose());
    this.activeNotifications.clear();
    this.notificationHistory = [];
  }
}