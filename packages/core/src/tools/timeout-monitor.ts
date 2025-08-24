/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { EventEmitter } from 'events';
import {
  ToolConfirmationOutcome,
  ToolInfoConfirmationDetails
} from './tools.js';

/**
 * 超时监控配置接口
 */
export interface TimeoutMonitorConfig {
  /** 警告阈值(毫秒) */
  warningThreshold: number;
  /** 用户交互询问阈值(毫秒) */
  userInteractionThreshold: number;
  /** 启用进度报告 */
  enableProgressReports: boolean;
  /** 进度报告间隔(毫秒) */
  progressReportInterval: number;
  /** 启用用户交互 */
  enableUserInteraction: boolean;
  /** 优雅关闭超时(毫秒) */
  gracefulShutdownTimeout: number;
  /** 用户交互询问间隔(毫秒) - 用户选择继续后的下次询问间隔 */
  userInteractionInterval: number;
}

/**
 * 超时监控事件类型
 */
export enum TimeoutEvent {
  WARNING = 'warning',
  PROGRESS = 'progress',
  USER_INTERACTION = 'userInteraction',
  USER_INTERRUPT = 'userInterrupt',
  GRACEFUL_SHUTDOWN = 'gracefulShutdown',
}

/**
 * 超时监控事件数据
 */
export interface TimeoutEventData {
  /** 事件类型 */
  type: TimeoutEvent;
  /** 已运行时间(毫秒) */
  elapsedTime: number;
  /** 剩余时间(毫秒) */
  remainingTime: number;
  /** 工具名称 */
  toolName: string;
  /** 操作描述 */
  operation: string;
  /** 额外数据 */
  metadata?: Record<string, any>;
}

/**
 * 用户交互响应类型
 */
export enum UserResponse {
  CONTINUE = 'continue',
  ABORT = 'abort',
  EXTEND_TIMEOUT = 'extend',
}

/**
 * 确认对话框回调接口
 */
export interface ConfirmationDialogCallback {
  /**
   * 显示确认对话框
   * @param details 确认对话框详情
   * @returns Promise，解析为用户的选择结果
   */
  showConfirmationDialog(details: ToolInfoConfirmationDetails): Promise<ToolConfirmationOutcome>;
}



/**
 * 用户交互处理器接口
 */
export interface UserInteractionHandler {
  /**
   * 显示信息性警告提示（不需要用户响应）
   * @param data 超时事件数据
   */
  showWarning(data: TimeoutEventData): void;

  /**
   * 显示进度信息
   * @param data 超时事件数据
   */
  showProgress(data: TimeoutEventData): void;

  /**
   * 显示用户交互询问（需要用户响应，但操作继续运行）
   * @param data 超时事件数据
   * @param confirmationCallback 确认对话框回调
   * @returns 用户响应
   */
  showUserInteraction(
    data: TimeoutEventData,
    confirmationCallback?: ConfirmationDialogCallback
  ): Promise<UserResponse>;
}

/**
 * 默认用户交互处理器（控制台实现）
 */
export class ConsoleUserInteractionHandler implements UserInteractionHandler {
  showWarning(data: TimeoutEventData): void {
    const minutes = Math.floor(data.elapsedTime / 60000);
    const seconds = Math.floor((data.elapsedTime % 60000) / 1000);

    console.log(`\n💡 ${data.toolName} 运行时间较长 (${minutes}分${seconds}秒)`);
    console.log(`操作: ${data.operation}`);
    console.log(`工具仍在正常运行中，请耐心等待...`);
    console.log(`如需中断操作，请按 Esc 键\n`);
  }

  showProgress(data: TimeoutEventData): void {
    const minutes = Math.floor(data.elapsedTime / 60000);
    const seconds = Math.floor((data.elapsedTime % 60000) / 1000);

    console.log(`⏳ ${data.toolName} 进行中... (${minutes}分${seconds}秒)`);
  }

  async showUserInteraction(data: TimeoutEventData): Promise<UserResponse> {
    const minutes = Math.floor(data.elapsedTime / 60000);

    console.log('\n' + '='.repeat(60));
    console.log(`🤔 ${data.toolName} 运行时间询问`);
    console.log('='.repeat(60));
    console.log(`工具名称: ${data.toolName}`);
    console.log(`操作描述: ${data.operation}`);
    console.log(`已运行时间: ${minutes}分钟`);
    console.log('');
    console.log('⚠️  注意: 工具仍在后台继续运行');
    console.log('');
    console.log('📋 您的选择:');
    console.log('  1. 继续运行 - 让工具继续执行');
    console.log('  2. 中断操作 - 停止当前工具');
    console.log('');
    console.log('💡 提示: 大型搜索操作可能需要较长时间');
    console.log('🔧 如需中断，请按 Esc 键');
    console.log('');
    console.log('⏳ 默认选择: 继续运行 (工具不会暂停)');
    console.log('='.repeat(60) + '\n');

    // 在实际实现中，这里应该监听用户输入
    // 目前返回继续，让工具继续运行
    return UserResponse.CONTINUE;
  }
}

/**
 * 通用超时监控器
 */
export class TimeoutMonitor extends EventEmitter {
  private config: TimeoutMonitorConfig;
  private userInteractionHandler: UserInteractionHandler;
  private confirmationCallback?: ConfirmationDialogCallback;
  private startTime: number = 0;
  private warningTimer?: NodeJS.Timeout;
  private userInteractionTimer?: NodeJS.Timeout;
  private progressTimer?: NodeJS.Timeout;
  private isActive: boolean = false;
  private toolName: string = '';
  private operation: string = '';
  private abortController?: AbortController;
  private lastUserInteractionTime: number = 0;
  private _isAborted: boolean = false;

  constructor(
    config: TimeoutMonitorConfig,
    userInteractionHandler?: UserInteractionHandler,
    confirmationCallback?: ConfirmationDialogCallback,
  ) {
    super();
    this.config = config;
    this.userInteractionHandler = userInteractionHandler || new ConsoleUserInteractionHandler();
    this.confirmationCallback = confirmationCallback;
  }

  /**
   * 检查操作是否被中断
   */
  get isAborted(): boolean {
    return this._isAborted || (this.abortController?.signal.aborted ?? false);
  }

  /**
   * 开始监控
   * @param toolName 工具名称
   * @param operation 操作描述
   * @param abortController 中断控制器
   */
  start(toolName: string, operation: string, abortController?: AbortController): void {
    if (this.isActive) {
      throw new Error('TimeoutMonitor is already active');
    }

    this.isActive = true;
    this.startTime = Date.now();
    this.toolName = toolName;
    this.operation = operation;
    this.abortController = abortController;
    this.lastUserInteractionTime = 0;

    // 设置警告定时器
    if (this.config.warningThreshold > 0) {
      this.warningTimer = setTimeout(() => {
        this.handleWarning();
      }, this.config.warningThreshold);
    }

    // 设置用户交互定时器
    if (this.config.userInteractionThreshold > 0) {
      this.userInteractionTimer = setTimeout(() => {
        this.handleUserInteraction();
      }, this.config.userInteractionThreshold);
    }

    // 设置进度报告定时器
    if (this.config.enableProgressReports && this.config.progressReportInterval > 0) {
      this.progressTimer = setInterval(() => {
        this.handleProgress();
      }, this.config.progressReportInterval);
    }
  }

  /**
   * 停止监控
   */
  stop(): void {
    if (!this.isActive) {
      return;
    }

    this.isActive = false;
    this._isAborted = true;
    this.clearTimers();
    this.emit('stopped');
  }

  /**
   * 延长用户交互询问时间
   * @param additionalTime 额外时间(毫秒)，默认使用配置的间隔时间
   */
  extendUserInteraction(additionalTime?: number): void {
    if (!this.isActive) {
      return;
    }

    // 清除现有的用户交互定时器
    if (this.userInteractionTimer) {
      clearTimeout(this.userInteractionTimer);
    }

    // 设置新的用户交互定时器
    const extensionTime = additionalTime || this.config.userInteractionInterval;
    this.userInteractionTimer = setTimeout(() => {
      this.handleUserInteraction();
    }, extensionTime);

    this.lastUserInteractionTime = Date.now();
  }

  /**
   * 获取当前状态
   */
  getStatus(): {
    isActive: boolean;
    elapsedTime: number;
    toolName: string;
    operation: string;
    lastUserInteractionTime: number;
  } {
    const elapsedTime = this.isActive ? Date.now() - this.startTime : 0;

    return {
      isActive: this.isActive,
      elapsedTime,
      toolName: this.toolName,
      operation: this.operation,
      lastUserInteractionTime: this.lastUserInteractionTime,
    };
  }

  private clearTimers(): void {
    if (this.warningTimer) {
      clearTimeout(this.warningTimer);
      this.warningTimer = undefined;
    }
    if (this.userInteractionTimer) {
      clearTimeout(this.userInteractionTimer);
      this.userInteractionTimer = undefined;
    }
    if (this.progressTimer) {
      clearInterval(this.progressTimer);
      this.progressTimer = undefined;
    }
  }

  private handleWarning(): void {
    const elapsedTime = Date.now() - this.startTime;

    const eventData: TimeoutEventData = {
      type: TimeoutEvent.WARNING,
      elapsedTime,
      remainingTime: 0, // 警告不涉及剩余时间概念
      toolName: this.toolName,
      operation: this.operation,
    };

    this.emit(TimeoutEvent.WARNING, eventData);

    if (this.config.enableUserInteraction) {
      try {
        this.userInteractionHandler.showWarning(eventData);
      } catch (error) {
        console.error('Error handling warning display:', error);
      }
    }
  }

  private async handleUserInteraction(): Promise<void> {
    const elapsedTime = Date.now() - this.startTime;
    const minutes = Math.floor(elapsedTime / 60000);

    const eventData: TimeoutEventData = {
      type: TimeoutEvent.USER_INTERACTION,
      elapsedTime,
      remainingTime: 0, // 无硬性超时限制
      toolName: this.toolName,
      operation: this.operation,
    };

    this.emit(TimeoutEvent.USER_INTERACTION, eventData);

    // 使用用户交互处理器显示通知
    try {
      const response = await this.userInteractionHandler.showUserInteraction(eventData, this.confirmationCallback);

      if (response === UserResponse.ABORT && this.abortController) {
        this.abortController.abort();
        this.stop();
      } else if (response === UserResponse.CONTINUE || response === UserResponse.EXTEND_TIMEOUT) {
        // 用户选择继续，设置下次询问时间
        this.extendUserInteraction();
      }
    } catch (error) {
      console.error('Error handling user interaction:', error);
      // 出错时默认继续运行
      this.extendUserInteraction();
    }
  }

  private handleProgress(): void {
    const elapsedTime = Date.now() - this.startTime;

    const eventData: TimeoutEventData = {
      type: TimeoutEvent.PROGRESS,
      elapsedTime,
      remainingTime: 0, // 无硬性超时限制
      toolName: this.toolName,
      operation: this.operation,
    };

    this.emit(TimeoutEvent.PROGRESS, eventData);
    this.userInteractionHandler.showProgress(eventData);
  }

}
