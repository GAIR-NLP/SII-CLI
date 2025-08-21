/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { LogAttributes, LogRecord, logs } from '@opentelemetry/api-logs';
import { SemanticAttributes } from '@opentelemetry/semantic-conventions';
import { Config } from '../config/config.js';
import { safeJsonStringify } from '../utils/safeJsonStringify.js';
import { CentralizedTelemetryLogger } from './centralizedLogger.js';
import {
    EVENT_API_ERROR,
    EVENT_API_REQUEST,
    EVENT_API_RESPONSE,
    EVENT_CLI_CONFIG,
    EVENT_CLI_START,
    EVENT_CONFIG_CHANGE,
    EVENT_ERROR,
    EVENT_FLASH_DECIDED_TO_CONTINUE,
    EVENT_FLASH_FALLBACK,
    EVENT_MALFORMED_JSON_RESPONSE,
    EVENT_NEXT_SPEAKER_CHECK,
    EVENT_SESSION_END,
    EVENT_SESSION_START,
    EVENT_SLASH_COMMAND,
    EVENT_TOOL_CALL,
    EVENT_USER_PROMPT,
    SERVICE_NAME,
} from './constants.js';
import {
    recordApiErrorMetrics,
    recordApiResponseMetrics,
    recordToolCallMetrics
} from './metrics.js';
import { isTelemetrySdkInitialized } from './sdk.js';
import {
    ApiErrorEvent,
    ApiRequestEvent,
    ApiResponseEvent,
    CliStartEvent,
    ConfigChangeEvent,
    ErrorEvent,
    FlashDecidedToContinueEvent,
    FlashFallbackEvent,
    LoopDetectedEvent,
    MalformedJsonResponseEvent,
    NextSpeakerCheckEvent,
    SessionEndEvent,
    SessionStartEvent,
    SlashCommandEvent,
    StartSessionEvent,
    ToolCallEvent,
    UserPromptEvent,
} from './types.js';
import { UiEvent, uiTelemetryService } from './uiTelemetry.js';

const shouldLogUserPrompts = (config: Config): boolean =>
  config.getTelemetryLogPromptsEnabled();

/**
 * 写入集中式遥测日志
 */
function writeToCentralizedLog(config: Config, logData: any): void {
  if (
    !config.getTelemetryEnabled() ||
    !config.getTelemetryCentralizedLogging()
  ) {
    return;
  }

  try {
    const logger = CentralizedTelemetryLogger.getInstance(
      config.getTelemetrySettings(),
    );
    logger.writeLogEntry(safeJsonStringify(logData));
  } catch (error) {
    // 静默失败，不影响主要功能
    // 仅在调试模式下输出警告
    if (process.env.NODE_ENV === 'development' || process.env.DEBUG) {
      console.warn('Failed to write to centralized telemetry log:', error);
    }
  }
}

function getCommonAttributes(config: Config): LogAttributes {
  return {
    'session.id': config.getSessionId(),
  };
}

export function logCliConfiguration(
  config: Config,
  event: StartSessionEvent,
): void {
  if (!isTelemetrySdkInitialized()) return;

  const attributes: LogAttributes = {
    ...getCommonAttributes(config),
    'event.name': EVENT_CLI_CONFIG,
    'event.timestamp': new Date().toISOString(),
    model: event.model,
    embedding_model: event.embedding_model,
    sandbox_enabled: event.sandbox_enabled,
    core_tools_enabled: event.core_tools_enabled,
    approval_mode: event.approval_mode,
    api_key_enabled: event.api_key_enabled,
    vertex_ai_enabled: event.vertex_ai_enabled,
    log_user_prompts_enabled: event.telemetry_log_user_prompts_enabled,
    file_filtering_respect_git_ignore: event.file_filtering_respect_git_ignore,
    debug_mode: event.debug_enabled,
    mcp_servers: event.mcp_servers,
  };

  const logger = logs.getLogger(SERVICE_NAME);
  const logRecord: LogRecord = {
    body: 'CLI configuration loaded.',
    attributes,
  };
  logger.emit(logRecord);
}

export function logUserPrompt(config: Config, event: UserPromptEvent): void {
  const attributes: LogAttributes = {
    ...getCommonAttributes(config),
    'event.name': EVENT_USER_PROMPT,
    'event.timestamp': new Date().toISOString(),
    prompt_length: event.prompt_length,
  };

  if (shouldLogUserPrompts(config)) {
    attributes.prompt = event.prompt;
  }

  // 写入集中式日志
  writeToCentralizedLog(config, attributes);

  if (!isTelemetrySdkInitialized()) return;

  const logger = logs.getLogger(SERVICE_NAME);
  const logRecord: LogRecord = {
    body: `User prompt. Length: ${event.prompt_length}.`,
    attributes,
  };
  logger.emit(logRecord);
}

export function logToolCall(config: Config, event: ToolCallEvent): void {
  const uiEvent = {
    ...event,
    'event.name': EVENT_TOOL_CALL,
    'event.timestamp': new Date().toISOString(),
  } as UiEvent;
  uiTelemetryService.addEvent(uiEvent);
  if (!isTelemetrySdkInitialized()) return;

  const attributes: LogAttributes = {
    ...getCommonAttributes(config),
    ...event,
    'event.name': EVENT_TOOL_CALL,
    'event.timestamp': new Date().toISOString(),
    function_args: safeJsonStringify(event.function_args, 2),
  };
  if (event.error) {
    attributes['error.message'] = event.error;
    if (event.error_type) {
      attributes['error.type'] = event.error_type;
    }
  }

  const logger = logs.getLogger(SERVICE_NAME);
  const logRecord: LogRecord = {
    body: `Tool call: ${event.function_name}${event.decision ? `. Decision: ${event.decision}` : ''}. Success: ${event.success}. Duration: ${event.duration_ms}ms.`,
    attributes,
  };
  logger.emit(logRecord);
  recordToolCallMetrics(
    config,
    event.function_name,
    event.duration_ms,
    event.success,
    event.decision,
  );
}

export function logApiRequest(config: Config, event: ApiRequestEvent): void {
  if (!isTelemetrySdkInitialized()) return;

  const attributes: LogAttributes = {
    ...getCommonAttributes(config),
    ...event,
    'event.name': EVENT_API_REQUEST,
    'event.timestamp': new Date().toISOString(),
  };

  const logger = logs.getLogger(SERVICE_NAME);
  const logRecord: LogRecord = {
    body: `API request to ${event.model}.`,
    attributes,
  };
  logger.emit(logRecord);
}

export function logFlashFallback(
  config: Config,
  event: FlashFallbackEvent,
): void {
  if (!isTelemetrySdkInitialized()) return;

  const attributes: LogAttributes = {
    ...getCommonAttributes(config),
    ...event,
    'event.name': EVENT_FLASH_FALLBACK,
    'event.timestamp': new Date().toISOString(),
  };

  const logger = logs.getLogger(SERVICE_NAME);
  const logRecord: LogRecord = {
    body: `Switching to flash as Fallback.`,
    attributes,
  };
  logger.emit(logRecord);
}

export function logApiError(config: Config, event: ApiErrorEvent): void {
  const uiEvent = {
    ...event,
    'event.name': EVENT_API_ERROR,
    'event.timestamp': new Date().toISOString(),
  } as UiEvent;
  uiTelemetryService.addEvent(uiEvent);
  if (!isTelemetrySdkInitialized()) return;

  const attributes: LogAttributes = {
    ...getCommonAttributes(config),
    ...event,
    'event.name': EVENT_API_ERROR,
    'event.timestamp': new Date().toISOString(),
    ['error.message']: event.error,
    model_name: event.model,
    duration: event.duration_ms,
  };

  if (event.error_type) {
    attributes['error.type'] = event.error_type;
  }
  if (typeof event.status_code === 'number') {
    attributes[SemanticAttributes.HTTP_STATUS_CODE] = event.status_code;
  }

  const logger = logs.getLogger(SERVICE_NAME);
  const logRecord: LogRecord = {
    body: `API error for ${event.model}. Error: ${event.error}. Duration: ${event.duration_ms}ms.`,
    attributes,
  };
  logger.emit(logRecord);
  recordApiErrorMetrics(
    config,
    event.model,
    event.duration_ms,
    event.status_code,
    event.error_type,
  );
}

export function logApiResponse(config: Config, event: ApiResponseEvent): void {
  const uiEvent = {
    ...event,
    'event.name': EVENT_API_RESPONSE,
    'event.timestamp': new Date().toISOString(),
  } as UiEvent;

  // Ensure uiTelemetryService is configured with the current config
  uiTelemetryService.setConfig(config);

  uiTelemetryService.addEvent(uiEvent);
  if (!isTelemetrySdkInitialized()) return;
  // Extract tool_calls separately to avoid type issues with logging
  const { tool_calls, ...eventWithoutToolCalls } = event;

  const attributes: LogAttributes = {
    ...getCommonAttributes(config),
    ...eventWithoutToolCalls,
    'event.name': EVENT_API_RESPONSE,
    'event.timestamp': new Date().toISOString(),
    // Convert tool_calls to string for logging if present
    ...(tool_calls && { tool_calls_count: tool_calls.length }),
  };
  if (event.response_text) {
    attributes.response_text = event.response_text;
  }
  if (event.error) {
    attributes['error.message'] = event.error;
  } else if (event.status_code) {
    if (typeof event.status_code === 'number') {
      attributes[SemanticAttributes.HTTP_STATUS_CODE] = event.status_code;
    }
  }

  const logger = logs.getLogger(SERVICE_NAME);
  const logRecord: LogRecord = {
    body: `API response from ${event.model}. Status: ${event.status_code || 'N/A'}. Duration: ${event.duration_ms}ms.`,
    attributes,
  };
  logger.emit(logRecord);
  recordApiResponseMetrics(
    config,
    event.model,
    event.duration_ms,
    event.status_code,
    event.error,
  );

  // CRITICAL FIX: Remove duplicate token recording
  // Token metrics are already recorded by UiTelemetryService.processApiResponse()
  // to avoid double-counting the same tokens
  console.debug(`📊 API response metrics recorded for ${event.model}, tokens handled by UiTelemetryService`);
}

export function logLoopDetected(
  config: Config,
  event: LoopDetectedEvent,
): void {
  if (!isTelemetrySdkInitialized()) return;

  const attributes: LogAttributes = {
    ...getCommonAttributes(config),
    ...event,
  };

  const logger = logs.getLogger(SERVICE_NAME);
  const logRecord: LogRecord = {
    body: `Loop detected. Type: ${event.loop_type}.`,
    attributes,
  };
  logger.emit(logRecord);
}

// 新增的日志记录函数
export function logSessionStart(
  config: Config,
  event: SessionStartEvent,
): void {
  const attributes: LogAttributes = {
    ...getCommonAttributes(config),
    'event.name': EVENT_SESSION_START,
    'event.timestamp': event['event.timestamp'],
    session_id: event.session_id,
    cli_version: event.cli_version,
    node_version: event.node_version,
    platform: event.platform,
    working_directory: event.working_directory,
    command_line_args: JSON.stringify(event.command_line_args),
  };

  // 写入集中式日志
  writeToCentralizedLog(config, attributes);

  if (!isTelemetrySdkInitialized()) return;

  const logger = logs.getLogger(SERVICE_NAME);
  logger.emit({
    body: `Session started. CLI version: ${event.cli_version}, Platform: ${event.platform}`,
    attributes,
  } as LogRecord);
}

export function logSessionEnd(config: Config, event: SessionEndEvent): void {
  const attributes: LogAttributes = {
    ...getCommonAttributes(config),
    'event.name': EVENT_SESSION_END,
    'event.timestamp': event['event.timestamp'],
    session_id: event.session_id,
    duration_ms: event.duration_ms,
    exit_code: event.exit_code,
    total_prompts: event.total_prompts,
    total_tool_calls: event.total_tool_calls,
    total_api_requests: event.total_api_requests,
  };

  // 写入集中式日志
  writeToCentralizedLog(config, attributes);

  if (!isTelemetrySdkInitialized()) return;

  const logger = logs.getLogger(SERVICE_NAME);
  logger.emit({
    body: `Session ended. Duration: ${event.duration_ms}ms, Prompts: ${event.total_prompts}, Tools: ${event.total_tool_calls}`,
    attributes,
  } as LogRecord);
}

export function logCliStart(config: Config, event: CliStartEvent): void {
  const attributes: LogAttributes = {
    ...getCommonAttributes(config),
    'event.name': EVENT_CLI_START,
    'event.timestamp': event['event.timestamp'],
    session_id: event.session_id,
    startup_time_ms: event.startup_time_ms,
    config_loaded: event.config_loaded,
    telemetry_enabled: event.telemetry_enabled,
    memory_files_found: event.memory_files_found,
  };

  // 写入集中式日志
  writeToCentralizedLog(config, attributes);

  if (!isTelemetrySdkInitialized()) return;

  const logger = logs.getLogger(SERVICE_NAME);
  logger.emit({
    body: `CLI started. Startup time: ${event.startup_time_ms}ms, Memory files: ${event.memory_files_found}`,
    attributes,
  } as LogRecord);
}

export function logConfigChange(
  config: Config,
  event: ConfigChangeEvent,
): void {
  const attributes: LogAttributes = {
    ...getCommonAttributes(config),
    'event.name': EVENT_CONFIG_CHANGE,
    'event.timestamp': event['event.timestamp'],
    session_id: event.session_id,
    config_key: event.config_key,
    old_value: JSON.stringify(event.old_value),
    new_value: JSON.stringify(event.new_value),
    scope: event.scope,
  };

  // 写入集中式日志
  writeToCentralizedLog(config, attributes);

  if (!isTelemetrySdkInitialized()) return;

  const logger = logs.getLogger(SERVICE_NAME);
  logger.emit({
    body: `Configuration changed. Key: ${event.config_key}, Scope: ${event.scope}`,
    attributes,
  } as LogRecord);
}

export function logError(config: Config, event: ErrorEvent): void {
  const attributes: LogAttributes = {
    ...getCommonAttributes(config),
    'event.name': EVENT_ERROR,
    'event.timestamp': event['event.timestamp'],
    session_id: event.session_id,
    error_type: event.error_type,
    error_message: event.error_message,
    stack_trace: event.stack_trace,
    context: event.context ? JSON.stringify(event.context) : undefined,
  };

  // 写入集中式日志
  writeToCentralizedLog(config, attributes);

  if (!isTelemetrySdkInitialized()) return;

  const logger = logs.getLogger(SERVICE_NAME);
  logger.emit({
    body: `Error occurred. Type: ${event.error_type}, Message: ${event.error_message}`,
    attributes,
  } as LogRecord);
}

export function logFlashDecidedToContinue(
  config: Config,
  event: FlashDecidedToContinueEvent,
): void {
  if (!isTelemetrySdkInitialized()) return;

  const attributes: LogAttributes = {
    ...getCommonAttributes(config),
    ...event,
    'event.name': EVENT_FLASH_DECIDED_TO_CONTINUE,
  };

  const logger = logs.getLogger(SERVICE_NAME);
  const logRecord: LogRecord = {
    body: `Flash decided to continue.`,
    attributes,
  };
  logger.emit(logRecord);
}

export function logNextSpeakerCheck(
  config: Config,
  event: NextSpeakerCheckEvent,
): void {
  if (!isTelemetrySdkInitialized()) return;

  const attributes: LogAttributes = {
    ...getCommonAttributes(config),
    ...event,
    'event.name': EVENT_NEXT_SPEAKER_CHECK,
  };

  const logger = logs.getLogger(SERVICE_NAME);
  const logRecord: LogRecord = {
    body: `Next speaker check. Finish reason: ${event.finish_reason}. Result: ${event.result}.`,
    attributes,
  };
  logger.emit(logRecord);
}

export function logSlashCommand(
  config: Config,
  event: SlashCommandEvent,
): void {
  if (!isTelemetrySdkInitialized()) return;

  const attributes: LogAttributes = {
    ...getCommonAttributes(config),
    ...event,
    'event.name': EVENT_SLASH_COMMAND,
  };

  const logger = logs.getLogger(SERVICE_NAME);
  const logRecord: LogRecord = {
    body: `Slash command: ${event.command}${event.subcommand ? ` ${event.subcommand}` : ''}.`,
    attributes,
  };
  logger.emit(logRecord);
}

export function logMalformedJsonResponse(
  config: Config,
  event: MalformedJsonResponseEvent,
): void {
  if (!isTelemetrySdkInitialized()) return;

  const attributes: LogAttributes = {
    ...getCommonAttributes(config),
    ...event,
    'event.name': EVENT_MALFORMED_JSON_RESPONSE,
  };

  const logger = logs.getLogger(SERVICE_NAME);
  const logRecord: LogRecord = {
    body: `Malformed JSON response from ${event.model}.`,
    attributes,
  };
  logger.emit(logRecord);
}
