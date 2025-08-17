/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Colors } from '../colors.js';

/**
 * 终端消息类型
 */
export type TerminalMessageType =
  | 'system'
  | 'streaming'
  | 'auth'
  | 'network'
  | 'error';

/**
 * 终端消息接口
 */
export interface TerminalMessage {
  type: TerminalMessageType;
  level: 'info' | 'warning' | 'error' | 'success';
  content: string;
  timestamp: Date;
  persistent: boolean; // 是否应该在聊天历史中保留
}

/**
 * 终端消息管理器
 * 负责在终端中显示系统消息，这些消息会保留在聊天历史中
 */
class TerminalMessageManager {
  private messageHandlers: ((message: TerminalMessage) => void)[] = [];

  /**
   * 注册消息处理器
   */
  registerHandler(handler: (message: TerminalMessage) => void) {
    this.messageHandlers.push(handler);
  }

  /**
   * 移除消息处理器
   */
  unregisterHandler(handler: (message: TerminalMessage) => void) {
    this.messageHandlers = this.messageHandlers.filter((h) => h !== handler);
  }

  /**
   * 发送消息到终端
   */
  private sendMessage(message: TerminalMessage) {
    this.messageHandlers.forEach((handler) => handler(message));
  }

  /**
   * 显示系统消息
   */
  system(
    content: string,
    level: TerminalMessage['level'] = 'info',
    persistent = true,
  ) {
    this.sendMessage({
      type: 'system',
      level,
      content,
      timestamp: new Date(),
      persistent,
    });
  }

  /**
   * 显示流式相关消息
   */
  streaming(
    content: string,
    level: TerminalMessage['level'] = 'info',
    persistent = true,
  ) {
    this.sendMessage({
      type: 'streaming',
      level,
      content,
      timestamp: new Date(),
      persistent,
    });
  }

  /**
   * 显示认证相关消息
   */
  auth(
    content: string,
    level: TerminalMessage['level'] = 'info',
    persistent = true,
  ) {
    this.sendMessage({
      type: 'auth',
      level,
      content,
      timestamp: new Date(),
      persistent,
    });
  }

  /**
   * 显示网络相关消息
   */
  network(
    content: string,
    level: TerminalMessage['level'] = 'info',
    persistent = true,
  ) {
    this.sendMessage({
      type: 'network',
      level,
      content,
      timestamp: new Date(),
      persistent,
    });
  }

  /**
   * 显示错误消息
   */
  error(content: string, persistent = true) {
    this.sendMessage({
      type: 'error',
      level: 'error',
      content,
      timestamp: new Date(),
      persistent,
    });
  }

  /**
   * 流式回退消息
   */
  streamingFallback(errorMessage: string) {
    this.streaming(
      `🔄 流式请求失败，已自动切换到非流式模式。原因: ${errorMessage}`,
      'warning',
      true,
    );
  }

  /**
   * 流式禁用消息
   */
  streamingDisabled() {
    this.streaming(
      '🚫 流式模式已被禁用，多次失败后系统已永久切换到非流式模式。',
      'warning',
      true,
    );
  }

  /**
   * 认证成功消息
   */
  authSuccess(method: string, username?: string) {
    this.auth(
      `🔐 认证成功: 已通过 ${method}${username ? ` (${username})` : ''} 完成身份验证。`,
      'success',
      true,
    );
  }

  /**
   * 认证失败消息
   */
  authFailure(method: string, error: string) {
    this.auth(
      `🔒 认证失败: ${method} 认证过程中出现错误 - ${error}`,
      'error',
      true,
    );
  }

  /**
   * 网络错误消息
   */
  networkError(message: string) {
    this.network(`🌐 网络错误: ${message}`, 'error', true);
  }

  /**
   * 配置更新消息
   */
  configUpdate(setting: string, value: string) {
    this.system(`[CONFIG] 配置已更新: ${setting} = ${value}`, 'info', true);
  }
}

// 创建全局实例
export const terminalMessages = new TerminalMessageManager();

/**
 * 获取消息的颜色
 */
export const getMessageColor = (level: TerminalMessage['level']) => {
  switch (level) {
    case 'success':
      return Colors.AccentGreen;
    case 'warning':
      return Colors.AccentYellow;
    case 'error':
      return Colors.AccentRed;
    case 'info':
    default:
      return Colors.AccentBlue;
  }
};

/**
 * 获取消息的图标
 */
export const getMessageIcon = (
  type: TerminalMessageType,
  level: TerminalMessage['level'],
) => {
  switch (type) {
    case 'streaming':
      return level === 'success'
        ? '[STREAM]'
        : level === 'warning'
          ? '[RETRY]'
          : '[FAIL]';
    case 'auth':
      return level === 'success'
        ? '[AUTH]'
        : level === 'error'
          ? '[LOCKED]'
          : '[KEY]';
    case 'network':
      return level === 'success'
        ? '[NET]'
        : level === 'error'
          ? '[CONN]'
          : '[WARN]';
    case 'error':
      return '[ERROR]';
    case 'system':
    default:
      return level === 'success'
        ? '[OK]'
        : level === 'warning'
          ? '[WARN]'
          : level === 'error'
            ? '[ERROR]'
            : '[INFO]';
  }
};
