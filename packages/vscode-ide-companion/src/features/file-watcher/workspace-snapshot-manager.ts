/**
 * Workspace Snapshot Manager - 类似Cline的checkpoint系统
 * 提供文件内容快照、对比和恢复功能
 */

import * as crypto from 'crypto';
import * as fs from 'fs/promises';
import * as vscode from 'vscode';

/**
 * 文件快照数据结构
 */
export interface FileSnapshot {
  /** 文件路径 */
  filePath: string;
  /** 文件内容 */
  content: string;
  /** 内容哈希值 */
  contentHash: string;
  /** 快照时间戳 */
  timestamp: number;
  /** 文件大小 */
  size: number;
  /** 是否被修改 */
  isModified: boolean;
  /** 关联的任务ID */
  taskId?: string;
}

/**
 * 工作区快照
 */
export interface WorkspaceSnapshot {
  /** 快照ID */
  id: string;
  /** 快照名称 */
  name: string;
  /** 创建时间 */
  timestamp: number;
  /** 文件快照集合 */
  files: Map<string, FileSnapshot>;
  /** 关联的操作描述 */
  description?: string;
  /** 快照类型 */
  type: 'auto' | 'manual' | 'checkpoint';
}

export class WorkspaceSnapshotManager {
  private snapshots = new Map<string, WorkspaceSnapshot>();
  private currentSnapshots = new Map<string, FileSnapshot>();
  private readonly maxSnapshots = 50; // 最大快照数量
  private readonly maxAge = 3600000; // 1小时过期时间

  constructor(
    private readonly logger: (message: string) => void
  ) {}

  /**
   * 创建文件快照
   */
  async createFileSnapshot(filePath: string, taskId?: string): Promise<FileSnapshot | null> {
    try {
      const content = await fs.readFile(filePath, 'utf-8');
      const contentHash = crypto.createHash('md5').update(content).digest('hex');
      const stats = await fs.stat(filePath);
      
      const snapshot: FileSnapshot = {
        filePath,
        content,
        contentHash,
        timestamp: Date.now(),
        size: stats.size,
        isModified: false,
        taskId
      };

      // 与之前的快照比较，检测是否真正变化
      const previousSnapshot = this.currentSnapshots.get(filePath);
      if (previousSnapshot) {
        snapshot.isModified = previousSnapshot.contentHash !== contentHash;
      } else {
        // 第一次创建快照，标记为修改
        snapshot.isModified = true;
      }

      this.currentSnapshots.set(filePath, snapshot);
      this.logger(`File snapshot created: ${filePath} (hash: ${contentHash.substring(0, 8)}, modified: ${snapshot.isModified})`);
      
      return snapshot;
    } catch (error) {
      this.logger(`Failed to create file snapshot for ${filePath}: ${error}`);
      return null;
    }
  }

  /**
   * 检查文件是否真正发生变化
   */
  async hasFileChanged(filePath: string): Promise<boolean> {
    try {
      const currentContent = await fs.readFile(filePath, 'utf-8');
      const currentHash = crypto.createHash('md5').update(currentContent).digest('hex');

      const previousSnapshot = this.currentSnapshots.get(filePath);
      if (!previousSnapshot) {
        // 没有之前的快照，为现有文件创建初始快照
        this.logger(`Creating initial snapshot for existing file: ${filePath}`);
        await this.createFileSnapshot(filePath);
        // 对于现有文件的首次快照，认为没有变化（避免误触发diff）
        return false;
      }

      const changed = previousSnapshot.contentHash !== currentHash;
      this.logger(`File change check for ${filePath}: ${changed ? 'CHANGED' : 'UNCHANGED'} (${currentHash.substring(0, 8)} vs ${previousSnapshot.contentHash.substring(0, 8)})`);

      return changed;
    } catch (error) {
      this.logger(`Error checking file changes for ${filePath}: ${error}`);
      // 出现错误时，为了安全起见，认为文件发生了变化
      return true;
    }
  }

  /**
   * 创建工作区快照
   */
  async createWorkspaceSnapshot(
    name: string,
    filePaths: string[],
    type: 'auto' | 'manual' | 'checkpoint' = 'auto',
    description?: string
  ): Promise<WorkspaceSnapshot | null> {
    try {
      const id = crypto.randomUUID();
      const files = new Map<string, FileSnapshot>();
      
      // 为每个文件创建快照
      for (const filePath of filePaths) {
        const fileSnapshot = await this.createFileSnapshot(filePath);
        if (fileSnapshot) {
          files.set(filePath, fileSnapshot);
        }
      }

      const snapshot: WorkspaceSnapshot = {
        id,
        name,
        timestamp: Date.now(),
        files,
        description,
        type
      };

      this.snapshots.set(id, snapshot);
      this.logger(`Workspace snapshot created: ${name} (${files.size} files, type: ${type})`);
      
      // 清理过期快照
      this.cleanupOldSnapshots();
      
      return snapshot;
    } catch (error) {
      this.logger(`Failed to create workspace snapshot: ${error}`);
      return null;
    }
  }

  /**
   * 获取文件的差异信息
   */
  async getFileDiff(filePath: string): Promise<{
    hasChanges: boolean;
    originalContent?: string;
    currentContent?: string;
    diff?: string;
  }> {
    try {
      const snapshot = this.currentSnapshots.get(filePath);
      if (!snapshot) {
        return { hasChanges: true };
      }

      const currentContent = await fs.readFile(filePath, 'utf-8');
      const hasChanges = snapshot.content !== currentContent;

      return {
        hasChanges,
        originalContent: snapshot.content,
        currentContent,
        diff: hasChanges ? this.createSimpleDiff(snapshot.content, currentContent) : undefined
      };
    } catch (error) {
      this.logger(`Error getting file diff for ${filePath}: ${error}`);
      return { hasChanges: true };
    }
  }

  /**
   * 创建简单的diff字符串
   */
  private createSimpleDiff(original: string, current: string): string {
    const originalLines = original.split('\n');
    const currentLines = current.split('\n');
    
    let diff = '';
    const maxLines = Math.max(originalLines.length, currentLines.length);
    
    for (let i = 0; i < maxLines; i++) {
      const originalLine = originalLines[i] || '';
      const currentLine = currentLines[i] || '';
      
      if (originalLine !== currentLine) {
        if (originalLine) {
          diff += `- ${originalLine}\n`;
        }
        if (currentLine) {
          diff += `+ ${currentLine}\n`;
        }
      } else {
        diff += `  ${originalLine}\n`;
      }
    }
    
    return diff;
  }

  /**
   * 获取快照列表
   */
  getSnapshots(): WorkspaceSnapshot[] {
    return Array.from(this.snapshots.values()).sort((a, b) => b.timestamp - a.timestamp);
  }

  /**
   * 获取特定快照
   */
  getSnapshot(id: string): WorkspaceSnapshot | undefined {
    return this.snapshots.get(id);
  }

  /**
   * 比较两个快照
   */
  compareSnapshots(snapshot1Id: string, snapshot2Id: string): {
    changedFiles: string[];
    addedFiles: string[];
    deletedFiles: string[];
  } {
    const snapshot1 = this.snapshots.get(snapshot1Id);
    const snapshot2 = this.snapshots.get(snapshot2Id);
    
    if (!snapshot1 || !snapshot2) {
      return { changedFiles: [], addedFiles: [], deletedFiles: [] };
    }

    const files1 = new Set(snapshot1.files.keys());
    const files2 = new Set(snapshot2.files.keys());
    
    const changedFiles: string[] = [];
    const addedFiles: string[] = [];
    const deletedFiles: string[] = [];

    // 检查变化和删除的文件
    for (const filePath of files1) {
      if (files2.has(filePath)) {
        const file1 = snapshot1.files.get(filePath)!;
        const file2 = snapshot2.files.get(filePath)!;
        if (file1.contentHash !== file2.contentHash) {
          changedFiles.push(filePath);
        }
      } else {
        deletedFiles.push(filePath);
      }
    }

    // 检查新增的文件
    for (const filePath of files2) {
      if (!files1.has(filePath)) {
        addedFiles.push(filePath);
      }
    }

    return { changedFiles, addedFiles, deletedFiles };
  }

  /**
   * 清理过期的快照
   */
  private cleanupOldSnapshots(): void {
    const now = Date.now();
    const snapshots = Array.from(this.snapshots.entries());
    
    // 按时间排序，保留最新的
    snapshots.sort((a, b) => b[1].timestamp - a[1].timestamp);
    
    let removedCount = 0;
    
    for (let i = 0; i < snapshots.length; i++) {
      const [id, snapshot] = snapshots[i];
      
      // 保留手动快照和检查点
      if (snapshot.type === 'manual' || snapshot.type === 'checkpoint') {
        continue;
      }
      
      // 删除超出数量限制或过期的快照
      if (i >= this.maxSnapshots || (now - snapshot.timestamp) > this.maxAge) {
        this.snapshots.delete(id);
        removedCount++;
      }
    }
    
    if (removedCount > 0) {
      this.logger(`Cleaned up ${removedCount} old snapshots`);
    }
  }

  /**
   * 预加载重要文件的快照
   */
  async preloadImportantFiles(workspaceRoot: string): Promise<void> {
    try {
      const importantPatterns = [
        '**/*.ts', '**/*.js', '**/*.py', '**/*.md', 
        '**/package.json', '**/README.md', '**/*.tsx', '**/*.jsx'
      ];
      
      const workspaceFolders = vscode.workspace.workspaceFolders;
      if (!workspaceFolders) {
        return;
      }

      let preloadedCount = 0;
      
      for (const folder of workspaceFolders) {
        for (const pattern of importantPatterns) {
          const files = await vscode.workspace.findFiles(
            new vscode.RelativePattern(folder, pattern),
            '**/node_modules/**',
            10 // 限制每种模式最多10个文件
          );
          
          for (const file of files) {
            if (file.scheme === 'file') {
              await this.createFileSnapshot(file.fsPath);
              preloadedCount++;
            }
          }
        }
      }
      
      this.logger(`Preloaded ${preloadedCount} important file snapshots`);
    } catch (error) {
      this.logger(`Error preloading important files: ${error}`);
    }
  }

  /**
   * 获取统计信息
   */
  getStats(): {
    totalSnapshots: number;
    totalFiles: number;
    memoryUsage: string;
  } {
    let totalFiles = 0;
    let memoryUsage = 0;
    
    for (const snapshot of this.snapshots.values()) {
      totalFiles += snapshot.files.size;
      for (const file of snapshot.files.values()) {
        memoryUsage += file.content.length;
      }
    }
    
    return {
      totalSnapshots: this.snapshots.size,
      totalFiles,
      memoryUsage: `${(memoryUsage / 1024 / 1024).toFixed(2)} MB`
    };
  }

  /**
   * 清理所有快照
   */
  dispose(): void {
    this.snapshots.clear();
    this.currentSnapshots.clear();
    this.logger('Workspace snapshot manager disposed');
  }
}