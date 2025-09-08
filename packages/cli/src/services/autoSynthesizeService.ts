/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Config, conversationLogger, siiDataUploader } from '@gair/sii-cli-core';
import { existsSync } from 'fs';
import * as fs from 'fs/promises';
import * as path from 'path';
import { runNonInteractive } from '../nonInteractiveCli.js';

// 重试配置接口
interface RetryConfig {
  maxAttempts: number;
  initialDelayMs: number;
  maxDelayMs: number;
  backoffMultiplier: number;
}

// Judge配置接口
interface JudgeConfig {
  model: string;
  temperature: number;
  systemInstruction: string;
  authType: string;
  apiKey?: string;
}

// Judge配置构建器
class JudgeConfigBuilder {
  /**
   * 从主配置创建Judge专用配置
   */
  static async createFromMainConfig(mainConfig: Config, judgeOptions: {
    model?: string;
    temperature?: number;
    systemPromptPath?: string;
  }): Promise<JudgeConfig> {
    const contentGeneratorConfig = mainConfig.getContentGeneratorConfig();

    return {
      model: judgeOptions.model || mainConfig.getModel(),
      temperature: judgeOptions.temperature ?? 0.1, // 默认0.1确保一致性
      systemInstruction: await this.loadJudgeSystemInstruction(judgeOptions.systemPromptPath),
      authType: contentGeneratorConfig?.authType || 'sii',
      apiKey: contentGeneratorConfig?.apiKey
    };
  }

  /**
   * 加载Judge系统指令
   */
  private static async loadJudgeSystemInstruction(customPromptPath?: string): Promise<string> {
    if (customPromptPath && existsSync(customPromptPath)) {
      try {
        const customPrompt = await fs.readFile(customPromptPath, 'utf-8');
        console.log(`📋 Using custom Judge system prompt from: ${customPromptPath}`);
        return customPrompt.trim();
      } catch (error) {
        console.warn(`⚠️  Failed to load custom Judge prompt from ${customPromptPath}, using default`);
      }
    }

    // 默认Judge系统指令
    return `You are an expert code reviewer specialized in evaluating AI-generated code changes.

CRITICAL CONSTRAINTS:
- You have NO access to conversation history or context
- You can ONLY see: original patches, AI-generated diff, and user query
- You must evaluate PURELY on technical merit and requirements compliance
- You cannot call any tools or functions
- Output ONLY in the specified JSON format

EVALUATION FOCUS:
1. **Functional Correctness**: Does the AI implementation achieve the same result as the original patch?
2. **Requirement Compliance**: Does it fulfill all explicit and implicit requirements from the user query?
3. **Code Quality**: Are there syntax errors, runtime bugs, or logical issues?
4. **Integration Safety**: Will this code work correctly with the existing codebase?

OUTPUT FORMAT:
You must respond with ONLY a JSON object in this exact format:
{
  "critical_errors": [
    {
      "id": 1,
      "type": "Critical Runtime Bug | Requirement Violation | API Contract Issue | Syntax Error",
      "title": "Brief error title",
      "description": "Clear explanation of what's wrong and why it matters",
      "location": {
        "file": "path/to/file",
        "line": "line number or method name",
        "code_snippet": "relevant code that has the issue"
      },
      "impact": "How this affects functionality or requirements",
      "fix_suggestion": "Brief description of how to correct it"
    }
  ]
}

If no critical errors are found, return: {"critical_errors": []}

Be objective, thorough, and consistent. Different implementations can be functionally equivalent.`;
  }
}

/**
 * 完全隔离的Judge客户端
 * 每次评估都创建全新的GeminiClient实例，确保无历史污染
 */
class IsolatedJudgeClient {
  private judgeConfig: JudgeConfig;
  private geminiClient: any = null; // 使用any类型避免导入复杂度

  constructor(judgeConfig: JudgeConfig) {
    this.judgeConfig = judgeConfig;
  }

  /**
   * 初始化完全独立的Judge客户端
   */
  async initialize(mainConfig: Config): Promise<void> {
    try {
      // 创建Judge专用的配置副本
      const judgeSpecificConfig = await this.createIsolatedConfig(mainConfig);

      // 获取GeminiClient类但创建全新实例
      const geminiClient = judgeSpecificConfig.getGeminiClient();
      if (!geminiClient) {
        throw new Error('Failed to create isolated Judge GeminiClient');
      }

      this.geminiClient = geminiClient;
      console.log(`🏛️  Initialized isolated Judge client (model: ${this.judgeConfig.model}, temp: ${this.judgeConfig.temperature})`);
    } catch (error) {
      console.error('❌ Failed to initialize isolated Judge client:', error);
      throw error;
    }
  }

  /**
   * 创建完全隔离的配置
   */
  private async createIsolatedConfig(mainConfig: Config): Promise<Config> {
    // 创建配置的深度副本，但修改关键参数
    const isolatedConfig = Object.create(Object.getPrototypeOf(mainConfig));
    Object.assign(isolatedConfig, mainConfig);

    // 覆盖关键配置以确保隔离
    isolatedConfig.getModel = () => this.judgeConfig.model;
    isolatedConfig.getSystemInstruction = () => this.judgeConfig.systemInstruction;
    isolatedConfig.getTemperature = () => this.judgeConfig.temperature;

    // 确保无工具注册
    isolatedConfig.getToolRegistry = async () => {
      return {
        getFunctionDeclarations: () => [], // 空工具列表
        hasFunction: () => false,
        getFunction: () => null
      };
    };

    return isolatedConfig;
  }

  /**
   * 创建完全独立的Chat实例（核心隔离机制）
   * 绕过GeminiClient.getChat()的单例模式，创建全新的GeminiChat实例
   */
  private async createFreshChat(): Promise<any> {
    // 获取ContentGenerator（复用认证配置，但创建独立chat实例）
    const contentGenerator = this.geminiClient.getContentGenerator();
    if (!contentGenerator) {
      throw new Error('Failed to get ContentGenerator from isolated GeminiClient');
    }

    // 动态导入GeminiChat类
    const { GeminiChat } = await import('@gair/sii-cli-core');

    // 创建全新的GeminiChat实例，关键是history=[]！
    const freshChat = new GeminiChat(
      this.geminiClient.config || this.geminiClient, // 配置对象
      contentGenerator,
      {
        systemInstruction: this.judgeConfig.systemInstruction,
        temperature: this.judgeConfig.temperature,
        maxOutputTokens: 4000,
        tools: [] // 确保无工具
      },
      [] // 空历史！这是隔离的核心
    );

    console.log(`🔄 Created fresh Judge chat instance (history length: ${freshChat.getHistory().length})`);
    return freshChat;
  }

  /**
   * 执行Judge评估（完全隔离）
   */
  async evaluate(judgePrompt: string, promptId?: string): Promise<JudgeResult> {
    if (!this.geminiClient) {
      throw new Error('Judge client not initialized. Call initialize() first.');
    }

    try {
      // 关键修复：使用createFreshChat而不是getChat()！
      const judgeChat = await this.createFreshChat();

      // 验证隔离状态
      const historyLength = judgeChat.getHistory().length;
      if (historyLength > 0) {
        throw new Error(`Judge isolation failed! Fresh chat has ${historyLength} history items`);
      }

      console.log(`🏛️  Judge evaluation starting with clean history (verified: ${historyLength} items)`);

      // 发送Judge请求（确保配置隔离）
      const response = await judgeChat.sendMessage({
        message: [{ text: judgePrompt }],
        config: {
          temperature: this.judgeConfig.temperature,
          systemInstruction: this.judgeConfig.systemInstruction,
          tools: [], // 明确无工具
          maxOutputTokens: 4000
        }
      }, promptId || `judge-isolated-evaluation-${Date.now()}`);

      console.log(`⚖️  Judge evaluation completed (isolated session, final history: ${judgeChat.getHistory().length} items)`);

      // 立即清理Judge会话历史（额外保险）
      judgeChat.clearHistory();

      return this.parseJudgeResponse(response);

    } catch (error) {
      console.error('❌ Judge evaluation failed:', error);
      throw new Error(`Judge evaluation error: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * 销毁Judge客户端资源
   */
  async destroy(): Promise<void> {
    try {
      if (this.geminiClient && typeof this.geminiClient.destroy === 'function') {
        await this.geminiClient.destroy();
      }
      this.geminiClient = null;
      console.log(`🗑️  Isolated Judge client destroyed`);
    } catch (error) {
      console.warn('⚠️  Warning during Judge client cleanup:', error);
    }
  }

  /**
   * 解析Judge API响应
   */
  private parseJudgeResponse(response: any): JudgeResult {
    try {
      // 尝试从响应中提取文本内容
      let responseText = '';

      if (typeof response === 'string') {
        responseText = response;
      } else if (response && response.candidates && response.candidates[0]) {
        const candidate = response.candidates[0];
        if (candidate.content && candidate.content.parts) {
          responseText = candidate.content.parts
            .filter((part: any) => part.text)
            .map((part: any) => part.text)
            .join('');
        }
      }

      // 尝试解析JSON响应
      const jsonMatch = responseText.match(/```json\s*([\s\S]*?)\s*```/);
      if (jsonMatch) {
        const jsonStr = jsonMatch[1];
        const parsed = JSON.parse(jsonStr);

        // 验证响应格式
        if (parsed.critical_errors && Array.isArray(parsed.critical_errors)) {
          return parsed as JudgeResult;
        }
      }

      // 如果无法解析，尝试直接解析整个响应
      const directParsed = JSON.parse(responseText);
      if (directParsed.critical_errors && Array.isArray(directParsed.critical_errors)) {
        return directParsed as JudgeResult;
      }

      throw new Error('Invalid Judge response format - missing critical_errors array');

    } catch (error) {
      console.error('❌ Failed to parse Judge response:', error);
      console.error('Raw response preview:', String(response).substring(0, 300));

      // 返回解析错误作为critical error
      return {
        critical_errors: [{
          id: 1,
          type: 'Judge Response Parse Error',
          title: 'Failed to parse Judge evaluation response',
          description: `Judge API returned malformed response: ${error instanceof Error ? error.message : String(error)}`,
          location: {
            file: 'judge-api-response',
            line: 'parse-error',
            code_snippet: String(response).substring(0, 200) + '...'
          },
          impact: 'Cannot determine code quality, manual review required',
          fix_suggestion: 'Check Judge API response format and system prompt'
        }]
      };
    }
  }
}

// 默认重试配置
const DEFAULT_RETRY_CONFIG: RetryConfig = {
  maxAttempts: 3,
  initialDelayMs: 1000,
  maxDelayMs: 10000,
  backoffMultiplier: 2,
};

// PR数据类型定义（基于用户提供的JSON格式）
export interface PRData {
  test_query: string;
  repo_id: string;
  pr_id: string;
  task_category: string;
  modified_files: string[];
  related_files: string[];
  reasoning: string;
  repo_url: string;
  patch: Array<{
    path: string;
    patch: string;
  }>;
  head_sha: string;
  base_sha: string;
}

// Judge评估结果类型
export interface JudgeResult {
  critical_errors: Array<{
    id: number;
    type: string;
    title: string;
    description: string;
    location: {
      file: string;
      line: string;
      code_snippet: string;
    };
    impact: string;
    fix_suggestion: string;
  }>;
}

// 合成结果类型
// 合成状态枚举
export enum SynthesisStatus {
  SUCCESS = 'SUCCESS',
  FAILED = 'FAILED',
  TIMEOUT_GIT = 'TIMEOUT_GIT',
  TIMEOUT_EXEC = 'TIMEOUT_EXEC'
}

export interface SynthesisResult {
  success: boolean;
  turns: number;
  trajectoryId: string;
  prData: PRData;
  finalDiff?: string;
  errorMessage?: string;
  judgeResults?: JudgeResult[];
  timeout?: boolean; // 是否因超时而终止
  gitTimeout?: boolean; // 是否因Git操作超时而终止

  // 新增：详细状态信息用于轨迹文件命名
  status: SynthesisStatus;
  completedTurns: number; // 实际完成的轮次（区别于期望轮次）
  timeoutType?: 'git' | 'execution'; // 超时类型
  failureReason?: string; // 失败原因
}

// 批量处理项报告
type BatchItemStatus = 'SUCCESS' | 'FAILED' | 'SKIPPED';
export interface BatchItemReport {
  file: string;
  status: BatchItemStatus;
  startTime: string;
  endTime: string;
  durationMs: number;
  error?: {
    type: string;
    message: string;
  };
  synthesis?: {
    trajectoryId: string;
    turns: number;
    status: SynthesisStatus;
    completedTurns: number;
    failureReason?: string;
  };
}

export interface BatchReport {
  directory: string;
  totalFiles: number;
  startedAt: string;
  endedAt: string;
  durationMs: number;
  summary: {
    success: number;
    failed: number;
    skipped: number;
    successRate: number; // 0-1
  };
  errorBreakdown: Record<string, number>;
  timeStats: {
    minMs: number;
    maxMs: number;
    avgMs: number;
  };
  items: BatchItemReport[];
  reportFile?: string;
}


/**
 * 自动数据合成服务
 * 负责完整的PR数据自动合成流程
 */
export class AutoSynthesizeService {
  private config: Config;
  private workspaceDir: string; // repo存储目录：仅用于下载repo
  private trajectoryBaseDir: string; // 轨迹基础目录：用户启动sii的目录
  private maxTurns: number;
  private gitTimeoutMinutes: number;
  private executionTimeoutMinutes: number;
  private judgeApiClient: JudgeApiClient;
  private judgeConfig: JudgeConfig | null = null;

  constructor(
    config: Config,
    workspaceDir: string,
    maxTurns: number = 3,
    gitTimeoutMinutes: number = 30,
    executionTimeoutMinutes: number = 30,
    trajectoryBaseDir?: string, // 新增：用户启动目录
    judgeApiClient?: JudgeApiClient,
    judgeOptions?: {
      model?: string;
      temperature?: number;
      systemPromptPath?: string;
    }
  ) {
    this.config = config;
    this.workspaceDir = workspaceDir;
    this.trajectoryBaseDir = trajectoryBaseDir || process.cwd(); // 默认使用当前目录
    this.maxTurns = maxTurns;
    this.gitTimeoutMinutes = gitTimeoutMinutes;
    this.executionTimeoutMinutes = executionTimeoutMinutes;
    this.judgeApiClient = judgeApiClient || new JudgeApiClient(config, {
      model: judgeOptions?.model,
      temperature: judgeOptions?.temperature,
      systemInstruction: undefined // 这里会在异步初始化时设置
    });

    // 异步初始化Judge配置
    this.initializeJudgeConfig(judgeOptions);
  }

  /**
   * 初始化Judge配置
   */
  private async initializeJudgeConfig(judgeOptions?: {
    model?: string;
    temperature?: number;
    systemPromptPath?: string;
  }): Promise<void> {
    try {
      this.judgeConfig = await JudgeConfigBuilder.createFromMainConfig(this.config, judgeOptions || {});

      // 更新JudgeApiClient的配置
      if (this.judgeApiClient) {
        (this.judgeApiClient as any).judgeOptions = {
          model: this.judgeConfig.model,
          temperature: this.judgeConfig.temperature,
          systemInstruction: this.judgeConfig.systemInstruction
        };
      }

      console.log(`🏛️  Judge configuration initialized: model=${this.judgeConfig.model}, temp=${this.judgeConfig.temperature}`);
    } catch (error) {
      console.error('❌ Failed to initialize Judge configuration:', error);
      throw error;
    }
  }

  /**
   * 处理单个PR数据文件
   */
  async processPRData(jsonPath: string): Promise<SynthesisResult> {
    console.log(`📋 Starting synthesis for: ${jsonPath}`);

    try {
      // 1. 加载并验证PR数据
      const prData = await this.loadAndValidatePRData(jsonPath);

      // 2. 设置仓库工作空间（带Git超时控制）
      const gitResult = await this.setupRepoWorkspaceWithTimeout(prData);
      if (gitResult.gitTimeout) {
        console.error(`⏰ Git operations timed out after ${this.gitTimeoutMinutes} minutes`);
        const gitTimeoutResult = {
          success: false,
          turns: 0,
          trajectoryId: `git-timeout-${Date.now()}`,
          prData,
          errorMessage: gitResult.errorMessage,
          gitTimeout: true,
          status: SynthesisStatus.TIMEOUT_GIT,
          completedTurns: 0,
          timeoutType: 'git' as const,
          failureReason: `Git operations timed out after ${this.gitTimeoutMinutes} minutes`,
        };

        // Git超时时创建一个简单的日志记录（无轨迹session）
        await this.createGitTimeoutLogFile(gitTimeoutResult);

        return gitTimeoutResult;
      }

      if (!gitResult.workspacePath || !gitResult.workspaceId) {
        throw new Error('Failed to setup repository workspace');
      }

      // 3. 初始化轨迹记录
      const trajectorySession = await this.initializeTrajectorySession(
        prData,
        gitResult.workspacePath,
        gitResult.workspaceId
      );

      // 4. 执行合成循环（带执行超时控制）
      const executionResult = await this.executeSynthesisLoopWithTimeout(
        prData,
        gitResult.workspacePath,
        trajectorySession
      );

      if (executionResult.timeout) {
        console.error(`⏰ Model execution timed out after ${this.executionTimeoutMinutes} minutes`);
        const timeoutResult = {
          success: false,
          turns: 0,
          trajectoryId: trajectorySession.id,
          prData,
          errorMessage: executionResult.errorMessage,
          timeout: true,
          status: SynthesisStatus.TIMEOUT_EXEC,
          completedTurns: 0,
          timeoutType: 'execution' as const,
          failureReason: `Execution timed out after ${this.executionTimeoutMinutes} minutes`,
        };

        // 结束会话创建轨迹文件
        trajectorySession.conversationLogger.endSession();

        // 重命名轨迹文件为超时状态
        await this.renameTrajectoryFileWithFinalState(trajectorySession, timeoutResult);

        return timeoutResult;
      }

      if (!executionResult.result) {
        throw new Error(executionResult.errorMessage || 'Unknown execution error');
      }

      const synthesisResult = executionResult.result;

      // 5. 上传轨迹（这会调用endSession创建文件）
      await this.uploadTrajectory(trajectorySession, synthesisResult);

      // 6. 重命名轨迹文件为状态化名称（在文件创建后）
      await this.renameTrajectoryFileWithFinalState(trajectorySession, synthesisResult);

      // 7. 清理工作空间
      // await this.cleanupWorkspace(gitResult.workspacePath);
      console.log(`🚧 [${gitResult.workspaceId}] Workspace cleanup skipped for debugging: ${gitResult.workspacePath}`);

      console.log(`✅ [${gitResult.workspaceId}] Synthesis completed: ${synthesisResult.success ? 'SUCCESS' : 'FAILED'} (${synthesisResult.turns} turns)`);

      return synthesisResult;

    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.error(`❌ Synthesis failed for ${jsonPath}: ${errorMessage}`);

      return {
        success: false,
        turns: 0,
        trajectoryId: `synthesis-error-${Date.now()}`,
        prData: {} as PRData,
        errorMessage,
        status: SynthesisStatus.FAILED,
        completedTurns: 0,
        failureReason: errorMessage,
      };
    }
  }

  /**
   * 批量处理目录下的所有JSON文件
   */
  async processBatch(directoryPath: string): Promise<SynthesisResult[]> {
    console.log(`📁 Starting batch synthesis for directory: ${directoryPath}`);

    const batchStart = Date.now();
    const items: BatchItemReport[] = [];

    try {
      // 获取目录下所有JSON文件
      const jsonFiles = await this.findJsonFiles(directoryPath);
      console.log(`🔍 Found ${jsonFiles.length} JSON files to process`);

      const results: SynthesisResult[] = [];

      // 逐个处理文件（避免并发Git操作冲突）
      for (const jsonFile of jsonFiles) {
        const start = Date.now();
        try {
          const result = await this.processPRData(jsonFile);
          results.push(result);

          const end = Date.now();
          const isSuccess = !!result.success;
          const isSkipped = !result.prData || !result.prData.repo_id; // 基于早期校验失败的启发式
          const status: BatchItemStatus = isSuccess ? 'SUCCESS' : (isSkipped ? 'SKIPPED' : 'FAILED');

          let errorType = 'none';
          let errorMessage = '';
          if (!isSuccess) {
            const msg = result.errorMessage || result.failureReason || 'Unknown error';
            errorType = this.classifyError(msg);
            errorMessage = msg;
          }

          items.push({
            file: jsonFile,
            status,
            startTime: new Date(start).toISOString(),
            endTime: new Date(end).toISOString(),
            durationMs: end - start,
            error: !isSuccess ? { type: errorType, message: errorMessage } : undefined,
            synthesis: {
              trajectoryId: result.trajectoryId,
              turns: result.turns,
              status: result.status,
              completedTurns: result.completedTurns,
              failureReason: result.failureReason,
            },
          });
        } catch (error) {
          console.error(`❌ Failed to process ${jsonFile}:`, error);
          const end = Date.now();
          const message = error instanceof Error ? error.message : String(error);

          items.push({
            file: jsonFile,
            status: 'FAILED',
            startTime: new Date(start).toISOString(),
            endTime: new Date(end).toISOString(),
            durationMs: end - start,
            error: { type: this.classifyError(message), message },
          });

          results.push({
            success: false,
            turns: 0,
            trajectoryId: `batch-error-${Date.now()}`,
            prData: {} as PRData,
            errorMessage: message,
            status: SynthesisStatus.FAILED,
            completedTurns: 0,
            failureReason: message,
          });
        }
      }

      const successCount = results.filter(r => r.success).length;
      console.log(`📊 Batch synthesis completed: ${successCount}/${results.length} successful`);

      // 生成批量处理报告
      const batchEnd = Date.now();
      const report: BatchReport = this.buildBatchReport(directoryPath, batchStart, batchEnd, items);
      const reportPath = await this.writeBatchReport(report);
      console.log(`📝 Batch report saved: ${reportPath}`);

      return results;

    } catch (error) {
      console.error(`❌ Batch synthesis failed:`, error);
      throw error;
    }
  }

  /**
   * 加载并验证PR数据
   */
  private async loadAndValidatePRData(jsonPath: string): Promise<PRData> {
    if (!existsSync(jsonPath)) {
      throw new Error(`JSON file not found: ${jsonPath}`);
    }

    const content = await fs.readFile(jsonPath, 'utf-8');
    const data = JSON.parse(content) as PRData;

    // 基本验证
    if (!data.test_query || !data.repo_url || !data.base_sha || !data.patch) {
      throw new Error(`Invalid PR data format in ${jsonPath}: missing required fields`);
    }

    return data;
  }

  /**
   * 找到下一个可用的attempt编号
   */
  private async findNextAttemptNumber(baseId: string): Promise<number> {
    try {
      // 确保工作空间目录存在
      await fs.mkdir(this.workspaceDir, { recursive: true });

      const files = await fs.readdir(this.workspaceDir);
      const pattern = new RegExp(`^${this.escapeRegExp(baseId)}-attempt-(\\d+)$`);

      let maxAttempt = 0;
      for (const file of files) {
        const match = file.match(pattern);
        if (match) {
          const attemptNum = parseInt(match[1], 10);
          if (!isNaN(attemptNum)) {
            maxAttempt = Math.max(maxAttempt, attemptNum);
          }
        }
      }

      return maxAttempt + 1;
    } catch (error) {
      console.warn(`⚠️ Failed to scan workspace directory, using attempt 1: ${error instanceof Error ? error.message : String(error)}`);
      return 1; // 默认从1开始
    }
  }

  /**
   * 转义正则表达式特殊字符
   */
  private escapeRegExp(string: string): string {
    return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  /**
   * 设置仓库工作空间（带超时控制）
   */
  private async setupRepoWorkspaceWithTimeout(prData: PRData): Promise<{
    workspacePath?: string;
    workspaceId?: string;
    gitTimeout: boolean;
    errorMessage?: string
  }> {
    // 支持 -1 表示禁用超时
    if (this.gitTimeoutMinutes === -1) {
      try {
        const result = await this.setupRepoWorkspace(prData);
        return {
          workspacePath: result.workspacePath,
          workspaceId: result.workspaceId,
          gitTimeout: false,
        };
      } catch (error) {
        return {
          gitTimeout: false,
          errorMessage: error instanceof Error ? error.message : String(error),
        };
      }
    }

    const timeoutMs = this.gitTimeoutMinutes * 60 * 1000;
    const controller = new AbortController();

    return new Promise(async (resolve) => {
      let settled = false;
      const timeoutTimer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try { controller.abort(); } catch {}
        resolve({
          gitTimeout: true,
          errorMessage: `Git operations timed out after ${this.gitTimeoutMinutes} minutes`
        });
      }, timeoutMs);

      try {
        const result = await this.setupRepoWorkspace(prData, controller.signal);
        if (!settled) {
          clearTimeout(timeoutTimer);
          settled = true;
          resolve({
            workspacePath: result.workspacePath,
            workspaceId: result.workspaceId,
            gitTimeout: false
          });
        }
      } catch (error) {
        if (!settled) {
          clearTimeout(timeoutTimer);
          settled = true;
          resolve({
            gitTimeout: false,
            errorMessage: error instanceof Error ? error.message : String(error)
          });
        }
      }
    });
  }

  /**
   * 设置仓库工作空间
   * @returns {{ workspacePath: string, workspaceId: string }} 工作空间路径和统一ID
   */
  private async setupRepoWorkspace(prData: PRData, signal?: AbortSignal): Promise<{ workspacePath: string; workspaceId: string }> {
    // 验证并解析仓库URL
    const repoUrl = this.parseRepositoryUrl(prData.repo_url);

    // 生成确定性且唯一的工作空间ID：repo_id-pr_id-attempt-N
    const baseId = `${prData.repo_id}-${prData.pr_id}`;
    const attemptNumber = await this.findNextAttemptNumber(baseId);
    const workspaceId = `${baseId}-attempt-${attemptNumber}`;
    const workspacePath = path.join(this.workspaceDir, workspaceId);

    // 创建工作空间目录
    await fs.mkdir(workspacePath, { recursive: true });

    // 克隆仓库
    console.log(`🔄 [${workspaceId}] Cloning repository: ${repoUrl}`);

    // 使用 execFile 避免 shell，支持 AbortSignal
    const { execFile } = await import('child_process');
    const { promisify } = await import('util');
    const execFileAsync = promisify(execFile);

    await execFileAsync('git', ['clone', repoUrl, '.'], { cwd: workspacePath, signal });

    // 切换到base_sha分支
    console.log(`🔄 [${workspaceId}] Checking out base SHA: ${prData.base_sha}`);
    await execFileAsync('git', ['checkout', prData.base_sha], { cwd: workspacePath, signal });

    return { workspacePath, workspaceId };
  }

  /**
   * 解析仓库URL，处理PR链接等特殊情况
   */
  private parseRepositoryUrl(url: string): string {
    // 如果是PR链接，提取仓库部分
    const prMatch = url.match(/^(https:\/\/github\.com\/[^\/]+\/[^\/]+)\/pull\/\d+/);
    if (prMatch) {
      return prMatch[1] + '.git';
    }

    // 如果是标准GitHub链接但没有.git后缀，添加它
    const githubMatch = url.match(/^https:\/\/github\.com\/[^\/]+\/[^\/]+$/);
    if (githubMatch) {
      return url + '.git';
    }

    // 其他情况直接返回原URL
    return url;
  }

  /**
   * 使用完全隔离的Judge客户端进行评估
   */
  private async evaluateWithIsolatedJudge(
    originalPatches: Array<{ path: string; patch: string }>,
    aiGeneratedDiff: string,
    userQuery: string,
    promptId?: string
  ): Promise<JudgeResult> {
    if (!this.judgeConfig) {
      throw new Error('Judge configuration not initialized');
    }

    // 每次评估都创建全新的隔离客户端
    const isolatedJudge = new IsolatedJudgeClient(this.judgeConfig);

    try {
      // 初始化隔离客户端
      await isolatedJudge.initialize(this.config);

      // 构建Judge提示词（委托给JudgeApiClient）
      const judgePrompt = JudgeApiClient.buildJudgePrompt(originalPatches, aiGeneratedDiff, userQuery);

      // 执行完全隔离的评估
      console.log(`⚖️  Starting isolated Judge evaluation...`);
      const result = await isolatedJudge.evaluate(judgePrompt, promptId);

      console.log(`✅ Judge evaluation completed: ${result.critical_errors.length} critical errors found`);
      return result;

    } finally {
      // 确保资源清理
      await isolatedJudge.destroy();
    }
  }


  /**
   * 初始化轨迹记录会话
   * 确保轨迹记录到用户启动目录的.sii下，而不是repo工作目录
   */
  private async initializeTrajectorySession(prData: PRData, workspacePath: string, workspaceId: string) {
    const sessionId = `synthesis-${workspaceId}`;

    // 确保 conversationLogger 正确初始化
    console.log(`🔧 Initializing conversationLogger with config...`);
    conversationLogger.setConfig(this.config);

    // 临时切换到用户启动目录以确保轨迹记录到正确位置
    const originalCwd = process.cwd();
    try {
      process.chdir(this.trajectoryBaseDir);
      console.log(`📁 Switched to trajectory base dir: ${this.trajectoryBaseDir}`);
    } finally {
      process.chdir(originalCwd);
    }

    // 获取可用工具列表
    const toolRegistry = await this.config.getToolRegistry();
    const availableTools = toolRegistry ? [
      { name: 'git_diff', description: 'Generate git diff', parameters: {} },
      { name: 'judge_api', description: 'Code quality evaluation', parameters: {} },
      { name: 'cli_execution', description: 'Execute CLI commands', parameters: {} }
    ] : [];

    // 启动轨迹记录会话
    console.log(`🚀 Starting conversation session: ${sessionId}`);
    conversationLogger.startSession(
      sessionId,
      this.config.getModel(),
      this.config.getContentGeneratorConfig()?.authType || 'unknown',
      this.buildSystemInstruction(prData),
      availableTools
    );
    console.log(`✅ Conversation session started successfully`);

    // 记录自动合成开始事件
    console.log(`📝 Adding synthesis_start message...`);
    conversationLogger.addMessage('event', JSON.stringify({
      event_type: 'synthesis_start',
      pr_id: prData.pr_id,
      repo_id: prData.repo_id,
      repo_url: prData.repo_url,
      base_sha: prData.base_sha,
      test_query: prData.test_query,
      workspace: workspacePath,
      max_turns: this.maxTurns,
      timestamp: new Date().toISOString()
    }), { is_internal: true });
    console.log(`✅ synthesis_start message added`);

    console.log(`📝 Initialized trajectory session: ${sessionId}`);
    return {
      id: sessionId,
      conversationLogger,
      metadata: {
        type: 'auto-synthesis',
        prData: prData,
        workspace: workspacePath
      }
    };
  }

  /**
   * 构建系统指令
   */
  private buildSystemInstruction(prData: PRData): string {
    return `You are assisting with automatic code synthesis.

Task: ${prData.test_query}

Repository: ${prData.repo_url}
PR ID: ${prData.pr_id}
Task Category: ${prData.task_category}

Modified Files: ${prData.modified_files.join(', ')}
Related Files: ${prData.related_files.join(', ')}

Reasoning: ${prData.reasoning}

Your goal is to implement the requested changes. You are working in YOLO mode with automatic approval of all actions. Focus on producing working, correct code that addresses the requirements.`;
  }

  /**
   * 执行合成循环（带超时控制）
   */
  private async executeSynthesisLoopWithTimeout(
    prData: PRData,
    workspacePath: string,
    trajectorySession: any
  ): Promise<{ success: boolean; timeout: boolean; result?: SynthesisResult; errorMessage?: string }> {
    // 支持 -1 表示禁用超时
    if (this.executionTimeoutMinutes === -1) {
      try {
        const result = await this.executeSynthesisLoop(prData, workspacePath, trajectorySession);
        return { success: result.success, timeout: false, result };
      } catch (error) {
        return { success: false, timeout: false, errorMessage: error instanceof Error ? error.message : String(error) };
      }
    }

    const timeoutMs = this.executionTimeoutMinutes * 60 * 1000;

    return new Promise(async (resolve) => {
      let settled = false;
      const timeoutTimer = setTimeout(() => {
        if (settled) return;
        settled = true;
        resolve({
          success: false,
          timeout: true,
          errorMessage: `Model execution timed out after ${this.executionTimeoutMinutes} minutes`
        });
      }, timeoutMs);

      try {
        const result = await this.executeSynthesisLoop(prData, workspacePath, trajectorySession);
        if (!settled) {
          clearTimeout(timeoutTimer);
          settled = true;
          resolve({
            success: result.success,
            timeout: false,
            result: result
          });
        }
      } catch (error) {
        if (!settled) {
          clearTimeout(timeoutTimer);
          settled = true;
          resolve({
            success: false,
            timeout: false,
            errorMessage: error instanceof Error ? error.message : String(error)
          });
        }
      }
    });
  }

  /**
   * 执行合成循环
   */
  private async executeSynthesisLoop(
    prData: PRData,
    workspacePath: string,
    trajectorySession: any
  ): Promise<SynthesisResult> {
    const { conversationLogger } = trajectorySession;
    let currentTurn = 0;
    let success = false;
    let finalDiff = '';
    const judgeResults: JudgeResult[] = [];

    // 只在第一轮记录初始用户查询，避免重复
    if (currentTurn === 0) {
      conversationLogger.addMessage('user', prData.test_query, {
        is_internal: false,
        metadata: {
          turn: 0,
          type: 'initial_query'
        }
      });
    }

    while (currentTurn < this.maxTurns && !success) {
      console.log(`🔄 Turn ${currentTurn + 1}/${this.maxTurns}`);

      try {
        // 记录轮次开始
        conversationLogger.addMessage('event', JSON.stringify({
          event_type: 'turn_start',
          turn: currentTurn + 1,
          max_turns: this.maxTurns,
          timestamp: new Date().toISOString()
        }), { is_internal: true });

        // 执行CLI命令 - 使用科研级轨迹记录
        let query: string;
        if (currentTurn === 0) {
          query = prData.test_query;
        } else {
          // 确保有之前的Judge结果
          const lastJudgeResult = judgeResults[judgeResults.length - 1];
          if (!lastJudgeResult) {
            throw new Error(`No judge result available for turn ${currentTurn + 1}`);
          }
          query = await this.getIterationQuery(lastJudgeResult);

          // 记录迭代查询（只在非首轮记录）
          conversationLogger.addMessage('user', query, {
            is_internal: false,
            metadata: {
              turn: currentTurn + 1,
              type: 'iteration_query',
              based_on_judge_result: true
            }
          });
        }

        await this.executeCLIInWorkspace(workspacePath, query, conversationLogger, currentTurn);

        // 生成diff - 记录为系统事件而非工具调用
        conversationLogger.addMessage('event', JSON.stringify({
          event_type: 'diff_generation_start',
          turn: currentTurn + 1,
          workspace: workspacePath,
          timestamp: new Date().toISOString()
        }), { is_internal: true });

        finalDiff = await this.generateDiff(workspacePath);

        // 记录diff结果
        conversationLogger.addMessage('event', JSON.stringify({
          event_type: 'diff_generation_complete',
          turn: currentTurn + 1,
          diff_length: finalDiff.length,
          has_changes: finalDiff.trim().length > 0,
          timestamp: new Date().toISOString()
        }), { is_internal: true });


        // Judge API调用 - 完整轨迹记录（模拟工具调用以保持科研级完整性）
        const judgeToolCallId = `judge_api_${currentTurn + 1}_${Date.now()}`;
        const judgePromptId = `judge-evaluation-${currentTurn + 1}-${Date.now()}`;

        // 构建Judge提示词（用于记录）
        const judgePrompt = JudgeApiClient.buildJudgePrompt(prData.patch, finalDiff, prData.test_query);

        // 记录完整的Judge API请求事件
        conversationLogger.addApiRequest(
          this.judgeConfig?.model || this.config.getModel(),
          judgePromptId,
          {
            messages: [{ role: 'user', parts: [{ text: judgePrompt }] }],
            system_instruction: this.judgeConfig?.systemInstruction || 'You are an expert code reviewer.',
            tools: [], // Judge API 不使用工具
            config: {
              temperature: this.judgeConfig?.temperature || 0.1,
              maxOutputTokens: 4000
            },
            request_text: judgePrompt
          },
          {
            trigger_source: 'auto_synthesis_judge',
            trigger_context: {
              turn: currentTurn + 1,
              pr_id: prData.pr_id,
              repo_id: prData.repo_id,
              diff_length: finalDiff.length
            },
            is_internal: true, // 作为内部评估调用，避免被当作用户面向assistant消息
            is_streaming: false,
            auth_type: this.config.getContentGeneratorConfig()?.authType || 'unknown',
            call_stack: 'autoSynthesizeService.executeSynthesisLoop',
            parent_request_id: judgePromptId
          }
        );

        // 标准工具调用格式：先记录带 tool_calls 的 assistant 消息
        conversationLogger.addMessage('assistant', '', {
          tool_calls: [
            {
              id: judgeToolCallId,
              type: 'function',
              function: {
                name: 'judge_api',
                arguments: JSON.stringify({
                  prompt_id: judgePromptId,
                  turn: currentTurn + 1,
                  pr_id: prData.pr_id,
                  repo_id: prData.repo_id,
                  diff_length: finalDiff.length
                })
              }
            }
          ],
          is_internal: false,
          model_used: this.config.getModel(),
        });

        // 执行Judge API（使用完全隔离的客户端）
        const judgeStartTime = Date.now();
        const judgeResult = await this.evaluateWithIsolatedJudge(
          prData.patch,
          finalDiff,
          prData.test_query,
          judgePromptId
        );
        const judgeDuration = Date.now() - judgeStartTime;

        judgeResults.push(judgeResult);

        // 记录完整的Judge API响应事件
        conversationLogger.addApiCall(
          'response',
          this.config.getModel(),
          true, // 作为内部评估调用，防止UiTelemetry生成重复assistant消息
          {
            prompt_id: judgePromptId,
            status_code: 200,
            response_text: JSON.stringify(judgeResult, null, 2),
            auth_type: this.config.getContentGeneratorConfig()?.authType || 'unknown'
          },
          {
            duration_ms: judgeDuration,
            tokens: {
              input: 0, // Judge API 不返回token信息，设为0
              output: 0,
              total: 0,
              cached: 0
            }
          }
        );

        // 记录Judge API响应（作为工具响应）
        conversationLogger.addMessage('tool', JSON.stringify(judgeResult, null, 2), {
          tool_call_id: judgeToolCallId,
          is_internal: false,
          metadata: {
            tool_name: 'judge_api_evaluation',
            turn: currentTurn + 1,
            type: 'judge_tool_response',
            source: 'autoSynthesize',
            critical_errors_count: judgeResult.critical_errors.length,
            evaluation_success: judgeResult.critical_errors.length === 0,
            timestamp: new Date().toISOString()
          }
        });

        // 判断是否成功
        if (judgeResult.critical_errors.length === 0) {
          success = true;
          console.log(`✅ Turn ${currentTurn + 1}: No critical errors found - SUCCESS!`);

          // 记录成功事件
          conversationLogger.addMessage('event', JSON.stringify({
            event_type: 'synthesis_success',
            turn: currentTurn + 1,
            final_diff_length: finalDiff.length,
            timestamp: new Date().toISOString()
          }), { is_internal: true });

        } else {
          console.log(`⚠️ Turn ${currentTurn + 1}: Found ${judgeResult.critical_errors.length} critical errors`);
          currentTurn++;

          // 记录错误发现事件
          conversationLogger.addMessage('event', JSON.stringify({
            event_type: 'errors_found',
            turn: currentTurn,
            error_count: judgeResult.critical_errors.length,
            errors: judgeResult.critical_errors.map(e => e.title),
            timestamp: new Date().toISOString()
          }), { is_internal: true });

          // 如果还有轮次，将错误反馈给CLI - 科研级轨迹记录
          if (currentTurn < this.maxTurns) {
            await this.provideFeedbackToCLI(judgeResult, conversationLogger, currentTurn);
          }
        }


      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        console.error(`❌ Turn ${currentTurn + 1} failed:`, errorMessage);

        // 记录错误事件
        conversationLogger.addMessage('event', JSON.stringify({
          event_type: 'turn_error',
          turn: currentTurn + 1,
          error: errorMessage,
          error_type: this.classifyError(error),
          timestamp: new Date().toISOString()
        }), { is_internal: true });

        // 科研级数据完整性要求：
        // 1. 绝不伪造Judge结果
        // 2. 如实记录失败原因
        // 3. 根据错误类型决定是否继续

        const errorType = this.classifyError(error);

        if (errorType === 'authentication' || errorType === 'configuration') {
          // 认证或严重配置错误通常是致命的，应该立即终止
          console.error(`💥 Fatal error detected (${errorType}), terminating synthesis`);
          break;
        } else if (errorType === 'judge_api_failure') {
          // Judge API失败意味着无法获得有效评估，必须终止
          console.error(`💥 Judge API failure detected, cannot proceed without valid evaluation`);
          break;
        } else if (errorType === 'tool_not_found') {
          // 工具未找到错误，记录但继续执行
          console.warn(`⚠️ Tool/file not found error in turn ${currentTurn + 1}, continuing to next turn`);
        } else {
          // 其他错误（如临时网络问题）可以继续下一轮
          console.warn(`⚠️ Non-fatal error in turn ${currentTurn + 1} (${errorType}), continuing to next turn`);
        }

        currentTurn++;
      }
    }

    // 记录合成结束事件
    conversationLogger.addMessage('event', JSON.stringify({
      event_type: 'synthesis_end',
      success,
      total_turns: currentTurn + (success ? 1 : 0),
      final_error_count: success ? 0 : (judgeResults[judgeResults.length - 1]?.critical_errors.length || 0),
      timestamp: new Date().toISOString()
    }), { is_internal: true });

    // 确定最终状态
    let status: SynthesisStatus;
    let completedTurns = currentTurn;
    let failureReason: string | undefined;

    if (success) {
      status = SynthesisStatus.SUCCESS;
      completedTurns = currentTurn + 1; // 成功的话包含最后一轮
    } else {
      status = SynthesisStatus.FAILED;
      // 获取最后的失败原因
      const lastJudgeResult = judgeResults[judgeResults.length - 1];
      if (lastJudgeResult && lastJudgeResult.critical_errors.length > 0) {
        failureReason = `${lastJudgeResult.critical_errors.length} critical errors in final turn`;
      } else {
        failureReason = 'Max turns reached without success';
      }
    }

    return {
      success,
      turns: currentTurn + (success ? 1 : 0),
      trajectoryId: trajectorySession.id,
      prData,
      finalDiff,
      judgeResults,
      status,
      completedTurns,
      failureReason,
    };
  }


  /**
   * 在工作空间中执行CLI命令（带重试机制）
   */
  private async executeCLIInWorkspace(
    workspacePath: string,
    query: string,
    conversationLogger: any,
    turnNumber: number
  ): Promise<void> {
    const retryConfig = DEFAULT_RETRY_CONFIG;
    let lastError: Error | null = null;

    for (let attempt = 1; attempt <= retryConfig.maxAttempts; attempt++) {
      try {
        await this.executeCLIInWorkspaceAttempt(workspacePath, query, conversationLogger, turnNumber, attempt);

        // 成功执行，记录成功事件
        conversationLogger.addMessage('event', JSON.stringify({
          event_type: 'cli_execution_success',
          turn: turnNumber + 1,
          attempt: attempt,
          total_attempts: retryConfig.maxAttempts,
          timestamp: new Date().toISOString()
        }), { is_internal: true });

        return; // 成功执行，退出重试循环

      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));

        // 记录重试事件
        conversationLogger.addMessage('event', JSON.stringify({
          event_type: 'cli_execution_retry',
          turn: turnNumber + 1,
          attempt: attempt,
          total_attempts: retryConfig.maxAttempts,
          error: lastError.message,
          timestamp: new Date().toISOString()
        }), { is_internal: true });

        console.warn(`⚠️ CLI execution attempt ${attempt}/${retryConfig.maxAttempts} failed: ${lastError.message}`);

        // 如果不是最后一次尝试，等待后重试
        if (attempt < retryConfig.maxAttempts) {
          const delay = Math.min(
            retryConfig.initialDelayMs * Math.pow(retryConfig.backoffMultiplier, attempt - 1),
            retryConfig.maxDelayMs
          );
          console.log(`🔄 Retrying in ${delay}ms...`);
          await this.sleep(delay);
        }
      }
    }

    // 所有重试都失败了，抛出最后的错误
    throw new Error(`CLI execution failed after ${retryConfig.maxAttempts} attempts. Last error: ${lastError?.message}`);
  }

  /**
   * 单次CLI执行尝试 - 科研级轨迹记录版本
   * 确保CLI只能访问当前repo目录内的文件
   */
  private async executeCLIInWorkspaceAttempt(
    workspacePath: string,
    query: string,
    conversationLogger: any,
    turnNumber: number,
    attempt: number
  ): Promise<void> {
    // 创建临时配置，切换工作目录
    const originalCwd = process.cwd();

    try {
      // 切换到仓库目录
      process.chdir(workspacePath);

      console.log(`🚀 Executing CLI command (Turn ${turnNumber + 1}, Attempt ${attempt}): "${query}"`);

      // 生成prompt ID用于轨迹记录
      const promptId = `synthesis-turn-${turnNumber + 1}-attempt-${attempt}-${Date.now()}`;

      // 创建repo专用的Config实例，确保文件访问限制在当前repo内
      const repoConfig = await this.createRepoScopedConfig(workspacePath);

      // 执行CLI (YOLO模式) - runNonInteractive会自动处理轨迹记录
      await runNonInteractive(repoConfig, query, promptId, conversationLogger);

    } finally {
      // 恢复原始工作目录
      process.chdir(originalCwd);
    }
  }

  /**
   * 创建限定在特定repo目录的Config实例
   * 确保工具调用只能访问当前repo内的文件，实现真正的路径隔离
   */
  private async createRepoScopedConfig(workspacePath: string): Promise<Config> {
    // 动态导入核心 Config（避免静态依赖冲突）
    const { Config } = require('@gair/sii-cli-core');

    // 组装与核心定义匹配的参数（严格遵循 ConfigParameters）
    const fileFilteringOptions = this.config.getFileFilteringOptions();
    const params = {
      sessionId: this.config.getSessionId(),
      embeddingModel: this.config.getEmbeddingModel(),
      sandbox: this.config.getSandbox(),
      targetDir: workspacePath, // 关键：设置为当前repo目录
      debugMode: this.config.getDebugMode(),
      question: this.config.getQuestion(),
      fullContext: this.config.getFullContext(),
      coreTools: this.config.getCoreTools(),
      excludeTools: this.config.getExcludeTools(),
      toolDiscoveryCommand: this.config.getToolDiscoveryCommand(),
      toolCallCommand: this.config.getToolCallCommand(),
      mcpServerCommand: this.config.getMcpServerCommand(),
      mcpServers: this.config.getMcpServers(),
      userMemory: this.config.getUserMemory(),
      telemetry: this.config.getTelemetrySettings(),
      model: this.config.getModel(),
      maxSessionTurns: this.config.getMaxSessionTurns(),
      cwd: workspacePath, // 也设置工作目录
      checkpointing: this.config.getCheckpointingEnabled(),
      fileFiltering: {
        respectGitIgnore: fileFilteringOptions.respectGitIgnore,
        respectGeminiIgnore: fileFilteringOptions.respectGeminiIgnore,
        enableRecursiveFileSearch: this.config.getEnableRecursiveFileSearch(),
      },
    };

    // 创建新的 Config 实例
    const repoConfig: typeof this.config = new Config(params);

    // 先初始化（建立 ToolRegistry 等依赖）
    await repoConfig.initialize();

    // 再按主配置的认证方式初始化 GeminiClient，确保非交互流程可用
    const mainAuthType = this.config.getContentGeneratorConfig()?.authType;
    if (mainAuthType) {
      await repoConfig.refreshAuth(mainAuthType);
      // 与主配置保持一致的模型（确保一致性）
      repoConfig.setModel(this.config.getModel());
    }

    console.log(`🔒 Created repo-scoped config with targetDir: ${workspacePath}`);
    return repoConfig;
  }

  /**
   * 生成Git diff
   */
  private async generateDiff(workspacePath: string): Promise<string> {
    const { exec } = await import('child_process');
    const { promisify } = await import('util');
    const execAsync = promisify(exec);

    try {
      const { stdout } = await execAsync('git diff', { cwd: workspacePath });
      return stdout;
    } catch (error) {
      console.error('Failed to generate diff:', error);
      return '';
    }
  }

  /**
   * 将Judge错误反馈给CLI - 科研级轨迹记录版本
   */
  private async provideFeedbackToCLI(
    judgeResult: JudgeResult,
    conversationLogger: any,
    currentTurn: number
  ): Promise<void> {
    // 构建错误反馈消息
    const errorSummary = judgeResult.critical_errors.map((error, index) =>
      `${index + 1}. ${error.type}: ${error.title}
   Description: ${error.description}
   Location: ${error.location.file}:${error.location.line}
   Impact: ${error.impact}
   Suggested fix: ${error.fix_suggestion}`
    ).join('\n\n');

    const feedbackQuery = `Please fix the following critical errors found by the code reviewer:

${errorSummary}

Please address these issues and provide a corrected implementation.`;

    console.log(`💬 Providing feedback for next iteration`);
    console.log(`Found ${judgeResult.critical_errors.length} critical errors to address`);

    // 记录反馈消息
    conversationLogger.addMessage('user', feedbackQuery, {
      is_internal: false,
      metadata: {
        turn: currentTurn,
        type: 'judge_feedback',
        error_count: judgeResult.critical_errors.length,
        feedback_length: feedbackQuery.length,
        timestamp: new Date().toISOString()
      }
    });
  }


  /**
   * 获取迭代查询
   */
  private async getIterationQuery(judgeResult: JudgeResult): Promise<string> {
    const errorSummary = judgeResult.critical_errors.map((error, index) =>
      `${index + 1}. ${error.type}: ${error.title} - ${error.description}`
    ).join('\n');

    return `Please fix the following critical errors found by the code reviewer:\n\n${errorSummary}\n\nProvide a corrected implementation.`;
  }

  /**
   * 为Git超时创建简单的日志文件
   */
  private async createGitTimeoutLogFile(result: SynthesisResult): Promise<void> {
    try {
      // 防御性检查，避免崩溃
      if (!result?.prData?.repo_id || !result?.prData?.pr_id || !result?.trajectoryId) {
        console.warn(`⚠️ Missing required data for git timeout log, skipping`);
        return;
      }

      // 包含毫秒的高精度时间戳
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-').substring(0, 23);
      // 基础字符清理
      const cleanRepoId = `${result.prData.repo_id}-${result.prData.pr_id}`.replace(/[^A-Za-z0-9.-]/g, '-');

      // 生成attempt编号（从trajectoryId获取）
      const trajectoryIdStr = String(result.trajectoryId);
      const attemptMatch = trajectoryIdStr.match(/(\d+)$/);
      const cleanAttemptNum = (attemptMatch?.[1] || '1').replace(/[^0-9]/g, '');

      const fileName = `TIMEOUT_GIT_T0_${cleanRepoId}-attempt-${cleanAttemptNum}_${timestamp}.json`;

      const logDir = path.join(this.trajectoryBaseDir, '.sii', 'conversation_logs');
      await fs.mkdir(logDir, { recursive: true });

      // 防止文件覆盖 - 确保文件名唯一
      let finalFilePath = path.join(logDir, fileName);
      let finalFileName = fileName;
      let counter = 1;

      while (existsSync(finalFilePath) && counter < 100) {
        const ext = path.extname(fileName);
        const base = path.basename(fileName, ext);
        finalFileName = `${base}-${counter}${ext}`;
        finalFilePath = path.join(logDir, finalFileName);
        counter++;
      }

      // 创建简单的日志记录
      const logData = {
        id: result.trajectoryId,
        created: new Date().toISOString(),
        status: result.status,
        error_message: result.errorMessage,
        pr_data: {
          repo_id: result.prData.repo_id,
          pr_id: result.prData.pr_id,
          repo_url: result.prData.repo_url,
          base_sha: result.prData.base_sha,
        },
        timeout_info: {
          type: result.timeoutType,
          timeout_minutes: this.gitTimeoutMinutes,
          failure_reason: result.failureReason,
        },
        metadata: {
          event_type: 'git_timeout',
          timestamp: new Date().toISOString(),
        }
      };

      await fs.writeFile(finalFilePath, JSON.stringify(logData, null, 2));
      console.log(`📝 Git timeout log created: ${finalFileName}`);
      if (counter > 1) {
        console.log(`🔄 Added suffix to avoid overwrite: -${counter - 1}`);
      }

    } catch (error) {
      console.warn(`⚠️ Failed to create git timeout log:`, error instanceof Error ? error.message : String(error));
    }
  }

  /**
   * 基于最终状态重命名轨迹文件
   */
  private async renameTrajectoryFileWithFinalState(
    trajectorySession: any,
    result: SynthesisResult
  ): Promise<void> {
    try {
      // 防御性检查，避免崩溃
      if (!trajectorySession?.id || !result?.prData?.repo_id || !result?.prData?.pr_id) {
        console.warn(`⚠️ Missing required data for trajectory rename, skipping`);
        return;
      }

      const { id: sessionId } = trajectorySession;
      const sessionIdStr = String(sessionId);
      const completedTurns = result.completedTurns ?? 0;

      // 构造状态化文件名（包含毫秒提升精度）
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-').substring(0, 23);
      // 基础字符清理，防止文件系统问题
      const cleanRepoId = `${result.prData.repo_id}-${result.prData.pr_id}`.replace(/[^A-Za-z0-9.-]/g, '-');

      // 从sessionId中提取attempt信息 (synthesis-{repo_id}-{pr_id}-attempt-{N})
      const attemptMatch = sessionIdStr.match(/attempt-(\d+)$/);
      const cleanAttemptNum = (attemptMatch?.[1] || '1').replace(/[^0-9]/g, '');

      // 构造新文件名
      let newFileName: string;
      switch (result.status) {
        case SynthesisStatus.SUCCESS:
          newFileName = `SUCCESS_T${completedTurns}_${cleanRepoId}-attempt-${cleanAttemptNum}_${timestamp}.json`;
          break;
        case SynthesisStatus.FAILED:
          newFileName = `FAILED_T${completedTurns}_${cleanRepoId}-attempt-${cleanAttemptNum}_${timestamp}.json`;
          break;
        case SynthesisStatus.TIMEOUT_GIT:
          newFileName = `TIMEOUT_GIT_T0_${cleanRepoId}-attempt-${cleanAttemptNum}_${timestamp}.json`;
          break;
        case SynthesisStatus.TIMEOUT_EXEC:
          newFileName = `TIMEOUT_EXEC_T${completedTurns}_${cleanRepoId}-attempt-${cleanAttemptNum}_${timestamp}.json`;
          break;
        default:
          newFileName = `UNKNOWN_T${completedTurns}_${cleanRepoId}-attempt-${cleanAttemptNum}_${timestamp}.json`;
      }

      // 获取原始轨迹文件路径
      const trajectoryBaseDir = this.trajectoryBaseDir;
      const logDir = path.join(trajectoryBaseDir, '.sii', 'conversation_logs');
      const originalFileName = `readable_${sessionIdStr}_training.json`;
      const originalFilePath = path.join(logDir, originalFileName);

      // 防止文件覆盖 - 确保目标文件名唯一
      let finalNewFilePath = path.join(logDir, newFileName);
      let finalNewFileName = newFileName;
      let counter = 1;

      while (existsSync(finalNewFilePath) && counter < 100) {
        const ext = path.extname(newFileName);
        const base = path.basename(newFileName, ext);
        finalNewFileName = `${base}-${counter}${ext}`;
        finalNewFilePath = path.join(logDir, finalNewFileName);
        counter++;
      }

      // 检查原始文件是否存在
      if (existsSync(originalFilePath)) {
        // 重命名文件
        await fs.rename(originalFilePath, finalNewFilePath);
        console.log(`📝 Trajectory file renamed: ${originalFileName} → ${finalNewFileName}`);
        if (counter > 1) {
          console.log(`🔄 Added suffix to avoid overwrite: -${counter - 1}`);
        }
      } else {
        console.warn(`⚠️ Original trajectory file not found: ${originalFilePath}`);
      }

    } catch (error) {
      // 重命名失败不应影响主流程
      console.warn(`⚠️ Failed to rename trajectory file:`, error instanceof Error ? error.message : String(error));
    }
  }

  /**
   * 上传轨迹到SII
   */
  private async uploadTrajectory(trajectorySession: any, result: SynthesisResult): Promise<void> {
    const { conversationLogger, id: sessionId } = trajectorySession;

    try {
      console.log(`📤 Starting trajectory upload for session: ${sessionId}`);

      // 结束会话以完成数据收集，并获取最终数据集快照
      conversationLogger.endSession();
      const sessionData = conversationLogger.getLastEndedSession();
      if (!sessionData) {
        console.warn(`⚠️ No session data found after endSession for ${sessionId}`);
        return;
      }

      // 配置SII数据上传器
      siiDataUploader.setConfig(this.config);

      // 构建会话元数据
      const sessionMetadata = {
        sessionId: sessionId,
        sessionStartTime: sessionData.created,
        sessionDurationMs: Date.now() - new Date(sessionData.created).getTime(),
        model: sessionData.model,
        synthesisResult: result,
        metadata: {
          pr_id: result.prData.pr_id,
          repo_id: result.prData.repo_id,
          repo_url: result.prData.repo_url,
          success: result.success,
          turns: result.turns,
          final_diff_length: result.finalDiff?.length || 0,
          judge_results_count: result.judgeResults?.length || 0
        }
      };

      // 上传轨迹数据
      console.log(`📤 Uploading trajectory with ${sessionData.messages.length} messages`);
      await siiDataUploader.uploadTrajectory(sessionData.messages, sessionMetadata);

      console.log(`✅ Successfully uploaded trajectory for ${sessionId}`);
      console.log(`📊 Session stats: ${sessionData.messages.length} messages, ${sessionData.events.length} events`);

    } catch (error) {
      console.error(`❌ Failed to upload trajectory for ${sessionId}:`, error);

      // 轨迹上传失败不应该影响主流程，只记录错误
      if (this.config.getDebugMode()) {
        console.error('Trajectory upload error details:', error);
      }
    }
  }



  /**
   * 查找目录下所有JSON文件
   */
  private async findJsonFiles(directoryPath: string): Promise<string[]> {
    const files = await fs.readdir(directoryPath);
    const jsonFiles = files
      .filter(file => file.endsWith('.json'))
      .map(file => path.join(directoryPath, file));

    return jsonFiles;
  }

  /**
   * 构建批量处理报告（内存结构）
   */
  private buildBatchReport(
    directoryPath: string,
    batchStart: number,
    batchEnd: number,
    items: BatchItemReport[],
  ): BatchReport {
    const total = items.length;
    const success = items.filter(i => i.status === 'SUCCESS').length;
    const failed = items.filter(i => i.status === 'FAILED').length;
    const skipped = items.filter(i => i.status === 'SKIPPED').length;

    // 统计错误类型
    const errorBreakdown: Record<string, number> = {};
    for (const it of items) {
      if (it.status !== 'SUCCESS' && it.error?.type) {
        errorBreakdown[it.error.type] = (errorBreakdown[it.error.type] || 0) + 1;
      }
    }

    // 时间统计
    const durations = items.map(i => i.durationMs);
    const minMs = durations.length ? Math.min(...durations) : 0;
    const maxMs = durations.length ? Math.max(...durations) : 0;
    const avgMs = durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : 0;

    return {
      directory: directoryPath,
      totalFiles: total,
      startedAt: new Date(batchStart).toISOString(),
      endedAt: new Date(batchEnd).toISOString(),
      durationMs: batchEnd - batchStart,
      summary: {
        success,
        failed,
        skipped,
        successRate: total ? success / total : 0,
      },
      errorBreakdown,
      timeStats: { minMs, maxMs, avgMs },
      items,
    };
  }

  /**
   * 写入批量处理报告到 .sii/batch_reports 下
   */
  private async writeBatchReport(report: BatchReport): Promise<string> {
    try {
      const baseDir = this.trajectoryBaseDir || process.cwd();
      const reportDir = path.join(baseDir, '.sii', 'batch_reports');
      await fs.mkdir(reportDir, { recursive: true });

      const ts = new Date(report.endedAt).toISOString().replace(/[:.]/g, '-').substring(0, 23);
      const fileName = `batch_${ts}_succ-${report.summary.success}_fail-${report.summary.failed}_skip-${report.summary.skipped}.json`;
      const filePath = path.join(reportDir, fileName);

      const fullReport: BatchReport = { ...report, reportFile: filePath };
      await fs.writeFile(filePath, JSON.stringify(fullReport, null, 2), 'utf-8');
      return filePath;
    } catch (e) {
      console.warn('⚠️ Failed to write batch report:', e instanceof Error ? e.message : String(e));
      return '';
    }
  }


  /**
   * 延迟执行工具函数
   */
  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * 错误分类器 - 用于确定错误的严重性和处理策略
   */
  private classifyError(error: unknown): string {
    const errorMessage = error instanceof Error ? error.message : String(error);
    const lowerMessage = errorMessage.toLowerCase();

    // 认证相关错误
    if (lowerMessage.includes('authentication') ||
        lowerMessage.includes('unauthorized') ||
        lowerMessage.includes('invalid credentials') ||
        lowerMessage.includes('geminiclient not available')) {
      return 'authentication';
    }

    // 配置相关错误（仅限严重的配置问题）
    if (lowerMessage.includes('invalid config') ||
        lowerMessage.includes('config file not found') ||
        lowerMessage.includes('malformed configuration')) {
      return 'configuration';
    }

    // 工具或文件未找到错误（非致命，可继续）
    if (lowerMessage.includes('not found') ||
        lowerMessage.includes('no such file') ||
        lowerMessage.includes('command not found')) {
      return 'tool_not_found';
    }

    // Judge API特定错误
    if (lowerMessage.includes('judge api evaluation failed') ||
        lowerMessage.includes('cannot proceed without valid judge evaluation')) {
      return 'judge_api_failure';
    }

    // 网络相关错误（可重试）
    if (lowerMessage.includes('network') ||
        lowerMessage.includes('timeout') ||
        lowerMessage.includes('connection') ||
        lowerMessage.includes('econnreset')) {
      return 'network';
    }

    // 临时错误（可重试）
    if (lowerMessage.includes('rate limit') ||
        lowerMessage.includes('429') ||
        lowerMessage.includes('503') ||
        lowerMessage.includes('502')) {
      return 'temporary';
    }

    // 默认为未知错误
    return 'unknown';
  }
}

/**
 * Judge API客户端
 * 负责调用外部Judge API进行代码质量评估
 */
export class JudgeApiClient {
  private config: Config;
  private judgeOptions?: {
    model?: string;
    temperature?: number;
    systemInstruction?: string;
  };

  constructor(config: Config, judgeOptions?: {
    model?: string;
    temperature?: number;
    systemInstruction?: string;
  }) {
    this.config = config;
    this.judgeOptions = judgeOptions;
  }

  /**
   * 评估AI生成的补丁与原始补丁的差异（带重试机制）
   */
  async evaluatePatch(
    originalPatches: Array<{ path: string; patch: string }>,
    aiGeneratedDiff: string,
    userQuery: string
  ): Promise<JudgeResult> {
    console.log('🔍 Calling Judge API for patch evaluation');

    const retryConfig = DEFAULT_RETRY_CONFIG;
    let lastError: Error | null = null;

    for (let attempt = 1; attempt <= retryConfig.maxAttempts; attempt++) {
      try {
        const result = await this.evaluatePatchAttempt(originalPatches, aiGeneratedDiff, userQuery, attempt);

        console.log(`✅ Judge API call succeeded on attempt ${attempt}/${retryConfig.maxAttempts}`);
        return result;

      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));

        console.warn(`⚠️ Judge API attempt ${attempt}/${retryConfig.maxAttempts} failed: ${lastError.message}`);

        // 如果不是最后一次尝试，等待后重试
        if (attempt < retryConfig.maxAttempts) {
          const delay = Math.min(
            retryConfig.initialDelayMs * Math.pow(retryConfig.backoffMultiplier, attempt - 1),
            retryConfig.maxDelayMs
          );
          console.log(`🔄 Retrying Judge API in ${delay}ms...`);
          await new Promise(resolve => setTimeout(resolve, delay));
        }
      }
    }

    // 所有重试都失败了，这是科研级数据完整性的关键点：
    // 我们不能伪造Judge结果，必须如实报告失败
    throw new Error(`Judge API evaluation failed after ${retryConfig.maxAttempts} attempts. Last error: ${lastError?.message}. Cannot proceed without valid Judge evaluation.`);
  }

  /**
   * 单次Judge API评估尝试
   */
  private async evaluatePatchAttempt(
    originalPatches: Array<{ path: string; patch: string }>,
    aiGeneratedDiff: string,
    userQuery: string,
    attempt: number
  ): Promise<JudgeResult> {
    // 构建Judge prompt（复用eval.py中的格式）
    const judgePrompt = JudgeApiClient.buildJudgePrompt(originalPatches, aiGeneratedDiff, userQuery);

    // 创建独立的Judge会话 - 确保无历史上下文污染
    const geminiClient = this.config.getGeminiClient();
    if (!geminiClient) {
      throw new Error('GeminiClient not available - please check authentication configuration');
    }

    // 关键修复：创建全新的独立chat会话，确保Judge评估的客观性
    const judgeChat = geminiClient.getChat();

    // 使用用户配置的Judge参数（如果提供），否则使用默认值
    const judgeSystemInstruction = this.judgeOptions?.systemInstruction ||
      "You are an expert code reviewer focused solely on technical accuracy and requirement compliance. Evaluate the provided code changes objectively without any conversational context.";
    const judgeTemperature = this.judgeOptions?.temperature ?? 0.1;

    const response = await judgeChat.sendMessage({
      message: [{ text: judgePrompt }],
      config: {
        systemInstruction: judgeSystemInstruction,
        temperature: judgeTemperature, // 使用用户配置的温度或默认值0.1
        maxOutputTokens: 4000
      }
    }, `judge-isolated-${attempt}-${Date.now()}`);

    // 解析Judge响应
    return this.parseJudgeResponse(response);
  }

  /**
   * 构建Judge提示词（静态方法，可被其他类调用）
   */
  static buildJudgePrompt(
    originalPatches: Array<{ path: string; patch: string }>,
    aiDiff: string,
    userQuery: string
  ): string {
    // 复用eval.py中的prompt模板
    return `# Code Model Judge Prompt

You are an expert code reviewer tasked with evaluating whether an AI-generated patch achieves the same functional effect as a reference GitHub PR patch. Your role is to identify errors, bugs, and deviations from requirements while recognizing that different implementations can be functionally equivalent.

## Input Format

You will receive the following inputs:

**Original GitHub PR patch:**

\`\`\`
${JSON.stringify(originalPatches, null, 2)}
\`\`\`

**AI-generated patch:**
\`\`\`
${aiDiff}
\`\`\`

**User query:**
\`\`\`
${userQuery}
\`\`\`

## Evaluation Criteria

### ✅ What to Consider as CORRECT
- **Functional equivalence**: Different implementation approaches that achieve the same end result
- **Code style variations**: Different variable names, code organization, or formatting
- **Enhanced implementations**: AI adds extra features or improvements not explicitly forbidden
- **Alternative logic structures**: Different conditional flows that produce identical outcomes
- **More comprehensive tests**: AI writes additional test cases beyond minimum requirements

### ❌ What to Flag as ERRORS

#### 1. **Critical Bugs**
- Runtime errors (infinite recursion, null pointer exceptions, etc.)
- Logic errors that would cause incorrect behavior
- Security vulnerabilities
- Performance issues that significantly impact functionality

#### 2. **Requirement Violations**
- Missing required functionality explicitly stated in the user query
- Implementing opposite behavior from what was requested
- Ignoring explicit constraints or specifications
- Breaking existing functionality that should be preserved

#### 3. **API Contract Violations**
- Wrong method signatures when specifically required
- Missing required return values
- Incorrect exception types when specified
- Breaking changes to public interfaces

## Analysis Framework

### Step 1: Functional Correctness Analysis
1. **Core functionality**: Does the AI implementation achieve the primary objective?
2. **Edge cases**: Are boundary conditions and error scenarios handled correctly?
3. **Integration**: Does it work correctly with existing code?
4. **Side effects**: Are there unintended consequences?

### Step 2: Requirement Compliance Check
1. **Explicit requirements**: Check each requirement from the user query
2. **Implicit requirements**: Consider standard practices and conventions
3. **Constraints**: Verify all limitations and restrictions are respected
4. **Test coverage**: Ensure all specified test scenarios are implemented

### Step 3: Bug Detection
1. **Syntax errors**: Check for compilation/parsing issues
2. **Runtime errors**: Look for potential crashes or exceptions
3. **Logic errors**: Verify algorithmic correctness
4. **Resource issues**: Check for memory leaks, infinite loops, etc.

## Output Format

You must output your analysis in JSON format containing only the critical errors found. Use the following structure:

\`\`\`json
{
  "critical_errors": [
    {
      "id": 1,
      "type": "Critical Runtime Bug | Requirement Violation | API Contract Issue",
      "title": "Brief error title",
      "description": "Clear explanation of what's wrong",
      "location": {
        "file": "path/to/file",
        "line": "line number or method name",
        "code_snippet": "relevant code that has the issue"
      },
      "impact": "How this affects functionality",
      "fix_suggestion": "Brief description of how to correct it"
    }
  ]
}
\`\`\`

If no critical errors are found, return:
\`\`\`json
{
  "critical_errors": []
}
\`\`\`


## Example Output

\`\`\`json
{
  "critical_errors": [
    {
      "id": 1,
      "type": "Critical Runtime Bug",
      "title": "Infinite Recursion in setattr Method",
      "description": "The setattr method calls itself with 'setattr(self, name, value)' which creates infinite recursion and will cause a stack overflow",
      "location": {
        "file": "pydantic/main.py",
        "line": "setattr method, line 85",
        "code_snippet": "setattr(self, name, value)"
      },
      "impact": "Application will crash with stack overflow when setattr method is called",
      "fix_suggestion": "Use 'object.__setattr__(self, name, value)' instead to avoid recursion"
    },
    {
      "id": 2,
      "type": "Requirement Violation",
      "title": "Incorrect Error Message Format",
      "description": "Error message format doesn't match the expected format specified in requirements",
      "location": {
        "file": "pydantic/main.py",
        "line": "setattr method error message",
        "code_snippet": "f'field \"{name}\" not permitted'"
      },
      "impact": "Tests expecting specific error message format will fail",
      "fix_suggestion": "Use f'\"{self.__class__.__name__}\" object has no field \"{name}\"' format"
    }
  ]
}
\`\`\`

## Key Reminders

1. **Be precise**: Focus on actual errors, not stylistic preferences
2. **Differentiate severity**: Distinguish between critical bugs and minor issues
3. **Consider context**: Evaluate based on the specific requirements given
4. **Avoid over-criticism**: Don't penalize valid alternative implementations
5. **Be constructive**: Provide actionable feedback for fixing issues

Your goal is to determine if the AI-generated code would work correctly and meet the user's needs, while identifying any issues that need to be fixed.
`;
  }

  /**
   * 解析Judge API响应
   */
  private parseJudgeResponse(response: any): JudgeResult {
    try {
      // 尝试从响应中提取文本内容
      let responseText = '';

      if (typeof response === 'string') {
        responseText = response;
      } else if (response && response.candidates && response.candidates[0]) {
        const candidate = response.candidates[0];
        if (candidate.content && candidate.content.parts) {
          responseText = candidate.content.parts
            .filter((part: any) => part.text)
            .map((part: any) => part.text)
            .join('');
        }
      }

      // 尝试解析JSON响应
      const jsonMatch = responseText.match(/```json\s*([\s\S]*?)\s*```/);
      if (jsonMatch) {
        const jsonStr = jsonMatch[1];
        const parsed = JSON.parse(jsonStr);

        // 验证响应格式
        if (parsed.critical_errors && Array.isArray(parsed.critical_errors)) {
          return parsed as JudgeResult;
        }
      }

      // 如果无法解析，尝试直接解析整个响应
      const directParsed = JSON.parse(responseText);
      if (directParsed.critical_errors && Array.isArray(directParsed.critical_errors)) {
        return directParsed as JudgeResult;
      }

      throw new Error('Invalid Judge response format');

    } catch (error) {
      console.error('Failed to parse Judge response:', error);
      console.error('Raw response:', response);

      // 返回解析错误
      return {
        critical_errors: [{
          id: 1,
          type: 'Judge Response Parse Error',
          title: 'Failed to parse Judge response',
          description: `Response parsing failed: ${error instanceof Error ? error.message : String(error)}`,
          location: { file: 'judge-api', line: 'response', code_snippet: String(response) },
          impact: 'Cannot determine evaluation result',
          fix_suggestion: 'Check Judge API response format'
        }]
      };
    }
  }
}