/**
 * SII CLI特定的文件变化通信协议
 * 定义CLI与VSCode插件之间的数据格式
 */

import { FileChangeType, ChangeSource } from './types';

/**
 * SII CLI文件变化通知的数据格式
 */
export interface SIIFileChangeNotification {
  /** 通知类型标识 */
  type: 'sii-cli-file-change';
  
  /** 时间戳 */
  timestamp: number;
  
  /** 会话ID - 用于关联同一次CLI执行的多个文件变化 */
  sessionId: string;
  
  /** SII CLI命令信息 */
  command: {
    /** 执行的完整命令 */
    full: string;
    /** 主要操作类型 */
    operation: string;
    /** 工作目录 */
    workingDirectory: string;
  };
  
  /** 文件变化列表 */
  changes: SIIFileChange[];
  
  /** 执行状态 */
  status: 'start' | 'progress' | 'complete' | 'error';
  
  /** 可选的错误信息 */
  error?: string;
}

/**
 * 单个文件变化信息
 */
export interface SIIFileChange {
  /** 变化类型 */
  type: FileChangeType;
  
  /** 文件路径（绝对路径） */
  filePath: string;
  
  /** 相对于工作目录的路径 */
  relativePath: string;
  
  /** 文件内容diff（可选，对于大文件可能省略） */
  diff?: SIIFileDiff;
  
  /** 文件统计信息 */
  stats?: {
    /** 文件大小（字节） */
    size: number;
    /** 修改时间 */
    modifiedTime: number;
    /** 行数变化 */
    lineChange?: {
      added: number;
      removed: number;
    };
  };
  
  /** 变化原因/上下文 */
  reason?: string;
}

/**
 * 文件内容差异信息
 */
export interface SIIFileDiff {
  /** 变化前的内容（对于新创建文件为空） */
  before?: string;
  
  /** 变化后的内容（对于删除文件为空） */
  after?: string;
  
  /** 统一格式的diff文本 */
  unified?: string;
  
  /** 差异的行级信息 */
  lines?: Array<{
    type: 'add' | 'remove' | 'context';
    lineNumber: number;
    content: string;
  }>;
}

/**
 * SII CLI文件变化事件的扩展接口
 * 继承原有的FileChange，但添加SII CLI特有信息
 */
export interface SIIEnhancedFileChange {
  /** 基础文件变化信息 */
  base: {
    filePath: string;
    changeType: FileChangeType;
    timestamp: number;
    source: ChangeSource;
  };
  
  /** SII CLI特有的扩展信息 */
  siiContext: {
    /** 会话ID */
    sessionId: string;
    /** 命令信息 */
    command: string;
    /** 操作类型 */
    operation: string;
    /** 差异信息 */
    diff?: SIIFileDiff;
    /** 变化原因 */
    reason?: string;
    /** 🔧 新增：操作ID，用于全链路追踪 */
    operationId?: string;
    /** 🔧 新增：工具调用ID，用于与命令关联 */
    callId?: string;
  };
}

/**
 * HTTP API请求/响应格式
 */
export interface SIIFileChangeRequest {
  notification: SIIFileChangeNotification;
}

export interface SIIFileChangeResponse {
  success: boolean;
  message?: string;
  processedChanges?: number;
}

/**
 * SII CLI会话管理
 */
export interface SIICommandSession {
  /** 唯一会话ID */
  id: string;
  
  /** 开始时间 */
  startTime: number;
  
  /** 命令信息 */
  command: string;
  
  /** 相关的文件变化 */
  fileChanges: SIIFileChange[];
  
  /** 会话状态 */
  status: 'active' | 'completed' | 'failed';
  
  /** 结束时间（如果已结束） */
  endTime?: number;
}

/**
 * 文件变化源标识枚举
 */
export enum EnhancedChangeSource {
  SII_CLI = 'sii-cli',
  USER_MANUAL = 'user',
  GIT_OPERATION = 'git',
  EXTERNAL_TOOL = 'external',
  VSCODE_EXTENSION = 'vscode'
}

/**
 * 配置接口
 */
export interface SIIFileWatcherConfig {
  /** 是否启用SII CLI特定监控 */
  enableSIISpecificMonitoring: boolean;
  
  /** HTTP服务器端口（用于接收CLI通知） */
  httpPort: number;
  
  /** 是否显示详细的diff信息 */
  showDetailedDiffs: boolean;
  
  /** 最大保存的会话数量 */
  maxSessionHistory: number;
  
  /** 是否自动打开重要文件的diff */
  autoOpenImportantDiffs: boolean;
  
  /** 重要文件的模式匹配 */
  importantFilePatterns: string[];
}