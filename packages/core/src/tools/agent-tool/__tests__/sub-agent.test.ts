/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Content, FunctionCall, GenerateContentResponse, Type } from '@google/genai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BaseTool, Icon, ToolResult } from '../../tools.js';
import { SubAgent } from '../sub-agent.js';
import { SubAgentConfig } from '../types.js';

// Helper function to create mock GenerateContentResponse
const createMockResponse = (
  text: string,
  functionCalls?: FunctionCall[]
): GenerateContentResponse => ({
  text,
  data: undefined,
  functionCalls,
  executableCode: undefined,
  codeExecutionResult: undefined,
  candidates: [{
    content: {
      role: 'model',
      parts: [{ text }]
    },
    index: 0
  }],
  promptFeedback: { safetyRatings: [] }
});

// Mock tool for testing
class MockTool extends BaseTool<any, ToolResult> {
  constructor(name: string = 'mock_tool') {
    super(
      name,
      'Mock Tool',
      'A mock tool for testing',
      Icon.FileSearch,
      {
        type: Type.OBJECT,
        properties: {
          input: { type: Type.STRING }
        }
      }
    );
  }

  async execute(params: any): Promise<ToolResult> {
    return {
      summary: `Mock tool executed with: ${params.input || 'no input'}`,
      llmContent: `Mock result: ${params.input || 'default'}`,
      returnDisplay: `Mock display: ${params.input || 'default'}`,
    };
  }
}

// Mock GeminiClient
const createMockGeminiClient = () => {
  const mockChat = {
    setTools: vi.fn(),
    sendMessage: vi.fn(),
    getHistory: vi.fn(() => []),
    setHistory: vi.fn(),
  };

  return {
    startChat: vi.fn().mockResolvedValue(mockChat),
    getChat: vi.fn().mockReturnValue(mockChat),
    mockChat,
  } as any;
};

// Mock ToolRegistry
const createMockToolRegistry = () => {
  const mockTool = new MockTool();
  return {
    getTool: vi.fn().mockReturnValue(mockTool),
    getFunctionDeclarations: vi.fn().mockReturnValue([mockTool.schema]),
    mockTool,
  } as any;
};

describe('SubAgent', () => {
  let subAgent: SubAgent;
  let mockConfig: SubAgentConfig;
  let mockGeminiClient: any;
  let mockToolRegistry: any;
  let abortController: AbortController;

  beforeEach(() => {
    mockConfig = {
      type: 'test-agent',
      displayName: 'Test Agent',
      description: 'A test agent for unit testing',
      allowedTools: ['mock_tool'],
      contextSharing: 'partial',
      maxTurns: 5,
      timeoutMs: 30000,
      systemPrompt: 'You are a test agent. Complete the given task.',
      resourceLimits: {
        maxConcurrent: 1,
        maxMemoryMb: 256,
        maxTokens: 10000,
      },
    };

    mockGeminiClient = createMockGeminiClient();
    mockToolRegistry = createMockToolRegistry();
    abortController = new AbortController();

    subAgent = new SubAgent(
      'test-agent-123',
      mockConfig,
      mockToolRegistry,
      mockGeminiClient
    );
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('constructor', () => {
    it('should create a SubAgent instance with correct properties', () => {
      expect(subAgent).toBeInstanceOf(SubAgent);
      // Test that the instance was created (private properties can't be directly tested)
    });
  });

  describe('executeTask', () => {
    it('should execute a simple task successfully', async () => {
      // Mock a successful response without function calls
      const mockResponse = createMockResponse('Task completed successfully');

      mockGeminiClient.mockChat.sendMessage.mockResolvedValue(mockResponse);

      const result = await subAgent.executeTask(
        'Complete this test task',
        abortController.signal
      );

      expect(result.status).toBe('completed');
      expect(result.subAgentId).toBe('test-agent-123');
      expect(result.agentType).toBe('test-agent');
      expect(result.task).toBe('Complete this test task');
      expect(result.summary).toContain('completed successfully');
      expect(result.detailedResults.performance.turnsUsed).toBe(1);
    });

    it('should handle task with function calls', async () => {
      // Mock response with function calls
      const mockResponseWithFunctionCall = createMockResponse(
        'I need to use a tool',
        [{
          name: 'mock_tool',
          args: { input: 'test input' }
        }]
      );

      // Mock final response after tool execution
      const mockFinalResponse = createMockResponse('Task completed with tool result');

      mockGeminiClient.mockChat.sendMessage
        .mockResolvedValueOnce(mockResponseWithFunctionCall)
        .mockResolvedValueOnce(mockFinalResponse);

      const result = await subAgent.executeTask(
        'Complete this task using tools',
        abortController.signal
      );

      expect(result.status).toBe('completed');
      expect(result.detailedResults.toolExecutions).toHaveLength(1);
      expect(result.detailedResults.toolExecutions[0].toolName).toBe('mock_tool');
      expect(result.detailedResults.toolExecutions[0].parameters).toEqual({ input: 'test input' });
      expect(mockToolRegistry.getTool).toHaveBeenCalledWith('mock_tool');
    });

    it('should handle aborted execution', async () => {
      // Abort immediately
      abortController.abort();

      const result = await subAgent.executeTask(
        'This task will be aborted',
        abortController.signal
      );

      expect(result.status).toBe('aborted');
      expect(result.summary).toContain('cancelled');
    });

    it('should handle execution errors', async () => {
      // Mock an error during execution
      mockGeminiClient.mockChat.sendMessage.mockRejectedValue(
        new Error('API error')
      );

      const result = await subAgent.executeTask(
        'This task will fail',
        abortController.signal
      );

      expect(result.status).toBe('failed');
      expect(result.error).toBeDefined();
      expect(result.error?.type).toBe('SubAgentExecutionError');
    });

    it('should respect maxTurns limit', async () => {
      // Mock responses that don't complete the task
      const mockIncompleteResponse = createMockResponse(
        'Still working...',
        [{
          name: 'mock_tool',
          args: { input: 'continuing' }
        }]
      );

      mockGeminiClient.mockChat.sendMessage.mockResolvedValue(mockIncompleteResponse);

      const result = await subAgent.executeTask(
        'This task will hit turn limit',
        abortController.signal
      );

      expect(result.detailedResults.performance.turnsUsed).toBe(mockConfig.maxTurns);
    });

    it('should call updateOutput callback when provided', async () => {
      const mockResponse = createMockResponse('Progress update');

      mockGeminiClient.mockChat.sendMessage.mockResolvedValue(mockResponse);

      const updateOutputSpy = vi.fn();

      await subAgent.executeTask(
        'Task with output updates',
        abortController.signal,
        updateOutputSpy
      );

      expect(updateOutputSpy).toHaveBeenCalledWith(
        expect.stringContaining('Progress update')
      );
    });

    it('should handle tool execution errors gracefully', async () => {
      // Mock response with function call
      const mockResponseWithFunctionCall = createMockResponse(
        'Using tool',
        [{
          name: 'mock_tool',
          args: { input: 'test' }
        }]
      );

      // Mock final response
      const mockFinalResponse = createMockResponse('Handled tool error');

      // Make tool execution fail
      mockToolRegistry.mockTool.execute = vi.fn().mockRejectedValue(
        new Error('Tool execution failed')
      );

      mockGeminiClient.mockChat.sendMessage
        .mockResolvedValueOnce(mockResponseWithFunctionCall)
        .mockResolvedValueOnce(mockFinalResponse);

      const result = await subAgent.executeTask(
        'Task with failing tool',
        abortController.signal
      );

      expect(result.status).toBe('completed');
      expect(result.detailedResults.toolExecutions).toHaveLength(1);
      expect(result.detailedResults.toolExecutions[0].result.summary).toContain('failed');
    });
  });

  describe('setSharedContext', () => {
    it('should set shared context correctly', () => {
      const context: Content[] = [
        {
          role: 'user',
          parts: [{ text: 'Previous conversation context' }]
        }
      ];

      subAgent.setSharedContext(context);

      // Since setSharedContext is public, we can test it was called
      // The actual effect would be tested through executeTask behavior
      expect(() => subAgent.setSharedContext(context)).not.toThrow();
    });

    it('should reject tool calls for disallowed tools', async () => {
      // Mock response with function call for disallowed tool
      const mockResponseWithDisallowedTool = createMockResponse(
        'Using disallowed tool',
        [{
          name: 'disallowed_tool',
          args: { input: 'test' }
        }]
      );

      // Mock final response
      const mockFinalResponse = createMockResponse('Handled tool access error');

      mockGeminiClient.mockChat.sendMessage
        .mockResolvedValueOnce(mockResponseWithDisallowedTool)
        .mockResolvedValueOnce(mockFinalResponse);

      const result = await subAgent.executeTask(
        'Task with disallowed tool',
        abortController.signal
      );

      expect(result.status).toBe('completed');
      expect(result.detailedResults.toolExecutions).toHaveLength(1);
      expect(result.detailedResults.toolExecutions[0].result.summary).toContain('not allowed');
    });
  });
});
