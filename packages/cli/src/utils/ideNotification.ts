/**
 * IDE插件通信工具
 * 用于向VSCode插件发送CLI会话生命周期通知
 */

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

interface SessionNotificationData {
  sessionId: string;
  workingDirectory: string;
  sessionType?: 'terminal' | 'chat';
  exitCode?: number;
}

/**
 * 获取IDE Server端口
 */
function getIDEServerPort(): number | null {
  try {
    const portFile = path.join(os.tmpdir(), 'sii-cli-ide-port');
    if (!fs.existsSync(portFile)) {
      return null;
    }
    
    const portStr = fs.readFileSync(portFile, 'utf8').trim();
    const port = parseInt(portStr, 10);
    
    if (isNaN(port) || port <= 0) {
      return null;
    }
    
    return port;
  } catch (error) {
    // 静默失败，插件可能未启动
    return null;
  }
}

/**
 * 发送HTTP请求到IDE Server
 */
async function sendToIDEServer(endpoint: string, data: any): Promise<boolean> {
  const port = getIDEServerPort();
  if (!port) {
    // 插件未启动，静默失败
    return false;
  }

  try {
    const url = `http://localhost:${port}${endpoint}`;
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      // console.warn(`[IDE-NOTIFICATION] Failed to notify IDE: ${response.status} ${response.statusText}`);
      return false;
    }

    const result = await response.json();
    if (result.success) {
      // console.debug(`[IDE-NOTIFICATION] ✅ ${endpoint} notification sent successfully`);
      return true;
    } else {
      // console.warn(`[IDE-NOTIFICATION] IDE rejected notification: ${result.message}`);
      return false;
    }
  } catch (error) {
    // 网络错误或插件未响应，静默失败
    // console.debug(`[IDE-NOTIFICATION] Failed to send ${endpoint} notification: ${error}`);
    return false;
  }
}

/**
 * 通知插件CLI会话启动
 */
export async function notifySessionStart(sessionData: SessionNotificationData): Promise<void> {
  const success = await sendToIDEServer('/api/session/start', {
    sessionId: sessionData.sessionId,
    workingDirectory: sessionData.workingDirectory,
    sessionType: sessionData.sessionType || 'terminal',
    timestamp: Date.now()
  });

  if (success) {
    console.debug(`[IDE-NOTIFICATION] Session start notified: ${sessionData.sessionId}`);
  }
}

/**
 * 通知插件CLI会话结束
 */
export async function notifySessionEnd(sessionData: SessionNotificationData): Promise<void> {
  const success = await sendToIDEServer('/api/session/end', {
    sessionId: sessionData.sessionId,
    exitCode: sessionData.exitCode || 0,
    timestamp: Date.now()
  });

  if (success) {
    console.debug(`[IDE-NOTIFICATION] Session end notified: ${sessionData.sessionId}`);
  }
}

/**
 * 🔧 新增：通知插件CLI命令记录
 */
export async function notifyCommandRecord(commandData: {
  sessionId?: string;
  command: string;
  operationType: 'run_shell' | 'write_file' | 'edit_file' | 'other';
  output?: string;
  status?: 'success' | 'error' | 'running';
  workingDirectory?: string;
}): Promise<void> {
  const success = await sendToIDEServer('/api/command/record', {
    sessionId: commandData.sessionId,
    command: commandData.command,
    operationType: commandData.operationType,
    output: commandData.output,
    status: commandData.status || 'success',
    workingDirectory: commandData.workingDirectory || process.cwd(),
    timestamp: Date.now()
  });

  if (success) {
    console.debug(`[IDE-NOTIFICATION] Command record notified: ${commandData.command}`);
  }
}

/**
 * 检查IDE插件是否可用
 */
export function isIDEPluginAvailable(): boolean {
  return getIDEServerPort() !== null;
}
