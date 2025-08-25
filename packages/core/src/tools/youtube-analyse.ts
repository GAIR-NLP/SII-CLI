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
import { DAIRClient } from './dair-client.js';
import {
    BaseTool,
    Icon,
    ToolCallConfirmationDetails,
    ToolConfirmationOutcome,
    ToolInfoConfirmationDetails,
    ToolResult
} from './tools.js';

/**
 * Parameters for the YoutubeAnalyseTool.
 */
export interface YoutubeAnalyseToolParams {
  /**
   * The YouTube video URL to analyze.
   */
  video_url: string;
}

/**
 * A tool to analyze YouTube videos using DAIR backend YouTube API.
 * Only available when authenticated with DAIR.
 */
export class YoutubeAnalyseTool extends BaseTool<
  YoutubeAnalyseToolParams,
  ToolResult
> {
  static readonly Name: string = 'youtube_analyse';
  private dairBaseUrl: string;
  private dairClient: DAIRClient;
  private ensureValidToken: (forceRefresh?: boolean) => Promise<string>;
  private makeRequestWithRetry: (requestFn: () => Promise<Response>) => Promise<Response>;

  constructor(private readonly config: Config) {
    super(
      YoutubeAnalyseTool.Name,
      'SII Youtube Analyse [DEPRECATED]',
      '⚠️ DEPRECATED: This tool will be removed in a future version. Please use "SII Cognition Extract & Upload" instead, which supports YouTube URLs and provides enhanced functionality including cognition database storage. This tool analyzes YouTube videos to extract transcripts and generate cognitions using DAIR backend service. Only available when authenticated with DAIR.',
      Icon.Globe,
      {
        type: Type.OBJECT,
        properties: {
          video_url: {
            type: Type.STRING,
            description: 'The YouTube video URL to analyze (e.g., https://www.youtube.com/watch?v=VIDEO_ID).',
          },
        },
        required: ['video_url'],
      },
    );

    this.dairBaseUrl = process.env.SII_DAIR_BASE_URL || 'https://hk.opensii.ai/backend';
    this.dairClient = new DAIRClient(this.config, this.dairBaseUrl);
    this.ensureValidToken = this.dairClient.ensureValidToken.bind(this.dairClient);
    this.makeRequestWithRetry = this.dairClient.makeRequestWithRetry.bind(this.dairClient);
  }

  /**
   * Validates the parameters for the YouTube analysis tool
   */
  validateToolParams(params: YoutubeAnalyseToolParams): string | null {
    const errors = SchemaValidator.validate(this.schema.parameters, params);
    if (errors) {
      return errors;
    }

    if (!params.video_url) {
      return "The 'video_url' parameter is required.";
    }

    // Basic YouTube URL validation
    const youtubeUrlPattern = /^https?:\/\/(www\.)?(youtube\.com\/watch\?v=|youtu\.be\/)[\w-]+/;
    if (!youtubeUrlPattern.test(params.video_url)) {
      return "The 'video_url' must be a valid YouTube URL (e.g., https://www.youtube.com/watch?v=VIDEO_ID or https://youtu.be/VIDEO_ID).";
    }

    // Check if we have credentials to acquire token
    const username = process.env.SII_DAIR_USERNAME;
    const password = process.env.SII_DAIR_PASSWORD;

    if (!username || !password) {
      return 'DAIR credentials not found. Please set SII_DAIR_USERNAME and SII_DAIR_PASSWORD environment variables.';
    }

    return null;
  }

  getDescription(params: YoutubeAnalyseToolParams): string {
    return `Analyzing YouTube video: ${params.video_url}`;
  }

  /**
   * Handles the confirmation prompt for saving transcript files.
   */
  async shouldConfirmExecute(
    params: YoutubeAnalyseToolParams,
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
      const videoId = this.extractVideoId(params.video_url);
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const fileName = `YouTube_Analysis_${videoId}_${timestamp}.md`;
      const filePath = path.join('.sii', 'youtube-transcripts', fileName);

      const confirmationDetails: ToolInfoConfirmationDetails = {
        type: 'info',
        title: 'Confirm YouTube Video Analysis',
        prompt: `Analyze YouTube video and save transcript to local file?\n\nVideo URL: ${params.video_url}\nFile Name: ${fileName}\nSave Path: ${filePath}`,
        onConfirm: async (outcome: ToolConfirmationOutcome) => {
          // No special handling needed for now
        },
      };

      return confirmationDetails;
    } catch (error) {
      console.error(`[DEBUG] Error in shouldConfirmExecute: ${getErrorMessage(error)}`);
      return false;
    }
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
   * Saves the transcript to a local file
   */
  private saveTranscriptToFile(transcript: string, videoUrl: string, cognitions: any[] = [], transcriptLength: number = 0): { filePath: string; fileName: string } {
    // Create a safe filename from the video URL
    const videoId = this.extractVideoId(videoUrl);
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const safeFileName = `YouTube_Analysis_${videoId}_${timestamp}`;

    // Create the youtube-transcripts directory in the .sii directory
    const youtubeTranscriptsDir = path.join(process.cwd(), '.sii', 'youtube-transcripts');

    // Generate unique file path to avoid conflicts
    const filePath = this.generateUniqueFilePath(youtubeTranscriptsDir, safeFileName, 'md');
    const fileName = path.basename(filePath);

    // Create directory if it doesn't exist
    if (!fs.existsSync(youtubeTranscriptsDir)) {
      fs.mkdirSync(youtubeTranscriptsDir, { recursive: true });
    }

    // Write the transcript file in Markdown format
    const extractedTime = new Date().toISOString();
    const fileContent = `# YouTube视频分析报告

## 基本信息

- **视频URL**: ${videoUrl}
- **提取时间**: ${extractedTime}
- **转录长度**: ${transcriptLength} 字符
- **认知数量**: ${cognitions.length}

## 视频转录

${transcript}
`;

    // If there are cognitions, append them in Markdown format
    let fullFileContent = fileContent;
    if (cognitions && cognitions.length > 0) {
      fullFileContent += `\n## 认知分析\n\n`;
      cognitions.forEach((cognition: any, index: number) => {
        const questionZh = cognition.question_zh || '';
        const questionEn = cognition.question_en || '';
        const answerZh = cognition.answer_zh || '';
        const answerEn = cognition.answer_en || '';
        const question = cognition.question || '';
        const answer = cognition.answer || '';

        fullFileContent += `### 认知 ${index + 1}\n\n`;

        // Add questions
        if (questionZh) {
          fullFileContent += `**问题（中文）**: ${questionZh}\n\n`;
        }
        if (questionEn) {
          fullFileContent += `**问题（英文）**: ${questionEn}\n\n`;
        }
        if (!questionZh && !questionEn && question) {
          fullFileContent += `**问题**: ${question}\n\n`;
        }

        // Add answers
        if (answerZh) {
          fullFileContent += `**答案（中文）**: ${answerZh}\n\n`;
        }
        if (answerEn) {
          fullFileContent += `**答案（英文）**: ${answerEn}\n\n`;
        }
        if (!answerZh && !answerEn && answer) {
          fullFileContent += `**答案**: ${answer}\n\n`;
        }

        // If there are additional fields, include them as structured information
        const extra = { ...cognition };
        delete extra.question_zh;
        delete extra.question_en;
        delete extra.answer_zh;
        delete extra.answer_en;
        delete extra.question;
        delete extra.answer;

        if (Object.keys(extra).length > 0) {
          fullFileContent += `**相关信息**:\n`;
          try {
            const extraJson = JSON.stringify(extra, null, 2);
            fullFileContent += `\`\`\`json\n${extraJson}\n\`\`\`\n\n`;
          } catch {
            fullFileContent += `\`\`\`\n[无法序列化的数据]\n\`\`\`\n\n`;
          }
        }

        fullFileContent += `---\n\n`;
      });
    }

    fs.writeFileSync(filePath, fullFileContent, 'utf8');

    return { filePath, fileName };
  }

  /**
   * Extracts video ID from YouTube URL
   */
  private extractVideoId(url: string): string {
    const match = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([^&\n?#]+)/);
    return match ? match[1] : 'unknown';
  }

  async execute(
    params: YoutubeAnalyseToolParams,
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
      const analyzeUrl = `${this.dairBaseUrl}/engineer/youtube/analyze`;
      
      console.log(`[DEBUG] YouTube Analyze request URL: ${analyzeUrl}`);
      console.log(`[DEBUG] YouTube Analyze video URL: ${params.video_url}`);

      const requestBody = {
        video_url: params.video_url,
      };

      const response = await this.makeRequestWithRetry(async () => {
        const token = await this.ensureValidToken();
        return fetch(analyzeUrl, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(requestBody),
          signal,
        });
      });

      console.log(`[DEBUG] YouTube Analyze response status: ${response.status}`);

      if (!response.ok) {
        const errorText = await response.text().catch(() => 'No response body');
        console.error(`[DEBUG] YouTube Analyze error response:`, errorText);
        throw new Error(
          `YouTube analyze API returned status ${response.status}: ${response.statusText}. Response: ${errorText}`,
        );
      }

      const result = await response.json();

      // Check if the analysis was successful
      if (result.status !== 'success') {
        return {
          llmContent: `❌ **YouTube视频分析失败**\n\n状态: ${result.status}\n视频URL: ${params.video_url}`,
          returnDisplay: `YouTube analysis failed: ${result.status}`,
        };
      }

      // Extract data from the response
      const videoUrl = result.video_url || params.video_url;
      const transcriptLength = result.transcript_length || 0;
      const cognitions = result.cognitions || [];
      const rawTranscript = result.raw_transcript || '';
      const engineerSessionId = result.engineer_session_id || 'N/A';
      const conversationSessionId = result.conversation_session_id || 'N/A';

      // Save complete analysis to file (transcript + cognitions) in one operation
      let transcriptFileInfo = null;
      if (rawTranscript) {
        try {
          transcriptFileInfo = this.saveTranscriptToFile(rawTranscript, videoUrl, cognitions, transcriptLength);
        } catch (error) {
          console.warn(`Failed to save analysis to file: ${getErrorMessage(error)}`);
        }
      }

      // Format the response
      let responseText = `**✅ YouTube视频分析完成**\n\n`;
      responseText += `**视频URL**: ${videoUrl}\n`;
      responseText += `**分析状态**: ${result.status}\n`;
      responseText += `**转录长度**: ${transcriptLength} 字符\n`;
      responseText += `**认知数量**: ${cognitions.length}\n`;
      responseText += `**Engineer会话ID**: ${engineerSessionId}\n`;
      responseText += `**Conversation会话ID**: ${conversationSessionId}\n\n`;

      // Add transcript file information
      if (transcriptFileInfo) {
        responseText += `**📄 转录文件已保存**\n`;
        responseText += `**文件名**: ${transcriptFileInfo.fileName}\n`;
        responseText += `**保存路径**: ${transcriptFileInfo.filePath}\n\n`;
      }

      // Include full cognitions in the response (no preview truncation)
      if (cognitions.length > 0) {
        responseText += `**🧠 认知内容（全部）**:\n\n`;

        cognitions.forEach((cognition: any, index: number) => {
          const question = cognition.question_zh || cognition.question_en || cognition.question || 'N/A';
          const answer = cognition.answer_zh || cognition.answer_en || cognition.answer || 'N/A';

          responseText += `**认知 ${index + 1}**:\n`;
          responseText += `**问题**: ${question}\n`;
          responseText += `**答案**: ${answer}\n\n`;
        });
      } else {
        responseText += `**ℹ️ 未提取到认知内容**\n\n`;
      }

      // Add transcript preview if available (model-facing preview only)
      if (rawTranscript) {
        const transcriptPreview = rawTranscript.length > 500
          ? rawTranscript.substring(0, 500) + '...'
          : rawTranscript;
        responseText += `**📝 转录内容预览** (前500字符):\n\n${transcriptPreview}\n\n`;
      }

      responseText += `分析完成！完整的分析报告已保存到本地文件。\n\n`;
      responseText += `⚠️ **重要提示**：此工具已被标记为废弃，将在未来版本中移除。请使用 "SII Cognition Extract & Upload" 工具，它支持YouTube URL并提供增强功能，包括认知数据库存储。`;

      return {
        llmContent: responseText,
        returnDisplay: `YouTube analysis completed: ${cognitions.length} cognitions extracted [DEPRECATED - Use Enhanced Cognition Extract & Upload instead]`,
      };

    } catch (error: unknown) {
      const errorMessage = `Error during YouTube analysis: ${getErrorMessage(error)}`;
      console.error(errorMessage, error);
      return {
        llmContent: `❌ **YouTube视频分析失败**\n\n错误信息: ${errorMessage}`,
        returnDisplay: `Error analyzing YouTube video.`,
      };
    }
  }
}
