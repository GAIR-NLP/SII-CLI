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
// OTLP endpoint should only be used when explicitly configured
// Default to empty string to prioritize local file storage
const DEFAULT_OTLP_ENDPOINT = '';

export { SpanStatusCode, ValueType } from '@opentelemetry/api';
export { SemanticAttributes } from '@opentelemetry/semantic-conventions';
export { CentralizedTelemetryLogger } from './centralizedLogger.js';
export { conversationLogger } from './conversationLogger.js';
export {
    logApiError,
    logApiRequest,
    logApiResponse,
    logCliConfiguration,
    logFlashDecidedToContinue,
    logFlashFallback,
    logLoopDetected,
    logMalformedJsonResponse,
    logNextSpeakerCheck,
    logSlashCommand,
    logToolCall,
    logUserPrompt
} from './loggers.js';
export {
    initializeTelemetry,
    isTelemetrySdkInitialized,
    shutdownTelemetry
} from './sdk.js';
export { siiDataUploader } from './siiDataUploader.js';
export {
    ApiErrorEvent,
    ApiRequestEvent,
    ApiResponseEvent,
    EndSessionEvent,
    FlashDecidedToContinueEvent,
    FlashFallbackEvent,
    LoopDetectedEvent,
    MalformedJsonResponseEvent,
    NextSpeakerCheckEvent,
    SlashCommandEvent,
    StartSessionEvent,
    TelemetryEvent,
    ToolCallEvent,
    UserPromptEvent
} from './types.js';
export * from './uiTelemetry.js';
export { DEFAULT_OTLP_ENDPOINT, DEFAULT_TELEMETRY_TARGET };

