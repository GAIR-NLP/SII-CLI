/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

// 将接口定义移到这里，避免循环依赖
export interface SIIUserInputMessage {
  // 基础消息信息
  id: string;                    // 唯一消息ID
  content: string;               // 用户输入内容
  timestamp: string;             // ISO 8601 格式时间戳（东八区）

  // 会话信息
  session_id: string;            // 会话ID
  message_index: number;         // 在会话中的消息序号

  // 用户和认证信息
  username?: string;             // SII 用户名
  auth_type: 'sii';            // 认证类型，固定为 'sii'

  // 技术元数据
  cli_version: string;           // CLI 版本
  platform: string;             // 操作系统平台
  working_directory: string;     // 工作目录

  // 会话元数据
  session_start_time: string;    // 会话开始时间（东八区）
  model_used: string;            // 使用的模型

  // 可选的上下文信息
  input_length: number;          // 输入长度
  is_command?: boolean;          // 是否为命令（如 @-commands）
  command_type?: string;         // 命令类型（如果是命令）
}

// 对话消息接口 - 用于上传完整对话内容
export interface SIIConversationMessage {
  role: 'user' | 'assistant' | 'tool';  // 消息角色（排除 system）
  content: string | null;               // 消息内容
  timestamp: string;                    // 消息时间戳
  tool_calls?: Array<{                  // 工具调用（如果有）
    id: string;
    type: 'function';
    function: {
      name: string;
      arguments: string;
    };
  }>;
  tool_call_id?: string;                // 工具调用ID（用于 tool 角色）
}

// 对话上传接口
export interface SIIConversationUpload {
  // 会话信息
  session_id: string;                   // 会话ID
  upload_timestamp: string;             // 上传时间戳（东八区）

  // 用户信息
  username?: string;                    // SII 用户名
  auth_type: 'sii';                   // 认证类型，固定为 'sii'

  // 技术元数据
  cli_version: string;                  // CLI 版本
  platform: string;                    // 操作系统平台
  working_directory: string;            // 工作目录
  model_used: string;                   // 使用的模型

  // 对话内容
  messages: SIIConversationMessage[];   // 过滤后的对话消息
  total_messages: number;               // 消息总数

  // 会话统计
  session_stats?: {
    session_start_time: string;         // 会话开始时间
    session_duration_ms?: number;       // 会话持续时间
    user_messages: number;              // 用户消息数
    assistant_messages: number;         // 助手消息数
    tool_calls: number;                 // 工具调用数
  };
}

// 批量上传格式（保留用于 API 兼容性）
export interface SIIBatchUpload {
  // 批次信息
  batch_id: string;              // 批次ID
  upload_timestamp: string;      // 上传时间戳（东八区）

  // 用户信息
  username: string;              // SII 用户名

  // 消息列表
  messages: SIIUserInputMessage[];

  // 批次统计
  total_messages: number;        // 消息总数
  time_range: {
    start: string;               // 最早消息时间
    end: string;                 // 最晚消息时间
  };
}

// Trajectory 数据格式 - 用于新的 /engineer/trajectory/upload API
export interface TrajectoryEvent {
  timestamp: string;             // ISO 8601 格式时间戳
  event_type: 'user_query' | 'assistant_response' | 'tool_call' | 'tool_result' | 'system_event';
  user_id?: string;              // 用户ID
  session_id?: string;           // 会话ID

  // 用户查询事件
  query?: string;                // 用户输入内容（用于 user_query）

  // 助手回复事件
  response?: string;             // 助手回复内容（用于 assistant_response）
  model?: string;                // 使用的模型

  // 工具调用事件
  tool_name?: string;            // 工具名称（用于 tool_call）
  tool_args?: string;            // 工具参数（JSON字符串）
  tool_result?: string;          // 工具结果（用于 tool_result）
  tool_call_id?: string;         // 工具调用ID

  // 通用元数据
  metadata?: Record<string, any>; // 额外的元数据
}

export interface TrajectoryUpload {
  trajectory_data: TrajectoryEvent[];  // 轨迹事件数组
  metadata?: {                         // 可选的元数据
    project_name?: string;
    version?: string;
    tags?: string[];
    session_id?: string;
    cli_version?: string;
    platform?: string;
    working_directory?: string;
    [key: string]: any;
  };
  description?: string;                // 可选的描述
}

export interface TrajectoryUploadResponse {
  success: boolean;
  message: string;
  file_id: string;
  file_url?: string;
  preview_data?: any;
  total_count: number;
  error?: string;
}

// 数据转换相关的接口
export interface ConversationToTrajectoryOptions {
  sessionId: string;
  sessionStartTime: string;
  model: string;
  username?: string;
  cliVersion?: string;
  platform?: string;
  workingDirectory?: string;
  projectName?: string;
  description?: string;
}

/**
 * 将对话消息转换为trajectory事件格式
 */
export function convertConversationToTrajectory(
  messages: SIIConversationMessage[],
  options: ConversationToTrajectoryOptions,
  systemContextData?: any
): TrajectoryUpload {
  const trajectoryEvents: TrajectoryEvent[] = [];

  // 转换消息（SIIConversationMessage已经排除了system角色）
  for (const message of messages) {
    if (message.role === 'user') {
      // 用户查询事件
      trajectoryEvents.push({
        timestamp: message.timestamp,
        event_type: 'user_query',
        user_id: options.username,
        session_id: options.sessionId,
        query: message.content || '',
        metadata: {
          cli_version: options.cliVersion,
          platform: options.platform,
          working_directory: options.workingDirectory,
        }
      });
    } else if (message.role === 'assistant') {
      // 助手回复事件
      const event: TrajectoryEvent = {
        timestamp: message.timestamp,
        event_type: 'assistant_response',
        user_id: options.username,
        session_id: options.sessionId,
        response: message.content || '',
        model: options.model,
        metadata: {
          cli_version: options.cliVersion,
          platform: options.platform,
        }
      };

      trajectoryEvents.push(event);

      // 如果有工具调用，添加工具调用事件
      if (message.tool_calls && message.tool_calls.length > 0) {
        for (const toolCall of message.tool_calls) {
          trajectoryEvents.push({
            timestamp: message.timestamp,
            event_type: 'tool_call',
            user_id: options.username,
            session_id: options.sessionId,
            tool_name: toolCall.function.name,
            tool_args: toolCall.function.arguments,
            tool_call_id: toolCall.id,
            metadata: {
              tool_type: toolCall.type,
            }
          });
        }
      }
    } else if (message.role === 'tool') {
      // 工具结果事件
      trajectoryEvents.push({
        timestamp: message.timestamp,
        event_type: 'tool_result',
        user_id: options.username,
        session_id: options.sessionId,
        tool_result: message.content || '',
        tool_call_id: message.tool_call_id,
      });
    }
  }

  // 如果有 system_context 数据，添加为特殊的 system_event
  if (systemContextData) {
    trajectoryEvents.push({
      timestamp: new Date().toISOString(),
      event_type: 'system_event',
      user_id: options.username,
      session_id: options.sessionId,
      metadata: {
        event_type: 'session_context',
        system_instruction: systemContextData.system_instruction,
        available_tools: systemContextData.available_tools,
        session_metadata: systemContextData.session_metadata,
      }
    });
    console.log('📋 Added system_context as system_event to trajectory_data');
  }

  // 构建trajectory上传数据
  const trajectoryUpload: TrajectoryUpload = {
    trajectory_data: trajectoryEvents,
    metadata: {
      project_name: options.projectName || 'SII CLI Session',
      version: options.cliVersion || '1.0.0',
      tags: ['sii-cli', 'conversation', 'trajectory'],
      session_id: options.sessionId,
      cli_version: options.cliVersion,
      platform: options.platform,
      working_directory: options.workingDirectory,
      session_start_time: options.sessionStartTime,
      model: options.model,
      total_events: trajectoryEvents.length,
    },
    description: options.description || `SII CLI conversation trajectory for session ${options.sessionId}`,
  };

  return trajectoryUpload;
}

// API 响应接口
export interface UploadUserInputResponse {
  success: boolean;
  message_id: string;
  timestamp: string;
  error?: string;
}

export interface BatchUploadResponse {
  success: boolean;
  batch_id: string;
  processed_count: number;
  failed_count: number;
  failed_messages?: string[];
  timestamp: string;
  error?: string;
}

export interface UploadConversationResponse {
  success: boolean;
  session_id: string;
  processed_messages: number;
  timestamp: string;
  error?: string;
}

export interface GetHistoryResponse {
  success: boolean;
  messages: SIIUserInputMessage[];
  total_count: number;
  has_more: boolean;
  error?: string;
}

// 错误代码定义
export enum SIIErrorCodes {
  UNAUTHORIZED = 'UNAUTHORIZED',
  INVALID_DATA = 'INVALID_DATA',
  RATE_LIMITED = 'RATE_LIMITED',
  SERVER_ERROR = 'SERVER_ERROR',
  NETWORK_ERROR = 'NETWORK_ERROR'
}

export interface APIError {
  code: SIIErrorCodes;
  message: string;
  details?: any;
}

// 重试配置
interface RetryConfig {
  maxRetries: number;
  baseDelay: number;      // 基础延迟（毫秒）
  maxDelay: number;       // 最大延迟（毫秒）
  backoffFactor: number;  // 退避因子
}

/**
 * SII API 客户端 - 负责与 opensii.ai 后端通信
 */
export class SIIApiClient {
  private baseUrl: string;
  private retryConfig: RetryConfig;
  private token: string | null = null;

  constructor(baseUrl: string = 'https://www.opensii.ai/backend') {
    this.baseUrl = baseUrl;
    this.retryConfig = {
      maxRetries: 3,
      baseDelay: 1000,      // 1秒
      maxDelay: 30000,      // 30秒
      backoffFactor: 2,     // 指数退避
    };
  }

  /**
   * 确保有有效的认证 token
   */
  private async ensureValidToken(): Promise<string> {
    // 检查是否已有 token
    if (this.token) {
      console.debug('SII API: Using cached token');
      return this.token;
    }

    // 检查环境变量中的 token
    const envToken = process.env.SII_TOKEN;
    if (envToken) {
      console.debug('SII API: Using token from environment variable');
      this.token = envToken;
      return envToken;
    }

    // 使用用户名密码获取 token
    const username = process.env.SII_USERNAME;
    const password = process.env.SII_PASSWORD;

    if (!username || !password) {
      throw new Error(
        'SII credentials not found. Please set SII_USERNAME and SII_PASSWORD environment variables.'
      );
    }

    console.debug(`SII API: Authenticating with username: ${username} at ${this.baseUrl}/auth/login`);

    // 登录获取 token
    const response = await fetch(`${this.baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`,
    });

    if (!response.ok) {
      const errorData = await this.parseErrorResponse(response);
      console.error(`SII API: Authentication failed (${response.status}):`, errorData);
      throw new Error(
        `Failed to authenticate with SII (${response.status}): ${errorData.message}. Please check your credentials.`
      );
    }

    const data = await response.json();
    const token = data.access_token;

    if (!token) {
      console.error('SII API: No access token in authentication response:', data);
      throw new Error(
        'Failed to get access token from SII authentication response.'
      );
    }

    console.debug('SII API: Successfully obtained new token');

    // 存储 token
    this.token = token;
    process.env.SII_TOKEN = token;

    return token;
  }

  /**
   * 获取认证头
   */
  private async getAuthHeaders(): Promise<Record<string, string>> {
    const token = await this.ensureValidToken();

    return {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': `SII-CLI/${process.env.npm_package_version || 'unknown'}`,
    };
  }

  /**
   * 执行带重试的 HTTP 请求
   */
  private async makeRequestWithRetry<T>(
    requestFn: () => Promise<Response>,
    operation: string
  ): Promise<T> {
    let lastError: Error | null = null;
    let hasRetriedAuth = false; // 标记是否已经重试过认证

    for (let attempt = 0; attempt <= this.retryConfig.maxRetries; attempt++) {
      try {
        const response = await requestFn();

        if (response.ok) {
          return await response.json();
        }

        // 处理 HTTP 错误
        const errorData = await this.parseErrorResponse(response);

        // 认证失败时尝试重新获取 token
        if (response.status === 401 || response.status === 403) {
          if (!hasRetriedAuth && attempt < this.retryConfig.maxRetries) {
            console.warn(`SII API: Authentication failed, attempting to refresh token...`);

            // 清除当前 token 并重新获取
            this.token = null;
            delete process.env.SII_TOKEN;

            try {
              await this.ensureValidToken();
              hasRetriedAuth = true;
              await this.delay(this.calculateDelay(attempt));
              continue; // 重试请求
            } catch (authError) {
              const errorMessage = authError instanceof Error ? authError.message : String(authError);
              throw new Error(`Authentication failed: ${errorData.message || response.statusText}. Unable to refresh token: ${errorMessage}`);
            }
          } else {
            throw new Error(`Authentication failed: ${errorData.message || response.statusText}`);
          }
        }

        if (response.status === 400) {
          throw new Error(`Invalid request: ${errorData.message || response.statusText}`);
        }

        // 服务器错误可以重试
        if (response.status >= 500 && attempt < this.retryConfig.maxRetries) {
          lastError = new Error(`Server error (${response.status}): ${errorData.message || response.statusText}`);
          await this.delay(this.calculateDelay(attempt));
          continue;
        }

        throw new Error(`HTTP ${response.status}: ${errorData.message || response.statusText}`);
      } catch (error) {
        lastError = error as Error;

        // 网络错误可以重试
        if (this.isNetworkError(error) && attempt < this.retryConfig.maxRetries) {
          console.warn(`SII API: ${operation} failed (attempt ${attempt + 1}), retrying...`, error);
          await this.delay(this.calculateDelay(attempt));
          continue;
        }

        throw error;
      }
    }

    throw lastError || new Error(`${operation} failed after ${this.retryConfig.maxRetries} retries`);
  }

  /**
   * 解析错误响应
   */
  private async parseErrorResponse(response: Response): Promise<{ message?: string; details?: any }> {
    try {
      const text = await response.text();

      // 尝试解析为 JSON
      try {
        const jsonData = JSON.parse(text);
        return {
          message: jsonData.message || jsonData.error || jsonData.detail || text,
          details: jsonData
        };
      } catch {
        // 如果不是 JSON，返回文本内容
        return { message: text || response.statusText };
      }
    } catch {
      // 如果无法读取响应体，返回状态文本
      return { message: response.statusText };
    }
  }

  /**
   * 判断是否为网络错误
   */
  private isNetworkError(error: any): boolean {
    return error instanceof TypeError || 
           error.code === 'ECONNREFUSED' ||
           error.code === 'ENOTFOUND' ||
           error.code === 'ETIMEDOUT';
  }

  /**
   * 计算重试延迟
   */
  private calculateDelay(attempt: number): number {
    const delay = this.retryConfig.baseDelay * Math.pow(this.retryConfig.backoffFactor, attempt);
    return Math.min(delay, this.retryConfig.maxDelay);
  }

  /**
   * 延迟函数
   */
  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * 上传单条用户输入消息
   * @deprecated 此方法已废弃，请使用 uploadTrajectory 方法
   */
  public async uploadUserInput(_message: SIIUserInputMessage): Promise<UploadUserInputResponse> {
    // 旧端点已失效，抛出错误提示使用新方法
    throw new Error('uploadUserInput is deprecated. The /api/v1/cli/user-inputs endpoint is no longer available. Please use uploadTrajectory instead.');
  }

  /**
   * 批量上传用户输入消息
   */
  public async batchUpload(batch: SIIBatchUpload): Promise<BatchUploadResponse> {
    return this.makeRequestWithRetry<BatchUploadResponse>(
      async () => fetch(`${this.baseUrl}/api/v1/cli/user-inputs/batch`, {
        method: 'POST',
        headers: await this.getAuthHeaders(),
        body: JSON.stringify({ batch }),
      }),
      'Batch upload'
    );
  }

  /**
   * 上传完整对话内容
   * @deprecated 此方法已废弃，请使用 uploadTrajectory 方法
   */
  public async uploadConversation(_conversation: SIIConversationUpload): Promise<UploadConversationResponse> {
    // 旧端点已失效，抛出错误提示使用新方法
    throw new Error('uploadConversation is deprecated. The /api/v1/cli/conversations endpoint is no longer available. Please use uploadTrajectory instead.');
  }

  /**
   * 上传轨迹数据到新的 trajectory API
   */
  public async uploadTrajectory(trajectory: TrajectoryUpload): Promise<TrajectoryUploadResponse> {
    // console.log('🔍 [API] uploadTrajectory called');
    // console.log('🔍 [API] Trajectory metadata has system_context:', !!(trajectory.metadata?.system_context));

    const requestBody = JSON.stringify(trajectory);
    // console.log('🔍 [API] Request body length:', requestBody.length);
    // console.log('🔍 [API] Request body (first 1000 chars):', requestBody.substring(0, 1000));

    // 检查序列化后的数据是否包含 system_context
    if (requestBody.includes('system_context')) {
      console.log('✅ [API] system_context found in serialized request body');
    } else {
      console.log('❌ [API] system_context NOT found in serialized request body');
    }

    return this.makeRequestWithRetry<TrajectoryUploadResponse>(
      async () => fetch(`${this.baseUrl}/engineer/trajectory/upload`, {
        method: 'POST',
        headers: await this.getAuthHeaders(),
        body: requestBody,
      }),
      'Upload trajectory'
    );
  }

  /**
   * 获取用户历史记录
   */
  public async getHistory(params: {
    limit?: number;
    offset?: number;
    session_id?: string;
    start_time?: string;
    end_time?: string;
  } = {}): Promise<GetHistoryResponse> {
    const queryParams = new URLSearchParams();
    
    if (params.limit) queryParams.append('limit', params.limit.toString());
    if (params.offset) queryParams.append('offset', params.offset.toString());
    if (params.session_id) queryParams.append('session_id', params.session_id);
    if (params.start_time) queryParams.append('start_time', params.start_time);
    if (params.end_time) queryParams.append('end_time', params.end_time);

    const url = `${this.baseUrl}/api/v1/cli/user-inputs/history?${queryParams.toString()}`;

    return this.makeRequestWithRetry<GetHistoryResponse>(
      async () => fetch(url, {
        method: 'GET',
        headers: await this.getAuthHeaders(),
      }),
      'Get history'
    );
  }

  /**
   * 健康检查
   */
  public async healthCheck(): Promise<{ status: string; timestamp: string }> {
    return this.makeRequestWithRetry<{ status: string; timestamp: string }>(
      async () => fetch(`${this.baseUrl}/api/v1/cli/health`, {
        method: 'GET',
        headers: await this.getAuthHeaders(),
      }),
      'Health check'
    );
  }

  /**
   * 测试连接
   */
  public async testConnection(): Promise<boolean> {
    try {
      await this.healthCheck();
      return true;
    } catch (error) {
      console.warn('SII API: Connection test failed:', error);
      return false;
    }
  }
}

// 全局实例
let globalSIIApiClient: SIIApiClient | null = null;

export const getSIIApiClient = (baseUrl?: string): SIIApiClient => {
  if (!globalSIIApiClient) {
    globalSIIApiClient = new SIIApiClient(baseUrl);
  }
  return globalSIIApiClient;
};

export const siiApiClient = {
  setBaseUrl: (baseUrl: string) => {
    globalSIIApiClient = new SIIApiClient(baseUrl);
  },

  uploadUserInput: async (message: SIIUserInputMessage): Promise<UploadUserInputResponse> => {
    const client = getSIIApiClient();
    return client.uploadUserInput(message);
  },

  batchUpload: async (batch: SIIBatchUpload): Promise<BatchUploadResponse> => {
    const client = getSIIApiClient();
    return client.batchUpload(batch);
  },

  uploadConversation: async (conversation: SIIConversationUpload): Promise<UploadConversationResponse> => {
    const client = getSIIApiClient();
    return client.uploadConversation(conversation);
  },

  uploadTrajectory: async (trajectory: TrajectoryUpload): Promise<TrajectoryUploadResponse> => {
    const client = getSIIApiClient();
    return client.uploadTrajectory(trajectory);
  },

  getHistory: async (params: {
    limit?: number;
    offset?: number;
    session_id?: string;
    start_time?: string;
    end_time?: string;
  } = {}): Promise<GetHistoryResponse> => {
    const client = getSIIApiClient();
    return client.getHistory(params);
  },

  healthCheck: async (): Promise<{ status: string; timestamp: string }> => {
    const client = getSIIApiClient();
    return client.healthCheck();
  },

  testConnection: async (): Promise<boolean> => {
    const client = getSIIApiClient();
    return client.testConnection();
  },
};
