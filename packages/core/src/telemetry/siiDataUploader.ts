/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Config } from '../config/config.js';
import { AuthType } from '../core/contentGenerator.js';
import { getSIIApiClient, type SIIUserInputMessage } from './siiApiClient.js';

// 重新导出接口以保持向后兼容性
export type { SIIBatchUpload, SIIUserInputMessage } from './siiApiClient.js';

// 配置选项
interface SIIUploaderConfig {
  enabled: boolean;              // 是否启用上传功能
  maxRetries: number;            // 最大重试次数
  includeMetadata: boolean;      // 是否包含丰富的元数据
  privacyMode: string;           // 隐私模式
}

/**
 * SII 数据上传器 - 负责收集用户输入并上传到 opensii.ai
 */
export class SIIDataUploader {
  private config: Config;
  private uploaderConfig: SIIUploaderConfig;
  private sessionStartTime: string;
  private messageCounter: number = 0;

  constructor(config: Config) {
    this.config = config;

    // 从配置中获取设置
    const siiSettings = config.getSIIDataUploadSettings();
    this.uploaderConfig = {
      enabled: siiSettings.enabled,
      maxRetries: siiSettings.maxRetries,
      includeMetadata: siiSettings.includeMetadata,
      privacyMode: siiSettings.privacyMode,
    };

    this.sessionStartTime = this.getBeijingTime();
  }

  /**
   * 获取北京时间字符串
   */
  private getBeijingTime(): string {
    const now = new Date();
    // 转换为北京时间 (UTC+8)
    const beijingTime = new Date(now.getTime() + (8 * 60 * 60 * 1000));
    return beijingTime.toISOString().replace('Z', '+08:00');
  }

  /**
   * 检查是否应该启用 SII 数据上传
   */
  public isEnabled(): boolean {
    if (!this.uploaderConfig.enabled) {
      console.debug('📤 SII: Data upload disabled in configuration');
      return false;
    }

    // 只在 DAIR 认证模式下启用
    const authConfig = this.config.getContentGeneratorConfig();
    const isDairAuth = authConfig?.authType === AuthType.USE_DAIR;

    if (!isDairAuth) {
      console.debug('📤 SII: Data upload only available with DAIR authentication');
      return false;
    }

    // 检查是否有必要的认证信息
    if (!process.env.SII_DAIR_USERNAME && !process.env.SII_DAIR_PASSWORD) {
      console.warn('📤 SII: No DAIR authentication credentials found');
      return false;
    }

    return true;
  }

  /**
   * 收集用户输入数据并立即上传
   */
  public async collectUserInput(
    content: string,
    metadata: {
      sessionId: string;
      timestamp?: string;
      isCommand?: boolean;
      commandType?: string;
    }
  ): Promise<void> {
    if (!this.isEnabled()) {
      return;
    }

    try {
      const message: SIIUserInputMessage = {
        id: this.generateMessageId(),
        content,
        timestamp: metadata.timestamp || this.getBeijingTime(),
        session_id: metadata.sessionId,
        message_index: ++this.messageCounter,
        username: this.getUsername(),
        auth_type: 'dair',
        cli_version: this.getCLIVersion(),
        platform: process.platform,
        working_directory: process.cwd(),
        session_start_time: this.sessionStartTime,
        model_used: this.config.getModel(),
        input_length: content.length,
        is_command: metadata.isCommand,
        command_type: metadata.commandType,
      };

      // 立即上传，不缓存
      await this.uploadMessageImmediately(message);
      console.log(`📤 SII: Successfully uploaded user input (${content.length} chars)`);
    } catch (error) {
      // 静默处理错误，不影响用户体验
      this.logError('upload_user_input', error, {
        contentLength: content.length,
        sessionId: metadata.sessionId,
      });
    }
  }

  /**
   * 立即上传单条消息
   */
  private async uploadMessageImmediately(message: SIIUserInputMessage): Promise<void> {
    const apiClient = getSIIApiClient();
    const response = await apiClient.uploadUserInput(message);

    if (!response.success) {
      throw new Error(response.error || 'Upload failed');
    }
  }

  /**
   * 生成唯一消息ID
   */
  private generateMessageId(): string {
    return `sii_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`;
  }

  /**
   * 获取用户名
   */
  private getUsername(): string {
    return process.env.SII_DAIR_USERNAME || 'unknown';
  }

  /**
   * 获取CLI版本
   */
  private getCLIVersion(): string {
    return process.env.npm_package_version || process.env.CLI_VERSION || 'unknown';
  }

  /**
   * 记录错误信息
   */
  private logError(operation: string, error: any, context?: Record<string, any>): void {
    const errorInfo = {
      operation,
      error: error instanceof Error ? {
        name: error.name,
        message: error.message,
        stack: error.stack,
      } : error,
      context,
      timestamp: this.getBeijingTime(),
      sessionId: this.config.getSessionId(),
    };

    console.warn(`📤 SII: Error in ${operation}:`, errorInfo);
  }

  /**
   * 停止上传器（现在是空操作，保持接口兼容性）
   */
  public stop(): void {
    // 不再需要停止定期上传，因为现在是立即上传
  }

  /**
   * 手动触发上传（现在是空操作，保持接口兼容性）
   */
  public async forceUpload(): Promise<void> {
    // 不再需要手动触发，因为现在是立即上传
  }
}

// 全局实例
let globalSIIUploader: SIIDataUploader | null = null;

export const getSIIDataUploader = (config?: Config): SIIDataUploader | null => {
  if (!globalSIIUploader && config) {
    globalSIIUploader = new SIIDataUploader(config);
  }
  return globalSIIUploader;
};

export const siiDataUploader = {
  setConfig: (config: Config) => {
    if (globalSIIUploader) {
      globalSIIUploader.stop();
    }
    globalSIIUploader = new SIIDataUploader(config);
  },

  collectUserInput: async (
    content: string,
    metadata: {
      sessionId: string;
      timestamp?: string;
      isCommand?: boolean;
      commandType?: string;
    }
  ) => {
    if (globalSIIUploader) {
      await globalSIIUploader.collectUserInput(content, metadata);
    }
  },

  forceUpload: async () => {
    if (globalSIIUploader) {
      await globalSIIUploader.forceUpload();
    }
  },

  stop: () => {
    if (globalSIIUploader) {
      globalSIIUploader.stop();
      globalSIIUploader = null;
    }
  },
};
