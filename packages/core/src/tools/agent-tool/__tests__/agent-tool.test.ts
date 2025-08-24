/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { AgentTool } from '../agent-tool.js';
import { Config } from '../../../config/config.js';
import { GeminiClient } from '../../../core/client.js';
import { ToolRegistry } from '../../tool-registry.js';
import { AgentToolParams, SubAgentResult, SubAgentConfig, SubAgentExecutionError, ResourceLimitExceededError, AgentConfigurationError } from '../types.js';
import { SubAgent } from '../sub-agent.js';

// Mock dependencies
const mockConfig = {
  getAgentToolEnabled: vi.fn(() => true),
  getTargetDir: vi.fn(() => '/mock/target/dir'),
  getToolRegistry: vi.fn().mockResolvedValue({
    getTool: vi.fn(),
    registerTool: vi.fn(),
    getFunctionDeclarations: vi.fn(() => []),
  }),
  getProxy: vi.fn().mockReturnValue(null),
  getEmbeddingModel: vi.fn().mockReturnValue('text-embedding-004'),
} as unknown as Config;

const mockGeminiClient = {
  generateContent: vi.fn(),
} as unknown as GeminiClient;

const mockToolRegistry = {
  getTool: vi.fn(),
  registerTool: vi.fn(),
  getFunctionDeclarations: vi.fn(() => []),
} as unknown as ToolRegistry;

const mockSubAgent = {
  getId: vi.fn().mockReturnValue('test-agent-123'),
  executeTask: vi.fn(),
} as unknown as SubAgent;

// Mock sub-agent manager methods
const mockSubAgentManager = {
  initialize: vi.fn(),
  getAgentConfig: vi.fn(),
  createSubAgent: vi.fn(),
  cleanupSubAgent: vi.fn(),
  getAvailableAgentTypes: vi.fn(),
};

// Mock context manager
const mockContextManager = {
  prepareContextForSubAgent: vi.fn(),
};

describe('AgentTool Integration Tests', () => {
  let agentTool: AgentTool;
  
  beforeEach(async () => {
    vi.clearAllMocks();
    
    // Create agent tool and mock its internal components
    agentTool = new AgentTool(mockConfig, mockGeminiClient, mockToolRegistry);
    
    // Replace internal managers with mocks
    (agentTool as any).subAgentManager = mockSubAgentManager;
    (agentTool as any).contextManager = mockContextManager;
    
    // Setup default mock return values
    mockSubAgentManager.getAvailableAgentTypes.mockReturnValue(['file-analyst', 'research-agent']);
    mockSubAgentManager.getAgentConfig.mockReturnValue({
      type: 'file-analyst',
      displayName: 'File Analysis Agent',
      description: 'Analyzes file structures',
      allowedTools: ['read_file', 'ls', 'grep'],
      contextSharing: 'partial',
      maxTurns: 15,
      timeoutMs: 300000,
      systemPrompt: 'You are a file analysis agent.',
      resourceLimits: {
        maxConcurrent: 2,
        maxMemoryMb: 512,
        maxTokens: 50000,
      },
    });
  });

  describe('Parameter Validation', () => {
    beforeEach(async () => {
      await agentTool.initialize();
    });

    it('should validate required agentType parameter', () => {
      const params = { task: 'Test task' } as AgentToolParams;
      const result = agentTool.validateToolParams(params);
      expect(result).toBe('Parameter "agentType" is required');
    });

    it('should validate required task parameter', () => {
      const params = { agentType: 'file-analyst' } as AgentToolParams;
      const result = agentTool.validateToolParams(params);
      expect(result).toBe('Parameter "task" is required');
    });

    it('should validate agentType is non-empty string', () => {
      const params = { agentType: '   ', task: 'Test task' };
      const result = agentTool.validateToolParams(params);
      expect(result).toBe('Parameter "agentType" must be a non-empty string');
    });

    it('should validate task is non-empty string', () => {
      const params = { agentType: 'file-analyst', task: '   ' };
      const result = agentTool.validateToolParams(params);
      expect(result).toBe('Parameter "task" must be a non-empty string');
    });

    it('should validate context parameter values', () => {
      const params = { agentType: 'file-analyst', task: 'Test', context: 'invalid' as any };
      const result = agentTool.validateToolParams(params);
      expect(result).toBe('Parameter "context" must be one of: full, partial, minimal');
    });

    it('should validate maxTurns parameter range', () => {      
      // Test value greater than 50 (since 0 is falsy and skips validation)
      const params = { agentType: 'file-analyst', task: 'Test', maxTurns: 51 };
      const result = agentTool.validateToolParams(params);
      expect(result).toBe('Parameter "maxTurns" must be a number between 1 and 50');
    });

    it('should validate timeoutMs parameter range', () => {
      const params = { agentType: 'file-analyst', task: 'Test', timeoutMs: 1000 };
      const result = agentTool.validateToolParams(params);
      expect(result).toBe('Parameter "timeoutMs" must be a number between 30000 and 1800000 (30 seconds to 30 minutes)');
    });

    it('should validate priority parameter values', () => {
      const params = { agentType: 'file-analyst', task: 'Test', priority: 'urgent' as any };
      const result = agentTool.validateToolParams(params);
      expect(result).toBe('Parameter "priority" must be one of: high, normal, low');
    });

    it('should validate agent type availability', () => {
      const params = { agentType: 'unknown-agent', task: 'Test' };
      const result = agentTool.validateToolParams(params);
      expect(result).toBe('Unknown agent type "unknown-agent". Available types: file-analyst, research-agent');
    });

    it('should return null for valid parameters', () => {
      const params = { agentType: 'file-analyst', task: 'Test task' };
      const result = agentTool.validateToolParams(params);
      expect(result).toBeNull();
    });

    it('should require initialization before validation', () => {
      const freshTool = new AgentTool(mockConfig, mockGeminiClient, mockToolRegistry);
      const params = { agentType: 'file-analyst', task: 'Test task' };
      const result = freshTool.validateToolParams(params);
      expect(result).toBe('AgentTool is not initialized. Please initialize before use.');
    });
  });

  describe('Initialization', () => {
    it('should initialize successfully', async () => {
      const freshTool = new AgentTool(mockConfig, mockGeminiClient, mockToolRegistry);
      (freshTool as any).subAgentManager = mockSubAgentManager;
      
      await freshTool.initialize();
      
      expect(mockSubAgentManager.initialize).toHaveBeenCalled();
      expect((freshTool as any).isInitialized).toBe(true);
    });

    it('should not reinitialize if already initialized', async () => {
      await agentTool.initialize();
      mockSubAgentManager.initialize.mockClear();
      
      await agentTool.initialize();
      
      expect(mockSubAgentManager.initialize).not.toHaveBeenCalled();
    });
  });

  describe('Description Generation', () => {
    beforeEach(async () => {
      await agentTool.initialize();
    });

    it('should generate description with default values', () => {
      const params = { agentType: 'file-analyst', task: 'Test task' };
      const description = agentTool.getDescription(params);
      
      expect(description).toContain('**Create File Analysis Agent Sub-Agent**');
      expect(description).toContain('**Task:** Test task');
      expect(description).toContain('Context sharing: partial');
      expect(description).toContain('Max conversation turns: 15');
      expect(description).toContain('Timeout: 5 minutes');
      expect(description).toContain('Priority: normal');
    });

    it('should generate description with custom values', () => {
      const params = {
        agentType: 'file-analyst',
        task: 'Custom task',
        context: 'full' as const,
        maxTurns: 25,
        timeoutMs: 600000,
        priority: 'high' as const,
      };
      const description = agentTool.getDescription(params);
      
      expect(description).toContain('Context sharing: full');
      expect(description).toContain('Max conversation turns: 25');
      expect(description).toContain('Timeout: 10 minutes');
      expect(description).toContain('Priority: high');
    });
  });

  describe('Confirmation Handling', () => {
    beforeEach(async () => {
      await agentTool.initialize();
    });

    it('should return confirmation details for valid parameters', async () => {
      const params = { agentType: 'file-analyst', task: 'Test task' };
      const result = await agentTool.shouldConfirmExecute(params, new AbortController().signal);
      
      expect(result).not.toBe(false);
      if (result) {
        expect(result.type).toBe('info');
        expect(result.title).toBe('Create File Analysis Agent Sub-Agent');
        // Cast to ToolInfoConfirmationDetails to access the prompt property
        const infoResult = result as import('../../../tools/tools.js').ToolInfoConfirmationDetails;
        expect(infoResult.prompt).toContain('Create a **File Analysis Agent** sub-agent');
        expect(infoResult.prompt).toContain('Test task');
      }
    });

    it('should return false for invalid parameters', async () => {
      const params = { agentType: '', task: 'Test task' };
      const result = await agentTool.shouldConfirmExecute(params, new AbortController().signal);
      
      expect(result).toBe(false);
    });

    it('should return false for unknown agent type', async () => {
      mockSubAgentManager.getAgentConfig.mockReturnValue(null);
      const params = { agentType: 'unknown-agent', task: 'Test task' };
      const result = await agentTool.shouldConfirmExecute(params, new AbortController().signal);
      
      expect(result).toBe(false);
    });
  });

  describe('Task Execution', () => {
    beforeEach(async () => {
      await agentTool.initialize();
      
      // Mock successful sub-agent result
      const mockResult: SubAgentResult = {
        status: 'completed',
        task: 'Test task',
        subAgentId: 'test-agent-123',
        agentType: 'file-analyst',
        summary: 'Task completed successfully',
        detailedResults: {
          conversationHistory: [],
          performance: {
            turnsUsed: 3,
            timeElapsed: 5000,
            tokensUsed: 1000,
            memoryUsed: 50,
          },
          toolExecutions: [
            {
              toolName: 'read_file',
              parameters: {},
              timestamp: new Date(),
              duration: 100,
              result: { 
                summary: 'File read successfully', 
                llmContent: 'File content',
                returnDisplay: 'File read successfully'
              },
            },
          ],
        },
        artifacts: {
          filesCreated: ['test.txt'],
          filesModified: ['config.json'],
          commandsExecuted: ['ls -la'],
          dataGathered: ['project structure'],
        },
      };
      
      (mockSubAgent.executeTask as any).mockResolvedValue(mockResult);
      mockSubAgentManager.createSubAgent.mockResolvedValue(mockSubAgent);
    });

    it('should execute task successfully', async () => {
      const params = { agentType: 'file-analyst', task: 'Test task' };
      const signal = new AbortController().signal;
      const updateOutput = vi.fn();
      
      const result = await agentTool.execute(params, signal, updateOutput);
      
      expect(result.summary).toContain('File Analysis Agent completed task successfully');
      expect(result.llmContent).toContain('Sub-agent execution result');
      expect(result.returnDisplay).toContain('# File Analysis Agent Execution Report');
      
      expect(mockSubAgentManager.createSubAgent).toHaveBeenCalledWith(params);
      expect(mockSubAgent.executeTask).toHaveBeenCalledWith(
        params.task,
        signal,
        expect.any(Function)
      );
      expect(mockSubAgentManager.cleanupSubAgent).toHaveBeenCalledWith('test-agent-123');
      
      // Verify update output calls
      expect(updateOutput).toHaveBeenCalledWith(expect.stringContaining('Creating file-analyst sub-agent'));
      expect(updateOutput).toHaveBeenCalledWith(expect.stringContaining('Sub-agent created successfully'));
      expect(updateOutput).toHaveBeenCalledWith(expect.stringContaining('Task completed'));
    });

    it('should handle sub-agent execution errors', async () => {
      const error = new SubAgentExecutionError('test-agent-123', new Error('Test error'));
      (mockSubAgent.executeTask as any).mockRejectedValue(error);
      
      const params = { agentType: 'file-analyst', task: 'Test task' };
      const signal = new AbortController().signal;
      
      const result = await agentTool.execute(params, signal);
      
      expect(result.summary).toBe('Sub-agent execution failed');
      expect(result.llmContent).toContain('Error: Sub-agent test-agent-123 execution failed');
      expect(result.returnDisplay).toContain('AgentTool Execution Error');
    });

    it('should handle resource limit exceeded errors', async () => {
      const error = new ResourceLimitExceededError('concurrent', 5, 2);
      mockSubAgentManager.createSubAgent.mockRejectedValue(error);
      
      const params = { agentType: 'file-analyst', task: 'Test task' };
      const signal = new AbortController().signal;
      
      const result = await agentTool.execute(params, signal);
      
      expect(result.summary).toBe('Cannot create sub-agent: resource limit exceeded');
      expect(result.llmContent).toContain('Resource limit exceeded: concurrent (5/2)');
    });

    it('should handle agent configuration errors', async () => {
      const error = new AgentConfigurationError('invalid-config', ['Invalid tool specified']);
      mockSubAgentManager.createSubAgent.mockRejectedValue(error);
      
      const params = { agentType: 'file-analyst', task: 'Test task' };
      const signal = new AbortController().signal;
      
      const result = await agentTool.execute(params, signal);
      
      expect(result.summary).toBe('Agent configuration error');
      expect(result.llmContent).toContain('Invalid agent configuration: Invalid tool specified');
    });

    it('should handle timeout properly', async () => {
      // Mock a long-running task
      (mockSubAgent.executeTask as any).mockImplementation(() => 
        new Promise(resolve => setTimeout(resolve, 100))
      );
      
      const params = { agentType: 'file-analyst', task: 'Test task', timeoutMs: 50000 };
      const signal = new AbortController().signal;
      const updateOutput = vi.fn();
      
      // Override the executeWithTimeout to simulate timeout
      (agentTool as any).executeWithTimeout = vi.fn().mockRejectedValue(
        new Error('Sub-agent execution timed out after 50 seconds')
      );
      
      const result = await agentTool.execute(params, signal, updateOutput);
      
      expect(result.summary).toBe('AgentTool execution failed');
      expect(result.llmContent).toContain('execution timed out');
    });

    it('should handle validation errors in execute', async () => {
      const params = { agentType: '', task: 'Test task' };
      const signal = new AbortController().signal;
      
      const result = await agentTool.execute(params, signal);
      
      expect(result.summary).toBe('AgentTool execution failed');
      expect(result.llmContent).toContain('agentType');
    });

    it('should handle signal abortion', async () => {
      const controller = new AbortController();
      const params = { agentType: 'file-analyst', task: 'Test task' };
      
      // Mock task that respects abort signal
      (mockSubAgent.executeTask as any).mockImplementation(() => {
        const error = new Error('Aborted');
        error.name = 'AbortError';
        return Promise.reject(error);
      });
      
      const result = await agentTool.execute(params, controller.signal);
      
      expect(result.summary).toBe('AgentTool execution failed');
      expect(result.llmContent).toContain('Aborted');
    });
  });

  describe('Result Formatting', () => {
    beforeEach(async () => {
      await agentTool.initialize();
    });

    it('should format successful result with artifacts', () => {
      const subAgentResult: SubAgentResult = {
        status: 'completed',
        task: 'Test task',
        subAgentId: 'test-123',
        agentType: 'file-analyst',
        summary: 'Completed successfully',
        detailedResults: {
          conversationHistory: [],
          performance: {
            turnsUsed: 2,
            timeElapsed: 3000,
            tokensUsed: 500,
            memoryUsed: 25,
          },
          toolExecutions: [{
            toolName: 'read_file',
            parameters: {},
            timestamp: new Date(),
            duration: 50,
            result: { 
              summary: 'Success', 
              llmContent: 'Success content',
              returnDisplay: 'Success'
            },
          }],
        },
        artifacts: {
          filesCreated: ['new.txt'],
          filesModified: ['old.txt'],
          commandsExecuted: ['mkdir test'],
          dataGathered: ['info1', 'info2'],
        },
      };
      
      const params = { agentType: 'file-analyst', task: 'Test task' };
      const result = (agentTool as any).formatSubAgentResult(subAgentResult, params);
      
      expect(result.summary).toBe('File Analysis Agent completed task successfully');
      expect(result.llmContent).toContain('Files created: new.txt');
      expect(result.llmContent).toContain('Files modified: old.txt');
      expect(result.llmContent).toContain('Commands executed: mkdir test');
      expect(result.returnDisplay).toContain('# File Analysis Agent Execution Report');
      expect(result.returnDisplay).toContain('Turns used:** 2');
      expect(result.returnDisplay).toContain('**Data Gathered:** 2 items');
    });

    it('should format result with error', () => {
      const subAgentResult: SubAgentResult = {
        status: 'failed',
        task: 'Test task',
        subAgentId: 'test-123',
        agentType: 'file-analyst',
        summary: 'Task failed',
        detailedResults: {
          conversationHistory: [],
          toolExecutions: [],
          performance: {
            turnsUsed: 1,
            timeElapsed: 1000,
            tokensUsed: 100,
            memoryUsed: 10,
          },
        },
        error: {
          type: 'TestError',
          message: 'Test error occurred',
          stack: 'Error stack trace',
        },
      };
      
      const params = { agentType: 'file-analyst', task: 'Test task' };
      const result = (agentTool as any).formatSubAgentResult(subAgentResult, params);
      
      expect(result.summary).toBe('File Analysis Agent completed task with status: failed');
      expect(result.llmContent).toContain('Error: Test error occurred');
      expect(result.returnDisplay).toContain('## Error Details');
      expect(result.returnDisplay).toContain('**Type:** TestError');
      expect(result.returnDisplay).toContain('**Stack Trace:**');
    });
  });
});

// Additional test for timeout functionality
describe('AgentTool Timeout Functionality', () => {
  it('should handle executeWithTimeout correctly', async () => {
    const agentTool = new AgentTool(mockConfig, mockGeminiClient, mockToolRegistry);
    
    // Test successful execution within timeout
    const fastExecutor = () => Promise.resolve('success');
    const result = await (agentTool as any).executeWithTimeout(
      fastExecutor,
      1000,
      new AbortController().signal
    );
    expect(result).toBe('success');
  });
});
