/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

export interface NotificationHandler {
  showInfo(title: string, message?: string, duration?: number): void;
  showWarning(title: string, message?: string, duration?: number): void;
  showError(title: string, message?: string, duration?: number): void;
  showSuccess(title: string, message?: string, duration?: number): void;
  showStreamingFallback(errorMessage: string): void;
  showStreamingDisabled(): void;
}

// Default no-op implementation for when no notification handler is provided
export const createNoOpNotificationHandler = (): NotificationHandler => ({
  showInfo: () => {},
  showWarning: () => {},
  showError: () => {},
  showSuccess: () => {},
  showStreamingFallback: () => {},
  showStreamingDisabled: () => {},
});

// Console-based implementation for fallback
export const createConsoleNotificationHandler = (): NotificationHandler => ({
  showInfo: (title: string, message?: string) => {
    console.info(`ℹ️ ${title}${message ? `: ${message}` : ''}`);
  },
  showWarning: (title: string, message?: string) => {
    console.warn(`⚠️ ${title}${message ? `: ${message}` : ''}`);
  },
  showError: (title: string, message?: string) => {
    console.error(`❌ ${title}${message ? `: ${message}` : ''}`);
  },
  showSuccess: (title: string, message?: string) => {
    console.log(`[OK] ${title}${message ? `: ${message}` : ''}`);
  },
  showStreamingFallback: (errorMessage: string) => {
    console.warn(`🔄 DAIR流式请求失败，回退到非流式模式: ${errorMessage}`);
  },
  showStreamingDisabled: () => {
    console.warn('🚫 DAIR流式请求多次失败，标记为不支持');
  },
});
