/**
 * ActivityStore 统一数据存储实现
 * 替换现有的 FileChangeHistory，提供统一的会话中心化数据管理
 */

import { EventEmitter } from 'events';
import * as path from 'path';
import * as vscode from 'vscode';
import {
    ActivityStats,
    Command,
    FileChange,
    IActivityStore,
    LegacyFileChange,
    LegacySIICommandSession,
    QueryFilter,
    Session,
    Snapshot
} from './activity-store-types';

export class ActivityStore extends EventEmitter implements IActivityStore {
  private sessions = new Map<string, Session>();
  private commands = new Map<string, Command>();
  private fileChanges = new Map<string, FileChange>();
  private snapshots = new Map<string, Snapshot>();
  
  /** 简化的并发监控状态 - 真正的UUID大幅减少了复杂性 */
  private concurrencyStats = {
    multipleActiveSessions: 0,
    sessionCollisions: 0,
    confidenceThresholdFails: 0,
    lastCollisionTime: 0
  };
  
  /** 配置选项 */
  private readonly maxEntries: {
    sessions: number;
    commands: number;
    fileChanges: number;
    snapshots: number;
  };

  constructor(
    private readonly logger: (message: string) => void,
    maxEntries = {
      sessions: 100,
      commands: 500, 
      fileChanges: 1000,
      snapshots: 50
    }
  ) {
    super();
    this.maxEntries = maxEntries;
    this.logger('ActivityStore initialized');
  }

  // === Session 管理 ===
  
  upsertSession(session: Session): void {
    const existing = this.sessions.get(session.id);
    this.sessions.set(session.id, session);
    
    // 维护数量限制
    this.maintainLimit(this.sessions, this.maxEntries.sessions);
    
    if (existing) {
      this.emit('sessionUpdated', session);
      this.emit('dataChanged', { type: 'session', operation: 'update', id: session.id });
    } else {
      this.emit('sessionCreated', session);
      this.emit('dataChanged', { type: 'session', operation: 'create', id: session.id });
    }
    
    this.logger(`Session upserted: ${session.id} (${session.type})`);
  }

  getSession(sessionId: string): Session | undefined {
    return this.sessions.get(sessionId);
  }

  getSessions(filter?: Partial<QueryFilter>): Session[] {
    let sessions = Array.from(this.sessions.values());
    
    if (filter) {
      sessions = this.applySessionFilter(sessions, filter);
    }
    
    return this.applySorting(sessions, filter?.orderBy || 'createdAt', filter?.orderDirection);
  }

  endSession(sessionId: string, endedAt = Date.now()): void {
    const session = this.sessions.get(sessionId);
    if (!session) {
      this.logger(`Cannot end session: ${sessionId} not found`);
      return;
    }

    const updatedSession: Session = {
      ...session,
      status: 'closed',
      endedAt
    };

    this.upsertSession(updatedSession);
    this.emit('sessionClosed', updatedSession);
    this.logger(`Session ended: ${sessionId}`);
  }

  // === Command 管理 ===

  startCommand(command: Omit<Command, 'status' | 'affectedFileIds'>): Command {
    const fullCommand: Command = {
      ...command,
      status: 'running',
      affectedFileIds: []
    };

    this.commands.set(fullCommand.id, fullCommand);
    
    // 维护数量限制
    this.maintainLimit(this.commands, this.maxEntries.commands);
    
    // 更新会话的命令计数
    this.updateSessionCommandCount(fullCommand.sessionId);
    
    this.emit('commandStarted', fullCommand);
    this.emit('dataChanged', { type: 'command', operation: 'create', id: fullCommand.id });
    
    this.logger(`Command started: ${fullCommand.id} in session ${fullCommand.sessionId}`);
    return fullCommand;
  }

  endCommand(commandId: string, status: 'success' | 'failed' | 'cancelled', metadata?: Partial<Command['metadata']>): void {
    const command = this.commands.get(commandId);
    if (!command) {
      this.logger(`Cannot end command: ${commandId} not found`);
      return;
    }

    const updatedCommand: Command = {
      ...command,
      status,
      endedAt: Date.now(),
      metadata: { ...command.metadata, ...metadata }
    };

    this.commands.set(commandId, updatedCommand);
    
    if (status === 'success') {
      this.emit('commandCompleted', updatedCommand);
    } else {
      this.emit('commandFailed', updatedCommand);
    }
    
    this.emit('dataChanged', { type: 'command', operation: 'update', id: commandId });
    this.logger(`Command ended: ${commandId} with status ${status}`);
  }

  getCommand(commandId: string): Command | undefined {
    return this.commands.get(commandId);
  }

  getCommands(filter?: Partial<QueryFilter>): Command[] {
    let commands = Array.from(this.commands.values());
    
    if (filter) {
      commands = this.applyCommandFilter(commands, filter);
    }
    
    return this.applySorting(commands, filter?.orderBy || 'startedAt', filter?.orderDirection);
  }

  // === FileChange 管理 ===

  recordFileChange(change: FileChange): void {
    // 🔧 调试：检查输入数据
    this.logger(`[ACTIVITY-STORE] Recording file change: ${change.fileUri.fsPath}`);
    this.logger(`[ACTIVITY-STORE] Input originalContent: ${!!change.originalContent} (${change.originalContent?.length || 0} chars)`);
    this.logger(`[ACTIVITY-STORE] Input newContent: ${!!change.newContent} (${change.newContent?.length || 0} chars)`);

    // 增强的关联处理：在记录之前自动推断关联关系
    const enhancedChange = this.enhanceFileChangeWithAssociations(change);

    // 🔧 调试：检查增强后的数据
    this.logger(`[ACTIVITY-STORE] Enhanced originalContent: ${!!enhancedChange.originalContent} (${enhancedChange.originalContent?.length || 0} chars)`);
    this.logger(`[ACTIVITY-STORE] Enhanced newContent: ${!!enhancedChange.newContent} (${enhancedChange.newContent?.length || 0} chars)`);

    // 基于ID的智能去重检查
    if (this.isDuplicateFileChange(enhancedChange)) {
      this.logger(`Skipping duplicate file change: ${enhancedChange.fileUri.fsPath} (${this.getDedupeKey(enhancedChange)})`);
      return;
    }

    this.fileChanges.set(enhancedChange.id, enhancedChange);

    // 🔧 调试：检查存储后的数据
    const storedChange = this.fileChanges.get(enhancedChange.id);
    this.logger(`[ACTIVITY-STORE] Stored originalContent: ${!!storedChange?.originalContent} (${storedChange?.originalContent?.length || 0} chars)`);
    this.logger(`[ACTIVITY-STORE] Stored newContent: ${!!storedChange?.newContent} (${storedChange?.newContent?.length || 0} chars)`);
    
    // 维护数量限制
    this.maintainLimit(this.fileChanges, this.maxEntries.fileChanges);
    
    // 更新相关命令的 affectedFileIds
    if (enhancedChange.commandId) {
      this.updateCommandAffectedFiles(enhancedChange.commandId, enhancedChange.id);
    }
    
    // 更新会话的文件变更计数
    if (enhancedChange.sessionId) {
      this.updateSessionFileChangeCount(enhancedChange.sessionId);
    }
    
    this.emit('fileChanged', enhancedChange);
    this.emit('dataChanged', { type: 'fileChange', operation: 'create', id: enhancedChange.id });
    
    this.logger(`File change recorded: ${enhancedChange.fileUri.fsPath} (${enhancedChange.changeType}) -> session: ${enhancedChange.sessionId || 'none'}, command: ${enhancedChange.commandId || 'none'}`);
  }

  /**
   * 根据ID获取单个文件变更记录
   */
  getFileChange(id: string): FileChange | undefined {
    return this.fileChanges.get(id);
  }

  getFileChanges(filter?: Partial<QueryFilter>): FileChange[] {
    let changes = Array.from(this.fileChanges.values());
    
    if (filter) {
      changes = this.applyFileChangeFilter(changes, filter);
    }
    
    return this.applySorting(changes, filter?.orderBy || 'timestamp', filter?.orderDirection);
  }

  getFileChangesByFile(fileUri: vscode.Uri, sessionId?: string): FileChange[] {
    return this.getFileChanges({
      filePath: fileUri.fsPath,
      sessionId
    });
  }

  // === Snapshot 管理 ===

  createSnapshot(snapshot: Snapshot): void {
    this.snapshots.set(snapshot.id, snapshot);
    
    // 维护数量限制
    this.maintainLimit(this.snapshots, this.maxEntries.snapshots);
    
    this.emit('snapshotCreated', snapshot);
    this.emit('dataChanged', { type: 'snapshot', operation: 'create', id: snapshot.id });
    
    this.logger(`Snapshot created: ${snapshot.id} (${snapshot.name})`);
  }

  getSnapshot(snapshotId: string): Snapshot | undefined {
    return this.snapshots.get(snapshotId);
  }

  getSnapshots(filter?: Partial<QueryFilter>): Snapshot[] {
    let snapshots = Array.from(this.snapshots.values());
    
    if (filter) {
      snapshots = this.applySnapshotFilter(snapshots, filter);
    }
    
    return this.applySorting(snapshots, filter?.orderBy || 'createdAt', filter?.orderDirection);
  }

  deleteSnapshot(snapshotId: string): void {
    const snapshot = this.snapshots.get(snapshotId);
    if (!snapshot) {
      this.logger(`Cannot delete snapshot: ${snapshotId} not found`);
      return;
    }

    // 检查是否为固定快照
    if (snapshot.metadata.pinned) {
      this.logger(`Cannot delete pinned snapshot: ${snapshotId}`);
      return;
    }

    this.snapshots.delete(snapshotId);
    this.emit('snapshotDeleted', snapshotId);
    this.emit('dataChanged', { type: 'snapshot', operation: 'delete', id: snapshotId });
    
    this.logger(`Snapshot deleted: ${snapshotId}`);
  }

  // === 统计和查询 ===

  getStats(): ActivityStats {
    const sessionStats = this.calculateSessionStats();
    const commandStats = this.calculateCommandStats();
    const fileChangeStats = this.calculateFileChangeStats();
    const snapshotStats = this.calculateSnapshotStats();

    return {
      sessions: sessionStats,
      commands: commandStats,
      fileChanges: fileChangeStats,
      snapshots: snapshotStats,
      concurrency: this.concurrencyStats
    };
  }

  clear(): void {
    const counts = {
      sessions: this.sessions.size,
      commands: this.commands.size,
      fileChanges: this.fileChanges.size,
      snapshots: this.snapshots.size
    };

    this.sessions.clear();
    this.commands.clear();
    this.fileChanges.clear();
    this.snapshots.clear();

    this.logger(`ActivityStore cleared: ${JSON.stringify(counts)}`);
  }

  // === 持久化 ===

  exportData(): string {
    const data = {
      exportTime: Date.now(),
      version: '1.0.0',
      sessions: Array.from(this.sessions.entries()),
      commands: Array.from(this.commands.entries()),
      fileChanges: Array.from(this.fileChanges.entries()).map(([id, change]) => [
        id,
        { ...change, fileUri: change.fileUri.toString() }
      ]),
      snapshots: Array.from(this.snapshots.entries()).map(([id, snapshot]) => [
        id,
        { ...snapshot, fileBlobs: Array.from(snapshot.fileBlobs.entries()) }
      ])
    };

    return JSON.stringify(data, null, 2);
  }

  importData(jsonData: string): void {
    try {
      const data = JSON.parse(jsonData);
      
      if (data.version !== '1.0.0') {
        throw new Error(`Unsupported data version: ${data.version}`);
      }

      // 导入 sessions
      if (data.sessions) {
        for (const [id, session] of data.sessions) {
          this.sessions.set(id, session);
        }
      }

      // 导入 commands  
      if (data.commands) {
        for (const [id, command] of data.commands) {
          this.commands.set(id, command);
        }
      }

      // 导入 fileChanges
      if (data.fileChanges) {
        for (const [id, change] of data.fileChanges) {
          const fileChange = {
            ...change,
            fileUri: vscode.Uri.parse(change.fileUri)
          };
          this.fileChanges.set(id, fileChange);
        }
      }

      // 导入 snapshots
      if (data.snapshots) {
        for (const [id, snapshot] of data.snapshots) {
          const snapshotData = {
            ...snapshot,
            fileBlobs: new Map(snapshot.fileBlobs)
          };
          this.snapshots.set(id, snapshotData);
        }
      }

      this.logger(`ActivityStore imported: ${Object.keys(data).length} data types`);
    } catch (error) {
      throw new Error(`Failed to import ActivityStore data: ${error}`);
    }
  }

  // === 兼容性适配器 ===

  /**
   * 从现有 FileChangeHistory 迁移数据
   */
  migrateFromLegacyFileChanges(legacyChanges: LegacyFileChange[]): void {
    this.logger(`Migrating ${legacyChanges.length} legacy file changes...`);
    
    for (const legacy of legacyChanges) {
      const change: FileChange = {
        id: this.generateId('fc'),
        fileUri: vscode.Uri.file(legacy.filePath),
        changeType: this.mapLegacyChangeType(legacy.changeType),
        timestamp: legacy.timestamp,
        source: legacy.source === 'sii-cli' ? 'CLI' : 'USER',
        trustLevel: legacy.source === 'sii-cli' ? 'CLI_CONFIRMED' : 'USER_MANUAL',
        size: legacy.size,
      };
      
      this.fileChanges.set(change.id, change);
    }
    
    this.logger('Legacy file changes migration completed');
  }

  /**
   * 从现有 SessionsTreeProvider 数据迁移
   */
  migrateFromLegacySessions(legacySessions: LegacySIICommandSession[]): void {
    this.logger(`Migrating ${legacySessions.length} legacy sessions...`);
    
    for (const legacy of legacySessions) {
      const sessionId = this.generateId('s');
      const session: Session = {
        id: sessionId,
        rootUri: vscode.workspace.workspaceFolders?.[0]?.uri || vscode.Uri.file('/'),
        type: 'terminal',
        status: legacy.status === 'active' ? 'active' : 'closed',
        createdAt: legacy.startTime,
        endedAt: legacy.endTime,
        metadata: {
          name: legacy.command,
          lastActiveAt: legacy.endTime || legacy.startTime,
          commandCount: 1,
          fileChangeCount: legacy.fileChanges.length
        }
      };
      
      this.sessions.set(sessionId, session);
    }
    
    this.logger('Legacy sessions migration completed');
  }

  // === 私有辅助方法 ===

  /**
   * 增强文件变更的会话和命令关联
   * 这是 sessionID/commandID 自动关联的核心逻辑
   */
  private enhanceFileChangeWithAssociations(change: FileChange): FileChange {
    const enhancedChange: FileChange = { ...change };
    
    // 1. 如果已经有 sessionId 和 commandId，则无需处理
    if (enhancedChange.sessionId && enhancedChange.commandId) {
      return enhancedChange;
    }
    
    // 2. 自动推断 sessionId
    if (!enhancedChange.sessionId) {
      const inferredSessionId = this.inferSessionIdForFileChange(enhancedChange);
      if (inferredSessionId) {
        enhancedChange.sessionId = inferredSessionId;
        this.logger(`Auto-inferred sessionId for ${change.fileUri.fsPath}: ${inferredSessionId}`);
      }
    }
    
    // 3. 自动推断 commandId（需要先有 sessionId）
    if (enhancedChange.sessionId && !enhancedChange.commandId) {
      const inferredCommandId = this.inferCommandIdForFileChange(enhancedChange);
      if (inferredCommandId) {
        enhancedChange.commandId = inferredCommandId;
        this.logger(`Auto-inferred commandId for ${change.fileUri.fsPath}: ${inferredCommandId}`);
      }
    }
    
    // 🔧 修复：禁用自动命令创建，避免与enhanced-file-watcher-manager重复
    // 现在由enhanced-file-watcher-manager统一管理命令创建
    // 4. 对于 CLI 源的变更，尝试创建或关联命令
    if (enhancedChange.source === 'CLI' && enhancedChange.sessionId && !enhancedChange.commandId) {
      // 🔧 只查找现有命令，不创建新命令
      const existingCommandId = this.findExistingCommandForCLIChange(enhancedChange);
      if (existingCommandId) {
        enhancedChange.commandId = existingCommandId;
        this.logger(`Found existing command for CLI change: ${existingCommandId}`);
      }
      // 不再自动创建命令，由enhanced-file-watcher-manager负责
    }
    
    return enhancedChange;
  }
  
  /**
   * 推断文件变更的会话ID
   * 修复后：由于sessionId现在是真正唯一的UUID，大幅简化关联逻辑
   */
  private inferSessionIdForFileChange(change: FileChange): string | undefined {
    // 获取活跃会话
    const activeSessions = Array.from(this.sessions.values())
      .filter(s => s.status === 'active');
    
    if (activeSessions.length === 0) {
      // 如果没有活跃会话，查找最近创建的会话
      const recentSessions = Array.from(this.sessions.values())
        .filter(s => (Date.now() - s.createdAt) < 60000) // 简化为1分钟窗口
        .sort((a, b) => b.createdAt - a.createdAt);
      
      return recentSessions.length > 0 ? recentSessions[0].id : undefined;
    }
    
    // 如果只有一个活跃会话，直接使用
    if (activeSessions.length === 1) {
      return activeSessions[0].id;
    }
    
    // 多会话情况：由于sessionId现在是真正唯一的，这种情况很少见
    // 简单选择最近活跃的会话
    this.logger(`[MULTIPLE-SESSIONS] ${activeSessions.length} active sessions found for ${change.fileUri.fsPath}, using most recent`);
    return activeSessions.sort((a, b) => (b.metadata.lastActiveAt || b.createdAt) - (a.metadata.lastActiveAt || a.createdAt))[0].id;
  }
  
  // 移除了复杂的评分机制 - 由于sessionId现在是真正唯一的UUID，不再需要这些复杂逻辑
  
  /**
   * 推断文件变更的命令ID
   */
  private inferCommandIdForFileChange(change: FileChange): string | undefined {
    if (!change.sessionId) {
      return undefined;
    }
    
    const timeWindow = 10000; // 10秒时间窗口
    const now = change.timestamp;
    
    // 策略1：查找该会话中正在运行的命令
    const runningCommands = this.getCommands({
      sessionId: change.sessionId,
      status: 'running'
    });
    
    if (runningCommands.length > 0) {
      // 返回最新开始的运行中命令
      runningCommands.sort((a, b) => b.startedAt - a.startedAt);
      return runningCommands[0].id;
    }
    
    // 策略2：查找时间窗口内最近的命令
    const recentCommands = this.getCommands({
      sessionId: change.sessionId,
      timeRange: { start: now - timeWindow, end: now }
    });
    
    if (recentCommands.length > 0) {
      // 返回最近的命令
      recentCommands.sort((a, b) => b.startedAt - a.startedAt);
      return recentCommands[0].id;
    }
    
    return undefined;
  }
  
  /**
   * 🔧 新增：只查找现有命令，不创建新命令
   */
  private findExistingCommandForCLIChange(change: FileChange): string | undefined {
    if (!change.sessionId || change.source !== 'CLI') {
      return undefined;
    }

    // 查找最近的命令（缩短时间窗口到1秒）
    const recentCommands = this.getCommands({
      sessionId: change.sessionId,
      limit: 5
    }).filter(cmd => {
      const timeDiff = Math.abs(change.timestamp - cmd.startedAt);
      return timeDiff < 1000; // 1秒时间窗口
    });

    if (recentCommands.length > 0) {
      // 优先选择运行中的命令，其次选择最近的命令
      const runningCmd = recentCommands.find(cmd => cmd.status === 'running');
      if (runningCmd) {
        this.logger(`✅ Found running command for CLI change: ${runningCmd.text} (${runningCmd.id})`);
        return runningCmd.id;
      }

      // 选择时间上最接近的命令
      recentCommands.sort((a, b) => Math.abs(change.timestamp - a.startedAt) - Math.abs(change.timestamp - b.startedAt));
      this.logger(`✅ Found recent command for CLI change: ${recentCommands[0].text} (${recentCommands[0].id})`);
      return recentCommands[0].id;
    }

    return undefined;
  }

  /**
   * 为 CLI 变更获取或创建命令记录 - 优化版本（已废弃，保留用于兼容性）
   * 1. 扩大查找范围，不仅限于 'running' 状态
   * 2. 基于时间窗口匹配最近的命令
   * 3. 避免创建无意义的"Auto-created"命令
   */
  private getOrCreateCommandForCLIChange(change: FileChange): string | undefined {
    if (!change.sessionId || change.source !== 'CLI') {
      return undefined;
    }
    
    // ✅ 修复1：扩大查找范围，包括最近完成的命令（10秒内）
    const recentCommands = this.getCommands({
      sessionId: change.sessionId,
      limit: 20 // 查找最近20个命令
    }).filter(cmd => {
      const timeDiff = Math.abs(change.timestamp - cmd.startedAt);
      return timeDiff < 10000; // 10秒时间窗口
    });
    
    if (recentCommands.length > 0) {
      // 优先选择运行中的命令，其次选择最近的命令
      const runningCmd = recentCommands.find(cmd => cmd.status === 'running');
      if (runningCmd) {
        this.logger(`✅ Found running command for CLI change: ${runningCmd.text} (${runningCmd.id})`);
        return runningCmd.id;
      }
      
      // 选择时间上最接近的命令
      recentCommands.sort((a, b) => Math.abs(change.timestamp - a.startedAt) - Math.abs(change.timestamp - b.startedAt));
      this.logger(`✅ Found recent command for CLI change: ${recentCommands[0].text} (${recentCommands[0].id})`);
      return recentCommands[0].id;
    }
    
    // ✅ 修复2：如果确实没有相关命令，根据文件变更推断操作类型
    const inferredOperation = this.inferOperationFromChange(change);
    const commandText = `${inferredOperation} (${this.getFileNameFromUri(change.fileUri)})`;
    
    const commandId = this.generateId('cmd');
    const command: Command = {
      id: commandId,
      sessionId: change.sessionId,
      text: commandText, // ✅ 使用推断的操作而不是"Auto-created CLI command"
      startedAt: change.timestamp - 500, // 稍早于文件变更时间
      status: 'success', // ✅ 设为成功状态，避免长期pending
      completedAt: change.timestamp,
      affectedFileIds: [change.id],
      metadata: {
        commandType: 'inferred', // ✅ 改为'inferred'而不是'auto-created'
        operationType: inferredOperation as 'write_file' | 'edit_file' | 'run_shell' | 'other',
        note: 'Inferred from file change pattern'
      }
    };
    
    this.commands.set(commandId, command);
    this.emit('dataChanged', { type: 'command', operation: 'create', id: commandId });
    
    this.logger(`📝 Inferred command from CLI change: ${commandText} (${commandId}) in session ${change.sessionId}`);
    return commandId;
  }
  
  /**
   * 根据文件变更推断操作类型
   */
  private inferOperationFromChange(change: FileChange): string {
    const fileName = this.getFileNameFromUri(change.fileUri);
    
    switch (change.changeType) {
      case 'add':
        return 'write_file';
      case 'modify':
        // 基于文件扩展名和大小变化推断
        const ext = fileName.split('.').pop()?.toLowerCase() || '';
        if (['ts', 'js', 'py', 'java', 'go'].includes(ext)) {
          return 'edit_file';
        }
        return 'write_file';
      case 'delete':
        return 'other'; // delete_file 不在允许的类型中，使用 other
      default:
        return 'other';
    }
  }
  
  /**
   * 从URI获取文件名
   */
  private getFileNameFromUri(fileUri: vscode.Uri): string {
    return path.basename(fileUri.fsPath);
  }
  
  /**
   * 基于ID的智能去重检查
   * 实现设计文档中提到的 commandId + fileUri 唯一键去重逻辑
   */
  private isDuplicateFileChange(change: FileChange): boolean {
    // 🔧 修复：更宽松的去重逻辑，允许合理的重复记录

    // 策略1：基于 commandId + fileUri 的强唯一性检查（保持不变）
    if (change.commandId) {
      const commandBasedKey = this.getCommandBasedDedupeKey(change.commandId, change.fileUri.fsPath);
      const existingByCommandKey = Array.from(this.fileChanges.values()).find(existing =>
        existing.commandId === change.commandId &&
        existing.fileUri.fsPath === change.fileUri.fsPath &&
        existing.changeType === change.changeType
      );

      if (existingByCommandKey) {
        this.logger(`Duplicate detected by commandId+fileUri: ${commandBasedKey}`);
        return true;
      }
    }

    // 策略2：🔧 修复：进一步放宽时间窗口，允许正常的后续操作
    if (change.sessionId) {
      const timeWindow = 30; // 🔧 进一步缩短到30ms，只阻止几乎同时的重复
      const sessionBasedDuplicates = Array.from(this.fileChanges.values()).filter(existing =>
        existing.sessionId === change.sessionId &&
        existing.fileUri.fsPath === change.fileUri.fsPath &&
        existing.changeType === change.changeType &&
        existing.source === change.source &&
        Math.abs(existing.timestamp - change.timestamp) < timeWindow
      );

      if (sessionBasedDuplicates.length > 0) {
        this.logger(`Duplicate detected by sessionId+fileUri+time (very strict): session=${change.sessionId}, file=${change.fileUri.fsPath}, time_diff=${Math.min(...sessionBasedDuplicates.map(d => Math.abs(d.timestamp - change.timestamp)))}ms`);
        return true;
      }
    }

    // 策略3：🔧 修复：极短紧急去重时间窗口，只阻止真正的重复
    const emergencyTimeWindow = 20; // 🔧 进一步缩短到20ms，只阻止真正同时的重复
    const emergencyDuplicates = Array.from(this.fileChanges.values()).filter(existing =>
      existing.fileUri.fsPath === change.fileUri.fsPath &&
      existing.changeType === change.changeType &&
      existing.source === change.source &&
      Math.abs(existing.timestamp - change.timestamp) < emergencyTimeWindow
    );

    if (emergencyDuplicates.length > 0) {
      this.logger(`Duplicate detected by emergency dedupe (ultra strict): file=${change.fileUri.fsPath}, time_diff=${Math.min(...emergencyDuplicates.map(d => Math.abs(d.timestamp - change.timestamp)))}ms`);
      return true;
    }

    // 🔧 新增：允许更多的文件变更记录
    this.logger(`File change allowed: ${change.fileUri.fsPath} (${change.changeType}) from ${change.source}`);
    return false;
  }
  
  /**
   * 获取去重键用于日志记录
   */
  private getDedupeKey(change: FileChange): string {
    if (change.commandId) {
      return `cmd:${change.commandId}|file:${change.fileUri.fsPath}`;
    }
    if (change.sessionId) {
      return `session:${change.sessionId}|file:${change.fileUri.fsPath}`;
    }
    return `file:${change.fileUri.fsPath}|time:${change.timestamp}`;
  }
  
  /**
   * 生成基于命令的去重键
   */
  private getCommandBasedDedupeKey(commandId: string, filePath: string): string {
    return `${commandId}::${filePath}`;
  }
  
  /**
   * 清理过期的去重记录（可选的性能优化）
   */
  public cleanupExpiredDedupeRecords(): void {
    const maxAge = 5 * 60 * 1000; // 5分钟
    const cutoff = Date.now() - maxAge;
    
    // 清理过期的文件变更记录（保留最近的记录用于去重）
    const expiredChanges = Array.from(this.fileChanges.entries())
      .filter(([_, change]) => change.timestamp < cutoff)
      .map(([id, _]) => id);
    
    let cleanedCount = 0;
    for (const id of expiredChanges) {
      // 只清理非关键记录（没有关联命令或会话的记录）
      const change = this.fileChanges.get(id);
      if (change && !change.commandId && !change.sessionId) {
        this.fileChanges.delete(id);
        cleanedCount++;
      }
    }
    
    if (cleanedCount > 0) {
      this.logger(`Cleaned up ${cleanedCount} expired dedupe records`);
    }
  }
  
  /**
   * 智能命令结束检测和自动标记
   */
  public autoEndStaleCommands(): void {
    const staleThreshold = 60000; // 60秒无文件变更则认为命令可能已结束
    const now = Date.now();
    
    const runningCommands = Array.from(this.commands.values())
      .filter(cmd => cmd.status === 'running');
    
    for (const command of runningCommands) {
      // 检查该命令最近的文件变更时间
      const commandFileChanges = this.getFileChanges({
        commandId: command.id
      });
      
      if (commandFileChanges.length === 0) {
        // 没有文件变更的命令，检查启动时间
        if ((now - command.startedAt) > staleThreshold) {
          this.endCommand(command.id, 'success');
          this.logger(`Auto-ended stale command (no file changes): ${command.id}`);
        }
      } else {
        // 有文件变更的命令，检查最后一次变更时间
        const lastChange = commandFileChanges.sort((a, b) => b.timestamp - a.timestamp)[0];
        if ((now - lastChange.timestamp) > staleThreshold) {
          this.endCommand(command.id, 'success');
          this.logger(`Auto-ended stale command (no recent changes): ${command.id}`);
        }
      }
    }
  }

  private generateId(prefix: string): string {
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
  }

  private maintainLimit<T>(map: Map<string, T>, maxSize: number): void {
    if (map.size <= maxSize) {return;}
    
    const entries = Array.from(map.entries());
    const toRemove = entries.slice(0, map.size - maxSize);
    
    for (const [id] of toRemove) {
      map.delete(id);
    }
  }

  private updateSessionCommandCount(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (session) {
      session.metadata.commandCount++;
      this.upsertSession(session);
    }
  }

  private updateSessionFileChangeCount(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (session) {
      session.metadata.fileChangeCount++;
      session.metadata.lastActiveAt = Date.now();
      this.upsertSession(session);
    }
  }

  private updateCommandAffectedFiles(commandId: string, fileChangeId: string): void {
    const command = this.commands.get(commandId);
    if (command && !command.affectedFileIds.includes(fileChangeId)) {
      command.affectedFileIds.push(fileChangeId);
      this.commands.set(commandId, command);
    }
  }

  private mapLegacyChangeType(legacyType: string): FileChange['changeType'] {
    switch (legacyType) {
      case 'created': return 'add';
      case 'modified': return 'modify';
      case 'deleted': return 'delete';
      default: return 'modify';
    }
  }

  // === 过滤器实现 ===

  private applySessionFilter(sessions: Session[], filter: Partial<QueryFilter>): Session[] {
    return sessions.filter(session => {
      if (filter.status && session.status !== filter.status) {return false;}
      if (filter.timeRange) {
        if (session.createdAt < filter.timeRange.start || session.createdAt > filter.timeRange.end) {
          return false;
        }
      }
      return true;
    });
  }

  private applyCommandFilter(commands: Command[], filter: Partial<QueryFilter>): Command[] {
    return commands.filter(command => {
      if (filter.sessionId && command.sessionId !== filter.sessionId) {return false;}
      if (filter.status && command.status !== filter.status) {return false;}
      if (filter.timeRange) {
        if (command.startedAt < filter.timeRange.start || command.startedAt > filter.timeRange.end) {
          return false;
        }
      }
      return true;
    });
  }

  private applyFileChangeFilter(changes: FileChange[], filter: Partial<QueryFilter>): FileChange[] {
    return changes.filter(change => {
      if (filter.sessionId && change.sessionId !== filter.sessionId) {return false;}
      if (filter.commandId && change.commandId !== filter.commandId) {return false;}
      if (filter.filePath && change.fileUri.fsPath !== filter.filePath) {return false;}
      if (filter.source && change.source !== filter.source) {return false;}
      if (filter.timeRange) {
        if (change.timestamp < filter.timeRange.start || change.timestamp > filter.timeRange.end) {
          return false;
        }
      }
      return true;
    });
  }

  private applySnapshotFilter(snapshots: Snapshot[], filter: Partial<QueryFilter>): Snapshot[] {
    return snapshots.filter(snapshot => {
      if (filter.sessionId && snapshot.sessionId !== filter.sessionId) {return false;}
      if (filter.timeRange) {
        if (snapshot.createdAt < filter.timeRange.start || snapshot.createdAt > filter.timeRange.end) {
          return false;
        }
      }
      return true;
    });
  }

  private applySorting<T extends { timestamp?: number; createdAt?: number; startedAt?: number }>(
    items: T[], 
    orderBy: string = 'timestamp', 
    direction: 'asc' | 'desc' = 'desc'
  ): T[] {
    const sorted = [...items].sort((a, b) => {
      const aValue = (a as any)[orderBy] || 0;
      const bValue = (b as any)[orderBy] || 0;
      return direction === 'desc' ? bValue - aValue : aValue - bValue;
    });

    return sorted;
  }

  private calculateSessionStats() {
    const sessions = Array.from(this.sessions.values());
    return {
      total: sessions.length,
      active: sessions.filter(s => s.status === 'active').length,
      byType: sessions.reduce((acc, s) => {
        acc[s.type] = (acc[s.type] || 0) + 1;
        return acc;
      }, {} as Record<string, number>)
    };
  }

  private calculateCommandStats() {
    const commands = Array.from(this.commands.values());
    return {
      total: commands.length,
      running: commands.filter(c => c.status === 'running').length,
      byStatus: commands.reduce((acc, c) => {
        acc[c.status] = (acc[c.status] || 0) + 1;
        return acc;
      }, {} as Record<string, number>)
    };
  }

  private calculateFileChangeStats() {
    const changes = Array.from(this.fileChanges.values());
    return {
      total: changes.length,
      bySource: changes.reduce((acc, c) => {
        acc[c.source] = (acc[c.source] || 0) + 1;
        return acc;
      }, {} as Record<string, number>),
      byType: changes.reduce((acc, c) => {
        acc[c.changeType] = (acc[c.changeType] || 0) + 1;
        return acc;
      }, {} as Record<string, number>)
    };
  }

  private calculateSnapshotStats() {
    const snapshots = Array.from(this.snapshots.values());
    return {
      total: snapshots.length,
      totalSize: snapshots.reduce((acc, s) => acc + s.metadata.totalSize, 0),
      byTrigger: snapshots.reduce((acc, s) => {
        acc[s.trigger] = (acc[s.trigger] || 0) + 1;
        return acc;
      }, {} as Record<string, number>)
    };
  }
}