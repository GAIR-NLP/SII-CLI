/**
 * 增强的Diff显示管理器 - 专为SII CLI优化的编辑器diff显示
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import * as vscode from 'vscode';
import { VSCodeDiffService } from '../../services/vscode-diff-service';
import { SIIEnhancedFileChange, SIIFileDiff } from './sii-cli-types';
import { TempFileManager } from './temp-file-manager';
import { ChangeSource, DiffViewOptions, FileChange, FileChangeType, IDiffDisplayManager } from './types';

// 🔧 工具函数：检查是否为Node.js错误
function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error;
}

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
  private vscodeService: VSCodeDiffService | undefined;
  // 🔧 新增：diff显示去重机制，防止重复弹窗
  private recentDiffDisplays = new Map<string, number>();
  private readonly DIFF_DISPLAY_COOLDOWN = 1000; // 1秒内不重复显示同一文件的diff
  // 🔧 重新启用：使用方法级别的精确控制
  private readonly DISABLE_LEGACY_DIFF = false;

  constructor(
    private readonly logger: (message: string) => void,
    vscodeService?: VSCodeDiffService
  ) {
    this.tempFileManager = new TempFileManager(this.logger);
    this.vscodeService = vscodeService;

    if (this.vscodeService) {
      this.logger('✅ Enhanced Diff Display Manager: 使用虚拟文档提供器（无临时文件）');
    } else {
      this.logger('⚠️ Enhanced Diff Display Manager: 使用临时文件方案（建议升级）');
    }

    // 🔧 新增：定期清理过期的diff显示记录
    setInterval(() => {
      this.cleanupExpiredDiffRecords();
    }, 30000); // 每30秒清理一次
  }

  /**
   * 🔧 新增：清理过期的diff显示记录
   */
  private cleanupExpiredDiffRecords(): void {
    const now = Date.now();
    const expiredKeys: string[] = [];

    for (const [filePath, timestamp] of this.recentDiffDisplays.entries()) {
      if (now - timestamp > this.DIFF_DISPLAY_COOLDOWN * 10) { // 保留10倍冷却时间的记录
        expiredKeys.push(filePath);
      }
    }

    for (const key of expiredKeys) {
      this.recentDiffDisplays.delete(key);
    }

    if (expiredKeys.length > 0) {
      this.logger(`🧹 Cleaned up ${expiredKeys.length} expired diff display records`);
    }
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
    try {
      // 🔧 新增：检查是否在冷却期内，防止重复弹窗
      const now = Date.now();
      const lastDisplayTime = this.recentDiffDisplays.get(change.filePath);
      if (lastDisplayTime && (now - lastDisplayTime) < this.DIFF_DISPLAY_COOLDOWN) {
        this.logger(`⏭️ Skipping diff display for ${change.filePath} - within cooldown period (${now - lastDisplayTime}ms ago)`);
        return;
      }

      this.logger(`Showing diff for: ${change.filePath} (${change.changeType})`);

      // 记录此次显示时间
      this.recentDiffDisplays.set(change.filePath, now);

      // 处理不同格式的changeType（使用类型断言处理混合类型）
      const changeTypeAny = change.changeType as any;
      
      const isCreated = changeTypeAny === 'add' || 
                       changeTypeAny === 'created' || 
                       changeTypeAny === FileChangeType.CREATED;
      
      const isDeleted = changeTypeAny === 'delete' || 
                       changeTypeAny === 'deleted' || 
                       changeTypeAny === FileChangeType.DELETED;
      
      if (isCreated) {
        await this.showCreatedDiff(change, options);
      } else if (isDeleted) {
        await this.showDeletedDiff(change, options);
      } else {
        // 默认处理为修改
        await this.showModifiedDiff(change, options);
      }
    } catch (error) {
      this.logger(`Error showing diff for ${change.filePath}: ${error}`);
      vscode.window.showErrorMessage(`Failed to show diff: ${error}`);
    }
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

      // 🔧 修复：对于远程文件系统，使用工作区URI而非直接文件URI
      try {
        const workspaceFolder = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(change.filePath));
        if (workspaceFolder) {
          const relativePath = path.relative(workspaceFolder.uri.fsPath, change.filePath);
          currentUri = vscode.Uri.joinPath(workspaceFolder.uri, relativePath);
        } else {
          currentUri = vscode.Uri.file(change.filePath);
        }
      } catch (error) {
        this.logger(`Warning: Failed to resolve workspace URI for ${change.filePath}, using file URI: ${error}`);
        currentUri = vscode.Uri.file(change.filePath);
      }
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
    // 🔧 修复：优先使用FileChange记录中的内容，确保显示单次变更
    let originalContent = change.originalContent;
    let currentContent = change.newContent;

    this.logger(`🔍 Showing diff for ${change.filePath}:`);
    this.logger(`  - Original content available: ${!!originalContent} (${originalContent?.length || 0} chars)`);
    this.logger(`  - New content available: ${!!currentContent} (${currentContent?.length || 0} chars)`);

    // 🔧 修复：如果没有提供原始内容，这可能意味着这是一个不完整的记录
    if (!originalContent) {
      this.logger(`⚠️ No original content in FileChange record for ${change.filePath}`);
      // 作为最后的回退，尝试从文件历史获取，但这可能不准确
      originalContent = await this.getFileHistoricalContent(change.filePath);
      if (originalContent) {
        this.logger(`📖 Using historical content as fallback (${originalContent.length} chars)`);
      } else {
        this.logger(`❌ No historical content available for ${change.filePath}`);
      }
    }

    // 如果没有提供当前内容，尝试从VSCode工作区读取
    if (!currentContent) {
      try {
        // 🔧 修复：正确处理远程文件系统URI
        let fileUri: vscode.Uri;

        // 尝试通过工作区获取正确的URI（支持远程文件系统）
        const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
        if (workspaceFolder) {
          const relativePath = path.relative(workspaceFolder.uri.fsPath, change.filePath);
          fileUri = vscode.Uri.joinPath(workspaceFolder.uri, relativePath);
        } else {
          // 回退到直接文件URI
          fileUri = vscode.Uri.file(change.filePath);
        }

        this.logger(`📖 Attempting to read file via URI: ${fileUri.toString()}`);
        const document = await vscode.workspace.openTextDocument(fileUri);
        currentContent = document.getText();
        this.logger(`📖 Read current content via VSCode API (${currentContent.length} chars)`);
      } catch (error) {
        this.logger(`Failed to read current content for ${change.filePath}: ${error}`);
        // 🔧 修复：对于新文件创建，文件不存在是正常的
        if (error instanceof Error && (error.message.includes('无法解析不存在的文件') || error.message.includes('cannot open'))) {
          this.logger(`File does not exist yet (new file creation): ${change.filePath}`);
          // 对于新文件，当前内容应该是空字符串
          currentContent = '';
        } else {
          this.logger(`❌ Cannot read file content, using empty content as fallback`);
          // 作为最后的回退，使用空内容
          currentContent = '';
        }
      }
    }

    // ✅ 优先使用虚拟文档服务（无临时文件）
    if (this.vscodeService && originalContent) {
      this.logger(`🚀 使用虚拟文档显示diff: ${change.filePath}`);
      try {
        await this.vscodeService.showFileDiff(
          change.filePath,
          originalContent,
          currentContent,
          {
            title: `${path.basename(change.filePath)} - SII CLI Changes`,
            preserveFocus: true,
            viewColumn: vscode.ViewColumn.Beside
          }
        );
        return;
      } catch (error) {
        this.logger(`虚拟文档diff失败，回退到临时文件: ${error}`);
        // 继续执行下面的临时文件逻辑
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

    // 🔧 修复：使用统一的"SII CLI Changes"标题格式
    const changeStats = this.calculateChangeStats(originalContent, currentContent);
    let title = `${path.basename(change.filePath)} - SII CLI Changes`;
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

    // 🔧 修复：使用统一的"SII CLI Changes"标题格式
    const popupTitle = options?.title || `${fileName} - SII CLI Changes`;
    const isCorrectPopup = popupTitle.includes('SII CLI Changes');

    // 如果是正确的"SII CLI Changes"弹窗，直接允许通过
    if (isCorrectPopup) {
      this.logger(`✅ Allowing "SII CLI Changes" popup: ${change.filePath}`);
    } else {
      // 对于其他标题，检查是否为空白弹窗
      const isBlankCreationPopup = !change.newContent || change.newContent.length === 0;

      if (isBlankCreationPopup) {
        this.logger(`[LEGACY-DIFF] Disabled blank creation diff: ${change.filePath} - no content available`);
        return;
      }

      // 禁用默认的"Created by SII CLI"标题弹窗
      if (popupTitle.includes('Created by SII CLI')) {
        this.logger(`[LEGACY-DIFF] Disabled "Created by SII CLI" popup: ${change.filePath}`);
        return;
      }
    }

    // ✅ 优先使用虚拟文档服务（无临时文件）
    if (this.vscodeService) {
      this.logger(`🚀 使用虚拟文档显示创建diff: ${change.filePath}`);
      try {
        let currentContent = change.newContent;
        if (!currentContent) {
          try {
            // 🔧 修复：使用VSCode API读取文件，支持远程文件系统
            let fileUri: vscode.Uri;

            // 尝试通过工作区获取正确的URI（支持远程文件系统）
            const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
            if (workspaceFolder) {
              const relativePath = path.relative(workspaceFolder.uri.fsPath, change.filePath);
              fileUri = vscode.Uri.joinPath(workspaceFolder.uri, relativePath);
            } else {
              // 回退到直接文件URI
              fileUri = vscode.Uri.file(change.filePath);
            }

            this.logger(`📖 Reading created file via URI: ${fileUri.toString()}`);
            const document = await vscode.workspace.openTextDocument(fileUri);
            currentContent = document.getText();
          } catch (error) {
            this.logger(`Failed to read created file content: ${error}`);
            // 🔧 对于新文件创建，文件可能还不存在，使用空内容
            currentContent = '';
          }
        }

        await this.vscodeService.showFileCreation(
          change.filePath,
          currentContent,
          {
            title: popupTitle,  // 🔧 使用传递进来的正确标题
            preserveFocus: true,
            viewColumn: vscode.ViewColumn.Beside
          }
        );
        return;
      } catch (error) {
        this.logger(`虚拟文档创建diff失败，回退到临时文件: ${error}`);
        // 继续执行下面的临时文件逻辑
      }
    }
    
    // 🔧 修复：使用临时文件避免远程文件系统URI错误
    const emptyUri = await this.tempFileManager.createSpecialDiffFile('empty', fileName, {
      sessionId: (change as any).sessionId
    });

    // 🔧 关键修复：为新文件创建临时文件而非使用不存在的文件URI
    let currentContent = change.newContent;
    if (!currentContent) {
      try {
        currentContent = await fs.readFile(change.filePath, 'utf-8');
      } catch (error) {
        this.logger(`Cannot read new file content, using empty: ${error}`);
        currentContent = '';
      }
    }

    const currentUri = await this.tempFileManager.createTempFile(
      currentContent,
      fileName,
      {
        readonly: true,
        tags: ['new-file', 'diff'],
        preserveExtension: true,
        sessionId: (change as any).sessionId
      }
    );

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
    
    // ✅ 优先使用虚拟文档服务（无临时文件）
    if (this.vscodeService) {
      this.logger(`🚀 使用虚拟文档显示删除diff: ${change.filePath}`);
      try {
        await this.vscodeService.showFileDeletion(
          change.filePath,
          change.originalContent,
          {
            title: `🗑️ ${fileName} - Deleted by SII CLI`,
            preserveFocus: true,
            viewColumn: vscode.ViewColumn.Beside
          }
        );
        return;
      } catch (error) {
        this.logger(`虚拟文档删除diff失败，回退到临时文件: ${error}`);
        // 继续执行下面的临时文件逻辑
      }
    }
    
    // 回退到临时文件方案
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