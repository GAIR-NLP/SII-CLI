/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import * as vscode from 'vscode';

export function createLogger(
  context: vscode.ExtensionContext,
  logger: vscode.OutputChannel,
) {
  return (message: string) => {
    // 总是记录日志，无论什么模式
    logger.appendLine(`[${new Date().toLocaleTimeString()}] ${message}`);
    
    // 在开发模式下也输出到控制台
    if (context.extensionMode === vscode.ExtensionMode.Development) {
      console.log(`SII CLI IDE Companion: ${message}`);
    }
  };
}
