/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Type } from '@google/genai';
import { BaseTool, Icon, ToolResult } from './tools.js';

/**
 * 测试工具参数接口
 */
interface TimeoutTestParams {
  /** 运行时间（秒） */
  duration: number;
  /** 是否模拟工作负载 */
  simulateWork?: boolean;
  /** 进度报告间隔（秒） */
  progressInterval?: number;
}

/**
 * 超时监控测试工具
 * 用于测试和演示超时监控系统的功能
 */
export class TimeoutTestTool extends BaseTool<TimeoutTestParams, ToolResult> {
  constructor() {
    super(
      'TimeoutTest',
      'Timeout Monitoring Test Tool',
      'A test tool for demonstrating and testing the timeout monitoring system',
      Icon.Timer,
      {
        type: Type.OBJECT,
        properties: {
          duration: {
            type: Type.NUMBER,
            description: 'Duration to run in seconds',
          },
          simulateWork: {
            type: Type.BOOLEAN,
            description: 'Whether to simulate actual work (CPU usage)',
            default: false,
          },
          progressInterval: {
            type: Type.NUMBER,
            description: 'Progress report interval in seconds',
            default: 10,
          },
        },
        required: ['duration'],
      },
    );
  }

  async execute(
    params: TimeoutTestParams,
    signal: AbortSignal,
    updateOutput?: (output: string) => void,
  ): Promise<ToolResult> {
    const { duration, simulateWork = false, progressInterval = 10 } = params;

    try {
      // 使用超时监控执行测试操作
      const result = await this.executeWithTimeout(
        async (timeoutSignal) => {
          return await this.runTestOperation(
            duration,
            simulateWork,
            progressInterval,
            timeoutSignal,
            updateOutput,
          );
        },
        {
          toolName: 'TimeoutTest',
          operationDescription: `Running test for ${duration} seconds`,
          timeoutConfig: {
            warningThreshold: 3 * 1000, // 3秒警告（用于测试）
            userInteractionThreshold: 10 * 1000, // 10秒用户交互询问（用于测试）
            progressReportInterval: progressInterval * 1000,
            userInteractionInterval: 5 * 1000, // 5秒后续询问间隔（用于测试）
          },
          signal,
          updateOutput,
        },
      );

      return {
        llmContent: `Test completed successfully: ${result}`,
        returnDisplay: result,
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      
      if (errorMessage.includes('aborted')) {
        return {
          llmContent: 'Test was aborted by user or timeout',
          returnDisplay: 'Test aborted',
        };
      }

      return {
        llmContent: `Test failed: ${errorMessage}`,
        returnDisplay: `Error: ${errorMessage}`,
      };
    }
  }

  /**
   * 执行测试操作
   * @param duration 运行时间（秒）
   * @param simulateWork 是否模拟工作负载
   * @param progressInterval 进度报告间隔（秒）
   * @param signal 中断信号
   * @param updateOutput 输出更新回调
   * @returns 测试结果
   */
  private async runTestOperation(
    duration: number,
    simulateWork: boolean,
    progressInterval: number,
    signal: AbortSignal,
    updateOutput?: (output: string) => void,
  ): Promise<string> {
    const startTime = Date.now();
    const endTime = startTime + duration * 1000;
    let lastProgressTime = startTime;
    let workCounter = 0;

    const startMessage = `🚀 Starting timeout test for ${duration} seconds...`;
    if (updateOutput) {
      updateOutput(startMessage);
    } else {
      console.log(startMessage);
    }

    while (Date.now() < endTime) {
      // 检查中断信号
      if (signal.aborted) {
        throw new Error('Test operation was aborted');
      }

      // 模拟工作负载
      if (simulateWork) {
        // 执行一些CPU密集型操作
        for (let i = 0; i < 100000; i++) {
          workCounter += Math.sqrt(i);
        }
      } else {
        // 简单等待
        await new Promise(resolve => setTimeout(resolve, 100));
      }

      // 定期报告进度
      const now = Date.now();
      if (now - lastProgressTime >= progressInterval * 1000) {
        const elapsed = (now - startTime) / 1000;
        const remaining = (endTime - now) / 1000;
        const progressMessage = `📊 Test progress: ${elapsed.toFixed(1)}s elapsed, ${remaining.toFixed(1)}s remaining`;
        if (updateOutput) {
          updateOutput(progressMessage);
        } else {
          console.log(progressMessage);
        }
        lastProgressTime = now;
      }
    }

    const totalTime = (Date.now() - startTime) / 1000;
    const result = simulateWork
      ? `Test completed in ${totalTime.toFixed(2)}s with work counter: ${workCounter.toFixed(0)}`
      : `Test completed in ${totalTime.toFixed(2)}s`;

    const completionMessage = `✅ ${result}`;
    if (updateOutput) {
      updateOutput(completionMessage);
    } else {
      console.log(completionMessage);
    }
    return result;
  }

  validateToolParams(params: TimeoutTestParams): string | null {
    if (typeof params.duration !== 'number' || params.duration <= 0) {
      return 'Duration must be a positive number';
    }

    if (params.duration > 300) {
      return 'Duration cannot exceed 300 seconds (5 minutes) for safety';
    }

    if (params.progressInterval && (typeof params.progressInterval !== 'number' || params.progressInterval <= 0)) {
      return 'Progress interval must be a positive number';
    }

    return null;
  }
}
