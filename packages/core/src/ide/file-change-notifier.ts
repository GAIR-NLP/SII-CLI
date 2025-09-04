/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { z } from 'zod';

/**
 * 文件变化类型
 */
export enum FileChangeType {
  CREATED = 'created',
  MODIFIED = 'modified',
  DELETED = 'deleted',
}

/**
 * 变化源类型
 */
export enum ChangeSource {
  SII_CLI = 'sii-cli',
  USER = 'user',
  EXTERNAL = 'external',
}

/**
 * 文件变化事件的Zod schema
 */
export const FileChangeEventSchema = z.object({
  filePath: z.string(),
  changeType: z.enum(['created', 'modified', 'deleted']),
  source: z.enum(['sii-cli', 'user', 'external']),
  timestamp: z.number(),
  toolName: z.string().optional(), // 触发变化的工具名称
  diff: z.string().optional(), // 变化的diff内容
  originalContent: z.string().optional(),
  newContent: z.string().optional(),
  metadata: z.record(z.any()).optional(), // 额外的元数据
});

export type FileChangeEvent = z.infer<typeof FileChangeEventSchema>;

/**
 * 文件变化通知的MCP schema
 */
export const FileChangeNotificationSchema = z.object({
  method: z.literal('ide/fileChanged'),
  params: FileChangeEventSchema,
});

/**
 * 文件变化通知器
 * 负责在SII CLI执行文件操作时发送通知到IDE
 */
export class FileChangeNotifier {
  private subscribers = new Set<(event: FileChangeEvent) => void>();
  private isEnabled = true;

  /**
   * 启用/禁用通知
   */
  setEnabled(enabled: boolean): void {
    this.isEnabled = enabled;
  }

  /**
   * 订阅文件变化事件
   */
  subscribe(callback: (event: FileChangeEvent) => void): () => void {
    this.subscribers.add(callback);
    return () => {
      this.subscribers.delete(callback);
    };
  }

  /**
   * 通知文件变化
   */
  notifyFileChange(event: Omit<FileChangeEvent, 'timestamp'>): void {
    if (!this.isEnabled) {
      console.log('[FileChangeNotifier] Notifier is disabled');
      return;
    }

    // 🔧 调试：追踪文件变更通知
    console.log(`[FILE-CHANGE-NOTIFIER] notifyFileChange called:`);
    console.log(`  - filePath: ${event.filePath}`);
    console.log(`  - changeType: ${event.changeType}`);
    console.log(`  - toolName: ${event.toolName}`);
    console.log(`  - originalContent available: ${!!event.originalContent} (${event.originalContent?.length || 0} chars)`);
    console.log(`  - newContent available: ${!!event.newContent} (${event.newContent?.length || 0} chars)`);

    const fullEvent: FileChangeEvent = {
      ...event,
      timestamp: Date.now(),
    };

    console.log(`[FileChangeNotifier] Notifying ${this.subscribers.size} subscribers for file: ${fullEvent.filePath} (${fullEvent.changeType})`);

    // 通知所有订阅者
    for (const callback of this.subscribers) {
      try {
        callback(fullEvent);
        console.log('[FileChangeNotifier] Successfully notified subscriber');
      } catch (error) {
        console.error('Error in file change notification callback:', error);
      }
    }
  }

  /**
   * 便捷方法：通知文件创建
   */
  notifyFileCreated(
    filePath: string,
    toolName: string,
    content?: string,
    metadata?: Record<string, any>
  ): void {
    // 🔧 调试：追踪新文件创建通知
    console.log(`[FILE-CHANGE-NOTIFIER] notifyFileCreated called:`);
    console.log(`  - filePath: ${filePath}`);
    console.log(`  - toolName: ${toolName}`);
    console.log(`  - content available: ${!!content} (${content?.length || 0} chars)`);
    console.log(`  - content preview: ${JSON.stringify(content?.substring(0, 100) || 'undefined')}`);

    this.notifyFileChange({
      filePath,
      changeType: FileChangeType.CREATED,
      source: ChangeSource.SII_CLI,
      toolName,
      // 🔧 修复：新文件创建时，originalContent应该是空字符串
      originalContent: '',
      newContent: content,
      metadata,
    });
  }

  /**
   * 便捷方法：通知文件修改
   */
  notifyFileModified(
    filePath: string,
    toolName: string,
    originalContent?: string,
    newContent?: string,
    diff?: string,
    metadata?: Record<string, any>
  ): void {
    this.notifyFileChange({
      filePath,
      changeType: FileChangeType.MODIFIED,
      source: ChangeSource.SII_CLI,
      toolName,
      originalContent,
      newContent,
      diff,
      metadata,
    });
  }

  /**
   * 便捷方法：通知文件删除
   */
  notifyFileDeleted(
    filePath: string,
    toolName: string,
    originalContent?: string,
    metadata?: Record<string, any>
  ): void {
    this.notifyFileChange({
      filePath,
      changeType: FileChangeType.DELETED,
      source: ChangeSource.SII_CLI,
      toolName,
      originalContent,
      metadata,
    });
  }
}

/**
 * 全局文件变化通知器实例
 */
export const fileChangeNotifier = new FileChangeNotifier();
