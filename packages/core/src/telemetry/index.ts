/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

export enum TelemetryTarget {
  GCP = 'gcp',
  LOCAL = 'local',
  SII = 'sii',
}

const DEFAULT_TELEMETRY_TARGET = TelemetryTarget.LOCAL;
const DEFAULT_OTLP_ENDPOINT = 'http://localhost:4317';

export { SpanStatusCode, ValueType } from '@opentelemetry/api';
export { SemanticAttributes } from '@opentelemetry/semantic-conventions';
export {
    logApiError, logApiRequest, logApiResponse, logCliConfiguration, logFlashFallback, logToolCall, logUserPrompt
} from './loggers.js';
export {
    initializeTelemetry, isTelemetrySdkInitialized, shutdownTelemetry
} from './sdk.js';
export {
    ApiErrorEvent, ApiRequestEvent, ApiResponseEvent, EndSessionEvent, FlashFallbackEvent, StartSessionEvent, TelemetryEvent, ToolCallEvent, UserPromptEvent
} from './types.js';
export * from './uiTelemetry.js';
export { DEFAULT_OTLP_ENDPOINT, DEFAULT_TELEMETRY_TARGET };

