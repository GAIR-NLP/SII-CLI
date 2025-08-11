/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Config } from '../config/config.js';
import {
  ApiRequestEvent,
  ApiResponseEvent,
  initializeTelemetry,
  logApiRequest,
  logApiResponse,
  logToolCall,
  logUserPrompt,
  shutdownTelemetry,
  ToolCallEvent,
  UserPromptEvent,
} from './index.js';
import { isTelemetrySdkInitialized } from './sdk.js';

// Debug infrastructure for test troubleshooting
const DEBUG_ENABLED = process.env.TELEMETRY_DEBUG === 'true';
const debugLogFile = `/tmp/telemetry-debug-${Date.now()}.log`;

function debugLog(message: string, data?: any): void {
  if (!DEBUG_ENABLED) return;

  const timestamp = new Date().toISOString();
  const logEntry = `[${timestamp}] ${message}${data ? '\n' + JSON.stringify(data, null, 2) : ''}\n`;

  // Use synchronous write to ensure logs are captured even if test fails
  try {
    writeFileSync(debugLogFile, logEntry, { flag: 'a' });
  } catch (e) {
    // Fallback to stdout if file write fails
    process.stdout.write(`DEBUG: ${logEntry}`);
  }
}

describe('Telemetry Integration Tests', () => {
  let testDir: string;
  let telemetryFile: string;
  let mockConfig: Config;

  beforeEach(async () => {
    debugLog('=== BEFOREEACH START ===');
    debugLog('Initial SDK state', { initialized: isTelemetrySdkInitialized() });

    // Ensure clean state by forcing shutdown and waiting for completion
    if (isTelemetrySdkInitialized()) {
      debugLog('Shutting down existing SDK');
      await shutdownTelemetry();
      // Wait longer to ensure complete shutdown
      await new Promise((resolve) => setTimeout(resolve, 300));
      debugLog('SDK shutdown complete', {
        initialized: isTelemetrySdkInitialized(),
      });
    }

    // Create a temporary directory for each test with more unique naming
    const timestamp = Date.now();
    const random = Math.random().toString(36).substring(2, 11);
    testDir = join(tmpdir(), `telemetry-test-${timestamp}-${random}`);
    mkdirSync(testDir, { recursive: true });
    telemetryFile = join(testDir, 'telemetry.log');

    // Create a mock config that enables telemetry with file output
    mockConfig = {
      getTelemetryEnabled: () => true,
      getTelemetryOutfile: () => telemetryFile,
      getTelemetryOtlpEndpoint: () => '', // Explicitly disable OTLP
      getTelemetryTarget: () => 'local' as any,
      getSessionId: () => `test-session-${timestamp}-${random}`, // Unique session ID
      getUsageStatisticsEnabled: () => false, // Disable usage statistics for tests
      getTelemetryLogPromptsEnabled: () => true, // Enable prompt logging for tests
    } as Config;

    // Initialize telemetry for each test
    debugLog('Initializing telemetry', {
      telemetryFile,
      sessionId: mockConfig.getSessionId(),
      enabled: mockConfig.getTelemetryEnabled(),
    });
    initializeTelemetry(mockConfig);

    // Wait longer for SDK initialization to complete
    await new Promise((resolve) => setTimeout(resolve, 500));
    debugLog('Post-initialization wait complete');

    // Verify SDK is initialized, with retry logic
    let retries = 3;
    while (retries > 0) {
      if (isTelemetrySdkInitialized()) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
      retries--;
    }

    if (!isTelemetrySdkInitialized()) {
      debugLog('SDK INITIALIZATION FAILED', { testDir, retries });
      throw new Error(
        `SDK failed to initialize after multiple attempts. Test dir: ${testDir}`,
      );
    }

    debugLog('=== BEFOREEACH COMPLETE ===', {
      sdkInitialized: isTelemetrySdkInitialized(),
      telemetryFile,
      testDir,
    });
  });

  afterEach(async () => {
    // Ensure telemetry is shut down, following original project pattern
    if (isTelemetrySdkInitialized()) {
      await shutdownTelemetry();
    }

    // Wait longer to ensure complete shutdown and resource cleanup
    await new Promise((resolve) => setTimeout(resolve, 300));

    // Clean up test directory
    if (existsSync(testDir)) {
      rmSync(testDir, { recursive: true, force: true });
    }
  });

  describe('SDK Initialization', () => {
    it('should initialize SDK correctly', async () => {
      expect(isTelemetrySdkInitialized()).toBe(true);
    });
  });

  describe('Tool Call Event Logging', () => {
    it('should log successful tool call events to file', async () => {
      const mockToolCall = {
        request: {
          callId: 'test-call-123',
          name: 'write_file',
          args: { path: 'test.txt', content: 'Hello World' },
          isClientInitiated: false,
          prompt_id: 'test-prompt-123',
        },
        response: {
          callId: 'test-call-123',
          responseParts: [{ text: 'File written successfully' }],
          resultDisplay: 'File written successfully',
          error: undefined,
        },
        tool: { name: 'write_file' } as any, // Mock tool
        status: 'success' as const,
        durationMs: 150,
      };
      const toolCallEvent = new ToolCallEvent(mockToolCall);

      debugLog('Logging tool call event', { event: toolCallEvent });
      logToolCall(mockConfig, toolCallEvent);

      // Give more time for the log to be written in batch mode
      await new Promise((resolve) => setTimeout(resolve, 1000));
      debugLog('Pre-shutdown SDK state', {
        initialized: isTelemetrySdkInitialized(),
      });

      // Force shutdown to flush logs
      await shutdownTelemetry();

      // Additional wait after shutdown to ensure file is written
      await new Promise((resolve) => setTimeout(resolve, 500));
      debugLog('Post-shutdown SDK state', {
        initialized: isTelemetrySdkInitialized(),
      });

      // Verify the file exists and contains the expected data
      debugLog('Checking telemetry file', {
        exists: existsSync(telemetryFile),
        path: telemetryFile,
      });
      expect(existsSync(telemetryFile)).toBe(true);

      const logContent = readFileSync(telemetryFile, 'utf-8');
      expect(logContent).toContain('sii-cli.tool_call');
      expect(logContent).toContain('write_file');
      expect(logContent).toContain('test-prompt-123');
      expect(logContent).toContain('"success": true');
      expect(logContent).toContain('"duration_ms": 150');
    });

    it('should log failed tool calls', async () => {
      // ErroredToolCall type doesn't have 'tool' property, only request, response, status, durationMs
      const mockFailedToolCall = {
        request: {
          callId: 'test-call-456',
          name: 'read_file',
          args: { path: 'nonexistent.txt' },
          isClientInitiated: false,
          prompt_id: 'test-prompt-456',
        },
        response: {
          callId: 'test-call-456',
          responseParts: [{ text: 'Error: File not found' }],
          resultDisplay: 'Error: File not found',
          error: new Error('File not found'),
        },
        status: 'error' as const,
        durationMs: 75,
      };
      const toolCallEvent = new ToolCallEvent(mockFailedToolCall);

      // Debug: Check if SDK is still initialized
      console.log(
        'SDK initialized before logToolCall:',
        isTelemetrySdkInitialized(),
      );
      console.log(
        'ToolCallEvent created:',
        JSON.stringify(toolCallEvent, null, 2),
      );

      logToolCall(mockConfig, toolCallEvent);
      await new Promise((resolve) => setTimeout(resolve, 500));
      await shutdownTelemetry();

      // Debug: Check file content
      const logContent = readFileSync(telemetryFile, 'utf-8');
      console.log('Log file content length:', logContent.length);
      console.log('Log file content preview:', logContent.substring(0, 200));

      expect(logContent).toContain('sii-cli.tool_call');
      expect(logContent).toContain('read_file');
      expect(logContent).toContain('"success": false');
      expect(logContent).toContain('"duration_ms": 75');
    });
  });

  describe('Multiple Events Sequence', () => {
    it('should log a complete user interaction sequence', async () => {
      // Simulate a typical user interaction sequence
      const sessionId = 'complete-session-test';

      // 1. User provides a prompt
      const promptText = 'Create a file with hello world';
      const userPrompt = new UserPromptEvent(
        promptText.length,
        sessionId,
        'openai',
        promptText,
      );
      logUserPrompt(mockConfig, userPrompt);

      // 2. API request is made
      const apiRequest = new ApiRequestEvent(
        'gpt-4',
        sessionId,
        'Create a file with hello world',
      );
      logApiRequest(mockConfig, apiRequest);

      // 3. API responds successfully
      const apiResponse = new ApiResponseEvent(
        'gpt-4',
        1500,
        sessionId,
        'openai',
      );
      logApiResponse(mockConfig, apiResponse);

      // 4. Tool is called successfully
      const mockSuccessfulToolCall = {
        request: {
          callId: 'test-call-sequence',
          name: 'write_file',
          args: { path: 'hello.txt', content: 'Hello World!' },
          isClientInitiated: false,
          prompt_id: sessionId,
        },
        response: {
          callId: 'test-call-sequence',
          responseParts: [{ text: 'File created successfully' }],
          resultDisplay: 'File created successfully',
          error: undefined,
        },
        tool: { name: 'write_file' } as any, // Mock tool
        status: 'success' as const,
        durationMs: 120,
      };
      const toolCall = new ToolCallEvent(mockSuccessfulToolCall);
      logToolCall(mockConfig, toolCall);

      await new Promise((resolve) => setTimeout(resolve, 500));
      await shutdownTelemetry();

      const logContent = readFileSync(telemetryFile, 'utf-8');

      // Verify all events are present
      expect(logContent).toContain('sii-cli.user_prompt');
      expect(logContent).toContain('sii-cli.api_request');
      expect(logContent).toContain('sii-cli.api_response');
      expect(logContent).toContain('sii-cli.tool_call');

      // Verify they all have the same session ID
      const sessionMatches = logContent.match(/complete-session-test/g);
      expect(sessionMatches!.length).toBeGreaterThanOrEqual(4);
    });
  });
});

describe('Telemetry Log Parsing Tests', () => {
  let testDir: string;
  let telemetryFile: string;

  beforeEach(() => {
    testDir = join(tmpdir(), `telemetry-parse-test-${Date.now()}`);
    mkdirSync(testDir, { recursive: true });
    telemetryFile = join(testDir, 'telemetry.log');
  });

  afterEach(() => {
    if (existsSync(testDir)) {
      rmSync(testDir, { recursive: true, force: true });
    }
  });

  describe('Log Format Parsing', () => {
    it('should parse tool call events from telemetry log', () => {
      // Create a sample telemetry log with tool call events
      const sampleLog = `{
  "timestamp": "2025-08-05T10:30:00.000Z",
  "body": "Tool call: write_file. Success: true. Duration: 150ms.",
  "attributes": {
    "event.name": "sii-cli.tool_call",
    "event.timestamp": "2025-08-05T10:30:00.000Z",
    "prompt_id": "test-prompt-123",
    "function_name": "write_file",
    "function_args": "{\\"path\\": \\"test.txt\\", \\"content\\": \\"Hello World\\"}",
    "success": true,
    "duration_ms": 150
  }
}
{
  "timestamp": "2025-08-05T10:30:01.000Z",
  "body": "Tool call: read_file. Success: false. Duration: 75ms.",
  "attributes": {
    "event.name": "sii-cli.tool_call",
    "event.timestamp": "2025-08-05T10:30:01.000Z",
    "prompt_id": "test-prompt-456",
    "function_name": "read_file",
    "function_args": "{\\"path\\": \\"nonexistent.txt\\"}",
    "success": false,
    "duration_ms": 75
  }
}`;

      writeFileSync(telemetryFile, sampleLog);

      // Parse the log content (simulating what readToolLogs would do)
      const content = readFileSync(telemetryFile, 'utf-8');
      const jsonObjects = content
        .split(/}\s*\n\s*{/)
        .map((obj, index, array) => {
          if (index > 0) obj = '{' + obj;
          if (index < array.length - 1) obj = obj + '}';
          return obj.trim();
        })
        .filter((obj) => obj);

      expect(jsonObjects).toHaveLength(2);

      const logs: any[] = [];
      for (const jsonStr of jsonObjects) {
        const logData = JSON.parse(jsonStr);
        if (
          logData.attributes &&
          logData.attributes['event.name'] === 'sii-cli.tool_call'
        ) {
          logs.push({
            toolRequest: {
              name: logData.attributes.function_name,
              args: logData.attributes.function_args,
              success: logData.attributes.success,
              duration_ms: logData.attributes.duration_ms,
            },
          });
        }
      }

      expect(logs).toHaveLength(2);
      expect(logs[0].toolRequest.name).toBe('write_file');
      expect(logs[0].toolRequest.success).toBe(true);
      expect(logs[0].toolRequest.duration_ms).toBe(150);

      expect(logs[1].toolRequest.name).toBe('read_file');
      expect(logs[1].toolRequest.success).toBe(false);
      expect(logs[1].toolRequest.duration_ms).toBe(75);
    });

    it('should handle malformed JSON gracefully', () => {
      // Test with realistic malformed JSON scenarios using line-by-line processing
      // This simulates how real telemetry logs might get corrupted
      const malformedLog = `{"timestamp": "2025-08-05T10:30:00.000Z", "attributes": {"event.name": "sii-cli.tool_call", "function_name": "write_file", "success": true, "duration_ms": 150}}
{"incomplete": "object", "missing_closing_brace": true
{"timestamp": "2025-08-05T10:30:01.000Z", "attributes": {"event.name": "sii-cli.tool_call", "function_name": "read_file", "success": true, "duration_ms": 100}}
{"syntax_error": "missing quotes on key, "value": "test"}
{"timestamp": "2025-08-05T10:30:02.000Z", "attributes": {"event.name": "sii-cli.tool_call", "function_name": "list_files", "success": true, "duration_ms": 80}}`;

      writeFileSync(telemetryFile, malformedLog);

      const content = readFileSync(telemetryFile, 'utf-8');

      // Use line-by-line processing for better malformed JSON handling
      // This is more realistic to how actual log processing works
      const lines = content.split('\n').filter((line) => line.trim());

      const logs: any[] = [];
      for (const jsonStr of lines) {
        try {
          const logData = JSON.parse(jsonStr);
          if (
            logData.attributes &&
            logData.attributes['event.name'] === 'sii-cli.tool_call'
          ) {
            logs.push({
              toolRequest: {
                name: logData.attributes.function_name,
                success: logData.attributes.success,
                duration_ms: logData.attributes.duration_ms,
              },
            });
          }
        } catch (_e) {
          // Skip malformed JSON - this is expected behavior
        }
      }

      // Should only parse the valid JSON objects (3 valid, 2 malformed)
      expect(logs).toHaveLength(3);
      expect(logs[0].toolRequest.name).toBe('write_file');
      expect(logs[0].toolRequest.success).toBe(true);
      expect(logs[0].toolRequest.duration_ms).toBe(150);

      expect(logs[1].toolRequest.name).toBe('read_file');
      expect(logs[1].toolRequest.success).toBe(true);
      expect(logs[1].toolRequest.duration_ms).toBe(100);

      expect(logs[2].toolRequest.name).toBe('list_files');
      expect(logs[2].toolRequest.success).toBe(true);
      expect(logs[2].toolRequest.duration_ms).toBe(80);
    });

    it('should handle extreme malformed JSON scenarios', () => {
      // Test extreme corruption scenarios that might occur in production
      // Using line-based format for realistic log corruption simulation
      const extremeMalformedLog = `{"timestamp": "2025-08-05T10:30:00.000Z", "attributes": {"event.name": "sii-cli.tool_call", "function_name": "valid_call", "success": true, "duration_ms": 50}}
completely invalid text here
null
undefined
{
{{{broken nesting
""empty string as object""
{"timestamp": "2025-08-05T10:30:01.000Z", "attributes": {"event.name": "sii-cli.tool_call", "function_name": "another_valid_call", "success": false, "duration_ms": 25}}
{ "trailing_comma": true, }
[array instead of object]
{"unescaped_quotes": "this has "quotes" inside", "event.name": "sii-cli.tool_call"}`;

      writeFileSync(telemetryFile, extremeMalformedLog);

      const content = readFileSync(telemetryFile, 'utf-8');

      // Use line-by-line processing for better malformed JSON handling
      const lines = content.split('\n').filter((line) => line.trim());

      const logs: any[] = [];
      for (const jsonStr of lines) {
        try {
          const logData = JSON.parse(jsonStr);
          if (
            logData.attributes &&
            logData.attributes['event.name'] === 'sii-cli.tool_call'
          ) {
            logs.push({
              toolRequest: {
                name: logData.attributes.function_name,
                success: logData.attributes.success,
                duration_ms: logData.attributes.duration_ms,
              },
            });
          }
        } catch (_e) {
          // Expected behavior: skip malformed JSON gracefully
          // This is the key robustness feature we're testing
        }
      }

      // Should only parse the 2 valid JSON objects, ignoring all malformed content
      expect(logs).toHaveLength(2);
      expect(logs[0].toolRequest.name).toBe('valid_call');
      expect(logs[0].toolRequest.success).toBe(true);
      expect(logs[0].toolRequest.duration_ms).toBe(50);

      expect(logs[1].toolRequest.name).toBe('another_valid_call');
      expect(logs[1].toolRequest.success).toBe(false);
      expect(logs[1].toolRequest.duration_ms).toBe(25);
    });
  });
});
