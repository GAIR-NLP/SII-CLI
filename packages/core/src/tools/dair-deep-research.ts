/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Type } from '@google/genai';
import fs from 'fs';
import path from 'path';
import { ApprovalMode, Config } from '../config/config.js';
import { getErrorMessage } from '../utils/errors.js';
import { GEMINI_DIR } from '../utils/paths.js';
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
 * Parameters for the DAIR Deep Research Tool.
 * Based on the Engineer Deep Research API specification from DEEP_RESEARCH_API.md
 */
export interface DAIRDeepResearchToolParams {
  /**
   * The research question to investigate thoroughly.
   * Required for 'start' action.
   */
  research_question?: string;

  /**
   * Language for the research output (zh for Chinese, en for English).
   * Default: zh
   */
  language?: 'zh' | 'en';

  /**
   * Research configuration options for auto_start.
   */
  research_params?: {
    web_search_enabled?: boolean;
    cognition_search_enabled?: boolean;
    max_iterations?: number;
  };

  /**
   * Action to perform on research sessions.
   * - start: Create and auto-start new research session
   * - health: Check service health
   * - history: Get session history with milestone organization
   * - phase_analysis: Analyze current execution phase
   * - extract_phase_info: Extract phase-specific information
   * - monitor: Monitor research progress with milestone tracking
   * - milestone_summary: Get quick milestone summary with content previews
   * - save_results: Save complete research results to local file (when research is completed)
   */
  action?: 'start' | 'health' | 'history' | 'phase_analysis' | 'extract_phase_info' | 'monitor' | 'milestone_summary' | 'save_results';

  /**
   * Session ID for operations that require an existing session.
   * Required for: history, phase_analysis, extract_phase_info
   */
  session_id?: string;

  /**
   * Target phase for extract_phase_info action.
   * Required when action is 'extract_phase_info'
   */
  target_phase?: 'planning' | 'web_search' | 'browsing' | 'writing' | 'completion' | 'session_end';

  /**
   * Limit for history retrieval (default: 100, max: 1000).
   */
  limit?: number;

  /**
   * Custom metadata for the research session.
   * Used when creating new sessions.
   */
  metadata?: {
    description?: string;
    created_by?: string;
    [key: string]: any;
  };
}

/**
 * Research session creation response based on new API specification.
 */
interface CreateResearchSessionResponse {
  session_id: string;
  conversation_session_id?: string;
  status: 'created';
  created_at: string;
  auto_started?: boolean;
  action?: string;
  action_result?: any;
}

/**
 * Health check response.
 */
interface HealthCheckResponse {
  status: 'healthy' | 'unhealthy';
  version: string;
  timestamp: string;
  dependencies: {
    conversation_manager: 'healthy' | 'unhealthy';
  };
  sessions_count: number;
}

/**
 * Research session history with milestone organization.
 */
interface ResearchHistory {
  session_id: string;
  total_count: number;
  organized_history: {
    milestones: Milestone[];
  };
  research_summary: {
    total_messages: number;
    total_queries: number;
    session_duration: number;
  };
}

/**
 * Milestone structure for tracking research progress.
 */
interface Milestone {
  content_type: 'plan' | 'web_search_results' | 'web_browsing_result' | 'writing_end' | 'research_completion' | 'session_end';
  content: any;
  timestamp: string;
  message_id: string;
  session_id: string;
}

/**
 * Phase analysis result.
 */
interface PhaseAnalysis {
  session_id: string;
  current_phase: 'initialization' | 'planning' | 'web_search' | 'browsing' | 'writing' | 'completion' | 'session_end';
  phase_progress: number;
  next_expected_phase: string;
  phase_details: {
    [phase: string]: {
      completed: boolean;
      timestamp: string | null;
      milestone_type: string;
    };
  };
  completion_estimate: {
    estimated_minutes: number;
    confidence: 'low' | 'medium' | 'high';
  };
  recommendations: string[];
}

/**
 * Phase-specific extracted information.
 */
interface PhaseInfo {
  session_id: string;
  target_phase: string;
  extracted_info: {
    search_queries?: string[];
    webpages?: any[];
    reports?: any[];
    milestone_details?: any;
  };
}

/**
 * Result from SII Deep Research Tool.
 */
export interface DAIRDeepResearchToolResult extends ToolResult {
  session_id?: string;
  status?: string;
  history?: ResearchHistory;
  phase_analysis?: PhaseAnalysis;
  phase_info?: PhaseInfo;
  milestones?: Milestone[];
}

/**
 * SII Deep Research Tool for conducting comprehensive research using the new Engineer Deep Research API.
 */
export class DAIRDeepResearchTool extends BaseTool<
  DAIRDeepResearchToolParams,
  DAIRDeepResearchToolResult
> {
  static Name: string = 'dair_deep_research';

  private dairClient: DAIRClient;

  constructor(private readonly config: Config) {
    super(
      DAIRDeepResearchTool.Name,
      'DAIR Deep Research',
      'Conducts comprehensive research using the Engineer Deep Research API. Features include: auto-start research sessions with milestone tracking, real-time phase analysis, session history with organized milestones, phase-specific information extraction, and service health monitoring. Supports both Chinese and English research outputs. Only available when authenticated with DAIR.',
      Icon.LightBulb,
      {
        type: Type.OBJECT,
        properties: {
          research_question: {
            type: Type.STRING,
            description: 'The research question to investigate thoroughly. Required for "start" action.',
          },
          language: {
            type: Type.STRING,
            description: 'Language for the research output (zh for Chinese, en for English). Default: zh.',
            enum: ['zh', 'en'],
          },
          research_params: {
            type: Type.OBJECT,
            description: 'Research configuration parameters for auto_start.',
            properties: {
              web_search_enabled: {
                type: Type.BOOLEAN,
                description: 'Enable web search during research. Default: true.',
              },
              cognition_search_enabled: {
                type: Type.BOOLEAN,
                description: 'Enable cognition database search. Default: true.',
              },
              max_iterations: {
                type: Type.NUMBER,
                description: 'Maximum number of research iterations. Default: 2.',
              },
            },
          },
          action: {
            type: Type.STRING,
            description: 'Action to perform: start (create and auto-start new research), health (check service health), history (get session history), phase_analysis (analyze current phase), extract_phase_info (extract phase-specific information), monitor (monitor research progress with milestone tracking), milestone_summary (get quick milestone summary with content previews), save_results (save complete research results to local file when research is completed).',
            enum: ['start', 'health', 'history', 'phase_analysis', 'extract_phase_info', 'monitor', 'milestone_summary', 'save_results'],
          },
          session_id: {
            type: Type.STRING,
            description: 'Session ID for operations that require an existing session. Required for: history, phase_analysis, extract_phase_info actions.',
          },
          target_phase: {
            type: Type.STRING,
            description: 'Target phase for extract_phase_info action. Required when action is "extract_phase_info".',
            enum: ['planning', 'web_search', 'browsing', 'writing', 'completion', 'session_end'],
          },
          limit: {
            type: Type.NUMBER,
            description: 'Limit for history retrieval (default: 100, max: 1000).',
          },
          metadata: {
            type: Type.OBJECT,
            description: 'Custom metadata for the research session. Used when creating new sessions.',
            properties: {
              description: {
                type: Type.STRING,
                description: 'Description of the research session.',
              },
              created_by: {
                type: Type.STRING,
                description: 'Creator of the research session.',
              },
            },
          },
        },
        required: [], // Dynamic validation based on action in validateToolParams
      },
      true, // isOutputMarkdown
    );

    this.dairClient = new DAIRClient(this.config);
  }

  /**
   * Validates the parameters for the DAIR Deep Research Tool.
   * @param params The parameters to validate
   * @returns An error message string if validation fails, null if valid
   */
  validateToolParams(params: DAIRDeepResearchToolParams): string | null {
    const errors = SchemaValidator.validate(this.schema.parameters, params);
    if (errors) {
      return errors;
    }

    const action = params.action || 'start';

    // Validate action-specific requirements based on API specification
    const sessionRequiredActions = ['history', 'phase_analysis', 'extract_phase_info', 'monitor', 'milestone_summary', 'save_results'];

    if (sessionRequiredActions.includes(action)) {
      if (!params.session_id || params.session_id.trim() === '') {
        return `The 'session_id' parameter is required for action '${action}'.`;
      }
    }

    if (action === 'start') {
      if (!params.research_question || params.research_question.trim() === '') {
        return "The 'research_question' parameter cannot be empty for start action.";
      }
    }

    if (action === 'extract_phase_info') {
      if (!params.target_phase) {
        return "The 'target_phase' parameter is required for extract_phase_info action.";
      }
      // Validate target_phase values according to API spec
      const validPhases = ['planning', 'web_search', 'browsing', 'writing', 'completion', 'session_end'];
      if (!validPhases.includes(params.target_phase)) {
        return `Invalid 'target_phase'. Must be one of: ${validPhases.join(', ')}.`;
      }
    }

    if (params.limit !== undefined) {
      if (params.limit < 1 || params.limit > 1000) {
        return "The 'limit' parameter must be between 1 and 1000.";
      }
    }

    // Validate language parameter
    if (params.language && !['zh', 'en'].includes(params.language)) {
      return "The 'language' parameter must be either 'zh' or 'en'.";
    }

    // Check DAIR credentials (not required for health check)
    if (action !== 'health') {
      const username = process.env.SII_DAIR_USERNAME;
      const password = process.env.SII_DAIR_PASSWORD;

      if (!username || !password) {
        return 'DAIR credentials not found. Please set SII_DAIR_USERNAME and SII_DAIR_PASSWORD environment variables.';
      }
    }

    return null;
  }

  getDescription(params: DAIRDeepResearchToolParams): string {
    const action = params.action || 'start';

    switch (action) {
      case 'start':
        const question = params.research_question || '[No question provided]';
        return `Starting SII deep research on: "${question}"`;
      case 'health':
        return `Checking DAIR Deep Research service health`;
      case 'history':
        return `Getting research session history: ${params.session_id}`;
      case 'phase_analysis':
        return `Analyzing research phase: ${params.session_id}`;
      case 'extract_phase_info':
        return `Extracting ${params.target_phase} phase info: ${params.session_id}`;
      case 'monitor':
        return `Monitoring research progress: ${params.session_id}`;
      case 'milestone_summary':
        return `Getting milestone summary: ${params.session_id}`;
      case 'save_results':
        return `Saving research results: ${params.session_id}`;
      default:
        return `SII deep research operation: ${action}`;
    }
  }

  /**
   * Handles the confirmation prompt for save_results action.
   */
  async shouldConfirmExecute(
    params: DAIRDeepResearchToolParams,
    abortSignal: AbortSignal,
  ): Promise<ToolCallConfirmationDetails | false> {
    // Only require confirmation for save_results action
    if (params.action !== 'save_results') {
      return false;
    }

    if (this.config.getApprovalMode() === ApprovalMode.AUTO_EDIT) {
      return false;
    }

    const validationError = this.validateToolParams(params);
    if (validationError) {
      return false;
    }

    try {
      // Get research info for confirmation
      const sessionId = params.session_id!;
      const phaseResult = await this.getPhaseAnalysis(sessionId, abortSignal);

      if (!phaseResult.phase_analysis) {
        return false;
      }

      // 为确认对话框获取研究问题，这里可以使用简化的方法
      const researchQuestion = await this.getResearchQuestionFromStartAction(sessionId, abortSignal) || 'Unknown Research';

      const safeFileName = this.generateSafeFileName(researchQuestion);
      const timestamp = new Date().toISOString().slice(0, 19).replace(/:/g, '-');
      const fileName = `${safeFileName}_DeepResearch_Report_${timestamp}.md`;

      const confirmationDetails: ToolInfoConfirmationDetails = {
        type: 'info',
        title: 'Confirm Save Research Report',
        prompt: `Save research report to local file?\n\nResearch Question: ${researchQuestion}\nFile Name: ${fileName}\nProgress: ${phaseResult.phase_analysis.phase_progress}%`,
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

  async execute(
    params: DAIRDeepResearchToolParams,
    signal: AbortSignal,
    updateOutput?: (output: string) => void,
  ): Promise<DAIRDeepResearchToolResult> {
    const validationError = this.validateToolParams(params);
    if (validationError) {
      return {
        llmContent: `Error: Invalid parameters provided. Reason: ${validationError}`,
        returnDisplay: validationError,
      };
    }

    try {
      const action = params.action || 'start';

      switch (action) {
        case 'start':
          return await this.createAndStartResearch(params, signal);
        case 'health':
          return await this.checkHealth(signal);
        case 'history':
          return await this.getSessionHistory(params.session_id!, params.limit, signal);
        case 'phase_analysis':
          return await this.getPhaseAnalysis(params.session_id!, signal);
        case 'extract_phase_info':
          return await this.extractPhaseInfo(params.session_id!, params.target_phase!, signal);
        case 'monitor':
          return await this.monitorResearchProgress(params.session_id!, signal, updateOutput);
        case 'milestone_summary':
          return await this.getMilestoneSummary(params.session_id!, signal);
        case 'save_results':
          return await this.saveResearchResults(params.session_id!, signal);
        default:
          throw new Error(`Unknown action: ${action}`);
      }
    } catch (error: unknown) {
      const errorMessage = `Error during SII deep research ${params.action || 'start'}: ${getErrorMessage(error)}`;
      console.error(errorMessage, error);
      return {
        llmContent: `Error: ${errorMessage}`,
        returnDisplay: `Error during SII deep research operation.`,
      };
    }
  }

  /**
   * 方案2：从Markdown报告标题提取研究问题（推荐方案）
   * 分析最终生成的Markdown格式报告内容，查找第一行的标题
   */
  private extractResearchQuestionFromMarkdownTitle(content: string): string | null {
    console.log(`[DEBUG] Attempting to extract research question from Markdown title`);

    try {
      // 移除可能的前缀（如 "content: "）
      let cleanContent = content.replace(/^content:\s*/i, '').trim();

      // 首先尝试建议：找到第一个 '#', 然后截取其后的部分，直到行尾
      const firstHash = cleanContent.indexOf('#');
      if (firstHash !== -1) {
        const afterHash = cleanContent.substring(firstHash + 1);
        const firstLine = afterHash.split('\n')[0].trim();
        if (firstLine) {
          // 限制标题长度，避免过短或过长
          if (firstLine.length >= 3 && firstLine.length <= 100) {
        console.log(`[DEBUG] Extracted title by first-# rule: "${firstLine}"`);
        return firstLine;
          }
          console.log(`[DEBUG] Title by first-# rule rejected due to length: ${firstLine.length}`);
        }
      }

      // 回退：匹配任意一级 Markdown 标题（取首个匹配）
      const titlePattern = /^#{1,6}\s*(.+)$/m;
      const match = cleanContent.match(titlePattern);
      if (match && match[1]) {
        const title = match[1].trim();
        if (title.length >= 3 && title.length <= 100) {
          console.log(`[DEBUG] Extracted title from Markdown fallback: "${title}"`);
          return title;
        }
        console.log(`[DEBUG] Fallback title rejected due to length: ${title.length}`);
      }
      console.log(`[DEBUG] No Markdown title found in content`);
    } catch (error) {
      console.log(`[DEBUG] Error extracting title from Markdown: ${getErrorMessage(error)}`);
    }

    return null;
  }

  /**
   * 方案1：从会话历史中查找最初的start action调用记录（回退方案）
   * 查找会话历史中的start action，提取其research_question参数
   */
  private async getResearchQuestionFromStartAction(sessionId: string, signal: AbortSignal): Promise<string | null> {
    console.log(`[DEBUG] Attempting to extract research question from start action in session history`);

    try {
      // 获取会话历史
      const historyResult = await this.getSessionHistory(sessionId, 100, signal);
      if (!historyResult.history) {
        console.log(`[DEBUG] No session history available`);
        return null;
      }

      const history = historyResult.history;

      // 查找包含start action信息的内容
      const historyContent = typeof historyResult.llmContent === 'string' ? historyResult.llmContent : '';

      // 尝试从历史内容中找到原始的研究问题
      const startPatterns = [
        /Starting SII deep research on[：:]?\s*["""]([^"""]+)["""]/i,
        /Starting.*?research.*?on[：:]?\s*["""]([^"""]+)["""]/i,
        /research_question[：:]?\s*["""]([^"""]+)["""]/i,
        /研究问题[：:]?\s*["""]([^"""]+)["""]/i,
      ];

      for (const pattern of startPatterns) {
        const match = historyContent.match(pattern);
        if (match && match[1]) {
          const question = match[1].trim();
          console.log(`[DEBUG] Found research question from start action: "${question}"`);
          return question;
        }
      }

      console.log(`[DEBUG] No start action research question found in history`);
    } catch (error) {
      console.log(`[DEBUG] Error getting research question from start action: ${getErrorMessage(error)}`);
    }

    return null;
  }

  /**
   * 智能提取研究问题：优先使用方案2（标题提取），回退到方案1（参数提取）
   */
  private async getSmartResearchQuestion(sessionId: string, completeReport: string, signal: AbortSignal): Promise<string> {
    console.log(`[DEBUG] Starting smart research question extraction`);

    // 方案2：优先从Markdown报告标题提取
    const titleQuestion = this.extractResearchQuestionFromMarkdownTitle(completeReport);
    if (titleQuestion) {
      console.log(`[DEBUG] Successfully extracted from Markdown title: "${titleQuestion}"`);
      return titleQuestion;
    }

    // 方案1：回退到从会话历史的start action提取
    const startActionQuestion = await this.getResearchQuestionFromStartAction(sessionId, signal);
    if (startActionQuestion) {
      console.log(`[DEBUG] Successfully extracted from start action: "${startActionQuestion}"`);
      return startActionQuestion;
    }

    // 最终回退：使用原有的内容提取逻辑
    const contentQuestion = this.extractResearchQuestionFromContent(completeReport);
    if (contentQuestion) {
      console.log(`[DEBUG] Fallback to content extraction: "${contentQuestion}"`);
      return contentQuestion;
    }

    console.log(`[DEBUG] All extraction methods failed, using default`);
    return 'Unknown_Research';
  }

  /**
   * @deprecated 使用 getSmartResearchQuestion 替代
   * Gets the original research question from session history.
   */
  private async getOriginalResearchQuestion(sessionId: string, signal: AbortSignal): Promise<string | null> {
    try {
      // Get session history to find the original research question
      const historyResult = await this.getSessionHistory(sessionId, 100, signal);
      if (!historyResult.history) {
        return null;
      }

      const history = historyResult.history;

      // Look for the original research question in milestones or messages
      if (history.organized_history?.milestones) {
        for (const milestone of history.organized_history.milestones) {
          if (milestone.content_type === 'plan' && milestone.content) {
            // Try to extract research question from plan content
            const planContent = typeof milestone.content === 'string' ? milestone.content : JSON.stringify(milestone.content);
            const extracted = this.extractResearchQuestionFromContent(planContent);
            if (extracted) {
              return extracted;
            }
          }
        }
      }

      // If not found in milestones, try to extract from the full history content
      const historyContent = typeof historyResult.llmContent === 'string' ? historyResult.llmContent : '';
      return this.extractResearchQuestionFromContent(historyContent);

    } catch (error) {
      console.log(`[DEBUG] Could not get original research question: ${getErrorMessage(error)}`);
      return null;
    }
  }

  /**
   * Generates a unique file path to avoid conflicts.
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
   * Saves complete research results to a local file when research is completed.
   * Includes user confirmation mechanism.
   */
  private async saveResearchResults(
    sessionId: string,
    signal: AbortSignal,
  ): Promise<DAIRDeepResearchToolResult> {
    console.log(`[DEBUG] Saving research results for session: ${sessionId}`);

    try {
      // First, check if research is completed
      const phaseResult = await this.getPhaseAnalysis(sessionId, signal);
      if (!phaseResult.phase_analysis) {
        throw new Error('Failed to get phase analysis');
      }

      const phaseAnalysis = phaseResult.phase_analysis;

      // Check if research is completed (100% or completion phase)
      if (phaseAnalysis.phase_progress < 100 && phaseAnalysis.current_phase !== 'completion' && phaseAnalysis.current_phase !== 'session_end') {
        return {
          llmContent: `❌ **研究尚未完成**\n\n当前进度: ${phaseAnalysis.phase_progress}%\n当前阶段: ${phaseAnalysis.current_phase}\n\n请等待研究完成后再保存结果。`,
          returnDisplay: `Research not completed yet (${phaseAnalysis.phase_progress}%)`,
          session_id: sessionId,
        };
      }

      // Get complete research results
      let completeReport = '';

      // Try to get writing phase results first
      try {
        const writingResult = await this.extractPhaseInfo(sessionId, 'writing', signal);
        const writingContent = typeof writingResult.llmContent === 'string' ? writingResult.llmContent : '';
        if (writingContent && writingContent.trim() !== '' && !writingContent.includes('暂无报告内容')) {
          completeReport = writingContent;
        }
      } catch (error) {
        console.log(`[DEBUG] Could not get writing phase content: ${getErrorMessage(error)}`);
      }

      // If no writing content, try completion phase
      if (!completeReport) {
        try {
          const completionResult = await this.extractPhaseInfo(sessionId, 'completion', signal);
          const completionContent = typeof completionResult.llmContent === 'string' ? completionResult.llmContent : '';
          if (completionContent && completionContent.trim() !== '') {
            completeReport = completionContent;
          }
        } catch (error) {
          console.log(`[DEBUG] Could not get completion phase content: ${getErrorMessage(error)}`);
        }
      }

      // If still no content, get session history
      if (!completeReport) {
        try {
          const historyResult = await this.getSessionHistory(sessionId, 100, signal);
          const historyContent = typeof historyResult.llmContent === 'string' ? historyResult.llmContent : '';
          if (historyContent && historyContent.trim() !== '') {
            completeReport = historyContent;
          }
        } catch (error) {
          console.log(`[DEBUG] Could not get session history: ${getErrorMessage(error)}`);
        }
      }

      if (!completeReport || completeReport.trim() === '') {
        return {
          llmContent: `❌ **无法获取研究结果**\n\n未能从任何阶段获取到有效的研究内容。请检查研究是否正确完成。`,
          returnDisplay: `No research content found for session ${sessionId}`,
          session_id: sessionId,
        };
      }

      // 使用智能提取方法获取研究问题（方案2优先，方案1回退）
      const researchQuestion = await this.getSmartResearchQuestion(sessionId, completeReport, signal);

      const safeFileName = this.generateSafeFileName(researchQuestion);
      const timestamp = new Date().toISOString().slice(0, 19).replace(/:/g, '-');
      const baseFileName = `${safeFileName}_DeepResearch_Report_${timestamp}`;

      // Create .sii/deep_research directory
      const targetDir = this.config.getTargetDir();
      const deepResearchDir = path.join(targetDir, GEMINI_DIR, 'deep_research');

      // Generate unique file path to avoid conflicts
      const filePath = this.generateUniqueFilePath(deepResearchDir, baseFileName, 'md');
      const fileName = path.basename(filePath);

      // Format the complete report with minimal changes to preserve original formatting
      const formattedReport = this.formatReportWithMetadata(completeReport, sessionId, researchQuestion);

      // Actually save the file directly (since we don't have user confirmation mechanism in this context)
      // Create directory if it doesn't exist
      if (!fs.existsSync(deepResearchDir)) {
        fs.mkdirSync(deepResearchDir, { recursive: true });
      }

      // Write the file
      fs.writeFileSync(filePath, formattedReport, 'utf8');

      return {
        llmContent: `**✅ 研究报告已保存**\n\n**会话ID**: ${sessionId}\n**研究问题**: ${researchQuestion}\n**文件名**: ${fileName}\n**保存路径**: ${filePath}\n\n**报告预览** (前500字符):\n${formattedReport.substring(0, 500)}${formattedReport.length > 500 ? '...' : ''}\n\n报告已成功保存到本地文件。`,
        returnDisplay: `Research report saved: ${fileName}`,
        session_id: sessionId,
      };

    } catch (error) {
      const errorMessage = `Failed to save research results: ${getErrorMessage(error)}`;
      console.error(`[DEBUG] ${errorMessage}`, error);
      return {
        llmContent: `❌ **保存研究结果失败**\n\n错误信息: ${errorMessage}`,
        returnDisplay: `Failed to save research results for session ${sessionId}`,
        session_id: sessionId,
      };
    }
  }

  /**
   * Generates a safe file name from research question.
   * Preserves Chinese characters and handles them properly.
   */
  private generateSafeFileName(researchQuestion: string): string {
    // First try to preserve Chinese characters
    let safeName = researchQuestion
      .replace(/[<>:"/\\|?*]/g, '') // Remove file system unsafe characters
      .replace(/\s+/g, '_') // Replace spaces with underscores
      .substring(0, 80) // Increase length limit for Chinese characters
      .replace(/_+$/, ''); // Remove trailing underscores

    // If the result is empty or too short, fall back to ASCII-only
    if (safeName.length < 3) {
      safeName = researchQuestion
        .replace(/[^\w\s-]/g, '') // Remove all non-ASCII characters
        .replace(/\s+/g, '_') // Replace spaces with underscores
        .substring(0, 50) // Limit length
        .replace(/_+$/, ''); // Remove trailing underscores
    }

    return safeName || 'Unknown_Research';
  }

  /**
   * Extracts research question from content with improved patterns.
   */
  private extractResearchQuestionFromContent(content: string): string | null {
    // Try to find research question in various formats, ordered by specificity
    const patterns = [
      // Look for the original start message pattern
      /Starting SII deep research on[：:]?\s*["""]([^"""]+)["""]/i,
      /Starting.*?research.*?on[：:]?\s*["""]([^"""]+)["""]/i,

      // Look for explicit research question labels
      /研究问题[：:]\s*(.+?)(?:\n|$)/i,
      /research question[：:]\s*(.+?)(?:\n|$)/i,
      /问题[：:]\s*(.+?)(?:\n|$)/i,

      // Look for plan content patterns
      /研究主题[：:]\s*(.+?)(?:\n|$)/i,
      /主题[：:]\s*(.+?)(?:\n|$)/i,
      /topic[：:]\s*(.+?)(?:\n|$)/i,

      // Look for title patterns
      /^#\s+(.+?)$/m,
      /^\*\*(.+?)\*\*$/m,
    ];

    for (const pattern of patterns) {
      const match = content.match(pattern);
      if (match && match[1]) {
        const extracted = match[1].trim();
        // Filter out obviously wrong matches
        if (extracted.length > 5 && extracted.length < 200 &&
            !extracted.includes('详情') &&
            !extracted.includes('结果') &&
            !extracted.includes('阶段') &&
            !extracted.includes('phase')) {
          return extracted;
        }
      }
    }

    return null;
  }

  /**
   * Formats the research report with minimal metadata, preserving original formatting.
   */
  private formatReportWithMetadata(content: string, sessionId: string, researchQuestion: string): string {
    const timestamp = new Date().toLocaleString();

    // Add minimal metadata header while preserving original content
    let report = `<!-- DAIR Deep Research Report -->\n`;
    report += `<!-- 研究问题: ${researchQuestion} -->\n`;
    report += `<!-- 会话ID: ${sessionId} -->\n`;
    report += `<!-- 生成时间: ${timestamp} -->\n\n`;

    // Add a simple header if the content doesn't already have one
    if (!content.trim().startsWith('#')) {
      report += `# ${researchQuestion}\n\n`;
      report += `> 生成时间: ${timestamp}  \n`;
      report += `> 会话ID: ${sessionId}\n\n`;
      report += `---\n\n`;
    }

    // Preserve the original content with minimal cleanup
    let cleanContent = content
      .replace(/\n{4,}/g, '\n\n\n') // Reduce excessive newlines but keep some spacing
      .trim();

    report += cleanContent;

    // Add footer only if content doesn't already end with metadata
    if (!cleanContent.includes('DAIR Deep Research') && !cleanContent.includes('自动生成')) {
      report += `\n\n---\n\n`;
      report += `*此报告由 Deep Research 工具自动生成*\n`;
    }

    return report;
  }

  /**
   * @deprecated Use formatReportWithMetadata instead
   * Formats the research report as proper Markdown.
   */
  private formatReportAsMarkdown(content: string, sessionId: string, researchQuestion: string): string {
    return this.formatReportWithMetadata(content, sessionId, researchQuestion);
  }

  /**
   * Gets a quick milestone summary with content previews for completed phases.
   * This is a lightweight alternative to the full monitor function.
   */
  private async getMilestoneSummary(
    sessionId: string,
    signal: AbortSignal,
  ): Promise<DAIRDeepResearchToolResult> {
    console.log(`[DEBUG] Getting milestone summary for session: ${sessionId}`);

    try {
      // Get current phase analysis
      const phaseResult = await this.getPhaseAnalysis(sessionId, signal);
      if (!phaseResult.phase_analysis) {
        throw new Error('Failed to get phase analysis');
      }

      // Get milestone history
      const historyResult = await this.getSessionHistory(sessionId, 50, signal);
      if (!historyResult.history) {
        throw new Error('Failed to get session history');
      }

      const phaseAnalysis = phaseResult.phase_analysis;
      const history = historyResult.history;
      const milestones = history.organized_history?.milestones || [];

      let summaryText = `**📊 研究进度快照**\n\n`;
      summaryText += `**会话ID**: ${sessionId}\n`;
      summaryText += `**当前阶段**: ${phaseAnalysis.current_phase}\n`;
      summaryText += `**整体进度**: ${phaseAnalysis.phase_progress}%\n`;
      summaryText += `**下一阶段**: ${phaseAnalysis.next_expected_phase}\n\n`;

      // Define phase order and mapping
      const phaseOrder = ['planning', 'web_search', 'browsing', 'writing', 'completion', 'session_end'];
      const milestoneTypeMap: { [key: string]: string } = {
        plan: 'planning',
        web_search_results: 'web_search',
        web_browsing_result: 'browsing',
        writing_end: 'writing',
        research_completion: 'completion',
        session_end: 'session_end',
      };

      // Get completed milestones
      const completedMilestones = new Set<string>();
      milestones.forEach(milestone => {
        const phaseType = milestoneTypeMap[milestone.content_type];
        if (phaseType) {
          completedMilestones.add(phaseType);
        }
      });

      summaryText += `**🎯 阶段完成状态**:\n`;
      for (const phase of phaseOrder) {
        const isCompleted = completedMilestones.has(phase);
        const icon = isCompleted ? '✅' : '⏳';
        const status = isCompleted ? '已完成' : '待开始';
        const phaseNames: { [key: string]: string } = {
          planning: '研究计划',
          web_search: '网页搜索',
          browsing: '网页浏览',
          writing: '报告写作',
          completion: '研究完成',
          session_end: '会话结束',
        };
        summaryText += `${icon} **${phaseNames[phase]}**: ${status}\n`;
      }

      // Add content previews for completed phases
      summaryText += `\n**📋 已完成阶段内容预览**:\n`;

      const completedPhases = phaseOrder.filter(phase => completedMilestones.has(phase));
      if (completedPhases.length === 0) {
        summaryText += `暂无已完成的阶段\n`;
      } else {
        for (const phase of completedPhases) {
          try {
            summaryText += `\n${'─'.repeat(40)}\n`;
            summaryText += `**${phase.toUpperCase()} 阶段详情**:\n`;

            // Get phase-specific content preview
            const phaseInfo = await this.extractPhaseInfo(sessionId, phase as any, signal);
            const content = typeof phaseInfo.llmContent === 'string' ? phaseInfo.llmContent : '';

            // Extract preview (first 200 characters)
            const preview = this.extractContentPreview(content, 200);
            summaryText += preview;

          } catch (error) {
            summaryText += `❌ 获取 ${phase} 阶段内容失败: ${getErrorMessage(error)}\n`;
          }
        }
      }

      // Add recommendations if available
      if (phaseAnalysis.recommendations && phaseAnalysis.recommendations.length > 0) {
        summaryText += `\n**💡 建议**:\n`;
        phaseAnalysis.recommendations.slice(0, 3).forEach((rec: string, index: number) => {
          summaryText += `${index + 1}. ${rec}\n`;
        });
      }

      return {
        llmContent: summaryText,
        returnDisplay: `Milestone summary: ${phaseAnalysis.current_phase} (${phaseAnalysis.phase_progress}%) - ${completedPhases.length} phases completed`,
        session_id: sessionId,
        status: phaseAnalysis.current_phase,
      };

    } catch (error) {
      const errorMessage = `Failed to get milestone summary: ${getErrorMessage(error)}`;
      console.error(`[DEBUG] ${errorMessage}`, error);
      return {
        llmContent: `❌ **获取里程碑摘要失败**\n\n错误信息: ${errorMessage}`,
        returnDisplay: `Failed to get milestone summary for session ${sessionId}`,
        session_id: sessionId,
      };
    }
  }

  /**
   * Extracts a content preview from formatted text.
   */
  private extractContentPreview(content: string, maxLength: number): string {
    // Remove markdown formatting for cleaner preview
    let preview = content
      .replace(/\*\*([^*]+)\*\*/g, '$1')  // Remove bold
      .replace(/\*([^*]+)\*/g, '$1')      // Remove italic
      .replace(/```[^`]*```/g, '[代码块]')  // Replace code blocks
      .replace(/#{1,6}\s+/g, '')          // Remove headers
      .replace(/\n+/g, ' ')               // Replace newlines with spaces
      .trim();

    if (preview.length > maxLength) {
      preview = preview.substring(0, maxLength) + '...';
    }

    return preview + '\n';
  }

  /**
   * Monitors research progress with milestone tracking (similar to test_engineer_auth.py).
   */
  private async monitorResearchProgress(
    sessionId: string,
    signal: AbortSignal,
    updateOutput?: (output: string) => void,
  ): Promise<DAIRDeepResearchToolResult> {
    console.log(`[DEBUG] Starting research progress monitoring for session: ${sessionId}`);

    // Define phases to monitor (based on test_engineer_auth.py)
    const phasesToMonitor = [
      { name: 'planning', milestone: 'plan', description: '研究计划制定' },
      { name: 'web_search', milestone: 'web_search_results', description: '网页搜索完成' },
      { name: 'browsing', milestone: 'web_browsing_result', description: '网页浏览完成' },
      { name: 'writing', milestone: 'writing_end', description: '报告写作完成' },
      { name: 'completion', milestone: 'research_completion', description: '研究完成' },
      { name: 'session_end', milestone: 'session_end', description: '会话结束' },
    ];

    const completedPhases = new Set<string>();
    const maxWaitTime = 600; // 10 minutes
    const startTime = Date.now();
    let monitoringResult = '';

    monitoringResult += `**🔄 研究进度监控开始**\n`;
    monitoringResult += `**会话ID**: ${sessionId}\n`;
    monitoringResult += `**监控间隔**: 5秒\n`;
    monitoringResult += `**最大等待时间**: ${maxWaitTime / 60}分钟\n\n`;

    while (Date.now() - startTime < maxWaitTime * 1000) {
      if (signal.aborted) {
        monitoringResult += `\n❌ 监控被用户中断\n`;
        break;
      }

      const elapsed = Math.round((Date.now() - startTime) / 1000);
      const currentTime = new Date().toLocaleTimeString();

      monitoringResult += `\n⏰ **监控检查** (${elapsed}s) - ${currentTime}\n`;
      monitoringResult += `${'─'.repeat(40)}\n`;

      if (updateOutput) {
        updateOutput(monitoringResult);
      }

      try {
        // Get current milestone history
        const historyResult = await this.getSessionHistory(sessionId, 100, signal);
        if (!historyResult.history) {
          monitoringResult += `❌ 获取里程碑历史失败，等待下次检查...\n`;
          await this.sleep(5000);
          continue;
        }

        // Get current phase analysis
        const phaseResult = await this.getPhaseAnalysis(sessionId, signal);
        if (!phaseResult.phase_analysis) {
          monitoringResult += `❌ 分析执行阶段失败，等待下次检查...\n`;
          await this.sleep(5000);
          continue;
        }

        // Check for new completed phases
        const newCompletions: Array<{ name: string; description: string }> = [];
        for (const phase of phasesToMonitor) {
          if (!completedPhases.has(phase.name)) {
            if (this.checkPhaseCompletion(historyResult.history, phase.milestone)) {
              completedPhases.add(phase.name);
              newCompletions.push({ name: phase.name, description: phase.description });
            }
          }
        }

        // Display new completions
        if (newCompletions.length > 0) {
          for (const completion of newCompletions) {
            monitoringResult += `\n🎉 **阶段完成**: ${completion.description} (${completion.name})\n`;

            // Extract and display phase content
            try {
              const phaseInfo = await this.extractPhaseInfo(sessionId, completion.name as any, signal);
              monitoringResult += `📋 **阶段内容**:\n${phaseInfo.llmContent}\n`;
            } catch (error) {
              monitoringResult += `❌ 提取阶段内容失败: ${getErrorMessage(error)}\n`;
            }

            // Check if this is the final phase
            if (completion.name === 'session_end') {
              monitoringResult += `\n🎊 **所有阶段已完成！研究流程结束**\n`;
              monitoringResult += `${'='.repeat(60)}\n`;
              return {
                llmContent: monitoringResult,
                returnDisplay: `Research monitoring completed for session ${sessionId}`,
                session_id: sessionId,
                status: 'completed',
              };
            }
          }
        }

        // Display current progress
        const progress = (completedPhases.size / phasesToMonitor.length) * 100;
        monitoringResult += `\n📊 **当前进度**: ${progress.toFixed(1)}% (${completedPhases.size}/${phasesToMonitor.length})\n`;

        // Display remaining phases
        const remainingPhases = phasesToMonitor
          .filter(phase => !completedPhases.has(phase.name))
          .map(phase => phase.description);

        if (remainingPhases.length > 0) {
          monitoringResult += `⏳ **等待阶段**: ${remainingPhases.join(', ')}\n`;
        }

        // Check if all phases are completed
        if (completedPhases.size === phasesToMonitor.length) {
          monitoringResult += `\n🎊 **所有阶段已完成！研究流程结束**\n`;
          monitoringResult += `${'='.repeat(60)}\n`;
          return {
            llmContent: monitoringResult,
            returnDisplay: `Research monitoring completed for session ${sessionId}`,
            session_id: sessionId,
            status: 'completed',
          };
        }

        if (updateOutput) {
          updateOutput(monitoringResult);
        }

        // Wait before next check
        monitoringResult += `\n⏳ 等待 5 秒后继续监控...\n`;
        await this.sleep(5000);

      } catch (error) {
        monitoringResult += `❌ 监控过程中发生错误: ${getErrorMessage(error)}\n`;
        await this.sleep(5000);
      }
    }

    monitoringResult += `\n⏰ **达到最大等待时间** (${maxWaitTime}s)，监控结束\n`;
    monitoringResult += `**已完成阶段**: ${completedPhases.size}/${phasesToMonitor.length}\n`;

    return {
      llmContent: monitoringResult,
      returnDisplay: `Research monitoring timeout for session ${sessionId}`,
      session_id: sessionId,
      status: 'timeout',
    };
  }

  /**
   * Helper method to check if a phase is completed based on milestone history.
   */
  private checkPhaseCompletion(history: ResearchHistory, milestoneType: string): boolean {
    const milestones = history.organized_history?.milestones || [];
    return milestones.some(milestone => milestone.content_type === milestoneType);
  }

  /**
   * Helper method to sleep for a specified duration.
   */
  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Creates and starts a new research session using the Engineer Deep Research API.
   */
  private async createAndStartResearch(
    params: DAIRDeepResearchToolParams,
    signal: AbortSignal,
  ): Promise<DAIRDeepResearchToolResult> {
    const createUrl = `${this.dairClient.getBaseUrl()}/engineer/deep-research/research-sessions`;

    const requestBody = {
      user_id: 'cli_user', // Will be replaced by backend with authenticated user
      metadata: {
        description: `SII Deep Research: ${params.research_question}`,
        created_by: 'sii-cli',
        ...params.metadata,
      },
      auto_start: true,
      research_params: {
        research_question: params.research_question,
        language: params.language || 'zh',
        max_iterations: params.research_params?.max_iterations || 2,
        web_search_enabled: params.research_params?.web_search_enabled ?? true,
        cognition_search_enabled: params.research_params?.cognition_search_enabled ?? true,
      },
    };

    // console.log(`[DEBUG] Creating research session with auto_start=true`);
    console.log(`[DEBUG] Request URL: ${createUrl}`);
    console.log(`[DEBUG] Request body:`, JSON.stringify(requestBody, null, 2));

    const response = await this.dairClient.makeRequestWithRetry(async () => {
      const token = await this.dairClient.ensureValidToken();
      return fetch(createUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(requestBody),
        signal,
      });
    });

    console.log(`[DEBUG] Create session response status: ${response.status}`);

    if (!response.ok) {
      const errorText = await response.text().catch(() => 'No response body');
      console.error(`[DEBUG] Create session error response:`, errorText);
      throw new Error(
        `Failed to create research session (${response.status}): ${response.statusText}. Response: ${errorText}`,
      );
    }

    const result = await response.json();

    return {
      llmContent: `Research session created and started successfully!\n\n**Session ID**: ${result.session_id}\n**Status**: ${result.status}\n**Auto Started**: ${result.auto_started || false}\n**Conversation Session ID**: ${result.conversation_session_id || 'N/A'}\n\nThe research is now running. You can check progress using 'phase_analysis' action or view history using 'history' action.`,
      returnDisplay: `Research session ${result.session_id} created and started`,
      session_id: result.session_id,
      status: result.status,
    };
  }

  /**
   * Checks the health of the DAIR Deep Research service.
   */
  private async checkHealth(signal: AbortSignal): Promise<DAIRDeepResearchToolResult> {
    const healthUrl = `${this.dairClient.getBaseUrl()}/engineer/deep-research/health`;

    console.log(`[DEBUG] Checking DAIR Deep Research service health`);

    const response = await fetch(healthUrl, {
      method: 'GET',
      signal,
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => 'No response body');
      throw new Error(
        `Failed to check service health (${response.status}): ${response.statusText}. Response: ${errorText}`,
      );
    }

    const healthData: HealthCheckResponse = await response.json();

    let healthText = `**DAIR Deep Research Service Health Check**\n\n`;
    healthText += `**Status**: ${healthData.status}\n`;
    healthText += `**Version**: ${healthData.version}\n`;
    healthText += `**Timestamp**: ${new Date(healthData.timestamp).toLocaleString()}\n`;
    healthText += `**Active Sessions**: ${healthData.sessions_count}\n\n`;

    healthText += `**Dependencies**:\n`;
    Object.entries(healthData.dependencies).forEach(([service, status]) => {
      const statusIcon = status === 'healthy' ? '✅' : '❌';
      healthText += `- ${service}: ${statusIcon} ${status}\n`;
    });

    return {
      llmContent: healthText,
      returnDisplay: `Service health: ${healthData.status}`,
      status: healthData.status,
    };
  }

  /**
   * Gets the history of a research session with milestone organization.
   */
  private async getSessionHistory(
    sessionId: string,
    limit?: number,
    signal?: AbortSignal,
  ): Promise<DAIRDeepResearchToolResult> {
    const historyUrl = `${this.dairClient.getBaseUrl()}/engineer/deep-research/research-sessions/${sessionId}/history`;
    const queryParams = new URLSearchParams();

    if (limit) {
      queryParams.append('limit', limit.toString());
    }

    const fullUrl = `${historyUrl}?${queryParams.toString()}`;
    console.log(`[DEBUG] Getting session history from: ${fullUrl}`);

    const response = await this.dairClient.makeRequestWithRetry(async () => {
      const token = await this.dairClient.ensureValidToken();
      return fetch(fullUrl, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        signal,
      });
    });

    console.log(`[DEBUG] Get history response status: ${response.status}`);

    if (!response.ok) {
      const errorText = await response.text().catch(() => 'No response body');
      console.error(`[DEBUG] Get history error response:`, errorText);
      throw new Error(
        `Failed to get session history (${response.status}): ${response.statusText}. Response: ${errorText}`,
      );
    }

    const history: ResearchHistory = await response.json();

    // Format the history for display
    let historyText = `**Research Session History**\n\n`;
    historyText += `**Session ID**: ${history.session_id}\n`;
    historyText += `**Total Messages**: ${history.research_summary.total_messages}\n`;
    historyText += `**Total Queries**: ${history.research_summary.total_queries}\n`;
    historyText += `**Session Duration**: ${Math.round(history.research_summary.session_duration / 60)} minutes\n\n`;

    if (history.organized_history.milestones.length > 0) {
      historyText += `**Milestones** (${history.organized_history.milestones.length}):\n\n`;

      history.organized_history.milestones.forEach((milestone, index) => {
        historyText += `${index + 1}. **${this.formatMilestoneType(milestone.content_type)}**\n`;
        historyText += `   Time: ${new Date(milestone.timestamp).toLocaleString()}\n`;
        historyText += `   Message ID: ${milestone.message_id}\n\n`;
      });
    } else {
      historyText += `No milestones recorded yet.\n`;
    }

    return {
      llmContent: historyText,
      returnDisplay: `Session history retrieved for ${sessionId}`,
      session_id: sessionId,
      history,
    };
  }

  /**
   * Formats milestone type for display.
   */
  private formatMilestoneType(contentType: string): string {
    const typeMap: { [key: string]: string } = {
      plan: 'Research Plan Generated',
      web_search_results: 'Web Search Completed',
      web_browsing_result: 'Web Browsing Completed',
      writing_end: 'Writing Phase Completed',
      research_completion: 'Research Completed',
      session_end: 'Session Ended',
    };

    return typeMap[contentType] || contentType;
  }

  /**
   * Gets phase analysis for a research session.
   */
  private async getPhaseAnalysis(
    sessionId: string,
    signal: AbortSignal,
  ): Promise<DAIRDeepResearchToolResult> {
    const analysisUrl = `${this.dairClient.getBaseUrl()}/engineer/deep-research/research-sessions/${sessionId}/phase-analysis`;
    console.log(`[DEBUG] Getting phase analysis from: ${analysisUrl}`);

    const response = await this.dairClient.makeRequestWithRetry(async () => {
      const token = await this.dairClient.ensureValidToken();
      return fetch(analysisUrl, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        signal,
      });
    });

    console.log(`[DEBUG] Get phase analysis response status: ${response.status}`);

    if (!response.ok) {
      const errorText = await response.text().catch(() => 'No response body');
      console.error(`[DEBUG] Get phase analysis error response:`, errorText);
      throw new Error(
        `Failed to get phase analysis (${response.status}): ${response.statusText}. Response: ${errorText}`,
      );
    }

    const analysis: PhaseAnalysis = await response.json();

    // Format the analysis for display
    let analysisText = `**Research Phase Analysis**\n\n`;
    analysisText += `**Session ID**: ${analysis.session_id}\n`;
    analysisText += `**Current Phase**: ${analysis.current_phase}\n`;
    analysisText += `**Progress**: ${analysis.phase_progress}%\n`;
    analysisText += `**Next Expected Phase**: ${analysis.next_expected_phase}\n\n`;

    analysisText += `**Phase Details**:\n`;
    Object.entries(analysis.phase_details).forEach(([phase, details]) => {
      const status = details.completed ? '[OK] Completed' : '[PENDING] Pending';
      const timestamp = details.timestamp ? new Date(details.timestamp).toLocaleString() : 'Not started';
      analysisText += `- **${phase}**: ${status} (${timestamp})\n`;
    });

    if (analysis.recommendations.length > 0) {
      analysisText += `\n**Recommendations**:\n`;
      analysis.recommendations.forEach((rec, index) => {
        analysisText += `${index + 1}. ${rec}\n`;
      });
    }

    return {
      llmContent: analysisText,
      returnDisplay: `Phase analysis for session ${sessionId}: ${analysis.current_phase} (${analysis.phase_progress}%)`,
      session_id: sessionId,
      status: analysis.current_phase,
      phase_analysis: analysis,
    };
  }

  /**
   * Extracts phase-specific information from a research session.
   */
  private async extractPhaseInfo(
    sessionId: string,
    targetPhase: string,
    signal: AbortSignal,
  ): Promise<DAIRDeepResearchToolResult> {
    const extractUrl = `${this.dairClient.getBaseUrl()}/engineer/deep-research/research-sessions/${sessionId}/extract-phase-info`;
    const queryParams = new URLSearchParams();
    queryParams.append('target_phase', targetPhase);

    const fullUrl = `${extractUrl}?${queryParams.toString()}`;
    console.log(`[DEBUG] Extracting phase info from: ${fullUrl}`);

    const response = await this.dairClient.makeRequestWithRetry(async () => {
      const token = await this.dairClient.ensureValidToken();
      return fetch(fullUrl, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        signal,
      });
    });

    console.log(`[DEBUG] Extract phase info response status: ${response.status}`);

    if (!response.ok) {
      const errorText = await response.text().catch(() => 'No response body');
      console.error(`[DEBUG] Extract phase info error response:`, errorText);
      throw new Error(
        `Failed to extract phase info (${response.status}): ${response.statusText}. Response: ${errorText}`,
      );
    }

    const phaseInfo: PhaseInfo = await response.json();

    // Format the phase info for display based on the phase type
    let infoText = `**Phase Information Extraction**\n\n`;
    infoText += `**Session ID**: ${phaseInfo.session_id}\n`;
    infoText += `**Target Phase**: ${phaseInfo.target_phase}\n\n`;

    const extractedInfo = phaseInfo.extracted_info;

    // Format content based on phase type (similar to test_engineer_auth.py)
    switch (targetPhase) {
      case 'planning':
        infoText += this.formatPlanningContent(extractedInfo);
        break;
      case 'web_search':
        infoText += this.formatWebSearchContent(extractedInfo);
        break;
      case 'browsing':
        infoText += this.formatBrowsingContent(extractedInfo);
        break;
      case 'writing':
        infoText += this.formatWritingContent(extractedInfo);
        break;
      case 'completion':
        infoText += this.formatCompletionContent(extractedInfo);
        break;
      case 'session_end':
        infoText += this.formatSessionEndContent(extractedInfo);
        break;
      default:
        infoText += `**Unknown Phase**: ${targetPhase}\n`;
        infoText += `**Raw Data**:\n\`\`\`json\n${JSON.stringify(extractedInfo, null, 2)}\n\`\`\`\n`;
    }

    return {
      llmContent: infoText,
      returnDisplay: `Phase info extracted for ${targetPhase} in session ${sessionId}`,
      session_id: sessionId,
      phase_info: phaseInfo,
    };
  }

  /**
   * Format planning phase content for display.
   */
  private formatPlanningContent(extractedInfo: any): string {
    let content = `**📋 研究计划详情**:\n`;

    const milestoneDetails = extractedInfo.milestone_details || {};
    if (milestoneDetails.plan_content) {
      const planContent = milestoneDetails.plan_content;
      if (typeof planContent === 'object') {
        content += `\`\`\`json\n${JSON.stringify(planContent, null, 2)}\n\`\`\`\n`;
      } else {
        content += `${planContent}\n`;
      }
    } else {
      content += `暂无计划内容\n`;
    }

    return content;
  }

  /**
   * Format web search phase content for display.
   */
  private formatWebSearchContent(extractedInfo: any): string {
    let content = `**🔍 网页搜索结果**:\n`;

    const milestoneDetails = extractedInfo.milestone_details || {};
    if (milestoneDetails.sources_count) {
      content += `搜索到的来源数量: ${milestoneDetails.sources_count}\n`;
    }

    if (extractedInfo.search_queries && extractedInfo.search_queries.length > 0) {
      content += `\n**搜索查询** (${extractedInfo.search_queries.length}):\n`;
      extractedInfo.search_queries.forEach((query: string, index: number) => {
        content += `${index + 1}. ${query}\n`;
      });
    } else {
      content += `暂无搜索结果\n`;
    }

    return content;
  }

  /**
   * Format browsing phase content for display.
   */
  private formatBrowsingContent(extractedInfo: any): string {
    const webpages = extractedInfo.webpages || [];
    let content = `**🌐 网页浏览结果** (${webpages.length} 个网页):\n`;

    if (webpages.length > 0) {
      webpages.forEach((webpage: any, index: number) => {
        content += `${index + 1}. **标题**: ${webpage.title || 'N/A'}\n`;
        content += `   **URL**: ${webpage.url || 'N/A'}\n`;

        const usefulInfo = webpage.useful_info || [];
        if (usefulInfo.length > 0) {
          content += `   **有用信息** (${usefulInfo.length} 条):\n`;
          usefulInfo.slice(0, 3).forEach((info: any, j: number) => {
            const infoStr = typeof info === 'string' ? info : JSON.stringify(info);
            const truncated = infoStr.length > 100 ? infoStr.substring(0, 100) + '...' : infoStr;
            content += `     ${j + 1}. ${truncated}\n`;
          });
          if (usefulInfo.length > 3) {
            content += `     ... 还有 ${usefulInfo.length - 3} 条信息\n`;
          }
        }
        content += '\n';
      });
    } else {
      content += `暂无浏览结果\n`;
    }

    return content;
  }

  /**
   * Format writing phase content for display.
   */
  private formatWritingContent(extractedInfo: any): string {
    const reports = extractedInfo.reports || [];
    let content = `**📝 报告写作结果** (${reports.length} 个报告):\n`;

    if (reports.length > 0) {
      reports.forEach((report: any, index: number) => {
        const reportContent = report.content || {};
        content += `${index + 1}. **报告内容**:\n\n`;

        if (typeof reportContent === 'object') {
          // 显示所有字段，不截断内容
          Object.entries(reportContent).forEach(([key, value]) => {
            const valueStr = typeof value === 'string' ? value : JSON.stringify(value);
            content += `${valueStr}\n`;
          });
        } else {
          content += `${reportContent}\n`;
        }

        if (report.timestamp) {
          content += `\n\n**时间戳**: ${new Date(report.timestamp).toLocaleString()}\n`;
        }
        content += '\n';
      });
    } else {
      content += `暂无报告内容\n`;
    }

    return content;
  }

  /**
   * Format completion phase content for display.
   */
  private formatCompletionContent(extractedInfo: any): string {
    let content = `**🎯 研究完成详情**:\n`;

    const milestoneDetails = extractedInfo.milestone_details || {};
    if (milestoneDetails.status) {
      content += `状态: ${milestoneDetails.status}\n`;
    }
    if (milestoneDetails.iteration_count) {
      content += `迭代次数: ${milestoneDetails.iteration_count}\n`;
    }
    if (milestoneDetails.total_time) {
      content += `总耗时: ${milestoneDetails.total_time}\n`;
    }

    // Display any additional completion data
    if (Object.keys(milestoneDetails).length > 0) {
      content += `\n**详细信息**:\n\`\`\`json\n${JSON.stringify(milestoneDetails, null, 2)}\n\`\`\`\n`;
    }

    return content;
  }

  /**
   * Format session end content for display.
   */
  private formatSessionEndContent(extractedInfo: any): string {
    let content = `**🏁 会话结束详情**:\n`;

    const milestoneDetails = extractedInfo.milestone_details || {};
    if (milestoneDetails.status) {
      content += `状态: ${milestoneDetails.status}\n`;
    }
    if (milestoneDetails.reason) {
      content += `结束原因: ${milestoneDetails.reason}\n`;
    }
    if (milestoneDetails.completion_type) {
      content += `完成类型: ${milestoneDetails.completion_type}\n`;
    }

    // Display any additional session end data
    if (Object.keys(milestoneDetails).length > 0) {
      content += `\n**详细信息**:\n\`\`\`json\n${JSON.stringify(milestoneDetails, null, 2)}\n\`\`\`\n`;
    }

    return content;
  }
}
