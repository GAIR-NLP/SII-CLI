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
export const METRIC_TOOL_CALL_COUNT = 'sii-cli.tool.call.count';
export const METRIC_TOOL_CALL_LATENCY = 'sii-cli.tool.call.latency';
export const METRIC_API_REQUEST_COUNT = 'sii-cli.api.request.count';
export const METRIC_API_REQUEST_LATENCY = 'sii-cli.api.request.latency';
export const METRIC_TOKEN_USAGE = 'sii-cli.token.usage';
export const METRIC_SESSION_COUNT = 'sii-cli.session.count';
export const METRIC_FILE_OPERATION_COUNT = 'sii-cli.file.operation.count';
