/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { createHash, randomUUID } from 'crypto';
import * as os from 'os';

/**
 * 🔧 Linus式修复：基于终端环境生成会话感知的sessionId
 * 让同一终端中的连续SII CLI调用在合理时间窗口内共享会话
 */
function generateSessionAwareId(): string {
  // 尝试基于终端环境生成基础ID
  const terminalId = process.env.TERM_SESSION_ID ||
                    process.env.WINDOWID ||
                    process.env.TMUX_PANE ||
                    process.env.STY; // screen session

  const workingDir = process.cwd();
  const parentPid = process.ppid;

  let baseId: string;

  if (terminalId) {
    // 如果有终端ID，基于终端ID + 工作目录生成基础ID
    const stableData = `${terminalId}-${workingDir}`;
    const hash = createHash('sha256').update(stableData).digest('hex').slice(0, 16);
    baseId = `terminal-session-${hash}`;
  } else if (parentPid) {
    // 如果没有终端ID，基于父进程ID + 工作目录生成基础ID
    const stableData = `${parentPid}-${workingDir}-${os.hostname()}`;
    const hash = createHash('sha256').update(stableData).digest('hex').slice(0, 16);
    baseId = `shell-session-${hash}`;
  } else {
    // 回退到随机ID（非终端环境）
    return `random-session-${randomUUID()}`;
  }

  // 🔧 关键修复：加入时间窗口，让会话可以自然结束和重新开始
  // 每5分钟为一个会话窗口，这样既能保持短期连续性，又能允许新会话
  const sessionWindow = Math.floor(Date.now() / (5 * 60 * 1000)); // 5分钟窗口
  return `${baseId}-${sessionWindow}`;
}

export const sessionId = generateSessionAwareId();
