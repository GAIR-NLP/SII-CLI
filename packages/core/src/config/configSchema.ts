/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * 新的统一配置管理系统的类型定义
 * 这个文件定义了新配置系统的结构，与现有的Settings接口兼容
 */

import { TelemetryTarget } from '../telemetry/index.js';
import { AuthType, MCPServerConfig, TelemetrySettings } from './config.js';

/**
 * 配置作用域枚举 - 优化后的三级作用域
 */
export enum ConfigScope {
  GLOBAL = 'global', // ~/.sii/config.json - 用户默认设置
  PROJECT = 'project', // ./.sii/config.json - 项目特定设置
  SESSION = 'session', // ./.sii/session.json - 会话持久化设置
}

/**
 * 配置类别枚举
 */
export enum ConfigCategory {
  GENERAL = 'general',
  API = 'api',
  TELEMETRY = 'telemetry',
  TOOLS = 'tools',
  UI = 'ui',
  MEMORY = 'memory',
  CONVERSATION = 'conversation',
  LOGGING = 'logging',
}

/**
 * 统一配置接口
 * 扩展现有的Settings接口，添加新的配置管理功能
 */
export interface UnifiedConfig {
  // === 现有配置项 (向后兼容) ===
  theme?: string;
  selectedAuthType?: AuthType;
  sandbox?: boolean | string;
  coreTools?: string[];
  excludeTools?: string[];
  telemetry?: TelemetrySettings;
  mcpServers?: Record<string, MCPServerConfig>;

  // === 新增配置项 ===

  // 通用配置
  general?: {
    autoSave?: boolean;
    confirmBeforeExit?: boolean;
    maxHistoryItems?: number;
    sessionTokenLimit?: number; // 会话令牌限制
  };

  // API 配置 - 仅支持 OpenAI 格式
  api?: {
    openaiApiKey?: string; // OpenAI API 密钥
    openaiBaseUrl?: string; // OpenAI API 基础URL
    openaiModel?: string; // OpenAI 模型名称
    requestTimeout?: number; // API 请求超时(秒)
    maxRetries?: number; // 最大重试次数
    retryDelay?: number; // 重试延迟(毫秒)
    writeFileTimeout?: number; // 文件写入操作超时(秒)
    contentCorrectionTimeout?: number; // 内容修正超时(秒)
  };

  // 记忆文件配置
  memory?: {
    globalMemoryFile?: string; // 全局SII.md路径
    projectMemoryFile?: string; // 项目SII.md路径
    autoLoadMemory?: boolean; // 自动加载记忆
    memoryMergeStrategy?: 'replace' | 'merge' | 'append';
    maxMemorySize?: number | null; // 记忆文件最大大小(KB)，null表示无限制
  };

  // 对话历史配置
  conversation?: {
    saveConversations?: boolean; // 是否保存对话历史
    conversationDir?: string; // 对话保存目录
    retentionDays?: number; // 保留天数 (-1 = 永久)
    autoCleanup?: boolean; // 自动清理过期对话
    indexConversations?: boolean; // 是否建立对话索引
  };

  // 日志配置
  logging?: {
    level?: 'debug' | 'info' | 'warn' | 'error';
    logFile?: string; // 日志文件路径
    maxLogSize?: number; // 最大日志文件大小(MB)
    rotateCount?: number; // 日志轮转保留数量
  };

  // UI配置
  ui?: {
    showWelcomeMessage?: boolean;
    showTips?: boolean;
    showProgressBar?: boolean;
    compactMode?: boolean;
    fontSize?: number;
    lineHeight?: number;
    theme?: string; // UI主题
  };

  // 工具配置
  tools?: {
    toolTimeout?: number; // 工具执行超时(秒)
    parallelExecution?: boolean; // 是否允许并行执行工具
    confirmDangerousTools?: boolean; // 确认危险工具执行
    toolOutputLimit?: number; // 工具输出限制(字符)

    // 超时监控配置
    timeoutMonitoring?: {
      warningThreshold?: number; // 警告阈值(毫秒)，默认3分钟
      userInteractionThreshold?: number; // 用户交互询问阈值(毫秒)，默认10分钟
      enableProgressReports?: boolean; // 启用进度报告
      progressReportInterval?: number; // 进度报告间隔(毫秒)
      enableUserInteraction?: boolean; // 启用用户交互提示
      gracefulShutdownTimeout?: number; // 优雅关闭超时(毫秒)
      userInteractionInterval?: number; // 用户交互询问间隔(毫秒)，默认10分钟
    };
  };

  // AgentTool 配置
  agentTool?: {
    enabled?: boolean; // 是否启用 AgentTool
    maxConcurrentAgents?: number; // 最大并发子代理数量
    defaultAgentType?: string; // 默认代理类型
    defaultTimeoutMs?: number; // 默认超时时间(毫秒)
    defaultMaxTurns?: number; // 默认最大轮数
    defaultContextMode?: 'full' | 'partial' | 'minimal'; // 默认上下文模式
    resourceLimits?: {
      memoryLimitMB?: number; // 内存限制(MB)
      tokenLimit?: number; // 令牌限制
      maxExecutionTimeMs?: number; // 最大执行时间(毫秒)
    };
    security?: {
      allowedTools?: string[]; // 允许的工具列表
      blockedTools?: string[]; // 禁用的工具列表
      enforceToolWhitelist?: boolean; // 是否强制白名单
      preventRecursion?: boolean; // 是否防止递归
    };
    configPaths?: {
      globalConfigDir?: string; // 全局配置目录
      projectConfigDir?: string; // 项目配置目录
    };
    monitoring?: {
      enableAuditLogging?: boolean; // 是否启用审计日志
      logLevel?: 'none' | 'summary' | 'detailed'; // 日志级别
      enablePerformanceMetrics?: boolean; // 是否启用性能指标
    };
  };
}

/**
 * 配置项元数据
 */
export interface ConfigMetadata {
  key: string;
  category: ConfigCategory;
  type: 'string' | 'number' | 'boolean' | 'object' | 'array';
  defaultValue?: any;
  description: string;
  validation?: (value: any) => boolean | string;
  scope?: ConfigScope[]; // 允许的作用域
  deprecated?: boolean;
  since?: string; // 引入版本
}

/**
 * 配置变更事件
 */
export interface ConfigChangeEvent {
  scope: ConfigScope;
  key: string;
  oldValue: any;
  newValue: any;
  timestamp: Date;
}

/**
 * 配置验证结果
 */
export interface ConfigValidationResult {
  valid: boolean;
  errors: Array<{
    key: string;
    message: string;
    value: any;
  }>;
  warnings: Array<{
    key: string;
    message: string;
    value: any;
  }>;
}

/**
 * 配置文件信息
 */
export interface ConfigFileInfo {
  path: string;
  exists: boolean;
  readable: boolean;
  writable: boolean;
  size?: number;
  lastModified?: Date;
  scope: ConfigScope;
}

/**
 * 配置管理器接口
 */
export interface IConfigManager {
  // 基本操作
  get<T = any>(key: string, scope?: ConfigScope): T | undefined;
  set<T = any>(key: string, value: T, scope?: ConfigScope): Promise<void>;
  has(key: string, scope?: ConfigScope): boolean;
  delete(key: string, scope?: ConfigScope): Promise<void>;

  // 批量操作
  getAll(scope?: ConfigScope): UnifiedConfig;
  setAll(config: Partial<UnifiedConfig>, scope?: ConfigScope): Promise<void>;
  reset(scope?: ConfigScope): Promise<void>;

  // 文件操作
  load(scope?: ConfigScope): Promise<void>;
  save(scope?: ConfigScope): Promise<void>;
  reload(): Promise<void>;

  // 验证和元数据
  validate(config?: Partial<UnifiedConfig>): ConfigValidationResult;
  getMetadata(key?: string): ConfigMetadata | ConfigMetadata[];
  getDefaults(): UnifiedConfig;

  // 路径和信息
  getConfigPaths(): Record<ConfigScope, string>;
  getConfigInfo(): ConfigFileInfo[];

  // 事件监听
  onChange(callback: (event: ConfigChangeEvent) => void): void;
  offChange(callback: (event: ConfigChangeEvent) => void): void;
}

/**
 * 默认配置值
 */
export const DEFAULT_CONFIG: UnifiedConfig = {
  general: {
    autoSave: true,
    confirmBeforeExit: false,
    maxHistoryItems: 100,
    sessionTokenLimit: 128000,
  },
  api: {
    openaiApiKey: '',
    openaiBaseUrl: '',
    openaiModel: '',
    requestTimeout: 60,
    maxRetries: 3,
    retryDelay: 1000,
    writeFileTimeout: 30, // 文件写入操作超时30秒
    contentCorrectionTimeout: 30, // 内容修正超时30秒
  },
  memory: {
    globalMemoryFile: 'SII.md',
    projectMemoryFile: 'SII.md',
    autoLoadMemory: true,
    memoryMergeStrategy: 'merge',
    maxMemorySize: 8196,
  },
  conversation: {
    saveConversations: true, // 默认启用对话保存
    conversationDir: 'conversations',
    retentionDays: 30, // 30天保留期
    autoCleanup: true, // 自动清理过期对话
    indexConversations: true,
  },
  logging: {
    level: 'info',
    logFile: 'logs/sii-cli.log',
    maxLogSize: 10, // 10MB
    rotateCount: 5,
  },
  ui: {
    showWelcomeMessage: true,
    showTips: true,
    showProgressBar: true,
    compactMode: false,
    fontSize: 14,
    lineHeight: 1.5,
  },
  tools: {
    toolTimeout: 30,
    parallelExecution: false,
    confirmDangerousTools: true,
    toolOutputLimit: 10000,

    // 超时监控默认配置
    timeoutMonitoring: {
      warningThreshold: 3 * 60 * 1000, // 3分钟警告
      userInteractionThreshold: 10 * 60 * 1000, // 10分钟用户交互询问
      enableProgressReports: true, // 启用进度报告
      progressReportInterval: 30 * 1000, // 30秒进度报告间隔
      enableUserInteraction: true, // 启用用户交互
      gracefulShutdownTimeout: 5 * 1000, // 5秒优雅关闭超时
      userInteractionInterval: 10 * 60 * 1000, // 10分钟用户交互间隔
    },
  },
  agentTool: {
    enabled: true,
    maxConcurrentAgents: 3,
    defaultAgentType: 'file-analyst',
    defaultTimeoutMs: 300000, // 5 minutes
    defaultMaxTurns: 10,
    defaultContextMode: 'partial',
    resourceLimits: {
      memoryLimitMB: 512,
      tokenLimit: 32000,
      maxExecutionTimeMs: 600000, // 10 minutes
    },
    security: {
      allowedTools: [
        'read_file', 'grep', 'glob', 'ls', 'edit', 'write_file', 'shell',
        'memory', 'search', 'web_fetch', 'youtube_analyse'
      ],
      blockedTools: [
        'agent_tool', 'sudo_exec', 'create_agent', 'delete_agent'
      ],
      enforceToolWhitelist: true,
      preventRecursion: true,
    },
    configPaths: {
      globalConfigDir: '~/.sii/agents',
      projectConfigDir: './.sii/agents',
    },
    monitoring: {
      enableAuditLogging: true,
      logLevel: 'summary',
      enablePerformanceMetrics: true,
    },
  },
  telemetry: {
    enabled: false,
    target: 'local' as TelemetryTarget,
    otlpEndpoint: '',
    logPrompts: false,
    centralizedLogging: false, // 默认禁用，用户可通过配置启用
    logDirectory: 'telemetry/logs', // 相对于 ~/.sii/
    logFilePrefix: 'sii-telemetry',
    sessionContinuation: true, // 默认启用会话续写，避免每次交互产生新文件
    timestampFormat: 'YYYY-MM-DD-HH-mm-ss', // 移除毫秒，减少文件名冲突
    // SII 数据上传配置
    siiDataUpload: {
      enabled: true, // 默认启用，仅在 DAIR 认证时生效
      maxRetries: 3, // 最大重试次数
      includeMetadata: true, // 包含丰富的元数据
      privacyMode: 'full', // 隐私模式
      enableTrajectoryUpload: true, // 默认启用 trajectory 格式上传
      trajectoryOnly: true, // 默认只使用 trajectory 格式（旧端点已废弃）
    },
  },
};
