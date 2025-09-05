/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  Content,
  CountTokensResponse,
  EmbedContentResponse,
  FinishReason,
  FunctionCall,
  FunctionResponse,
  GenerateContentParameters,
  GenerateContentResponse,
  Part,
} from '@google/genai';
import OpenAI from 'openai';
import { Config } from '../config/config.js';
import { SII_ENV_DEFAULTS } from '../config/defaults.js';
import { conversationLogger } from '../telemetry/conversationLogger.js';
import { logApiResponse } from '../telemetry/loggers.js';
import { ApiResponseEvent } from '../telemetry/types.js';
import { AuthStatus, AuthStatusProvider } from '../types/auth.js';
import {
  NotificationHandler,
  createConsoleNotificationHandler,
} from '../types/notifications.js';
import { ContentGenerator } from './contentGenerator.js';
import { SIIDebugLogger, createSIILogger } from './siiDebugLogger.js';

// OpenAI API type definitions for logging compatibility
interface OpenAIToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

interface OpenAIMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: OpenAIToolCall[];
  tool_call_id?: string;
}

interface OpenAIUsage {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  prompt_tokens_details?: {
    cached_tokens?: number;
  };
}

interface OpenAIChoice {
  index: number;
  message: OpenAIMessage;
  finish_reason: string;
}

interface OpenAIRequestFormat {
  model: string;
  messages: OpenAIMessage[];
  temperature?: number;
  max_tokens?: number;
  top_p?: number;
  tools?: unknown[];
}

interface OpenAIResponseFormat {
  id: string;
  object: string;
  created: number;
  model: string;
  choices: OpenAIChoice[];
  usage?: OpenAIUsage;
}

// SII API client for authentication
class SIIClient {
  private baseUrl: string;
  private token: string | null = null;

  constructor(baseUrl: string = 'https://www.opensii.ai/backend') {
    this.baseUrl = baseUrl;
  }

  async login(username: string, password: string): Promise<string | null> {
    try {
      const response = await fetch(`${this.baseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`,
      });

      if (response.ok) {
        const data = await response.json();
        this.token = data.access_token;
        return this.token;
      }
      return null;
    } catch (error) {
      console.error('SII login failed:', error);
      return null;
    }
  }

  getToken(): string | null {
    return this.token;
  }

  setToken(token: string): void {
    this.token = token;
  }
}

export class SIIContentGenerator
  implements ContentGenerator, AuthStatusProvider
{
  private client: OpenAI;
  private model: string;
  private config: Config;
  private siiClient: SIIClient;
  private siiBaseUrl: string;
  private notificationHandler: NotificationHandler;

  // 流式回退机制状态管理
  private streamingSupported: boolean | null = null; // null = 未知, true = 支持, false = 不支持
  private lastStreamError: string | null = null;
  private streamRetryCount: number = 0;
  private readonly maxStreamRetries: number = 2;

  // Streaming tool call accumulator (like OpenAI generator)
  private streamingToolCalls = new Map<
    number,
    {
      id?: string;
      name?: string;
      arguments: string;
    }
  >();

  // Store completed tool calls for training format logging
  private completedStreamToolCalls: Array<{
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }> = [];

  // 集中式 SII 调试日志器
  private logger: SIIDebugLogger;

  constructor(
    _token: string | undefined,
    model: string,
    config: Config,
    notificationHandler?: NotificationHandler,
  ) {
    // SII 登录优先级：SII_MODEL → SII_OPENAI_MODEL → 默认值
    this.model = this.getModelWithFallback(model);
    this.config = config;
    // 动态获取 SII_BASE_URL，避免构造时的时序问题
    this.siiBaseUrl = this.getSIIBaseUrl();
    this.siiClient = new SIIClient(this.siiBaseUrl);
    this.notificationHandler =
      notificationHandler || createConsoleNotificationHandler();

    // Initialize conversation logger
    conversationLogger.setConfig(config);

    // Initialize SII debug logger
    this.logger = createSIILogger(config);

    // Initialize without token - will be acquired dynamically
    this.client = new OpenAI({
      apiKey: 'dummy-key', // SII uses dummy key, real auth via Bearer token
      baseURL: `${this.siiBaseUrl}/engineer/v1`,
      timeout: 120000,
      maxRetries: 3,
    });
  }

  /**
   * 动态获取 SII Base URL，确保能读取到最新的环境变量
   */
  private getSIIBaseUrl(): string {
    // 优先使用环境变量，然后使用默认值
    return process.env.SII_BASE_URL || 'https://www.opensii.ai/backend';
  }

  /**
   * SII 登录模式的智能模型选择
   * 优先级：参数 → SII_MODEL → SII_OPENAI_MODEL → 默认值
   */
  private getModelWithFallback(providedModel?: string): string {
    return providedModel || 
      process.env.SII_MODEL || 
      process.env.SII_OPENAI_MODEL || 
      SII_ENV_DEFAULTS.SII_MODEL;
  }

  /**
   * 动态获取 SII 用户名，确保能读取到最新的环境变量
   */
  private getSIIUsername(): string {
    return process.env.SII_USERNAME || 'Unknown';
  }

  // Authentication method for interactive login
  async authenticateWithCredentials(
    username: string,
    password: string,
  ): Promise<boolean> {
    const token = await this.siiClient.login(username, password);
    if (token) {
      // Update OpenAI client with new token
      this.client = new OpenAI({
        apiKey: 'dummy-key', // SII uses dummy key, real auth via Bearer token
        baseURL: `${this.siiBaseUrl}/engineer/v1`,
        timeout: 120000,
        maxRetries: 3,
        defaultHeaders: {
          Authorization: `Bearer ${token}`,
        },
      });
      // Store token in environment for future use
      process.env.SII_TOKEN = token;
      return true;
    }
    return false;
  }

  // Method to update token and recreate client
  updateToken(token: string): void {
    this.siiClient.setToken(token);

    // Recreate OpenAI client with new token
    this.client = new OpenAI({
      apiKey: 'dummy-key', // SII uses dummy key, real auth via Bearer token
      baseURL: `${this.siiBaseUrl}/engineer/v1`,
      timeout: 120000,
      maxRetries: 3,
      defaultHeaders: {
        Authorization: `Bearer ${token}`,
      },
    });

    // Store token in environment for future use
    process.env.SII_TOKEN = token;

    // Reset streaming support status when token changes
    this.resetStreamingStatus();
  }

  // Method to reset streaming support status (useful for testing or recovery)
  resetStreamingStatus(): void {
    this.streamingSupported = null;
    this.streamRetryCount = 0;
    this.lastStreamError = null;
    console.debug('🔄 SII流式支持状态已重置');
  }

  // Method to get current streaming status (for debugging)
  getStreamingStatus(): {
    supported: boolean | null;
    retryCount: number;
    lastError: string | null;
  } {
    return {
      supported: this.streamingSupported,
      retryCount: this.streamRetryCount,
      lastError: this.lastStreamError,
    };
  }

  // Method to ensure we have a valid token
  private async ensureValidToken(): Promise<string> {
    // Check if we already have a token
    const currentToken =
      this.siiClient.getToken() || process.env.SII_TOKEN;

    if (currentToken) {
      // Ensure the OpenAI client is updated with the current token
      this.updateToken(currentToken);
      return currentToken;
    }

    // Try to acquire token using stored credentials
    return await this.refreshToken();
  }

  // Method to refresh token using credentials
  private async refreshToken(): Promise<string> {
    const username = process.env.SII_USERNAME;
    const password = process.env.SII_PASSWORD;

    if (!username || !password) {
      throw new Error(
        'SII credentials not found. Please set SII_USERNAME and SII_PASSWORD environment variables.',
      );
    }

    const token = await this.siiClient.login(username, password);
    if (!token) {
      throw new Error(
        'Failed to authenticate with SII. Please check your credentials.',
      );
    }

    // Update the client with the new token
    this.updateToken(token);

    return token;
  }

  // Method to make requests with automatic token refresh on 401 errors
  private async makeRequestWithRetry<T>(
    requestFn: () => Promise<T>,
  ): Promise<T> {
    try {
      return await requestFn();
    } catch (error: any) {
      // If we get a 401, try refreshing the token and retry once
      if (error?.status === 401 || error?.code === 401) {
        try {
          await this.refreshToken();
          return await requestFn();
        } catch (retryError: any) {
          throw new Error(
            'SII authentication failed after token refresh. Please check your credentials.',
          );
        }
      }
      throw error;
    }
  }

  // Implementation of AuthStatusProvider interface
  async checkAuthStatus(): Promise<AuthStatus> {
    try {
      // Try to get current token
      let currentToken: string;
      try {
        currentToken = await this.ensureValidToken();
      } catch (error) {
        return {
          isAuthenticated: false,
          method: 'SII',
          connectionStatus: 'failed',
          error:
            error instanceof Error ? error.message : 'Failed to acquire token',
          lastChecked: new Date(),
          serviceInfo: {
            baseUrl: this.siiBaseUrl,
            model: this.model,
          },
        };
      }

      // Check token validity and account balance using the token-info endpoint
      const response = await fetch(
        `${this.siiBaseUrl}/auth/user/token-info`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${currentToken}`,
          },
        },
      );

      if (response.ok) {
        try {
          const tokenInfo = await response.json();

          // Check if the response has the expected structure
          if (tokenInfo.status === 'success' && tokenInfo.data) {
            const data = tokenInfo.data;
            const totalAvailable = data.total_available || 0;
            const username = data.username || this.getSIIUsername();

            // Check if account has sufficient balance
            if (totalAvailable > 0) {
              return {
                isAuthenticated: true,
                method: 'SII',
                username,
                connectionStatus: 'connected',
                lastChecked: new Date(),
                serviceInfo: {
                  baseUrl: this.getSIIBaseUrl(),
                  model: this.model,
                  balance: totalAvailable,
                  userLevel: data.user_level,
                  tokenRemaining: data.token_remaining,
                },
              };
            } else {
              return {
                isAuthenticated: false,
                method: 'SII',
                username,
                connectionStatus: 'failed',
                error: 'Account balance insufficient (total_available: 0)',
                lastChecked: new Date(),
                serviceInfo: {
                  baseUrl: this.getSIIBaseUrl(),
                  model: this.model,
                  balance: totalAvailable,
                  userLevel: data.user_level,
                },
              };
            }
          } else {
            return {
              isAuthenticated: false,
              method: 'SII',
              connectionStatus: 'failed',
              error: 'Invalid token info response format',
              lastChecked: new Date(),
              serviceInfo: {
                baseUrl: this.siiBaseUrl,
                model: this.model,
              },
            };
          }
        } catch (parseError) {
          return {
            isAuthenticated: false,
            method: 'SII',
            connectionStatus: 'failed',
            error: 'Failed to parse token info response',
            lastChecked: new Date(),
            serviceInfo: {
              baseUrl: this.siiBaseUrl,
              model: this.model,
            },
          };
        }
      } else {
        let errorMessage = `Token info check failed (${response.status})`;
        try {
          const errorData = await response.json();
          errorMessage = errorData.detail || errorData.message || errorMessage;
        } catch {
          // Use default error message if response parsing fails
        }

        return {
          isAuthenticated: false,
          method: 'SII',
          connectionStatus: 'failed',
          error: errorMessage,
          lastChecked: new Date(),
          serviceInfo: {
            baseUrl: this.siiBaseUrl,
            model: this.model,
          },
        };
      }
    } catch (error) {
      return {
        isAuthenticated: false,
        method: 'SII',
        connectionStatus: 'error',
        error: error instanceof Error ? error.message : 'Connection error',
        lastChecked: new Date(),
        serviceInfo: {
          baseUrl: this.siiBaseUrl,
          model: this.model,
        },
      };
    }
  }

  /**
   * Layer 1: Try lightweight health/ping endpoints first
   * Following cloud service best practices for minimal resource consumption
   */
  private async tryLightweightHealthCheck(token: string): Promise<Response | null> {
    // Common lightweight endpoints to try in order of preference
    const healthEndpoints = [
      '/health',        // Standard health check endpoint
      '/ping',          // Simple ping endpoint
      '/status',        // Status endpoint
      '/auth/verify',   // Token verification endpoint
      '/auth/me'        // User info endpoint (if available)
    ];

    for (const endpoint of healthEndpoints) {
      try {
        console.log(`🏥 SII: Trying lightweight health check: ${endpoint}`);
        
        const response = await fetch(`${this.siiBaseUrl}${endpoint}`, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          // Note: fetch timeout is not standard, would need AbortController for real implementation
        });

        if (response.ok) {
          console.log(`✅ SII: Lightweight health check succeeded: ${endpoint}`);
          return response;
        } else if (response.status === 404) {
          // Endpoint not available, try next one
          console.log(`⚠️ SII: Health endpoint not found: ${endpoint}`);
          continue;
        } else {
          // Found endpoint but auth failed
          console.log(`❌ SII: Health check failed: ${endpoint} (${response.status})`);
          return response;
        }
      } catch (error) {
        console.log(`⚠️ SII: Health endpoint error: ${endpoint}`, error);
        // Network error, try next endpoint
        continue;
      }
    }

    console.log('ℹ️ SII: No lightweight health endpoints available, falling back to minimal chat test');
    return null;
  }

  /**
   * Layer 2: Minimal chat completions test as fallback
   * Uses safer parameters to avoid validation errors
   */
  private async tryMinimalChatTest(token: string): Promise<Response> {
    console.log('🔧 SII: Performing minimal chat test for authentication verification');
    
    return await fetch(
      `${this.siiBaseUrl}/engineer/v1/chat/completions`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: this.model,
          messages: [{ role: 'user', content: 'ping' }], // Simple ping message
          max_tokens: 16,        // Increased from 1 to avoid minimum validation errors
          temperature: 0,        // Deterministic response
          stream: false,         // No streaming for health check
          stop: ['pong'],        // Early stop to minimize tokens
        }),
      },
    );
  }

  /**
   * Layer 3: Basic connectivity check as last resort
   * Similar to curl - just verify server is reachable and token format is accepted
   */
  private async tryBasicConnectivityCheck(token: string): Promise<Response> {
    console.log('🌐 SII: Performing basic connectivity check (curl-like)');
    
    // Try to access the base API endpoint or a known lightweight endpoint
    // This is similar to "curl -H 'Authorization: Bearer <token>' <url>"
    return await fetch(`${this.siiBaseUrl}/engineer/v1/models`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    });
  }

  async generateContent(
    request: GenerateContentParameters,
  ): Promise<GenerateContentResponse> {
    const startTime = Date.now();

    try {
      // Ensure we have a valid token before making the request
      const token = await this.ensureValidToken();
      console.log(
        `🔑 SII: Using token ${token ? `${token.substring(0, 10)}...` : 'None'}`,
      );

      // Convert Gemini format to OpenAI format
      const messages = this.convertToOpenAIFormat(request);
      const samplingParams = this.buildSamplingParameters(request);

      const createParams: Parameters<
        typeof this.client.chat.completions.create
      >[0] = {
        model: this.model,
        messages,
        ...samplingParams,
      };

      if (request.config?.tools) {
        createParams.tools = await this.convertGeminiToolsToOpenAI(
          request.config.tools,
        );
      }

      // 详细日志：记录发送到SII API的完整请求
      // console.log('🚀 SII API Request Details:');
      // console.log(`📋 Model: ${createParams.model}`);
      // console.log(`📝 Messages count: ${createParams.messages?.length || 0}`);
      // console.log(`🔧 Tools count: ${createParams.tools?.length || 0}`);

      // Use the detailed logging helper
      this.logRequestDetails(createParams, false);

      const completion = await this.makeRequestWithRetry(() =>
        this.client.chat.completions.create(createParams),
      );
      const response = this.convertFromOpenAIFormat(completion);
      const durationMs = Date.now() - startTime;

      // 提取响应文本用于记录
      const responseText =
        response.candidates?.[0]?.content?.parts
          ?.filter((part) => 'text' in part && part.text)
          .map((part) => ('text' in part ? part.text : ''))
          .join('') || '';

      // 提取工具调用信息用于训练格式记录
      const toolCalls = response.candidates?.[0]?.content?.parts
        ?.filter((part) => 'functionCall' in part && part.functionCall)
        .map((part) => {
          if ('functionCall' in part && part.functionCall) {
            return {
              id: part.functionCall.id || `call_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
              type: 'function' as const,
              function: {
                name: part.functionCall.name || 'unknown_function',
                arguments: JSON.stringify(part.functionCall.args || {}),
              },
            };
          }
          return null;
        })
        .filter((call): call is NonNullable<typeof call> => call !== null) || [];

      // 复用 OpenAI 的 telemetry 逻辑
      const responseEvent = new ApiResponseEvent(
        this.model,
        durationMs,
        `sii-${Date.now()}`, // Generate a prompt ID
        'sii',
        response.usageMetadata,
        responseText || undefined, // 包含实际的响应文本
        undefined, // no error
        undefined, // Let uiTelemetry.ts auto-detect internal calls
        toolCalls.length > 0 ? toolCalls : undefined, // 包含工具调用信息
      );

      logApiResponse(this.config, responseEvent);

      // 注意：不再单独调用 conversationLogger.logTurn，因为 uiTelemetry.ts 中的
      // conversationLogger.addApiCall 已经会记录这个信息，避免重复记录

      return response;
    } catch (error: any) {
      console.error('SII API error:', error);

      // Handle 401 authentication errors specifically
      if (error?.status === 401 || error?.code === 401) {
        throw new Error(
          'SII authentication failed (401). Please check your credentials and login again.',
        );
      }

      // Handle other OpenAI client errors
      if (error?.message) {
        throw new Error(`SII API error: ${error.message}`);
      }

      throw error;
    }
  }

  async generateContentStream(
    request: GenerateContentParameters,
  ): Promise<AsyncGenerator<GenerateContentResponse>> {
    const startTime = Date.now();

    try {
      // Ensure we have a valid token before making the request
      const token = await this.ensureValidToken();
      console.log(
        `🔑 SII Stream: Using token ${token ? `${token.substring(0, 10)}...` : 'None'}`,
      );

      // Convert Gemini format to OpenAI format (same as non-streaming)
      const messages = this.convertToOpenAIFormat(request);
      const samplingParams = this.buildSamplingParameters(request);

      const createParams: Parameters<
        typeof this.client.chat.completions.create
      >[0] = {
        model: this.model,
        messages,
        stream: true,
        stream_options: { include_usage: true }, // Request usage info in stream like OpenAI
        ...samplingParams,
      };

      if (request.config?.tools) {
        createParams.tools = await this.convertGeminiToolsToOpenAI(
          request.config.tools,
        );
      }

      // Log request details (same as non-streaming but for stream)
      // console.log('🚀 SII Streaming API Request Details:');
      // console.log(`📋 Model: ${createParams.model}`);
      // console.log(`📝 Messages count: ${createParams.messages?.length || 0}`);
      // console.log(`🔧 Tools count: ${createParams.tools?.length || 0}`);
      // console.log(`🌊 Stream: true`);
      // console.log(
      //   `📊 Stream options: ${JSON.stringify(createParams.stream_options)}`,
      // );

      // Enhanced request logging for streaming
      this.logRequestDetails(createParams);

      // console.log(
      //   `🚀 SII Stream: Sending streaming request to ${this.siiBaseUrl}/engineer/v1/chat/completions`,
      // );

      // Clear previous tool calls for new stream
      this.completedStreamToolCalls = [];

      const stream = (await this.makeRequestWithRetry(() =>
        this.client.chat.completions.create(createParams),
      )) as AsyncIterable<any>;

      console.log(
        '[OK] SII Stream: Streaming connection established successfully',
      );

      // Mark streaming as supported and reset retry count
      this.streamingSupported = true;
      this.streamRetryCount = 0;

      // Return the enhanced stream generator (matching OpenAI implementation)
      return this.createEnhancedStreamGenerator(stream, request, startTime);
    } catch (error: any) {
      const durationMs = Date.now() - startTime;
      console.error('🚨 SII Streaming error details:', {
        message: error?.message,
        status: error?.status,
        code: error?.code,
        duration: durationMs,
        stack: error?.stack?.split('\n').slice(0, 3).join('\n'),
      });

      // Check if this is a streaming-specific error that should trigger fallback
      const isStreamError = this.isStreamingError(error);
      const shouldFallback =
        isStreamError && this.shouldRetryWithNonStreaming();

      this.logStreamingFallback(error, shouldFallback);

      if (shouldFallback) {
        this.streamRetryCount++;

        // If multiple failures, mark streaming as unsupported
        if (this.streamRetryCount >= this.maxStreamRetries) {
          this.streamingSupported = false;
          this.notificationHandler.showStreamingDisabled();
        }

        try {
          console.log(`🔄 SII: Streaming fallback to non-streaming mode`);
          this.notificationHandler.showStreamingFallback(error.message);
          const response = await this.generateContent(request);
          return this.convertNonStreamingToStreaming(response);
        } catch (fallbackError: any) {
          this.notificationHandler.showError(
            '请求失败',
            `流式和非流式请求都失败了: ${fallbackError.message}`,
          );
          throw new Error(
            `SII请求失败: 流式错误 (${error.message}), 非流式回退也失败 (${fallbackError.message})`,
          );
        }
      } else {
        // Not a streaming error, throw the original error
        throw new Error(
          `SII streaming error: ${error?.message || 'Unknown error'}`,
        );
      }
    }
  }

  /**
   * Combine streaming responses for logging purposes (same as OpenAI implementation)
   * This ensures consistent logging behavior between SII and OpenAI
   */
  private combineStreamResponsesForLogging(
    responses: GenerateContentResponse[],
  ): GenerateContentResponse {
    if (responses.length === 0) {
      return new GenerateContentResponse();
    }

    const lastResponse = responses[responses.length - 1];

    // Find the last response with usage metadata
    const finalUsageMetadata = responses
      .slice()
      .reverse()
      .find((r) => r.usageMetadata)?.usageMetadata;

    // Combine all text content from the stream
    const combinedParts: Part[] = [];
    let combinedText = '';
    const functionCalls: Part[] = [];

    for (const response of responses) {
      if (response.candidates?.[0]?.content?.parts) {
        for (const part of response.candidates[0].content.parts) {
          if ('text' in part && part.text) {
            combinedText += part.text;
          } else if ('functionCall' in part && part.functionCall) {
            functionCalls.push(part);
          }
        }
      }
    }

    // Add combined text if any
    if (combinedText) {
      combinedParts.push({ text: combinedText });
    }

    // Add function calls
    combinedParts.push(...functionCalls);

    // Create combined response
    const combinedResponse = new GenerateContentResponse();
    combinedResponse.candidates = [
      {
        content: {
          parts: combinedParts,
          role: 'model' as const,
        },
        finishReason:
          responses[responses.length - 1]?.candidates?.[0]?.finishReason ||
          FinishReason.STOP,
        index: 0,
        safetyRatings: lastResponse?.candidates?.[0]?.safetyRatings,
      },
    ];

    combinedResponse.usageMetadata = finalUsageMetadata;

    return combinedResponse;
  }

  /**
   * 复用 OpenAI 的流式处理逻辑
   */
  private async *createEnhancedStreamGenerator(
    stream: AsyncIterable<any>,
    request: GenerateContentParameters,
    startTime: number,
  ): AsyncGenerator<GenerateContentResponse> {
    // Reset the accumulator for each new stream (exactly like OpenAI generator)
    this.streamingToolCalls.clear();

    // Collect all responses for final logging (like OpenAI)
    const responses: GenerateContentResponse[] = [];

    try {
      for await (const chunk of stream) {
        const response = this.convertFromOpenAIStreamFormat(chunk);
        if (response) {
          responses.push(response);
          yield response;
        }
      }

      const durationMs = Date.now() - startTime;

      // 复用 OpenAI 的 usage 处理逻辑：Get final usage metadata from the last response that has it
      const finalUsageMetadata = responses
        .slice()
        .reverse()
        .find((r) => r.usageMetadata)?.usageMetadata;

      // 统一记录策略：使用与 OpenAI 相同的结构化响应合并逻辑
      // 复用 OpenAI 的合并逻辑来确保一致的记录行为
      const combinedResponse = this.combineStreamResponsesForLogging(responses);
      const responseText =
        combinedResponse.candidates?.[0]?.content?.parts
          ?.filter((part) => 'text' in part && part.text)
          .map((part) => ('text' in part ? part.text : ''))
          .join('') || '';

      // 创建包含完整响应文本的API响应事件
      // 关键修复：不传递tool_calls给ApiResponseEvent，让uiTelemetry.ts通过response中的functionCall parts来处理
      // 这与OpenAI的行为保持一致，确保正确的训练数据格式分离
      const responseEvent = new ApiResponseEvent(
        this.model,
        durationMs,
        `sii-stream-${Date.now()}`, // Generate a prompt ID
        'sii',
        finalUsageMetadata,
        responseText || undefined, // 使用结构化合并后的响应文本
        undefined, // no error
        undefined, // Let uiTelemetry.ts auto-detect internal calls
        // 故意不传递 streamToolCalls - 让 conversationLogger 通过 combineStreamResponsesForLogging 的结果处理工具调用
      );

      logApiResponse(this.config, responseEvent);

      // 注意：不再单独调用 conversationLogger.logTurn，因为 uiTelemetry.ts 中的
      // conversationLogger.addApiCall 已经会记录这个信息，避免重复记录
    } catch (error) {
      const durationMs = Date.now() - startTime;
      console.error('🚨 SII Stream: Error in stream processing:', error);

      // Estimate token usage even when there's an error (like OpenAI)
      let estimatedUsage;
      try {
        const tokenCountResult = await this.countTokens({
          contents: request.contents,
          model: this.model,
        });
        estimatedUsage = {
          promptTokenCount: tokenCountResult.totalTokens,
          candidatesTokenCount: 0, // No completion tokens since request failed
          totalTokenCount: tokenCountResult.totalTokens,
          cachedContentTokenCount: 0,
        };
      } catch {
        // If token counting also fails, provide a minimal estimate
        const contentStr = JSON.stringify(request.contents);
        const estimatedTokens = Math.ceil(contentStr.length / 4);
        estimatedUsage = {
          promptTokenCount: estimatedTokens,
          candidatesTokenCount: 0,
          totalTokenCount: estimatedTokens,
          cachedContentTokenCount: 0,
        };
      }

      // Log API error event for UI telemetry with estimated usage (like OpenAI)
      if (this.config.getTelemetryEnabled()) {
        const errorEvent = new ApiResponseEvent(
          this.model,
          durationMs,
          `sii-stream-${Date.now()}`, // Generate a prompt ID
          'sii',
          estimatedUsage,
          undefined,
          error instanceof Error ? error.message : 'Stream processing error',
        );
        logApiResponse(this.config, errorEvent);
      }

      throw error;
    }
  }

  async countTokens(request?: {
    contents: any;
    model: string;
  }): Promise<CountTokensResponse> {
    // Enhanced token counting to match OpenAI implementation
    if (!request) {
      return { totalTokens: 0 };
    }

    // Use tiktoken for accurate token counting (same as OpenAI generator)
    const content = JSON.stringify(request.contents);
    let totalTokens = 0;

    try {
      const { get_encoding } = await import('tiktoken');
      const encoding = get_encoding('cl100k_base'); // GPT-4 encoding, good estimate for SII
      totalTokens = encoding.encode(content).length;
      encoding.free();
      // console.log(`📊 SII: Token count using tiktoken: ${totalTokens}`);
    } catch (error) {
      console.warn(
        'Failed to load tiktoken, falling back to character approximation:',
        error,
      );
      // Fallback: rough approximation using character count
      totalTokens = Math.ceil(content.length / 4); // Rough estimate: 1 token ≈ 4 characters
      console.log(`📊 SII: Token count fallback estimate: ${totalTokens}`);
    }

    return {
      totalTokens,
    };
  }

  async embedContent(): Promise<EmbedContentResponse> {
    // SII doesn't provide embedding endpoint, throw error
    throw new Error('Embedding is not supported by SII backend');
  }

  // Enhanced streaming error detection - IMPROVED for better fallback decisions
  private isStreamingError(error: any): boolean {
    if (!error) return false;

    const errorMessage = error.message || error.toString() || '';
    const errorStatus = error.status || error.code;

    console.log(`🔍 SII: Analyzing error for streaming fallback:`);
    console.log(`  - Status/Code: ${errorStatus}`);
    console.log(`  - Message: ${errorMessage}`);

    // Detect known streaming-unsupported error patterns
    const streamingErrorPatterns = [
      '__aiter__ method',
      'async for.*requires.*object',
      'coroutine.*__aiter__',
      'streaming.*not.*supported',
      'stream.*error',
      'async.*iterator.*error',
      'expected.*AsyncIterable',
      'stream.*unavailable',
    ];

    // Check error message for streaming-related issues
    const hasStreamingErrorPattern = streamingErrorPatterns.some((pattern) => {
      const matches = new RegExp(pattern, 'i').test(errorMessage);
      if (matches) {
        console.log(`  - Matched streaming error pattern: ${pattern}`);
      }
      return matches;
    });

    // 500 errors often indicate server-side streaming issues
    // 501 "Not Implemented" might indicate streaming not supported
    const isServerError = errorStatus === 500 || errorStatus === 501;
    if (isServerError) {
      console.log(
        `  - Server error detected (${errorStatus}), likely streaming issue`,
      );
    }

    // Check for specific SII streaming errors
    const isSiiStreamingError =
      errorMessage.includes('stream') &&
      (errorMessage.includes('not supported') ||
        errorMessage.includes('unavailable') ||
        errorMessage.includes('disabled'));
    if (isSiiStreamingError) {
      console.log(`  - SII-specific streaming error detected`);
    }

    const result =
      hasStreamingErrorPattern || isServerError || isSiiStreamingError;
    console.log(`  - Is streaming error: ${result}`);

    return result;
  }

  private shouldRetryWithNonStreaming(): boolean {
    // 如果已知流式不支持，直接返回true
    if (this.streamingSupported === false) {
      return true;
    }

    // 如果重试次数未超过限制，允许重试
    return this.streamRetryCount < this.maxStreamRetries;
  }

  private logStreamingFallback(error: any, willRetry: boolean): void {
    const errorMessage = error.message || error.toString() || 'Unknown error';
    const errorStatus = error.status || error.code;

    console.log(`🔄 SII: Streaming fallback decision:`);
    console.log(`  - Error: ${errorMessage}`);
    console.log(`  - Status: ${errorStatus}`);
    console.log(`  - Will retry with non-streaming: ${willRetry}`);
    console.log(`  - Current retry count: ${this.streamRetryCount}`);
    console.log(`  - Max retries: ${this.maxStreamRetries}`);
    console.log(`  - Streaming supported status: ${this.streamingSupported}`);

    if (willRetry) {
      console.log(`🔄 SII: Initiating fallback to non-streaming mode`);
      this.notificationHandler.showStreamingFallback(errorMessage);
    } else {
      console.log(`🚨 SII: Not retrying - throwing original streaming error`);
      this.notificationHandler.showError('流式请求失败', errorMessage);
    }

    // Store error for debugging
    this.lastStreamError = errorMessage;
  }

  private async *convertNonStreamingToStreaming(
    response: GenerateContentResponse,
  ): AsyncGenerator<GenerateContentResponse> {
    // 将非流式响应转换为流式格式，以保持接口一致性
    const content = response.candidates?.[0]?.content?.parts?.[0]?.text || '';

    if (!content) {
      yield response;
      return;
    }

    // 将内容分块发送，模拟流式响应
    const chunkSize = 50; // 每次发送50个字符
    const chunks = [];

    for (let i = 0; i < content.length; i += chunkSize) {
      chunks.push(content.slice(i, i + chunkSize));
    }

    // 发送分块响应
    for (let i = 0; i < chunks.length; i++) {
      const isLast = i === chunks.length - 1;

      const chunkResponse: GenerateContentResponse = {
        candidates: [
          {
            content: {
              parts: [{ text: chunks[i] }],
              role: 'model',
            },
            finishReason: isLast
              ? response.candidates?.[0]?.finishReason
              : undefined,
            index: 0,
          },
        ],
        usageMetadata: isLast ? response.usageMetadata : undefined,
        text: chunks[i],
        data: response.data,
        functionCalls: response.functionCalls,
        executableCode: response.executableCode,
        codeExecutionResult: response.codeExecutionResult,
      };

      yield chunkResponse;

      // 添加小延迟以模拟真实的流式体验
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }

  // Helper methods (fully adapted from OpenAI ContentGenerator)
  private convertToOpenAIFormat(
    request: GenerateContentParameters,
  ): OpenAI.Chat.ChatCompletionMessageParam[] {
    const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [];

    // Debug: Log the entire request.config structure
    console.log('🔍 SII: Request config structure:');
    console.log(`  - config exists: ${!!request.config}`);
    console.log(
      `  - systemInstruction exists: ${!!request.config?.systemInstruction}`,
    );
    console.log(
      `  - systemInstruction type: ${typeof request.config?.systemInstruction}`,
    );

    if (request.config?.systemInstruction) {
      console.log(
        `  - systemInstruction content: ${JSON.stringify(request.config.systemInstruction).substring(0, 200)}...`,
      );
    }

    // Handle system instruction from config (EXACTLY like OpenAI)
    if (request.config?.systemInstruction) {
      const systemInstruction = request.config.systemInstruction;
      let systemText = '';

      if (Array.isArray(systemInstruction)) {
        systemText = systemInstruction
          .map((content) => {
            if (typeof content === 'string') return content;
            if ('parts' in content) {
              const contentObj = content as Content;
              return (
                contentObj.parts
                  ?.map((p: Part) =>
                    typeof p === 'string' ? p : 'text' in p ? p.text : '',
                  )
                  .join('\n') || ''
              );
            }
            return '';
          })
          .join('\n');
      } else if (typeof systemInstruction === 'string') {
        systemText = systemInstruction;
      } else if (
        typeof systemInstruction === 'object' &&
        'parts' in systemInstruction
      ) {
        const systemContent = systemInstruction as Content;
        systemText =
          systemContent.parts
            ?.map((p: Part) =>
              typeof p === 'string' ? p : 'text' in p ? p.text : '',
            )
            .join('\n') || '';
      }

      if (systemText) {
        console.log(
          `🤖 SII: Adding system prompt (${systemText.length} chars)`,
        );

        messages.push({
          role: 'system' as const,
          content: systemText,
        });
      } else {
        console.log(
          '⚠️ SII: systemInstruction processed but resulted in empty content',
        );
      }
    } else {
      console.log(
        '⚠️ SII: No valid system instruction found in request.config',
      );
      console.log('⚠️ SII: This may cause identity recognition issues');
    }

    // Handle contents (EXACTLY like OpenAI with proper tool call handling)
    const contentsLength = Array.isArray(request.contents)
      ? request.contents.length
      : 0;
    console.log(`🔍 SII: Processing ${contentsLength} conversation contents`);

    if (Array.isArray(request.contents)) {
      for (const content of request.contents) {
        if (typeof content === 'string') {
          messages.push({ role: 'user' as const, content });
        } else if ('role' in content && 'parts' in content) {
          // Check if this content has function calls or responses
          const functionCalls: FunctionCall[] = [];
          const functionResponses: FunctionResponse[] = [];
          const textParts: string[] = [];

          for (const part of content.parts || []) {
            if (typeof part === 'string') {
              textParts.push(part);
            } else if ('text' in part && part.text) {
              textParts.push(part.text);
            } else if ('functionCall' in part && part.functionCall) {
              functionCalls.push(part.functionCall);
            } else if ('functionResponse' in part && part.functionResponse) {
              functionResponses.push(part.functionResponse);
            }
          }

          // Handle function responses (tool results) - CRITICAL MISSING FEATURE
          if (functionResponses.length > 0) {
            for (const funcResponse of functionResponses) {
              messages.push({
                role: 'tool' as const,
                tool_call_id: funcResponse.id || '',
                content:
                  typeof funcResponse.response === 'string'
                    ? funcResponse.response
                    : JSON.stringify(funcResponse.response),
              });
              console.log(
                `[OK] SII: Added tool response for ${funcResponse.id}`,
              );
            }
          }
          // Handle model messages with function calls
          else if (content.role === 'model' && functionCalls.length > 0) {
            const toolCalls = functionCalls.map((fc, index) => ({
              id: fc.id || `call_${Date.now()}_${index}`,
              type: 'function' as const,
              function: {
                name: fc.name || 'unknown_function',
                arguments: JSON.stringify(fc.args || {}),
              },
            }));

            messages.push({
              role: 'assistant' as const,
              content: textParts.join('\n') || null,
              tool_calls: toolCalls,
            });
            console.log(
              `[OK] SII: Added assistant message with ${toolCalls.length} tool calls`,
            );
          }
          // Handle regular text messages
          else {
            const role =
              content.role === 'model'
                ? ('assistant' as const)
                : ('user' as const);
            const text = textParts.join('\n');
            if (text) {
              messages.push({ role, content: text });
              console.log(
                `[OK] SII: Added ${role} message (${text.length} chars)`,
              );
            } else {
              console.log(`⚠️ SII: Skipped empty text content`);
            }
          }
        }
      }
    } else if (request.contents) {
      if (typeof request.contents === 'string') {
        messages.push({ role: 'user' as const, content: request.contents });
      } else if ('role' in request.contents && 'parts' in request.contents) {
        const content = request.contents;
        const role =
          content.role === 'model' ? ('assistant' as const) : ('user' as const);
        const text =
          content.parts
            ?.map((p: Part) =>
              typeof p === 'string' ? p : 'text' in p ? p.text : '',
            )
            .join('\n') || '';
        messages.push({ role, content: text });
      }
    }

    // Clean up orphaned tool calls and merge consecutive assistant messages (MISSING CRITICAL FEATURES)
    const cleanedMessages = this.cleanOrphanedToolCalls(messages);
    const finalMessages =
      this.mergeConsecutiveAssistantMessages(cleanedMessages);

    // console.log(
    //   `📝 SII: Converted ${finalMessages.length} messages for API call`,
    // );
    if (finalMessages.length > 0) {
      // console.log(
      //   `📝 SII: First message role: ${finalMessages[0].role}, content length: ${finalMessages[0].content?.length || 0}`,
      // );
      if (finalMessages.length > 1) {
        // console.log(
        //   `📝 SII: Last message role: ${finalMessages[finalMessages.length - 1].role}`,
        // );
      }
    }

    return finalMessages;
  }

  /**
   * Build sampling parameters with clear priority (EXACTLY like OpenAI):
   * 1. Config-level sampling parameters (highest priority)
   * 2. Request-level parameters (medium priority)
   * 3. Default values (lowest priority)
   */
  private buildSamplingParameters(
    request: GenerateContentParameters,
  ): Record<string, unknown> {
    const configSamplingParams =
      this.config.getContentGeneratorConfig()?.samplingParams;

    const params = {
      // Temperature: config > request > default
      temperature:
        configSamplingParams?.temperature !== undefined
          ? configSamplingParams.temperature
          : request.config?.temperature !== undefined
            ? request.config.temperature
            : 0.0,

      // Max tokens: config > request > undefined
      ...(configSamplingParams?.max_tokens !== undefined
        ? { max_tokens: configSamplingParams.max_tokens }
        : request.config?.maxOutputTokens !== undefined
          ? { max_tokens: request.config.maxOutputTokens }
          : {}),

      // Top-p: config > request > default
      top_p:
        configSamplingParams?.top_p !== undefined
          ? configSamplingParams.top_p
          : request.config?.topP !== undefined
            ? request.config.topP
            : 1.0,

      // Top-k: config only (not available in request)
      ...(configSamplingParams?.top_k !== undefined
        ? { top_k: configSamplingParams.top_k }
        : {}),

      // Repetition penalty: config only
      ...(configSamplingParams?.repetition_penalty !== undefined
        ? { repetition_penalty: configSamplingParams.repetition_penalty }
        : {}),

      // Presence penalty: config only
      ...(configSamplingParams?.presence_penalty !== undefined
        ? { presence_penalty: configSamplingParams.presence_penalty }
        : {}),

      // Frequency penalty: config only
      ...(configSamplingParams?.frequency_penalty !== undefined
        ? { frequency_penalty: configSamplingParams.frequency_penalty }
        : {}),
    };

    // console.log(
    //   `🌡️ SII: Sampling params - temp: ${params.temperature}, max_tokens: ${params.max_tokens || 'default'}, top_p: ${params.top_p}`,
    // );
    return params;
  }

  private async convertGeminiToolsToOpenAI(geminiTools: any[]): Promise<any[]> {
    // Convert Gemini tools format to OpenAI tools format
    const openAITools: any[] = [];

    for (const tool of geminiTools) {
      let actualTool: any;

      // Handle CallableTool vs Tool
      if ('tool' in tool) {
        // This is a CallableTool
        actualTool = await (tool as any).tool();
      } else {
        // This is already a Tool
        actualTool = tool;
      }

      if (actualTool.functionDeclarations) {
        for (const func of actualTool.functionDeclarations) {
          if (func.name && func.description) {
            openAITools.push({
              type: 'function',
              function: {
                name: func.name,
                description: func.description,
                parameters: this.convertGeminiParametersToOpenAI(
                  (func.parameters || {}) as Record<string, unknown>,
                ),
              },
            });
          }
        }
      }
    }

    // console.log(`🔧 SII: Converted ${openAITools.length} tools for API call`);
    return openAITools;
  }

  private convertGeminiParametersToOpenAI(
    parameters: Record<string, unknown>,
  ): Record<string, unknown> | undefined {
    if (!parameters || typeof parameters !== 'object') {
      return parameters;
    }

    const converted = JSON.parse(JSON.stringify(parameters));

    const convertTypes = (obj: unknown): unknown => {
      if (typeof obj !== 'object' || obj === null) {
        return obj;
      }

      if (Array.isArray(obj)) {
        return obj.map(convertTypes);
      }

      const result: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(obj)) {
        if (key === 'type' && typeof value === 'string') {
          // Convert Gemini types to OpenAI JSON Schema types
          const lowerValue = value.toLowerCase();
          if (lowerValue === 'integer') {
            result[key] = 'integer';
          } else if (lowerValue === 'number') {
            result[key] = 'number';
          } else {
            result[key] = lowerValue;
          }
        } else if (
          key === 'minimum' ||
          key === 'maximum' ||
          key === 'multipleOf'
        ) {
          // Ensure numeric constraints are actual numbers, not strings
          if (typeof value === 'string' && !isNaN(Number(value))) {
            result[key] = Number(value);
          } else {
            result[key] = value;
          }
        } else if (
          key === 'minLength' ||
          key === 'maxLength' ||
          key === 'minItems' ||
          key === 'maxItems'
        ) {
          // Ensure length constraints are integers, not strings
          if (typeof value === 'string' && !isNaN(Number(value))) {
            result[key] = parseInt(value, 10);
          } else {
            result[key] = value;
          }
        } else if (typeof value === 'object') {
          result[key] = convertTypes(value);
        } else {
          result[key] = value;
        }
      }
      return result;
    };

    return convertTypes(converted) as Record<string, unknown> | undefined;
  }

  private convertFromOpenAIFormat(completion: any): GenerateContentResponse {
    const choice = completion.choices?.[0];
    if (!choice) {
      throw new Error('No response from SII API');
    }

    // Use the same structure as OpenAI content generator
    const response = new GenerateContentResponse();
    const parts: Part[] = [];

    // Handle text content
    if (choice.message?.content) {
      parts.push({ text: choice.message.content });
    }

    // Handle tool calls - CRITICAL FIX for tool functionality
    if (choice.message?.tool_calls) {
      // console.log(
      //   `🔧 SII: Processing ${choice.message.tool_calls.length} tool calls from API response`,
      // );

      for (const toolCall of choice.message.tool_calls) {
        if (toolCall.function) {
          let args: Record<string, unknown> = {};
          if (toolCall.function.arguments) {
            try {
              args = JSON.parse(toolCall.function.arguments);
              // console.log(
              //   `🔧 SII: Tool call - ${toolCall.function.name} with args:`,
              //   Object.keys(args),
              // );
            } catch (error) {
              console.error(
                '🚨 SII: Failed to parse function arguments:',
                error,
              );
              args = {};
            }
          }

          // Add function call to parts (for Gemini format compatibility)
          parts.push({
            functionCall: {
              id: toolCall.id,
              name: toolCall.function.name,
              args,
            },
          });
        }
      }
    }

    // Set response ID and creation time like OpenAI generator
    response.responseId = completion.id;
    response.createTime = completion.created
      ? completion.created.toString()
      : new Date().getTime().toString();

    // Build candidates array like OpenAI generator
    response.candidates = [
      {
        content: {
          parts,
          role: 'model' as const,
        },
        finishReason: this.mapFinishReason(choice.finish_reason || 'stop'),
        index: 0,
        safetyRatings: [],
      },
    ];

    // Set model version and prompt feedback
    response.modelVersion = this.model;
    response.promptFeedback = { safetyRatings: [] };

    // Add usage metadata if available (exactly like OpenAI generator)
    if (completion.usage) {
      const usage = completion.usage;
      const promptTokens = usage.prompt_tokens || 0;
      const completionTokens = usage.completion_tokens || 0;
      const totalTokens = usage.total_tokens || 0;
      const cachedTokens = usage.prompt_tokens_details?.cached_tokens || 0;

      // If we only have total tokens but no breakdown, estimate the split
      // Typically input is ~70% and output is ~30% for most conversations
      let finalPromptTokens = promptTokens;
      let finalCompletionTokens = completionTokens;

      if (totalTokens > 0 && promptTokens === 0 && completionTokens === 0) {
        // Estimate: assume 70% input, 30% output
        finalPromptTokens = Math.round(totalTokens * 0.7);
        finalCompletionTokens = Math.round(totalTokens * 0.3);
      }

      response.usageMetadata = {
        promptTokenCount: finalPromptTokens,
        candidatesTokenCount: finalCompletionTokens,
        totalTokenCount: totalTokens,
        cachedContentTokenCount: cachedTokens,
      };

      console.log(
        `SII Non-stream: Usage metadata set - prompt: ${finalPromptTokens}, completion: ${finalCompletionTokens}, total: ${totalTokens}`,
      );
    } else {
      console.log('SII Non-stream: No usage data in completion response');
    }

    // Note: text property is computed from parts, not set directly like OpenAI generator

    // console.log(
    //   `🔧 SII: Converted response - ${parts.length} parts, responseId: ${response.responseId}`,
    // );
    return response;
  }

  /**
   * Convert OpenAI streaming chunk to Gemini format - ENHANCED to match OpenAI exactly
   * Includes proper tool call handling, usage metadata, and error prevention
   */
  private convertFromOpenAIStreamFormat(
    chunk: any,
  ): GenerateContentResponse | null {
    const choice = chunk.choices?.[0];
    if (!choice) {
      // Some chunks might not have choices (like usage-only chunks), that's normal
      return null;
    }

    // Use the same structure as OpenAI content generator
    const response = new GenerateContentResponse();
    const parts: Part[] = [];

    // Handle text content
    if (choice.delta?.content) {
      parts.push({ text: choice.delta.content });
    }

    // Handle tool calls - only accumulate during streaming, emit when complete (exactly like OpenAI generator)
    if (choice.delta?.tool_calls) {
      for (const toolCall of choice.delta.tool_calls) {
        const index = toolCall.index ?? 0;

        // Get or create the tool call accumulator for this index
        let accumulatedCall = this.streamingToolCalls.get(index);
        if (!accumulatedCall) {
          accumulatedCall = { arguments: '' };
          this.streamingToolCalls.set(index, accumulatedCall);
        }

        // Update accumulated data
        if (toolCall.id) {
          accumulatedCall.id = toolCall.id;
        }
        if (toolCall.function?.name) {
          accumulatedCall.name = toolCall.function.name;
        }
        if (toolCall.function?.arguments) {
          accumulatedCall.arguments += toolCall.function.arguments;
        }
      }
    }

    // Only emit function calls when streaming is complete (finish_reason is present)
    // This matches OpenAI's behavior exactly
    if (choice.finish_reason) {
      for (const [, accumulatedCall] of this.streamingToolCalls) {
        // Enhanced validation to prevent undefined_tool_name
        if (
          accumulatedCall.name &&
          typeof accumulatedCall.name === 'string' &&
          accumulatedCall.name.trim()
        ) {
          let args: Record<string, unknown> = {};
          if (accumulatedCall.arguments) {
            try {
              args = JSON.parse(accumulatedCall.arguments);
              console.log(
                `🔧 SII Stream: Final tool call - ${accumulatedCall.name} with args:`,
                Object.keys(args),
              );
            } catch (error) {
              console.error(
                `🚨 SII Stream: Failed to parse tool arguments for ${accumulatedCall.name}:`,
                error,
              );
              console.error(
                `🚨 SII Stream: Raw arguments:`,
                accumulatedCall.arguments,
              );
              args = {};
            }
          }

          // Generate stable ID if missing
          const toolId = accumulatedCall.id || `sii_stream_tool_${Date.now()}`;

          parts.push({
            functionCall: {
              id: toolId,
              name: accumulatedCall.name,
              args,
            },
          });

          // Store completed tool call for training format logging
          this.completedStreamToolCalls.push({
            id: toolId,
            type: 'function',
            function: {
              name: accumulatedCall.name,
              arguments: accumulatedCall.arguments || '{}',
            },
          });

          console.log(
            `[OK] SII Stream: Successfully processed tool call: ${accumulatedCall.name} (${toolId})`,
          );
        } else {
          console.error(
            '🚨 SII Stream: Skipped tool call with invalid/missing name:',
            accumulatedCall,
          );
        }
      }
      // Clear all accumulated tool calls
      this.streamingToolCalls.clear();
    }

    // Build candidates array exactly like OpenAI generator
    response.candidates = [
      {
        content: {
          parts,
          role: 'model' as const,
        },
        finishReason: choice.finish_reason
          ? this.mapFinishReason(choice.finish_reason)
          : FinishReason.FINISH_REASON_UNSPECIFIED,
        index: 0,
        safetyRatings: [],
      },
    ];

    // Set response metadata like OpenAI
    response.responseId = chunk.id || `sii_stream_${Date.now()}`;
    response.createTime = chunk.created
      ? chunk.created.toString()
      : new Date().getTime().toString();
    response.modelVersion = this.model;
    response.promptFeedback = { safetyRatings: [] };

    // 复用 OpenAI 的 usage 处理逻辑：Add usage metadata if available in the chunk
    if (chunk.usage) {
      const usage = chunk.usage as OpenAIUsage;

      const promptTokens = usage.prompt_tokens || 0;
      const completionTokens = usage.completion_tokens || 0;
      const totalTokens = usage.total_tokens || 0;
      const cachedTokens = usage.prompt_tokens_details?.cached_tokens || 0;

      // If we only have total tokens but no breakdown, estimate the split
      // Typically input is ~70% and output is ~30% for most conversations
      let finalPromptTokens = promptTokens;
      let finalCompletionTokens = completionTokens;

      if (totalTokens > 0 && promptTokens === 0 && completionTokens === 0) {
        // Estimate: assume 70% input, 30% output
        finalPromptTokens = Math.round(totalTokens * 0.7);
        finalCompletionTokens = Math.round(totalTokens * 0.3);
      }

      response.usageMetadata = {
        promptTokenCount: finalPromptTokens,
        candidatesTokenCount: finalCompletionTokens,
        totalTokenCount: totalTokens,
        cachedContentTokenCount: cachedTokens,
      };
    }

    return response;
  }

  private mapFinishReason(reason: string): FinishReason {
    switch (reason) {
      case 'stop':
        return FinishReason.STOP;
      case 'length':
        return FinishReason.MAX_TOKENS;
      case 'content_filter':
        return FinishReason.SAFETY;
      case 'tool_calls':
        return FinishReason.STOP;
      // 增加更多SII特定的finish_reason映射
      case 'model_length':
      case 'max_tokens':
        return FinishReason.MAX_TOKENS;
      case 'content_policy':
      case 'safety_filter':
        return FinishReason.SAFETY;
      case 'function_call':
      case 'tool_call':
        return FinishReason.STOP;
      case 'error':
      case 'failed':
      case 'timeout': {
        // Try to provide richer diagnostic information to aid debugging
        let parsed: unknown | null = null;
        try {
          // Some providers may return structured JSON in the reason string
          parsed = JSON.parse(reason);
        } catch (_e) {
          parsed = null;
        }

        // Try to extract an HTTP-like numeric code or named code tokens
        const codeMatch = typeof reason === 'string' ? reason.match(/\b(\d{3})\b/) : null;
        const namedCodeMatch = typeof reason === 'string' ? reason.match(/code[:= ]?([A-Za-z0-9_\-]+)/i) : null;
        const extractedCode = codeMatch ? codeMatch[1] : namedCodeMatch ? namedCodeMatch[1] : undefined;

        // Heuristics to guess whether this is a vendor/server/network issue
        const vendorHints: string[] = [];
        if (typeof reason === 'string') {
          const lower = reason.toLowerCase();
          if (/openai|gpt|chatgpt/.test(lower)) vendorHints.push('OpenAI-like provider');
          if (/sii|engineer|opensii|hk\.opensii/.test(lower)) vendorHints.push('SII backend');
          if (/rate[_ -]?limit|quota/.test(lower)) vendorHints.push('rate/quotas (throttling)');
          if (/internal|server|500|501|502|503|504/.test(lower)) vendorHints.push('server-side/internal error');
          if (/timeout|timed out|etimedout|esockettimedout|deadline exceeded/.test(lower)) vendorHints.push('network/timeout');
          if (/auth|unauthorized|401|403/.test(lower)) vendorHints.push('authentication/permission');
        }

        console.warn(
          `SII: Unmapped finish reason '${reason}', treating as OTHER. Diagnostics: extractedCode=${extractedCode || 'n/a'}, vendorHints=${JSON.stringify(
            vendorHints,
          )}, parsed=${parsed ? 'yes' : 'no'}`,
        );

        // If parsed JSON contains common fields, log them separately for convenience
        if (parsed && typeof parsed === 'object') {
          try {
            console.debug('SII: Parsed finish-reason payload:', JSON.stringify(parsed));
          } catch (_e) {
            console.debug('SII: Parsed finish-reason payload (non-serializable)');
          }
        }

        return FinishReason.OTHER;
      }
      default: {
        // For any completely unknown finish reason, attempt similar diagnostics
        let parsed: unknown | null = null;
        try {
          parsed = JSON.parse(reason);
        } catch (_e) {
          parsed = null;
        }

        const codeMatch = typeof reason === 'string' ? reason.match(/\b(\d{3})\b/) : null;
        const namedCodeMatch = typeof reason === 'string' ? reason.match(/code[:= ]?([A-Za-z0-9_\-]+)/i) : null;
        const extractedCode = codeMatch ? codeMatch[1] : namedCodeMatch ? namedCodeMatch[1] : undefined;

        const vendorHints: string[] = [];
        if (typeof reason === 'string') {
          const lower = reason.toLowerCase();
          if (/openai|gpt|chatgpt/.test(lower)) vendorHints.push('OpenAI-like provider');
          if (/sii|engineer|opensii|hk\.opensii/.test(lower)) vendorHints.push('SII backend');
          if (/rate[_ -]?limit|quota/.test(lower)) vendorHints.push('rate/quotas (throttling)');
          if (/internal|server|500|501|502|503|504/.test(lower)) vendorHints.push('server-side/internal error');
          if (/timeout|timed out|etimedout|esockettimedout|deadline exceeded/.test(lower)) vendorHints.push('network/timeout');
          if (/auth|unauthorized|401|403/.test(lower)) vendorHints.push('authentication/permission');
        }

        console.warn(
          `SII: Unknown finish reason '${reason}', treating as OTHER. Diagnostics: extractedCode=${extractedCode || 'n/a'}, vendorHints=${JSON.stringify(
            vendorHints,
          )}, parsed=${parsed ? 'yes' : 'no'}`,
        );

        if (parsed && typeof parsed === 'object') {
          try {
            console.debug('SII: Parsed finish-reason payload:', JSON.stringify(parsed));
          } catch (_e) {
            console.debug('SII: Parsed finish-reason payload (non-serializable)');
          }
        }

        return FinishReason.OTHER;
      }
    }
  }
  /**
   * Helper method to log detailed request information consistently
   * Used by both streaming and non-streaming requests
   */
  private logRequestDetails(
    createParams: any,
    isStreaming: boolean = false,
  ): void {
    const prefix = isStreaming ? 'Stream' : 'API';

    // Log detailed message information - CRITICAL FOR CONTEXT PRESERVATION
    createParams.messages?.forEach((msg: any, index: number) => {

      if (msg.role === 'system') {
        const content =
          typeof msg.content === 'string'
            ? msg.content
            : JSON.stringify(msg.content);

        // Validate system message is not empty
        if (!content || content.trim().length === 0) {
          console.error(
            `🚨 SII ${prefix}: EMPTY SYSTEM MESSAGE - This will cause identity loss!`,
          );
        }
      } else if (msg.role === 'user') {
        console.log(
          `👤 SII ${prefix}: User message: "${typeof msg.content === 'string' ? msg.content.substring(0, 200) : JSON.stringify(msg.content).substring(0, 200)}..."`,
        );
      } else if (msg.role === 'assistant') {
        const content =
          typeof msg.content === 'string'
            ? msg.content
            : JSON.stringify(msg.content);

        if (msg.tool_calls) {
          console.log(
            `🔧 SII ${prefix}: Assistant has ${msg.tool_calls.length} tool calls`,
          );
          msg.tool_calls.forEach((tc: any, tcIndex: number) => {
            console.log(
              `  Tool call ${tcIndex + 1}: ${tc.function?.name || 'UNNAMED'} (${tc.id || 'NO_ID'})`,
            );
          });
        }
      } else if (msg.role === 'tool') {
        console.log(
          `🔧 SII ${prefix}: Tool response for call_id: ${msg.tool_call_id}, length: ${msg.content?.length || 0}`,
        );
      }
    });

    // Log tool information - CRITICAL FOR TOOL CALLING RELIABILITY
    if (createParams.tools && createParams.tools.length > 0) {

      createParams.tools.forEach((tool: any, index: number) => {
        const name = tool.function?.name || 'UNNAMED_TOOL';
        const desc = tool.function?.description || 'No description';

        // Validate tool structure to prevent undefined_tool_name
        if (!tool.function?.name) {
          console.error(
            `🚨 SII ${prefix}: Tool ${index + 1} has no name - this will cause undefined_tool_name error!`,
          );
        }
        if (!tool.function?.description) {
          console.warn(
            `⚠️ SII ${prefix}: Tool ${index + 1} (${name}) has no description`,
          );
        }
      });
    } else {
      console.log(`🔧 SII ${prefix}: No tools in this request`);
    }
  }

  /**
   * Clean up orphaned tool calls from message history to prevent OpenAI API errors
   */
  private cleanOrphanedToolCalls(
    messages: OpenAI.Chat.ChatCompletionMessageParam[],
  ): OpenAI.Chat.ChatCompletionMessageParam[] {
    const cleaned: OpenAI.Chat.ChatCompletionMessageParam[] = [];
    const toolCallIds = new Set<string>();
    const toolResponseIds = new Set<string>();

    // First pass: collect all tool call IDs and tool response IDs
    for (const message of messages) {
      if (
        message.role === 'assistant' &&
        'tool_calls' in message &&
        message.tool_calls
      ) {
        for (const toolCall of message.tool_calls) {
          if (toolCall.id) {
            toolCallIds.add(toolCall.id);
          }
        }
      } else if (
        message.role === 'tool' &&
        'tool_call_id' in message &&
        message.tool_call_id
      ) {
        toolResponseIds.add(message.tool_call_id);
      }
    }

    // Second pass: filter out orphaned messages
    for (const message of messages) {
      if (
        message.role === 'assistant' &&
        'tool_calls' in message &&
        message.tool_calls
      ) {
        // Filter out tool calls that don't have corresponding responses
        const validToolCalls = message.tool_calls.filter(
          (toolCall) => toolCall.id && toolResponseIds.has(toolCall.id),
        );

        if (validToolCalls.length > 0) {
          // Keep the message but only with valid tool calls
          const cleanedMessage = { ...message };
          (
            cleanedMessage as OpenAI.Chat.ChatCompletionMessageParam & {
              tool_calls?: OpenAI.Chat.ChatCompletionMessageToolCall[];
            }
          ).tool_calls = validToolCalls;
          cleaned.push(cleanedMessage);
        } else if (
          typeof message.content === 'string' &&
          message.content.trim()
        ) {
          // Keep the message if it has text content, but remove tool calls
          const cleanedMessage = { ...message };
          delete (
            cleanedMessage as OpenAI.Chat.ChatCompletionMessageParam & {
              tool_calls?: OpenAI.Chat.ChatCompletionMessageToolCall[];
            }
          ).tool_calls;
          cleaned.push(cleanedMessage);
        }
        // If no valid tool calls and no content, skip the message entirely
      } else if (
        message.role === 'tool' &&
        'tool_call_id' in message &&
        message.tool_call_id
      ) {
        // Only keep tool responses that have corresponding tool calls
        if (toolCallIds.has(message.tool_call_id)) {
          cleaned.push(message);
        }
      } else {
        // Keep all other messages as-is
        cleaned.push(message);
      }
    }

    // Final validation: ensure every assistant message with tool_calls has corresponding tool responses
    const finalCleaned: OpenAI.Chat.ChatCompletionMessageParam[] = [];
    const finalToolCallIds = new Set<string>();

    // Collect all remaining tool call IDs
    for (const message of cleaned) {
      if (
        message.role === 'assistant' &&
        'tool_calls' in message &&
        message.tool_calls
      ) {
        for (const toolCall of message.tool_calls) {
          if (toolCall.id) {
            finalToolCallIds.add(toolCall.id);
          }
        }
      }
    }

    // Verify all tool calls have responses
    const finalToolResponseIds = new Set<string>();
    for (const message of cleaned) {
      if (
        message.role === 'tool' &&
        'tool_call_id' in message &&
        message.tool_call_id
      ) {
        finalToolResponseIds.add(message.tool_call_id);
      }
    }

    // Remove any remaining orphaned tool calls
    for (const message of cleaned) {
      if (
        message.role === 'assistant' &&
        'tool_calls' in message &&
        message.tool_calls
      ) {
        const finalValidToolCalls = message.tool_calls.filter(
          (toolCall) => toolCall.id && finalToolResponseIds.has(toolCall.id),
        );

        if (finalValidToolCalls.length > 0) {
          const cleanedMessage = { ...message };
          (
            cleanedMessage as OpenAI.Chat.ChatCompletionMessageParam & {
              tool_calls?: OpenAI.Chat.ChatCompletionMessageToolCall[];
            }
          ).tool_calls = finalValidToolCalls;
          finalCleaned.push(cleanedMessage);
        } else if (
          typeof message.content === 'string' &&
          message.content.trim()
        ) {
          const cleanedMessage = { ...message };
          delete (
            cleanedMessage as OpenAI.Chat.ChatCompletionMessageParam & {
              tool_calls?: OpenAI.Chat.ChatCompletionMessageToolCall[];
            }
          ).tool_calls;
          finalCleaned.push(cleanedMessage);
        }
      } else {
        finalCleaned.push(message);
      }
    }

    return finalCleaned;
  }

  /**
   * Merge consecutive assistant messages to combine split text and tool calls
   */
  private mergeConsecutiveAssistantMessages(
    messages: OpenAI.Chat.ChatCompletionMessageParam[],
  ): OpenAI.Chat.ChatCompletionMessageParam[] {
    const merged: OpenAI.Chat.ChatCompletionMessageParam[] = [];

    for (const message of messages) {
      if (message.role === 'assistant' && merged.length > 0) {
        const lastMessage = merged[merged.length - 1];

        // If the last message is also an assistant message, merge them
        if (lastMessage.role === 'assistant') {
          // Combine content
          const combinedContent = [
            typeof lastMessage.content === 'string' ? lastMessage.content : '',
            typeof message.content === 'string' ? message.content : '',
          ]
            .filter(Boolean)
            .join('');

          // Combine tool calls
          const lastToolCalls =
            'tool_calls' in lastMessage ? lastMessage.tool_calls || [] : [];
          const currentToolCalls =
            'tool_calls' in message ? message.tool_calls || [] : [];
          const combinedToolCalls = [...lastToolCalls, ...currentToolCalls];

          // Update the last message with combined data
          (
            lastMessage as OpenAI.Chat.ChatCompletionMessageParam & {
              content: string | null;
              tool_calls?: OpenAI.Chat.ChatCompletionMessageToolCall[];
            }
          ).content = combinedContent || null;
          if (combinedToolCalls.length > 0) {
            (
              lastMessage as OpenAI.Chat.ChatCompletionMessageParam & {
                content: string | null;
                tool_calls?: OpenAI.Chat.ChatCompletionMessageToolCall[];
              }
            ).tool_calls = combinedToolCalls;
          }

          continue; // Skip adding the current message since it's been merged
        }
      }

      // Add the message as-is if no merging is needed
      merged.push(message);
    }

    return merged;
  }

  /**
   * Check if an error is a timeout error
   */
  private isTimeoutError(error: unknown): boolean {
    if (!error) return false;

    const errorMessage =
      error instanceof Error
        ? error.message.toLowerCase()
        : String(error).toLowerCase();
    const errorCode = (error as any)?.code;
    const errorType = (error as any)?.type;

    // Check for common timeout indicators
    return (
      errorMessage.includes('timeout') ||
      errorMessage.includes('timed out') ||
      errorMessage.includes('connection timeout') ||
      errorMessage.includes('request timeout') ||
      errorMessage.includes('read timeout') ||
      errorMessage.includes('etimedout') ||
      errorMessage.includes('esockettimedout') ||
      errorCode === 'ETIMEDOUT' ||
      errorCode === 'ESOCKETTIMEDOUT' ||
      errorType === 'timeout' ||
      // OpenAI specific timeout indicators
      errorMessage.includes('request timed out') ||
      errorMessage.includes('deadline exceeded')
    );
  }

  /**
   * Convert Gemini request format to OpenAI chat completion format for logging
   */
  private async convertGeminiRequestToOpenAI(
    request: GenerateContentParameters,
  ): Promise<OpenAIRequestFormat> {
    const messages: OpenAIMessage[] = [];

    // Handle system instruction (same logic as main convertToOpenAIFormat)
    if (request.config?.systemInstruction) {
      const systemInstruction = request.config.systemInstruction;
      let systemText = '';

      if (Array.isArray(systemInstruction)) {
        systemText = systemInstruction
          .map((content) => {
            if (typeof content === 'string') return content;
            if ('parts' in content) {
              const contentObj = content as Content;
              return (
                contentObj.parts
                  ?.map((p: Part) =>
                    typeof p === 'string' ? p : 'text' in p ? p.text : '',
                  )
                  .join('\n') || ''
              );
            }
            return '';
          })
          .join('\n');
      } else if (typeof systemInstruction === 'string') {
        systemText = systemInstruction;
      } else if (
        typeof systemInstruction === 'object' &&
        'parts' in systemInstruction
      ) {
        const systemContent = systemInstruction as Content;
        systemText =
          systemContent.parts
            ?.map((p: Part) =>
              typeof p === 'string' ? p : 'text' in p ? p.text : '',
            )
            .join('\n') || '';
      }

      if (systemText) {
        messages.push({
          role: 'system',
          content: systemText,
        });
      }
    }

    // Handle contents (same logic as main convertToOpenAIFormat)
    if (Array.isArray(request.contents)) {
      for (const content of request.contents) {
        if (typeof content === 'string') {
          messages.push({ role: 'user', content });
        } else if ('role' in content && 'parts' in content) {
          const functionCalls: FunctionCall[] = [];
          const functionResponses: FunctionResponse[] = [];
          const textParts: string[] = [];

          for (const part of content.parts || []) {
            if (typeof part === 'string') {
              textParts.push(part);
            } else if ('text' in part && part.text) {
              textParts.push(part.text);
            } else if ('functionCall' in part && part.functionCall) {
              functionCalls.push(part.functionCall);
            } else if ('functionResponse' in part && part.functionResponse) {
              functionResponses.push(part.functionResponse);
            }
          }

          // Handle function responses (tool results)
          if (functionResponses.length > 0) {
            for (const funcResponse of functionResponses) {
              messages.push({
                role: 'tool',
                tool_call_id: funcResponse.id || '',
                content:
                  typeof funcResponse.response === 'string'
                    ? funcResponse.response
                    : JSON.stringify(funcResponse.response),
              });
            }
          }
          // Handle model messages with function calls
          else if (content.role === 'model' && functionCalls.length > 0) {
            const toolCalls = functionCalls.map((fc, index) => ({
              id: fc.id || `call_${index}`,
              type: 'function' as const,
              function: {
                name: fc.name || '',
                arguments: JSON.stringify(fc.args || {}),
              },
            }));

            messages.push({
              role: 'assistant',
              content: textParts.join('\n') || null,
              tool_calls: toolCalls,
            });
          }
          // Handle regular text messages
          else {
            const role = content.role === 'model' ? 'assistant' : 'user';
            const text = textParts.join('\n');
            if (text) {
              messages.push({ role, content: text });
            }
          }
        }
      }
    } else if (request.contents) {
      if (typeof request.contents === 'string') {
        messages.push({ role: 'user', content: request.contents });
      } else if ('role' in request.contents && 'parts' in request.contents) {
        const content = request.contents;
        const role = content.role === 'model' ? 'assistant' : 'user';
        const text =
          content.parts
            ?.map((p: Part) =>
              typeof p === 'string' ? p : 'text' in p ? p.text : '',
            )
            .join('\n') || '';
        messages.push({ role, content: text });
      }
    }

    // Clean up orphaned tool calls and merge consecutive assistant messages
    const cleanedMessages = this.cleanOrphanedToolCallsForLogging(messages);
    const mergedMessages =
      this.mergeConsecutiveAssistantMessagesForLogging(cleanedMessages);

    const openaiRequest: OpenAIRequestFormat = {
      model: this.model,
      messages: mergedMessages,
    };

    // Add sampling parameters using the same logic as actual API calls
    const samplingParams = this.buildSamplingParameters(request);
    Object.assign(openaiRequest, samplingParams);

    // Convert tools if present
    if (request.config?.tools) {
      openaiRequest.tools = await this.convertGeminiToolsToOpenAI(
        request.config.tools,
      );
    }

    return openaiRequest;
  }

  /**
   * Convert Gemini response format to OpenAI chat completion format for logging
   */
  private convertGeminiResponseToOpenAI(
    response: GenerateContentResponse,
  ): OpenAIResponseFormat {
    const candidate = response.candidates?.[0];
    const content = candidate?.content;

    let messageContent: string | null = null;
    const toolCalls: OpenAIToolCall[] = [];

    if (content?.parts) {
      const textParts: string[] = [];

      for (const part of content.parts) {
        if ('text' in part && part.text) {
          textParts.push(part.text);
        } else if ('functionCall' in part && part.functionCall) {
          toolCalls.push({
            id: part.functionCall.id || `call_${toolCalls.length}`,
            type: 'function' as const,
            function: {
              name: part.functionCall.name || '',
              arguments: JSON.stringify(part.functionCall.args || {}),
            },
          });
        }
      }

      messageContent = textParts.join('');
    }

    const choice: OpenAIChoice = {
      index: 0,
      message: {
        role: 'assistant',
        content: messageContent,
      },
      finish_reason: this.mapGeminiFinishReasonToOpenAI(
        candidate?.finishReason,
      ),
    };

    if (toolCalls.length > 0) {
      choice.message.tool_calls = toolCalls;
    }

    const openaiResponse: OpenAIResponseFormat = {
      id: response.responseId || `chatcmpl-${Date.now()}`,
      object: 'chat.completion',
      created: response.createTime
        ? Number(response.createTime)
        : Math.floor(Date.now() / 1000),
      model: this.model,
      choices: [choice],
    };

    // Add usage metadata if available
    if (response.usageMetadata) {
      openaiResponse.usage = {
        prompt_tokens: response.usageMetadata.promptTokenCount || 0,
        completion_tokens: response.usageMetadata.candidatesTokenCount || 0,
        total_tokens: response.usageMetadata.totalTokenCount || 0,
      };

      if (response.usageMetadata.cachedContentTokenCount) {
        openaiResponse.usage.prompt_tokens_details = {
          cached_tokens: response.usageMetadata.cachedContentTokenCount,
        };
      }
    }

    return openaiResponse;
  }

  /**
   * Clean up orphaned tool calls for logging purposes
   */
  private cleanOrphanedToolCallsForLogging(
    messages: OpenAIMessage[],
  ): OpenAIMessage[] {
    const cleaned: OpenAIMessage[] = [];
    const toolCallIds = new Set<string>();
    const toolResponseIds = new Set<string>();

    // First pass: collect all tool call IDs and tool response IDs
    for (const message of messages) {
      if (message.role === 'assistant' && message.tool_calls) {
        for (const toolCall of message.tool_calls) {
          if (toolCall.id) {
            toolCallIds.add(toolCall.id);
          }
        }
      } else if (message.role === 'tool' && message.tool_call_id) {
        toolResponseIds.add(message.tool_call_id);
      }
    }

    // Second pass: filter out orphaned messages
    for (const message of messages) {
      if (message.role === 'assistant' && message.tool_calls) {
        // Filter out tool calls that don't have corresponding responses
        const validToolCalls = message.tool_calls.filter(
          (toolCall) => toolCall.id && toolResponseIds.has(toolCall.id),
        );

        if (validToolCalls.length > 0) {
          // Keep the message but only with valid tool calls
          const cleanedMessage = { ...message };
          cleanedMessage.tool_calls = validToolCalls;
          cleaned.push(cleanedMessage);
        } else if (
          typeof message.content === 'string' &&
          message.content.trim()
        ) {
          // Keep the message if it has text content, but remove tool calls
          const cleanedMessage = { ...message };
          delete cleanedMessage.tool_calls;
          cleaned.push(cleanedMessage);
        }
        // If no valid tool calls and no content, skip the message entirely
      } else if (message.role === 'tool' && message.tool_call_id) {
        // Only keep tool responses that have corresponding tool calls
        if (toolCallIds.has(message.tool_call_id)) {
          cleaned.push(message);
        }
      } else {
        // Keep all other messages as-is
        cleaned.push(message);
      }
    }

    return cleaned;
  }

  /**
   * Merge consecutive assistant messages to combine split text and tool calls for logging
   */
  private mergeConsecutiveAssistantMessagesForLogging(
    messages: OpenAIMessage[],
  ): OpenAIMessage[] {
    const merged: OpenAIMessage[] = [];

    for (const message of messages) {
      if (message.role === 'assistant' && merged.length > 0) {
        const lastMessage = merged[merged.length - 1];

        // If the last message is also an assistant message, merge them
        if (lastMessage.role === 'assistant') {
          // Combine content
          const combinedContent = [
            lastMessage.content || '',
            message.content || '',
          ]
            .filter(Boolean)
            .join('');

          // Combine tool calls
          const combinedToolCalls = [
            ...(lastMessage.tool_calls || []),
            ...(message.tool_calls || []),
          ];

          // Update the last message with combined data
          lastMessage.content = combinedContent || null;
          if (combinedToolCalls.length > 0) {
            lastMessage.tool_calls = combinedToolCalls;
          }

          continue; // Skip adding the current message since it's been merged
        }
      }

      // Add the message as-is if no merging is needed
      merged.push(message);
    }

    return merged;
  }

  /**
   * Map Gemini finish reasons to OpenAI finish reasons for logging compatibility
   */
  private mapGeminiFinishReasonToOpenAI(geminiReason?: unknown): string {
    if (!geminiReason) return 'stop';

    switch (geminiReason) {
      case 'STOP':
      case 1: // FinishReason.STOP
        return 'stop';
      case 'MAX_TOKENS':
      case 2: // FinishReason.MAX_TOKENS
        return 'length';
      case 'SAFETY':
      case 3: // FinishReason.SAFETY
        return 'content_filter';
      case 'RECITATION':
      case 4: // FinishReason.RECITATION
        return 'content_filter';
      case 'OTHER':
      case 5: // FinishReason.OTHER
        return 'stop';
      default:
        return 'stop';
    }
  }
}
