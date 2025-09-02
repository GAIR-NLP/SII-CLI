/**
 * 增强的文件变化检测器 - 支持多源输入（VSCode + SII CLI + 其他）
 * 重构原有FileChangeDetector，添加SII CLI特定支持
 */

import * as crypto from 'crypto';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as vscode from 'vscode';
import {
    SIICommandSession,
    SIIEnhancedFileChange
} from './sii-cli-types';
import {
    ChangeSource,
    EnhancedChangeSource,
    FileChange,
    FileChangeType,
    FileSnapshot,
    IFileChangeDetector
} from './types';
import { WorkspaceSnapshotManager } from './workspace-snapshot-manager';

/**
 * 增强的文件变化事件，包含更多上下文信息
 */
interface EnhancedFileChange extends FileChange {
  /** 变化源的详细信息 */
  sourceDetails: {
    type: EnhancedChangeSource;
    /** SII CLI会话ID（如果来自SII CLI） */
    sessionId?: string;
    /** 相关命令（如果来自SII CLI） */
    command?: string;
    /** 操作描述 */
    operation?: string;
  };
  /** 是否为高优先级变化（需要特别关注） */
  isHighPriority: boolean;
  /** 相关的其他文件变化（批量操作时） */
  relatedChanges?: string[];
}

export class EnhancedFileChangeDetector implements IFileChangeDetector {
  private readonly _onFileChange = new vscode.EventEmitter<FileChange>();
  public readonly onFileChange = this._onFileChange.event;
  
  private readonly _onEnhancedFileChange = new vscode.EventEmitter<EnhancedFileChange>();
  public readonly onEnhancedFileChange = this._onEnhancedFileChange.event;

  // 文件内容快照存储（用于diff显示）
  private fileContentSnapshots = new Map<string, string>();
  
  // SII CLI处理的文件标记（用于更准确的源识别）
  private siiProcessedFiles = new Map<string, number>(); // filePath -> timestamp
  
  // Workspace快照管理器 (类似Cline的checkpoint系统)
  private snapshotManager: WorkspaceSnapshotManager;
  
  // VSCode文件系统监控器
  private vsCodeWatchers: vscode.FileSystemWatcher[] = [];
  private documentWatcher: vscode.Disposable | undefined;
  
  // SII CLI监控器
  private siiCliWatcher: vscode.Disposable | undefined;
  
  private fileSnapshots = new Map<string, FileSnapshot>();
  private debounceTimers = new Map<string, NodeJS.Timeout>();
  private activeSessions = new Map<string, SIICommandSession>();
  private _isWatching = false;
  // 幂等控制：记录已处理的操作ID及其时间戳（如果SII上报了operationId）
  private processedOperationIds = new Map<string, number>();
  // 内容哈希去重：记录最近通过SII通道处理过的文件内容哈希
  private processedContentHashes = new Map<string, { hash: string; timestamp: number }>();

  // ✅ 优化去重参数：缩短去重窗口，解决短时性问题
  private get dedupeWindowMs(): number {
    return this.config().get<number>('fileWatcher.dedupeWindowMs', 60 * 1000); // ✅ 从5分钟缩短到1分钟
  }

  private get processedOperationIdTTLMs(): number {
    return this.config().get<number>('fileWatcher.processedOperationIdTTLMs', 30 * 60 * 1000); // ✅ 从1小时缩短到30分钟
  }

  constructor(
    private readonly config: () => vscode.WorkspaceConfiguration,
    private readonly logger: (message: string) => void,
    private readonly ideServer?: { onSIIFileChange: vscode.Event<SIIEnhancedFileChange> }
  ) {
    // 初始化快照管理器
    this.snapshotManager = new WorkspaceSnapshotManager(this.logger);
  }

  get isWatching(): boolean {
    return this._isWatching;
  }

  async startWatching(): Promise<void> {
    if (this._isWatching) {
      this.logger('Enhanced file watcher already running');
      return;
    }

    this.logger('Starting enhanced file change detection');
    this._isWatching = true;

    try {
      this.setupVSCodeWatchers();
      this.setupSIICliWatcher();
      this.setupDocumentWatcher();
      await this.initializeSnapshots();
      await this.preloadImportantFiles();
      this.logger('Enhanced file change detection started successfully');
    } catch (error) {
      this.logger(`Error starting enhanced file watcher: ${error}`);
      this._isWatching = false;
      throw error;
    }
  }

  stopWatching(): void {
    if (!this._isWatching) {
      return;
    }

    this.logger('Stopping enhanced file change detection');
    this._isWatching = false;

    // 清理VSCode监控器
    this.vsCodeWatchers.forEach(watcher => watcher.dispose());
    this.vsCodeWatchers = [];

    // 清理SII CLI监控器
    if (this.siiCliWatcher) {
      this.siiCliWatcher.dispose();
      this.siiCliWatcher = undefined;
    }

    // 清理文档监控器
    if (this.documentWatcher) {
      this.documentWatcher.dispose();
      this.documentWatcher = undefined;
    }

    // 清理防抖计时器
    this.debounceTimers.forEach(timer => clearTimeout(timer));
    this.debounceTimers.clear();

    // 清理文件标记和快照
    this.siiProcessedFiles.clear();
    this.fileContentSnapshots.clear();

    // 清理快照管理器
    this.snapshotManager.dispose();

    // 清理活跃会话
    this.activeSessions.clear();
  }

  /**
   * 设置VSCode原生文件系统监控器
   */
  private setupVSCodeWatchers(): void {
    const workspaceFolders = vscode.workspace.workspaceFolders;
    if (!workspaceFolders) {
      this.logger('No workspace folders found for VSCode file watching');
      return;
    }

    this.logger(`Setting up VSCode file watchers for ${workspaceFolders.length} workspace folders`);
    const excludePatterns = this.config().get<string[]>('fileWatcher.excludePatterns', []);
    
    workspaceFolders.forEach((folder, index) => {
      this.logger(`Setting up VSCode watcher ${index + 1} for folder: ${folder.uri.fsPath}`);
      
      const pattern = new vscode.RelativePattern(folder, '**/*');
      const watcher = vscode.workspace.createFileSystemWatcher(
        pattern,
        false, // ignoreCreateEvents
        false, // ignoreChangeEvents
        false  // ignoreDeleteEvents
      );

      watcher.onDidCreate(uri => {
        this.handleVSCodeFileSystemEvent(uri, FileChangeType.CREATED);
      });

      watcher.onDidChange(uri => {
        this.handleVSCodeFileSystemEvent(uri, FileChangeType.MODIFIED);
      });

      watcher.onDidDelete(uri => {
        this.handleVSCodeFileSystemEvent(uri, FileChangeType.DELETED);
      });

      this.vsCodeWatchers.push(watcher);
    });
  }

  /**
   * 设置SII CLI监控器
   */
  private setupSIICliWatcher(): void {
    this.logger('🔍 Setting up SII CLI file change watcher...');
    
    if (!this.ideServer) {
      this.logger('❌ IDE Server is not available - SII CLI events will not be monitored');
      return;
    }
    
    if (!this.ideServer.onSIIFileChange) {
      this.logger('❌ IDE Server onSIIFileChange event is not available');
      return;
    }

    this.logger('✅ SII CLI file change event source is available');
    this.siiCliWatcher = this.ideServer.onSIIFileChange(siiChange => {
      this.logger('📨 SII CLI file change event received!');
      this.handleSIICliFileChange(siiChange);
    });
    this.logger('✅ SII CLI file change watcher setup complete');
  }

  /**
   * 设置文档监控器（用于检测用户手动编辑）
   */
  private setupDocumentWatcher(): void {
    // 检查是否应该禁用文档保存监听器
    const config = vscode.workspace.getConfiguration('siiCli');
    const disableDocumentSaveWatcher = config.get<boolean>('diff.disableDocumentSaveWatcher', true);

    if (disableDocumentSaveWatcher) {
      this.logger('Document save watcher disabled by configuration');
      return;
    }

    this.documentWatcher = vscode.workspace.onDidSaveTextDocument(async (document) => {
      if (document.uri.scheme === 'file') {
        const filePath = document.uri.fsPath;

        // 检查是否是SII CLI的保存操作
        const isFromSII = this.isRecentSIIChange(filePath);

        this.logger(`Document saved: ${filePath}, isFromSII: ${isFromSII}`);

        if (!isFromSII) {
          // 检查文件内容是否真的发生了变化
          const hasChanged = await this.snapshotManager.hasFileChanged(filePath);

          if (!hasChanged) {
            this.logger(`Skipping document save - no content changes detected for: ${filePath}`);
            return;
          }

          this.logger(`Content change detected for user manual save: ${filePath}`);
          // 用户手动修改 - 记录但不自动弹窗
          this.handleUserManualChange(filePath);
        }
        // 如果是SII CLI的保存，不重复处理（已经通过其他通道处理了）
      }
    });
  }

  /**
   * 处理VSCode文件系统事件
   */
  private async handleVSCodeFileSystemEvent(uri: vscode.Uri, changeType: FileChangeType): Promise<void> {
    const filePath = uri.fsPath;
    
    if (!this.shouldMonitorFile(filePath)) {
      return;
    }

    // 延迟处理以避免重复事件
    this.debounceFileChange(filePath, async () => {
      try {
        // 首先清理陈旧的去重记录
        this.cleanupOldDedupeEntries();

        // 检查是否是SII CLI的变化（通过时间戳判断）
        const isFromSII = this.isRecentSIIChange(filePath);

        // ✅ 改进去重逻辑：更智能的重复检测，避免误杀
        if (isFromSII) {
          try {
            // 读取当前文件内容计算哈希（对于删除文件可能失败）
            let currentHash: string | undefined;
            if (changeType !== FileChangeType.DELETED) {
              try {
                const content = await fs.readFile(filePath, 'utf-8');
                currentHash = crypto.createHash('md5').update(content).digest('hex');
              } catch (err) {
                // 读取失败时不进行哈希比较，继续下沉处理（以保证不漏记录）
                this.logger(`Failed to read file for hash during dedupe check: ${filePath} -> ${err}`);
              }
            }

            const processed = this.processedContentHashes.get(filePath);
            const timeDiff = Date.now() - (processed?.timestamp || 0);
            
            // ✅ 增强去重条件：哈希匹配 + 时间窗口 + 允许多次相同内容的独立变更
            if (processed && currentHash && processed.hash === currentHash && timeDiff < this.dedupeWindowMs) {
              // ✅ 添加额外检查：如果时间差很短（<2秒），可能是重复事件，可以跳过
              // 如果时间差较长（>10秒），即使哈希相同也应该记录，因为可能是恢复操作
              if (timeDiff < 2000) {
                this.logger(`⏭️ Skipping VSCode FS event for ${filePath} - duplicate event detected (${timeDiff}ms ago)`);
                return;
              } else if (timeDiff > 10000) {
                this.logger(`✅ Processing VSCode FS event for ${filePath} - time gap suggests independent operation (${timeDiff}ms ago)`);
                // 继续处理，不跳过
              } else {
                this.logger(`⚠️ Potential duplicate VSCode FS event for ${filePath} - content hash matches recent SII change (${timeDiff}ms ago)`);
                return;
              }
            }
          } catch (err) {
            this.logger(`Error during dedupe check for ${filePath}: ${err}`);
          }
        }

        const source = isFromSII ? EnhancedChangeSource.SII_CLI : EnhancedChangeSource.EXTERNAL_TOOL;
        await this.processFileChange(filePath, changeType, source);
      } catch (err) {
        this.logger(`Error in VSCode FS handler for ${filePath}: ${err}`);
      }
    });
  }

  /**
   * 处理SII CLI文件变化
   */
  private async handleSIICliFileChange(siiChange: SIIEnhancedFileChange): Promise<void> {
    const { base, siiContext } = siiChange;
    
    this.logger(`Processing SII CLI file change: ${base.filePath} (${base.changeType})`);
    
    // 标记文件为SII CLI处理过的，用于后续源识别
    this.siiProcessedFiles.set(base.filePath, Date.now());
    
    // 更新或创建会话
    this.updateSession(siiContext.sessionId, siiContext.command, base.filePath);
    
    // 从SII CLI变化中提取内容
    const originalContent = siiContext.diff?.before;
    const newContent = siiContext.diff?.after;
    
    // 如果上游提供了 operationId，记录以便跨通道幂等
    const operationId = (siiContext as any).operationId || (siiContext as any).opId || undefined;
    if (operationId && typeof operationId === 'string') {
      this.processedOperationIds.set(operationId, Date.now());
    }

    // 使用改进的processFileChange方法来处理内容
    await this.processFileChange(
      base.filePath,
      base.changeType,
      EnhancedChangeSource.SII_CLI,
      originalContent,
      newContent
    );

    // 处理完成后，尝试记录文件的内容哈希作为去重依据（只有在文件存在且已生成快照时）
    try {
      const snapshot = this.fileSnapshots.get(base.filePath);
      if (snapshot && snapshot.contentHash) {
        this.processedContentHashes.set(base.filePath, { hash: snapshot.contentHash, timestamp: Date.now() });
      } else if (newContent !== undefined) {
        // 如果快照不可用，但SII上报了新内容，则基于该内容计算哈希
        const contentHash = crypto.createHash('md5').update(newContent || '').digest('hex');
        this.processedContentHashes.set(base.filePath, { hash: contentHash, timestamp: Date.now() });
      }
    } catch (err) {
      this.logger(`Failed to set processed content hash for ${base.filePath}: ${err}`);
    }
    
    // 额外发射特定于SII CLI的增强事件
    const enhancedChange: EnhancedFileChange = {
      filePath: base.filePath,
      changeType: base.changeType,
      timestamp: base.timestamp,
      source: ChangeSource.SII_CLI,
      originalContent,
      newContent,
      sourceDetails: {
        type: EnhancedChangeSource.SII_CLI,
        sessionId: siiContext.sessionId,
        command: siiContext.command,
        operation: siiContext.operation
      },
      isHighPriority: this.isHighPriorityFile(base.filePath),
      size: newContent ? Buffer.from(newContent, 'utf-8').length : 0
    };
    
    // 🔧 精准修复：重新启用detector事件，但加入智能去重
    // 只有当这不是来自SII CLI的重复事件时才发射
    const isRecentSIIChange = this.isRecentSIIChange(base.filePath);
    if (!isRecentSIIChange) {
      // 这是用户手动操作或其他工具操作，需要记录
      this._onEnhancedFileChange.fire(enhancedChange);
      this.logger(`[DETECTOR] User/external change detected: ${base.filePath}`);
    } else {
      // 这是SII CLI操作的副作用，跳过以避免重复
      this.logger(`[DETECTOR] SII CLI change detected, skipping to avoid duplication: ${base.filePath}`);
    }
    
    // ❌ 临时注释兼容事件发射，避免重复处理
    // this._onFileChange.fire({
    //   filePath: base.filePath,
    //   changeType: base.changeType,
    //   timestamp: base.timestamp,
    //   source: ChangeSource.SII_CLI,
    //   size: enhancedChange.size
    // });
  }

  /** 清理陈旧的去重记录，防止内存无限增长 */
  private cleanupOldDedupeEntries(): void {
    try {
      const now = Date.now();
      for (const [filePath, entry] of Array.from(this.processedContentHashes.entries())) {
        if ((now - entry.timestamp) > this.dedupeWindowMs) {
          this.processedContentHashes.delete(filePath);
        }
      }
      // 清理过期的 processedOperationIds
      for (const [opId, ts] of Array.from(this.processedOperationIds.entries())) {
        if ((now - ts) > this.processedOperationIdTTLMs) {
          this.processedOperationIds.delete(opId);
        }
      }
    } catch (err) {
      this.logger(`Error cleaning dedupe entries: ${err}`);
    }
  }

  /**
   * 处理用户手动变化
   */
  private async handleUserManualChange(filePath: string): Promise<void> {
    this.logger(`User manual change detected: ${filePath}`);
    await this.processFileChange(filePath, FileChangeType.MODIFIED, EnhancedChangeSource.USER_MANUAL);
  }

  /**
   * 通用文件变化处理 - 修复版本
   * ✅ 修复diff内容错误：确保每次显示单次变更的前后对比
   */
  private async processFileChange(
    filePath: string,
    changeType: FileChangeType,
    source: EnhancedChangeSource,
    originalContent?: string,
    newContent?: string
  ): Promise<void> {
    try {
      const size = await this.getFileSize(filePath);
      
      // ✅ 修复1：改进原始内容获取逻辑
      let actualOriginalContent = originalContent;
      let actualNewContent = newContent;

      if (!actualOriginalContent && changeType !== FileChangeType.CREATED) {
        // ✅ 优先使用传入的原始内容，这通常来自SII CLI的diff数据
        if (!originalContent) {
          // 从快照中获取当前已知的内容作为基准
          actualOriginalContent = this.fileContentSnapshots.get(filePath);
          
          // 如果没有快照，尝试读取当前文件内容作为基准
          if (!actualOriginalContent) {
            try {
              const currentContent = await fs.readFile(filePath, 'utf-8');
              // 注意：这里存储的是变更前的状态，不是变更后的
              actualOriginalContent = currentContent;
              this.logger(`📖 Read current file content as baseline for ${filePath}`);
            } catch (error) {
              this.logger(`Failed to read baseline content of ${filePath}: ${error}`);
            }
          }
        }
      }

      if (!actualNewContent && changeType !== FileChangeType.DELETED) {
        // 读取当前文件内容作为新内容
        try {
          actualNewContent = await fs.readFile(filePath, 'utf-8');
        } catch (error) {
          this.logger(`Failed to read current content of ${filePath}: ${error}`);
        }
      }

      // ✅ 修复2：创建变更记录BEFORE更新快照，确保diff正确
      const enhancedChange: EnhancedFileChange = {
        filePath,
        changeType,
        timestamp: Date.now(),
        source: this.mapSourceToChangeSource(source),
        originalContent: actualOriginalContent,
        newContent: actualNewContent,
        sourceDetails: {
          type: source
        },
        isHighPriority: this.isHighPriorityFile(filePath),
        size
      };

      // ✅ 修复3：先发射事件（包含正确的diff数据），再更新快照
      this._onEnhancedFileChange.fire(enhancedChange);
      this.logger(`🔥 Fired enhanced file change: ${filePath}, original: ${actualOriginalContent ? actualOriginalContent.length : 'none'} chars, new: ${actualNewContent ? actualNewContent.length : 'none'} chars`);

      // ✅ 修复4：仅在成功处理后更新快照为新的基准
      this.updateContentSnapshot(filePath, changeType, actualNewContent);

      await this.updateFileSnapshot(filePath);

    } catch (error) {
      this.logger(`Error processing file change for ${filePath}: ${error}`);
    }
  }
  
  /**
   * ✅ 新增：智能更新内容快照
   * 考虑不同变更类型的快照更新策略
   */
  private updateContentSnapshot(filePath: string, changeType: FileChangeType, newContent?: string): void {
    try {
      if (changeType === FileChangeType.DELETED) {
        // 文件删除时移除快照
        this.fileContentSnapshots.delete(filePath);
        this.logger(`🗑️ Removed content snapshot for deleted file: ${filePath}`);
      } else if (newContent !== undefined) {
        // 正常情况：更新快照为新内容，供下次变更作为基准
        this.fileContentSnapshots.set(filePath, newContent);
        this.logger(`💾 Updated content snapshot for ${filePath} (${newContent.length} chars)`);
      }
    } catch (error) {
      this.logger(`Error updating content snapshot for ${filePath}: ${error}`);
    }
  }

  /**
   * 更新会话信息
   */
  private updateSession(sessionId: string, command: string, filePath: string): void {
    const existing = this.activeSessions.get(sessionId);
    if (existing) {
      existing.fileChanges.push({
        type: FileChangeType.MODIFIED,
        filePath,
        relativePath: path.relative(vscode.workspace.rootPath || '', filePath)
      });
    } else {
      this.activeSessions.set(sessionId, {
        id: sessionId,
        startTime: Date.now(),
        command,
        fileChanges: [{
          type: FileChangeType.MODIFIED,
          filePath,
          relativePath: path.relative(vscode.workspace.rootPath || '', filePath)
        }],
        status: 'active'
      });
    }
  }

  /**
   * 判断是否为最近的SII CLI变化 - 优化版本
   * ✅ 调整时间窗口，提升检测准确性
   */
  private isRecentSIIChange(filePath: string): boolean {
    const recentThreshold = 8000; // ✅ 从3秒扩展到8秒，给CLI操作更充裕的时间
    const now = Date.now();
    
    // 首先检查文件是否被SII CLI直接标记过
    const siiProcessedTime = this.siiProcessedFiles.get(filePath);
    if (siiProcessedTime && (now - siiProcessedTime) < recentThreshold) {
      this.logger(`Detected SII CLI processed file: ${filePath} (${now - siiProcessedTime}ms ago)`);
      return true;
    }
    
    // 检查是否有活跃的SII CLI会话修改了这个文件
    for (const session of this.activeSessions.values()) {
      const hasRecentChange = session.fileChanges.some(change => {
        const timeDiff = now - session.startTime;
        const isSameFile = change.filePath === filePath;
        const isWithinTimeWindow = timeDiff < recentThreshold;
        
        if (isSameFile && isWithinTimeWindow) {
          this.logger(`Detected recent SII CLI session change for ${filePath} (${timeDiff}ms ago)`);
          return true;
        }
        return false;
      });
      
      if (hasRecentChange) {
        return true;
      }
    }
    
    this.logger(`No recent SII CLI activity detected for ${filePath}`);
    return false;
  }

  /**
   * 判断是否为高优先级文件
   */
  private isHighPriorityFile(filePath: string): boolean {
    const importantPatterns = this.config().get<string[]>('fileWatcher.importantFilePatterns', [
      '**/*.ts', '**/*.js', '**/*.py', '**/*.md', '**/package.json', '**/README.md'
    ]);
    
    return importantPatterns.some(pattern => {
      // 简单的glob匹配
      const regex = new RegExp(pattern.replace(/\*\*/g, '.*').replace(/\*/g, '[^/]*'));
      return regex.test(filePath);
    });
  }

  /**
   * 防抖处理文件变化
   */
  private debounceFileChange(filePath: string, callback: () => Promise<void>): void {
    const existingTimer = this.debounceTimers.get(filePath);
    if (existingTimer) {
      clearTimeout(existingTimer);
    }

    const debounceMs = this.config().get<number>('fileWatcher.debounceMs', 500);
    const timer = setTimeout(async () => {
      this.debounceTimers.delete(filePath);
      await callback();
    }, debounceMs);

    this.debounceTimers.set(filePath, timer);
  }

  /**
   * 检查是否应该监控该文件
   */
  private shouldMonitorFile(filePath: string): boolean {
    const excludePatterns = this.config().get<string[]>('fileWatcher.excludePatterns', []);
    
    return !excludePatterns.some(pattern => {
      const regex = new RegExp(pattern.replace(/\*\*/g, '.*').replace(/\*/g, '[^/]*'));
      return regex.test(filePath);
    });
  }

  /**
   * 获取文件大小
   */
  private async getFileSize(filePath: string): Promise<number> {
    try {
      const stats = await fs.stat(filePath);
      return stats.size;
    } catch {
      return 0;
    }
  }

  /**
   * 更新文件快照
   */
  private async updateFileSnapshot(filePath: string): Promise<void> {
    try {
      const content = await fs.readFile(filePath, 'utf-8');
      const hash = crypto.createHash('md5').update(content).digest('hex');
      
      this.fileSnapshots.set(filePath, {
        filePath,
        lastModified: Date.now(),
        contentHash: hash,
        size: content.length
      });
    } catch (error) {
      // 文件可能被删除，移除快照
      this.fileSnapshots.delete(filePath);
    }
  }

  /**
   * 初始化文件快照
   */
  private async initializeSnapshots(): Promise<void> {
    this.logger('Initializing file snapshots...');
    // 实现初始化逻辑 - 可以在这里扫描工作空间
  }

  /**
   * 预加载重要文件的内容快照以提高diff响应速度
   * 现在使用WorkspaceSnapshotManager来管理
   */
  private async preloadImportantFiles(): Promise<void> {
    if (!vscode.workspace.rootPath) {
      return;
    }

    this.logger('Preloading important file contents using snapshot manager...');
    
    try {
      // 使用快照管理器的预加载功能
      await this.snapshotManager.preloadImportantFiles(vscode.workspace.rootPath);
      
      // 显示统计信息
      const stats = this.snapshotManager.getStats();
      this.logger(`Snapshot manager stats: ${stats.totalSnapshots} snapshots, ${stats.totalFiles} files, ${stats.memoryUsage}`);
      
    } catch (error) {
      this.logger(`Error during file preloading: ${error}`);
    }
  }

  /**
   * 映射增强源类型到基础源类型
   */
  private mapSourceToChangeSource(source: EnhancedChangeSource): ChangeSource {
    switch (source) {
      case EnhancedChangeSource.SII_CLI:
        return ChangeSource.SII_CLI;
      case EnhancedChangeSource.USER_MANUAL:
        return ChangeSource.USER;
      case EnhancedChangeSource.GIT_OPERATION:
      case EnhancedChangeSource.EXTERNAL_TOOL:
      case EnhancedChangeSource.VSCODE_EXTENSION:
        return ChangeSource.EXTERNAL;
      default:
        return ChangeSource.EXTERNAL;
    }
  }

  /**
   * 获取活跃会话信息
   */
  public getActiveSessions(): SIICommandSession[] {
    return Array.from(this.activeSessions.values());
  }

  /**
   * 清理已完成的会话
   */
  public cleanupCompletedSessions(): void {
    const maxAge = 60000; // 1分钟
    const now = Date.now();

    for (const [sessionId, session] of this.activeSessions) {
      if (session.status === 'completed' && (now - (session.endTime || session.startTime)) > maxAge) {
        this.activeSessions.delete(sessionId);
      }
    }
  }


}