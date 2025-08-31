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
import { fileChangeNotifier } from '../ide/file-change-notifier.js';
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

    // 在IDE模式下显示VSCode diff弹窗（在用户确认之前）
    console.log(`[WriteFile] Checking IDE mode...`);
    console.log(`[WriteFile] Debug info:`, vscodeDiffClient.getDebugInfo());

    if (vscodeDiffClient.isIdeMode()) {
      try {
        // 生成唯一的操作ID用于幂等性控制
        const operationId = randomUUID();
        const isNewFile = !correctedContentResult.fileExists;
        const diffTitle = `${fileName} (SII CLI ${isNewFile ? 'Created' : 'Modified'})`;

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
    const validationError = this.validateToolParams(params);
    if (validationError) {
      return {
        llmContent: `Error: Invalid parameters provided. Reason: ${validationError}`,
        returnDisplay: `Error: ${validationError}`,
      };
    }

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
        // 🔧 重新启用MCP通知：确保write_file操作触发"SII CLI Changes"弹窗
        console.log(`[WRITE-FILE] Notifying file created: ${params.file_path}`);
        console.log(`[WRITE-FILE] File content length: ${fileContent.length} chars`);
        fileChangeNotifier.notifyFileCreated(
          params.file_path,
          WriteFileTool.Name,
          fileContent,
          { lines, mimetype, extension }
        );
      } else {
        recordFileOperationMetric(
          this.config,
          FileOperation.UPDATE,
          lines,
          mimetype,
          extension,
        );
        // 🔧 重新启用MCP通知：确保write_file操作触发"SII CLI Changes"弹窗
        console.log(`[WRITE-FILE] Notifying file modified: ${params.file_path}`);
        console.log(`[WRITE-FILE] Original content length: ${correctedContentResult.originalContent?.length || 0} chars`);
        console.log(`[WRITE-FILE] New content length: ${correctedContentResult.correctedContent?.length || 0} chars`);
        fileChangeNotifier.notifyFileModified(
          params.file_path,
          WriteFileTool.Name,
          correctedContentResult.originalContent,
          correctedContentResult.correctedContent,
          fileDiff,
          { lines, mimetype, extension }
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
