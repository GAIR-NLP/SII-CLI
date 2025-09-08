/**
 * VSCode Diff 客户端
 * 用于从CLI工具调用VSCode扩展的diff显示功能
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

interface DiffRequest {
  filePath: string;
  originalContent: string;
  newContent?: string;
  operation: 'create' | 'modify' | 'delete';
  title?: string;
  operationId?: string;
  // 🔧 新增：支持callId传递，用于服务端建立operationId→callId映射
  callId?: string;
}

interface DiffResponse {
  success: boolean;
  error?: string;
}

export class VSCodeDiffClient {
  private ideServerPort: string | undefined;
  // 🔧 新增：默认callId机制，用于透传callId而不修改工具接口
  private defaultCallId: string | undefined;

  constructor() {
    // 统一端口发现：优先 IdePortManager（项目/全局/环境），再回退到项目文件、临时文件、环境变量
    let resolvedPort: string | undefined;

    // 1) 优先使用 IdePortManager（与 IdeClient 一致）
    try {
      // 与 IdeClient 保持一致，使用 require("./idePortManager.js") 以避免构建期路径问题
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { IdePortManager } = require('./idePortManager.js');
      const result = IdePortManager.getIdePort(process.cwd());
      if (result && result.source !== 'none' && result.port > 0) {
        resolvedPort = String(result.port);
      }
    } catch (error) {
      console.warn(`[VSCodeDiffClient] Failed to get IDE port from IdePortManager: ${error}`);
    }

    // 2) 回退：项目根目录 .sii/ide-port（旧路径兼容）
    if (!resolvedPort) {
      try {
        const projectPortFile = path.join(process.cwd(), '.sii', 'ide-port');
        if (fs.existsSync(projectPortFile)) {
          const portStr = fs.readFileSync(projectPortFile, 'utf8').trim();
          if (portStr) resolvedPort = portStr;
        }
      } catch (e) {
        // ignore
      }
    }

    // 3) 回退：临时目录文件（历史兼容）
    if (!resolvedPort) {
      try {
        const tmpPortFile = path.join(os.tmpdir(), 'sii-cli-ide-port');
        if (fs.existsSync(tmpPortFile)) {
          const portStr = fs.readFileSync(tmpPortFile, 'utf8').trim();
          if (portStr) resolvedPort = portStr;
        }
      } catch (e) {
        // ignore
      }
    }

    // 4) 回退：环境变量（最后兜底）
    if (!resolvedPort) {
      const envPort = process.env['GEMINI_CLI_IDE_SERVER_PORT'];
      if (envPort) resolvedPort = envPort;
    }

    this.ideServerPort = resolvedPort;
  }

  /**
   * 检查是否在IDE模式下
   */
  isIdeMode(): boolean {
    return this.ideServerPort !== undefined;
  }

  /**
   * 获取调试信息
   */
  getDebugInfo(): {
    ideMode: boolean;
    port?: string;
    portFromFile?: string;
    portFromEnv?: string;
    envVars: Record<string, string | undefined>
  } {
    // 收集端口相关的调试信息：
    // - 优先读取项目目录下的 .sii/ide-port
    // - 回退读取临时目录下的 sii-cli-ide-port（历史兼容）
    // - 同时尝试从 IdePortManager 获取端口来源与文件信息（若可用）
    let filePortValue: string | undefined;
    let filePortPath: string | undefined;

    try {
      const projectPortFile = path.join(process.cwd(), '.sii', 'ide-port');
      if (fs.existsSync(projectPortFile)) {
        filePortValue = fs.readFileSync(projectPortFile, 'utf8').trim();
        filePortPath = projectPortFile;
      }
    } catch {
      // ignore
    }

    if (!filePortValue) {
      try {
        const tmpPortFile = path.join(os.tmpdir(), 'sii-cli-ide-port');
        if (fs.existsSync(tmpPortFile)) {
          filePortValue = fs.readFileSync(tmpPortFile, 'utf8').trim();
          filePortPath = tmpPortFile;
        }
      } catch {
        // ignore
      }
    }

    // 尝试从 IdePortManager 获取端口信息
    let managerSource: string | undefined;
    let managerFilePath: string | undefined;
    let managerPort: string | undefined;
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { IdePortManager } = require('./idePortManager.js');
      const result = IdePortManager.getIdePort(process.cwd());
      if (result && result.source !== 'none' && result.port > 0) {
        managerSource = result.source;
        managerFilePath = result.filePath;
        managerPort = String(result.port);
      }
    } catch {
      // ignore
    }

    return {
      ideMode: this.isIdeMode(),
      port: this.ideServerPort,
      // Port from file
      portFromFile: filePortValue,
      portFromEnv: process.env['GEMINI_CLI_IDE_SERVER_PORT'],
      envVars: {
        GEMINI_CLI_IDE_SERVER_PORT: process.env['GEMINI_CLI_IDE_SERVER_PORT'],
        NODE_ENV: process.env['NODE_ENV'],
        PWD: process.env['PWD'],
        // IdePortManager related fields
        IDE_PORT_SOURCE: managerSource,
        IDE_PORT_MANAGER_PORT: managerPort,
        IDE_PORT_MANAGER_FILE: managerFilePath,
        IDE_PORT_FILE_USED: filePortPath,
      }
    };
  }

  /**
   * 🔧 新增：设置默认callId，用于自动透传
   */
  setDefaultCallId(callId?: string): void {
    this.defaultCallId = callId;
  }

  /**
   * 🔧 新增：清理默认callId
   */
  clearDefaultCallId(): void {
    this.defaultCallId = undefined;
  }

  /**
   * 显示文件修改的diff
   */
  async showFileDiff(
    filePath: string,
    originalContent: string,
    newContent?: string,
    title?: string,
    operationId?: string,
    // 🔧 新增：支持callId传递
    callId?: string
  ): Promise<boolean> {
    if (!this.isIdeMode()) {
      return false;
    }

    try {
      const request: DiffRequest = {
        filePath,
        originalContent,
        newContent,
        operation: 'modify',
        title,
        operationId,
        callId: callId || this.defaultCallId  // 🔧 自动补齐默认callId
      };

      const response = await this.sendDiffRequest(request);
      return response.success;
    } catch (error) {
      console.error(`Failed to show diff for ${filePath}:`, error);
      return false;
    }
  }

  /**
   * 显示文件创建的diff
   */
  async showFileCreation(
    filePath: string,
    newContent: string,
    title?: string,
    operationId?: string,
    // 🔧 新增：支持callId传递
    callId?: string
  ): Promise<boolean> {
    if (!this.isIdeMode()) {
      return false;
    }

    try {
      const request: DiffRequest = {
        filePath,
        originalContent: '',
        newContent,
        operation: 'create',
        title,
        operationId,
        callId: callId || this.defaultCallId  // 🔧 自动补齐默认callId
      };

      const response = await this.sendDiffRequest(request);
      return response.success;
    } catch (error) {
      console.error(`Failed to show creation diff for ${filePath}:`, error);
      return false;
    }
  }

  /**
   * 显示文件删除的diff
   */
  async showFileDeletion(
    filePath: string,
    originalContent: string,
    title?: string
  ): Promise<boolean> {
    if (!this.isIdeMode()) {
      return false;
    }

    try {
      const request: DiffRequest = {
        filePath,
        originalContent,
        operation: 'delete',
        title,
        // 🔧 自动补齐默认callId，保证删除操作也能建立映射
        callId: this.defaultCallId
      };

      const response = await this.sendDiffRequest(request);
      return response.success;
    } catch (error) {
      console.error(`Failed to show deletion diff for ${filePath}:`, error);
      return false;
    }
  }

  /**
   * 发送diff请求到IDE服务器
   */
  private async sendDiffRequest(request: DiffRequest): Promise<DiffResponse> {
    const url = `http://localhost:${this.ideServerPort}/api/show-diff`;

    console.log(`[VSCodeDiffClient] Sending diff request to: ${url}`);
    console.log(`[VSCodeDiffClient] Request payload:`, {
      filePath: request.filePath,
      operation: request.operation,
      title: request.title,
      originalContentLength: request.originalContent?.length || 0,
      newContentLength: request.newContent?.length || 0
    });

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(request),
      });

      console.log(`[VSCodeDiffClient] Response status: ${response.status} ${response.statusText}`);

      if (!response.ok) {
        const errorText = await response.text();
        console.error(`[VSCodeDiffClient] Error response body:`, errorText);
        throw new Error(`HTTP ${response.status}: ${response.statusText} - ${errorText}`);
      }

      const result = await response.json() as DiffResponse;
      console.log(`[VSCodeDiffClient] Response:`, result);
      return result;
    } catch (error) {
      console.error(`[VSCodeDiffClient] Network error:`, error);
      throw error;
    }
  }
}

// 导出单例实例
export const vscodeDiffClient = new VSCodeDiffClient();
