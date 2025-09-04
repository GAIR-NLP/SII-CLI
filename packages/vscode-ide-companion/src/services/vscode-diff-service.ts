/**
 * VSCode Diff 服务
 * 封装 vscode.diff 命令，提供简洁的API给SII CLI工具调用
 */

import * as path from 'path';
import * as vscode from 'vscode';
import { SIIDiffProvider } from './sii-diff-provider';

export interface DiffOptions {
  /** diff窗口标题 */
  title?: string;
  /** 是否在新列中打开 */
  viewColumn?: vscode.ViewColumn;
  /** 是否以预览模式打开 */
  preview?: boolean;
  /** 是否保持当前焦点（不跳转到diff窗口） */
  preserveFocus?: boolean;
}

export class VSCodeDiffService {
  private diffProvider: SIIDiffProvider;
  private logger: (message: string) => void;
  // 🔧 精确控制：根据标题区分空白弹窗和正确弹窗
  private readonly DISABLE_LEGACY_DIFF = false;

  constructor(logger: (message: string) => void) {
    this.logger = logger;
    this.diffProvider = new SIIDiffProvider();
    
    // 注册虚拟文档提供器
    vscode.workspace.registerTextDocumentContentProvider(
      SIIDiffProvider.getScheme(),
      this.diffProvider
    );
    
    this.logger(`VSCode Diff Service initialized with scheme: ${SIIDiffProvider.getScheme()}`);
  }

  /**
   * 显示文件修改的diff
   * @param filePath 文件路径
   * @param originalContent 修改前的内容
   * @param newContent 修改后的内容（可选，默认使用当前文件内容）
   * @param options diff显示选项
   */
  async showFileDiff(
    filePath: string,
    originalContent: string,
    newContent?: string,
    options?: DiffOptions
  ): Promise<void> {
    // 🔧 精确禁用：只禁用空白弹窗，保留"SII CLI Changes"弹窗
    const title = options?.title || `${path.basename(filePath)} (SII CLI Modified)`;
    const isBlankPopup = title.includes('(SII CLI Modified)') || title.includes('(SII CLI Edited)');
    const isCorrectPopup = title.includes('SII CLI Changes');

    if (isBlankPopup && !isCorrectPopup) {
      this.logger(`[LEGACY-DIFF] Disabled blank popup: ${title} for ${filePath}`);
      return;
    }

    this.logger(`[DIFF] Showing diff: ${title} for ${filePath}`);

    try {
      // 存储原始内容到虚拟文档
      const originalUri = this.diffProvider.storeOriginalContent(filePath, originalContent);
      
      // 目标文件URI（修改后的内容）
      let targetUri: vscode.Uri;
      if (newContent !== undefined) {
        // 如果提供了新内容，创建临时虚拟文档
        targetUri = this.createTempContentUri(filePath, newContent);
      } else {
        // 🔧 修复：正确处理远程文件系统URI，特别是新文件创建场景
        try {
          // 对于新文件创建（originalContent为空字符串），文件可能还不存在
          // 先检查文件是否存在
          const workspaceFolder = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(filePath));
          if (workspaceFolder) {
            // 计算相对路径并使用工作区URI
            const relativePath = path.relative(workspaceFolder.uri.fsPath, filePath);
            targetUri = vscode.Uri.joinPath(workspaceFolder.uri, relativePath);
          } else {
            // 回退到直接文件URI
            targetUri = vscode.Uri.file(filePath);
          }

          // 🔧 新增：对于新文件创建，如果文件不存在，使用虚拟文档
          if (originalContent === '') {
            // 这是新文件创建，尝试读取文件内容，如果失败则使用空内容
            try {
              const document = await vscode.workspace.openTextDocument(targetUri);
              // 文件存在，使用实际文件URI
            } catch (error) {
              // 文件不存在，创建虚拟文档
              this.logger(`New file does not exist yet, using virtual document: ${filePath}`);
              targetUri = this.createTempContentUri(filePath, '');
            }
          }
        } catch (error) {
          this.logger(`Warning: Failed to resolve workspace URI for ${filePath}, using virtual document: ${error}`);
          // 对于新文件，使用虚拟文档作为回退
          targetUri = this.createTempContentUri(filePath, originalContent === '' ? '' : 'Error reading file');
        }
      }

      // 生成diff标题
      const fileName = path.basename(filePath);
      const title = options?.title || `${fileName} (SII CLI Modified)`;

      // 检查配置决定是否保持焦点
      const config = vscode.workspace.getConfiguration('siiCli');
      const preserveFocusConfig = config.get<boolean>('fileWatcher.preserveFocusOnDiff', true);
      const shouldPreserveFocus = options?.preserveFocus ?? preserveFocusConfig;

      // 调用VSCode的diff命令
      await vscode.commands.executeCommand(
        'vscode.diff',
        originalUri,    // 左侧：原始内容
        targetUri,      // 右侧：修改后内容
        title,          // diff窗口标题
        {
          preview: options?.preview ?? true,
          viewColumn: options?.viewColumn ?? vscode.ViewColumn.Beside,  // 默认在侧边打开，避免抢夺主编辑器焦点
          preserveFocus: shouldPreserveFocus  // 根据配置和选项决定是否保持当前焦点
        }
      );

      this.logger(`Diff displayed for file: ${filePath}`);
      
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      this.logger(`Failed to show diff for ${filePath}: ${errorMsg}`);
      
      // 发生错误时显示通知
      vscode.window.showErrorMessage(`Failed to show diff: ${errorMsg}`);
    }
  }

  /**
   * 为新内容创建临时虚拟文档URI
   */
  private createTempContentUri(filePath: string, content: string): vscode.Uri {
    // 使用SIIDiffProvider来存储新内容，创建虚拟文档
    return this.diffProvider.storeNewContent(filePath, content);
  }

  /**
   * 显示文件创建的diff（与空文件对比）
   */
  async showFileCreation(
    filePath: string,
    newContent: string,
    options?: DiffOptions
  ): Promise<void> {
    // 🔧 精确禁用：只禁用空白的"SII CLI Created"弹窗
    const title = options?.title || `${path.basename(filePath)} (Created by AI)`;
    const isBlankCreationPopup = title.includes('SII CLI Created') || title.includes('Created by AI') || title.includes('Created by SII CLI');
    const isCorrectPopup = title.includes('SII CLI Changes');

    if (isBlankCreationPopup && !isCorrectPopup) {
      this.logger(`[LEGACY-DIFF] Disabled blank creation popup: ${title} for ${filePath}`);
      return;
    }

    this.logger(`[DIFF] Showing creation diff: ${title} for ${filePath}`);

    // 🔧 修复：保持原始标题，不要重新设置为"Created by AI"
    await this.showFileDiff(filePath, '', newContent, options);
  }

  /**
   * 显示文件删除的diff（与空文件对比）
   */
  async showFileDeletion(
    filePath: string,
    originalContent: string,
    options?: DiffOptions
  ): Promise<void> {
    // 🔧 禁用故障的"SII CLI Modified"弹窗
    if (this.DISABLE_LEGACY_DIFF) {
      this.logger(`[LEGACY-DIFF] Disabled deletion diff: ${filePath} - using enhanced diff system instead`);
      return;
    }

    // 创建空的目标URI
    const emptyUri = vscode.Uri.parse(`${SIIDiffProvider.getScheme()}:empty`);
    const originalUri = this.diffProvider.storeOriginalContent(filePath, originalContent);
    
    const fileName = path.basename(filePath);
    const title = options?.title || `${fileName} (Deleted by AI)`;

    // 检查配置决定是否保持焦点
    const config = vscode.workspace.getConfiguration('siiCli');
    const preserveFocusConfig = config.get<boolean>('fileWatcher.preserveFocusOnDiff', true);
    const shouldPreserveFocus = options?.preserveFocus ?? preserveFocusConfig;

    await vscode.commands.executeCommand(
      'vscode.diff',
      originalUri,
      emptyUri,
      title,
      {
        preview: options?.preview ?? true,
        viewColumn: options?.viewColumn ?? vscode.ViewColumn.Beside,  // 默认在侧边打开
        preserveFocus: shouldPreserveFocus  // 根据配置和选项决定是否保持当前焦点
      }
    );

    this.logger(`Deletion diff displayed for file: ${filePath}`);
  }

  /**
   * 批量显示多个文件的diff
   */
  async showMultipleFileDiffs(
    diffs: Array<{
      filePath: string;
      originalContent: string;
      newContent?: string;
      operation: 'create' | 'modify' | 'delete';
    }>,
    options?: DiffOptions
  ): Promise<void> {
    for (const diff of diffs) {
      try {
        switch (diff.operation) {
          case 'create':
            await this.showFileCreation(diff.filePath, diff.newContent || '', options);
            break;
          case 'modify':
            await this.showFileDiff(diff.filePath, diff.originalContent, diff.newContent, options);
            break;
          case 'delete':
            await this.showFileDeletion(diff.filePath, diff.originalContent, options);
            break;
        }
        
        // 添加小延迟避免同时打开太多diff窗口
        await new Promise(resolve => setTimeout(resolve, 500));
        
      } catch (error) {
        this.logger(`Failed to show diff for ${diff.filePath}: ${error}`);
      }
    }
  }

  /**
   * 清理服务资源
   */
  dispose(): void {
    this.diffProvider.dispose();
    this.logger('VSCode Diff Service disposed');
  }
}