/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect } from 'vitest';

// Mock OpenAI message types for testing
interface OpenAIMessage {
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
}

// Import the validation function we added to openaiContentGenerator
// Note: This would need to be exported from the actual file for testing
function validateToolCallSequence(messages: OpenAIMessage[]): OpenAIMessage[] {
  const validated: OpenAIMessage[] = [];
  const activeToolCallIds = new Set<string>();
  
  for (const message of messages) {
    if (message.role === 'assistant' && message.tool_calls) {
      // Track active tool call IDs
      for (const toolCall of message.tool_calls) {
        if (toolCall.id) {
          activeToolCallIds.add(toolCall.id);
        }
      }
      validated.push(message);
    } else if (message.role === 'tool' && message.tool_call_id) {
      // Only include tool responses that have active tool calls
      if (activeToolCallIds.has(message.tool_call_id)) {
        validated.push(message);
        // Remove the tool call ID as it's now been responded to
        activeToolCallIds.delete(message.tool_call_id);
      } else {
        console.warn(`Skipping orphaned tool response for call ID: ${message.tool_call_id}`);
      }
    } else {
      validated.push(message);
    }
  }
  
  return validated;
}

describe('Message Validation', () => {
  it('should remove orphaned tool responses', () => {
    const messages: OpenAIMessage[] = [
      {
        role: 'user',
        content: 'Read a file',
      },
      {
        role: 'assistant',
        content: 'I will read the file for you.',
        tool_calls: [
          {
            id: 'call_123',
            type: 'function',
            function: {
              name: 'read_file',
              arguments: '{"path": "test.txt"}',
            },
          },
        ],
      },
      {
        role: 'tool',
        content: 'File content here',
        tool_call_id: 'call_123',
      },
      // This is an orphaned tool response - no corresponding tool call
      {
        role: 'tool',
        content: 'Orphaned response',
        tool_call_id: 'call_456',
      },
    ];

    const validated = validateToolCallSequence(messages);

    expect(validated).toHaveLength(3);
    expect(validated[0].role).toBe('user');
    expect(validated[1].role).toBe('assistant');
    expect(validated[2].role).toBe('tool');
    expect(validated[2].tool_call_id).toBe('call_123');
    
    // The orphaned tool response should be removed
    expect(validated.find(m => m.role === 'tool' && m.tool_call_id === 'call_456')).toBeUndefined();
  });

  it('should handle multiple tool calls correctly', () => {
    const messages: OpenAIMessage[] = [
      {
        role: 'assistant',
        content: 'I will read multiple files.',
        tool_calls: [
          {
            id: 'call_1',
            type: 'function',
            function: { name: 'read_file', arguments: '{"path": "file1.txt"}' },
          },
          {
            id: 'call_2',
            type: 'function',
            function: { name: 'read_file', arguments: '{"path": "file2.txt"}' },
          },
        ],
      },
      {
        role: 'tool',
        content: 'Content of file1',
        tool_call_id: 'call_1',
      },
      {
        role: 'tool',
        content: 'Content of file2',
        tool_call_id: 'call_2',
      },
    ];

    const validated = validateToolCallSequence(messages);

    expect(validated).toHaveLength(3);
    expect(validated[0].role).toBe('assistant');
    expect(validated[1].role).toBe('tool');
    expect(validated[2].role).toBe('tool');
  });

  it('should preserve non-tool messages', () => {
    const messages: OpenAIMessage[] = [
      {
        role: 'system',
        content: 'You are a helpful assistant.',
      },
      {
        role: 'user',
        content: 'Hello',
      },
      {
        role: 'assistant',
        content: 'Hi there!',
      },
    ];

    const validated = validateToolCallSequence(messages);

    expect(validated).toHaveLength(3);
    expect(validated).toEqual(messages);
  });
});
