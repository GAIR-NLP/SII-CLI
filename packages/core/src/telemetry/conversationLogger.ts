/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { existsSync, mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { Config } from '../config/config.js';

// Training-compatible message format
export interface TrainingMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: {
      name: string;
      arguments: string;
    };
  }>;
  tool_call_id?: string;
  timestamp?: string;
}

// Event for comprehensive logging
export interface ConversationEvent {
  type:
    | 'message'
    | 'tool_call'
    | 'api_request'
    | 'api_response'
    | 'api_request_full'
    | 'error'
    | 'system_event';
  timestamp: string;
  data: any;
  metadata?: {
    is_internal?: boolean;
    model_used?: string;
    duration_ms?: number;
    tokens?: {
      input?: number;
      output?: number;
      total?: number;
      cached?: number;
    };
  };
}

// Complete training dataset entry
export interface TrainingDatasetEntry {
  id: string;
  created: string;
  model: string;
  auth_type: string;
  system_context: {
    system_instruction?: string;
    available_tools?: Array<{
      name: string;
      description: string;
      parameters?: any;
    }>;
    session_metadata: {
      working_directory: string;
      cli_version: string;
      platform: string;
    };
  };
  messages: TrainingMessage[];
  events: ConversationEvent[];
  statistics: {
    total_messages: number;
    user_messages: number;
    assistant_messages: number;
    tool_calls: number;
    internal_calls: number;
    total_tokens: {
      user_facing: number;
      internal: number;
      total: number;
    };
    session_duration_ms: number;
  };
}

export class ConversationLogger {
  private currentDataset: TrainingDatasetEntry | null = null;
  private config: Config;
  private logDir: string;
  private currentLogFile: string | null = null;
  private sessionStartTime: number = 0;

  constructor(config: Config) {
    this.config = config;
    this.logDir = join(process.cwd(), '.sii', 'conversation_logs');

    // Ensure log directory exists
    if (!existsSync(this.logDir)) {
      mkdirSync(this.logDir, { recursive: true });
    }
  }

  startSession(
    sessionId: string,
    model: string,
    authType: string,
    systemInstruction?: string,
  ): void {
    // If we already have an active session with the same sessionId, don't restart
    if (this.currentDataset && this.currentDataset.id === sessionId) {
      return;
    }

    if (this.currentDataset) {
      this.endSession();
    }

    this.sessionStartTime = Date.now();
    const timestamp = new Date().toISOString();
    // Use sessionId as filename to ensure continuity
    const filename = `training_${sessionId}.jsonl`;
    this.currentLogFile = join(this.logDir, filename);

    this.currentDataset = {
      id: sessionId,
      created: timestamp,
      model,
      auth_type: authType,
      system_context: {
        system_instruction: systemInstruction,
        available_tools: [],
        session_metadata: {
          working_directory: process.cwd(),
          cli_version: process.env.npm_package_version || 'unknown',
          platform: process.platform,
        },
      },
      messages: [],
      events: [],
      statistics: {
        total_messages: 0,
        user_messages: 0,
        assistant_messages: 0,
        tool_calls: 0,
        internal_calls: 0,
        total_tokens: {
          user_facing: 0,
          internal: 0,
          total: 0,
        },
        session_duration_ms: 0,
      },
    };

    // Add system message if present
    if (systemInstruction) {
      this.addMessage('system', systemInstruction, { is_internal: false });
    }

    // Log session start event
    this.logEvent('system_event', {
      event_type: 'session_start',
      session_id: sessionId,
      model,
      auth_type: authType,
      timestamp,
    });

    // Write initial session to file
    this.writeToFile();
  }

  addMessage(
    role: TrainingMessage['role'],
    content: string | null,
    metadata?: {
      tool_calls?: TrainingMessage['tool_calls'];
      tool_call_id?: string;
      finish_reason?: string;
      is_internal?: boolean;
      model_used?: string;
      duration_ms?: number;
      tokens?: {
        input?: number;
        output?: number;
        total?: number;
        cached?: number;
      };
    },
  ): void {
    if (!this.currentDataset) {
      console.warn(
        '📝 ConversationLogger: No active session, cannot log message',
      );
      return;
    }

    // 验证内容质量，防止记录原始JSON数组
    if (content && typeof content === 'string') {
      const isRawJsonArray =
        content.startsWith('[{') && content.includes('"candidates"');
      if (isRawJsonArray) {
        console.warn(
          '🚨 ConversationLogger: Detected raw JSON array in content, rejecting message',
        );
        console.warn('Content preview:', content.substring(0, 100) + '...');
        console.warn('Role:', role);
        console.warn('Stack trace:', new Error().stack);
        return;
      }
    }

    const timestamp = new Date().toISOString();

    // Add message to training format
    const message: TrainingMessage = {
      role,
      content,
      timestamp,
      ...(metadata?.tool_calls && { tool_calls: metadata.tool_calls }),
      ...(metadata?.tool_call_id && { tool_call_id: metadata.tool_call_id }),
    };

    this.currentDataset.messages.push(message);

    // Update statistics
    this.currentDataset.statistics.total_messages++;
    if (role === 'user') this.currentDataset.statistics.user_messages++;
    if (role === 'assistant')
      this.currentDataset.statistics.assistant_messages++;
    if (metadata?.tool_calls)
      this.currentDataset.statistics.tool_calls += metadata.tool_calls.length;

    // Handle token counting
    if (metadata?.tokens) {
      if (metadata.is_internal) {
        this.currentDataset.statistics.internal_calls++;
        this.currentDataset.statistics.total_tokens.internal +=
          metadata.tokens.total || 0;
      } else {
        this.currentDataset.statistics.total_tokens.user_facing +=
          metadata.tokens.total || 0;
      }
      this.currentDataset.statistics.total_tokens.total +=
        metadata.tokens.total || 0;
    }

    // Log corresponding event
    // Log complete message content for comprehensive training data
    // We need full content to maintain context and training quality
    this.logEvent(
      'message',
      {
        role,
        content, // Store complete content without truncation
        message_index: this.currentDataset.messages.length - 1,
      },
      metadata,
    );

    // Write to file immediately for real-time persistence
    this.writeToFile();

    const tokenInfo = metadata?.tokens
      ? `(${metadata.tokens.total} tokens, ${metadata.is_internal ? 'internal' : 'user-facing'})`
      : '(no usage data)';
    console.log(`📝 ConversationLogger: Added ${role} message ${tokenInfo}`);
  }

  addToolCall(
    toolName: string,
    arguments_: string,
    toolCallId: string,
    isInternal: boolean = false,
    model_used?: string,
    duration_ms?: number,
  ): void {
    if (!this.currentDataset) {
      console.warn(
        '📝 ConversationLogger: No active session, cannot log tool call',
      );
      return;
    }

    this.logEvent(
      'tool_call',
      {
        tool_name: toolName,
        arguments: arguments_,
        tool_call_id: toolCallId,
      },
      {
        is_internal: isInternal,
        model_used,
        duration_ms,
      },
    );

    // 更新工具调用统计
    this.currentDataset.statistics.tool_calls++;

    this.writeToFile();
    console.log(
      `📝 ConversationLogger: Added tool call ${toolName} (${isInternal ? 'internal' : 'user-facing'})`,
    );
  }

  addApiCall(
    type: 'request' | 'response',
    model: string,
    isInternal: boolean,
    data: any,
    metadata?: {
      duration_ms?: number;
      tokens?: {
        input?: number;
        output?: number;
        total?: number;
        cached?: number;
      };
    },
  ): void {
    if (!this.currentDataset) {
      console.warn(
        '📝 ConversationLogger: No active session, cannot log API call',
      );
      return;
    }

    this.logEvent(
      `api_${type}`,
      {
        model,
        ...data,
      },
      {
        is_internal: isInternal,
        model_used: model,
        ...metadata,
      },
    );

    // 更新统计信息
    if (type === 'response') {
      if (isInternal) {
        this.currentDataset.statistics.internal_calls++;
      }

      if (metadata?.tokens) {
        if (isInternal) {
          this.currentDataset.statistics.total_tokens.internal +=
            metadata.tokens.total || 0;
        } else {
          this.currentDataset.statistics.total_tokens.user_facing +=
            metadata.tokens.total || 0;
        }
        this.currentDataset.statistics.total_tokens.total +=
          metadata.tokens.total || 0;
      }
    }

    this.writeToFile();
  }

  addApiRequest(
    model: string,
    prompt_id: string,
    requestData: {
      messages?: any[];
      system_instruction?: string;
      tools?: any[];
      config?: any;
      request_text?: string;
    },
    metadata?: {
      trigger_source?: string;
      trigger_context?: any;
      is_internal?: boolean;
      is_streaming?: boolean;
      auth_type?: string;
      call_stack?: string;
      parent_request_id?: string;
    },
  ): void {
    // 记录完整的API请求事件
    this.logEvent(
      'api_request_full',
      {
        model,
        prompt_id,
        request_text: requestData.request_text,
        full_request: {
          messages: requestData.messages,
          system_instruction: requestData.system_instruction,
          tools: requestData.tools,
          config: requestData.config,
        },
        trigger_source: metadata?.trigger_source,
        trigger_context: metadata?.trigger_context,
        is_internal_call: metadata?.is_internal,
        is_streaming: metadata?.is_streaming,
        auth_type: metadata?.auth_type,
        call_stack: metadata?.call_stack,
        parent_request_id: metadata?.parent_request_id,
      },
      {
        is_internal: metadata?.is_internal || false,
        model_used: model,
      },
    );

    this.writeToFile();

    const internalFlag = metadata?.is_internal ? 'internal' : 'user-facing';
    const streamingFlag = metadata?.is_streaming
      ? 'streaming'
      : 'non-streaming';
    const triggerSource = metadata?.trigger_source || 'unknown';
    console.log(
      `📝 ConversationLogger: Added API request ${model} (${internalFlag}, ${streamingFlag}, trigger: ${triggerSource})`,
    );
  }

  logError(
    errorType: string,
    errorMessage: string,
    context?: Record<string, any>,
  ): void {
    this.logEvent('error', {
      error_type: errorType,
      error_message: errorMessage,
      context,
    });

    this.writeToFile();
    console.log(
      `📝 ConversationLogger: Logged error - ${errorType}: ${errorMessage}`,
    );
  }

  private logEvent(
    type: ConversationEvent['type'],
    data: any,
    metadata?: ConversationEvent['metadata'],
  ): void {
    if (!this.currentDataset) {
      return;
    }

    const event: ConversationEvent = {
      type,
      timestamp: new Date().toISOString(),
      data,
      metadata,
    };

    this.currentDataset.events.push(event);
  }

  private writeToFile(): void {
    if (!this.currentDataset || !this.currentLogFile) {
      return;
    }

    try {
      // Update session duration
      this.currentDataset.statistics.session_duration_ms =
        Date.now() - this.sessionStartTime;

      // Write complete session state as single line JSONL
      const jsonLine = JSON.stringify(this.currentDataset) + '\n';
      writeFileSync(this.currentLogFile, jsonLine);

      // Also write a human-readable version
      const readableFile = this.currentLogFile.replace(
        '.jsonl',
        '_readable.json',
      );
      writeFileSync(readableFile, JSON.stringify(this.currentDataset, null, 2));
    } catch (error) {
      // Silently handle file write errors to avoid interrupting user flow
    }
  }

  updateAvailableTools(
    tools: Array<{ name: string; description: string; parameters?: any }>,
  ): void {
    if (this.currentDataset) {
      this.currentDataset.system_context.available_tools = tools;
      this.logEvent('system_event', {
        event_type: 'tools_updated',
        tool_count: tools.length,
        tools: tools.map((t) => ({ name: t.name, description: t.description })),
      });
      this.writeToFile();
    }
  }

  endSession(): void {
    if (!this.currentDataset) {
      return;
    }

    // Log session end event
    this.logEvent('system_event', {
      event_type: 'session_end',
      session_id: this.currentDataset.id,
      duration_ms: Date.now() - this.sessionStartTime,
    });

    // Final write to file
    this.writeToFile();

    const summary = {
      session_id: this.currentDataset.id,
      duration_ms: this.currentDataset.statistics.session_duration_ms,
      total_messages: this.currentDataset.statistics.total_messages,
      user_messages: this.currentDataset.statistics.user_messages,
      assistant_messages: this.currentDataset.statistics.assistant_messages,
      tool_calls: this.currentDataset.statistics.tool_calls,
      internal_calls: this.currentDataset.statistics.internal_calls,
      user_facing_tokens:
        this.currentDataset.statistics.total_tokens.user_facing,
      internal_tokens: this.currentDataset.statistics.total_tokens.internal,
      total_tokens: this.currentDataset.statistics.total_tokens.total,
      events_logged: this.currentDataset.events.length,
      filename: this.currentLogFile,
    };

    this.currentDataset = null;
    this.currentLogFile = null;
  }

  getCurrentSession(): TrainingDatasetEntry | null {
    return this.currentDataset;
  }

  isLoggingEnabled(): boolean {
    // Always enable conversation logging for training datasets
    // This is independent of telemetry settings as it serves a different purpose
    return true;
  }

  // Legacy compatibility methods
  logTurn(
    role: 'system' | 'user' | 'assistant' | 'tool',
    content: string | null,
    options?: {
      tool_calls?: any[];
      tool_call_id?: string;
      finish_reason?: string;
      usage?: {
        prompt_tokens: number;
        completion_tokens: number;
        total_tokens: number;
        cached_tokens?: number;
      };
      is_internal_call?: boolean;
    },
  ): void {
    this.addMessage(role, content, {
      tool_calls: options?.tool_calls,
      tool_call_id: options?.tool_call_id,
      finish_reason: options?.finish_reason,
      is_internal: options?.is_internal_call,
      tokens: options?.usage
        ? {
            input: options.usage.prompt_tokens,
            output: options.usage.completion_tokens,
            total: options.usage.total_tokens,
            cached: options.usage.cached_tokens,
          }
        : undefined,
    });
  }
}

// Create a global instance that can be configured later
let globalConversationLogger: ConversationLogger | null = null;

export const getConversationLogger = (config?: Config): ConversationLogger => {
  if (!globalConversationLogger && config) {
    globalConversationLogger = new ConversationLogger(config);
  }
  return globalConversationLogger!;
};

export const conversationLogger = {
  setConfig: (config: Config) => {
    globalConversationLogger = new ConversationLogger(config);
  },

  startSession: (
    sessionId: string,
    model: string,
    authType: string,
    systemInstruction?: string,
  ) => {
    globalConversationLogger?.startSession(
      sessionId,
      model,
      authType,
      systemInstruction,
    );
  },

  addMessage: (
    role: TrainingMessage['role'],
    content: string | null,
    metadata?: {
      tool_calls?: TrainingMessage['tool_calls'];
      tool_call_id?: string;
      finish_reason?: string;
      is_internal?: boolean;
      model_used?: string;
      duration_ms?: number;
      tokens?: {
        input?: number;
        output?: number;
        total?: number;
        cached?: number;
      };
    },
  ) => {
    if (globalConversationLogger) {
      globalConversationLogger.addMessage(role, content, metadata);
    }
  },

  addToolCall: (
    toolName: string,
    arguments_: string,
    toolCallId: string,
    isInternal: boolean = false,
    model_used?: string,
    duration_ms?: number,
  ) => {
    if (globalConversationLogger) {
      globalConversationLogger.addToolCall(
        toolName,
        arguments_,
        toolCallId,
        isInternal,
        model_used,
        duration_ms,
      );
    }
  },

  addApiCall: (
    type: 'request' | 'response',
    model: string,
    isInternal: boolean,
    data: any,
    metadata?: {
      duration_ms?: number;
      tokens?: {
        input?: number;
        output?: number;
        total?: number;
        cached?: number;
      };
    },
  ) => {
    if (globalConversationLogger) {
      globalConversationLogger.addApiCall(
        type,
        model,
        isInternal,
        data,
        metadata,
      );
    }
  },

  addApiRequest: (
    model: string,
    prompt_id: string,
    requestData: {
      messages?: any[];
      system_instruction?: string;
      tools?: any[];
      config?: any;
      request_text?: string;
    },
    metadata?: {
      trigger_source?: string;
      trigger_context?: any;
      is_internal?: boolean;
      is_streaming?: boolean;
      auth_type?: string;
      call_stack?: string;
      parent_request_id?: string;
    },
  ) => {
    if (globalConversationLogger) {
      globalConversationLogger.addApiRequest(
        model,
        prompt_id,
        requestData,
        metadata,
      );
    }
  },

  updateAvailableTools: (
    tools: Array<{ name: string; description: string; parameters?: any }>,
  ) => {
    if (globalConversationLogger) {
      globalConversationLogger.updateAvailableTools(tools);
    }
  },

  logTurn: (
    role: 'system' | 'user' | 'assistant' | 'tool',
    content: string | null,
    options?: {
      tool_calls?: any[];
      tool_call_id?: string;
      finish_reason?: string;
      usage?: {
        prompt_tokens: number;
        completion_tokens: number;
        total_tokens: number;
        cached_tokens?: number;
      };
      is_internal_call?: boolean;
    },
  ) => {
    if (globalConversationLogger) {
      globalConversationLogger.logTurn(role, content, options);
    }
  },

  logError: (
    errorType: string,
    errorMessage: string,
    context?: Record<string, any>,
  ) => {
    if (globalConversationLogger) {
      globalConversationLogger.logError(errorType, errorMessage, context);
    }
  },

  endSession: () => {
    if (globalConversationLogger) {
      globalConversationLogger.endSession();
    }
  },

  getCurrentSession: () => {
    return globalConversationLogger
      ? globalConversationLogger.getCurrentSession()
      : null;
  },

  isLoggingEnabled: () => {
    return globalConversationLogger
      ? globalConversationLogger.isLoggingEnabled()
      : false;
  },
};
