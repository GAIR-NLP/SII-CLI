/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ConfirmationDialogCallback,
  TimeoutEventData,
  UserInteractionHandler,
  UserResponse
} from './timeout-monitor.js';

// 定义通知接口，避免直接依赖UI模块
interface NotificationManager {
  info(title: string, message?: string, duration?: number): string | null;
  warning(title: string, message?: string, duration?: number): string | null;
  error(title: string, message?: string, duration?: number): string | null;
  success(title: string, message?: string, duration?: number): string | null;
}

// 全局通知管理器引用（将在运行时设置）
let globalNotificationManager: NotificationManager | null = null;

/**
 * 设置全局通知管理器
 * 这个函数将在UI初始化时调用
 */
export function setGlobalNotificationManager(manager: NotificationManager): void {
  globalNotificationManager = manager;
}

/**
 * 增强的用户交互处理器
 * 提供友好的用户界面和交互体验
 */
export class EnhancedUserInteractionHandler implements UserInteractionHandler {
  private isInteractive: boolean;
  private updateOutput?: (output: string) => void;

  constructor(isInteractive: boolean = true, updateOutput?: (output: string) => void) {
    this.isInteractive = isInteractive;
    this.updateOutput = updateOutput;
  }

  showWarning(data: TimeoutEventData): void {
    const minutes = Math.floor(data.elapsedTime / 60000);
    const seconds = Math.floor((data.elapsedTime % 60000) / 1000);

    const timeDisplay = minutes > 0 ? `${minutes}m${seconds}s` : `${seconds}s`;
    const warningTitle = '⏱️ Long-running reminder';
    const warningMessage = `${data.toolName} has been running for ${timeDisplay}. Press Esc to interrupt.`;

    // 优先使用全局通知系统
    if (globalNotificationManager) {
      globalNotificationManager.warning(warningTitle, warningMessage, 5000);
    } else if (this.updateOutput) {
      // 回退到updateOutput
      this.updateOutput(`${warningTitle}: ${warningMessage}`);
    } else {
      // 最后回退到console
      console.warn(`${warningTitle}: ${warningMessage}`);
    }
  }

  showProgress(data: TimeoutEventData): void {
    const minutes = Math.floor(data.elapsedTime / 60000);
    const seconds = Math.floor((data.elapsedTime % 60000) / 1000);

    const timeDisplay = minutes > 0 ? `${minutes}m${seconds}s` : `${seconds}s`;
    const progressTitle = '⏳ 运行进度';
    const progressMessage = `${data.toolName} 已运行 ${timeDisplay}`;

    // 优先使用全局通知系统
    if (globalNotificationManager) {
      globalNotificationManager.info(progressTitle, progressMessage, 3000);
    } else if (this.updateOutput) {
      // 回退到updateOutput
      this.updateOutput(`${progressTitle}: ${progressMessage}`);
    } else {
      // 最后回退到console
      console.info(`${progressTitle}: ${progressMessage}`);
    }
  }

  async showUserInteraction(
    data: TimeoutEventData,
    confirmationCallback?: ConfirmationDialogCallback
  ): Promise<UserResponse> {
    const minutes = Math.floor(data.elapsedTime / 60000);

    if (!this.isInteractive) {
      // 非交互模式，自动继续
      const autoTitle = '🔄 自动继续';
      const autoMessage = `${data.toolName} 已运行 ${minutes} 分钟，自动继续执行`;

      if (globalNotificationManager) {
        globalNotificationManager.info(autoTitle, autoMessage, 3000);
      } else if (this.updateOutput) {
        this.updateOutput(`${autoTitle}: ${autoMessage}`);
      }
      return UserResponse.CONTINUE;
    }

    // 显示持久的用户交互询问通知（更长的显示时间）
    const interactionTitle = '⏱️ Long-running reminder';
    const interactionMessage = `${data.toolName} has been running for ${minutes} minute${minutes !== 1 ? 's' : ''}. The tool will continue running — press Esc at any time to interrupt.`;

    if (globalNotificationManager) {
      // 使用更长的显示时间，让用户有足够时间看到和响应
      globalNotificationManager.warning(interactionTitle, interactionMessage, 30000); // 30秒显示时间
    } else if (this.updateOutput) {
      this.updateOutput(`${interactionTitle}: ${interactionMessage}`);
    }

    // 返回继续，让工具继续运行
    return UserResponse.CONTINUE;
  }
}

/**
 * 静默用户交互处理器
 * 用于自动化环境或不需要用户交互的场景
 */
export class SilentUserInteractionHandler implements UserInteractionHandler {
  showWarning(data: TimeoutEventData): void {
    // 静默模式，只记录日志
    console.debug(`Warning: ${data.toolName} running for ${Math.floor(data.elapsedTime / 60000)} minutes`);
  }

  showProgress(data: TimeoutEventData): void {
    // 静默模式，不显示进度
    console.debug(`Progress: ${data.toolName} - ${Math.floor(data.elapsedTime / 60000)} minutes elapsed`);
  }

  async showUserInteraction(
    data: TimeoutEventData,
    confirmationCallback?: ConfirmationDialogCallback
  ): Promise<UserResponse> {
    // 静默模式，自动继续
    console.debug(`User interaction: ${data.toolName} - auto-continuing after ${Math.floor(data.elapsedTime / 60000)} minutes`);
    return UserResponse.CONTINUE;
  }
}

/**
 * 用户交互处理器工厂
 */
export class UserInteractionHandlerFactory {
  /**
   * 创建适合当前环境的用户交互处理器
   * @param options 配置选项
   * @returns 用户交互处理器实例
   */
  static create(options: {
    interactive?: boolean;
    silent?: boolean;
    customHandler?: UserInteractionHandler;
    updateOutput?: (output: string) => void;
  } = {}): UserInteractionHandler {
    const { interactive = true, silent = false, customHandler, updateOutput } = options;

    if (customHandler) {
      return customHandler;
    }

    if (silent) {
      return new SilentUserInteractionHandler();
    }

    // 检测是否在交互式环境中
    const isInteractiveEnvironment = interactive &&
      process.stdout.isTTY &&
      process.stdin.isTTY &&
      !process.env.CI;

    return new EnhancedUserInteractionHandler(isInteractiveEnvironment, updateOutput);
  }
}

/**
 * 获取默认的用户交互处理器
 * 根据环境自动选择合适的处理器
 */
export function getDefaultUserInteractionHandler(): UserInteractionHandler {
  return UserInteractionHandlerFactory.create({
    interactive: true,
    silent: false,
  });
}
