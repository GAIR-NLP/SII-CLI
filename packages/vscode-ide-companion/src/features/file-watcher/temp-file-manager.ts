/**
 * 临时文件管理系统 - 为diff显示管理临时文件的创建、存储和清理
 */

import * as vscode from 'vscode';
import * as path from 'path';
import * as os from 'os';
import * as fs from 'fs/promises';
import * as crypto from 'crypto';

interface TempFileEntry {
  uri: vscode.Uri;
  filePath: string;
  content: string;
  contentHash: string;
  createdAt: number;
  lastAccessedAt: number;
  isReadonly: boolean;
  associatedSession?: string;
  tags: Set<string>;
}

export class TempFileManager {
  private tempDir: string | undefined;
  private tempFiles = new Map<string, TempFileEntry>();
  private fileIndex = 0;
  private cleanupInterval: NodeJS.Timeout | undefined;
  
  // 配置
  private readonly MAX_TEMP_FILES = 200;
  private readonly CLEANUP_INTERVAL = 5 * 60 * 1000; // 5分钟
  private readonly MAX_FILE_AGE = 30 * 60 * 1000; // 30分钟
  private readonly MAX_UNUSED_AGE = 10 * 60 * 1000; // 10分钟未访问

  constructor(private readonly logger: (message: string) => void) {
    this.startCleanupTimer();
  }

  /**
   * 创建临时文件用于diff显示
   */
  async createTempFile(
    content: string,
    fileName: string,
    options: {
      readonly?: boolean;
      sessionId?: string;
      tags?: string[];
      preserveExtension?: boolean;
    } = {}
  ): Promise<vscode.Uri> {
    if (!this.tempDir) {
      this.tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sii-cli-diff-'));
      this.logger(`Created temp directory: ${this.tempDir}`);
    }

    // 生成内容哈希用于去重
    const contentHash = crypto.createHash('md5').update(content).digest('hex');
    
    // 检查是否已经存在相同内容的文件
    for (const [key, entry] of this.tempFiles) {
      if (entry.contentHash === contentHash && entry.content === content) {
        entry.lastAccessedAt = Date.now();
        this.logger(`Reusing existing temp file: ${key}`);
        return entry.uri;
      }
    }

    // 生成唯一文件名
    const timestamp = Date.now();
    let tempFileName: string;
    
    if (options.preserveExtension) {
      const ext = path.extname(fileName);
      const name = path.basename(fileName, ext);
      tempFileName = `${this.fileIndex++}-${timestamp}-${name}${ext}`;
    } else {
      tempFileName = `${this.fileIndex++}-${timestamp}-${fileName}`;
    }

    const tempFilePath = path.join(this.tempDir, tempFileName);
    const uri = vscode.Uri.file(tempFilePath);

    try {
      // 写入文件内容
      await fs.writeFile(tempFilePath, content, 'utf-8');
      
      // 如果是只读文件，设置权限
      if (options.readonly) {
        try {
          await fs.chmod(tempFilePath, 0o444); // 只读权限
        } catch (error) {
          // 忽略权限设置失败
          this.logger(`Failed to set readonly permission for ${tempFilePath}: ${error}`);
        }
      }

      // 记录临时文件信息
      const entry: TempFileEntry = {
        uri,
        filePath: tempFilePath,
        content,
        contentHash,
        createdAt: timestamp,
        lastAccessedAt: timestamp,
        isReadonly: options.readonly || false,
        associatedSession: options.sessionId,
        tags: new Set(options.tags || [])
      };

      this.tempFiles.set(tempFilePath, entry);
      this.logger(`Created temp file: ${tempFilePath} (hash: ${contentHash.substring(0, 8)})`);

      // 检查是否需要清理旧文件
      if (this.tempFiles.size > this.MAX_TEMP_FILES) {
        await this.cleanupOldFiles();
      }

      return uri;

    } catch (error) {
      this.logger(`Failed to create temp file ${tempFilePath}: ${error}`);
      throw error;
    }
  }

  /**
   * 为diff创建专门的临时文件对
   */
  async createDiffFiles(
    originalContent: string,
    newContent: string,
    baseFileName: string,
    options: {
      sessionId?: string;
      operation?: string;
      timestamp?: number;
    } = {}
  ): Promise<{ originalUri: vscode.Uri; newUri: vscode.Uri }> {
    const timestamp = options.timestamp || Date.now();
    const timeStr = new Date(timestamp).toLocaleTimeString().replace(/:/g, '-');
    const sessionTag = options.sessionId?.substring(0, 8) || 'unknown';

    const commonOptions = {
      sessionId: options.sessionId,
      tags: ['diff', options.operation || 'unknown'],
      preserveExtension: true
    };

    // 创建原始内容文件（只读）
    const originalUri = await this.createTempFile(
      originalContent,
      `original-${timeStr}-${sessionTag}-${baseFileName}`,
      { ...commonOptions, readonly: true, tags: [...commonOptions.tags, 'original'] }
    );

    // 创建新内容文件
    const newUri = await this.createTempFile(
      newContent,
      `modified-${timeStr}-${sessionTag}-${baseFileName}`,
      { ...commonOptions, tags: [...commonOptions.tags, 'modified'] }
    );

    return { originalUri, newUri };
  }

  /**
   * 创建特殊的比较文件（如空文件用于新建/删除文件的diff）
   */
  async createSpecialDiffFile(
    type: 'empty' | 'deleted',
    baseFileName: string,
    options: {
      sessionId?: string;
      originalContent?: string;
    } = {}
  ): Promise<vscode.Uri> {
    let content = '';
    let prefix = type;

    if (type === 'deleted' && options.originalContent) {
      content = options.originalContent;
      prefix = 'deleted';
    }

    return await this.createTempFile(
      content,
      `${prefix}-${baseFileName}`,
      {
        readonly: true,
        sessionId: options.sessionId,
        tags: [type, 'diff'],
        preserveExtension: true
      }
    );
  }

  /**
   * 获取与会话相关的临时文件
   */
  getSessionFiles(sessionId: string): TempFileEntry[] {
    return Array.from(this.tempFiles.values())
      .filter(entry => entry.associatedSession === sessionId);
  }

  /**
   * 获取带有特定标签的文件
   */
  getFilesByTag(tag: string): TempFileEntry[] {
    return Array.from(this.tempFiles.values())
      .filter(entry => entry.tags.has(tag));
  }

  /**
   * 清理指定会话的临时文件
   */
  async cleanupSessionFiles(sessionId: string): Promise<void> {
    const sessionFiles = this.getSessionFiles(sessionId);
    
    for (const entry of sessionFiles) {
      await this.deleteTempFile(entry.filePath);
    }

    this.logger(`Cleaned up ${sessionFiles.length} files for session ${sessionId}`);
  }

  /**
   * 清理过期的临时文件
   */
  async cleanupOldFiles(): Promise<void> {
    const now = Date.now();
    const filesToDelete: string[] = [];

    for (const [filePath, entry] of this.tempFiles) {
      const age = now - entry.createdAt;
      const unusedTime = now - entry.lastAccessedAt;

      // 删除条件：
      // 1. 超过最大年龄
      // 2. 长时间未访问
      if (age > this.MAX_FILE_AGE || unusedTime > this.MAX_UNUSED_AGE) {
        filesToDelete.push(filePath);
      }
    }

    // 如果文件太多，删除最旧的文件
    if (this.tempFiles.size > this.MAX_TEMP_FILES) {
      const sortedEntries = Array.from(this.tempFiles.entries())
        .sort(([,a], [,b]) => a.lastAccessedAt - b.lastAccessedAt);
      
      const excessCount = this.tempFiles.size - Math.floor(this.MAX_TEMP_FILES * 0.8);
      for (let i = 0; i < excessCount && i < sortedEntries.length; i++) {
        filesToDelete.push(sortedEntries[i][0]);
      }
    }

    // 执行删除
    for (const filePath of filesToDelete) {
      await this.deleteTempFile(filePath);
    }

    if (filesToDelete.length > 0) {
      this.logger(`Cleaned up ${filesToDelete.length} old temp files`);
    }
  }

  /**
   * 删除单个临时文件
   */
  private async deleteTempFile(filePath: string): Promise<void> {
    try {
      await fs.unlink(filePath);
      this.tempFiles.delete(filePath);
    } catch (error) {
      // 文件可能已经被删除，忽略错误
      this.tempFiles.delete(filePath);
    }
  }

  /**
   * 标记文件为已访问
   */
  markFileAccessed(uri: vscode.Uri): void {
    const entry = this.tempFiles.get(uri.fsPath);
    if (entry) {
      entry.lastAccessedAt = Date.now();
    }
  }

  /**
   * 启动清理定时器
   */
  private startCleanupTimer(): void {
    this.cleanupInterval = setInterval(() => {
      this.cleanupOldFiles().catch(error => {
        this.logger(`Error during automatic cleanup: ${error}`);
      });
    }, this.CLEANUP_INTERVAL);
  }

  /**
   * 获取统计信息
   */
  getStats(): {
    totalFiles: number;
    totalSize: number;
    sessionCount: number;
    oldestFile: number;
    newestFile: number;
  } {
    const entries = Array.from(this.tempFiles.values());
    const sessions = new Set(entries.map(e => e.associatedSession).filter(Boolean));
    
    let totalSize = 0;
    let oldestTime = Infinity;
    let newestTime = 0;

    for (const entry of entries) {
      totalSize += entry.content.length;
      oldestTime = Math.min(oldestTime, entry.createdAt);
      newestTime = Math.max(newestTime, entry.createdAt);
    }

    return {
      totalFiles: entries.length,
      totalSize,
      sessionCount: sessions.size,
      oldestFile: oldestTime === Infinity ? 0 : oldestTime,
      newestFile: newestTime
    };
  }

  /**
   * 清理所有临时文件并关闭管理器
   */
  async cleanup(): Promise<void> {
    // 停止清理定时器
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = undefined;
    }

    // 删除所有临时文件
    for (const filePath of this.tempFiles.keys()) {
      await this.deleteTempFile(filePath);
    }

    // 删除临时目录
    if (this.tempDir) {
      try {
        await fs.rmdir(this.tempDir);
        this.logger(`Removed temp directory: ${this.tempDir}`);
      } catch (error) {
        this.logger(`Failed to remove temp directory: ${error}`);
      }
    }

    this.tempFiles.clear();
  }
}