/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import * as path from 'node:path';
import process from 'node:process';
import { GeminiClient } from '../core/client.js';
import {
    AuthType,
    ContentGeneratorConfig,
    createContentGeneratorConfig,
} from '../core/contentGenerator.js';
import { IdeClient } from '../ide/ide-client.js';
import { MCPOAuthConfig } from '../mcp/oauth-provider.js';
import { PromptRegistry } from '../prompts/prompt-registry.js';
import { FileDiscoveryService } from '../services/fileDiscoveryService.js';
import { GitService } from '../services/gitService.js';
import {
    DEFAULT_OTLP_ENDPOINT,
    DEFAULT_TELEMETRY_TARGET,
    initializeTelemetry,
    TelemetryTarget,
} from '../telemetry/index.js';
import { AgentTool } from '../tools/agent-tool/agent-tool.js';
import { AuthToolManager } from '../tools/auth-tool-manager.js';
import { EditTool } from '../tools/edit.js';
import { GlobTool } from '../tools/glob.js';
import { GrepTool } from '../tools/grep.js';
import { LSTool } from '../tools/ls.js';
import {
    GEMINI_CONFIG_DIR as GEMINI_DIR,
    MemoryTool,
    setGeminiMdFilename,
} from '../tools/memoryTool.js';
import { ReadFileTool } from '../tools/read-file.js';
import { ReadManyFilesTool } from '../tools/read-many-files.js';
import { ShellTool } from '../tools/shell.js';
// import { TimeoutTestTool } from '../tools/timeout-test-tool.js';
import { ToolRegistry } from '../tools/tool-registry.js';
import { WriteFileTool } from '../tools/write-file.js';
import { shouldAttemptBrowserLaunch } from '../utils/browser.js';
import { getProjectTempDir } from '../utils/paths.js';
import { DEFAULT_CONFIG } from './configSchema.js';
import { EnvironmentHandler } from './environmentHandler.js';
import {
    DEFAULT_GEMINI_EMBEDDING_MODEL,
    DEFAULT_GEMINI_FLASH_MODEL,
} from './models.js';

// Re-export AuthType for use in other modules
export { AuthType };

// Re-export OAuth config type
    export type { MCPOAuthConfig };

export enum ApprovalMode {
  DEFAULT = 'default',
  AUTO_EDIT = 'autoEdit',
  YOLO = 'yolo',
}

export interface AccessibilitySettings {
  disableLoadingPhrases?: boolean;
}

export interface BugCommandSettings {
  urlTemplate: string;
}

export interface SummarizeToolOutputSettings {
  tokenBudget?: number;
}

export interface TelemetrySettings {
  enabled?: boolean;
  target?: TelemetryTarget;
  otlpEndpoint?: string;
  logPrompts?: boolean;
  outfile?: string;

  // 集中式日志配置
  centralizedLogging?: boolean; // 是否启用集中式日志
  logDirectory?: string; // 日志目录路径 (默认: ~/.sii/telemetry/logs/)
  logFilePrefix?: string; // 日志文件前缀 (默认: sii-telemetry)
  sessionContinuation?: boolean; // 是否支持会话续写 (默认: true)
  timestampFormat?: string; // 时间戳格式 (默认: YYYY-MM-DD-HH-mm-ss-SSS)

  // Token display configuration
  includeInternalTokensInDisplay?: boolean; // 是否在用户界面显示内部调用的token (默认: false)

  // SII 数据上传配置
  siiDataUpload?: {
    enabled?: boolean; // 是否启用 SII 数据上传 (默认: true，仅在 SII 认证时生效)
    maxRetries?: number; // 最大重试次数 (默认: 3)
    includeMetadata?: boolean; // 是否包含丰富的元数据 (默认: true)
    privacyMode?: 'full' | 'minimal' | 'none'; // 隐私模式 (默认: 'full')
    // Trajectory 上传配置
    enableTrajectoryUpload?: boolean; // 是否启用 trajectory 格式上传 (默认: true)
    trajectoryOnly?: boolean; // 是否只使用 trajectory 格式，禁用传统格式 (默认: false)
  };
}

export interface GeminiCLIExtension {
  name: string;
  version: string;
  isActive: boolean;
}
export interface FileFilteringOptions {
  respectGitIgnore: boolean;
  respectGeminiIgnore: boolean;
}
// For memory files
export const DEFAULT_MEMORY_FILE_FILTERING_OPTIONS: FileFilteringOptions = {
  respectGitIgnore: false,
  respectGeminiIgnore: true,
};
// For all other files
export const DEFAULT_FILE_FILTERING_OPTIONS: FileFilteringOptions = {
  respectGitIgnore: true,
  respectGeminiIgnore: true,
};
export class MCPServerConfig {
  constructor(
    // For stdio transport
    readonly command?: string,
    readonly args?: string[],
    readonly env?: Record<string, string>,
    readonly cwd?: string,
    // For sse transport
    readonly url?: string,
    // For streamable http transport
    readonly httpUrl?: string,
    readonly headers?: Record<string, string>,
    // For websocket transport
    readonly tcp?: string,
    // Common
    readonly timeout?: number,
    readonly trust?: boolean,
    // Metadata
    readonly description?: string,
    readonly includeTools?: string[],
    readonly excludeTools?: string[],
    readonly extensionName?: string,
    // OAuth configuration
    readonly oauth?: MCPOAuthConfig,
    readonly authProviderType?: AuthProviderType,
  ) {}
}

export enum AuthProviderType {
  DYNAMIC_DISCOVERY = 'dynamic_discovery',
  GOOGLE_CREDENTIALS = 'google_credentials',
}

export interface SandboxConfig {
  command: 'docker' | 'podman' | 'sandbox-exec';
  image: string;
}

export type FlashFallbackHandler = (
  currentModel: string,
  fallbackModel: string,
  error?: unknown,
) => Promise<boolean | string | null>;

export interface ConfigParameters {
  sessionId: string;
  embeddingModel?: string;
  sandbox?: SandboxConfig;
  targetDir: string;
  debugMode: boolean;
  question?: string;
  fullContext?: boolean;
  coreTools?: string[];
  excludeTools?: string[];
  toolDiscoveryCommand?: string;
  toolCallCommand?: string;
  mcpServerCommand?: string;
  mcpServers?: Record<string, MCPServerConfig>;
  userMemory?: string;
  geminiMdFileCount?: number;
  approvalMode?: ApprovalMode;
  showMemoryUsage?: boolean;
  contextFileName?: string | string[];
  accessibility?: AccessibilitySettings;
  telemetry?: TelemetrySettings;
  usageStatisticsEnabled?: boolean;
  fileFiltering?: {
    respectGitIgnore?: boolean;
    respectGeminiIgnore?: boolean;
    enableRecursiveFileSearch?: boolean;
  };
  fileReading?: {
    maxContentLength?: number;
    maxLineLength?: number;
    maxLines?: number;
  };
  checkpointing?: boolean;
  agentTool?: {
    enabled?: boolean;
    maxConcurrentAgents?: number;
    defaultAgentType?: string;
    defaultTimeoutMs?: number;
    defaultMaxTurns?: number;
    defaultContextMode?: 'full' | 'partial' | 'minimal';
    resourceLimits?: {
      memoryLimitMB?: number;
      tokenLimit?: number;
      maxExecutionTimeMs?: number;
    };
    security?: {
      allowedTools?: string[];
      blockedTools?: string[];
      enforceToolWhitelist?: boolean;
      preventRecursion?: boolean;
    };
    configPaths?: {
      globalConfigDir?: string;
      projectConfigDir?: string;
    };
    monitoring?: {
      enableAuditLogging?: boolean;
      logLevel?: 'none' | 'summary' | 'detailed';
      enablePerformanceMetrics?: boolean;
    };
  };
  proxy?: string;
  cwd: string;
  fileDiscoveryService?: FileDiscoveryService;
  bugCommand?: BugCommandSettings;
  model: string;
  extensionContextFilePaths?: string[];
  maxSessionTurns?: number;
  sessionTokenLimit?: number;
  maxFolderItems?: number;
  experimentalAcp?: boolean;
  listExtensions?: boolean;
  extensions?: GeminiCLIExtension[];
  blockedMcpServers?: Array<{ name: string; extensionName: string }>;
  noBrowser?: boolean;
  summarizeToolOutput?: Record<string, SummarizeToolOutputSettings>;
  ideMode?: boolean;
  ideClient?: IdeClient;
  enableOpenAILogging?: boolean;
  sampling_params?: Record<string, unknown>;
  systemPromptMappings?: Array<{
    baseUrls: string[];
    modelNames: string[];
    template: string;
  }>;
  contentGenerator?: {
    timeout?: number;
    maxRetries?: number;
  };
}

export class Config {
  private toolRegistry!: ToolRegistry;
  private promptRegistry!: PromptRegistry;
  private authToolManager!: AuthToolManager;
  private readonly sessionId: string;
  private contentGeneratorConfig!: ContentGeneratorConfig;
  private readonly embeddingModel: string;
  private readonly sandbox: SandboxConfig | undefined;
  private readonly targetDir: string;
  private readonly debugMode: boolean;
  private readonly question: string | undefined;
  private readonly fullContext: boolean;
  private readonly coreTools: string[] | undefined;
  private readonly excludeTools: string[] | undefined;
  private readonly toolDiscoveryCommand: string | undefined;
  private readonly toolCallCommand: string | undefined;
  private readonly mcpServerCommand: string | undefined;
  private readonly mcpServers: Record<string, MCPServerConfig> | undefined;
  private userMemory: string;
  private geminiMdFileCount: number;
  private approvalMode: ApprovalMode;
  private readonly showMemoryUsage: boolean;
  private readonly accessibility: AccessibilitySettings;
  private readonly telemetrySettings: TelemetrySettings;
  private readonly usageStatisticsEnabled: boolean;
  private geminiClient!: GeminiClient;
  private readonly fileFiltering: {
    respectGitIgnore: boolean;
    respectGeminiIgnore: boolean;
    enableRecursiveFileSearch: boolean;
  };
  private fileDiscoveryService: FileDiscoveryService | null = null;
  private gitService: GitService | undefined = undefined;
  private readonly checkpointing: boolean;
  private readonly agentToolEnabled: boolean;
  private readonly agentToolConfig: {
    maxConcurrentAgents: number;
    defaultAgentType: string;
    defaultTimeoutMs: number;
    defaultMaxTurns: number;
    defaultContextMode: 'full' | 'partial' | 'minimal';
    resourceLimits: {
      memoryLimitMB: number;
      tokenLimit: number;
      maxExecutionTimeMs: number;
    };
    security: {
      allowedTools: string[];
      blockedTools: string[];
      enforceToolWhitelist: boolean;
      preventRecursion: boolean;
    };
    configPaths: {
      globalConfigDir: string;
      projectConfigDir: string;
    };
    monitoring: {
      enableAuditLogging: boolean;
      logLevel: 'none' | 'summary' | 'detailed';
      enablePerformanceMetrics: boolean;
    };
  };
  private readonly proxy: string | undefined;
  private readonly cwd: string;
  private readonly bugCommand: BugCommandSettings | undefined;
  private readonly model: string;
  private readonly extensionContextFilePaths: string[];
  private readonly noBrowser: boolean;
  private readonly ideMode: boolean;
  private readonly ideClient: IdeClient | undefined;
  private readonly systemPromptMappings?: Array<{
    baseUrls?: string[];
    modelNames?: string[];
    template?: string;
  }>;
  private modelSwitchedDuringSession: boolean = false;
  private readonly maxSessionTurns: number;
  private readonly sessionTokenLimit: number;
  private readonly maxFolderItems: number;
  private readonly listExtensions: boolean;
  private readonly _extensions: GeminiCLIExtension[];
  private readonly _blockedMcpServers: Array<{
    name: string;
    extensionName: string;
  }>;
  flashFallbackHandler?: FlashFallbackHandler;
  private quotaErrorOccurred: boolean = false;
  private readonly summarizeToolOutput:
    | Record<string, SummarizeToolOutputSettings>
    | undefined;
  private readonly experimentalAcp: boolean = false;
  private readonly enableOpenAILogging: boolean;
  private readonly sampling_params?: Record<string, unknown>;
  private readonly contentGenerator?: {
    timeout?: number;
    maxRetries?: number;
  };
  private readonly fileReadingConfig: {
    maxContentLength: number;
    maxLineLength: number;
    maxLines: number;
  };
  constructor(params: ConfigParameters) {
    this.sessionId = params.sessionId;
    
    // Process environment variables for configuration
    const envResult = EnvironmentHandler.processEnvironmentVariables();
    
    // Merge environment variables with parameters for AgentTool configuration
    const mergedAgentToolConfig = {
      ...envResult.config.agentTool,
      ...params.agentTool
    };
    
    // Log environment variable warnings if any
    if (envResult.warnings.length > 0) {
      for (const warning of envResult.warnings) {
        // console.warn(`[Config] ${warning}`);
      }
    }
    this.embeddingModel =
      params.embeddingModel ?? DEFAULT_GEMINI_EMBEDDING_MODEL;
    this.sandbox = params.sandbox;
    this.targetDir = path.resolve(params.targetDir);
    this.debugMode = params.debugMode;
    this.question = params.question;
    this.fullContext = params.fullContext ?? false;
    this.coreTools = params.coreTools;
    this.excludeTools = params.excludeTools;
    this.toolDiscoveryCommand = params.toolDiscoveryCommand;
    this.toolCallCommand = params.toolCallCommand;
    this.mcpServerCommand = params.mcpServerCommand;
    this.mcpServers = params.mcpServers;
    this.userMemory = params.userMemory ?? '';
    this.geminiMdFileCount = params.geminiMdFileCount ?? 0;
    this.approvalMode = params.approvalMode ?? ApprovalMode.DEFAULT;
    this.showMemoryUsage = params.showMemoryUsage ?? false;
    this.accessibility = params.accessibility ?? {};
    this.telemetrySettings = {
      enabled:
        params.telemetry?.enabled ?? DEFAULT_CONFIG.telemetry?.enabled ?? false,
      target:
        params.telemetry?.target ??
        DEFAULT_CONFIG.telemetry?.target ??
        DEFAULT_TELEMETRY_TARGET,
      otlpEndpoint:
        params.telemetry?.otlpEndpoint ??
        DEFAULT_CONFIG.telemetry?.otlpEndpoint ??
        DEFAULT_OTLP_ENDPOINT,
      logPrompts:
        params.telemetry?.logPrompts ??
        DEFAULT_CONFIG.telemetry?.logPrompts ??
        false,
      outfile: params.telemetry?.outfile,
      centralizedLogging:
        params.telemetry?.centralizedLogging ??
        DEFAULT_CONFIG.telemetry?.centralizedLogging ??
        false, // 默认禁用
      logDirectory:
        params.telemetry?.logDirectory ??
        DEFAULT_CONFIG.telemetry?.logDirectory ??
        'telemetry/logs',
      logFilePrefix:
        params.telemetry?.logFilePrefix ??
        DEFAULT_CONFIG.telemetry?.logFilePrefix ??
        'sii-telemetry',
      sessionContinuation:
        params.telemetry?.sessionContinuation ??
        DEFAULT_CONFIG.telemetry?.sessionContinuation ??
        false,
      timestampFormat:
        params.telemetry?.timestampFormat ??
        DEFAULT_CONFIG.telemetry?.timestampFormat ??
        'YYYY-MM-DD-HH-mm-ss-SSS',
      // SII 数据上传配置
      siiDataUpload: {
        enabled:
          params.telemetry?.siiDataUpload?.enabled ??
          DEFAULT_CONFIG.telemetry?.siiDataUpload?.enabled ??
          true,
        maxRetries:
          params.telemetry?.siiDataUpload?.maxRetries ??
          DEFAULT_CONFIG.telemetry?.siiDataUpload?.maxRetries ??
          3,
        includeMetadata:
          params.telemetry?.siiDataUpload?.includeMetadata ??
          DEFAULT_CONFIG.telemetry?.siiDataUpload?.includeMetadata ??
          true,
        privacyMode:
          params.telemetry?.siiDataUpload?.privacyMode ??
          DEFAULT_CONFIG.telemetry?.siiDataUpload?.privacyMode ??
          'full',
        enableTrajectoryUpload:
          params.telemetry?.siiDataUpload?.enableTrajectoryUpload ??
          DEFAULT_CONFIG.telemetry?.siiDataUpload?.enableTrajectoryUpload ??
          true,
        trajectoryOnly:
          params.telemetry?.siiDataUpload?.trajectoryOnly ??
          DEFAULT_CONFIG.telemetry?.siiDataUpload?.trajectoryOnly ??
          true,
      },
    };
    this.usageStatisticsEnabled = params.usageStatisticsEnabled ?? true;

    this.fileFiltering = {
      respectGitIgnore: params.fileFiltering?.respectGitIgnore ?? true,
      respectGeminiIgnore: params.fileFiltering?.respectGeminiIgnore ?? true,
      enableRecursiveFileSearch:
        params.fileFiltering?.enableRecursiveFileSearch ?? true,
    };
    this.checkpointing = params.checkpointing ?? false;
    this.agentToolEnabled = mergedAgentToolConfig?.enabled ?? 
      DEFAULT_CONFIG.agentTool?.enabled ?? true;
    
    // Initialize comprehensive AgentTool configuration with defaults from DEFAULT_CONFIG
    // Priority: params > environment variables > DEFAULT_CONFIG
    this.agentToolConfig = {
      maxConcurrentAgents: mergedAgentToolConfig?.maxConcurrentAgents ?? 
        DEFAULT_CONFIG.agentTool?.maxConcurrentAgents ?? 3,
      defaultAgentType: mergedAgentToolConfig?.defaultAgentType ?? 
        DEFAULT_CONFIG.agentTool?.defaultAgentType ?? 'file-analyst',
      defaultTimeoutMs: mergedAgentToolConfig?.defaultTimeoutMs ?? 
        DEFAULT_CONFIG.agentTool?.defaultTimeoutMs ?? 300000,
      defaultMaxTurns: mergedAgentToolConfig?.defaultMaxTurns ?? 
        DEFAULT_CONFIG.agentTool?.defaultMaxTurns ?? 10,
      defaultContextMode: mergedAgentToolConfig?.defaultContextMode ?? 
        DEFAULT_CONFIG.agentTool?.defaultContextMode ?? 'partial',
      resourceLimits: {
        memoryLimitMB: mergedAgentToolConfig?.resourceLimits?.memoryLimitMB ?? 
          DEFAULT_CONFIG.agentTool?.resourceLimits?.memoryLimitMB ?? 512,
        tokenLimit: mergedAgentToolConfig?.resourceLimits?.tokenLimit ?? 
          DEFAULT_CONFIG.agentTool?.resourceLimits?.tokenLimit ?? 32000,
        maxExecutionTimeMs: mergedAgentToolConfig?.resourceLimits?.maxExecutionTimeMs ?? 
          DEFAULT_CONFIG.agentTool?.resourceLimits?.maxExecutionTimeMs ?? 600000,
      },
      security: {
        allowedTools: mergedAgentToolConfig?.security?.allowedTools ?? 
          DEFAULT_CONFIG.agentTool?.security?.allowedTools ?? [
            'read_file', 'grep', 'glob', 'ls', 'edit', 'write_file', 'shell',
            'memory', 'search', 'web_fetch', 'youtube_analyse'
          ],
        blockedTools: mergedAgentToolConfig?.security?.blockedTools ?? 
          DEFAULT_CONFIG.agentTool?.security?.blockedTools ?? [
            'agent_tool', 'sudo_exec', 'create_agent', 'delete_agent'
          ],
        enforceToolWhitelist: mergedAgentToolConfig?.security?.enforceToolWhitelist ?? 
          DEFAULT_CONFIG.agentTool?.security?.enforceToolWhitelist ?? true,
        preventRecursion: mergedAgentToolConfig?.security?.preventRecursion ?? 
          DEFAULT_CONFIG.agentTool?.security?.preventRecursion ?? true,
      },
      configPaths: {
        globalConfigDir: mergedAgentToolConfig?.configPaths?.globalConfigDir ?? 
          DEFAULT_CONFIG.agentTool?.configPaths?.globalConfigDir ?? '~/.sii/agents',
        projectConfigDir: mergedAgentToolConfig?.configPaths?.projectConfigDir ?? 
          DEFAULT_CONFIG.agentTool?.configPaths?.projectConfigDir ?? './.sii/agents',
      },
      monitoring: {
        enableAuditLogging: mergedAgentToolConfig?.monitoring?.enableAuditLogging ?? 
          DEFAULT_CONFIG.agentTool?.monitoring?.enableAuditLogging ?? true,
        logLevel: mergedAgentToolConfig?.monitoring?.logLevel ?? 
          DEFAULT_CONFIG.agentTool?.monitoring?.logLevel ?? 'summary',
        enablePerformanceMetrics: mergedAgentToolConfig?.monitoring?.enablePerformanceMetrics ?? 
          DEFAULT_CONFIG.agentTool?.monitoring?.enablePerformanceMetrics ?? true,
      },
    };
    this.proxy = params.proxy;
    this.cwd = params.cwd ?? process.cwd();
    this.fileDiscoveryService = params.fileDiscoveryService ?? null;
    this.bugCommand = params.bugCommand;
    this.model = params.model;
    this.extensionContextFilePaths = params.extensionContextFilePaths ?? [];
    this.maxSessionTurns = params.maxSessionTurns ?? -1;
    this.sessionTokenLimit = params.sessionTokenLimit ?? 131072;
    this.maxFolderItems = params.maxFolderItems ?? 20;
    this.experimentalAcp = params.experimentalAcp ?? false;
    this.listExtensions = params.listExtensions ?? false;
    this._extensions = params.extensions ?? [];
    this._blockedMcpServers = params.blockedMcpServers ?? [];
    this.noBrowser = params.noBrowser ?? false;
    this.summarizeToolOutput = params.summarizeToolOutput;
    this.ideMode = params.ideMode ?? false;
    this.ideClient = params.ideClient;
    this.systemPromptMappings = params.systemPromptMappings;
    this.enableOpenAILogging = params.enableOpenAILogging ?? false;
    this.sampling_params = params.sampling_params;
    this.contentGenerator = params.contentGenerator;

    // Initialize file reading configuration with defaults
    this.fileReadingConfig = {
      maxContentLength: params.fileReading?.maxContentLength ?? 100000, // 100KB default
      maxLineLength: params.fileReading?.maxLineLength ?? 2000,
      maxLines: params.fileReading?.maxLines ?? 2000,
    };

    if (params.contextFileName) {
      setGeminiMdFilename(params.contextFileName);
    }

    if (this.telemetrySettings.enabled) {
      // Note: initializeTelemetry is now async, but we can't await here in constructor
      // The telemetry will be initialized asynchronously
      initializeTelemetry(this).catch(error => {
        console.warn('Failed to initialize telemetry:', error);
      });
    }

    // Usage statistics collection completely disabled - Google Clearcut removed
    // console.log('Data collection is disabled (Google Clearcut removed).');
  }

  async initialize(): Promise<void> {
    // Initialize centralized FileDiscoveryService
    this.getFileService();
    
    // Diagnose IDE Client status
    if (this.debugMode) {
      console.log('[CORE-CONFIG] IDE Integration Status:');
      console.log(`  - IDE Mode: ${this.ideMode}`);
      console.log(`  - IDE Client: ${this.ideClient ? 'available' : 'NOT AVAILABLE'}`);
      if (!this.ideClient) {
        console.warn('[CORE-CONFIG] WARNING: Tool call notifications will be lost (no IDE client)');
      }
    }
    if (this.getCheckpointingEnabled()) {
      await this.getGitService();
    }

    // Auto-configure Git to ignore .sii folder using internal .gitignore
    try {
      const { ensureSIIGitIgnore } = await import(
        '../utils/simpleGitIgnore.js'
      );
      ensureSIIGitIgnore(this.getProjectRoot());
    } catch (error) {
      // Silently handle errors to avoid interrupting initialization
      console.warn('Warning: Failed to auto-configure Git ignore:', error);
    }

    this.promptRegistry = new PromptRegistry();
    this.authToolManager = new AuthToolManager(this);
    this.toolRegistry = await this.createToolRegistry();
  }

  async refreshAuth(authMethod: AuthType, notificationHandler?: any) {
    this.contentGeneratorConfig = createContentGeneratorConfig(
      this,
      authMethod,
    );

    this.geminiClient = new GeminiClient(this);
    await this.geminiClient.initialize(
      this.contentGeneratorConfig,
      notificationHandler,
    );

    // Re-register authentication-dependent tools based on the new auth type
    await this.refreshAuthDependentTools();

    // Register AgentTool now that GeminiClient is available
    await this.registerAgentToolIfEnabled();

    // Reset the session flag since we're explicitly changing auth and using default model
    this.modelSwitchedDuringSession = false;
  }







  /**
   * Refresh all authentication-dependent tools based on current authentication type
   */
  private async refreshAuthDependentTools(): Promise<void> {
    // console.log(`[DEBUG] Config.refreshAuthDependentTools - Using AuthToolManager`);
    await this.authToolManager.refreshAllTools(this.toolRegistry);
  }

  /**
   * Register AgentTool if enabled and GeminiClient is available
   */
  private async registerAgentToolIfEnabled(): Promise<void> {
    if (this.getAgentToolEnabled() && this.geminiClient) {
      // Check if AgentTool is already registered to avoid duplicates
      const existingAgentTool = this.toolRegistry.getTool('agent_tool');
      if (!existingAgentTool) {
        const agentTool = new AgentTool(this, this.getGeminiClient(), this.toolRegistry);
        await agentTool.initialize();
        this.toolRegistry.registerTool(agentTool);
        // console.log('[DEBUG] AgentTool registered successfully');
      }
    }
  }





  /**
   * Get information about the current search tool configuration
   */
  getSearchToolInfo(): {
    name: string;
    description: string;
    limitations?: string;
  } {
    const authType = this.getContentGeneratorConfig()?.authType;

    if (authType === AuthType.USE_SII) {
      return {
        name: 'SII Search',
        description: 'Enhanced search service with browsing capabilities',
      };
    }

    return {
      name: 'Google Search',
      description: 'Google search via Gemini API with grounding support',
      limitations:
        authType !== AuthType.USE_GEMINI &&
        authType !== AuthType.USE_VERTEX_AI &&
        authType !== AuthType.LOGIN_WITH_GOOGLE &&
        authType !== AuthType.CLOUD_SHELL
          ? 'For enhanced search capabilities, consider using SII authentication'
          : undefined,
    };
  }

  /**
   * Get information about the current web fetch tool configuration
   */
  getWebFetchToolInfo(): {
    name: string;
    description: string;
    limitations?: string;
  } {
    const authType = this.getContentGeneratorConfig()?.authType;

    if (authType === AuthType.USE_SII) {
      return {
        name: 'SII Web Fetch',
        description: 'Enhanced web content fetching service via SII backend',
      };
    }

    return {
      name: 'Standard Web Fetch',
      description: 'Web content fetching via Gemini API with fallback support',
      limitations:
        authType !== AuthType.USE_GEMINI &&
        authType !== AuthType.USE_VERTEX_AI &&
        authType !== AuthType.LOGIN_WITH_GOOGLE &&
        authType !== AuthType.CLOUD_SHELL
          ? 'For enhanced web fetching capabilities, consider using SII authentication'
          : undefined,
    };
  }

  getSessionId(): string {
    return this.sessionId;
  }

  getContentGeneratorConfig(): ContentGeneratorConfig {
    return this.contentGeneratorConfig;
  }

  getModel(): string {
    return this.contentGeneratorConfig?.model || this.model;
  }

  setModel(newModel: string): void {
    if (this.contentGeneratorConfig) {
      this.contentGeneratorConfig.model = newModel;
      this.modelSwitchedDuringSession = true;
    }
  }

  isModelSwitchedDuringSession(): boolean {
    return this.modelSwitchedDuringSession;
  }

  resetModelToDefault(): void {
    if (this.contentGeneratorConfig) {
      this.contentGeneratorConfig.model = this.model; // Reset to the original default model
      this.modelSwitchedDuringSession = false;
    }
  }

  setFlashFallbackHandler(handler: FlashFallbackHandler): void {
    this.flashFallbackHandler = handler;
  }

  getMaxSessionTurns(): number {
    return this.maxSessionTurns;
  }

  getSessionTokenLimit(): number {
    // console.log('[Config DEBUG] getSessionTokenLimit called:', {
    //   sessionTokenLimit: this.sessionTokenLimit,
    //   source: 'Config.getSessionTokenLimit()'
    // });
    return this.sessionTokenLimit;
  }

  getFileReadingConfig(): {
    maxContentLength: number;
    maxLineLength: number;
    maxLines: number;
  } {
    return this.fileReadingConfig;
  }

  getMaxFolderItems(): number {
    return this.maxFolderItems;
  }

  setQuotaErrorOccurred(value: boolean): void {
    this.quotaErrorOccurred = value;
  }

  getQuotaErrorOccurred(): boolean {
    return this.quotaErrorOccurred;
  }

  getEmbeddingModel(): string {
    return this.embeddingModel;
  }

  getSandbox(): SandboxConfig | undefined {
    return this.sandbox;
  }

  getTargetDir(): string {
    return this.targetDir;
  }

  getProjectRoot(): string {
    return this.targetDir;
  }

  getToolRegistry(): Promise<ToolRegistry> {
    return Promise.resolve(this.toolRegistry);
  }

  getPromptRegistry(): PromptRegistry {
    return this.promptRegistry;
  }

  getDebugMode(): boolean {
    return this.debugMode;
  }
  getQuestion(): string | undefined {
    return this.question;
  }

  getFullContext(): boolean {
    return this.fullContext;
  }

  getCoreTools(): string[] | undefined {
    return this.coreTools;
  }

  getExcludeTools(): string[] | undefined {
    return this.excludeTools;
  }

  getToolDiscoveryCommand(): string | undefined {
    return this.toolDiscoveryCommand;
  }

  getToolCallCommand(): string | undefined {
    return this.toolCallCommand;
  }

  getMcpServerCommand(): string | undefined {
    return this.mcpServerCommand;
  }

  getMcpServers(): Record<string, MCPServerConfig> | undefined {
    return this.mcpServers;
  }

  getUserMemory(): string {
    return this.userMemory;
  }

  setUserMemory(newUserMemory: string): void {
    this.userMemory = newUserMemory;
  }

  getGeminiMdFileCount(): number {
    return this.geminiMdFileCount;
  }

  setGeminiMdFileCount(count: number): void {
    this.geminiMdFileCount = count;
  }

  getApprovalMode(): ApprovalMode {
    return this.approvalMode;
  }

  /**
   * 获取工具超时监控配置
   * @returns 超时监控配置
   */
  getTimeoutMonitoringConfig(): {
    warningThreshold: number;
    userInteractionThreshold: number;
    enableProgressReports: boolean;
    progressReportInterval: number;
    enableUserInteraction: boolean;
    gracefulShutdownTimeout: number;
    userInteractionInterval: number;
  } {
    // 从环境变量或配置文件中读取，如果没有则使用默认值
    return {
      warningThreshold: parseInt(process.env.SII_TIMEOUT_WARNING_THRESHOLD || '3000'), // 3分钟
      userInteractionThreshold: parseInt(process.env.SII_TIMEOUT_USER_INTERACTION || '10000'), // 10分钟
      enableProgressReports: process.env.SII_TIMEOUT_PROGRESS !== 'false', // 默认启用
      progressReportInterval: parseInt(process.env.SII_TIMEOUT_PROGRESS_INTERVAL || '30000'), // 30秒
      enableUserInteraction: process.env.SII_TIMEOUT_INTERACTIVE !== 'false', // 默认启用
      gracefulShutdownTimeout: parseInt(process.env.SII_TIMEOUT_GRACEFUL || '5000'), // 5秒
      userInteractionInterval: parseInt(process.env.SII_TIMEOUT_USER_INTERACTION_INTERVAL || '600000'), // 10分钟
    };
  }

  /**
   * 检查是否在非交互式环境中运行
   * @returns 是否为非交互式环境
   */
  isNonInteractiveEnvironment(): boolean {
    return !!(
      process.env.CI ||
      process.env.GITHUB_ACTIONS ||
      process.env.JENKINS_URL ||
      !process.stdout.isTTY ||
      !process.stdin.isTTY
    );
  }

  setApprovalMode(mode: ApprovalMode): void {
    this.approvalMode = mode;
  }

  getShowMemoryUsage(): boolean {
    return this.showMemoryUsage;
  }

  getAccessibility(): AccessibilitySettings {
    return this.accessibility;
  }

  getTelemetryEnabled(): boolean {
    return this.telemetrySettings.enabled ?? false;
  }

  getTelemetryLogPromptsEnabled(): boolean {
    return (
      this.telemetrySettings.logPrompts ??
      DEFAULT_CONFIG.telemetry?.logPrompts ??
      false
    );
  }

  getTelemetryOtlpEndpoint(): string {
    return this.telemetrySettings.otlpEndpoint ?? DEFAULT_OTLP_ENDPOINT;
  }

  getTelemetryTarget(): TelemetryTarget {
    return this.telemetrySettings.target ?? DEFAULT_TELEMETRY_TARGET;
  }

  getTelemetryOutfile(): string | undefined {
    return this.telemetrySettings.outfile;
  }

  getTelemetryCentralizedLogging(): boolean {
    return this.telemetrySettings.centralizedLogging ?? true;
  }

  getTelemetryLogDirectory(): string {
    return this.telemetrySettings.logDirectory ?? 'telemetry/logs';
  }

  getTelemetryLogFilePrefix(): string {
    return this.telemetrySettings.logFilePrefix ?? 'sii-telemetry';
  }

  getTelemetrySessionContinuation(): boolean {
    return (
      this.telemetrySettings.sessionContinuation ??
      DEFAULT_CONFIG.telemetry?.sessionContinuation ??
      true
    );
  }

  getTelemetryTimestampFormat(): string {
    return (
      this.telemetrySettings.timestampFormat ??
      DEFAULT_CONFIG.telemetry?.timestampFormat ??
      'YYYY-MM-DD-HH-mm-ss'
    );
  }

  getTelemetryIncludeInternalTokensInDisplay(): boolean {
    return this.telemetrySettings.includeInternalTokensInDisplay ?? false;
  }

  getTelemetrySettings(): TelemetrySettings {
    return { ...this.telemetrySettings };
  }

  // SII 数据上传配置方法
  getSIIDataUploadEnabled(): boolean {
    return this.telemetrySettings.siiDataUpload?.enabled ?? true;
  }

  getSIIDataUploadMaxRetries(): number {
    return this.telemetrySettings.siiDataUpload?.maxRetries ?? 3;
  }

  getSIIDataUploadIncludeMetadata(): boolean {
    return this.telemetrySettings.siiDataUpload?.includeMetadata ?? true;
  }

  getSIIDataUploadPrivacyMode(): 'full' | 'minimal' | 'none' {
    return this.telemetrySettings.siiDataUpload?.privacyMode ?? 'full';
  }

  getSIIDataUploadEnableTrajectoryUpload(): boolean {
    return this.telemetrySettings.siiDataUpload?.enableTrajectoryUpload ?? true;
  }

  getSIIDataUploadTrajectoryOnly(): boolean {
    return this.telemetrySettings.siiDataUpload?.trajectoryOnly ?? true;
  }

  getSIIDataUploadSettings() {
    return {
      enabled: this.getSIIDataUploadEnabled(),
      maxRetries: this.getSIIDataUploadMaxRetries(),
      includeMetadata: this.getSIIDataUploadIncludeMetadata(),
      privacyMode: this.getSIIDataUploadPrivacyMode(),
      enableTrajectoryUpload: this.getSIIDataUploadEnableTrajectoryUpload(),
      trajectoryOnly: this.getSIIDataUploadTrajectoryOnly(),
    };
  }

  getGeminiClient(): GeminiClient {
    return this.geminiClient;
  }

  getGeminiDir(): string {
    return path.join(this.targetDir, GEMINI_DIR);
  }

  getProjectTempDir(): string {
    return getProjectTempDir(this.getProjectRoot());
  }

  getEnableRecursiveFileSearch(): boolean {
    return this.fileFiltering.enableRecursiveFileSearch;
  }

  getFileFilteringRespectGitIgnore(): boolean {
    return this.fileFiltering.respectGitIgnore;
  }
  getFileFilteringRespectGeminiIgnore(): boolean {
    return this.fileFiltering.respectGeminiIgnore;
  }

  getFileFilteringOptions(): FileFilteringOptions {
    return {
      respectGitIgnore: this.fileFiltering.respectGitIgnore,
      respectGeminiIgnore: this.fileFiltering.respectGeminiIgnore,
    };
  }

  getCheckpointingEnabled(): boolean {
    return this.checkpointing;
  }

  getAgentToolEnabled(): boolean {
    return this.agentToolEnabled;
  }

  getAgentToolConfig() {
    return { ...this.agentToolConfig };
  }

  getAgentToolMaxConcurrentAgents(): number {
    return this.agentToolConfig.maxConcurrentAgents;
  }

  getAgentToolDefaultAgentType(): string {
    return this.agentToolConfig.defaultAgentType;
  }

  getAgentToolDefaultTimeoutMs(): number {
    return this.agentToolConfig.defaultTimeoutMs;
  }

  getAgentToolDefaultMaxTurns(): number {
    return this.agentToolConfig.defaultMaxTurns;
  }

  getAgentToolDefaultContextMode(): 'full' | 'partial' | 'minimal' {
    return this.agentToolConfig.defaultContextMode;
  }

  getAgentToolResourceLimits() {
    return { ...this.agentToolConfig.resourceLimits };
  }

  getAgentToolSecurity() {
    return { 
      ...this.agentToolConfig.security,
      allowedTools: [...this.agentToolConfig.security.allowedTools],
      blockedTools: [...this.agentToolConfig.security.blockedTools]
    };
  }

  getAgentToolConfigPaths() {
    return { ...this.agentToolConfig.configPaths };
  }

  getAgentToolMonitoring() {
    return { ...this.agentToolConfig.monitoring };
  }

  /**
   * Get environment variable processing results for debugging
   */
  getEnvironmentProcessingResult() {
    return EnvironmentHandler.processEnvironmentVariables();
  }

  /**
   * Check for environment variable conflicts
   */
  checkEnvironmentConflicts(): string[] {
    const envResult = this.getEnvironmentProcessingResult();
    // Create a minimal config object with just agentTool configuration
    const currentConfig = {
      agentTool: {
        enabled: this.agentToolEnabled,
        ...this.agentToolConfig
      }
    };
    return EnvironmentHandler.checkEnvironmentConflicts(envResult, currentConfig);
  }

  /**
   * Validate AgentTool configuration
   */
  validateAgentToolConfiguration(): {
    valid: boolean;
    errors: string[];
    warnings: string[];
  } {
    const errors: string[] = [];
    const warnings: string[] = [];

    // Validate maxConcurrentAgents
    if (this.agentToolConfig.maxConcurrentAgents < 1 || this.agentToolConfig.maxConcurrentAgents > 10) {
      errors.push('maxConcurrentAgents must be between 1 and 10');
    }

    // Validate defaultAgentType
    const validAgentTypes = ['file-analyst', 'research-agent', 'code-writer', 'shell-executor'];
    if (!validAgentTypes.includes(this.agentToolConfig.defaultAgentType)) {
      errors.push(`defaultAgentType must be one of: ${validAgentTypes.join(', ')}`);
    }

    // Validate timeouts
    if (this.agentToolConfig.defaultTimeoutMs <= 0) {
      errors.push('defaultTimeoutMs must be positive');
    }
    if (this.agentToolConfig.resourceLimits.maxExecutionTimeMs <= 0) {
      errors.push('resourceLimits.maxExecutionTimeMs must be positive');
    }

    // Validate turns
    if (this.agentToolConfig.defaultMaxTurns < 1 || this.agentToolConfig.defaultMaxTurns > 50) {
      errors.push('defaultMaxTurns must be between 1 and 50');
    }

    // Validate context mode
    const validContextModes = ['full', 'partial', 'minimal'];
    if (!validContextModes.includes(this.agentToolConfig.defaultContextMode)) {
      errors.push(`defaultContextMode must be one of: ${validContextModes.join(', ')}`);
    }

    // Validate resource limits
    if (this.agentToolConfig.resourceLimits.memoryLimitMB <= 0 || this.agentToolConfig.resourceLimits.memoryLimitMB > 4096) {
      errors.push('resourceLimits.memoryLimitMB must be between 1 and 4096');
    }
    if (this.agentToolConfig.resourceLimits.tokenLimit <= 0 || this.agentToolConfig.resourceLimits.tokenLimit > 131072) {
      errors.push('resourceLimits.tokenLimit must be between 1 and 131072');
    }

    // Validate log level
    const validLogLevels = ['none', 'summary', 'detailed'];
    if (!validLogLevels.includes(this.agentToolConfig.monitoring.logLevel)) {
      errors.push(`monitoring.logLevel must be one of: ${validLogLevels.join(', ')}`);
    }

    // Validate security configuration
    if (this.agentToolConfig.security.enforceToolWhitelist && 
        this.agentToolConfig.security.allowedTools.length === 0) {
      warnings.push('enforceToolWhitelist is enabled but allowedTools list is empty');
    }

    // Check for blocked tools in allowed tools (conflict)
    const allowedSet = new Set(this.agentToolConfig.security.allowedTools);
    const blockedInAllowed = this.agentToolConfig.security.blockedTools.filter(tool => allowedSet.has(tool));
    if (blockedInAllowed.length > 0) {
      warnings.push(`Tools are both allowed and blocked: ${blockedInAllowed.join(', ')}`);
    }

    // Validate that AgentTool cannot call itself
    if (this.agentToolConfig.security.allowedTools.includes('agent_tool')) {
      errors.push('AgentTool cannot be included in allowedTools (recursion prevention)');
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings
    };
  }

  getProxy(): string | undefined {
    return this.proxy;
  }

  getWorkingDir(): string {
    return this.cwd;
  }

  getBugCommand(): BugCommandSettings | undefined {
    return this.bugCommand;
  }

  getFileService(): FileDiscoveryService {
    if (!this.fileDiscoveryService) {
      this.fileDiscoveryService = new FileDiscoveryService(this.targetDir);
    }
    return this.fileDiscoveryService;
  }

  getUsageStatisticsEnabled(): boolean {
    return this.usageStatisticsEnabled;
  }

  getExtensionContextFilePaths(): string[] {
    return this.extensionContextFilePaths;
  }

  getExperimentalAcp(): boolean {
    return this.experimentalAcp;
  }

  getListExtensions(): boolean {
    return this.listExtensions;
  }

  getExtensions(): GeminiCLIExtension[] {
    return this._extensions;
  }

  getBlockedMcpServers(): Array<{ name: string; extensionName: string }> {
    return this._blockedMcpServers;
  }

  getNoBrowser(): boolean {
    return this.noBrowser;
  }

  isBrowserLaunchSuppressed(): boolean {
    return this.getNoBrowser() || !shouldAttemptBrowserLaunch();
  }

  getSummarizeToolOutputConfig():
    | Record<string, SummarizeToolOutputSettings>
    | undefined {
    return this.summarizeToolOutput;
  }

  getIdeMode(): boolean {
    return this.ideMode;
  }

  getIdeClient(): IdeClient | undefined {
    return this.ideClient;
  }

  getEnableOpenAILogging(): boolean {
    return this.enableOpenAILogging;
  }

  getSamplingParams(): Record<string, unknown> | undefined {
    return this.sampling_params;
  }

  getContentGeneratorTimeout(): number | undefined {
    return this.contentGenerator?.timeout;
  }

  getContentGeneratorMaxRetries(): number | undefined {
    return this.contentGenerator?.maxRetries;
  }

  getSystemPromptMappings():
    | Array<{
        baseUrls?: string[];
        modelNames?: string[];
        template?: string;
      }>
    | undefined {
    return this.systemPromptMappings;
  }

  async getGitService(): Promise<GitService> {
    if (!this.gitService) {
      this.gitService = new GitService(this.targetDir);
      await this.gitService.initialize();
    }
    return this.gitService;
  }

  async createToolRegistry(): Promise<ToolRegistry> {
    const registry = new ToolRegistry(this);

    // helper to create & register core tools that are enabled
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const registerCoreTool = (ToolClass: any, ...args: unknown[]) => {
      const className = ToolClass.name;
      const toolName = ToolClass.Name || className;
      const coreTools = this.getCoreTools();
      const excludeTools = this.getExcludeTools();

      let isEnabled = false;
      if (coreTools === undefined) {
        isEnabled = true;
      } else {
        isEnabled = coreTools.some(
          (tool) =>
            tool === className ||
            tool === toolName ||
            tool.startsWith(`${className}(`) ||
            tool.startsWith(`${toolName}(`),
        );
      }

      if (
        excludeTools?.includes(className) ||
        excludeTools?.includes(toolName)
      ) {
        isEnabled = false;
      }

      if (isEnabled) {
        registry.registerTool(new ToolClass(...args));
      }
    };

    registerCoreTool(LSTool, this);
    registerCoreTool(ReadFileTool, this);
    registerCoreTool(GrepTool, this);
    registerCoreTool(GlobTool, this);
    registerCoreTool(EditTool, this);
    registerCoreTool(WriteFileTool, this);
    registerCoreTool(ReadManyFilesTool, this);
    registerCoreTool(ShellTool, this);
    registerCoreTool(MemoryTool);
    // registerCoreTool(TimeoutTestTool);

    // Register AgentTool if enabled (only if GeminiClient is available)
    if (this.getAgentToolEnabled() && this.geminiClient) {
      const agentTool = new AgentTool(this, this.getGeminiClient(), registry);
      await agentTool.initialize();
      registry.registerTool(agentTool);
    }

    // Register all authentication-dependent tools using AuthToolManager
    const authType = this.getContentGeneratorConfig()?.authType;
    // console.log(`[DEBUG] Config.createToolRegistry - AuthType: ${authType}`);

    this.authToolManager.registerAllTools(registry, authType);

    await registry.discoverAllTools();
    return registry;
  }
}
// Export model constants for use in CLI
export { DEFAULT_GEMINI_FLASH_MODEL };
