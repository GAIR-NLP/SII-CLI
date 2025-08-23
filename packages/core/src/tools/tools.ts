/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { FunctionDeclaration, PartListUnion, Schema } from '@google/genai';
import {
  ConfirmationDialogCallback,
  TimeoutMonitor,
  TimeoutMonitorConfig,
  UserInteractionHandler
} from './timeout-monitor.js';
import { UserInteractionHandlerFactory } from './user-interaction-handler.js';

/**
 * Interface representing the base Tool functionality
 */
export interface Tool<
  TParams = unknown,
  TResult extends ToolResult = ToolResult,
> {
  /**
   * The internal name of the tool (used for API calls)
   */
  name: string;

  /**
   * The user-friendly display name of the tool
   */
  displayName: string;

  /**
   * Description of what the tool does
   */
  description: string;

  /**
   * The icon to display when interacting via ACP
   */
  icon: Icon;

  /**
   * Function declaration schema from @google/genai
   */
  schema: FunctionDeclaration;

  /**
   * Whether the tool's output should be rendered as markdown
   */
  isOutputMarkdown: boolean;

  /**
   * Whether the tool supports live (streaming) output
   */
  canUpdateOutput: boolean;

  /**
   * Validates the parameters for the tool
   * Should be called from both `shouldConfirmExecute` and `execute`
   * `shouldConfirmExecute` should return false immediately if invalid
   * @param params Parameters to validate
   * @returns An error message string if invalid, null otherwise
   */
  validateToolParams(params: TParams): string | null;

  /**
   * Gets a pre-execution description of the tool operation
   * @param params Parameters for the tool execution
   * @returns A markdown string describing what the tool will do
   * Optional for backward compatibility
   */
  getDescription(params: TParams): string;

  /**
   * Determines what file system paths the tool will affect
   * @param params Parameters for the tool execution
   * @returns A list of such paths
   */
  toolLocations(params: TParams): ToolLocation[];

  /**
   * Determines if the tool should prompt for confirmation before execution
   * @param params Parameters for the tool execution
   * @returns Whether execute should be confirmed.
   */
  shouldConfirmExecute(
    params: TParams,
    abortSignal: AbortSignal,
  ): Promise<ToolCallConfirmationDetails | false>;

  /**
   * Executes the tool with the given parameters
   * @param params Parameters for the tool execution
   * @returns Result of the tool execution
   */
  execute(
    params: TParams,
    signal: AbortSignal,
    updateOutput?: (output: string) => void,
  ): Promise<TResult>;

  /**
   * 执行工具操作，自动包含超时监控
   * @param params Parameters for the tool execution
   * @param signal AbortSignal for tool cancellation
   * @param updateOutput Optional callback for live output updates
   * @returns Result of the tool execution
   */
  executeWithDefaultTimeout(
    params: TParams,
    signal: AbortSignal,
    updateOutput?: (output: string) => void,
  ): Promise<TResult>;
}

/**
 * Base implementation for tools with common functionality
 */
export abstract class BaseTool<
  TParams = unknown,
  TResult extends ToolResult = ToolResult,
> implements Tool<TParams, TResult>
{
  /**
   * Creates a new instance of BaseTool
   * @param name Internal name of the tool (used for API calls)
   * @param displayName User-friendly display name of the tool
   * @param description Description of what the tool does
   * @param isOutputMarkdown Whether the tool's output should be rendered as markdown
   * @param canUpdateOutput Whether the tool supports live (streaming) output
   * @param parameterSchema Open API 3.0 Schema defining the parameters
   */
  constructor(
    readonly name: string,
    readonly displayName: string,
    readonly description: string,
    readonly icon: Icon,
    readonly parameterSchema: Schema,
    readonly isOutputMarkdown: boolean = true,
    readonly canUpdateOutput: boolean = false,
  ) {}

  /**
   * Function declaration schema computed from name, description, and parameterSchema
   */
  get schema(): FunctionDeclaration {
    return {
      name: this.name,
      description: this.description,
      parameters: this.parameterSchema,
    };
  }

  /**
   * Validates the parameters for the tool
   * This is a placeholder implementation and should be overridden
   * Should be called from both `shouldConfirmExecute` and `execute`
   * `shouldConfirmExecute` should return false immediately if invalid
   * @param params Parameters to validate
   * @returns An error message string if invalid, null otherwise
   */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  validateToolParams(params: TParams): string | null {
    // Implementation would typically use a JSON Schema validator
    // This is a placeholder that should be implemented by derived classes
    return null;
  }

  /**
   * Gets a pre-execution description of the tool operation
   * Default implementation that should be overridden by derived classes
   * @param params Parameters for the tool execution
   * @returns A markdown string describing what the tool will do
   */
  getDescription(params: TParams): string {
    return JSON.stringify(params);
  }

  /**
   * Determines if the tool should prompt for confirmation before execution
   * @param params Parameters for the tool execution
   * @returns Whether or not execute should be confirmed by the user.
   */
  shouldConfirmExecute(
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    params: TParams,
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    abortSignal: AbortSignal,
  ): Promise<ToolCallConfirmationDetails | false> {
    return Promise.resolve(false);
  }

  /**
   * Determines what file system paths the tool will affect
   * @param params Parameters for the tool execution
   * @returns A list of such paths
   */
  toolLocations(
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    params: TParams,
  ): ToolLocation[] {
    return [];
  }

  /**
   * Abstract method to execute the tool with the given parameters
   * Must be implemented by derived classes
   * @param params Parameters for the tool execution
   * @param signal AbortSignal for tool cancellation
   * @returns Result of the tool execution
   */
  abstract execute(
    params: TParams,
    signal: AbortSignal,
    updateOutput?: (output: string) => void,
  ): Promise<TResult>;

  /**
   * 执行工具操作，自动包含超时监控
   * 这个方法会被工具注册系统调用，为所有工具提供默认的超时监控
   */
  async executeWithDefaultTimeout(
    params: TParams,
    signal: AbortSignal,
    updateOutput?: (output: string) => void,
  ): Promise<TResult> {
    // 检查工具是否已经使用了executeWithTimeout
    // 如果工具名称是TimeoutTest，说明已经有自定义超时配置，直接执行
    if (this.name === 'TimeoutTest') {
      return this.execute(params, signal, updateOutput);
    }

    // 为其他工具提供默认的超时监控
    return this.executeWithTimeout(
      async (timeoutSignal) => {
        return this.execute(params, timeoutSignal, updateOutput);
      },
      {
        toolName: this.displayName,
        operationDescription: `${this.displayName} operation`,
        timeoutConfig: {
          // 使用全局默认配置
          warningThreshold: parseInt(process.env.SII_TIMEOUT_WARNING_THRESHOLD || '300000'), // 5分钟警告
          userInteractionThreshold: parseInt(process.env.SII_TIMEOUT_USER_INTERACTION || '600000'), // 10分钟用户交互
          progressReportInterval: parseInt(process.env.SII_TIMEOUT_PROGRESS_INTERVAL || '0'), // 禁用进度报告，避免UI刷屏
          userInteractionInterval: parseInt(process.env.SII_TIMEOUT_USER_INTERACTION_INTERVAL || '600000'), // 10分钟后续询问间隔
        },
        signal,
        updateOutput,
      },
    );
  }

  /**
   * Executes a long-running operation with timeout monitoring
   * @param operation The operation to execute
   * @param options Timeout monitoring options
   * @returns Result of the operation
   */
  protected async executeWithTimeout<T>(
    operation: (signal: AbortSignal) => Promise<T>,
    options: {
      toolName?: string;
      operationDescription?: string;
      timeoutConfig?: Partial<TimeoutMonitorConfig>;
      userInteractionHandler?: UserInteractionHandler;
      signal?: AbortSignal;
      updateOutput?: (output: string) => void;
    } = {},
  ): Promise<T> {
    const {
      toolName = this.displayName,
      operationDescription = `${this.displayName} operation`,
      timeoutConfig = {},
      userInteractionHandler,
      signal,
      updateOutput,
    } = options;

    // 获取默认超时配置
    const defaultConfig: TimeoutMonitorConfig = this.getDefaultTimeoutConfig();

    const finalConfig: TimeoutMonitorConfig = {
      ...defaultConfig,
      ...timeoutConfig,
    };

    // 创建AbortController用于超时控制
    const timeoutAbortController = new AbortController();
    const combinedSignal = signal ? this.combineAbortSignals([signal, timeoutAbortController.signal]) : timeoutAbortController.signal;

    // 创建用户交互处理器（如果没有提供的话）
    const finalUserInteractionHandler = userInteractionHandler ||
      UserInteractionHandlerFactory.create({
        interactive: finalConfig.enableUserInteraction,
        silent: !finalConfig.enableUserInteraction,
        updateOutput,
      });

    // 创建确认对话框回调
    const confirmationCallback: ConfirmationDialogCallback = {
      showConfirmationDialog: async (details: ToolInfoConfirmationDetails): Promise<ToolConfirmationOutcome> => {
        // 这里应该集成到SII的确认对话框系统中
        // 目前作为临时实现，我们直接调用onConfirm并返回继续
        console.log(`⏱️  ${details.title}: ${details.prompt}`);
        console.log(`Press Esc to interrupt, or the tool will continue automatically...`);

        // 自动选择继续（在实际实现中，这里应该显示真正的确认对话框）
        const outcome = ToolConfirmationOutcome.ProceedOnce;
        await details.onConfirm(outcome);
        return outcome;
      }
    };

    // 创建超时监控器
    const monitor = new TimeoutMonitor(finalConfig, finalUserInteractionHandler, confirmationCallback);

    try {
      // 开始监控
      monitor.start(toolName, operationDescription, timeoutAbortController);

      // 执行操作
      const result = await operation(combinedSignal);

      // 停止监控
      monitor.stop();

      return result;
    } catch (error) {
      // 停止监控
      monitor.stop();
      throw error;
    }
  }

  /**
   * 获取默认超时配置
   * @returns 默认超时监控配置
   */
  protected getDefaultTimeoutConfig(): TimeoutMonitorConfig {
    // 尝试从全局Config获取配置，如果失败则使用硬编码默认值
    try {
      // 这里应该从Config实例获取配置，但为了避免循环依赖，暂时使用环境变量
      return {
        warningThreshold: parseInt(process.env.SII_TIMEOUT_WARNING_THRESHOLD || '3000'), // 3分钟
        userInteractionThreshold: parseInt(process.env.SII_TIMEOUT_USER_INTERACTION || '10000'), // 10分钟
        enableProgressReports: process.env.SII_TIMEOUT_PROGRESS !== 'false',
        progressReportInterval: parseInt(process.env.SII_TIMEOUT_PROGRESS_INTERVAL || '30000'), // 30秒
        enableUserInteraction: process.env.SII_TIMEOUT_INTERACTIVE !== 'false',
        gracefulShutdownTimeout: parseInt(process.env.SII_TIMEOUT_GRACEFUL || '5000'), // 5秒
        userInteractionInterval: parseInt(process.env.SII_TIMEOUT_USER_INTERACTION_INTERVAL || '600000'), // 10分钟
      };
    } catch (error) {
      // 如果配置读取失败，返回硬编码默认值
      return {
        warningThreshold: 3 * 60 * 1000, // 3分钟
        userInteractionThreshold: 10 * 60 * 1000, // 10分钟
        enableProgressReports: true,
        progressReportInterval: 30 * 1000, // 30秒
        enableUserInteraction: true,
        gracefulShutdownTimeout: 5 * 1000, // 5秒
        userInteractionInterval: 10 * 60 * 1000, // 10分钟
      };
    }
  }

  /**
   * 组合多个AbortSignal
   * @param signals 要组合的信号数组
   * @returns 组合后的信号
   */
  private combineAbortSignals(signals: AbortSignal[]): AbortSignal {
    const controller = new AbortController();

    for (const signal of signals) {
      if (signal.aborted) {
        controller.abort();
        break;
      }
      signal.addEventListener('abort', () => controller.abort());
    }

    return controller.signal;
  }
}

export interface ToolResult {
  /**
   * A short, one-line summary of the tool's action and result.
   * e.g., "Read 5 files", "Wrote 256 bytes to foo.txt"
   */
  summary?: string;
  /**
   * Content meant to be included in LLM history.
   * This should represent the factual outcome of the tool execution.
   */
  llmContent: PartListUnion;

  /**
   * Markdown string for user display.
   * This provides a user-friendly summary or visualization of the result.
   * NOTE: This might also be considered UI-specific and could potentially be
   * removed or modified in a further refactor if the server becomes purely API-driven.
   * For now, we keep it as the core logic in ReadFileTool currently produces it.
   */
  returnDisplay: ToolResultDisplay;
}

export type ToolResultDisplay = string | FileDiff;

export interface FileDiff {
  fileDiff: string;
  fileName: string;
  originalContent: string | null;
  newContent: string;
}

export interface ToolEditConfirmationDetails {
  type: 'edit';
  title: string;
  onConfirm: (
    outcome: ToolConfirmationOutcome,
    payload?: ToolConfirmationPayload,
  ) => Promise<void>;
  fileName: string;
  fileDiff: string;
  originalContent: string | null;
  newContent: string;
  isModifying?: boolean;
}

export interface ToolConfirmationPayload {
  // used to override `modifiedProposedContent` for modifiable tools in the
  // inline modify flow
  newContent: string;
}

export interface ToolExecuteConfirmationDetails {
  type: 'exec';
  title: string;
  onConfirm: (outcome: ToolConfirmationOutcome) => Promise<void>;
  command: string;
  rootCommand: string;
}

export interface ToolMcpConfirmationDetails {
  type: 'mcp';
  title: string;
  serverName: string;
  toolName: string;
  toolDisplayName: string;
  onConfirm: (outcome: ToolConfirmationOutcome) => Promise<void>;
}

export interface ToolInfoConfirmationDetails {
  type: 'info';
  title: string;
  onConfirm: (outcome: ToolConfirmationOutcome) => Promise<void>;
  prompt: string;
  urls?: string[];
  /**
   * Optional custom option labels and their mapped outcomes. If provided,
   * the UI should render these labels in place of the default "Yes, allow once" /
   * "Yes, allow always" strings. This allows a tool to change the wording
   * shown to users while keeping the underlying ToolConfirmationOutcome values.
   */
  optionLabels?: Array<{ label: string; value: ToolConfirmationOutcome }>;
}

export type ToolCallConfirmationDetails =
  | ToolEditConfirmationDetails
  | ToolExecuteConfirmationDetails
  | ToolMcpConfirmationDetails
  | ToolInfoConfirmationDetails;

export enum ToolConfirmationOutcome {
  ProceedOnce = 'proceed_once',
  ProceedAlways = 'proceed_always',
  ProceedAlwaysServer = 'proceed_always_server',
  ProceedAlwaysTool = 'proceed_always_tool',
  ModifyWithEditor = 'modify_with_editor',
  Cancel = 'cancel',
}

export enum Icon {
  FileSearch = 'fileSearch',
  Folder = 'folder',
  Globe = 'globe',
  Hammer = 'hammer',
  LightBulb = 'lightBulb',
  Pencil = 'pencil',
  Regex = 'regex',
  Terminal = 'terminal',
  Timer = 'timer',
}

export interface ToolLocation {
  // Absolute path to the file
  path: string;
  // Which line (if known)
  line?: number;
}
