/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { conversationLogger } from './conversationLogger.js';
import { Config } from '../config/config.js';

describe('API Request Logging', () => {
  let mockConfig: Config;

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
  });

  afterEach(() => {
    conversationLogger.endSession();
    vi.clearAllMocks();
  });

  it('should log complete API request with all required fields', () => {
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    const testRequestData = {
      messages: [
        { role: 'user', parts: [{ text: 'Hello, how are you?' }] },
        { role: 'assistant', parts: [{ text: 'I am doing well, thank you!' }] },
      ],
      system_instruction: 'You are a helpful assistant.',
      tools: [
        {
          name: 'test_tool',
          description: 'A test tool',
          parameters: { type: 'object', properties: {} },
        },
      ],
      config: {
        temperature: 0.7,
        maxOutputTokens: 1000,
        topP: 0.9,
        topK: 40,
      },
      request_text: 'Test request text',
    };

    const testMetadata = {
      trigger_source: 'user_input',
      trigger_context: { userMessage: 'Hello, how are you?' },
      is_internal: false,
      is_streaming: false,
      auth_type: 'gemini',
      call_stack: 'test call stack',
    };

    // Test the addApiRequest method
    expect(() => {
      conversationLogger.addApiRequest(
        'gemini-2.0-flash',
        'test-prompt-123',
        testRequestData,
        testMetadata,
      );
    }).not.toThrow();

    // Verify console log was called
    expect(consoleSpy).toHaveBeenCalledWith(
      expect.stringContaining(
        '📝 ConversationLogger: Added API request gemini-2.0-flash (user-facing, non-streaming, trigger: user_input)',
      ),
    );

    consoleSpy.mockRestore();
  });

  it('should handle internal API requests correctly', () => {
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    const testRequestData = {
      messages: [{ role: 'user', parts: [{ text: 'Check next speaker' }] }],
      system_instruction: undefined,
      tools: undefined,
      config: { responseMimeType: 'application/json' },
      request_text: 'Internal request',
    };

    const testMetadata = {
      trigger_source: 'next_speaker_check',
      trigger_context: { method: 'checkNextSpeaker' },
      is_internal: true,
      is_streaming: false,
      auth_type: 'gemini',
    };

    conversationLogger.addApiRequest(
      'gemini-2.0-flash',
      'internal-prompt-123',
      testRequestData,
      testMetadata,
    );

    expect(consoleSpy).toHaveBeenCalledWith(
      expect.stringContaining(
        '📝 ConversationLogger: Added API request gemini-2.0-flash (internal, non-streaming, trigger: next_speaker_check)',
      ),
    );

    consoleSpy.mockRestore();
  });

  it('should handle streaming requests correctly', () => {
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    const testRequestData = {
      messages: [{ role: 'user', parts: [{ text: 'Stream this response' }] }],
      system_instruction: 'You are a streaming assistant.',
      tools: [],
      config: { temperature: 0.5 },
      request_text: 'Streaming request',
    };

    const testMetadata = {
      trigger_source: 'user_input',
      trigger_context: { userMessage: 'Stream this response' },
      is_internal: false,
      is_streaming: true,
      auth_type: 'openai',
    };

    conversationLogger.addApiRequest(
      'gpt-4',
      'stream-prompt-123',
      testRequestData,
      testMetadata,
    );

    expect(consoleSpy).toHaveBeenCalledWith(
      expect.stringContaining(
        '📝 ConversationLogger: Added API request gpt-4 (user-facing, streaming, trigger: user_input)',
      ),
    );

    consoleSpy.mockRestore();
  });

  it('should handle different trigger sources', () => {
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    const triggerSources = [
      'user_input',
      'tool_call',
      'internal_logic',
      'next_speaker_check',
      'retry',
    ];

    triggerSources.forEach((triggerSource, index) => {
      conversationLogger.addApiRequest(
        'test-model',
        `prompt-${index}`,
        {
          messages: [
            { role: 'user', parts: [{ text: `Test ${triggerSource}` }] },
          ],
          request_text: `Test request for ${triggerSource}`,
        },
        {
          trigger_source: triggerSource,
          is_internal: triggerSource !== 'user_input',
          is_streaming: false,
          auth_type: 'test',
        },
      );

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining(`trigger: ${triggerSource}`),
      );
    });

    consoleSpy.mockRestore();
  });

  it('should handle missing optional fields gracefully', () => {
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    // Test with minimal required data
    conversationLogger.addApiRequest(
      'test-model',
      'minimal-prompt',
      {
        messages: [{ role: 'user', parts: [{ text: 'Minimal test' }] }],
      },
      {
        trigger_source: 'user_input',
      },
    );

    expect(consoleSpy).toHaveBeenCalledWith(
      expect.stringContaining(
        '📝 ConversationLogger: Added API request test-model (user-facing, non-streaming, trigger: user_input)',
      ),
    );

    consoleSpy.mockRestore();
  });
});
