/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  CountTokensResponse,
  EmbedContentResponse,
  FinishReason,
  GenerateContentParameters,
  GenerateContentResponse,
  Part,
} from '@google/genai';
import OpenAI from 'openai';
import { Config } from '../config/config.js';
import { logApiResponse } from '../telemetry/loggers.js';
import { ApiResponseEvent } from '../telemetry/types.js';
import { AuthStatus, AuthStatusProvider } from '../types/auth.js';
import { NotificationHandler, createConsoleNotificationHandler } from '../types/notifications.js';
import { ContentGenerator } from './contentGenerator.js';

// DAIR API client for authentication
class DAIRClient {
  private baseUrl: string;
  private token: string | null = null;

  constructor(baseUrl: string = 'http://www.opensii.ai:8001') {
    this.baseUrl = baseUrl;
  }

  async login(username: string, password: string): Promise<string | null> {
    try {
      const response = await fetch(`${this.baseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`
      });

      if (response.ok) {
        const data = await response.json();
        this.token = data.access_token;
        return this.token;
      }
      return null;
    } catch (error) {
      console.error('DAIR login failed:', error);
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

export class DAIRContentGenerator implements ContentGenerator, AuthStatusProvider {
  private client: OpenAI;
  private model: string;
  private config: Config;
  private dairClient: DAIRClient;
  private dairBaseUrl: string;
  private notificationHandler: NotificationHandler;

  // 流式回退机制状态管理
  private streamingSupported: boolean | null = null; // null = 未知, true = 支持, false = 不支持
  private lastStreamError: string | null = null;
  private streamRetryCount: number = 0;
  private readonly maxStreamRetries: number = 2;

  constructor(_token: string | undefined, model: string, config: Config, notificationHandler?: NotificationHandler) {
    this.model = model || 'gpt-4';
    this.config = config;
    this.dairBaseUrl = process.env.SII_DAIR_BASE_URL || 'http://www.opensii.ai:8001';
    this.dairClient = new DAIRClient(this.dairBaseUrl);
    this.notificationHandler = notificationHandler || createConsoleNotificationHandler();

    // Initialize without token - will be acquired dynamically
    this.client = new OpenAI({
      apiKey: 'dummy-key', // DAIR uses dummy key, real auth via Bearer token
      baseURL: `${this.dairBaseUrl}/engineer/v1`,
      timeout: 120000,
      maxRetries: 3,
    });
  }

  // Authentication method for interactive login
  async authenticateWithCredentials(username: string, password: string): Promise<boolean> {
    const token = await this.dairClient.login(username, password);
    if (token) {
      // Update OpenAI client with new token
      this.client = new OpenAI({
        apiKey: 'dummy-key', // DAIR uses dummy key, real auth via Bearer token
        baseURL: `${this.dairBaseUrl}/engineer/v1`,
        timeout: 120000,
        maxRetries: 3,
        defaultHeaders: {
          'Authorization': `Bearer ${token}`,
        },
      });
      // Store token in environment for future use
      process.env.SII_DAIR_TOKEN = token;
      return true;
    }
    return false;
  }

  // Method to update token and recreate client
  updateToken(token: string): void {
    this.dairClient.setToken(token);

    // Recreate OpenAI client with new token
    this.client = new OpenAI({
      apiKey: 'dummy-key', // DAIR uses dummy key, real auth via Bearer token
      baseURL: `${this.dairBaseUrl}/engineer/v1`,
      timeout: 120000,
      maxRetries: 3,
      defaultHeaders: {
        'Authorization': `Bearer ${token}`,
      },
    });

    // Store token in environment for future use
    process.env.SII_DAIR_TOKEN = token;

    // Reset streaming support status when token changes
    this.resetStreamingStatus();
  }

  // Method to reset streaming support status (useful for testing or recovery)
  resetStreamingStatus(): void {
    this.streamingSupported = null;
    this.streamRetryCount = 0;
    this.lastStreamError = null;
    console.debug('🔄 DAIR流式支持状态已重置');
  }

  // Method to get current streaming status (for debugging)
  getStreamingStatus(): { supported: boolean | null; retryCount: number; lastError: string | null } {
    return {
      supported: this.streamingSupported,
      retryCount: this.streamRetryCount,
      lastError: this.lastStreamError
    };
  }

  // Method to ensure we have a valid token
  private async ensureValidToken(): Promise<string> {
    // Check if we already have a token
    let currentToken = this.dairClient.getToken() || process.env.SII_DAIR_TOKEN;
    
    if (currentToken) {
      return currentToken;
    }

    // Try to acquire token using stored credentials
    return await this.refreshToken();
  }

  // Method to refresh token using credentials
  private async refreshToken(): Promise<string> {
    const username = process.env.SII_DAIR_USERNAME;
    const password = process.env.SII_DAIR_PASSWORD;
    
    if (!username || !password) {
      throw new Error('DAIR credentials not found. Please set SII_DAIR_USERNAME and SII_DAIR_PASSWORD environment variables.');
    }

    const token = await this.dairClient.login(username, password);
    if (!token) {
      throw new Error('Failed to authenticate with DAIR. Please check your credentials.');
    }

    // Update the client with the new token
    this.updateToken(token);
    
    return token;
  }

  // Method to make requests with automatic token refresh on 401 errors
  private async makeRequestWithRetry<T>(requestFn: () => Promise<T>): Promise<T> {
    try {
      return await requestFn();
    } catch (error: any) {
      // If we get a 401, try refreshing the token and retry once
      if (error?.status === 401 || error?.code === 401) {
        try {
          await this.refreshToken();
          return await requestFn();
        } catch (retryError: any) {
          throw new Error('DAIR authentication failed after token refresh. Please check your credentials.');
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
          method: 'DAIR',
          connectionStatus: 'failed',
          error: error instanceof Error ? error.message : 'Failed to acquire token',
          lastChecked: new Date(),
          serviceInfo: {
            baseUrl: this.dairBaseUrl,
            model: this.model
          }
        };
      }

      // Test token validity by calling a lightweight chat completions endpoint
      // Note: /auth/me is not allowed, so we use the engineer chat endpoint with minimal request
      const response = await fetch(`${this.dairBaseUrl}/engineer/v1/chat/completions`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${currentToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: 'gpt-4',
          messages: [{ role: 'user', content: 'test' }],
          max_tokens: 1
        })
      });

      if (response.ok) {
        // Since we can't access /auth/me, extract username from environment
        const username = process.env.SII_DAIR_USERNAME || 'Unknown';
        return {
          isAuthenticated: true,
          method: 'DAIR',
          username: username,
          connectionStatus: 'connected',
          lastChecked: new Date(),
          serviceInfo: {
            baseUrl: this.dairBaseUrl,
            model: this.model
          }
        };
      } else {
        let errorMessage = `Authentication check failed (${response.status})`;
        try {
          const errorData = await response.json();
          errorMessage = errorData.detail || errorData.message || errorMessage;
        } catch {
          // Use default error message if response parsing fails
        }

        return {
          isAuthenticated: false,
          method: 'DAIR',
          connectionStatus: 'failed',
          error: errorMessage,
          lastChecked: new Date(),
          serviceInfo: {
            baseUrl: this.dairBaseUrl,
            model: this.model
          }
        };
      }
    } catch (error) {
      return {
        isAuthenticated: false,
        method: 'DAIR',
        connectionStatus: 'error',
        error: error instanceof Error ? error.message : 'Connection error',
        lastChecked: new Date(),
        serviceInfo: {
          baseUrl: this.dairBaseUrl,
          model: this.model
        }
      };
    }
  }

  async generateContent(
    request: GenerateContentParameters,
  ): Promise<GenerateContentResponse> {
    const startTime = Date.now();
    
    try {
      // Ensure we have a valid token before making the request
      await this.ensureValidToken();

      // Convert Gemini format to OpenAI format
      const messages = this.convertToOpenAIFormat(request);
      const samplingParams = this.buildSamplingParameters(request);

      const createParams: Parameters<typeof this.client.chat.completions.create>[0] = {
        model: this.model,
        messages,
        ...samplingParams,
      };

      if (request.config?.tools) {
        createParams.tools = await this.convertGeminiToolsToOpenAI();
      }

      const completion = await this.makeRequestWithRetry(() => 
        this.client.chat.completions.create(createParams)
      );
      const response = this.convertFromOpenAIFormat(completion);

      // Log API response for telemetry
      if (this.config.getTelemetryEnabled()) {
        const usageData = {
          promptTokenCount: (completion as any).usage?.prompt_tokens || 0,
          candidatesTokenCount: (completion as any).usage?.completion_tokens || 0,
          cachedContentTokenCount: 0,
          thoughtsTokenCount: 0,
          toolUsePromptTokenCount: 0,
          totalTokenCount: (completion as any).usage?.total_tokens || 0,
        };
        
        const apiEvent = new ApiResponseEvent(
          this.model,
          Date.now() - startTime,
          'dair-prompt-id', // placeholder prompt ID
          'dair',
          usageData,
          response.text
        );
        logApiResponse(this.config, apiEvent);
      }

      return response;
    } catch (error: any) {
      console.error('DAIR API error:', error);
      
      // Handle 401 authentication errors specifically
      if (error?.status === 401 || error?.code === 401) {
        throw new Error('DAIR authentication failed (401). Please check your credentials and login again.');
      }
      
      // Handle other OpenAI client errors
      if (error?.message) {
        throw new Error(`DAIR API error: ${error.message}`);
      }
      
      throw error;
    }
  }

  async generateContentStream(
    request: GenerateContentParameters,
  ): Promise<AsyncGenerator<GenerateContentResponse>> {
    // 如果已知流式不支持，直接使用非流式回退
    if (this.streamingSupported === false) {
      this.notificationHandler.showInfo('非流式模式', '已知流式不支持，使用非流式模式', 2000);
      const response = await this.generateContent(request);
      return this.convertNonStreamingToStreaming(response);
    }

    // 尝试流式请求
    try {
      await this.ensureValidToken();

      const messages = this.convertToOpenAIFormat(request);
      const samplingParams = this.buildSamplingParameters(request);

      const createParams: Parameters<typeof this.client.chat.completions.create>[0] = {
        model: this.model,
        messages,
        stream: true,
        ...samplingParams,
      };

      if (request.config?.tools) {
        createParams.tools = await this.convertGeminiToolsToOpenAI();
      }

      const stream = await this.client.chat.completions.create(createParams) as any;

      // 流式请求成功，标记为支持
      this.streamingSupported = true;
      this.streamRetryCount = 0; // 重置重试计数

      return this.createAsyncGenerator(stream);

    } catch (error: any) {
      // 检测是否为流式相关错误
      const isStreamError = this.isStreamingError(error);
      const shouldFallback = isStreamError && this.shouldRetryWithNonStreaming();

      this.logStreamingFallback(error, shouldFallback);

      if (shouldFallback) {
        // 增加重试计数
        this.streamRetryCount++;

        // 如果多次失败，标记流式为不支持
        if (this.streamRetryCount >= this.maxStreamRetries) {
          this.streamingSupported = false;
          this.notificationHandler.showStreamingDisabled();
        }

        try {
          // 回退到非流式请求
          this.notificationHandler.showStreamingFallback(error.message);
          const response = await this.generateContent(request);
          return this.convertNonStreamingToStreaming(response);

        } catch (fallbackError: any) {
          this.notificationHandler.showError('请求失败', `流式和非流式请求都失败了: ${fallbackError.message}`);
          throw new Error(`DAIR请求失败: 流式错误 (${error.message}), 非流式回退也失败 (${fallbackError.message})`);
        }
      } else {
        // 不是流式错误或不应该重试，直接抛出原错误
        throw error;
      }
    }
  }

  private async *createAsyncGenerator(stream: any): AsyncGenerator<GenerateContentResponse> {
    for await (const chunk of stream) {
      const response = this.convertFromOpenAIStreamFormat(chunk);
      if (response) {
        yield response;
      }
    }
  }

  async countTokens(): Promise<CountTokensResponse> {
    // DAIR doesn't have a specific count tokens endpoint, so we return a placeholder
    return {
      totalTokens: 0,
    };
  }

  async embedContent(): Promise<EmbedContentResponse> {
    // DAIR doesn't provide embedding endpoint, throw error
    throw new Error('Embedding is not supported by DAIR backend');
  }

  // 流式回退机制辅助方法
  private isStreamingError(error: any): boolean {
    if (!error) return false;

    const errorMessage = error.message || error.toString() || '';
    const errorStatus = error.status || error.code;

    // 检测已知的流式不支持错误模式
    const streamingErrorPatterns = [
      '__aiter__ method',
      'async for.*requires.*object',
      'coroutine.*__aiter__',
      'streaming.*not.*supported',
      'stream.*error',
      'async.*iterator.*error'
    ];

    // 检测错误消息中的流式相关问题
    const hasStreamingErrorPattern = streamingErrorPatterns.some(pattern =>
      new RegExp(pattern, 'i').test(errorMessage)
    );

    // 500错误通常表示服务器端流式处理问题
    const isServerError = errorStatus === 500;

    return hasStreamingErrorPattern || isServerError;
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

    if (willRetry) {
      this.notificationHandler.showStreamingFallback(errorMessage);
    } else {
      this.notificationHandler.showError('流式请求失败', errorMessage);
    }

    // 记录错误用于调试
    this.lastStreamError = errorMessage;
  }

  private async *convertNonStreamingToStreaming(
    response: GenerateContentResponse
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
        candidates: [{
          content: {
            parts: [{ text: chunks[i] }],
            role: 'model',
          },
          finishReason: isLast ? response.candidates?.[0]?.finishReason : undefined,
          index: 0,
        }],
        usageMetadata: isLast ? response.usageMetadata : undefined,
        text: chunks[i],
        data: response.data,
        functionCalls: response.functionCalls,
        executableCode: response.executableCode,
        codeExecutionResult: response.codeExecutionResult,
      };

      yield chunkResponse;

      // 添加小延迟以模拟真实的流式体验
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  }

  // Helper methods (adapted from OpenAIContentGenerator)
  private convertToOpenAIFormat(request: GenerateContentParameters): any[] {
    const messages: any[] = [];

    // Convert system instructions if present
    if (request.config?.systemInstruction && typeof request.config.systemInstruction === 'object') {
      const systemInstruction = request.config.systemInstruction as any;
      if (systemInstruction.parts) {
        const systemContent = systemInstruction.parts
          .map((part: any) => typeof part === 'string' ? part : part.text || '')
          .join('\n');
        
        if (systemContent.trim()) {
          messages.push({
            role: 'system',
            content: systemContent,
          });
        }
      }
    }

    // Convert conversation contents
    if (Array.isArray(request.contents)) {
      request.contents.forEach((content: any) => {
        const role = content.role === 'model' ? 'assistant' : 'user';
        const textContent = content.parts
          ?.map((part: any) => typeof part === 'string' ? part : part.text || '')
          .join('\n') || '';

        if (textContent.trim()) {
          messages.push({
            role,
            content: textContent,
          });
        }
      });
    }

    return messages;
  }

  private buildSamplingParameters(request: GenerateContentParameters): any {
    const params: any = {};
    
    // Use sampling parameters from config if available
    const configParams = this.config.getSamplingParams();
    if (configParams?.temperature !== undefined) {
      params.temperature = configParams.temperature;
    }
    if (configParams?.max_tokens !== undefined) {
      params.max_tokens = configParams.max_tokens;
    }
    if (configParams?.top_p !== undefined) {
      params.top_p = configParams.top_p;
    }

    return params;
  }

  private async convertGeminiToolsToOpenAI(): Promise<any[]> {
    // Convert Gemini tools format to OpenAI tools format
    // This is a simplified conversion - you may need to extend this based on your needs
    return [];
  }

  private convertFromOpenAIFormat(completion: any): GenerateContentResponse {
    const choice = completion.choices?.[0];
    if (!choice) {
      throw new Error('No response from DAIR API');
    }

    const parts: Part[] = [];
    if (choice.message?.content) {
      parts.push({ text: choice.message.content });
    }

    const response: GenerateContentResponse = {
      candidates: [{
        content: {
          parts,
          role: 'model',
        },
        finishReason: this.mapFinishReason(choice.finish_reason),
        index: 0,
      }],
      usageMetadata: {
        promptTokenCount: completion.usage?.prompt_tokens || 0,
        candidatesTokenCount: completion.usage?.completion_tokens || 0,
        totalTokenCount: completion.usage?.total_tokens || 0,
      },
      text: choice.message?.content || '',
      data: undefined,
      functionCalls: undefined,
      executableCode: undefined,
      codeExecutionResult: undefined,
    };

    return response;
  }

  private convertFromOpenAIStreamFormat(chunk: any): GenerateContentResponse | null {
    const choice = chunk.choices?.[0];
    if (!choice?.delta) {
      return null;
    }

    const parts: Part[] = [];
    if (choice.delta.content) {
      parts.push({ text: choice.delta.content });
    }

    const response: GenerateContentResponse = {
      candidates: [{
        content: {
          parts,
          role: 'model',
        },
        finishReason: choice.finish_reason ? this.mapFinishReason(choice.finish_reason) : undefined,
        index: 0,
      }],
      text: choice.delta?.content || '',
      data: undefined,
      functionCalls: undefined,
      executableCode: undefined,
      codeExecutionResult: undefined,
    };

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
      default:
        return FinishReason.OTHER;
    }
  }
}