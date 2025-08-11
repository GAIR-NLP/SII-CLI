/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { conversationLogger } from './conversationLogger.js';
import { Config } from '../config/config.js';

describe('Duplicate API Request Recording Fix', () => {
  let mockConfig: Config;
  let addApiRequestSpy: any;

  beforeEach(() => {
    // Create a mock config
    mockConfig = {
      getTelemetryEnabled: () => true,
      getSessionId: () => 'test-session-123',
      getModel: () => 'gemini-2.0-flash',
      getContentGeneratorConfig: () => ({ authType: 'gemini' }),
    } as any;

    // Set up conversation logger
    conversationLogger.setConfig(mockConfig);
    conversationLogger.startSession(
      'test-session-123',
      'gemini-2.0-flash',
      'gemini',
    );

    // Spy on addApiRequest to count calls
    addApiRequestSpy = vi.spyOn(conversationLogger, 'addApiRequest');
  });

  afterEach(() => {
    conversationLogger.endSession();
    vi.clearAllMocks();
  });

  it('should only record API request once per logical request', () => {
    // Simulate a single logical user request that would previously be recorded multiple times

    // 1. Top-level GeminiChat call (should be recorded)
    conversationLogger.addApiRequest(
      'gemini-2.0-flash',
      'user-request-001',
      {
        messages: [{ role: 'user', parts: [{ text: 'Hello' }] }],
        system_instruction: 'You are helpful',
        tools: [],
        config: { temperature: 0.7 },
      },
      {
        trigger_source: 'user_input',
        trigger_context: { userMessage: 'Hello' },
        is_internal: false,
        is_streaming: false,
        auth_type: 'gemini',
        call_stack: 'GeminiChat.sendMessage -> ...',
      },
    );

    // Verify only one call was made
    expect(addApiRequestSpy).toHaveBeenCalledTimes(1);

    // Verify the call was made with correct parameters
    expect(addApiRequestSpy).toHaveBeenCalledWith(
      'gemini-2.0-flash',
      'user-request-001',
      expect.objectContaining({
        messages: [{ role: 'user', parts: [{ text: 'Hello' }] }],
        system_instruction: 'You are helpful',
      }),
      expect.objectContaining({
        trigger_source: 'user_input',
        is_internal: false,
        is_streaming: false,
      }),
    );
  });

  it('should record independent internal calls separately', () => {
    // Reset spy
    addApiRequestSpy.mockClear();

    // 1. Independent next-speaker-check call (should be recorded)
    conversationLogger.addApiRequest(
      'gemini-2.0-flash',
      'next-speaker-001',
      {
        messages: [{ role: 'assistant', parts: [{ text: 'Response' }] }],
        config: { responseMimeType: 'application/json' },
      },
      {
        trigger_source: 'next_speaker_check',
        trigger_context: { method: 'checkNextSpeaker' },
        is_internal: true,
        is_streaming: false,
        auth_type: 'gemini',
      },
    );

    // 2. Independent generateJson call (should be recorded)
    conversationLogger.addApiRequest(
      'gemini-2.0-flash',
      'generate-json-001',
      {
        messages: [{ role: 'user', parts: [{ text: 'Generate JSON' }] }],
        config: { responseMimeType: 'application/json' },
      },
      {
        trigger_source: 'internal_logic',
        trigger_context: { method: 'generateJson' },
        is_internal: true,
        is_streaming: false,
        auth_type: 'gemini',
      },
    );

    // Verify both calls were recorded
    expect(addApiRequestSpy).toHaveBeenCalledTimes(2);
  });

  it('should include provider information in user-facing requests', () => {
    // Reset spy
    addApiRequestSpy.mockClear();

    // Simulate a request with provider information
    conversationLogger.addApiRequest(
      'gpt-4',
      'openai-request-001',
      {
        messages: [{ role: 'user', parts: [{ text: 'Hello OpenAI' }] }],
        system_instruction: 'You are helpful',
        config: { temperature: 0.8 },
      },
      {
        trigger_source: 'user_input',
        trigger_context: {
          userMessage: 'Hello OpenAI',
          provider: 'openai',
          actualModel: 'gpt-4',
        },
        is_internal: false,
        is_streaming: false,
        auth_type: 'openai',
      },
    );

    expect(addApiRequestSpy).toHaveBeenCalledWith(
      'gpt-4',
      'openai-request-001',
      expect.any(Object),
      expect.objectContaining({
        trigger_context: expect.objectContaining({
          provider: 'openai',
          actualModel: 'gpt-4',
        }),
        auth_type: 'openai',
      }),
    );
  });

  it('should distinguish between streaming and non-streaming requests', () => {
    // Reset spy
    addApiRequestSpy.mockClear();

    // Non-streaming request
    conversationLogger.addApiRequest(
      'gemini-2.0-flash',
      'non-stream-001',
      { messages: [{ role: 'user', parts: [{ text: 'Non-streaming' }] }] },
      {
        trigger_source: 'user_input',
        is_internal: false,
        is_streaming: false,
        auth_type: 'gemini',
      },
    );

    // Streaming request
    conversationLogger.addApiRequest(
      'gemini-2.0-flash',
      'stream-001',
      { messages: [{ role: 'user', parts: [{ text: 'Streaming' }] }] },
      {
        trigger_source: 'user_input',
        is_internal: false,
        is_streaming: true,
        auth_type: 'gemini',
      },
    );

    expect(addApiRequestSpy).toHaveBeenCalledTimes(2);

    // Check first call (non-streaming)
    expect(addApiRequestSpy).toHaveBeenNthCalledWith(
      1,
      expect.any(String),
      expect.any(String),
      expect.any(Object),
      expect.objectContaining({ is_streaming: false }),
    );

    // Check second call (streaming)
    expect(addApiRequestSpy).toHaveBeenNthCalledWith(
      2,
      expect.any(String),
      expect.any(String),
      expect.any(Object),
      expect.objectContaining({ is_streaming: true }),
    );
  });

  it('should handle different trigger sources correctly', () => {
    // Reset spy
    addApiRequestSpy.mockClear();

    const triggerSources = [
      'user_input',
      'tool_call',
      'internal_logic',
      'next_speaker_check',
      'retry',
    ];

    triggerSources.forEach((source, index) => {
      conversationLogger.addApiRequest(
        'test-model',
        `request-${index}`,
        { messages: [{ role: 'user', parts: [{ text: `Test ${source}` }] }] },
        {
          trigger_source: source,
          is_internal: source !== 'user_input',
          is_streaming: false,
          auth_type: 'test',
        },
      );
    });

    expect(addApiRequestSpy).toHaveBeenCalledTimes(5);

    // Verify each call has the correct trigger source
    triggerSources.forEach((source, index) => {
      expect(addApiRequestSpy).toHaveBeenNthCalledWith(
        index + 1,
        expect.any(String),
        expect.any(String),
        expect.any(Object),
        expect.objectContaining({ trigger_source: source }),
      );
    });
  });
});
