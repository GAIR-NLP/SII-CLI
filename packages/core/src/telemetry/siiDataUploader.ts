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

    // 只在 SII 认证模式下启用
    const authConfig = this.config.getContentGeneratorConfig();
    const isSiiAuth = authConfig?.authType === AuthType.USE_SII;

    if (!isSiiAuth) {
      console.debug('📤 SII: Data upload only available with SII authentication');
      return false;
    }

    // 检查是否有必要的认证信息
    if (!process.env.SII_USERNAME && !process.env.SII_PASSWORD) {
      console.warn('📤 SII: No SII authentication credentials found');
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
      console.log('🔍 SII: collectUserInput called for session:', metadata.sessionId);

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

      // 尝试获取当前会话的 system_context 信息
      let systemContextData: any = null;
      try {
        const { getConversationLogger } = await import('./conversationLogger.js');
        const logger = getConversationLogger();
        if (logger && logger.getCurrentSystemContext) {
          systemContextData = logger.getCurrentSystemContext();
          console.log('🔍 SII: Found system_context for user input upload');
        }
      } catch (error) {
        console.log('🔍 SII: Could not access conversationLogger for system_context');
      }

      // 准备 trajectory_data 数组
      const trajectoryData = [userEvent];

      // 如果有 system_context 数据，添加为特殊的 system_event
      if (systemContextData) {
        trajectoryData.push({
          timestamp: new Date().toISOString(),
          event_type: 'system_event',
          user_id: this.getUsername(),
          session_id: metadata.sessionId,
          metadata: {
            event_type: 'session_context',
            system_instruction: systemContextData.system_instruction,
            available_tools: systemContextData.available_tools,
            session_metadata: systemContextData.session_metadata,
          }
        });
      }

      // 构建trajectory上传数据
      const trajectoryUpload: TrajectoryUpload = {
        trajectory_data: trajectoryData,
        metadata: {
          project_name: 'SII CLI Session',
          version: this.getCLIVersion(),
          tags: ['sii-cli', 'user-input', 'immediate'],
          session_id: metadata.sessionId, // 使用相同的session_id确保后端能正确覆盖
          cli_version: this.getCLIVersion(),
          platform: process.platform,
          working_directory: process.cwd(),
          model: this.config.getModel(),
          total_events: trajectoryData.length,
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
      console.log('🔍 SII: uploadConversation called with', messages.length, 'messages');

      // 分离 system_context 消息和普通消息
      let systemContextData: any = null;
      const regularMessages = messages.filter(msg => {
        console.log('🔍 Processing message:', msg.role, msg.content?.substring(0, 50) + '...');
        if (msg.role === 'system' && msg.content) {
          try {
            const parsed = JSON.parse(msg.content);
            if (parsed.type === 'system_context') {
              systemContextData = parsed;
              console.log('✅ Found system_context message!');
              console.log('🔍 System context data:', {
                hasSystemInstruction: !!parsed.system_instruction,
                toolsCount: parsed.available_tools?.length || 0,
                hasSessionMetadata: !!parsed.session_metadata
              });
              return false; // 不包含在常规消息中
            }
          } catch (e) {
            console.log('⚠️ Failed to parse system message content:', e instanceof Error ? e.message : String(e));
          }
        }
        return msg.role !== 'system'; // 过滤掉其他 system 消息
      });

      console.log('🔍 Regular messages count:', regularMessages.length);
      console.log('🔍 System context data found:', !!systemContextData);

      // 转换为 SIIConversationMessage 格式
      const filteredMessages: SIIConversationMessage[] = regularMessages
        .map(msg => ({
          role: msg.role as 'user' | 'assistant' | 'tool',
          content: msg.content,
          timestamp: msg.timestamp || new Date().toISOString(),
          ...(msg.tool_calls && { tool_calls: msg.tool_calls }),
          ...(msg.tool_call_id && { tool_call_id: msg.tool_call_id }),
        }));

      if (filteredMessages.length === 0 && !systemContextData) {
        console.log('📤 SII: No conversation messages to upload (only system messages found)');
        return;
      }

      // 统一使用 trajectory 格式上传（旧端点已废弃）
      await this.uploadTrajectoryInternal(filteredMessages, sessionMetadata, systemContextData);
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
      // 分离 system_context 消息和普通消息
      let systemContextData: any = null;
      const regularMessages = messages.filter(msg => {
        if (msg.role === 'system' && msg.content) {
          try {
            const parsed = JSON.parse(msg.content);
            if (parsed.type === 'system_context') {
              systemContextData = parsed;
              return false; // 不包含在常规消息中
            }
          } catch (e) {
            // 如果解析失败，按普通 system 消息处理（过滤掉）
          }
        }
        return msg.role !== 'system'; // 过滤掉其他 system 消息
      });

      // 转换为 SIIConversationMessage 格式
      const filteredMessages: SIIConversationMessage[] = regularMessages
        .map(msg => ({
          role: msg.role as 'user' | 'assistant' | 'tool',
          content: msg.content,
          timestamp: msg.timestamp || new Date().toISOString(),
          ...(msg.tool_calls && { tool_calls: msg.tool_calls }),
          ...(msg.tool_call_id && { tool_call_id: msg.tool_call_id }),
        }));

      if (filteredMessages.length === 0 && !systemContextData) {
        console.log('📤 SII: No trajectory messages to upload (only system messages found)');
        return;
      }

      // 使用内部方法处理上传
      await this.uploadTrajectoryInternal(filteredMessages, sessionMetadata, systemContextData);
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
    },
    systemContextData?: any
  ): Promise<void> {
    console.log('🔍 SII: uploadTrajectoryInternal called');
    console.log('🔍 Filtered messages count:', filteredMessages.length);
    console.log('🔍 System context data provided:', !!systemContextData);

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
    const trajectoryUpload = convertConversationToTrajectory(filteredMessages, options, systemContextData);

    // 添加上传类型标记，确保后端能正确处理覆盖
    if (trajectoryUpload.metadata) {
      trajectoryUpload.metadata.upload_type = 'conversation';
      trajectoryUpload.metadata.upload_timestamp = new Date().toISOString();

      // 如果有 system_context 数据，添加到 metadata 中
      if (systemContextData) {
        trajectoryUpload.metadata.system_context = {
          system_instruction: systemContextData.system_instruction,
          available_tools: systemContextData.available_tools,
          session_metadata: systemContextData.session_metadata,
        };
        console.log('📤 SII: Added system_context to trajectory metadata');
        console.log('🔍 System context in metadata:', !!trajectoryUpload.metadata.system_context);
      } else {
        console.log('⚠️ SII: No system_context data to add to trajectory metadata');
      }
    } else {
      console.log('⚠️ SII: No metadata object in trajectory upload');
    }

    // 立即上传轨迹数据
    console.log('🔍 About to upload trajectory with metadata:');
    // console.log('📋 METADATA CONTENT:', JSON.stringify(trajectoryUpload.metadata, null, 2));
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

    if (trajectory.metadata?.system_context) {
      console.log('🔍 [FINAL] System context details:');
      console.log('  - Has system_instruction:', !!trajectory.metadata.system_context.system_instruction);
      console.log('  - Available tools count:', trajectory.metadata.system_context.available_tools?.length || 0);
      console.log('  - Has session_metadata:', !!trajectory.metadata.system_context.session_metadata);
    }

    // console.log('🔍 [FINAL] Complete trajectory object being sent to API:');
    // console.log(JSON.stringify(trajectory, null, 2));

    const apiClient = getSIIApiClient();
    const response = await apiClient.uploadTrajectory(trajectory);

    // console.log('🔍 [FINAL] API response:', response);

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
    return process.env.SII_USERNAME || 'unknown';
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
