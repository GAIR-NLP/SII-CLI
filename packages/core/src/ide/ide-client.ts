/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { ideContext, OpenFilesNotificationSchema } from '../ide/ideContext.js';
import { FileChangeEvent, fileChangeNotifier } from './file-change-notifier.js';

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
}

/**
 * Manages the connection to and interaction with the IDE server.
 */
export class IdeClient {
  client: Client | undefined = undefined;
  connectionStatus: IDEConnectionStatus = IDEConnectionStatus.Disconnected;

  constructor() {
    console.log('[IdeClient] Initializing IdeClient...');

    // 检查环境变量
    const idePort = process.env['GEMINI_CLI_IDE_SERVER_PORT'];
    if (!idePort) {
      console.warn('[IdeClient] GEMINI_CLI_IDE_SERVER_PORT not set, IDE features may not work');
    } else {
      console.log(`[IdeClient] Using IDE port: ${idePort}`);
    }

    this.connectToMcpServer().catch((err) => {
      console.error('[IdeClient] Failed to initialize IdeClient:', err);
      logger.debug('Failed to initialize IdeClient:', err);
    });

    // 订阅文件变化通知
    console.log('[IdeClient] Subscribing to file change notifications...');
    fileChangeNotifier.subscribe((event) => {
      console.log('[IdeClient] Received file change event:', event);
      this.sendFileChangeNotification(event);
    });
    console.log('[IdeClient] IdeClient initialized successfully');
  }

  getConnectionStatus(): {
    status: IDEConnectionStatus;
    details?: string;
  } {
    let details: string | undefined;
    if (this.connectionStatus === IDEConnectionStatus.Disconnected) {
      if (!process.env['GEMINI_CLI_IDE_SERVER_PORT']) {
        details = 'GEMINI_CLI_IDE_SERVER_PORT environment variable is not set.';
      }
    }
    return {
      status: this.connectionStatus,
      details,
    };
  }

  async connectToMcpServer(): Promise<void> {
    this.connectionStatus = IDEConnectionStatus.Connecting;
    const idePort = process.env['GEMINI_CLI_IDE_SERVER_PORT'];
    if (!idePort) {
      logger.debug(
        'Unable to connect to IDE mode MCP server. GEMINI_CLI_IDE_SERVER_PORT environment variable is not set.',
      );
      this.connectionStatus = IDEConnectionStatus.Disconnected;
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
        logger.debug('IDE MCP client error:', error);
        this.connectionStatus = IDEConnectionStatus.Disconnected;
        ideContext.clearOpenFilesContext();
      };
      this.client.onclose = () => {
        logger.debug('IDE MCP client connection closed.');
        this.connectionStatus = IDEConnectionStatus.Disconnected;
        ideContext.clearOpenFilesContext();
      };

      this.connectionStatus = IDEConnectionStatus.Connected;
    } catch (error) {
      this.connectionStatus = IDEConnectionStatus.Disconnected;
      logger.debug('Failed to connect to MCP server:', error);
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
      console.log('[IdeClient] Successfully sent file change notification:', event);
      logger.debug('Sent file change notification:', event);
    } catch (error) {
      console.error('[IdeClient] Failed to send file change notification:', error);
      logger.debug('Failed to send file change notification:', error);
    }
  }
}
