/**
 * 文件变化历史管理器 - 负责存储和查询文件变化历史
 */

import { FileChange, IFileChangeHistory } from './types';

export class FileChangeHistory implements IFileChangeHistory {
  private changes: FileChange[] = [];
  private maxEntries: number;

  constructor(maxEntries: number = 100) {
    this.maxEntries = maxEntries;
  }

  addChange(change: FileChange): void {
    this.changes.push(change);

    // 保持历史记录数量在限制内
    if (this.changes.length > this.maxEntries) {
      const removeCount = this.changes.length - this.maxEntries;
      this.changes.splice(0, removeCount);
    }
  }

  getChanges(filePath?: string): FileChange[] {
    if (!filePath) {
      return [...this.changes].sort((a, b) => b.timestamp - a.timestamp);
    }

    return this.changes
      .filter(change => change.filePath === filePath)
      .sort((a, b) => b.timestamp - a.timestamp);
  }

  getChangesByTimeRange(start: number, end: number): FileChange[] {
    return this.changes
      .filter(change => change.timestamp >= start && change.timestamp <= end)
      .sort((a, b) => b.timestamp - a.timestamp);
  }

  getChangesBySource(source: string): FileChange[] {
    return this.changes
      .filter(change => change.source === source)
      .sort((a, b) => b.timestamp - a.timestamp);
  }

  getLatestChanges(count: number): FileChange[] {
    return [...this.changes]
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, count);
  }

  clear(): void {
    this.changes = [];
  }

  get size(): number {
    return this.changes.length;
  }

  /**
   * 获取统计信息
   */
  getStats() {
    const stats = {
      total: this.changes.length,
      byType: {} as Record<string, number>,
      bySource: {} as Record<string, number>,
      byDate: {} as Record<string, number>,
      oldestChange: null as FileChange | null,
      newestChange: null as FileChange | null
    };

    if (this.changes.length === 0) {
      return stats;
    }

    // 按类型统计
    this.changes.forEach(change => {
      stats.byType[change.changeType] = (stats.byType[change.changeType] || 0) + 1;
      stats.bySource[change.source] = (stats.bySource[change.source] || 0) + 1;

      // 按日期统计
      const date = new Date(change.timestamp).toDateString();
      stats.byDate[date] = (stats.byDate[date] || 0) + 1;
    });

    // 获取最早和最新的变化
    const sortedChanges = [...this.changes].sort((a, b) => a.timestamp - b.timestamp);
    stats.oldestChange = sortedChanges[0];
    stats.newestChange = sortedChanges[sortedChanges.length - 1];

    return stats;
  }

  /**
   * 导出历史记录到JSON格式
   */
  exportToJson(): string {
    return JSON.stringify({
      exportTime: Date.now(),
      maxEntries: this.maxEntries,
      changes: this.changes,
      stats: this.getStats()
    }, null, 2);
  }

  /**
   * 从JSON格式导入历史记录
   */
  importFromJson(jsonData: string): void {
    try {
      const data = JSON.parse(jsonData);
      if (data.changes && Array.isArray(data.changes)) {
        this.changes = data.changes.slice(-this.maxEntries);
      }
    } catch (error) {
      throw new Error(`Failed to import history: ${error}`);
    }
  }
}