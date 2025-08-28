/**
 * Diff显示管理器 - 负责创建和管理文件对比视图
 */

import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { DiffViewOptions, FileChange, FileChangeType, IDiffDisplayManager } from './types';

export class DiffDisplayManager implements IDiffDisplayManager {
  private tempDir: string | undefined;
  private tempFileIndex = 0;

  constructor(
    private readonly logger: (message: string) => void
  ) {}

  async showDiff(change: FileChange, options?: DiffViewOptions): Promise<void> {
    // **架构简化**: 禁用传统diff显示，所有diff由HTTP API统一处理
    this.logger(`Diff display disabled for traditional path: ${change.filePath} (${change.changeType})`);
    return;
  }

  async showChangeSummary(changes: FileChange[]): Promise<void> {
    if (changes.length === 0) {
      vscode.window.showInformationMessage('No file changes to display');
      return;
    }

    // 创建摘要内容
    const summaryContent = this.createChangeSummary(changes);
    const summaryUri = await this.createTempFile(summaryContent, 'change-summary.md');

    // 在编辑器中打开摘要
    const document = await vscode.workspace.openTextDocument(summaryUri);
    await vscode.window.showTextDocument(document, {
      viewColumn: vscode.ViewColumn.Beside,
      preview: true
    });
  }

  async createTempFile(content: string, fileName: string): Promise<vscode.Uri> {
    if (!this.tempDir) {
      this.tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sii-cli-diff-'));
    }

    const tempFileName = `${this.tempFileIndex++}-${fileName}`;
    const tempFilePath = path.join(this.tempDir, tempFileName);

    await fs.writeFile(tempFilePath, content, 'utf-8');
    return vscode.Uri.file(tempFilePath);
  }

  private async showModifiedDiff(change: FileChange, options?: DiffViewOptions): Promise<void> {
    if (!change.originalContent || !change.newContent) {
      vscode.window.showWarningMessage(`Cannot show diff: missing content for ${path.basename(change.filePath)}`);
      return;
    }

    // 创建临时文件用于显示原始内容
    const originalUri = await this.createTempFile(
      change.originalContent,
      `original-${path.basename(change.filePath)}`
    );

    // 获取当前文件URI
    const currentUri = vscode.Uri.file(change.filePath);

    // 准备diff选项
    const title = options?.title || `${path.basename(change.filePath)} - Changes`;
    const leftTitle = options?.leftTitle || 'Original';
    const rightTitle = options?.rightTitle || 'Current';

    // 打开diff视图
    await vscode.commands.executeCommand(
      'vscode.diff',
      originalUri,
      currentUri,
      title,
      {
        viewColumn: options?.split || vscode.ViewColumn.Active,
        preview: true
      }
    );
  }

  private async showCreatedDiff(change: FileChange, options?: DiffViewOptions): Promise<void> {
    if (!change.newContent) {
      vscode.window.showWarningMessage(`Cannot show diff: missing content for new file ${path.basename(change.filePath)}`);
      return;
    }

    // 创建空文件用于对比
    const emptyUri = await this.createTempFile('', `empty-${path.basename(change.filePath)}`);
    const currentUri = vscode.Uri.file(change.filePath);

    const title = options?.title || `${path.basename(change.filePath)} - New File`;
    const leftTitle = options?.leftTitle || 'Empty';
    const rightTitle = options?.rightTitle || 'New Content';

    await vscode.commands.executeCommand(
      'vscode.diff',
      emptyUri,
      currentUri,
      title,
      {
        viewColumn: options?.split || vscode.ViewColumn.Active,
        preview: true
      }
    );
  }

  private async showDeletedDiff(change: FileChange, options?: DiffViewOptions): Promise<void> {
    if (!change.originalContent) {
      vscode.window.showWarningMessage(`Cannot show diff: missing original content for deleted file ${path.basename(change.filePath)}`);
      return;
    }

    // 创建原始文件和空文件用于对比
    const originalUri = await this.createTempFile(
      change.originalContent,
      `deleted-${path.basename(change.filePath)}`
    );
    const emptyUri = await this.createTempFile('', `empty-${path.basename(change.filePath)}`);

    const title = options?.title || `${path.basename(change.filePath)} - Deleted`;
    const leftTitle = options?.leftTitle || 'Original Content';
    const rightTitle = options?.rightTitle || 'Deleted';

    await vscode.commands.executeCommand(
      'vscode.diff',
      originalUri,
      emptyUri,
      title,
      {
        viewColumn: options?.split || vscode.ViewColumn.Active,
        preview: true
      }
    );
  }

  private createChangeSummary(changes: FileChange[]): string {
    const summary = [`# File Changes Summary\n`];
    summary.push(`**Total Changes:** ${changes.length}\n`);
    summary.push(`**Generated:** ${new Date().toLocaleString()}\n\n`);

    // 按变化类型分组
    const grouped = changes.reduce((acc, change) => {
      if (!acc[change.changeType]) {
        acc[change.changeType] = [];
      }
      acc[change.changeType].push(change);
      return acc;
    }, {} as Record<FileChangeType, FileChange[]>);

    // 显示各类变化
    Object.entries(grouped).forEach(([type, changeList]) => {
      const icon = this.getChangeTypeIcon(type as FileChangeType);
      summary.push(`## ${icon} ${type.toUpperCase()} (${changeList.length})\n`);

      changeList
        .sort((a, b) => a.filePath.localeCompare(b.filePath))
        .forEach(change => {
          const relativePath = vscode.workspace.asRelativePath(change.filePath);
          const timeStr = new Date(change.timestamp).toLocaleTimeString();
          summary.push(`- **${relativePath}** _(${timeStr})_`);
          
          if (change.source) {
            summary.push(` - Source: ${change.source}`);
          }
          summary.push('\n');
        });

      summary.push('\n');
    });

    return summary.join('');
  }

  private getChangeTypeIcon(changeType: FileChangeType): string {
    switch (changeType) {
      case FileChangeType.CREATED:
        return '✨';
      case FileChangeType.MODIFIED:
        return '📝';
      case FileChangeType.DELETED:
        return '🗑️';
      default:
        return '📄';
    }
  }

  async cleanup(): Promise<void> {
    if (this.tempDir) {
      try {
        await fs.rmdir(this.tempDir, { recursive: true });
        this.logger(`Cleaned up temporary directory: ${this.tempDir}`);
      } catch (error) {
        this.logger(`Failed to cleanup temp directory: ${error}`);
      }
    }
  }
}