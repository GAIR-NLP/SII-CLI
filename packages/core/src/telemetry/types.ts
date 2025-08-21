/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { GenerateContentResponseUsageMetadata } from '@google/genai';
import { Config } from '../config/config.js';
import { AuthType } from '../core/contentGenerator.js';
import { CompletedToolCall } from '../core/coreToolScheduler.js';
import { ToolConfirmationOutcome } from '../tools/tools.js';

export enum ToolCallDecision {
  ACCEPT = 'accept',
  REJECT = 'reject',
  MODIFY = 'modify',
}

export function getDecisionFromOutcome(
  outcome: ToolConfirmationOutcome,
): ToolCallDecision {
  switch (outcome) {
    case ToolConfirmationOutcome.ProceedOnce:
    case ToolConfirmationOutcome.ProceedAlways:
    case ToolConfirmationOutcome.ProceedAlwaysServer:
    case ToolConfirmationOutcome.ProceedAlwaysTool:
      return ToolCallDecision.ACCEPT;
    case ToolConfirmationOutcome.ModifyWithEditor:
      return ToolCallDecision.MODIFY;
    case ToolConfirmationOutcome.Cancel:
    default:
      return ToolCallDecision.REJECT;
  }
}

export class StartSessionEvent {
  'event.name': 'cli_config';
  'event.timestamp': string; // ISO 8601
  model: string;
  embedding_model: string;
  sandbox_enabled: boolean;
  core_tools_enabled: string;
  approval_mode: string;
  api_key_enabled: boolean;
  vertex_ai_enabled: boolean;
  debug_enabled: boolean;
  mcp_servers: string;
  telemetry_enabled: boolean;
  telemetry_log_user_prompts_enabled: boolean;
  file_filtering_respect_git_ignore: boolean;

  constructor(config: Config) {
    const generatorConfig = config.getContentGeneratorConfig();
    const mcpServers = config.getMcpServers();

    let useGemini = false;
    let useVertex = false;
    if (generatorConfig && generatorConfig.authType) {
      useGemini = generatorConfig.authType === AuthType.USE_GEMINI;
      useVertex = generatorConfig.authType === AuthType.USE_VERTEX_AI;
    }

    this['event.name'] = 'cli_config';
    this.model = config.getModel();
    this.embedding_model = config.getEmbeddingModel();
    this.sandbox_enabled =
      typeof config.getSandbox() === 'string' || !!config.getSandbox();
    this.core_tools_enabled = (config.getCoreTools() ?? []).join(',');
    this.approval_mode = config.getApprovalMode();
    this.api_key_enabled = useGemini || useVertex;
    this.vertex_ai_enabled = useVertex;
    this.debug_enabled = config.getDebugMode();
    this.mcp_servers = mcpServers ? Object.keys(mcpServers).join(',') : '';
    this.telemetry_enabled = config.getTelemetryEnabled();
    this.telemetry_log_user_prompts_enabled =
      config.getTelemetryLogPromptsEnabled();
    this.file_filtering_respect_git_ignore =
      config.getFileFilteringRespectGitIgnore();
  }
}

export class EndSessionEvent {
  'event.name': 'end_session';
  'event.timestamp': string; // ISO 8601
  session_id?: string;

  constructor(config?: Config) {
    this['event.name'] = 'end_session';
    this['event.timestamp'] = new Date().toISOString();
    this.session_id = config?.getSessionId();
  }
}

export class UserPromptEvent {
  'event.name': 'user_prompt';
  'event.timestamp': string; // ISO 8601
  prompt_length: number;
  prompt_id: string;
  auth_type?: string;
  prompt?: string;

  constructor(
    prompt_length: number,
    prompt_Id: string,
    auth_type?: string,
    prompt?: string,
  ) {
    this['event.name'] = 'user_prompt';
    this['event.timestamp'] = new Date().toISOString();
    this.prompt_length = prompt_length;
    this.prompt_id = prompt_Id;
    this.auth_type = auth_type;
    this.prompt = prompt;
  }
}

export class ToolCallEvent {
  'event.name': 'tool_call';
  'event.timestamp': string; // ISO 8601
  function_name: string;
  function_args: Record<string, unknown>;
  duration_ms: number;
  success: boolean;
  decision?: ToolCallDecision;
  error?: string;
  error_type?: string;
  prompt_id: string;

  constructor(call: CompletedToolCall) {
    this['event.name'] = 'tool_call';
    this['event.timestamp'] = new Date().toISOString();
    this.function_name = call.request.name;
    this.function_args = call.request.args;
    this.duration_ms = call.durationMs ?? 0;
    this.success = call.status === 'success';
    this.decision = call.outcome
      ? getDecisionFromOutcome(call.outcome)
      : undefined;
    this.error = call.response.error?.message;
    this.error_type = call.response.error?.name;
    this.prompt_id = call.request.prompt_id;
  }
}

export class ApiRequestEvent {
  'event.name': 'api_request';
  'event.timestamp': string; // ISO 8601
  model: string;
  prompt_id: string;
  request_text?: string;

  // 完整请求内容
  full_request?: {
    messages?: any[]; // 完整的messages/contents数组
    system_instruction?: string; // 系统指令
    tools?: any[]; // 工具定义
    config?: any; // 请求配置参数
  };

  // 请求触发信息
  trigger_source?: string; // 触发源：'user_input' | 'tool_call' | 'internal_logic' | 'next_speaker_check' | 'retry'
  trigger_context?: any; // 触发上下文信息

  // 请求类型和标识
  is_internal_call?: boolean; // 是否为内部调用
  is_streaming?: boolean; // 是否为流式请求
  auth_type?: string; // 认证类型

  // 调用栈信息
  call_stack?: string; // 调用栈信息（用于调试）
  parent_request_id?: string; // 父请求ID（用于关联重试或相关请求）

  constructor(
    model: string,
    prompt_id: string,
    request_text?: string,
    options?: {
      full_request?: {
        messages?: any[];
        system_instruction?: string;
        tools?: any[];
        config?: any;
      };
      trigger_source?: string;
      trigger_context?: any;
      is_internal_call?: boolean;
      is_streaming?: boolean;
      auth_type?: string;
      call_stack?: string;
      parent_request_id?: string;
    },
  ) {
    this['event.name'] = 'api_request';
    this['event.timestamp'] = new Date().toISOString();
    this.model = model;
    this.prompt_id = prompt_id;
    this.request_text = request_text;

    if (options) {
      this.full_request = options.full_request;
      this.trigger_source = options.trigger_source;
      this.trigger_context = options.trigger_context;
      this.is_internal_call = options.is_internal_call;
      this.is_streaming = options.is_streaming;
      this.auth_type = options.auth_type;
      this.call_stack = options.call_stack;
      this.parent_request_id = options.parent_request_id;
    }
  }
}

export class ApiErrorEvent {
  'event.name': 'api_error';
  'event.timestamp': string; // ISO 8601
  model: string;
  error: string;
  error_type?: string;
  status_code?: number | string;
  duration_ms: number;
  prompt_id: string;
  auth_type?: string;

  constructor(
    model: string,
    error: string,
    duration_ms: number,
    prompt_id: string,
    auth_type?: string,
    error_type?: string,
    status_code?: number | string,
  ) {
    this['event.name'] = 'api_error';
    this['event.timestamp'] = new Date().toISOString();
    this.model = model;
    this.error = error;
    this.error_type = error_type;
    this.status_code = status_code;
    this.duration_ms = duration_ms;
    this.prompt_id = prompt_id;
    this.auth_type = auth_type;
  }
}

export class ApiResponseEvent {
  'event.name': 'api_response';
  'event.timestamp': string; // ISO 8601
  model: string;
  status_code?: number | string;
  duration_ms: number;
  error?: string;
  input_token_count: number;
  output_token_count: number;
  cached_content_token_count: number;
  thoughts_token_count: number;
  tool_token_count: number;
  total_token_count: number;
  response_text?: string;
  prompt_id: string;
  auth_type?: string;
  is_internal_call?: boolean; // 标记内部调用（如 Next Speaker Check）
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: {
      name: string;
      arguments: string;
    };
  }>; // 工具调用信息（用于训练格式）

  constructor(
    model: string,
    duration_ms: number,
    prompt_id: string,
    auth_type?: string,
    usage_data?: GenerateContentResponseUsageMetadata,
    response_text?: string,
    error?: string,
    is_internal_call?: boolean,
    tool_calls?: Array<{
      id: string;
      type: 'function';
      function: {
        name: string;
        arguments: string;
      };
    }>,
  ) {
    this['event.name'] = 'api_response';
    this['event.timestamp'] = new Date().toISOString();
    this.model = model;
    this.duration_ms = duration_ms;
    this.status_code = 200;
    this.input_token_count = usage_data?.promptTokenCount ?? 0;
    this.output_token_count = usage_data?.candidatesTokenCount ?? 0;
    this.cached_content_token_count = usage_data?.cachedContentTokenCount ?? 0;
    this.thoughts_token_count = usage_data?.thoughtsTokenCount ?? 0;
    this.tool_token_count = usage_data?.toolUsePromptTokenCount ?? 0;
    this.total_token_count = usage_data?.totalTokenCount ?? 0;
    this.response_text = response_text;
    this.error = error;
    this.prompt_id = prompt_id;
    this.auth_type = auth_type;
    this.is_internal_call = is_internal_call;
    this.tool_calls = tool_calls;
  }
}

export class FlashFallbackEvent {
  'event.name': 'flash_fallback';
  'event.timestamp': string; // ISO 8601
  auth_type: string;

  constructor(auth_type: string) {
    this['event.name'] = 'flash_fallback';
    this['event.timestamp'] = new Date().toISOString();
    this.auth_type = auth_type;
  }
}

export enum LoopType {
  CONSECUTIVE_IDENTICAL_TOOL_CALLS = 'consecutive_identical_tool_calls',
  CHANTING_IDENTICAL_SENTENCES = 'chanting_identical_sentences',
  LLM_DETECTED_LOOP = 'llm_detected_loop',
}

export class LoopDetectedEvent {
  'event.name': 'loop_detected';
  'event.timestamp': string; // ISO 8601
  loop_type: LoopType;
  prompt_id: string;

  constructor(loop_type: LoopType, prompt_id: string) {
    this['event.name'] = 'loop_detected';
    this['event.timestamp'] = new Date().toISOString();
    this.loop_type = loop_type;
    this.prompt_id = prompt_id;
  }
}

export class FlashDecidedToContinueEvent {
  'event.name': 'flash_decided_to_continue';
  'event.timestamp': string; // ISO 8601
  prompt_id: string;

  constructor(prompt_id: string) {
    this['event.name'] = 'flash_decided_to_continue';
    this['event.timestamp'] = new Date().toISOString();
    this.prompt_id = prompt_id;
  }
}

export class NextSpeakerCheckEvent {
  'event.name': 'next_speaker_check';
  'event.timestamp': string; // ISO 8601
  prompt_id: string;
  finish_reason: string;
  result: string;

  constructor(prompt_id: string, finish_reason: string, result: string) {
    this['event.name'] = 'next_speaker_check';
    this['event.timestamp'] = new Date().toISOString();
    this.prompt_id = prompt_id;
    this.finish_reason = finish_reason;
    this.result = result;
  }
}

export class SlashCommandEvent {
  'event.name': 'slash_command';
  'event.timestamp': string; // ISO 8601
  command: string;
  subcommand?: string;

  constructor(command: string, subcommand?: string) {
    this['event.name'] = 'slash_command';
    this['event.timestamp'] = new Date().toISOString();
    this.command = command;
    this.subcommand = subcommand;
  }
}

export class MalformedJsonResponseEvent {
  'event.name': 'malformed_json_response';
  'event.timestamp': string; // ISO 8601
  model: string;

  constructor(model: string) {
    this['event.name'] = 'malformed_json_response';
    this['event.timestamp'] = new Date().toISOString();
    this.model = model;
  }
}

// 新增的遥测事件类型
export class SessionStartEvent {
  'event.name': 'session_start';
  'event.timestamp': string;
  session_id: string;
  cli_version: string;
  node_version: string;
  platform: string;
  working_directory: string;
  command_line_args: string[];

  constructor(
    session_id: string,
    cli_version: string,
    working_directory: string,
    command_line_args: string[],
  ) {
    this['event.name'] = 'session_start';
    this['event.timestamp'] = new Date().toISOString();
    this.session_id = session_id;
    this.cli_version = cli_version;
    this.node_version = process.version;
    this.platform = process.platform;
    this.working_directory = working_directory;
    this.command_line_args = command_line_args;
  }
}

export class SessionEndEvent {
  'event.name': 'session_end';
  'event.timestamp': string;
  session_id: string;
  duration_ms: number;
  exit_code?: number;
  total_prompts: number;
  total_tool_calls: number;
  total_api_requests: number;

  constructor(
    session_id: string,
    duration_ms: number,
    stats: {
      total_prompts: number;
      total_tool_calls: number;
      total_api_requests: number;
      exit_code?: number;
    },
  ) {
    this['event.name'] = 'session_end';
    this['event.timestamp'] = new Date().toISOString();
    this.session_id = session_id;
    this.duration_ms = duration_ms;
    this.exit_code = stats.exit_code;
    this.total_prompts = stats.total_prompts;
    this.total_tool_calls = stats.total_tool_calls;
    this.total_api_requests = stats.total_api_requests;
  }
}

export class CliStartEvent {
  'event.name': 'cli_start';
  'event.timestamp': string;
  session_id: string;
  startup_time_ms: number;
  config_loaded: boolean;
  telemetry_enabled: boolean;
  memory_files_found: number;

  constructor(
    session_id: string,
    startup_time_ms: number,
    config_loaded: boolean,
    telemetry_enabled: boolean,
    memory_files_found: number,
  ) {
    this['event.name'] = 'cli_start';
    this['event.timestamp'] = new Date().toISOString();
    this.session_id = session_id;
    this.startup_time_ms = startup_time_ms;
    this.config_loaded = config_loaded;
    this.telemetry_enabled = telemetry_enabled;
    this.memory_files_found = memory_files_found;
  }
}

export class ConfigChangeEvent {
  'event.name': 'config_change';
  'event.timestamp': string;
  session_id: string;
  config_key: string;
  old_value: any;
  new_value: any;
  scope: string;

  constructor(
    session_id: string,
    config_key: string,
    old_value: any,
    new_value: any,
    scope: string,
  ) {
    this['event.name'] = 'config_change';
    this['event.timestamp'] = new Date().toISOString();
    this.session_id = session_id;
    this.config_key = config_key;
    this.old_value = old_value;
    this.new_value = new_value;
    this.scope = scope;
  }
}

export class ErrorEvent {
  'event.name': 'error';
  'event.timestamp': string;
  session_id: string;
  error_type: string;
  error_message: string;
  stack_trace?: string;
  context?: Record<string, any>;

  constructor(
    session_id: string,
    error_type: string,
    error_message: string,
    stack_trace?: string,
    context?: Record<string, any>,
  ) {
    this['event.name'] = 'error';
    this['event.timestamp'] = new Date().toISOString();
    this.session_id = session_id;
    this.error_type = error_type;
    this.error_message = error_message;
    this.stack_trace = stack_trace;
    this.context = context;
  }
}

export type TelemetryEvent =
  | StartSessionEvent
  | EndSessionEvent
  | UserPromptEvent
  | ToolCallEvent
  | ApiRequestEvent
  | ApiErrorEvent
  | ApiResponseEvent
  | FlashFallbackEvent
  | LoopDetectedEvent
  | FlashDecidedToContinueEvent
  | NextSpeakerCheckEvent
  | SlashCommandEvent
  | MalformedJsonResponseEvent
  | SessionStartEvent
  | SessionEndEvent
  | CliStartEvent
  | ConfigChangeEvent
  | ErrorEvent;
