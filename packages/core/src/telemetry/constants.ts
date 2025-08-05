/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

export const SERVICE_NAME = 'sii-cli';

export const EVENT_USER_PROMPT = 'sii-cli.user_prompt';
export const EVENT_TOOL_CALL = 'sii-cli.tool_call';
export const EVENT_API_REQUEST = 'sii-cli.api_request';
export const EVENT_API_ERROR = 'sii-cli.api_error';
export const EVENT_API_RESPONSE = 'sii-cli.api_response';
export const EVENT_CLI_CONFIG = 'sii-cli.config';
export const EVENT_FLASH_FALLBACK = 'sii-cli.flash_fallback';
export const EVENT_FLASH_DECIDED_TO_CONTINUE =
  'sii-cli.flash_decided_to_continue';
export const EVENT_NEXT_SPEAKER_CHECK = 'sii-cli.next_speaker_check';
export const EVENT_SLASH_COMMAND = 'sii-cli.slash_command';
export const EVENT_MALFORMED_JSON_RESPONSE = 'sii-cli.malformed_json_response';
export const EVENT_LOOP_DETECTED = 'sii-cli.loop_detected';

// 新增的遥测事件
export const EVENT_SESSION_START = 'sii-cli.session_start';
export const EVENT_SESSION_END = 'sii-cli.session_end';
export const EVENT_CLI_START = 'sii-cli.cli_start';
export const EVENT_CLI_END = 'sii-cli.cli_end';
export const EVENT_MEMORY_LOAD = 'sii-cli.memory_load';
export const EVENT_MEMORY_SAVE = 'sii-cli.memory_save';
export const EVENT_CONFIG_CHANGE = 'sii-cli.config_change';
export const EVENT_ERROR = 'sii-cli.error';
export const EVENT_PERFORMANCE = 'sii-cli.performance';

export const METRIC_TOOL_CALL_COUNT = 'sii-cli.tool.call.count';
export const METRIC_TOOL_CALL_LATENCY = 'sii-cli.tool.call.latency';
export const METRIC_API_REQUEST_COUNT = 'sii-cli.api.request.count';
export const METRIC_API_REQUEST_LATENCY = 'sii-cli.api.request.latency';
export const METRIC_TOKEN_USAGE = 'sii-cli.token.usage';
export const METRIC_SESSION_COUNT = 'sii-cli.session.count';
export const METRIC_FILE_OPERATION_COUNT = 'sii-cli.file.operation.count';
