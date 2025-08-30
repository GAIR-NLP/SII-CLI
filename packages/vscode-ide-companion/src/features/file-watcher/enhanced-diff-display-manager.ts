/**
 * 增强的Diff显示管理器 - 专为SII CLI优化的编辑器diff显示
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import * as vscode from 'vscode';
import { SIIEnhancedFileChange, SIIFileDiff } from './sii-cli-types';
import { TempFileManager } from './temp-file-manager';
import { ChangeSource, DiffViewOptions, FileChange, FileChangeType, IDiffDisplayManager } from './types';

interface EnhancedDiffOptions extends DiffViewOptions {
  /** 是否自动聚焦到diff视图 */
  autoFocus?: boolean;
  /** diff视图的显示列 */
  viewColumn?: vscode.ViewColumn;
  /** 是否以预览模式打开 */
  preview?: boolean;
  /** 是否保留现有编辑器布局 */
  preserveLayout?: boolean;
  /** SII CLI特定的上下文信息 */
  siiContext?: {
    sessionId?: string;
    command?: string;
    operation?: string;
  };
}

export class EnhancedDiffDisplayManager implements IDiffDisplayManager {
  private tempFileManager: TempFileManager;
  private activeDiffTabs = new Set<string>();
  private diffHistory = new Map<string, { originalUri: vscode.Uri; timestamp: number }>();

  constructor(
    private readonly logger: (message: string) => void
  ) {
    this.tempFileManager = new TempFileManager(this.logger);
  }

  /**
   * 显示增强的diff视图，支持SII CLI特定功能
   */
  async showEnhancedDiff(change: SIIEnhancedFileChange, options?: EnhancedDiffOptions): Promise<void> {
    try {
      const fileChange: FileChange = {
        filePath: change.base.filePath,
        changeType: change.base.changeType,
        timestamp: change.base.timestamp,
        source: change.base.source,
        size: 0, // 将在处理中计算
        originalContent: change.siiContext.diff?.before,
        newContent: change.siiContext.diff?.after
      };

      // 如果有SII CLI的diff数据，优先使用
      if (change.siiContext.diff) {
        await this.showDiffFromSIIData(fileChange, change.siiContext.diff, options);
      } else {
        // 回退到标准diff显示
        await this.showDiff(fileChange, options);
      }

      // 记录SII CLI上下文
      if (options?.siiContext) {
        this.logger(`Showed diff for SII CLI session ${options.siiContext.sessionId}: ${options.siiContext.command}`);
      }

    } catch (error) {
      this.logger(`Error showing enhanced diff for ${change.base.filePath}: ${error}`);
      vscode.window.showErrorMessage(`Failed to show diff: ${error}`);
    }
  }

  async showDiff(change: FileChange, options?: DiffViewOptions): Promise<void> {
    // **架构简化**: 禁用增强diff显示，所有diff由HTTP API统一处理
    this.logger(`Enhanced diff display disabled for: ${change.filePath} (${change.changeType})`);
    return;
  }

  /**
   * 自动显示重要文件的diff（智能弹窗策略）
   */
  async autoShowImportantDiff(change: any): Promise<boolean> {
    // **架构简化**: 禁用自动diff显示，所有diff由HTTP API统一处理
    this.logger(`Auto-diff display disabled for: ${change.filePath}`);
    return false;
  }

  /**
   * 从SII CLI的diff数据显示diff
   */
  private async showDiffFromSIIData(
    change: FileChange, 
    diffData: SIIFileDiff, 
    options?: EnhancedDiffOptions
  ): Promise<void> {
    const fileName = path.basename(change.filePath);
    const timestamp = new Date(change.timestamp).toLocaleTimeString();

    // 使用临时文件管理器创建diff文件
    let originalUri: vscode.Uri;
    let currentUri: vscode.Uri;

    if (diffData.after !== undefined) {
      // 如果有明确的before和after内容，创建临时文件对
      const { originalUri: origUri, newUri } = await this.tempFileManager.createDiffFiles(
        diffData.before || '',
        diffData.after,
        fileName,
        {
          sessionId: options?.siiContext?.sessionId,
          operation: options?.siiContext?.operation,
          timestamp: change.timestamp
        }
      );
      originalUri = origUri;
      currentUri = newUri;
    } else {
      // 只有原始内容，新内容使用当前文件
      originalUri = await this.tempFileManager.createTempFile(
        diffData.before || '',
        fileName,
        {
          readonly: true,
          sessionId: options?.siiContext?.sessionId,
          tags: ['original', 'diff'],
          preserveExtension: true
        }
      );
      currentUri = vscode.Uri.file(change.filePath);
    }

    // 构建diff标题
    let title = `🤖 SII CLI: ${fileName}`;
    if (options?.siiContext) {
      const shortSessionId = options.siiContext.sessionId?.substring(0, 8) || '';
      title += ` (${shortSessionId})`;
    }

    // 确定视图列
    const viewColumn = options?.viewColumn || this.getOptimalViewColumn();

    // 打开diff视图
    await vscode.commands.executeCommand(
      'vscode.diff',
      originalUri,
      currentUri,
      title,
      {
        viewColumn: viewColumn || vscode.ViewColumn.Beside,  // 默认在侧边打开
        preview: options?.preview ?? true,
        preserveFocus: true  // 保持当前焦点，不跳转到diff窗口
      }
    );

    // 只有明确设置了autoFocus为true时才聚焦到diff视图
    // 默认情况下保持当前焦点（通常是CLI终端）
    if (options?.autoFocus === true) {
      await this.focusOnDiffEditor();
    }

    // 存储diff历史用于后续引用
    this.diffHistory.set(change.filePath, {
      originalUri,
      timestamp: Date.now()
    });

    // 显示信息性消息
    if (options?.siiContext?.operation) {
      const operationText = this.getOperationDisplayText(options.siiContext.operation);
      vscode.window.showInformationMessage(
        `${operationText}: ${fileName}`,
        'Focus Diff'
      ).then(selection => {
        if (selection === 'Focus Diff') {
          this.focusOnDiffEditor();
        }
      });
    }
  }

  private async showModifiedDiff(change: FileChange, options?: DiffViewOptions): Promise<void> {
    // 尝试读取当前文件内容和历史内容
    let originalContent = change.originalContent;
    let currentContent = change.newContent;

    // 如果没有提供原始内容，尝试从文件历史获取
    if (!originalContent) {
      originalContent = await this.getFileHistoricalContent(change.filePath);
    }

    // 如果没有提供当前内容，从文件系统读取
    if (!currentContent) {
      try {
        currentContent = await fs.readFile(change.filePath, 'utf-8');
      } catch (error) {
        this.logger(`Failed to read current content for ${change.filePath}: ${error}`);
        vscode.window.showErrorMessage('Cannot read current file content');
        return;
      }
    }

    if (!originalContent) {
      this.logger(`No original content found for ${change.filePath}, attempting alternative diff strategies`);
      
      // 回退策略1: 显示创建diff（从空内容到当前内容）
      if (currentContent) {
        this.logger(`Showing creation diff for ${path.basename(change.filePath)} (empty → current)`);
        return await this.showCreationDiff(change.filePath, currentContent, options);
      }
      
      // 回退策略2: 仅显示当前文件
      this.logger(`Opening file directly as diff is not possible: ${path.basename(change.filePath)}`);
      const currentUri = vscode.Uri.file(change.filePath);
      const document = await vscode.workspace.openTextDocument(currentUri);
      await vscode.window.showTextDocument(document, {
        viewColumn: vscode.ViewColumn.Active,
        preview: false
      });
      
      vscode.window.showInformationMessage(
        `Opened ${path.basename(change.filePath)} (diff not available - no original content)`,
        'OK'
      );
      return;
    }

    // 创建临时文件显示原始内容
    const originalUri = await this.tempFileManager.createTempFile(
      originalContent,
      path.basename(change.filePath),
      {
        readonly: true,
        tags: ['original', 'diff'],
        preserveExtension: true
      }
    );

    const currentUri = vscode.Uri.file(change.filePath);

    // 智能diff标题
    const changeStats = this.calculateChangeStats(originalContent, currentContent);
    let title = `${path.basename(change.filePath)} - Changes`;
    if (change.source === ChangeSource.SII_CLI) {
      title = `🤖 ${title}`;
    }
    if (changeStats) {
      title += ` (+${changeStats.added}, -${changeStats.removed})`;
    }

    await vscode.commands.executeCommand(
      'vscode.diff',
      originalUri,
      currentUri,
      title,
      {
        viewColumn: options?.split || this.getOptimalViewColumn(),
        preview: true
      }
    );
  }

  private async showCreatedDiff(change: FileChange, options?: DiffViewOptions): Promise<void> {
    const fileName = path.basename(change.filePath);
    
    // 创建空文件用于对比
    const emptyUri = await this.tempFileManager.createSpecialDiffFile('empty', fileName, {
      sessionId: (change as any).sessionId
    });
    const currentUri = vscode.Uri.file(change.filePath);

    let title = `✨ ${fileName} - New File`;
    if (change.source === ChangeSource.SII_CLI) {
      title = `🤖 ${title}`;
    }

    await vscode.commands.executeCommand(
      'vscode.diff',
      emptyUri,
      currentUri,
      title,
      {
        viewColumn: options?.split || vscode.ViewColumn.Beside,  // 默认在侧边打开
        preview: true,
        preserveFocus: true  // 保持当前焦点，不跳转到diff窗口
      }
    );
  }

  private async showDeletedDiff(change: FileChange, options?: DiffViewOptions): Promise<void> {
    if (!change.originalContent) {
      vscode.window.showWarningMessage(`Cannot show diff: missing original content for deleted file ${path.basename(change.filePath)}`);
      return;
    }

    const fileName = path.basename(change.filePath);
    
    // 创建原始文件和空文件用于对比
    const originalUri = await this.tempFileManager.createSpecialDiffFile(
      'deleted',
      fileName,
      {
        sessionId: (change as any).sessionId,
        originalContent: change.originalContent
      }
    );
    const emptyUri = await this.tempFileManager.createSpecialDiffFile('empty', fileName, {
      sessionId: (change as any).sessionId
    });

    let title = `🗑️ ${fileName} - Deleted`;
    if (change.source === ChangeSource.SII_CLI) {
      title = `🤖 ${title}`;
    }

    await vscode.commands.executeCommand(
      'vscode.diff',
      originalUri,
      emptyUri,
      title,
      {
        viewColumn: options?.split || vscode.ViewColumn.Beside,  // 默认在侧边打开
        preview: true,
        preserveFocus: true  // 保持当前焦点，不跳转到diff窗口
      }
    );
  }

  async showChangeSummary(changes: FileChange[]): Promise<void> {
    if (changes.length === 0) {
      vscode.window.showInformationMessage('No file changes to display');
      return;
    }

    // 创建增强的摘要内容
    const summaryContent = this.createEnhancedChangeSummary(changes);
    const summaryUri = await this.tempFileManager.createTempFile(
      summaryContent, 
      'sii-cli-changes-summary.md',
      {
        readonly: true,
        tags: ['summary', 'markdown'],
        preserveExtension: true
      }
    );

    // 在编辑器中打开摘要
    const document = await vscode.workspace.openTextDocument(summaryUri);
    await vscode.window.showTextDocument(document, {
      viewColumn: vscode.ViewColumn.Beside,
      preview: false,
      preserveFocus: true  // 保持当前焦点，不跳转到摘要窗口
    });
  }

  // createTempFile方法已迁移到TempFileManager
  async createTempFile(content: string, fileName: string, readonly = false): Promise<vscode.Uri> {
    return this.tempFileManager.createTempFile(content, fileName, {
      readonly,
      preserveExtension: true
    });
  }


  /**
   * 获取最佳的视图列位置
   */
  private getOptimalViewColumn(): vscode.ViewColumn {
    const activeEditor = vscode.window.activeTextEditor;
    if (!activeEditor) {
      return vscode.ViewColumn.One;
    }

    // 如果当前有活跃编辑器，在旁边打开diff
    return vscode.ViewColumn.Beside;
  }

  /**
   * 聚焦到diff编辑器
   */
  private async focusOnDiffEditor(): Promise<void> {
    // 等待一小段时间让diff视图完全加载
    await new Promise(resolve => setTimeout(resolve, 100));
    
    // 尝试聚焦到最近打开的编辑器
    if (vscode.window.visibleTextEditors.length > 0) {
      const diffEditor = vscode.window.visibleTextEditors
        .find(editor => editor.document.uri.scheme === 'file');
      
      if (diffEditor) {
        await vscode.window.showTextDocument(diffEditor.document);
      }
    }
  }

  /**
   * 计算变化统计
   */
  private calculateChangeStats(original: string, current: string): { added: number; removed: number } | null {
    try {
      const originalLines = original.split('\n');
      const currentLines = current.split('\n');
      
      // 简单的行级diff计算
      const maxLength = Math.max(originalLines.length, currentLines.length);
      let added = 0;
      let removed = 0;

      for (let i = 0; i < maxLength; i++) {
        const originalLine = originalLines[i];
        const currentLine = currentLines[i];

        if (originalLine === undefined) {
          added++; // 新增行
        } else if (currentLine === undefined) {
          removed++; // 删除行
        } else if (originalLine !== currentLine) {
          // 修改的行同时计为删除和添加
          added++;
          removed++;
        }
      }

      return { added, removed };
    } catch {
      return null;
    }
  }

  /**
   * 获取文件的历史内容（简化实现）
   */
  /**
   * 显示创建diff（从空内容到当前内容）
   */
  private async showCreationDiff(
    filePath: string, 
    currentContent: string, 
    options?: EnhancedDiffOptions
  ): Promise<void> {
    const fileName = path.basename(filePath);
    
    // 创建空文件和当前内容的diff
    const { originalUri: emptyUri, newUri: currentUri } = await this.tempFileManager.createDiffFiles(
      '', // 空内容作为原始内容
      currentContent,
      fileName,
      {
        operation: 'created',
        timestamp: Date.now()
      }
    );

    // 打开diff视图
    await vscode.commands.executeCommand(
      'vscode.diff',
      emptyUri,
      currentUri,
      `${fileName} - New File Created`,
      {
        viewColumn: vscode.ViewColumn.Active,
        preview: false
      }
    );
  }

  private async getFileHistoricalContent(filePath: string): Promise<string | undefined> {
    // 检查是否有保存的历史记录
    const history = this.diffHistory.get(filePath);
    if (history && Date.now() - history.timestamp < 10 * 60 * 1000) { // 10分钟内
      try {
        return await fs.readFile(history.originalUri.fsPath, 'utf-8');
      } catch {
        // 历史文件可能已被删除
      }
    }

    // 未来可以集成Git来获取历史内容
    return undefined;
  }

  /**
   * 判断是否为重要文件
   */
  private isImportantFile(filePath: string): boolean {
    const config = vscode.workspace.getConfiguration('siiCli');
    const patterns = config.get<string[]>('fileWatcher.importantFilePatterns', [
      '**/*.ts', '**/*.js', '**/*.py', '**/*.md', '**/package.json'
    ]);

    return patterns.some(pattern => {
      const regex = new RegExp(pattern.replace(/\*\*/g, '.*').replace(/\*/g, '[^/]*'));
      return regex.test(filePath);
    });
  }

  /**
   * 获取操作的显示文本
   */
  private getOperationDisplayText(operation: string): string {
    const operationMap: Record<string, string> = {
      'create': '🆕 Created',
      'modify': '✏️  Modified',
      'delete': '🗑️ Deleted',
      'refactor': '🔄 Refactored',
      'format': '✨ Formatted'
    };
    return operationMap[operation] || `🔧 ${operation}`;
  }

  /**
   * 创建增强的变化摘要
   */
  private createEnhancedChangeSummary(changes: FileChange[]): string {
    const summary = [`# 🤖 SII CLI File Changes Summary\n`];
    summary.push(`**Total Changes:** ${changes.length}`);
    summary.push(`**Generated:** ${new Date().toLocaleString()}`);
    
    const siiChanges = changes.filter(c => c.source === ChangeSource.SII_CLI);
    if (siiChanges.length > 0) {
      summary.push(`**SII CLI Changes:** ${siiChanges.length}`);
    }
    summary.push('\n');

    // 按变化类型和源分组
    const grouped = changes.reduce((acc, change) => {
      const key = `${change.changeType}-${change.source}`;
      if (!acc[key]) {
        acc[key] = [];
      }
      acc[key].push(change);
      return acc;
    }, {} as Record<string, FileChange[]>);

    // 显示各类变化
    Object.entries(grouped).forEach(([key, changeList]) => {
      const [type, source] = key.split('-');
      const icon = this.getChangeTypeIcon(type as FileChangeType);
      const sourceIcon = source === ChangeSource.SII_CLI ? '🤖' : source === ChangeSource.USER ? '👤' : '🔧';
      
      summary.push(`## ${icon} ${sourceIcon} ${type.toUpperCase()} - ${source.toUpperCase()} (${changeList.length})\n`);

      changeList
        .sort((a, b) => b.timestamp - a.timestamp) // 按时间倒序
        .forEach(change => {
          const relativePath = vscode.workspace.asRelativePath(change.filePath);
          const timeStr = new Date(change.timestamp).toLocaleTimeString();
          summary.push(`- **${relativePath}** _(${timeStr})_`);
          
          if (change.size > 0) {
            const sizeStr = change.size < 1024 ? `${change.size}B` : `${Math.round(change.size/1024)}KB`;
            summary.push(` - Size: ${sizeStr}`);
          }
          summary.push('\n');
        });

      summary.push('\n');
    });

    summary.push('\n---\n');
    summary.push('*Generated by SII CLI VSCode Extension*\n');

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

  /**
   * 清理指定会话的diff文件
   */
  async cleanupSessionDiffs(sessionId: string): Promise<void> {
    await this.tempFileManager.cleanupSessionFiles(sessionId);
    
    // 清理相关的diff历史
    for (const [filePath, history] of this.diffHistory.entries()) {
      // 检查是否是该会话的文件
      const sessionFiles = this.tempFileManager.getSessionFiles(sessionId);
      if (sessionFiles.some(file => file.uri.toString() === history.originalUri.toString())) {
        this.diffHistory.delete(filePath);
      }
    }
  }

  /**
   * 获取临时文件统计信息
   */
  getTempFileStats() {
    return this.tempFileManager.getStats();
  }

  /**
   * 清理所有临时文件和diff历史
   */
  async cleanup(): Promise<void> {
    // 清理临时文件管理器
    await this.tempFileManager.cleanup();

    // 清理历史记录
    this.diffHistory.clear();
    this.activeDiffTabs.clear();

    this.logger('Enhanced diff display manager cleaned up');
  }
}