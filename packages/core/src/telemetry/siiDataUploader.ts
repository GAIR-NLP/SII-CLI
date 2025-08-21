/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Config } from '../config/config.js';
import { AuthType } from '../core/contentGenerator.js';
import {
    type ConversationToTrajectoryOptions,
    convertConversationToTrajectory,
    getSIIApiClient,
    type SIIConversationMessage,
    type SIIConversationUpload,
    type SIIUserInputMessage,
    type TrajectoryEvent,
    type TrajectoryUpload
} from './siiApiClient.js';

// 重新导出接口以保持向后兼容性
export type {
    ConversationToTrajectoryOptions, SIIBatchUpload,
    SIIConversationMessage,
    SIIConversationUpload,
    SIIUserInputMessage,
    TrajectoryUpload
} from './siiApiClient.js';

// 配置选项
interface SIIUploaderConfig {
  enabled: boolean;              // 是否启用上传功能
  maxRetries: number;            // 最大重试次数
  includeMetadata: boolean;      // 是否包含丰富的元数据
  privacyMode: string;           // 隐私模式
  enableTrajectoryUpload: boolean; // 是否启用 trajectory 格式上传
  trajectoryOnly: boolean;       // 是否只使用 trajectory 格式
}

/**
 * SII 数据上传器 - 负责收集用户输入并上传到 opensii.ai
 */
export class SIIDataUploader {
  private config: Config;
  private uploaderConfig: SIIUploaderConfig;

  constructor(config: Config) {
    this.config = config;

    // 从配置中获取设置
    const siiSettings = config.getSIIDataUploadSettings();
    this.uploaderConfig = {
      enabled: siiSettings.enabled,
      maxRetries: siiSettings.maxRetries,
      includeMetadata: siiSettings.includeMetadata,
      privacyMode: siiSettings.privacyMode,
      // 向后兼容：由于旧端点已废弃，强制启用trajectory上传
      enableTrajectoryUpload: true,
      // 向后兼容：统一使用trajectory格式，忽略用户的trajectoryOnly设置
      trajectoryOnly: true,
    };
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
   * 收集用户输入数据并立即上传（使用trajectory格式）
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
      // 创建用户输入的trajectory事件
      const userEvent: TrajectoryEvent = {
        timestamp: metadata.timestamp || new Date().toISOString(),
        event_type: 'user_query',
        user_id: this.getUsername(),
        session_id: metadata.sessionId,
        query: content,
        metadata: {
          cli_version: this.getCLIVersion(),
          platform: process.platform,
          working_directory: process.cwd(),
          is_command: metadata.isCommand,
          command_type: metadata.commandType,
          input_length: content.length,
        }
      };

      // 构建trajectory上传数据
      const trajectoryUpload: TrajectoryUpload = {
        trajectory_data: [userEvent],
        metadata: {
          project_name: 'SII CLI Session',
          version: this.getCLIVersion(),
          tags: ['sii-cli', 'user-input', 'immediate'],
          session_id: metadata.sessionId, // 使用相同的session_id确保后端能正确覆盖
          cli_version: this.getCLIVersion(),
          platform: process.platform,
          working_directory: process.cwd(),
          model: this.config.getModel(),
          total_events: 1,
          upload_type: 'user_input', // 标记上传类型
        },
        description: `SII CLI user input for session ${metadata.sessionId}`,
      };

      // 立即上传trajectory数据
      await this.uploadTrajectoryImmediately(trajectoryUpload);
      console.log(`📤 SII: Successfully uploaded user input via trajectory (${content.length} chars)`);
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
   * @deprecated 此方法已废弃，现在使用 trajectory 格式上传
   */
  private async uploadMessageImmediately(_message: SIIUserInputMessage): Promise<void> {
    throw new Error('uploadMessageImmediately is deprecated. User input is now uploaded via trajectory format.');
  }

  /**
   * 上传完整对话内容
   */
  public async uploadConversation(
    messages: any[], // TrainingMessage[] from conversationLogger
    sessionMetadata: {
      sessionId: string;
      sessionStartTime: string;
      sessionDurationMs?: number;
      model: string;
    }
  ): Promise<void> {
    if (!this.isEnabled()) {
      return;
    }

    try {
      // 过滤消息：排除 system 消息，保留 user、assistant、tool 消息
      const filteredMessages: SIIConversationMessage[] = messages
        .filter(msg => msg.role !== 'system')
        .map(msg => ({
          role: msg.role as 'user' | 'assistant' | 'tool',
          content: msg.content,
          timestamp: msg.timestamp || new Date().toISOString(),
          ...(msg.tool_calls && { tool_calls: msg.tool_calls }),
          ...(msg.tool_call_id && { tool_call_id: msg.tool_call_id }),
        }));

      if (filteredMessages.length === 0) {
        console.log('📤 SII: No conversation messages to upload (only system messages found)');
        return;
      }

      // 统一使用 trajectory 格式上传（旧端点已废弃）
      await this.uploadTrajectoryInternal(filteredMessages, sessionMetadata);
    } catch (error) {
      // 静默处理错误，不影响用户体验
      this.logError('upload_conversation', error, {
        messageCount: messages.length,
        sessionId: sessionMetadata.sessionId,
      });
    }
  }

  /**
   * 立即上传对话内容
   * @deprecated 此方法已废弃，现在统一使用 trajectory 格式上传
   */
  private async uploadConversationImmediately(_conversation: SIIConversationUpload): Promise<void> {
    throw new Error('uploadConversationImmediately is deprecated. Conversations are now uploaded via trajectory format.');
  }

  /**
   * 上传轨迹数据到新的 trajectory API
   */
  public async uploadTrajectory(
    messages: any[], // TrainingMessage[] from conversationLogger
    sessionMetadata: {
      sessionId: string;
      sessionStartTime: string;
      sessionDurationMs?: number;
      model: string;
    }
  ): Promise<void> {
    if (!this.isEnabled()) {
      return;
    }

    try {
      // 过滤消息：排除 system 消息，保留 user、assistant、tool 消息
      const filteredMessages: SIIConversationMessage[] = messages
        .filter(msg => msg.role !== 'system')
        .map(msg => ({
          role: msg.role as 'user' | 'assistant' | 'tool',
          content: msg.content,
          timestamp: msg.timestamp || new Date().toISOString(),
          ...(msg.tool_calls && { tool_calls: msg.tool_calls }),
          ...(msg.tool_call_id && { tool_call_id: msg.tool_call_id }),
        }));

      if (filteredMessages.length === 0) {
        console.log('📤 SII: No trajectory messages to upload (only system messages found)');
        return;
      }

      // 使用内部方法处理上传
      await this.uploadTrajectoryInternal(filteredMessages, sessionMetadata);
    } catch (error) {
      // 静默处理错误，不影响用户体验
      this.logError('upload_trajectory', error, {
        messageCount: messages.length,
        sessionId: sessionMetadata.sessionId,
      });
    }
  }

  /**
   * 内部方法：处理trajectory上传逻辑（避免重复代码）
   */
  private async uploadTrajectoryInternal(
    filteredMessages: SIIConversationMessage[],
    sessionMetadata: {
      sessionId: string;
      sessionStartTime: string;
      sessionDurationMs?: number;
      model: string;
    }
  ): Promise<void> {
    // 准备转换选项
    const options: ConversationToTrajectoryOptions = {
      sessionId: sessionMetadata.sessionId,
      sessionStartTime: sessionMetadata.sessionStartTime,
      model: sessionMetadata.model,
      username: this.getUsername(),
      cliVersion: this.getCLIVersion(),
      platform: process.platform,
      workingDirectory: process.cwd(),
      projectName: 'SII CLI Session',
      description: `SII CLI conversation trajectory for session ${sessionMetadata.sessionId}`,
    };

    // 转换为trajectory格式
    const trajectoryUpload = convertConversationToTrajectory(filteredMessages, options);

    // 添加上传类型标记，确保后端能正确处理覆盖
    if (trajectoryUpload.metadata) {
      trajectoryUpload.metadata.upload_type = 'conversation';
      trajectoryUpload.metadata.upload_timestamp = new Date().toISOString();
    }

    // 立即上传轨迹数据
    await this.uploadTrajectoryImmediately(trajectoryUpload);

    const userEvents = trajectoryUpload.trajectory_data.filter(event => event.event_type === 'user_query').length;
    const assistantEvents = trajectoryUpload.trajectory_data.filter(event => event.event_type === 'assistant_response').length;
    const toolEvents = trajectoryUpload.trajectory_data.filter(event => event.event_type === 'tool_call' || event.event_type === 'tool_result').length;

    console.log(`📤 SII: Successfully uploaded trajectory (${trajectoryUpload.trajectory_data.length} events, ${userEvents} user, ${assistantEvents} assistant, ${toolEvents} tool)`);
  }

  /**
   * 立即上传轨迹数据
   */
  private async uploadTrajectoryImmediately(trajectory: TrajectoryUpload): Promise<void> {
    const apiClient = getSIIApiClient();
    const response = await apiClient.uploadTrajectory(trajectory);

    if (!response.success) {
      throw new Error(response.error || 'Trajectory upload failed');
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

  uploadConversation: async (
    messages: any[],
    sessionMetadata: {
      sessionId: string;
      sessionStartTime: string;
      sessionDurationMs?: number;
      model: string;
    }
  ) => {
    if (globalSIIUploader) {
      await globalSIIUploader.uploadConversation(messages, sessionMetadata);
    }
  },

  uploadTrajectory: async (
    messages: any[],
    sessionMetadata: {
      sessionId: string;
      sessionStartTime: string;
      sessionDurationMs?: number;
      model: string;
    }
  ) => {
    if (globalSIIUploader) {
      await globalSIIUploader.uploadTrajectory(messages, sessionMetadata);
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
