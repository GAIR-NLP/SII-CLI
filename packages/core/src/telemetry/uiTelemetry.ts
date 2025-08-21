/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { EventEmitter } from 'events';
import {
    EVENT_API_ERROR,
    EVENT_API_RESPONSE,
    EVENT_TOOL_CALL,
} from './constants.js';

import { Config } from '../config/config.js';
import { conversationLogger } from './conversationLogger.js';
import {
    ApiErrorEvent,
    ApiResponseEvent,
    ToolCallDecision,
    ToolCallEvent,
} from './types.js';

export type UiEvent =
  | (ApiResponseEvent & { 'event.name': typeof EVENT_API_RESPONSE })
  | (ApiErrorEvent & { 'event.name': typeof EVENT_API_ERROR })
  | (ToolCallEvent & { 'event.name': typeof EVENT_TOOL_CALL });

export interface ToolCallStats {
  count: number;
  success: number;
  fail: number;
  durationMs: number;
  decisions: {
    [ToolCallDecision.ACCEPT]: number;
    [ToolCallDecision.REJECT]: number;
    [ToolCallDecision.MODIFY]: number;
  };
}

export interface ModelMetrics {
  api: {
    totalRequests: number;
    totalErrors: number;
    totalLatencyMs: number;
  };
  tokens: {
    prompt: number;
    candidates: number;
    total: number;
    cached: number;
    thoughts: number;
    tool: number;
  };
}

export interface SessionMetrics {
  models: Record<string, ModelMetrics>;
  tools: {
    totalCalls: number;
    totalSuccess: number;
    totalFail: number;
    totalDurationMs: number;
    totalDecisions: {
      [ToolCallDecision.ACCEPT]: number;
      [ToolCallDecision.REJECT]: number;
      [ToolCallDecision.MODIFY]: number;
    };
    byName: Record<string, ToolCallStats>;
  };
}

const createInitialModelMetrics = (): ModelMetrics => ({
  api: {
    totalRequests: 0,
    totalErrors: 0,
    totalLatencyMs: 0,
  },
  tokens: {
    prompt: 0,
    candidates: 0,
    total: 0,
    cached: 0,
    thoughts: 0,
    tool: 0,
  },
});

const createInitialMetrics = (): SessionMetrics => ({
  models: {},
  tools: {
    totalCalls: 0,
    totalSuccess: 0,
    totalFail: 0,
    totalDurationMs: 0,
    totalDecisions: {
      [ToolCallDecision.ACCEPT]: 0,
      [ToolCallDecision.REJECT]: 0,
      [ToolCallDecision.MODIFY]: 0,
    },
    byName: {},
  },
});

export class UiTelemetryService extends EventEmitter {
  #metrics: SessionMetrics = createInitialMetrics();
  #lastPromptTokenCount = 0;
  #currentSessionTokenCount = 0; // 新增：跟踪当前会话的总 token 数量
  #config: Config | null = null;
  #processedTokenEvents = new Set<string>(); // 跟踪已处理的 token 事件，避免重复计数

  addEvent(event: UiEvent) {
    switch (event['event.name']) {
      case EVENT_API_RESPONSE:
        this.processApiResponse(event);
        break;
      case EVENT_API_ERROR:
        this.processApiError(event);
        break;
      case EVENT_TOOL_CALL:
        this.processToolCall(event);
        break;
      default:
        // We should not emit update for any other event metric.
        return;
    }

    this.emit('update', {
      metrics: this.#metrics,
      lastPromptTokenCount: this.#lastPromptTokenCount,
      currentSessionTokenCount: this.#currentSessionTokenCount, // 新增
    });
  }

  getMetrics(): SessionMetrics {
    return this.#metrics;
  }

  getLastPromptTokenCount(): number {
    return this.#lastPromptTokenCount;
  }

  getCurrentSessionTokenCount(): number {
    return this.#currentSessionTokenCount;
  }

  setConfig(config: Config): void {
    this.#config = config;
  }

  resetLastPromptTokenCount(): void {
    this.#lastPromptTokenCount = 0;
    this.emit('update', {
      metrics: this.#metrics,
      lastPromptTokenCount: this.#lastPromptTokenCount,
      currentSessionTokenCount: this.#currentSessionTokenCount,
    });
  }

  resetSession(): void {
    this.#metrics = createInitialMetrics();
    this.#lastPromptTokenCount = 0;
    this.#currentSessionTokenCount = 0;
    this.#processedTokenEvents.clear(); // 清理重复检测缓存
    this.emit('update', {
      metrics: this.#metrics,
      lastPromptTokenCount: this.#lastPromptTokenCount,
      currentSessionTokenCount: this.#currentSessionTokenCount,
    });
  }

  private getOrCreateModelMetrics(modelName: string): ModelMetrics {
    if (!this.#metrics.models[modelName]) {
      this.#metrics.models[modelName] = createInitialModelMetrics();
    }
    return this.#metrics.models[modelName];
  }

  private processApiResponse(event: ApiResponseEvent) {
    // 生成唯一的事件标识符，包含更多信息以避免误判重复
    const eventId = `${event.prompt_id}-${event.input_token_count}-${event.output_token_count}-${event.total_token_count}-${event.model}`;

    // 检查是否已经处理过这个具体的 token 事件
    if (this.#processedTokenEvents.has(eventId)) {
      console.debug(
        `📊 Skipped duplicate token counting for event: ${eventId}`,
      );
      return;
    }

    // 标记这个事件为已处理
    this.#processedTokenEvents.add(eventId);

    // 清理旧的事件记录（保留最近1000个）
    if (this.#processedTokenEvents.size > 1000) {
      const eventsArray = Array.from(this.#processedTokenEvents);
      this.#processedTokenEvents.clear();
      // 保留最近的500个事件
      eventsArray.slice(-500).forEach(id => this.#processedTokenEvents.add(id));
      console.debug(`📊 Cleaned up processed token events cache, kept ${this.#processedTokenEvents.size} recent events`);
    }

    const modelMetrics = this.getOrCreateModelMetrics(event.model);

    modelMetrics.api.totalRequests++;
    modelMetrics.api.totalLatencyMs += event.duration_ms;

    // Detect internal calls using multiple strategies
    const isInternalCall = this.detectInternalCall(event);

    // Check configuration option for including internal tokens in display
    const includeInternalInDisplay =
      this.#config?.getTelemetryIncludeInternalTokensInDisplay() ?? false;

    // Record API call in conversation logger with detailed token information
    conversationLogger.addApiCall(
      'response',
      event.model,
      isInternalCall,
      {
        prompt_id: event.prompt_id,
        status_code: event.status_code,
        // Record complete response text for full audit trail - no length truncation
        response_text: event.response_text,
        auth_type: event.auth_type,
      },
      {
        duration_ms: event.duration_ms,
        tokens: {
          input: event.input_token_count,
          output: event.output_token_count,
          total: event.total_token_count,
          cached: event.cached_content_token_count,
        },
      },
    );

    // 如果是用户面向的API响应且有响应文本，同时记录为助手消息
    // 这样确保对话记录中有完整的消息序列
    if (!isInternalCall && event.response_text && event.response_text.trim()) {
      // 验证响应文本不是原始JSON数组
      const isRawJsonArray =
        event.response_text.startsWith('[{') &&
        event.response_text.includes('"candidates"');

      // 验证Token统计是否有效（避免记录tokens为0的重复事件）
      const hasValidTokens = event.total_token_count > 0;

      if (isRawJsonArray) {
        console.warn(
          '🚨 Detected raw JSON array in response_text, skipping assistant message logging',
        );
        console.warn(
          'Response text preview:',
          event.response_text.substring(0, 100) + '...',
        );
      } else if (!hasValidTokens) {
        console.warn(
          '🚨 Detected zero tokens for user-facing call, skipping duplicate message logging',
        );
        console.warn('Prompt ID:', event.prompt_id);
      } else {
        try {
          // Use the new unified tool call recording method for proper OpenAI training format
          if (event.tool_calls && event.tool_calls.length > 0) {
            // Record tool call sequence - global coordinator will handle deduplication
            conversationLogger.recordToolCallSequence(
              event.tool_calls,
              event.response_text || '',
              {
                is_internal: false,
                model_used: event.model,
                duration_ms: event.duration_ms,
                tokens: {
                  input: event.input_token_count,
                  output: event.output_token_count,
                  total: event.total_token_count,
                  cached: event.cached_content_token_count,
                },
              }
            );
            console.debug(`📝 Logged assistant message with ${event.tool_calls.length} tool calls using unified method`);
          } else {
            // Regular assistant message without tool calls
            conversationLogger.addMessage('assistant', event.response_text, {
              is_internal: false,
              model_used: event.model,
              duration_ms: event.duration_ms,
              tokens: {
                input: event.input_token_count,
                output: event.output_token_count,
                total: event.total_token_count,
                cached: event.cached_content_token_count,
              },
            });
          }
        } catch (error) {
          // Silently handle logging errors to avoid interrupting the flow
          console.warn('Failed to log assistant message:', error);
        }
      }
    }

    if (isInternalCall) {
      console.log(
        `🔍 Internal call detected: ${event.model} (${event.prompt_id})`,
      );
      console.log(
        `🔍 Internal tokens: input=${event.input_token_count}, output=${event.output_token_count}, total=${event.total_token_count}`,
      );

      // Always record internal calls in telemetry for complete audit trail
      modelMetrics.tokens.prompt += event.input_token_count;
      modelMetrics.tokens.candidates += event.output_token_count;
      modelMetrics.tokens.total += event.total_token_count;
      modelMetrics.tokens.cached += event.cached_content_token_count;
      modelMetrics.tokens.thoughts += event.thoughts_token_count;
      modelMetrics.tokens.tool += event.tool_token_count;

      // Check if user wants internal tokens included in display
      if (includeInternalInDisplay) {
        this.#lastPromptTokenCount = event.input_token_count;
        this.#currentSessionTokenCount +=
          event.input_token_count + event.output_token_count;
        console.log(
          `📊 Internal call tokens INCLUDED in user display (config enabled) - total session: ${this.#currentSessionTokenCount}`,
        );
      } else {
        console.log(
          `📊 Internal call tokens EXCLUDED from user display (config disabled)`,
        );
      }
    } else {
      // User-facing calls always contribute to both telemetry and user display
      modelMetrics.tokens.prompt += event.input_token_count;
      modelMetrics.tokens.candidates += event.output_token_count;
      modelMetrics.tokens.total += event.total_token_count;
      modelMetrics.tokens.cached += event.cached_content_token_count;
      modelMetrics.tokens.thoughts += event.thoughts_token_count;
      modelMetrics.tokens.tool += event.tool_token_count;

      // 保持原有的 lastPromptTokenCount 逻辑（用于其他目的）
      this.#lastPromptTokenCount = event.input_token_count;

      // 新增：累积当前会话的总 token 数量（输入 + 输出）
      // 这个值用于正确计算 context length - always for user-facing calls
      this.#currentSessionTokenCount +=
        event.input_token_count + event.output_token_count;

      console.log(
        `[OK] User-facing call: ${event.model} - tokens added to display (total session: ${this.#currentSessionTokenCount})`,
      );
    }
  }

  /**
   * Robust internal call detection using multiple strategies
   */
  private detectInternalCall(event: ApiResponseEvent): boolean {
    // Strategy 1: Explicit marking via is_internal_call flag
    if (event.is_internal_call === true) {
      console.log(
        `🎯 Internal call detected via explicit flag: ${event.prompt_id}`,
      );
      return true;
    }

    // Strategy 2: Model name pattern matching for Flash models
    const isFlashModel =
      event.model?.includes('flash') ||
      event.model?.includes('gemini-1.5-flash') ||
      event.model?.includes('gemini-2.5-flash');
    if (isFlashModel) {
      console.log(
        `🎯 Internal call detected via Flash model: ${event.model} (${event.prompt_id})`,
      );
      return true;
    }

    // Strategy 3: Prompt ID pattern matching
    const internalPromptPatterns = [
      'next-speaker',
      'checkNextSpeaker',
      'internal',
      'generateJson',
      'flash-fallback',
      'loop-detection',
      'summarizer',
      'edit-corrector',
    ];

    for (const pattern of internalPromptPatterns) {
      if (event.prompt_id?.includes(pattern)) {
        console.log(
          `🎯 Internal call detected via prompt ID pattern '${pattern}': ${event.prompt_id}`,
        );
        return true;
      }
    }

    // Strategy 4: Auth type + model combination heuristics
    // If using DAIR auth but calling a Gemini Flash model, it's likely internal
    if (event.auth_type === 'dair' && isFlashModel) {
      console.log(
        `🎯 Internal call detected via auth/model mismatch: DAIR auth with Flash model ${event.model}`,
      );
      return true;
    }

    // Strategy 5: Response content analysis for next-speaker-check
    const hasNextSpeakerResponse =
      event.response_text?.includes('"next_speaker"') &&
      event.response_text?.includes('"reasoning"') &&
      (event.response_text?.includes('"user"') ||
        event.response_text?.includes('"model"'));

    if (hasNextSpeakerResponse) {
      console.log(
        `🎯 Internal call detected via next-speaker response pattern: ${event.prompt_id}`,
      );
      return true;
    }

    return false;
  }

  private processApiError(event: ApiErrorEvent) {
    const modelMetrics = this.getOrCreateModelMetrics(event.model);
    modelMetrics.api.totalRequests++;
    modelMetrics.api.totalErrors++;
    modelMetrics.api.totalLatencyMs += event.duration_ms;
  }

  private processToolCall(event: ToolCallEvent) {
    const { tools } = this.#metrics;
    tools.totalCalls++;
    tools.totalDurationMs += event.duration_ms;

    if (event.success) {
      tools.totalSuccess++;
    } else {
      tools.totalFail++;
    }

    if (!tools.byName[event.function_name]) {
      tools.byName[event.function_name] = {
        count: 0,
        success: 0,
        fail: 0,
        durationMs: 0,
        decisions: {
          [ToolCallDecision.ACCEPT]: 0,
          [ToolCallDecision.REJECT]: 0,
          [ToolCallDecision.MODIFY]: 0,
        },
      };
    }

    const toolStats = tools.byName[event.function_name];
    toolStats.count++;
    toolStats.durationMs += event.duration_ms;
    if (event.success) {
      toolStats.success++;
    } else {
      toolStats.fail++;
    }

    if (event.decision) {
      tools.totalDecisions[event.decision]++;
      toolStats.decisions[event.decision]++;
    }
  }

}

export const uiTelemetryService = new UiTelemetryService();
