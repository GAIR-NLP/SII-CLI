/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { getProjectTempDir } from '@gair/sii-cli-core';
import { promises as fs } from 'fs';
import { join } from 'path';

const cleanupFunctions: Array<() => void | Promise<void>> = [];
let signalHandlersRegistered = false;
let isCleaningUp = false;

export function registerCleanup(fn: () => void | Promise<void>) {
  cleanupFunctions.push(fn);

  // 确保信号处理器只注册一次
  if (!signalHandlersRegistered) {
    setupSignalHandlers();
    signalHandlersRegistered = true;
  }
}

export async function runExitCleanup() {
  if (isCleaningUp) {
    return; // 防止重复清理
  }
  isCleaningUp = true;

  console.log('\n🧹 Running cleanup...');

  for (const fn of cleanupFunctions) {
    try {
      const result = fn();
      if (result instanceof Promise) {
        await result;
      }
    } catch (error) {
      // 记录错误但继续清理其他函数
      console.error('Cleanup function error:', error);
    }
  }
  cleanupFunctions.length = 0; // Clear the array
  // console.log('✅ Cleanup completed');
}

/**
 * 设置信号处理器，确保在各种退出情况下都能正确清理
 */
function setupSignalHandlers() {
  const handleExit = async (signal?: string) => {
    if (signal) {
      console.log(`\n📡 Received ${signal} signal`);
    }

    try {
      await runExitCleanup();
    } catch (error) {
      console.error('Error during cleanup:', error);
    }

    // 确保进程退出
    if (signal === 'SIGINT' || signal === 'SIGTERM') {
      process.exit(signal === 'SIGINT' ? 130 : 143); // 标准退出码
    }
  };

  // 正常退出
  process.on('exit', () => {
    if (!isCleaningUp) {
      // 同步清理（exit事件不支持异步）
      for (const fn of cleanupFunctions) {
        try {
          const result = fn();
          // 如果是Promise，我们无法等待，但至少尝试调用
          if (!(result instanceof Promise)) {
            // 只处理同步清理函数
          }
        } catch (error) {
          // 忽略错误
        }
      }
    }
  });

  // 信号处理
  process.on('SIGINT', () => handleExit('SIGINT'));
  process.on('SIGTERM', () => handleExit('SIGTERM'));

  // 未捕获异常
  process.on('uncaughtException', async (error) => {
    console.error('Uncaught Exception:', error);
    await handleExit('UNCAUGHT_EXCEPTION');
    process.exit(1);
  });

  // 未处理的Promise拒绝
  process.on('unhandledRejection', async (reason) => {
    console.error('Unhandled Rejection:', reason);
    await handleExit('UNHANDLED_REJECTION');
    process.exit(1);
  });
}

export async function cleanupCheckpoints() {
  const tempDir = getProjectTempDir(process.cwd());
  const checkpointsDir = join(tempDir, 'checkpoints');
  try {
    await fs.rm(checkpointsDir, { recursive: true, force: true });
  } catch {
    // Ignore errors if the directory doesn't exist or fails to delete.
  }
}
