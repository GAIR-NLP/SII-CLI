/**
 * 操作去重器 - 基于内容哈希的可靠幂等机制
 * 避免基于时间的脆弱去重方案
 */

import * as crypto from 'crypto';

export interface OperationFingerprint {
  /** 文件路径标准化后的哈希 */
  filePathHash: string;
  /** 操作类型 */
  operationType: 'created' | 'modified' | 'deleted';
  /** 内容哈希（如果有内容变更） */
  contentHash?: string;
  /** 操作来源 */
  source: 'sii-cli' | 'mcp' | 'diff-api' | 'user' | 'external';
  /** 生成时间戳 */
  timestamp: number;
}

export interface OperationContext {
  filePath: string;
  operationType: 'create' | 'modify' | 'delete' | 'created' | 'modified' | 'deleted';
  originalContent?: string;
  newContent?: string;
  source: 'sii-cli' | 'mcp' | 'diff-api' | 'user' | 'external';
  operationId?: string;
  sessionId?: string;
  toolName?: string;
}

export class OperationDeduplicator {
  private processedOperations = new Map<string, OperationFingerprint>();
  
  // 基于会话的操作跟踪 - 每个SII CLI会话的操作记录
  private sessionOperations = new Map<string, Set<string>>();
  
  // 全局操作计数器，用于调试
  private operationCounter = 0;

  constructor(
    private readonly logger: (message: string) => void
  ) {
    // 移除基于时间的清理机制
  }

  /**
   * 生成操作指纹
   */
  private generateOperationFingerprint(context: OperationContext): OperationFingerprint {
    // 标准化文件路径
    const normalizedPath = context.filePath.toLowerCase().replace(/\\/g, '/');
    const filePathHash = crypto.createHash('sha256').update(normalizedPath).digest('hex').substring(0, 16);
    
    // 智能判断真实操作类型
    const operationType = this.determineRealOperationType(context);
    
    // 生成稳定的内容哈希
    let contentHash: string | undefined;
    const originalContent = context.originalContent || '';
    const newContent = context.newContent || '';
    
    if (operationType === 'created') {
      // 创建文件：只基于新内容
      contentHash = crypto.createHash('sha256').update(newContent).digest('hex').substring(0, 16);
    } else if (operationType === 'modified') {
      // 修改文件：基于内容变化
      const contentKey = `FROM:${originalContent}|TO:${newContent}`;
      contentHash = crypto.createHash('sha256').update(contentKey).digest('hex').substring(0, 16);
    } else if (operationType === 'deleted') {
      // 删除文件：基于原内容
      contentHash = crypto.createHash('sha256').update(originalContent).digest('hex').substring(0, 16);
    }

    return {
      filePathHash,
      operationType,
      contentHash,
      source: context.source,
      timestamp: Date.now()
    };
  }

  /**
   * 智能判断真实操作类型
   * 不仅基于传入的类型，还要分析内容来确定真实操作
   */
  private determineRealOperationType(context: OperationContext): 'created' | 'modified' | 'deleted' {
    const providedType = this.normalizeOperationType(context.operationType);
    const originalContent = context.originalContent || '';
    const newContent = context.newContent || '';

    // 如果没有原内容但有新内容，这是创建操作
    if ((!originalContent || originalContent.trim() === '') && newContent.trim() !== '') {
      if (providedType !== 'created') {
        this.logger(`[DEDUP] Operation type corrected: ${providedType} → created for ${context.filePath}`);
      }
      return 'created';
    }

    // 如果有原内容但没有新内容，这是删除操作
    if (originalContent.trim() !== '' && (!newContent || newContent.trim() === '')) {
      if (providedType !== 'deleted') {
        this.logger(`[DEDUP] Operation type corrected: ${providedType} → deleted for ${context.filePath}`);
      }
      return 'deleted';
    }

    // 如果原内容和新内容都存在且不同，这是修改操作
    if (originalContent.trim() !== '' && newContent.trim() !== '' && originalContent !== newContent) {
      if (providedType !== 'modified') {
        this.logger(`[DEDUP] Operation type corrected: ${providedType} → modified for ${context.filePath}`);
      }
      return 'modified';
    }

    // 如果内容相同，可能是空操作，但保持原类型
    if (originalContent === newContent) {
      this.logger(`[DEDUP] Warning: No content change detected for ${context.filePath}, keeping type: ${providedType}`);
    }

    return providedType;
  }

  /**
   * 标准化操作类型
   */
  private normalizeOperationType(type: string): 'created' | 'modified' | 'deleted' {
    switch (type.toLowerCase()) {
      case 'create':
      case 'created':
        return 'created';
      case 'modify':
      case 'modified':
        return 'modified';
      case 'delete':
      case 'deleted':
        return 'deleted';
      default:
        return 'modified';
    }
  }

  /**
   * 生成操作的唯一标识符
   * 关键：不包含source和timestamp，专注于操作本身的唯一性
   */
  private generateOperationKey(fingerprint: OperationFingerprint): string {
    const components = [
      fingerprint.filePathHash,
      fingerprint.operationType,
      fingerprint.contentHash || 'no-content',
    ];
    // 不包含source，确保不同源的相同操作被识别为重复
    return crypto.createHash('sha256').update(components.join('|')).digest('hex').substring(0, 24);
  }


  /**
   * 检查操作是否已处理（幂等性检查）
   * 基于操作内容的唯一性和会话跟踪，不依赖时间
   */
  public isDuplicateOperation(context: OperationContext): boolean {
    const fingerprint = this.generateOperationFingerprint(context);
    const operationKey = this.generateOperationKey(fingerprint);

    this.operationCounter++;
    this.logger(`[DEDUP-${this.operationCounter}] Checking operation: ${context.filePath} (${fingerprint.operationType}) from ${context.source}`);

    // 1. 全局操作键检查
    if (this.processedOperations.has(operationKey)) {
      const existingOperation = this.processedOperations.get(operationKey)!;
      this.logger(`[DEDUP-${this.operationCounter}] ❌ Duplicate found by content: original from ${existingOperation.source}`);
      return true;
    }

    // 2. 会话级检查（如果有sessionId）
    if (context.sessionId) {
      if (!this.sessionOperations.has(context.sessionId)) {
        this.sessionOperations.set(context.sessionId, new Set());
      }
      
      const sessionOps = this.sessionOperations.get(context.sessionId)!;
      if (sessionOps.has(operationKey)) {
        this.logger(`[DEDUP-${this.operationCounter}] ❌ Duplicate found by session: ${context.sessionId}`);
        return true;
      }
    }

    // 3. 基于operationId的检查（向后兼容）
    if (context.operationId) {
      const operationIdKey = `operationId:${context.operationId}`;
      if (this.processedOperations.has(operationIdKey)) {
        this.logger(`[DEDUP-${this.operationCounter}] ❌ Duplicate found by operationId: ${context.operationId}`);
        return true;
      }
    }

    this.logger(`[DEDUP-${this.operationCounter}] ✅ New operation confirmed`);
    return false;
  }

  /**
   * 记录已处理的操作
   */
  public recordOperation(context: OperationContext): string {
    const fingerprint = this.generateOperationFingerprint(context);
    const operationKey = this.generateOperationKey(fingerprint);

    // 记录到全局操作映射
    this.processedOperations.set(operationKey, fingerprint);

    // 记录到会话级映射
    if (context.sessionId) {
      if (!this.sessionOperations.has(context.sessionId)) {
        this.sessionOperations.set(context.sessionId, new Set());
      }
      this.sessionOperations.get(context.sessionId)!.add(operationKey);
    }

    // 记录operationId（向后兼容）
    if (context.operationId) {
      const operationIdKey = `operationId:${context.operationId}`;
      this.processedOperations.set(operationIdKey, fingerprint);
    }

    this.logger(`[DEDUP] Operation recorded: ${context.filePath} (${fingerprint.operationType}) from ${context.source} -> ${operationKey}`);
    if (context.sessionId) {
      this.logger(`[DEDUP] Session ${context.sessionId} now has ${this.sessionOperations.get(context.sessionId)!.size} operations`);
    }
    
    return operationKey;
  }

  /**
   * 尝试处理操作（组合检查和记录）
   */
  public processOperation(context: OperationContext): { isDuplicate: boolean; operationKey?: string } {
    if (this.isDuplicateOperation(context)) {
      return { isDuplicate: true };
    }

    const operationKey = this.recordOperation(context);
    return { isDuplicate: false, operationKey };
  }

  /**
   * 强制记录操作（跳过重复检查，用于已知的新操作）
   */
  public forceRecordOperation(context: OperationContext): string {
    const fingerprint = this.generateOperationFingerprint(context);
    const operationKey = this.generateOperationKey(fingerprint);

    this.processedOperations.set(operationKey, fingerprint);
    this.logger(`[DEDUP] Operation force-recorded: ${context.filePath} (${fingerprint.operationType}) from ${context.source} -> ${operationKey}`);
    
    return operationKey;
  }

  /**
   * 清理特定会话的操作记录
   */
  public clearSession(sessionId: string): void {
    if (this.sessionOperations.has(sessionId)) {
      const sessionOps = this.sessionOperations.get(sessionId)!;
      this.logger(`[DEDUP] Clearing session ${sessionId} with ${sessionOps.size} operations`);
      
      // 从全局记录中移除这些操作
      for (const operationKey of sessionOps) {
        this.processedOperations.delete(operationKey);
      }
      
      this.sessionOperations.delete(sessionId);
    }
  }

  /**
   * 获取当前处理状态统计
   */
  public getStats(): { 
    totalOperations: number; 
    sourceBreakdown: Record<string, number>; 
    activeSessions: number;
    operationCounter: number;
  } {
    const sourceBreakdown: Record<string, number> = {};
    
    for (const fingerprint of this.processedOperations.values()) {
      // 跳过operationId键
      if (fingerprint && fingerprint.source) {
        sourceBreakdown[fingerprint.source] = (sourceBreakdown[fingerprint.source] || 0) + 1;
      }
    }

    return {
      totalOperations: this.processedOperations.size,
      sourceBreakdown,
      activeSessions: this.sessionOperations.size,
      operationCounter: this.operationCounter
    };
  }

  /**
   * 清理所有记录和资源
   */
  public dispose(): void {
    this.processedOperations.clear();
    this.sessionOperations.clear();
    this.operationCounter = 0;
    this.logger('[DEDUP] Deduplicator disposed');
  }
}