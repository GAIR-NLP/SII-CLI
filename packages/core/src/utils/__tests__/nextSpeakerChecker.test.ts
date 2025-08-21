/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { checkNextSpeaker } from '../nextSpeakerChecker.js';
import { GeminiChat } from '../../core/geminiChat.js';
import { GeminiClient } from '../../core/client.js';
import { Config } from '../../config/config.js';

// Mock the dependencies
vi.mock('../../telemetry/conversationLogger.js', () => ({
  conversationLogger: {
    addApiRequest: vi.fn(),
    addApiCall: vi.fn(),
  },
}));

vi.mock('../jsonResponseParser.js', () => ({
  parseJsonResponse: vi.fn(),
  validateJsonStructure: vi.fn(),
}));

describe('checkNextSpeaker', () => {
  let mockChat: GeminiChat;
  let mockClient: GeminiClient;
  let mockConfig: Config;
  let mockAbortSignal: AbortSignal;

  beforeEach(() => {
    vi.clearAllMocks();
    
    mockChat = {
      getHistory: vi.fn(),
    } as any;
    
    mockClient = {
      generateContent: vi.fn(),
    } as any;
    
    mockConfig = {
      getModel: vi.fn().mockReturnValue('gemini-2.0-flash'),
      getContentGeneratorConfig: vi.fn().mockReturnValue({ authType: 'gemini' }),
    } as any;
    
    mockAbortSignal = new AbortController().signal;
  });

  describe('JSON parsing with markdown responses', () => {
    it('should handle markdown code block responses correctly', async () => {
      const { parseJsonResponse, validateJsonStructure } = await import('../jsonResponseParser.js');
      
      // Mock the chat history
      (mockChat.getHistory as any).mockReturnValue([
        { role: 'model', parts: [{ text: 'Some model response' }] }
      ]);
      
      // Mock the API response with markdown format
      const mockApiResponse = {
        candidates: [{
          content: {
            parts: [{
              text: '```json\n{"next_speaker": "user", "reasoning": "The model has completed its response"}\n```'
            }]
          }
        }],
        usageMetadata: {
          promptTokenCount: 10,
          candidatesTokenCount: 5,
          totalTokenCount: 15,
        }
      };
      
      (mockClient.generateContent as any).mockResolvedValue(mockApiResponse);
      
      // Mock the JSON parser to return the expected result
      const expectedResponse = {
        next_speaker: 'user',
        reasoning: 'The model has completed its response'
      };
      (parseJsonResponse as any).mockReturnValue(expectedResponse);
      (validateJsonStructure as any).mockReturnValue(true);
      
      const result = await checkNextSpeaker(mockChat, mockClient, mockAbortSignal, mockConfig);
      
      expect(result).toEqual(expectedResponse);
      expect(parseJsonResponse).toHaveBeenCalledWith(
        '```json\n{"next_speaker": "user", "reasoning": "The model has completed its response"}\n```'
      );
      expect(validateJsonStructure).toHaveBeenCalledWith(expectedResponse, ['next_speaker', 'reasoning']);
    });

    it('should handle pure JSON responses correctly', async () => {
      const { parseJsonResponse, validateJsonStructure } = await import('../jsonResponseParser.js');
      
      (mockChat.getHistory as any).mockReturnValue([
        { role: 'model', parts: [{ text: 'Some model response' }] }
      ]);
      
      const mockApiResponse = {
        candidates: [{
          content: {
            parts: [{
              text: '{"next_speaker": "model", "reasoning": "The model should continue"}'
            }]
          }
        }],
        usageMetadata: {
          promptTokenCount: 10,
          candidatesTokenCount: 5,
          totalTokenCount: 15,
        }
      };
      
      (mockClient.generateContent as any).mockResolvedValue(mockApiResponse);
      
      const expectedResponse = {
        next_speaker: 'model',
        reasoning: 'The model should continue'
      };
      (parseJsonResponse as any).mockReturnValue(expectedResponse);
      (validateJsonStructure as any).mockReturnValue(true);
      
      const result = await checkNextSpeaker(mockChat, mockClient, mockAbortSignal, mockConfig);
      
      expect(result).toEqual(expectedResponse);
    });
  });

  describe('retry mechanism', () => {
    it('should retry on JSON parsing failures', async () => {
      const { parseJsonResponse } = await import('../jsonResponseParser.js');
      
      (mockChat.getHistory as any).mockReturnValue([
        { role: 'model', parts: [{ text: 'Some model response' }] }
      ]);
      
      const mockApiResponse = {
        candidates: [{
          content: {
            parts: [{
              text: 'Invalid JSON response'
            }]
          }
        }],
        usageMetadata: {
          promptTokenCount: 10,
          candidatesTokenCount: 5,
          totalTokenCount: 15,
        }
      };
      
      (mockClient.generateContent as any).mockResolvedValue(mockApiResponse);
      
      // First call fails, second call succeeds
      (parseJsonResponse as any)
        .mockImplementationOnce(() => {
          throw new Error('JSON parsing failed');
        })
        .mockReturnValueOnce({
          next_speaker: 'user',
          reasoning: 'Retry successful'
        });
      
      const result = await checkNextSpeaker(mockChat, mockClient, mockAbortSignal, mockConfig);
      
      expect(result).toEqual({
        next_speaker: 'user',
        reasoning: 'Retry successful'
      });
      expect(parseJsonResponse).toHaveBeenCalledTimes(2);
    });
  });

  describe('edge cases', () => {
    it('should return null for empty history', async () => {
      (mockChat.getHistory as any).mockReturnValue([]);
      
      const result = await checkNextSpeaker(mockChat, mockClient, mockAbortSignal, mockConfig);
      
      expect(result).toBeNull();
      expect(mockClient.generateContent).not.toHaveBeenCalled();
    });

    it('should return null when last message is not from model', async () => {
      (mockChat.getHistory as any).mockReturnValue([
        { role: 'user', parts: [{ text: 'User message' }] }
      ]);
      
      const result = await checkNextSpeaker(mockChat, mockClient, mockAbortSignal, mockConfig);
      
      expect(result).toBeNull();
      expect(mockClient.generateContent).not.toHaveBeenCalled();
    });

    it('should handle function response messages correctly', async () => {
      (mockChat.getHistory as any)
        .mockReturnValueOnce([
          { role: 'model', parts: [{ text: 'Some model response' }] }
        ])
        .mockReturnValueOnce([
          { role: 'user', parts: [{ functionResponse: { name: 'test', response: {} } }] }
        ]);
      
      const result = await checkNextSpeaker(mockChat, mockClient, mockAbortSignal, mockConfig);
      
      expect(result).toEqual({
        reasoning: 'The last message was a function response, so the model should speak next.',
        next_speaker: 'model'
      });
    });
  });
});
