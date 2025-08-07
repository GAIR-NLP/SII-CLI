/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { globalNotifications } from './globalNotifications.js';

// 定义通知处理器接口，避免循环依赖
interface NotificationHandler {
  showInfo(title: string, message?: string, duration?: number): void;
  showWarning(title: string, message?: string, duration?: number): void;
  showError(title: string, message?: string, duration?: number): void;
  showSuccess(title: string, message?: string, duration?: number): void;
  showStreamingFallback(errorMessage: string): void;
  showStreamingDisabled(): void;
}

/**
 * UI通知处理器，将核心模块的通知桥接到全局通知系统
 * 这个类现在使用全局通知API，简化了实现
 */
export class UINotificationHandler implements NotificationHandler {
  showInfo(title: string, message?: string, duration?: number): void {
    globalNotifications.info(title, message, duration);
  }

  showWarning(title: string, message?: string, duration?: number): void {
    globalNotifications.warning(title, message, duration);
  }

  showError(title: string, message?: string, duration?: number): void {
    globalNotifications.error(title, message, duration);
  }

  showSuccess(title: string, message?: string, duration?: number): void {
    globalNotifications.success(title, message, duration);
  }

  showStreamingFallback(errorMessage: string): void {
    globalNotifications.streamingFallback(errorMessage);
  }

  showStreamingDisabled(): void {
    globalNotifications.streamingDisabled();
  }
}
