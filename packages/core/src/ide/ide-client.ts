/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import * as fs from 'fs';
import * as net from 'net';
import * as path from 'path';
import { ideContext, OpenFilesNotificationSchema } from '../ide/ideContext.js';
import { FileChangeEvent, fileChangeNotifier } from './file-change-notifier.js';
import { ToolCallNotificationEvent, toolCallNotifier } from './tool-call-notifier.js';

const logger = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  debug: (...args: any[]) => console.debug('[DEBUG] [IDEClient]', ...args),
};

export type IDEConnectionState = {
  status: IDEConnectionStatus;
  details?: string;
};

export enum IDEConnectionStatus {
  Connected = 'connected',
  Disconnected = 'disconnected',
  Connecting = 'connecting',
  ServiceUnavailable = 'service_unavailable',
}

/**
 * Manages the connection to and interaction with the IDE server.
 */
export class IdeClient {
  client: Client | undefined = undefined;
  connectionStatus: IDEConnectionStatus = IDEConnectionStatus.Disconnected;
  private reconnectAttempts: number = 0;
  private readonly maxReconnectAttempts: number = 3;
  private reconnectTimeoutId: NodeJS.Timeout | undefined;
  private lastConnectionError: string | undefined;

  constructor() {
    // console.log('[IdeClient] Initializing IdeClient...');

    // 尝试从多个来源获取IDE端口
    const idePort = this.getIdePort();
    if (!idePort) {
      console.warn('[IdeClient] No IDE port found, IDE features may not work');
    } else {
      // console.log(`[IdeClient] Using IDE port: ${idePort}`);
    }

    // 初始连接尝试
    this.attemptConnection().catch((err) => {
      console.error('[IdeClient] Failed to initialize IdeClient:', err);
      logger.debug('Failed to initialize IdeClient:', err);
    });

    // 订阅文件变化通知
    // console.log('[IdeClient] Subscribing to file change notifications...');
    fileChangeNotifier.subscribe((event) => {
      console.log('[IdeClient] Received file change event:', event);
      this.sendFileChangeNotification(event);
    });

    // 订阅工具调用通知
    // console.log('[IdeClient] Subscribing to tool call notifications...');
    toolCallNotifier.subscribe((event) => {
      console.log('[IdeClient] Received tool call event:', event);
      this.sendToolCallNotification(event);
    });
    // console.log('[IdeClient] IdeClient initialized successfully');
  }

  /**
   * 检查端口是否可连接
   * @param port 端口号
   * @param host 主机地址
   * @param timeout 超时时间（毫秒）
   * @returns Promise<boolean> 端口是否可连接
   */
  private checkPortReachable(port: number, host: string = '127.0.0.1', timeout: number = 3000): Promise<boolean> {
    return new Promise((resolve) => {
      const socket = new net.Socket();
      let resolved = false;

      const onError = () => {
        if (!resolved) {
          resolved = true;
          socket.destroy();
          resolve(false);
        }
      };

      const onConnect = () => {
        if (!resolved) {
          resolved = true;
          socket.end();
          resolve(true);
        }
      };

      socket.setTimeout(timeout);
      socket.on('error', onError);
      socket.on('timeout', onError);
      socket.on('connect', onConnect);
      
      socket.connect(port, host);
    });
  }

  /**
   * 获取IDE服务器端口，使用新的全局配置管理器
   * 优先级：项目配置 > 全局配置 > 环境变量
   */
  private getIdePort(): string | undefined {
    try {
      const { IdePortManager } = require('./idePortManager.js');
      const portResult = IdePortManager.getIdePort();

      if (portResult.source !== 'none') {
        // console.log(`[IdeClient] Found IDE port: ${portResult.port} (source: ${portResult.source})`);
        return portResult.port.toString();
      }
    } catch (error) {
      console.warn(`[IdeClient] Failed to get IDE port from manager: ${error}`);

      // Fallback to legacy method
      try {
        const portFile = path.join(process.cwd(), '.sii', 'ide-port');
        if (fs.existsSync(portFile)) {
          const portStr = fs.readFileSync(portFile, 'utf8').trim();
          const port = parseInt(portStr, 10);
          if (!isNaN(port)) {
            return port.toString();
          }
        }
      } catch (legacyError) {
        console.warn(`[IdeClient] Legacy port file read failed: ${legacyError}`);
      }

      // Final fallback to environment variable
      const envPort = process.env['GEMINI_CLI_IDE_SERVER_PORT'];
      if (envPort) {
        return envPort;
      }
    }

    return undefined;
  }

  getConnectionStatus(): {
    status: IDEConnectionStatus;
    details?: string;
  } {
    let details: string | undefined;
    
    if (this.connectionStatus === IDEConnectionStatus.Disconnected) {
      const idePort = this.getIdePort();
      if (!idePort) {
        details = 'No IDE port configuration found. Please ensure VSCode IDE companion is running.';
      } else if (this.lastConnectionError) {
        details = `Connection failed: ${this.lastConnectionError}`;
      }
    } else if (this.connectionStatus === IDEConnectionStatus.ServiceUnavailable) {
      const idePort = this.getIdePort();
      const retryInfo = this.reconnectAttempts > 0 
        ? ` (Retrying... ${this.reconnectAttempts}/${this.maxReconnectAttempts})`
        : '';
      details = `IDE service not available on port ${idePort}. Please start VSCode IDE companion.${retryInfo}`;
    } else if (this.connectionStatus === IDEConnectionStatus.Connecting) {
      details = this.reconnectAttempts > 0 
        ? `Reconnecting... (${this.reconnectAttempts}/${this.maxReconnectAttempts})`
        : 'Connecting to IDE service...';
    }
    
    return {
      status: this.connectionStatus,
      details,
    };
  }

  /**
   * 尝试连接到IDE服务器，包含重试逻辑
   */
  private async attemptConnection(): Promise<void> {
    try {
      await this.connectToMcpServer();
      if (this.connectionStatus === IDEConnectionStatus.Connected) {
        // 连接成功，重置重试计数
        this.reconnectAttempts = 0;
        this.lastConnectionError = undefined;
        console.log(`[IdeClient] Successfully connected to IDE service`);
      } else {
        // 连接未成功，考虑重试
        this.scheduleReconnect();
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.lastConnectionError = errorMessage;
      logger.debug('Connection attempt failed:', error);
      this.scheduleReconnect();
    }
  }

  /**
   * 安排重连
   */
  private scheduleReconnect(): void {
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      console.warn(`[IdeClient] Max reconnection attempts (${this.maxReconnectAttempts}) reached. Giving up.`);
      return;
    }

    if (this.reconnectTimeoutId) {
      clearTimeout(this.reconnectTimeoutId);
    }

    this.reconnectAttempts++;
    const delay = Math.min(1000 * Math.pow(2, this.reconnectAttempts - 1), 10000); // 指数退避，最大10秒
    
    logger.debug(`Scheduling reconnection attempt ${this.reconnectAttempts}/${this.maxReconnectAttempts} in ${delay}ms`);
    
    this.reconnectTimeoutId = setTimeout(() => {
      this.attemptConnection();
    }, delay);
  }

  /**
   * 手动触发重连
   */
  public retryConnection(): void {
    if (this.connectionStatus === IDEConnectionStatus.Connected) {
      console.log('[IdeClient] Already connected, no retry needed');
      return;
    }

    console.log('[IdeClient] Manual reconnection triggered');
    this.reconnectAttempts = 0; // 重置计数器
    this.lastConnectionError = undefined;
    if (this.reconnectTimeoutId) {
      clearTimeout(this.reconnectTimeoutId);
      this.reconnectTimeoutId = undefined;
    }
    this.attemptConnection();
  }

  async connectToMcpServer(): Promise<void> {
    this.connectionStatus = IDEConnectionStatus.Connecting;
    const idePort = this.getIdePort();
    if (!idePort) {
      logger.debug(
        'Unable to connect to IDE mode MCP server. No IDE port configuration found.',
      );
      this.connectionStatus = IDEConnectionStatus.Disconnected;
      return;
    }

    // 检查端口是否可连接
    const portReachable = await this.checkPortReachable(parseInt(idePort, 10));
    if (!portReachable) {
      // logger.debug(`IDE port ${idePort} is not reachable. Service may not be running.`);
      console.warn(`[IdeClient] IDE service not available on port ${idePort}. Please ensure VSCode IDE companion is running.`);
      this.connectionStatus = IDEConnectionStatus.ServiceUnavailable;
      return;
    }

    let transport: StreamableHTTPClientTransport | undefined;
    try {
      this.client = new Client({
        name: 'streamable-http-client',
        // TODO(#3487): use the CLI version here.
        version: '1.0.0',
      });
      transport = new StreamableHTTPClientTransport(
        new URL(`http://localhost:${idePort}/mcp`),
      );
      await this.client.connect(transport);

      this.client.setNotificationHandler(
        OpenFilesNotificationSchema,
        (notification) => {
          ideContext.setOpenFilesContext(notification.params);
        },
      );
      this.client.onerror = (error) => {
        const errorMessage = error instanceof Error ? error.message : String(error);
        this.lastConnectionError = errorMessage;
        logger.debug('IDE MCP client error:', error);
        this.connectionStatus = IDEConnectionStatus.Disconnected;
        ideContext.clearOpenFilesContext();
        
        // 连接错误时尝试重连
        console.warn(`[IdeClient] Connection error: ${errorMessage}`);
        this.scheduleReconnect();
      };
      this.client.onclose = () => {
        logger.debug('IDE MCP client connection closed.');
        this.connectionStatus = IDEConnectionStatus.Disconnected;
        ideContext.clearOpenFilesContext();
        
        // 连接关闭时尝试重连
        console.warn('[IdeClient] Connection lost, attempting to reconnect...');
        this.scheduleReconnect();
      };

      this.connectionStatus = IDEConnectionStatus.Connected;
    } catch (error) {
      // 区分不同类型的连接错误
      const errorMessage = error instanceof Error ? error.message : String(error);
      if (errorMessage.includes('ECONNREFUSED') || errorMessage.includes('fetch failed')) {
        this.connectionStatus = IDEConnectionStatus.ServiceUnavailable;
        logger.debug(`IDE service unavailable on port ${idePort}:`, error);
        console.warn(`[IdeClient] Cannot connect to IDE service on port ${idePort}. Please ensure VSCode IDE companion is running.`);
      } else {
        this.connectionStatus = IDEConnectionStatus.Disconnected;
        logger.debug('MCP connection failed with unexpected error:', error);
        console.warn(`[IdeClient] IDE connection failed: ${errorMessage}`);
      }
      
      if (transport) {
        try {
          await transport.close();
        } catch (closeError) {
          logger.debug('Failed to close transport:', closeError);
        }
      }
    }
  }

  /**
   * 发送文件变化通知到IDE
   */
  private async sendFileChangeNotification(event: FileChangeEvent): Promise<void> {
    console.log(`[IdeClient] Attempting to send file change notification for: ${event.filePath} (${event.changeType})`);
    console.log(`[IdeClient] Connection status: ${this.connectionStatus}, Client available: ${!!this.client}`);

    if (this.connectionStatus !== IDEConnectionStatus.Connected || !this.client) {
      console.warn('[IdeClient] Cannot send file change notification: IDE not connected');
      logger.debug('Cannot send file change notification: IDE not connected');
      return;
    }

    try {
      // 发送MCP通知
      await this.client.notification({
        method: 'ide/fileChanged',
        params: event
      });
      // console.log('[IdeClient] Successfully sent file change notification:', event);
      logger.debug('Sent file change notification:', event);
    } catch (error) {
      console.error('[IdeClient] Failed to send file change notification:', error);
      logger.debug('Failed to send file change notification:', error);
    }
  }

  /**
   * 发送工具调用通知到IDE
   */
  private async sendToolCallNotification(event: ToolCallNotificationEvent): Promise<void> {
    console.log(`[IdeClient] Attempting to send tool call notification for: ${event.callId} (${event.status})`);
    console.log(`[IdeClient] Connection status: ${this.connectionStatus}, Client available: ${!!this.client}`);

    if (this.connectionStatus !== IDEConnectionStatus.Connected || !this.client) {
      console.warn('[IdeClient] Cannot send tool call notification: IDE not connected');
      logger.debug('Cannot send tool call notification: IDE not connected');
      return;
    }

    try {
      // 发送MCP通知
      await this.client.notification({
        method: 'ide/toolCalled',
        params: event
      });
      // console.log('[IdeClient] Successfully sent tool call notification:', event);
      logger.debug('Sent tool call notification:', event);
    } catch (error) {
      console.error('[IdeClient] Failed to send tool call notification:', error);
      logger.debug('Failed to send tool call notification:', error);
    }
  }
}
