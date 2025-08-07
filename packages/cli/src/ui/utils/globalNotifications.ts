/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Notification } from '../contexts/NotificationContext.js';
import { terminalMessages } from './terminalMessages.js';

// 系统状态管理器的类型定义（避免循环依赖）
interface SystemStatusManager {
  setStreamingStatus: (status: 'enabled' | 'disabled' | 'fallback', message?: string) => string;
  setAuthStatus: (status: 'success' | 'failed' | 'checking', method?: string, message?: string) => string;
  setNetworkStatus: (status: 'connected' | 'error' | 'timeout', message?: string) => string;
}

/**
 * 全局通知管理器
 * 提供简化的API接口，方便在任何地方调用通知功能
 */
class GlobalNotificationManager {
  private addNotificationFn: ((notification: Omit<Notification, 'id' | 'timestamp'>) => string) | null = null;
  private systemStatusManager: SystemStatusManager | null = null;

  /**
   * 初始化全局通知管理器
   * 这个方法应该在NotificationProvider内部调用
   */
  initialize(
    addNotificationFn: (notification: Omit<Notification, 'id' | 'timestamp'>) => string,
    systemStatusManager?: SystemStatusManager
  ) {
    this.addNotificationFn = addNotificationFn;
    this.systemStatusManager = systemStatusManager || null;
  }

  /**
   * 检查是否已初始化
   */
  private ensureInitialized() {
    if (!this.addNotificationFn) {
      console.warn('GlobalNotificationManager not initialized. Notifications will be logged to console.');
      return false;
    }
    return true;
  }

  /**
   * 显示信息通知
   */
  info(title: string, message?: string, duration?: number): string | null {
    if (this.ensureInitialized()) {
      return this.addNotificationFn!({
        type: 'info',
        title,
        message,
        duration,
      });
    } else {
      console.info(`ℹ️ ${title}${message ? `: ${message}` : ''}`);
      return null;
    }
  }

  /**
   * 显示警告通知
   */
  warning(title: string, message?: string, duration?: number): string | null {
    if (this.ensureInitialized()) {
      return this.addNotificationFn!({
        type: 'warning',
        title,
        message,
        duration,
      });
    } else {
      console.warn(`⚠️ ${title}${message ? `: ${message}` : ''}`);
      return null;
    }
  }

  /**
   * 显示错误通知
   */
  error(title: string, message?: string, duration?: number): string | null {
    if (this.ensureInitialized()) {
      return this.addNotificationFn!({
        type: 'error',
        title,
        message,
        duration,
      });
    } else {
      console.error(`❌ ${title}${message ? `: ${message}` : ''}`);
      return null;
    }
  }

  /**
   * 显示成功通知
   */
  success(title: string, message?: string, duration?: number): string | null {
    if (this.ensureInitialized()) {
      return this.addNotificationFn!({
        type: 'success',
        title,
        message,
        duration,
      });
    } else {
      console.log(`✅ ${title}${message ? `: ${message}` : ''}`);
      return null;
    }
  }

  /**
   * 显示流式回退通知
   * 同时更新系统状态和发送终端消息
   */
  streamingFallback(errorMessage: string): string | null {
    // 更新系统状态
    if (this.systemStatusManager) {
      this.systemStatusManager.setStreamingStatus('fallback', `流式失败: ${errorMessage}`);
    }

    // 发送终端消息
    terminalMessages.streamingFallback(errorMessage);

    // 显示临时通知
    return this.warning(
      '🔄 切换到非流式模式',
      `流式请求失败，自动回退: ${errorMessage}`,
      3000
    );
  }

  /**
   * 显示流式禁用通知
   * 同时更新系统状态和发送终端消息
   */
  streamingDisabled(): string | null {
    // 更新系统状态
    if (this.systemStatusManager) {
      this.systemStatusManager.setStreamingStatus('disabled', '多次失败后已禁用');
    }

    // 发送终端消息
    terminalMessages.streamingDisabled();

    // 显示临时通知
    return this.info(
      '🚫 流式模式已禁用',
      '多次失败后已切换到非流式模式',
      4000
    );
  }

  /**
   * 显示认证成功通知
   */
  authSuccess(method: string, username?: string): string | null {
    return this.success(
      '🔐 认证成功',
      `已通过 ${method}${username ? ` (${username})` : ''} 认证`,
      2000
    );
  }

  /**
   * 显示认证失败通知
   */
  authError(method: string, error: string): string | null {
    return this.error(
      '🔐 认证失败',
      `${method} 认证失败: ${error}`,
      5000
    );
  }

  /**
   * 显示网络错误通知
   */
  networkError(message: string): string | null {
    return this.error(
      '🌐 网络错误',
      message,
      4000
    );
  }

  /**
   * 显示配置更新通知
   */
  configUpdated(setting: string): string | null {
    return this.info(
      '⚙️ 配置已更新',
      `${setting} 设置已保存`,
      2000
    );
  }

  /**
   * 显示文件操作通知
   */
  fileOperation(operation: string, filename: string, success: boolean): string | null {
    if (success) {
      return this.success(
        `📁 ${operation}成功`,
        filename,
        2000
      );
    } else {
      return this.error(
        `📁 ${operation}失败`,
        filename,
        3000
      );
    }
  }
}

// 创建全局实例
export const globalNotifications = new GlobalNotificationManager();

// 便捷的全局函数
export const notify = {
  info: (title: string, message?: string, duration?: number) => 
    globalNotifications.info(title, message, duration),
  
  warning: (title: string, message?: string, duration?: number) => 
    globalNotifications.warning(title, message, duration),
  
  error: (title: string, message?: string, duration?: number) => 
    globalNotifications.error(title, message, duration),
  
  success: (title: string, message?: string, duration?: number) => 
    globalNotifications.success(title, message, duration),
  
  streamingFallback: (errorMessage: string) =>
    globalNotifications.streamingFallback(errorMessage),

  streamingDisabled: () =>
    globalNotifications.streamingDisabled(),
  
  authSuccess: (method: string, username?: string) => 
    globalNotifications.authSuccess(method, username),
  
  authError: (method: string, error: string) => 
    globalNotifications.authError(method, error),
  
  networkError: (message: string) => 
    globalNotifications.networkError(message),
  
  configUpdated: (setting: string) => 
    globalNotifications.configUpdated(setting),
  
  fileOperation: (operation: string, filename: string, success: boolean) => 
    globalNotifications.fileOperation(operation, filename, success),
};

// 导出类型
export type NotificationType = 'info' | 'warning' | 'error' | 'success';
export type NotificationOptions = {
  title: string;
  message?: string;
  duration?: number;
  type?: NotificationType;
};
