/**
 * 统一差异显示服务
 * 将有效的"SII CLI Changes"机制扩展到所有文件变更追踪功能
 */

import * as vscode from 'vscode';
import { Command, FileChange, IActivityStore, Session } from './activity-store-types';
import { EnhancedDiffDisplayManager } from './enhanced-diff-display-manager';

export interface UnifiedDiffOptions {
  /** 差异窗口标题 */
  title?: string;
  /** 是否在新列中打开 */
  viewColumn?: vscode.ViewColumn;
  /** 是否以预览模式打开 */
  preview?: boolean;
  /** 是否保持当前焦点 */
  preserveFocus?: boolean;
  /** 是否自动聚焦到diff编辑器 */
  autoFocus?: boolean;
}

export interface CommandDiffContext {
  command: Command;
  fileChanges: FileChange[];
  sessionId?: string;
}

export interface SessionDiffContext {
  session: Session;
  allChanges: FileChange[];
  commandGroups: Map<string, FileChange[]>;
}

/**
 * 统一差异显示服务
 * 基于经过验证的"SII CLI Changes"机制
 */
export class UnifiedDiffService {
  private enhancedDiffManager: EnhancedDiffDisplayManager;

  constructor(
    private readonly activityStore: IActivityStore,
    private readonly logger: (message: string) => void
  ) {
    this.enhancedDiffManager = new EnhancedDiffDisplayManager(logger);
  }

  /**
   * 显示单个文件的差异
   * 使用经过验证的增强差异显示机制
   */
  async showFileDiff(change: FileChange, options?: UnifiedDiffOptions): Promise<void> {
    this.logger(`[UNIFIED-DIFF] Showing file diff: ${change.fileUri.fsPath}`);
    
    // 验证数据完整性
    if (!this.validateFileChange(change)) {
      this.logger(`[UNIFIED-DIFF] Invalid file change data: ${change.fileUri.fsPath}`);
      vscode.window.showWarningMessage(`Cannot show diff: incomplete data for ${change.fileUri.fsPath}`);
      return;
    }

    // 转换为增强差异显示管理器所需的格式
    const legacyChange = this.convertToLegacyFormat(change);
    
    // 使用经过验证的差异显示机制
    await this.enhancedDiffManager.showDiff(legacyChange, {
      title: options?.title,
      autoFocus: options?.autoFocus ?? false
    });
  }

  /**
   * 显示命令相关的所有文件差异
   */
  async showCommandDiff(commandId: string, options?: UnifiedDiffOptions): Promise<void> {
    this.logger(`[UNIFIED-DIFF] Showing command diff: ${commandId}`);
    
    const command = this.activityStore.getCommand(commandId);
    if (!command) {
      vscode.window.showErrorMessage(`Command not found: ${commandId}`);
      return;
    }

    const fileChanges = this.activityStore.getFileChanges({ commandId });
    const commandLabel = command.metadata.operationType || command.text;

    if (fileChanges.length === 0) {
      vscode.window.showInformationMessage(`No file changes found for command: ${commandLabel}`);
      return;
    }

    // 如果只有一个文件变更，直接显示
    if (fileChanges.length === 1) {
      await this.showFileDiff(fileChanges[0], {
        ...options,
        title: `${commandLabel}: ${fileChanges[0].fileUri.fsPath}`
      });
      return;
    }

    // 多个文件变更，显示选择器
    await this.showMultipleFilesDiff(fileChanges, {
      ...options,
      title: `Command: ${commandLabel} (${fileChanges.length} files)`
    });
  }

  /**
   * 显示会话相关的所有文件差异
   */
  async showSessionDiff(sessionId: string, options?: UnifiedDiffOptions): Promise<void> {
    this.logger(`[UNIFIED-DIFF] Showing session diff: ${sessionId}`);
    
    const session = this.activityStore.getSession(sessionId);
    if (!session) {
      vscode.window.showErrorMessage(`Session not found: ${sessionId}`);
      return;
    }

    const fileChanges = this.activityStore.getFileChanges({ sessionId });
    if (fileChanges.length === 0) {
      vscode.window.showInformationMessage(`No file changes found for session: ${session.metadata.name}`);
      return;
    }

    await this.showMultipleFilesDiff(fileChanges, {
      ...options,
      title: `Session: ${session.metadata.name} (${fileChanges.length} files)`
    });
  }

  /**
   * 显示多个文件的差异选择器
   */
  private async showMultipleFilesDiff(
    fileChanges: FileChange[], 
    options?: UnifiedDiffOptions
  ): Promise<void> {
    // 按文件路径分组
    const fileGroups = new Map<string, FileChange[]>();
    for (const change of fileChanges) {
      const filePath = change.fileUri.fsPath;
      if (!fileGroups.has(filePath)) {
        fileGroups.set(filePath, []);
      }
      fileGroups.get(filePath)!.push(change);
    }

    // 创建快速选择项
    const items = Array.from(fileGroups.entries()).map(([filePath, changes]) => {
      const latestChange = changes.sort((a, b) => b.timestamp - a.timestamp)[0];
      const changeCount = changes.length;
      
      return {
        label: `$(file) ${this.getFileName(filePath)}`,
        description: changeCount > 1 ? `${changeCount} changes` : this.getChangeTypeLabel(latestChange.changeType),
        detail: filePath,
        filePath,
        changes
      };
    });

    // 显示选择器
    const selected = await vscode.window.showQuickPick(items, {
      placeHolder: 'Select a file to view diff',
      matchOnDescription: true,
      matchOnDetail: true
    });

    if (selected) {
      // 显示最新的变更
      const latestChange = selected.changes.sort((a, b) => b.timestamp - a.timestamp)[0];
      await this.showFileDiff(latestChange, options);
    }
  }

  /**
   * 验证FileChange数据的完整性
   */
  private validateFileChange(change: FileChange): boolean {
    // 检查必需字段
    if (!change.fileUri || !change.changeType) {
      return false;
    }

    // 对于修改操作，需要原始内容和新内容
    if (change.changeType === 'modify' && (!change.originalContent || !change.newContent)) {
      this.logger(`[UNIFIED-DIFF] Missing content for modify operation: ${change.fileUri.fsPath}`);
      return false;
    }

    return true;
  }

  /**
   * 转换为增强差异显示管理器所需的格式
   */
  private convertToLegacyFormat(change: FileChange): any {
    return {
      filePath: change.fileUri.fsPath,
      changeType: change.changeType,
      timestamp: change.timestamp,
      source: change.source === 'CLI' ? 'sii-cli' : 'user',
      size: change.size || 0,
      originalContent: change.originalContent,
      newContent: change.newContent
    };
  }

  /**
   * 获取文件名
   */
  private getFileName(filePath: string): string {
    return filePath.split(/[\\/]/).pop() || 'unknown';
  }

  /**
   * 获取变更类型标签
   */
  private getChangeTypeLabel(changeType: string): string {
    switch (changeType) {
      case 'add':
      case 'created': return '✨ Created';
      case 'modify':
      case 'modified': return '📝 Modified';
      case 'delete':
      case 'deleted': return '🗑️ Deleted';
      case 'rename': return '📋 Renamed';
      default: return '📄 Changed';
    }
  }
}
