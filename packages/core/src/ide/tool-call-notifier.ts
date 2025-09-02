/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { z } from 'zod';

/**
 * 工具调用状态类型
 */
export enum ToolCallStatus {
  STARTED = 'started',                // 工具调用开始
  AWAITING_APPROVAL = 'awaiting_approval',  // 等待用户确认
  APPROVED = 'approved',              // 用户确认执行
  CANCELLED = 'cancelled',            // 用户取消执行
  EXECUTING = 'executing',            // 正在执行
  COMPLETED = 'completed',            // 执行完成
  FAILED = 'failed',                  // 执行失败
}

/**
 * 工具调用通知事件的Zod schema
 */
export const ToolCallNotificationEventSchema = z.object({
  callId: z.string(),                 // 工具调用ID
  sessionId: z.string().optional(),   // 会话ID
  toolName: z.string(),               // 工具名称
  status: z.enum(['started', 'awaiting_approval', 'approved', 'cancelled', 'executing', 'completed', 'failed']),
  timestamp: z.number(),
  parameters: z.record(z.any()).optional(), // 工具参数
  result: z.any().optional(),         // 执行结果
  error: z.string().optional(),       // 错误信息
  durationMs: z.number().optional(),  // 执行时长
  metadata: z.record(z.any()).optional(), // 额外元数据
});

export type ToolCallNotificationEvent = z.infer<typeof ToolCallNotificationEventSchema>;

/**
 * 工具调用通知的MCP schema
 */
export const ToolCallNotificationSchema = z.object({
  method: z.literal('ide/toolCalled'),
  params: ToolCallNotificationEventSchema,
});

/**
 * 工具调用通知器
 * 负责在SII CLI执行工具调用时发送通知到IDE
 */
export class ToolCallNotifier {
  private subscribers = new Set<(event: ToolCallNotificationEvent) => void>();
  private isEnabled = true;
  private activeCalls = new Map<string, { startTime: number; sessionId?: string }>();

  /**
   * 启用/禁用通知
   */
  setEnabled(enabled: boolean): void {
    this.isEnabled = enabled;
  }

  /**
   * 订阅工具调用事件
   */
  subscribe(callback: (event: ToolCallNotificationEvent) => void): () => void {
    this.subscribers.add(callback);
    return () => {
      this.subscribers.delete(callback);
    };
  }

  /**
   * 通知工具调用开始
   */
  notifyToolCallStarted(callId: string, toolName: string, parameters?: Record<string, any>, sessionId?: string): void {
    if (!this.isEnabled) {
      console.log('[ToolCallNotifier] Notifier is disabled');
      return;
    }

    this.activeCalls.set(callId, { startTime: Date.now(), sessionId });
    this.notifyToolCall({
      callId,
      sessionId,
      toolName,
      status: ToolCallStatus.STARTED,
      parameters,
    });
  }

  /**
   * 通知工具调用等待用户确认
   */
  notifyToolCallAwaitingApproval(callId: string, toolName: string, parameters?: Record<string, any>): void {
    const callInfo = this.activeCalls.get(callId);
    this.notifyToolCall({
      callId,
      sessionId: callInfo?.sessionId,
      toolName,
      status: ToolCallStatus.AWAITING_APPROVAL,
      parameters,
    });
  }

  /**
   * 通知用户确认执行
   */
  notifyToolCallApproved(callId: string, toolName: string): void {
    const callInfo = this.activeCalls.get(callId);
    this.notifyToolCall({
      callId,
      sessionId: callInfo?.sessionId,
      toolName,
      status: ToolCallStatus.APPROVED,
    });
  }

  /**
   * 通知用户取消执行
   */
  notifyToolCallCancelled(callId: string, toolName: string, reason?: string): void {
    const callInfo = this.activeCalls.get(callId);
    this.notifyToolCall({
      callId,
      sessionId: callInfo?.sessionId,
      toolName,
      status: ToolCallStatus.CANCELLED,
      error: reason,
    });
    this.activeCalls.delete(callId);
  }

  /**
   * 通知工具调用正在执行
   */
  notifyToolCallExecuting(callId: string, toolName: string): void {
    const callInfo = this.activeCalls.get(callId);
    this.notifyToolCall({
      callId,
      sessionId: callInfo?.sessionId,
      toolName,
      status: ToolCallStatus.EXECUTING,
    });
  }

  /**
   * 通知工具调用完成
   */
  notifyToolCallCompleted(callId: string, toolName: string, result?: any): void {
    const callInfo = this.activeCalls.get(callId);
    const durationMs = callInfo ? Date.now() - callInfo.startTime : undefined;
    
    this.notifyToolCall({
      callId,
      sessionId: callInfo?.sessionId,
      toolName,
      status: ToolCallStatus.COMPLETED,
      result,
      durationMs,
    });
    this.activeCalls.delete(callId);
  }

  /**
   * 通知工具调用失败
   */
  notifyToolCallFailed(callId: string, toolName: string, error: string): void {
    const callInfo = this.activeCalls.get(callId);
    const durationMs = callInfo ? Date.now() - callInfo.startTime : undefined;

    this.notifyToolCall({
      callId,
      sessionId: callInfo?.sessionId,
      toolName,
      status: ToolCallStatus.FAILED,
      error,
      durationMs,
    });
    this.activeCalls.delete(callId);
  }

  /**
   * 通知工具调用事件
   */
  private notifyToolCall(event: Omit<ToolCallNotificationEvent, 'timestamp'>): void {
    console.log(`[TOOL-CALL-NOTIFIER] notifyToolCall called:`);
    console.log(`  - callId: ${event.callId}`);
    console.log(`  - toolName: ${event.toolName}`);
    console.log(`  - status: ${event.status}`);
    console.log(`  - sessionId: ${event.sessionId || 'none'}`);

    const fullEvent: ToolCallNotificationEvent = {
      ...event,
      timestamp: Date.now(),
    };

    console.log(`[ToolCallNotifier] Notifying ${this.subscribers.size} subscribers for tool call: ${fullEvent.callId} (${fullEvent.status})`);
    this.subscribers.forEach(callback => {
      try {
        callback(fullEvent);
      } catch (error) {
        console.error(`[ToolCallNotifier] Error in subscriber callback:`, error);
      }
    });
  }
}

// 创建全局实例
export const toolCallNotifier = new ToolCallNotifier();