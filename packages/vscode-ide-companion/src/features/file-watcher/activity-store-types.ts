/**
 * ActivityStore 统一数据模型类型定义
 * 根据设计文档定义 Session/Command/FileChange/Snapshot 的统一数据模型
 */

import * as vscode from 'vscode';

export interface Session {
  /** 唯一会话ID */
  id: string;
  /** 工作目录根路径 */
  rootUri: vscode.Uri;
  /** 会话类型 */
  type: 'terminal' | 'chat';
  /** 会话状态 */
  status: 'active' | 'closed' | 'preparing';
  /** 创建时间 */
  createdAt: number;
  /** 结束时间 */
  endedAt?: number;
  /** 元数据 */
  metadata: {
    /** 会话名称/描述 */
    name?: string;
    /** 终端ID（仅terminal类型） */
    terminalId?: string;
    /** 最后活跃时间 */
    lastActiveAt: number;
    /** 关联的命令数量 */
    commandCount: number;
    /** 关联的文件变更数量 */
    fileChangeCount: number;
    /** 是否是临时会话（仅用于返回值） */
    isTemporary?: boolean;
    /** 聊天启动命令（仅chat类型） */
    chatStartCommand?: string;
    /** 关闭时间（仅closed状态） */
    closedAt?: number;
    /** 会话结束时间（用于CLI会话） */
    endedAt?: number;
    /** 退出码（用于CLI会话） */
    exitCode?: number;
    /** 是否从CLI启动 */
    startedFromCLI?: boolean;
    /** CLI会话ID（如果从CLI启动） */
    cliSessionId?: string;
    /** 会话类型（terminal/chat） */
    sessionType?: 'terminal' | 'chat';
  };
}

export interface Command {
  /** 唯一命令ID */
  id: string;
  /** 所属会话ID */
  sessionId: string;
  /** 命令文本 */
  text: string;
  /** 命令参数（可选） */
  args?: string[];
  /** 开始时间 */
  startedAt: number;
  /** 结束时间 */
  endedAt?: number;
  /** 完成时间 */
  completedAt?: number;
  /** 执行状态 */
  status: 'pending_confirmation' | 'awaiting_approval' | 'approved' | 'running' | 'executing' | 'success' | 'failed' | 'cancelled';
  /** 影响的文件ID列表 */
  affectedFileIds: string[];
  /** 跨进程关联键（可选） */
  correlationKey?: string;
  /** 元数据 */
  metadata: {
    /** 命令类型（如sii、git等） */
    commandType?: string;
    /** 具体操作类型 */
    operationType?: 'write_file' | 'edit_file' | 'run_shell' | 'other' | 'pending';
    /** 退出码 */
    exitCode?: number;
    /** 错误信息 */
    error?: string;
    /** 处理备注 */
    processingNote?: string;
    /** 一般备注 */
    note?: string;
    /** 命令状态（用于工具调用） */
    status?: 'pending_confirmation' | 'awaiting_approval' | 'approved' | 'running' | 'executing' | 'success' | 'failed' | 'cancelled';
    /** 工具名称（用于工具调用） */
    toolName?: string;
    /** 工具参数（用于工具调用） */
    parameters?: Record<string, any>;
    /** 取消时间（用于工具调用） */
    cancelledAt?: number;
    /** 完成时间（用于工具调用） */
    completedAt?: number;
    /** 失败时间（用于工具调用） */
    failedAt?: number;
    /** 执行结果（用于工具调用） */
    result?: any;
    /** 执行耗时（毫秒） */
    durationMs?: number;
    /** 原始工具调用数据（保存完整参数） */
    rawToolCall?: {
      toolName: string;
      parameters: Record<string, any>;
      timestamp: number;
      callId: string;
    };
    /** 原始工具调用结果数据（保存完整结果） */
    rawToolResult?: {
      result?: any;
      error?: string;
      durationMs?: number;
      timestamp: number;
      status: 'completed' | 'failed';
    };
    /** 文件操作详情 */
    fileOperations?: {
      /** 目标文件列表 */
      targetFiles: string[];
      /** 操作类型 */
      operationType: 'create' | 'modify' | 'delete' | 'rename';
      /** 操作描述 */
      description?: string;
    };
    /** 操作的具体增量差异数据（用于精确显示每次操作的变更） */
    operationDiff?: {
      /** 影响的文件路径 */
      filePath: string;
      /** 操作前的文件内容 */
      before: string;
      /** 操作后的文件内容 */
      after: string;
      /** 变更类型 */
      changeType: 'created' | 'modified' | 'deleted';
      /** 是否为新文件创建 */
      isNewFile?: boolean;
      /** 操作时间戳 */
      timestamp: number;
    };
  };
}

export interface FileChange {
  /** 唯一变更ID */
  id: string;
  /** 文件URI */
  fileUri: vscode.Uri;
  /** 变更类型 */
  changeType: 'add' | 'modify' | 'delete' | 'rename';
  /** 变更时间戳 */
  timestamp: number;
  /** 变更源（简化为两种类型） */
  source: 'CLI' | 'USER';
  /** 数据可信度级别 */
  trustLevel: 'CLI_CONFIRMED' | 'USER_MANUAL' | 'REJECTED';
  /** 所属会话ID（可选） */
  sessionId?: string;
  /** 所属命令ID（可选） */
  commandId?: string;
  /** 变更前文件hash（可选） */
  beforeHash?: string;
  /** 变更后文件hash（可选） */
  afterHash?: string;
  /** 文件大小 */
  size: number;
  /** 原始文件内容（变更前） */
  originalContent?: string;
  /** 新文件内容（变更后） */
  newContent?: string;
  /** Diff元数据（可选） */
  diffMeta?: {
    /** 添加的行数 */
    linesAdded?: number;
    /** 删除的行数 */
    linesDeleted?: number;
    /** 是否为二进制文件 */
    isBinary?: boolean;
  };
  /** 重命名相关（仅rename类型） */
  renameInfo?: {
    /** 原文件URI */
    fromUri: vscode.Uri;
    /** 目标文件URI */
    toUri: vscode.Uri;
  };
  /** 拒绝原因（仅当trustLevel为REJECTED时） */
  rejectionReason?: string;
  /** 会话内文件状态（用于会话内文件变化追踪） */
  sessionFileState?: {
    /** 是否为会话内首次变更 */
    isFirstChange: boolean;
    /** 是否为最新变更 */
    isLatestChange: boolean;
    /** 会话开始时的文件hash */
    initialHash?: string;
    /** 当前文件hash */
    currentHash?: string;
    /** 会话内变更序号 */
    changeSequence?: number;
  };
}

export interface Snapshot {
  /** 唯一快照ID */
  id: string;
  /** 所属会话ID（可选） */
  sessionId?: string;
  /** 快照名称 */
  name: string;
  /** 创建时间 */
  createdAt: number;
  /** 触发方式 */
  trigger: 'auto' | 'manual' | 'checkpoint';
  /** 基础快照ID（增量快照用） */
  baseSnapshotId?: string;
  /** 文件对象映射 */
  fileBlobs: Map<string, string>; // fileUri -> objectHash
  /** 快照范围 */
  scope: 'workspace' | 'subset';
  /** 备注说明 */
  note?: string;
  /** 元数据 */
  metadata: {
    /** 是否为固定快照（防止GC） */
    pinned: boolean;
    /** 文件数量 */
    fileCount: number;
    /** 总大小（字节） */
    totalSize: number;
    /** 关联的命令ID列表 */
    relatedCommandIds: string[];
  };
}

/** 查询过滤器 */
export interface QueryFilter {
  /** 会话ID筛选 */
  sessionId?: string;
  /** 命令ID筛选 */
  commandId?: string;
  /** 文件路径筛选 */
  filePath?: string;
  /** 变更源筛选 */
  source?: 'CLI' | 'USER';
  /** 时间范围筛选 */
  timeRange?: {
    start: number;
    end: number;
  };
  /** 状态筛选 */
  status?: string;
  /** 限制数量 */
  limit?: number;
  /** 排序方式 */
  orderBy?: 'timestamp' | 'createdAt';
  /** 排序方向 */
  orderDirection?: 'asc' | 'desc';
}

/** 统计信息 */
export interface ActivityStats {
  /** 会话统计 */
  sessions: {
    total: number;
    active: number;
    byType: Record<string, number>;
  };
  /** 命令统计 */
  commands: {
    total: number;
    running: number;
    byStatus: Record<string, number>;
  };
  /** 文件变更统计 */
  fileChanges: {
    total: number;
    bySource: Record<string, number>;
    byType: Record<string, number>;
  };
  /** 快照统计 */
  snapshots: {
    total: number;
    totalSize: number;
    byTrigger: Record<string, number>;
  };
  /** Phase 3: 并发统计信息 */
  concurrency: {
    multipleActiveSessions: number;
    sessionCollisions: number;
    confidenceThresholdFails: number;
    lastCollisionTime: number;
  };
}

/** 事件类型定义 */
export interface ActivityStoreEvents {
  /** 会话相关事件 */
  sessionCreated: Session;
  sessionUpdated: Session;
  sessionClosed: Session;
  
  /** 命令相关事件 */
  commandStarted: Command;
  commandCompleted: Command;
  commandFailed: Command;
  
  /** 文件变更事件 */
  fileChanged: FileChange;
  
  /** 快照相关事件 */
  snapshotCreated: Snapshot;
  snapshotDeleted: string; // snapshotId
  
  /** 数据变更通知 */
  dataChanged: {
    type: 'session' | 'command' | 'fileChange' | 'snapshot';
    operation: 'create' | 'update' | 'delete';
    id: string;
  };
}

/** ActivityStore 接口定义 */
export interface IActivityStore {
  // === Session 管理 ===
  upsertSession(session: Session): void;
  getSession(sessionId: string): Session | undefined;
  getSessions(filter?: Partial<QueryFilter>): Session[];
  endSession(sessionId: string, endedAt?: number): void;

  // === Command 管理 ===
  startCommand(command: Omit<Command, 'status' | 'affectedFileIds'>): Command;
  endCommand(commandId: string, status: 'success' | 'failed' | 'cancelled' | 'pending_confirmation' | 'awaiting_approval' | 'approved' | 'executing', metadata?: Partial<Command['metadata']>): void;
  getCommand(commandId: string): Command | undefined;
  getCommands(filter?: Partial<QueryFilter>): Command[];

  // === FileChange 管理 ===
  recordFileChange(change: FileChange): void;
  getFileChange(id: string): FileChange | undefined;
  getFileChanges(filter?: Partial<QueryFilter>): FileChange[];
  getFileChangesByFile(fileUri: vscode.Uri, sessionId?: string): FileChange[];

  // === Snapshot 管理 ===
  createSnapshot(snapshot: Snapshot): void;
  getSnapshot(snapshotId: string): Snapshot | undefined;
  getSnapshots(filter?: Partial<QueryFilter>): Snapshot[];
  deleteSnapshot(snapshotId: string): void;

  // === 统计和查询 ===
  getStats(): ActivityStats;
  clear(): void;
  
  // === 维护和清理 ===
  autoEndStaleCommands(): void;
  cleanupExpiredDedupeRecords(): void;
  
  // === 事件系统 ===
  on<K extends keyof ActivityStoreEvents>(event: K, listener: (data: ActivityStoreEvents[K]) => void): void;
  off<K extends keyof ActivityStoreEvents>(event: K, listener: (data: ActivityStoreEvents[K]) => void): void;
  emit<K extends keyof ActivityStoreEvents>(event: K, data: ActivityStoreEvents[K]): void;

  // === 持久化 ===
  exportData(): string;
  importData(jsonData: string): void;
  
  // === Phase 4: 会话恢复和轨迹管理预留接口 ===
  // 这些方法将在 Phase 4 中实现
  createRestorePoint?(sessionId: string, name: string): Promise<string>;
  getConversationMessages?(sessionId: string): ConversationMessage[];
  recordConversationMessage?(message: ConversationMessage): void;
}

/** 兼容现有 FileChange 的适配器类型 */
export interface LegacyFileChange {
  filePath: string;
  changeType: 'created' | 'modified' | 'deleted';
  timestamp: number;
  originalContent?: string;
  newContent?: string;
  source: 'sii-cli' | 'user' | 'external';
  size: number;
}

/** 现有 SIICommandSession 的适配器类型 */
export interface LegacySIICommandSession {
  command: string;
  startTime: number;
  endTime?: number;
  status: 'active' | 'completed' | 'failed';
  fileChanges: any[];
}

// =============================
// Phase 4: 会话恢复和对话轨迹接口预留
// =============================

/** 对话消息类型 */
export interface ConversationMessage {
  /** 消息ID */
  id: string;
  /** 所属会话ID */
  sessionId: string;
  /** 消息发送方 */
  role: 'user' | 'assistant' | 'system';
  /** 消息内容 */
  content: string;
  /** 消息时间戳 */
  timestamp: number;
  /** 消息类型 */
  type: 'text' | 'command' | 'file_operation' | 'system_event';
  /** 关联的命令ID（可选） */
  commandId?: string;
  /** 关联的文件变更ID列表（可选） */
  fileChangeIds?: string[];
  /** 元数据 */
  metadata?: {
    /** 工具调用信息 */
    toolCalls?: Array<{
      name: string;
      parameters: Record<string, any>;
      result?: any;
    }>;
    /** 上下文信息 */
    context?: Record<string, any>;
  };
}

/** 对话轨迹 */
export interface ConversationTrajectory {
  /** 轨迹ID */
  id: string;
  /** 所属会话ID */
  sessionId: string;
  /** 轨迹名称 */
  name: string;
  /** 创建时间 */
  createdAt: number;
  /** 开始时间 */
  startTime: number;
  /** 结束时间 */
  endTime?: number;
  /** 消息序列 */
  messages: ConversationMessage[];
  /** 轨迹状态 */
  status: 'active' | 'completed' | 'interrupted';
  /** 关联的快照ID列表 */
  snapshotIds: string[];
  /** 元数据 */
  metadata: {
    /** 轨迹类型 */
    type: 'chat' | 'command_session' | 'mixed';
    /** 参与者数量 */
    participantCount: number;
    /** 消息总数 */
    messageCount: number;
    /** 涉及的文件数量 */
    affectedFileCount: number;
  };
}

/** 会话恢复点 */
export interface SessionRestorePoint {
  /** 恢复点ID */
  id: string;
  /** 所属会话ID */
  sessionId: string;
  /** 恢复点名称 */
  name: string;
  /** 创建时间 */
  createdAt: number;
  /** 恢复点类型 */
  type: 'manual' | 'auto' | 'checkpoint' | 'error_recovery';
  /** 会话状态快照 */
  sessionState: {
    /** 当前工作目录 */
    workingDirectory: string;
    /** 活跃命令列表 */
    activeCommands: string[];
    /** 环境变量 */
    environment: Record<string, string>;
    /** 上下文状态 */
    contextState: Record<string, any>;
  };
  /** 文件系统快照ID */
  filesystemSnapshotId?: string;
  /** 对话轨迹ID */
  conversationTrajectoryId?: string;
  /** 元数据 */
  metadata: {
    /** 触发原因 */
    triggerReason?: string;
    /** 是否自动创建 */
    autoCreated: boolean;
    /** 关联的错误信息 */
    errorContext?: string;
  };
}

/** 会话恢复选项 */
export interface SessionRestoreOptions {
  /** 是否恢复文件系统状态 */
  restoreFiles?: boolean;
  /** 是否恢复环境变量 */
  restoreEnvironment?: boolean;
  /** 是否恢复对话历史 */
  restoreConversation?: boolean;
  /** 是否恢复活跃命令 */
  restoreActiveCommands?: boolean;
  /** 目标恢复时间点 */
  targetTimestamp?: number;
  /** 部分恢复的文件列表 */
  specificFiles?: string[];
}

/** 轨迹回放选项 */
export interface TrajectoryReplayOptions {
  /** 回放速度倍数 */
  speedMultiplier?: number;
  /** 是否跳过系统消息 */
  skipSystemMessages?: boolean;
  /** 是否执行工具调用 */
  executeToolCalls?: boolean;
  /** 回放范围 */
  timeRange?: {
    start: number;
    end: number;
  };
  /** 回放模式 */
  mode: 'full' | 'messages_only' | 'commands_only';
}

/** 会话恢复管理器接口 (Phase 4 预留) */
export interface ISessionRecoveryManager {
  // === 恢复点管理 ===
  createRestorePoint(sessionId: string, name: string, type: SessionRestorePoint['type']): Promise<SessionRestorePoint>;
  getRestorePoints(sessionId?: string): SessionRestorePoint[];
  deleteRestorePoint(restorePointId: string): Promise<void>;
  
  // === 会话恢复 ===
  restoreSession(restorePointId: string, options?: SessionRestoreOptions): Promise<Session>;
  canRestoreSession(restorePointId: string): Promise<boolean>;
  
  // === 对话轨迹管理 ===
  createTrajectory(sessionId: string, name: string): ConversationTrajectory;
  recordMessage(trajectoryId: string, message: ConversationMessage): void;
  getTrajectories(sessionId?: string): ConversationTrajectory[];
  
  // === 轨迹回放 ===
  replayTrajectory(trajectoryId: string, options: TrajectoryReplayOptions): Promise<void>;
  exportTrajectory(trajectoryId: string, format: 'json' | 'markdown'): Promise<string>;
  
  // === 事件监听 ===
  onRestorePointCreated(listener: (restorePoint: SessionRestorePoint) => void): void;
  onSessionRestored(listener: (session: Session, restorePoint: SessionRestorePoint) => void): void;
  onTrajectoryRecorded(listener: (trajectory: ConversationTrajectory) => void): void;
}

/** 对话轨迹记录器接口 (Phase 4 预留) */
export interface IConversationRecorder {
  // === 记录管理 ===
  startRecording(sessionId: string, trajectoryName?: string): ConversationTrajectory;
  stopRecording(trajectoryId: string): void;
  pauseRecording(trajectoryId: string): void;
  resumeRecording(trajectoryId: string): void;
  
  // === 消息记录 ===
  recordUserMessage(trajectoryId: string, content: string, metadata?: any): void;
  recordAssistantMessage(trajectoryId: string, content: string, toolCalls?: any[]): void;
  recordSystemEvent(trajectoryId: string, event: string, details: any): void;
  recordCommandExecution(trajectoryId: string, commandId: string): void;
  recordFileChange(trajectoryId: string, fileChangeId: string): void;
  
  // === 轨迹分析 ===
  analyzeTrajectory(trajectoryId: string): Promise<{
    messageStats: { total: number; byRole: Record<string, number> };
    commandStats: { total: number; successful: number; failed: number };
    fileChangeStats: { total: number; byType: Record<string, number> };
    duration: number;
  }>;
  
  // === 导出功能 ===
  exportAsMarkdown(trajectoryId: string): Promise<string>;
  exportAsJSON(trajectoryId: string): Promise<string>;
}