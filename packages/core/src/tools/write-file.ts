/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Type } from '@google/genai';
import { randomUUID } from 'crypto';
import * as Diff from 'diff';
import fs from 'fs';
import path from 'path';
import { ApprovalMode, Config } from '../config/config.js';
import { vscodeDiffClient } from '../ide/vscode-diff-client.js';
// 🔧 重新启用：导入文件变更通知器
import {
    FileOperation,
    recordFileOperationMetric,
} from '../telemetry/metrics.js';
import {
    ensureCorrectEdit,
    ensureCorrectFileContent,
} from '../utils/editCorrector.js';
import { getErrorMessage, isNodeError } from '../utils/errors.js';
import { getSpecificMimeType, isWithinRoot } from '../utils/fileUtils.js';
import { makeRelative, shortenPath } from '../utils/paths.js';
import { SchemaValidator } from '../utils/schemaValidator.js';
import { DEFAULT_DIFF_OPTIONS } from './diffOptions.js';
import { ModifiableTool, ModifyContext } from './modifiable-tool.js';
import {
    BaseTool,
    FileDiff,
    Icon,
    ToolCallConfirmationDetails,
    ToolConfirmationOutcome,
    ToolEditConfirmationDetails,
    ToolResult,
} from './tools.js';


/**
 * Parameters for the WriteFile tool
 */
export interface WriteFileToolParams {
  /**
   * The absolute path to the file to write to
   */
  file_path: string;

  /**
   * The content to write to the file
   */
  content: string;

  /**
   * Whether the proposed content was modified by the user.
   */
  modified_by_user?: boolean;
}

interface GetCorrectedFileContentResult {
  originalContent: string;
  correctedContent: string;
  fileExists: boolean;
  error?: { message: string; code?: string };
}

/**
 * Implementation of the WriteFile tool logic
 */
export class WriteFileTool
  extends BaseTool<WriteFileToolParams, ToolResult>
  implements ModifiableTool<WriteFileToolParams>
{
  static readonly Name: string = 'write_file';
  
  // 🔧 关键修复：添加operationId实例变量，确保预览和执行使用同一ID
  private _operationId?: string;

  constructor(private readonly config: Config) {
    super(
      WriteFileTool.Name,
      'WriteFile',
      `Writes content to a specified file in the local filesystem.

      The user has the ability to modify \`content\`. If modified, this will be stated in the response.`,
      Icon.Pencil,
      {
        properties: {
          file_path: {
            description:
              "The absolute path to the file to write to (e.g., '/home/user/project/file.txt'). Relative paths are not supported.",
            type: Type.STRING,
          },
          content: {
            description: 'The content to write to the file.',
            type: Type.STRING,
          },
        },
        required: ['file_path', 'content'],
        type: Type.OBJECT,
      },
    );
  }

  validateToolParams(params: WriteFileToolParams): string | null {
    const errors = SchemaValidator.validate(this.schema.parameters, params);
    if (errors) {
      return errors;
    }

    const filePath = params.file_path;
    if (!path.isAbsolute(filePath)) {
      return `File path must be absolute: ${filePath}`;
    }
    if (!isWithinRoot(filePath, this.config.getTargetDir())) {
      return `File path must be within the root directory (${this.config.getTargetDir()}): ${filePath}`;
    }

    try {
      // This check should be performed only if the path exists.
      // If it doesn't exist, it's a new file, which is valid for writing.
      if (fs.existsSync(filePath)) {
        const stats = fs.lstatSync(filePath);
        if (stats.isDirectory()) {
          return `Path is a directory, not a file: ${filePath}`;
        }
      }
    } catch (statError: unknown) {
      // If fs.existsSync is true but lstatSync fails (e.g., permissions, race condition where file is deleted)
      // this indicates an issue with accessing the path that should be reported.
      return `Error accessing path properties for validation: ${filePath}. Reason: ${statError instanceof Error ? statError.message : String(statError)}`;
    }

    return null;
  }

  getDescription(params: WriteFileToolParams): string {
    if (!params.file_path || !params.content) {
      return `Model did not provide valid parameters for write file tool`;
    }
    const relativePath = makeRelative(
      params.file_path,
      this.config.getTargetDir(),
    );
    return `Writing to ${shortenPath(relativePath)}`;
  }

  /**
   * Handles the confirmation prompt for the WriteFile tool.
   */
  async shouldConfirmExecute(
    params: WriteFileToolParams,
    abortSignal: AbortSignal,
  ): Promise<ToolCallConfirmationDetails | false> {
    if (this.config.getApprovalMode() === ApprovalMode.AUTO_EDIT) {
      return false;
    }

    const validationError = this.validateToolParams(params);
    if (validationError) {
      return false;
    }

    const correctedContentResult = await this._getCorrectedFileContent(
      params.file_path,
      params.content,
      abortSignal,
    );

    if (correctedContentResult.error) {
      // If file exists but couldn't be read, we can't show a diff for confirmation.
      return false;
    }

    const { originalContent, correctedContent } = correctedContentResult;
    const relativePath = makeRelative(
      params.file_path,
      this.config.getTargetDir(),
    );
    const fileName = path.basename(params.file_path);

    // 🔧 关键修复：生成唯一的操作ID用于幂等性控制和去重，存储在实例中
    this._operationId = randomUUID();
    const operationId = this._operationId;

    // 在IDE模式下显示VSCode diff弹窗（在用户确认之前）
    console.log(`[WriteFile] Checking IDE mode...`);
    console.log(`[WriteFile] Debug info:`, vscodeDiffClient.getDebugInfo());

    if (vscodeDiffClient.isIdeMode()) {
      try {
        const isNewFile = !correctedContentResult.fileExists;
        // 🔧 关键修复：使用"SII CLI Changes"标题，避免被VSCodeDiffService过滤
        const diffTitle = `SII CLI Changes · ${fileName} (${isNewFile ? 'Create' : 'Modify'})`;

        console.log(`[WriteFile] Showing CLI diff for ${isNewFile ? 'new' : 'existing'} file: ${params.file_path} (operationId: ${operationId})`);

        if (isNewFile) {
          // 对于新文件，使用专门的文件创建方法
          await vscodeDiffClient.showFileCreation(params.file_path, correctedContent, diffTitle, operationId);
        } else {
          // 对于现有文件，显示原始内容 vs 修改后内容
          await vscodeDiffClient.showFileDiff(params.file_path, originalContent, correctedContent, diffTitle, operationId);
        }

        console.log(`[WriteFile] Successfully triggered CLI diff for: ${params.file_path} (operationId: ${operationId})`);
      } catch (error) {
        // 如果diff显示失败，记录错误但继续执行
        console.error(`[WriteFile] Failed to show CLI diff: ${error}`);
        if (error instanceof Error) {
          console.error(`[WriteFile] Error details:`, error.stack);
        }
      }
    } else {
      console.log(`[WriteFile] IDE mode not detected, skipping diff display`);
    }

    const fileDiff = Diff.createPatch(
      fileName,
      originalContent, // Original content (empty if new file or unreadable)
      correctedContent, // Content after potential correction
      'Current',
      'Proposed',
      DEFAULT_DIFF_OPTIONS,
    );

    const confirmationDetails: ToolEditConfirmationDetails = {
      type: 'edit',
      title: `Confirm Write: ${shortenPath(relativePath)}`,
      fileName,
      fileDiff,
      originalContent,
      newContent: correctedContent,
      onConfirm: async (outcome: ToolConfirmationOutcome) => {
        if (outcome === ToolConfirmationOutcome.ProceedAlways) {
          this.config.setApprovalMode(ApprovalMode.AUTO_EDIT);
        }
      },
    };
    return confirmationDetails;
  }

  async execute(
    params: WriteFileToolParams,
    abortSignal: AbortSignal,
  ): Promise<ToolResult> {
    // 🔧 关键修复：使用预览阶段生成的operationId，确保全链路一致
    const operationId = this._operationId || randomUUID(); // fallback以防预览被跳过

    const validationError = this.validateToolParams(params);
    if (validationError) {
      return {
        llmContent: `Error: Invalid parameters provided. Reason: ${validationError}`,
        returnDisplay: `Error: ${validationError}`,
      };
    }

    // 🔧 调试：检查输入参数
    console.log(`[WRITE-FILE] Input params.content length: ${params.content.length} chars`);
    console.log(`[WRITE-FILE] Input params.content preview: ${JSON.stringify(params.content.substring(0, 100))}`);

    // 检查是否为大文件，如果是则跳过内容修正以提高性能
    const isLargeFile = params.content.length > 50000; // 50KB阈值
    const isHTMLFile = params.file_path.toLowerCase().endsWith('.html');

    let correctedContentResult;
    if (isLargeFile || isHTMLFile) {
      // 对于大文件或HTML文件，跳过复杂的内容修正流程
      correctedContentResult = {
        originalContent: '',
        correctedContent: params.content,
        fileExists: fs.existsSync(params.file_path),
      };
    } else {
      correctedContentResult = await this._getCorrectedFileContent(
        params.file_path,
        params.content,
        abortSignal,
      );
    }

    if (correctedContentResult.error) {
      const errDetails = correctedContentResult.error;
      const errorMsg = `Error checking existing file: ${errDetails.message}`;
      return {
        llmContent: `Error checking existing file ${params.file_path}: ${errDetails.message}`,
        returnDisplay: errorMsg,
      };
    }

    const {
      originalContent,
      correctedContent: fileContent,
      fileExists,
    } = correctedContentResult;

    // 🔧 调试：检查correctedContentResult
    console.log(`[WRITE-FILE] correctedContentResult.correctedContent length: ${correctedContentResult.correctedContent?.length || 0} chars`);
    console.log(`[WRITE-FILE] fileContent length: ${fileContent?.length || 0} chars`);
    console.log(`[WRITE-FILE] fileContent preview: ${JSON.stringify(fileContent?.substring(0, 100) || 'undefined')}`);
    // fileExists is true if the file existed (and was readable or unreadable but caught by readError).
    // fileExists is false if the file did not exist (ENOENT).
    const isNewFile =
      !fileExists ||
      (correctedContentResult.error !== undefined &&
        !correctedContentResult.fileExists);

    try {
      const dirName = path.dirname(params.file_path);
      if (!fs.existsSync(dirName)) {
        fs.mkdirSync(dirName, { recursive: true });
      }

      fs.writeFileSync(params.file_path, fileContent, 'utf8');

      // Generate diff for display result
      const fileName = path.basename(params.file_path);
      // If there was a readError, originalContent in correctedContentResult is '',
      // but for the diff, we want to show the original content as it was before the write if possible.
      // However, if it was unreadable, currentContentForDiff will be empty.
      const currentContentForDiff = correctedContentResult.error
        ? '' // Or some indicator of unreadable content
        : originalContent;

      const fileDiff = Diff.createPatch(
        fileName,
        currentContentForDiff,
        fileContent,
        'Original',
        'Written',
        DEFAULT_DIFF_OPTIONS,
      );

      const llmSuccessMessageParts = [
        isNewFile
          ? `Successfully created and wrote to new file: ${params.file_path}.`
          : `Successfully overwrote file: ${params.file_path}.`,
      ];
      if (params.modified_by_user) {
        llmSuccessMessageParts.push(
          `User modified the \`content\` to be: ${params.content}`,
        );
      }

      const displayResult: FileDiff = {
        fileDiff,
        fileName,
        originalContent: correctedContentResult.originalContent,
        newContent: correctedContentResult.correctedContent,
      };

      const lines = fileContent.split('\n').length;
      const mimetype = getSpecificMimeType(params.file_path);
      const extension = path.extname(params.file_path); // Get extension
      if (isNewFile) {
        recordFileOperationMetric(
          this.config,
          FileOperation.CREATE,
          lines,
          mimetype,
          extension,
        );
        // 🔧 精准修复：重新启用通知，但标记为SII CLI操作以便去重
        console.log(`[WRITE-FILE] Notifying file created: ${params.file_path}`);
        console.log(`[WRITE-FILE] File content length: ${fileContent.length} chars`);

        // 重新导入fileChangeNotifier
        const { fileChangeNotifier } = await import('../ide/file-change-notifier.js');
        fileChangeNotifier.notifyFileCreated(
          params.file_path,
          WriteFileTool.Name,
          fileContent,
          {
            lines,
            mimetype,
            extension,
            operationId: operationId, // 添加operationId用于去重
            isSIIOperation: true // 标记为SII操作
          }
        );
      } else {
        recordFileOperationMetric(
          this.config,
          FileOperation.UPDATE,
          lines,
          mimetype,
          extension,
        );
        // 🔧 根本修复：重新启用文件修改通知，这是记录缺失的根本原因
        console.log(`[WRITE-FILE] Notifying file modified: ${params.file_path}`);
        console.log(`[WRITE-FILE] Original: ${correctedContentResult.originalContent?.length || 0} chars, New: ${correctedContentResult.correctedContent?.length || 0} chars`);

        // 重新导入fileChangeNotifier
        const { fileChangeNotifier } = await import('../ide/file-change-notifier.js');
        fileChangeNotifier.notifyFileModified(
          params.file_path,
          WriteFileTool.Name,
          correctedContentResult.originalContent,
          fileContent,
          undefined, // diff will be calculated by the receiver
          {
            lines,
            mimetype,
            extension,
            operationId: operationId, // 添加operationId用于去重
            isSIIOperation: true // 标记为SII操作
          }
        );
      }

      return {
        llmContent: llmSuccessMessageParts.join(' '),
        returnDisplay: displayResult,
      };
    } catch (error) {
      const errorMsg = `Error writing to file: ${error instanceof Error ? error.message : String(error)}`;
      return {
        llmContent: `Error writing to file ${params.file_path}: ${errorMsg}`,
        returnDisplay: `Error: ${errorMsg}`,
      };
    }
  }

  private async _getCorrectedFileContent(
    filePath: string,
    proposedContent: string,
    abortSignal: AbortSignal,
  ): Promise<GetCorrectedFileContentResult> {
    let originalContent = '';
    let fileExists = false;
    let correctedContent = proposedContent;

    try {
      originalContent = fs.readFileSync(filePath, 'utf8');
      fileExists = true; // File exists and was read
    } catch (err) {
      if (isNodeError(err) && err.code === 'ENOENT') {
        fileExists = false;
        originalContent = '';
      } else {
        // File exists but could not be read (permissions, etc.)
        fileExists = true; // Mark as existing but problematic
        originalContent = ''; // Can't use its content
        const error = {
          message: getErrorMessage(err),
          code: isNodeError(err) ? err.code : undefined,
        };
        // Return early as we can't proceed with content correction meaningfully
        return { originalContent, correctedContent, fileExists, error };
      }
    }

    // If readError is set, we have returned.
    // So, file was either read successfully (fileExists=true, originalContent set)
    // or it was ENOENT (fileExists=false, originalContent='').

    if (fileExists) {
      // This implies originalContent is available
      const { params: correctedParams } = await ensureCorrectEdit(
        filePath,
        originalContent,
        {
          old_string: originalContent, // Treat entire current content as old_string
          new_string: proposedContent,
          file_path: filePath,
        },
        this.config.getGeminiClient(),
        abortSignal,
      );
      correctedContent = correctedParams.new_string;
    } else {
      // This implies new file (ENOENT)
      correctedContent = await ensureCorrectFileContent(
        proposedContent,
        this.config.getGeminiClient(),
        abortSignal,
      );
    }
    return { originalContent, correctedContent, fileExists };
  }

  getModifyContext(
    abortSignal: AbortSignal,
  ): ModifyContext<WriteFileToolParams> {
    return {
      getFilePath: (params: WriteFileToolParams) => params.file_path,
      getCurrentContent: async (params: WriteFileToolParams) => {
        const correctedContentResult = await this._getCorrectedFileContent(
          params.file_path,
          params.content,
          abortSignal,
        );
        return correctedContentResult.originalContent;
      },
      getProposedContent: async (params: WriteFileToolParams) => {
        const correctedContentResult = await this._getCorrectedFileContent(
          params.file_path,
          params.content,
          abortSignal,
        );
        return correctedContentResult.correctedContent;
      },
      createUpdatedParams: (
        _oldContent: string,
        modifiedProposedContent: string,
        originalParams: WriteFileToolParams,
      ) => ({
        ...originalParams,
        content: modifiedProposedContent,
        modified_by_user: true,
      }),
    };
  }
}
