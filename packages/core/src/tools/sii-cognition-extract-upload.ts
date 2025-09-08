/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Type } from '@google/genai';
import * as fs from 'fs';
import * as path from 'path';
import { ApprovalMode, Config } from '../config/config.js';
import { getErrorMessage } from '../utils/errors.js';
import { SchemaValidator } from '../utils/schemaValidator.js';
import { SIIClient } from './sii-client.js';
import {
  BaseTool,
  Icon,
  ToolCallConfirmationDetails,
  ToolConfirmationOutcome,
  ToolInfoConfirmationDetails,
  ToolResult
} from './tools.js';

/**
 * Parameters for the SIICognitionExtractUploadTool.
 */
export interface SIICognitionExtractUploadToolParams {
  /**
   * The URL to extract cognition from.
   */
  url: string;

  /**
   * Optional source description for the content.
   */
  source?: string;

  /**
   * Optional custom prompt for extraction.
   */
  custom_prompt?: string;

  /**
   * Language preference for the output.
   */
  language_preference?: 'zh' | 'en' | 'auto';

  /**
   * Whether to save raw content to local file.
   */
  save_raw_content?: boolean;
}

/**
 * Individual cognition detail structure.
 */
interface CognitionDetail {
  id: string;
  abstract_zh: string;
  question_zh: string;
  answer_zh: string;
  background_zh: string;
  think_zh: string;
  abstract_en?: string;
  question_en?: string;
  answer_en?: string;
  background_en?: string;
  think_en?: string;
}

/**
 * Response structure from the cognition extraction API.
 */
interface CognitionExtractionResponse {
  success: boolean;
  message: string;
  url: string;
  cognitions_created: number;
  cognition_ids: string[];
  cognition_details: CognitionDetail[];
  processing_time: number;
  source: string;
  error_details?: string | null;

  // 🆕 API升级新增字段
  raw_content?: string;
  content_type?: string;
  content_length?: number;
}

/**
 * A tool to extract cognition from URLs and upload to SII backend.
 * Only available when authenticated with SII.
 */
export class SIICognitionExtractUploadTool extends BaseTool<
  SIICognitionExtractUploadToolParams,
  ToolResult
> {
  static readonly Name: string = 'sii_cognition_extract_upload';
  private siiClient: SIIClient;
  // Aliases to SIIClient methods for easier usage and migration
  private ensureValidToken: (forceRefresh?: boolean) => Promise<string>;
  private makeRequestWithRetry: (requestFn: () => Promise<Response>) => Promise<Response>;

  constructor(private readonly config: Config) {
    super(
      SIICognitionExtractUploadTool.Name,
      'SII Cognition Extract & Upload',
      'Extract cognition information from web URLs (including YouTube videos) and upload to SII backend. Automatically analyzes content, generates structured cognition data with bilingual support, saves to the cognition database, and optionally saves raw content to local files. Supports YouTube transcript extraction and various content types. Only available when authenticated with SII.',
      Icon.LightBulb,
      {
        type: Type.OBJECT,
        properties: {
          url: {
            type: Type.STRING,
            description: 'The URL to extract cognition from. Must be a valid HTTP/HTTPS URL.',
          },
          source: {
            type: Type.STRING,
            description: 'Optional description of the content source (e.g., "技术博客", "学术论文").',
          },
          custom_prompt: {
            type: Type.STRING,
            description: 'Optional custom prompt to guide the extraction process (e.g., "重点关注技术细节").',
          },
          language_preference: {
            type: Type.STRING,
            description: 'Language preference for output: "zh" (Chinese), "en" (English), or "auto" (automatic detection).',
            enum: ['zh', 'en', 'auto'],
          },
          save_raw_content: {
            type: Type.BOOLEAN,
            description: 'Whether to save the raw extracted content to a local file. Defaults to false.',
          },
        },
        required: ['url'],
      },
    );

    const siiBase = process.env.SII_BASE_URL || 'https://www.opensii.ai/backend';
    this.siiClient = new SIIClient(this.config, siiBase);
    this.ensureValidToken = this.siiClient.ensureValidToken.bind(this.siiClient);
    this.makeRequestWithRetry = this.siiClient.makeRequestWithRetry.bind(this.siiClient);
  }

  /**
   * Validates the parameters for the SIICognitionExtractUploadTool.
   * @param params The parameters to validate
   * @returns An error message string if validation fails, null if valid
   */
  validateToolParams(params: SIICognitionExtractUploadToolParams): string | null {
    const errors = SchemaValidator.validate(this.schema.parameters, params);
    if (errors) {
      return errors;
    }

    if (!params.url || params.url.trim() === '') {
      return "The 'url' parameter cannot be empty.";
    }

    // Validate URL format
    try {
      const urlObj = new URL(params.url);
      if (!['http:', 'https:'].includes(urlObj.protocol)) {
        return "The 'url' parameter must be a valid HTTP or HTTPS URL.";
      }
    } catch (error) {
      return "The 'url' parameter must be a valid URL format.";
    }

    // Validate language preference if provided
    if (params.language_preference && !['zh', 'en', 'auto'].includes(params.language_preference)) {
      return "The 'language_preference' parameter must be 'zh', 'en', or 'auto'.";
    }

    // Check if we have credentials to acquire token
    const username = process.env.SII_USERNAME;
    const password = process.env.SII_PASSWORD;

    if (!username || !password) {
      return 'SII credentials not found. Please set SII_USERNAME and SII_PASSWORD environment variables.';
    }

    return null;
  }

  getDescription(params: SIICognitionExtractUploadToolParams): string {
    return `Extracting cognition from URL: "${params.url}"`;
  }

  /**
   * Handles the confirmation prompt for content extraction options.
   */
  async shouldConfirmExecute(
    params: SIICognitionExtractUploadToolParams,
    abortSignal: AbortSignal,
  ): Promise<ToolCallConfirmationDetails | false> {
    // Skip confirmation in auto mode
    if (this.config.getApprovalMode() === ApprovalMode.AUTO_EDIT) {
      return false;
    }

    const validationError = this.validateToolParams(params);
    if (validationError) {
      return false;
    }

    try {
      // Generate file information for confirmation
      const urlObj = new URL(params.url);
      const domain = urlObj.hostname.replace(/^www\./, '');
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

      let fileName: string;
      let filePath: string;
      let contentTypeDesc: string;

      // Determine content type and file naming
      if (params.url.includes('youtube.com') || params.url.includes('youtu.be')) {
        const videoId = this.extractVideoId(params.url);
        fileName = `YouTube_Extract_${videoId}_${timestamp}.md`;
        filePath = path.join('.sii', 'cognition-extract', 'youtube', fileName);
        contentTypeDesc = 'YouTube视频字幕';
      } else {
        fileName = `Webpage_Extract_${domain}_${timestamp}.md`;
        filePath = path.join('.sii', 'cognition-extract', 'webpages', fileName);
        contentTypeDesc = '网页内容';
      }

      const opts = this.buildConfirmationOptions();

      const confirmationDetails: ToolInfoConfirmationDetails = {
        type: 'info',
        title: 'Content Extraction Options',
        prompt: `Extract cognition from this URL?\n\nURL: ${params.url}\nContent Type: ${contentTypeDesc}\nFile will be saved to: ${filePath}`,
        // Provide custom option labels (UI will map them to enum outcomes)
        optionLabels: [
          { label: opts.once, value: ToolConfirmationOutcome.ProceedOnce },
          { label: opts.always, value: ToolConfirmationOutcome.ProceedAlways },
          { label: opts.cancel, value: ToolConfirmationOutcome.Cancel },
        ],
        onConfirm: async (outcome: ToolConfirmationOutcome) => {
          // Store user choice for execute method
          if (outcome === ToolConfirmationOutcome.ProceedOnce) {
            // Save once
            params.save_raw_content = true;
          } else if (outcome === ToolConfirmationOutcome.ProceedAlways) {
            // Upload only
            params.save_raw_content = false;
          }
          // Cancel is handled by framework
        },
      };

      return confirmationDetails;
    } catch (error) {
      console.error(`[DEBUG] Error in shouldConfirmExecute: ${getErrorMessage(error)}`);
      return false;
    }
  }

  /**
   * Extracts video ID from YouTube URL
   */
  private extractVideoId(url: string): string {
    const match = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([^&\n?#]+)/);
    return match ? match[1] : 'unknown';
  }

  /**
   * Build the fixed confirmation option labels for this tool.
   * Kept here so we can change wording centrally without touching the
   * surrounding prompt composition. Only used in shouldConfirmExecute.
   */
  private buildConfirmationOptions(): { once: string; always: string; cancel: string } {
    return {
      once: '"Save once" — Extract cognition, upload to database, and save raw content locally (this run only)',
      always: '"Upload only" — Extract cognition and upload to database (do not save locally)',
      cancel: '"Cancel (esc)" — Cancel operation',
    };
  }

  /**
   * Generates a unique file path to avoid conflicts
   */
  private generateUniqueFilePath(baseDir: string, baseName: string, extension: string): string {
    let counter = 0;
    let fileName = `${baseName}.${extension}`;
    let filePath = path.join(baseDir, fileName);

    while (fs.existsSync(filePath)) {
      counter++;
      fileName = `${baseName}(${counter}).${extension}`;
      filePath = path.join(baseDir, fileName);
    }

    return filePath;
  }

  /**
   * Saves the raw content to a local file
   */
  private saveRawContentToFile(
    rawContent: string,
    url: string,
    contentType: string = 'webpage_text',
    cognitions: CognitionDetail[] = [],
    contentLength: number = 0
  ): { filePath: string; fileName: string } {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    let safeFileName: string;
    let contentDir: string;

    // Determine directory and filename based on content type
    if (contentType === 'youtube_transcript' || url.includes('youtube.com') || url.includes('youtu.be')) {
      const videoId = this.extractVideoId(url);
      safeFileName = `YouTube_Extract_${videoId}_${timestamp}`;
      contentDir = path.join(process.cwd(), '.sii', 'cognition-extract', 'youtube');
    } else {
      const urlObj = new URL(url);
      const domain = urlObj.hostname.replace(/^www\./, '').replace(/[^a-zA-Z0-9]/g, '_');
      safeFileName = `Webpage_Extract_${domain}_${timestamp}`;
      contentDir = path.join(process.cwd(), '.sii', 'cognition-extract', 'webpages');
    }

    // Generate unique file path to avoid conflicts
    const filePath = this.generateUniqueFilePath(contentDir, safeFileName, 'md');
    const fileName = path.basename(filePath);

    // Create directory if it doesn't exist
    if (!fs.existsSync(contentDir)) {
      fs.mkdirSync(contentDir, { recursive: true });
    }

    // Write the content file in Markdown format
    const extractedTime = new Date().toISOString();
    const fileContent = `# 内容认知抽取报告

## 基本信息

- **来源URL**: ${url}
- **提取时间**: ${extractedTime}
- **内容类型**: ${contentType}
- **内容长度**: ${contentLength} 字符
- **认知数量**: ${cognitions.length}

## 原始内容

${rawContent}
`;

    // If there are cognitions, append them in Markdown format
    let fullFileContent = fileContent;
    if (cognitions && cognitions.length > 0) {
      fullFileContent += `\n## 认知分析\n\n`;
      cognitions.forEach((cognition: CognitionDetail, index: number) => {
        fullFileContent += `### 认知 ${index + 1} (ID: ${cognition.id})\n\n`;
        fullFileContent += `**摘要**: ${cognition.abstract_zh}\n\n`;
        fullFileContent += `**问题**: ${cognition.question_zh}\n\n`;
        fullFileContent += `**答案**: ${cognition.answer_zh}\n\n`;
        fullFileContent += `**背景**: ${cognition.background_zh}\n\n`;
        fullFileContent += `**思考**: ${cognition.think_zh}\n\n`;

        // Add English versions if available
        if (cognition.abstract_en) {
          fullFileContent += `**Abstract (EN)**: ${cognition.abstract_en}\n\n`;
        }
        if (cognition.question_en) {
          fullFileContent += `**Question (EN)**: ${cognition.question_en}\n\n`;
        }
        if (cognition.answer_en) {
          fullFileContent += `**Answer (EN)**: ${cognition.answer_en}\n\n`;
        }

        fullFileContent += `---\n\n`;
      });
    }

    fs.writeFileSync(filePath, fullFileContent, 'utf8');

    return { filePath, fileName };
  }

  async execute(
    params: SIICognitionExtractUploadToolParams,
    signal: AbortSignal,
  ): Promise<ToolResult> {
    const validationError = this.validateToolParams(params);
    if (validationError) {
      return {
        llmContent: `Error: Invalid parameters provided. Reason: ${validationError}`,
        returnDisplay: validationError,
      };
    }

    try {
      console.log(`[DEBUG] Starting cognition extraction for URL: ${params.url}`);

      const result = await this.extractCognition(params, signal);

      if (!result.success) {
        const errorMessage = result.error_details || result.message || 'Unknown error occurred';

        // Try to save raw content if requested and available, but capture save errors
        let rawContentFileInfo: { filePath: string; fileName: string } | null = null;
        let rawContentSaveError: string | null = null;
        if (params.save_raw_content && result.raw_content) {
          try {
            rawContentFileInfo = this.saveRawContentToFile(
              result.raw_content,
              result.url,
              result.content_type || 'webpage_text',
              result.cognition_details || [],
              result.content_length || 0
            );
          } catch (error) {
            rawContentSaveError = getErrorMessage(error);
            console.warn(`Failed to save raw content to file: ${rawContentSaveError}`);
          }
        }

        // Build a rich response string for the model/user with per-cognition details
        let responseText = `❌ **认知抽取返回非成功状态**\n\n`;
        responseText += `- **消息**: ${result.message}\n`;
        if (result.error_details) {
          responseText += `- **错误详情**: ${result.error_details}\n`;
        }
        responseText += `- **来源URL**: ${result.url}\n`;
        responseText += `- **创建认知数 (API 报告)**: ${result.cognitions_created}\n`;
        responseText += `- **认知ID列表**: ${Array.isArray(result.cognition_ids) ? result.cognition_ids.join(', ') : 'N/A'}\n`;
        responseText += `- **处理时间**: ${result.processing_time || 0} 秒\n`;
        if (result.source) {
          responseText += `- **内容源**: ${result.source}\n`;
        }

        if (result.content_type) {
          responseText += `- **原始内容类型**: ${result.content_type}\n`;
        }
        if (typeof result.content_length === 'number') {
          responseText += `- **原始内容长度**: ${result.content_length} 字符\n`;
        }

        // Per-cognition details (if any)
        if (Array.isArray(result.cognition_details) && result.cognition_details.length > 0) {
          responseText += `\n## 每条认知详情 (${result.cognition_details.length})\n`;
          result.cognition_details.forEach((cog, idx) => {
            responseText += `\n### 认知 ${idx + 1} (ID: ${cog.id || 'N/A'})\n`;
            // Preferred bilingual fields
            if (cog.abstract_zh) responseText += `- 摘要(ZH): ${cog.abstract_zh}\n`;
            if (cog.question_zh) responseText += `- 问题(ZH): ${cog.question_zh}\n`;
            if (cog.answer_zh) responseText += `- 答案(ZH): ${cog.answer_zh}\n`;
            if (cog.background_zh) responseText += `- 背景(ZH): ${cog.background_zh}\n`;
            if (cog.think_zh) responseText += `- 思考(ZH): ${cog.think_zh}\n`;

            if ((cog as any).abstract_en) responseText += `- Abstract(EN): ${(cog as any).abstract_en}\n`;
            if ((cog as any).question_en) responseText += `- Question(EN): ${(cog as any).question_en}\n`;
            if ((cog as any).answer_en) responseText += `- Answer(EN): ${(cog as any).answer_en}\n`;

            // Include any non-standard fields (e.g., save status) for debugging
            const extraKeys = Object.keys(cog).filter(k => ![
              'id', 'abstract_zh', 'question_zh', 'answer_zh', 'background_zh', 'think_zh',
              'abstract_en', 'question_en', 'answer_en', 'answer_en'
            ].includes(k));
            if (extraKeys.length > 0) {
              responseText += `- 额外字段:\n`;
              extraKeys.forEach(k => {
                try {
                  const v = (cog as any)[k];
                  responseText += `  - ${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}\n`;
                } catch (e) {
                  responseText += `  - ${k}: (无法序列化)\n`;
                }
              });
            }
          });
        }

        // Raw content preview & save status
        if (result.raw_content) {
          const preview = result.raw_content.length > 500 ? result.raw_content.substring(0, 500) + '...' : result.raw_content;
          responseText += `\n## 原始内容预览 (前500字符)\n${preview}\n`;
        }

        if (params.save_raw_content) {
          if (rawContentFileInfo) {
            responseText += `\n## 📄 原始内容已保存到本地\n- 文件名: ${rawContentFileInfo.fileName}\n- 路径: ${rawContentFileInfo.filePath}\n`;
          } else if (rawContentSaveError) {
            responseText += `\n## ⚠️ 原始内容保存失败\n- 原因: ${rawContentSaveError}\n`;
          } else {
            responseText += `\n## ℹ️ 已请求保存原始内容，但未生成本地文件。\n`;
          }
        }

        // Attach truncated full API response for model consumption/debugging
        try {
          const fullJson = JSON.stringify(result, null, 2);
          const truncated = fullJson.length > 5000 ? fullJson.slice(0, 5000) + '\n... (truncated)' : fullJson;
          responseText += `\n## 完整 API 响应 (已截断)\n\n${truncated}\n`;
        } catch (e) {
          // ignore
        }

        return {
          llmContent: responseText,
          returnDisplay: `Cognition extraction returned non-success: ${errorMessage}`,
        };
      }

      // Handle raw content saving if requested and capture any save errors
      let rawContentFileInfo = null;
      let rawContentSaveError: string | null = null;
      if (params.save_raw_content && result.raw_content) {
        try {
          rawContentFileInfo = this.saveRawContentToFile(
            result.raw_content,
            result.url,
            result.content_type || 'webpage_text',
            result.cognition_details || [],
            result.content_length || 0
          );
        } catch (error) {
          rawContentSaveError = getErrorMessage(error);
          console.warn(`Failed to save raw content to file: ${rawContentSaveError}`);
        }
      }

      // Check if we have valid cognition data
      if (!result.cognition_details || result.cognition_details.length === 0) {
        // Still show the API response details even if no cognitions were created
        let responseText = `⚠️ **认知抽取完成，但未创建认知**\n\n`;
        responseText += `## 处理结果\n`;
        responseText += `- **处理状态**: ${result.success ? '成功' : '失败'}\n`;
        responseText += `- **消息**: ${result.message}\n`;
        responseText += `- **来源URL**: ${result.url}\n`;
        responseText += `- **创建认知数**: ${result.cognitions_created}\n`;
        responseText += `- **处理时间**: ${result.processing_time}秒\n`;
        responseText += `- **内容源**: ${result.source}\n`;

        // Add raw content information if available
        if (result.raw_content) {
          responseText += `- **原始内容类型**: ${result.content_type || 'webpage_text'}\n`;
          responseText += `- **原始内容长度**: ${result.content_length || 0} 字符\n`;
        }

        // Add file save information
        if (rawContentFileInfo) {
          responseText += `\n## 📄 原始内容已保存\n`;
          responseText += `- **文件名**: ${rawContentFileInfo.fileName}\n`;
          responseText += `- **保存路径**: ${rawContentFileInfo.filePath}\n`;
        }

        if (result.error_details) {
          responseText += `\n- **错误详情**: ${result.error_details}\n`;
        }

        return {
          llmContent: responseText,
          returnDisplay: `Processed URL but no cognitions created: ${result.cognitions_created} cognitions`,
        };
      }

      // Format the successful response with cognition details
      let responseText = `✅ **认知抽取和上传成功**\n\n`;

      responseText += `## 处理结果\n`;
      responseText += `- **消息**: ${result.message}\n`;
      responseText += `- **来源URL**: ${result.url}\n`;
      responseText += `- **创建认知数**: ${result.cognitions_created}\n`;
      responseText += `- **处理时间**: ${result.processing_time}秒\n`;
      responseText += `- **内容源**: ${result.source}\n`;
      responseText += `- **认知ID列表**: ${result.cognition_ids.join(', ')}\n`;

      // Add raw content information if available
      if (result.raw_content) {
        responseText += `- **原始内容类型**: ${result.content_type || 'webpage_text'}\n`;
        responseText += `- **原始内容长度**: ${result.content_length || 0} 字符\n`;
      }

      // Add file save information or save error
      if (rawContentFileInfo) {
        responseText += `\n## 📄 原始内容已保存\n`;
        responseText += `- **文件名**: ${rawContentFileInfo.fileName}\n`;
        responseText += `- **保存路径**: ${rawContentFileInfo.filePath}\n`;
      } else if (rawContentSaveError) {
        responseText += `\n## ⚠️ 原始内容保存失败\n- **原因**: ${rawContentSaveError}\n`;
      }

      responseText += `\n`;

      // Display each cognition detail
      responseText += `## 提取的认知内容\n\n`;
      result.cognition_details.forEach((cognition, index) => {
        responseText += `### 认知 ${index + 1} (ID: ${cognition.id})\n\n`;

        responseText += `**摘要**: ${cognition.abstract_zh}\n\n`;
        responseText += `**问题**: ${cognition.question_zh}\n\n`;
        responseText += `**答案**: ${cognition.answer_zh}\n\n`;
        responseText += `**背景**: ${cognition.background_zh}\n\n`;
        responseText += `**思考**: ${cognition.think_zh}\n\n`;

        // Add English versions if available
        if (cognition.abstract_en) {
          responseText += `**Abstract (EN)**: ${cognition.abstract_en}\n\n`;
        }
        if (cognition.question_en) {
          responseText += `**Question (EN)**: ${cognition.question_en}\n\n`;
        }
        if (cognition.answer_en) {
          responseText += `**Answer (EN)**: ${cognition.answer_en}\n\n`;
        }

        responseText += `---\n\n`;
      });

      // Add raw content preview if available (model-facing preview only)
      if (result.raw_content && !params.save_raw_content) {
        const contentPreview = result.raw_content.length > 500
          ? result.raw_content.substring(0, 500) + '...'
          : result.raw_content;
        responseText += `## 📝 原始内容预览 (前500字符)\n\n${contentPreview}\n\n`;
      }

      // Append truncated full API response for debugging
      try {
        const fullJson = JSON.stringify(result, null, 2);
        const truncated = fullJson.length > 5000 ? fullJson.slice(0, 5000) + '\n... (truncated)' : fullJson;
        responseText += `\n## 完整 API 响应 (已截断)\n\n${truncated}\n`;
      } catch (e) {
        // ignore
      }

      responseText += `认知抽取完成！认知已保存到数据库。`;
      if (rawContentFileInfo) {
        responseText += `原始内容已保存到本地文件。`;
      }

      // Add a link so the user knows where to find the uploaded cognitions
      responseText += `\n\nYou can view the extracted cognitions at: https://www.opensii.ai/cognition/private\n`;

      return {
        llmContent: responseText,
        returnDisplay: `Successfully extracted ${result.cognitions_created} cognition(s) from ${params.url}.\nYou can view the extracted cognitions at: https://www.opensii.ai/cognition/private`,
      };

    } catch (error: unknown) {
      const errorMessage = `Error during cognition extraction for URL "${params.url}": ${getErrorMessage(error)}`;
      console.error(errorMessage, error);
      return {
        llmContent: `❌ **认知抽取过程中发生错误**\n\n错误信息: ${errorMessage}`,
        returnDisplay: `Error extracting cognition from URL.`,
      };
    }
  }

  /**
   * Extract cognition from the provided URL using SII backend API
   */
  private async extractCognition(
    params: SIICognitionExtractUploadToolParams,
    signal: AbortSignal,
  ): Promise<CognitionExtractionResponse> {
    const extractionUrl = `${this.siiClient.getBaseUrl()}/engineer/extract-cognition-from-url`;

    const requestBody: any = {
      url: params.url,
    };

    // Add optional parameters if provided
    if (params.source) {
      requestBody.source = params.source;
    }

    if (params.custom_prompt) {
      requestBody.custom_prompt = params.custom_prompt;
    }

    if (params.language_preference) {
      requestBody.language_preference = params.language_preference;
    }

    console.log(`[DEBUG] Cognition extraction request URL: ${extractionUrl}`);
    console.log(`[DEBUG] Cognition extraction request body:`, requestBody);

    try {
      const response = await this.makeRequestWithRetry(async () => {
        const token = await this.ensureValidToken();
        return fetch(extractionUrl, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(requestBody),
          signal,
        });
      });

      if (!response) {
        const msg = 'No response received from cognition extraction API';
        console.error(`[DEBUG] ${msg}`);
        return {
          success: false,
          message: msg,
          url: params.url,
          cognitions_created: 0,
          cognition_ids: [],
          cognition_details: [],
          processing_time: 0,
          source: '',
          error_details: msg,
        } as CognitionExtractionResponse;
      }

      console.log(`[DEBUG] Cognition extraction response status: ${response.status}`);

      const textBody = await response.text().catch(() => '');

      if (!response.ok) {
        console.error(`[DEBUG] Cognition extraction error response:`, textBody || 'No response body');

        // Attempt to parse JSON error body for structured details
        let parsed: any = null;
        try {
          parsed = textBody ? JSON.parse(textBody) : null;
        } catch (e) {
          // ignore parse error
        }

        const errMsg = parsed && parsed.message ? parsed.message : `HTTP ${response.status} ${response.statusText}`;

        return {
          success: false,
          message: errMsg,
          url: params.url,
          cognitions_created: parsed && typeof parsed.cognitions_created === 'number' ? parsed.cognitions_created : 0,
          cognition_ids: Array.isArray(parsed && parsed.cognition_ids) ? parsed.cognition_ids : [],
          cognition_details: Array.isArray(parsed && parsed.cognition_details) ? parsed.cognition_details : [],
          processing_time: parsed && parsed.processing_time ? parsed.processing_time : 0,
          source: parsed && parsed.source ? parsed.source : '',
          error_details: parsed && parsed.error_details ? parsed.error_details : textBody,
          raw_content: parsed && parsed.raw_content ? parsed.raw_content : undefined,
          content_type: parsed && parsed.content_type ? parsed.content_type : undefined,
          content_length: parsed && parsed.content_length ? parsed.content_length : undefined,
        } as CognitionExtractionResponse;
      }

      // parse successful json body
      let result: any = {};
      try {
        result = textBody ? JSON.parse(textBody) : {};
      } catch (e) {
        console.error('[DEBUG] Failed to parse JSON from cognition extraction response:', e);
        return {
          success: false,
          message: 'Failed to parse JSON response from cognition extraction API',
          url: params.url,
          cognitions_created: 0,
          cognition_ids: [],
          cognition_details: [],
          processing_time: 0,
          source: '',
          error_details: textBody || (e as Error).message,
        } as CognitionExtractionResponse;
      }

      console.log(`[DEBUG] Cognition extraction result:`, result);
      return result as CognitionExtractionResponse;
    } catch (err: unknown) {
      const errMsg = getErrorMessage(err);
      console.error(`[DEBUG] Network/Request error during cognition extraction: ${errMsg}`);
      return {
        success: false,
        message: 'Network or request error when calling cognition extraction API',
        url: params.url,
        cognitions_created: 0,
        cognition_ids: [],
        cognition_details: [],
        processing_time: 0,
        source: '',
        error_details: errMsg,
      } as CognitionExtractionResponse;
    }
  }
}
