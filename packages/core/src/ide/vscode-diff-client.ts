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
}

interface DiffResponse {
  success: boolean;
  error?: string;
}

export class VSCodeDiffClient {
  private ideServerPort: string | undefined;

  constructor() {
    let portFromFile: string | undefined;
    let portFromEnv: string | undefined;

    // 首先尝试从临时文件读取（最新的端口信息）
    try {
      const portFile = path.join(os.tmpdir(), 'sii-cli-ide-port');
      if (fs.existsSync(portFile)) {
        portFromFile = fs.readFileSync(portFile, 'utf8').trim();
        // console.log(`[VSCodeDiffClient] Port read from file: ${portFromFile}`);
      }
    } catch (error) {
      console.log(`[VSCodeDiffClient] Failed to read port file: ${error}`);
    }

    // 然后尝试从环境变量读取（可能过期）
    portFromEnv = process.env['GEMINI_CLI_IDE_SERVER_PORT'];
    if (portFromEnv) {
      // console.log(`[VSCodeDiffClient] Port read from env: ${portFromEnv}`);
    }

    // 优先使用文件中的端口（最新），如果不存在则使用环境变量
    this.ideServerPort = portFromFile || portFromEnv;

    // 调试信息
    if (this.ideServerPort) {
      const source = portFromFile ? 'file' : 'environment variable';
      // console.log(`[VSCodeDiffClient] IDE mode detected, using port ${this.ideServerPort} from ${source}`);
    } else {
      // console.log(`[VSCodeDiffClient] IDE mode not detected, no port information available`);
    }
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
    let portFromFile: string | undefined;
    try {
      const portFile = path.join(os.tmpdir(), 'sii-cli-ide-port');
      if (fs.existsSync(portFile)) {
        portFromFile = fs.readFileSync(portFile, 'utf8').trim();
      }
    } catch (error) {
      // Ignore error for debug info
    }

    return {
      ideMode: this.isIdeMode(),
      port: this.ideServerPort,
      portFromFile,
      portFromEnv: process.env['GEMINI_CLI_IDE_SERVER_PORT'],
      envVars: {
        GEMINI_CLI_IDE_SERVER_PORT: process.env['GEMINI_CLI_IDE_SERVER_PORT'],
        NODE_ENV: process.env['NODE_ENV'],
        PWD: process.env['PWD']
      }
    };
  }

  /**
   * 显示文件修改的diff
   */
  async showFileDiff(
    filePath: string,
    originalContent: string,
    newContent?: string,
    title?: string,
    operationId?: string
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
        operationId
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
    operationId?: string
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
        operationId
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
        title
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
