/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * 任务中断与恢复管理器
 * 
 * 当自动压缩需要中断正在进行的模型操作时，此管理器负责：
 * 1. 安全地暂停当前任务
 * 2. 保存任务上下文
 * 3. 执行压缩
 * 4. 恢复原始任务
 */

export interface InterruptedTask {
  type: 'model_execution' | 'tool_execution';
  context: {
    query?: any;
    prompt_id?: string;
    isContinuation?: boolean;
    abortController?: AbortController;
    userMessageTimestamp?: number;
    pendingToolCalls?: any[];
    partialAssistantText?: string;
  };
  resumeCallback?: () => Promise<void>;
  timestamp: number;
  streamingAtRegistration?: boolean;
  interrupted?: boolean;
}

export interface TaskInterruptionCallbacks {
  onTaskInterrupted?: (task: InterruptedTask) => void;
  onTaskResumed?: (task: InterruptedTask) => void;
  onCompressionStarted?: () => void;
  onCompressionCompleted?: (success: boolean) => void;
}

class TaskInterruptionManager {
  private currentTask: InterruptedTask | null = null;
  private callbacks: TaskInterruptionCallbacks = {};
  private isCompressing = false;

  /**
   * 注册回调函数
   */
  setCallbacks(callbacks: TaskInterruptionCallbacks): void {
    this.callbacks = { ...this.callbacks, ...callbacks };
  }

  /**
   * 检查是否有任务正在执行
   */
  hasActiveTask(): boolean {
    return this.currentTask !== null;
  }

  /**
   * 检查是否正在压缩
   */
  isCurrentlyCompressing(): boolean {
    return this.isCompressing;
  }

  /**
   * 中断当前任务（如果有）
   */
  async interruptCurrentTask(reason: string = 'auto-compression'): Promise<boolean> {
    if (!this.currentTask) {
      console.log('🔄 无活跃任务需要中断');
      return false;
    }

    console.log(`🛑 中断任务: ${this.currentTask.type}, 原因: ${reason}`);

    try {
      // 中断 AbortController（如果存在）
      if (this.currentTask.context.abortController) {
        this.currentTask.context.abortController.abort();
        this.currentTask.interrupted = true;
        console.log('✅ AbortController 已中断');
      }

      // 通知回调
      this.callbacks.onTaskInterrupted?.(this.currentTask);

      return true;
    } catch (error) {
      console.error('❌ 任务中断失败:', error);
      return false;
    }
  }

  /**
   * 注册新的活跃任务
   */
  registerTask(task: Omit<InterruptedTask, 'timestamp'>): void {
    this.currentTask = {
      ...task,
      timestamp: Date.now(),
      streamingAtRegistration: true,
      interrupted: false,
    };
    console.log(`📝 注册新任务: ${task.type}`);
  }

  /**
   * 清除当前任务
   */
  clearCurrentTask(): void {
    if (this.currentTask) {
      console.log(`🧹 清除任务: ${this.currentTask.type}`);
      this.currentTask = null;
    }
  }

  /**
   * 更新当前任务的上下文（例如保存已输出的部分助手文本）
   */
  updateCurrentTaskContext(update: Partial<InterruptedTask['context']>): void {
    if (!this.currentTask) return;
    this.currentTask = {
      ...this.currentTask,
      context: { ...this.currentTask.context, ...update },
    };
  }

  /**
   * 执行自动压缩并恢复任务
   */
  async executeAutoCompressionWithResume(
    compressionCallback: () => Promise<{ success: boolean; originalTokenCount?: number; newTokenCount?: number }>
  ): Promise<{ success: boolean; originalTokenCount?: number; newTokenCount?: number }> {
    if (this.isCompressing) {
      console.log('⚠️ 压缩已在进行中，跳过');
      return { success: false };
    }

    this.isCompressing = true;
    this.callbacks.onCompressionStarted?.();

    try {
      // 1. 中断当前任务
      const interruptSuccess = await this.interruptCurrentTask('auto-compression');
      if (!interruptSuccess) {
        console.warn('⚠️ 任务中断失败，但继续压缩');
      }

      // 2. 保存任务上下文以便恢复
      const taskToResume = this.currentTask;

      // 3. 执行压缩
      console.log('🗜️ 开始自动压缩...');
      const compressionResult = await compressionCallback();

      // 4. 通知压缩完成
      this.callbacks.onCompressionCompleted?.(compressionResult.success);

      if (compressionResult.success) {
        console.log(`✅ 压缩成功: ${compressionResult.originalTokenCount} → ${compressionResult.newTokenCount} tokens`);
      } else {
        console.warn('⚠️ 压缩失败');
      }

      // 5. 恢复任务：仅当“确实中断过”且“成功压缩”且“存在恢复回调”且“满足恢复条件”
      if (
        interruptSuccess &&
        taskToResume &&
        taskToResume.interrupted &&
        compressionResult.success &&
        this.#shouldResume(taskToResume)
      ) {
        await this.resumeTask(taskToResume);
      } else if (taskToResume && !compressionResult.success) {
        console.log('🚫 压缩失败，不恢复任务');
        this.clearCurrentTask();
      } else if (taskToResume && !this.#shouldResume(taskToResume)) {
        console.log('ℹ️ 跳过恢复：当前任务不满足恢复条件（可能已产生较长助手文本或无必要恢复场景）');
        this.clearCurrentTask();
      }

      return compressionResult;

    } catch (error) {
      console.error('❌ 自动压缩过程出错:', error);
      this.callbacks.onCompressionCompleted?.(false);
      return { success: false };
    } finally {
      this.isCompressing = false;
    }
  }

  /**
   * 决定是否应该恢复中断的任务：
   * - 如果存在较长的助手部分文本（说明已产生了明显输出），为了避免重复或幻觉，默认不恢复
   * - 如果存在待提交的 tool 调用或未完成的 tool 阶段，允许恢复
   */
  #shouldResume(task: InterruptedTask): boolean {
    const ctx = task.context || {};
    const partialText = (ctx as any).partialAssistantText as string | undefined;
    const pendingTools = Array.isArray(ctx.pendingToolCalls) ? ctx.pendingToolCalls.length : 0;

    // 若有待提交/未处理的工具调用，恢复
    if (pendingTools > 0) return true;

    // 若已经输出了不少内容（>80字符，或包含换行），则不恢复，避免重复/幻觉
    if (partialText && (partialText.length > 80 || partialText.includes('\n'))) return false;

    // 若没有助手输出或很短，允许恢复
    return true;
  }

  /**
   * 恢复被中断的任务
   */
  private async resumeTask(task: InterruptedTask): Promise<void> {
    console.log(`🔄 恢复任务: ${task.type}`);

    try {
      if (task.resumeCallback) {
        await task.resumeCallback();
        this.callbacks.onTaskResumed?.(task);
        console.log('✅ 任务恢复成功');
      } else {
        console.warn('⚠️ 无恢复回调，任务无法自动恢复');
      }
    } catch (error) {
      console.error('❌ 任务恢复失败:', error);
    } finally {
      this.clearCurrentTask();
    }
  }

  /**
   * 获取当前任务信息（用于调试）
   */
  getCurrentTaskInfo(): InterruptedTask | null {
    return this.currentTask;
  }
}

// 全局单例
export const taskInterruptionManager = new TaskInterruptionManager();
