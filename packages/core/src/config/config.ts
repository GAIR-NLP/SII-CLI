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
import { DAIRCognitionsTool } from '../tools/dair-cognitions.js';
import { DAIRHybridSearchTool } from '../tools/dair-hybrid-search.js';
import { DAIRWebFetchTool } from '../tools/dair-web-fetch.js';
import { DAIRWebSearchTool } from '../tools/dair-web-search.js';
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
import { ToolRegistry } from '../tools/tool-registry.js';
import { WebFetchTool } from '../tools/web-fetch.js';
import { WebSearchTool } from '../tools/web-search.js';
import { WriteFileTool } from '../tools/write-file.js';
import { shouldAttemptBrowserLaunch } from '../utils/browser.js';
import { getProjectTempDir } from '../utils/paths.js';
import { DEFAULT_CONFIG } from './configSchema.js';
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
    enabled?: boolean; // 是否启用 SII 数据上传 (默认: true，仅在 DAIR 认证时生效)
    maxRetries?: number; // 最大重试次数 (默认: 3)
    includeMetadata?: boolean; // 是否包含丰富的元数据 (默认: true)
    privacyMode?: 'full' | 'minimal' | 'none'; // 隐私模式 (默认: 'full')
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
  checkpointing?: boolean;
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
  constructor(params: ConfigParameters) {
    this.sessionId = params.sessionId;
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
    this.proxy = params.proxy;
    this.cwd = params.cwd ?? process.cwd();
    this.fileDiscoveryService = params.fileDiscoveryService ?? null;
    this.bugCommand = params.bugCommand;
    this.model = params.model;
    this.extensionContextFilePaths = params.extensionContextFilePaths ?? [];
    this.maxSessionTurns = params.maxSessionTurns ?? -1;
    this.sessionTokenLimit = params.sessionTokenLimit ?? 128000;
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

    if (params.contextFileName) {
      setGeminiMdFilename(params.contextFileName);
    }

    if (this.telemetrySettings.enabled) {
      initializeTelemetry(this);
    }

    // Usage statistics collection completely disabled - Google Clearcut removed
    // console.log('Data collection is disabled (Google Clearcut removed).');
  }

  async initialize(): Promise<void> {
    // Initialize centralized FileDiscoveryService
    this.getFileService();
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

    // Reset the session flag since we're explicitly changing auth and using default model
    this.modelSwitchedDuringSession = false;
  }

  /**
   * Refresh search tools based on current authentication type
   */
  private async refreshSearchTools(): Promise<void> {
    if (!this.toolRegistry) {
      return;
    }

    // Remove existing search tools
    const searchToolNames = ['dair_web_search', 'google_web_search'];
    for (const toolName of searchToolNames) {
      if (this.toolRegistry.getTool(toolName)) {
        this.toolRegistry.unregisterTool(toolName);
      }
    }

    // Register the appropriate search tool based on auth type and availability
    const authType = this.getContentGeneratorConfig()?.authType;
    const searchTool = this.selectBestSearchTool(authType);
    this.toolRegistry.registerTool(searchTool);

    // Update the client with the new tools
    if (this.geminiClient) {
      await this.geminiClient.setTools();
    }
  }

  /**
   * Refresh web fetch tools based on current authentication type
   */
  private async refreshWebFetchTools(): Promise<void> {
    if (!this.toolRegistry) {
      return;
    }

    // Remove existing web fetch tools
    const webFetchToolNames = ['dair_web_fetch', 'web_fetch'];
    for (const toolName of webFetchToolNames) {
      if (this.toolRegistry.getTool(toolName)) {
        this.toolRegistry.unregisterTool(toolName);
      }
    }

    // Register the appropriate web fetch tool based on auth type and availability
    const authType = this.getContentGeneratorConfig()?.authType;
    const webFetchTool = this.selectBestWebFetchTool(authType);
    this.toolRegistry.registerTool(webFetchTool);

    // Update the client with the new tools
    if (this.geminiClient) {
      await this.geminiClient.setTools();
    }
  }

  /**
   * Refresh cognitions tools based on current authentication type
   */
  private async refreshCognitionsTools(): Promise<void> {
    if (!this.toolRegistry) {
      return;
    }

    // Remove existing cognitions tool
    const cognitionsToolName = 'dair_cognitions';
    if (this.toolRegistry.getTool(cognitionsToolName)) {
      this.toolRegistry.unregisterTool(cognitionsToolName);
    }

    // Register the cognitions tool if DAIR authentication is available
    const authType = this.getContentGeneratorConfig()?.authType;
    const cognitionsTool = this.selectCognitionsTool(authType);
    console.log(
      `[DEBUG] refreshCognitionsTools - AuthType: ${authType}, CognitionsTool: ${cognitionsTool ? 'Created' : 'Not created'}`,
    );
    if (cognitionsTool) {
      console.log(
        `[DEBUG] Registering cognitions tool: ${cognitionsTool.name}`,
      );
      this.toolRegistry.registerTool(cognitionsTool);
    }

    // Update the client with the new tools
    if (this.geminiClient) {
      await this.geminiClient.setTools();
    }
  }

  /**
   * Refresh hybrid search tools based on current authentication type
   */
  private async refreshHybridSearchTools(): Promise<void> {
    if (!this.toolRegistry) {
      return;
    }

    // Remove existing hybrid search tool
    const hybridSearchToolName = 'dair_hybrid_search';
    if (this.toolRegistry.getTool(hybridSearchToolName)) {
      this.toolRegistry.unregisterTool(hybridSearchToolName);
    }

    // Register the hybrid search tool if DAIR authentication is available
    const authType = this.getContentGeneratorConfig()?.authType;
    const hybridSearchTool = this.selectHybridSearchTool(authType);
    console.log(
      `[DEBUG] refreshHybridSearchTools - AuthType: ${authType}, HybridSearchTool: ${hybridSearchTool ? 'Created' : 'Not created'}`,
    );
    if (hybridSearchTool) {
      console.log(
        `[DEBUG] Registering hybrid search tool: ${hybridSearchTool.name}`,
      );
      this.toolRegistry.registerTool(hybridSearchTool);
    }

    // Update the client with the new tools
    if (this.geminiClient) {
      await this.geminiClient.setTools();
    }
  }

  /**
   * Refresh all authentication-dependent tools based on current authentication type
   */
  private async refreshAuthDependentTools(): Promise<void> {
    await this.refreshSearchTools();
    await this.refreshWebFetchTools();
    await this.refreshCognitionsTools();
    await this.refreshHybridSearchTools();
  }

  /**
   * Select the best available search tool based on authentication type and environment
   */
  private selectBestSearchTool(
    authType?: AuthType,
  ): WebSearchTool | DAIRWebSearchTool {
    // Priority 1: DAIR search if user is authenticated with DAIR
    if (authType === AuthType.USE_DAIR) {
      return new DAIRWebSearchTool(this);
    }

    // Priority 2: Google search for all other auth types
    // Note: DuckDuckGo has been temporarily disabled due to severe rate limiting issues
    if (
      authType !== AuthType.USE_GEMINI &&
      authType !== AuthType.USE_VERTEX_AI &&
      authType !== AuthType.LOGIN_WITH_GOOGLE &&
      authType !== AuthType.CLOUD_SHELL
    ) {
    }
    return new WebSearchTool(this);
  }

  /**
   * Select the best available web fetch tool based on authentication type and environment
   */
  private selectBestWebFetchTool(
    authType?: AuthType,
  ): WebFetchTool | DAIRWebFetchTool {
    // Priority 1: DAIR web fetch if user is authenticated with DAIR
    if (authType === AuthType.USE_DAIR) {
      return new DAIRWebFetchTool(this);
    }

    // Priority 2: Standard web fetch for all other auth types
    return new WebFetchTool(this);
  }

  /**
   * Select the DAIR cognitions tool if user is authenticated with DAIR
   */
  private selectCognitionsTool(authType?: AuthType): DAIRCognitionsTool | null {
    // console.log(
    //   `[DEBUG] selectCognitionsTool called with authType: ${authType}`,
    // );
    // console.log(`[DEBUG] AuthType.USE_DAIR: ${AuthType.USE_DAIR}`);

    // Only available when authenticated with DAIR
    if (authType === AuthType.USE_DAIR) {
      // console.log(`[DEBUG] Creating DAIRCognitionsTool instance`);
      return new DAIRCognitionsTool(this);
    }

    // console.log(`[DEBUG] AuthType does not match USE_DAIR, returning null`);
    // Not available for other auth types
    return null;
  }

  /**
   * Select the DAIR hybrid search tool if user is authenticated with DAIR
   */
  private selectHybridSearchTool(authType?: AuthType): DAIRHybridSearchTool | null {
    // Only available when authenticated with DAIR
    if (authType === AuthType.USE_DAIR) {
      return new DAIRHybridSearchTool(this);
    }

    // Not available for other auth types
    return null;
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

    if (authType === AuthType.USE_DAIR) {
      return {
        name: 'DAIR Search',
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
          ? 'For enhanced search capabilities, consider using DAIR authentication'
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

    if (authType === AuthType.USE_DAIR) {
      return {
        name: 'DAIR Web Fetch',
        description: 'Enhanced web content fetching service via DAIR backend',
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
          ? 'For enhanced web fetching capabilities, consider using DAIR authentication'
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
    return this.sessionTokenLimit;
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

  getSIIDataUploadSettings() {
    return {
      enabled: this.getSIIDataUploadEnabled(),
      maxRetries: this.getSIIDataUploadMaxRetries(),
      includeMetadata: this.getSIIDataUploadIncludeMetadata(),
      privacyMode: this.getSIIDataUploadPrivacyMode(),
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

    // Smart tool selection based on authentication type
    const authType = this.getContentGeneratorConfig()?.authType;

    // Smart search tool selection
    const searchTool = this.selectBestSearchTool(authType);
    registry.registerTool(searchTool);

    // Smart web fetch tool selection
    const webFetchTool = this.selectBestWebFetchTool(authType);
    registry.registerTool(webFetchTool);
    // console.log(
    //   `[DEBUG] AuthType: ${authType}, WebFetchTool: ${webFetchTool.name}`,
    // );

    // DAIR cognitions tool (only available with DAIR authentication)
    const cognitionsTool = this.selectCognitionsTool(authType);
    // console.log(
    //   `[DEBUG] AuthType: ${authType}, CognitionsTool: ${cognitionsTool ? 'Created' : 'Not created'}`,
    // );
    if (cognitionsTool) {
      console.log(
        `[DEBUG] Registering cognitions tool: ${cognitionsTool.name}`,
      );
      registry.registerTool(cognitionsTool);
    }

    // DAIR hybrid search tool (only available with DAIR authentication)
    const hybridSearchTool = this.selectHybridSearchTool(authType);
    console.log(
      `[DEBUG] AuthType: ${authType}, HybridSearchTool: ${hybridSearchTool ? 'Created' : 'Not created'}`,
    );
    if (hybridSearchTool) {
      console.log(
        `[DEBUG] Registering hybrid search tool: ${hybridSearchTool.name}`,
      );
      registry.registerTool(hybridSearchTool);
    }

    await registry.discoverAllTools();
    return registry;
  }
}
// Export model constants for use in CLI
export { DEFAULT_GEMINI_FLASH_MODEL };
