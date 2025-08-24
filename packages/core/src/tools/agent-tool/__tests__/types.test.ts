/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Type } from '@google/genai';
import { describe, expect, it } from 'vitest';
import {
  AgentConfigurationError,
  AgentToolParams,
  AgentToolSchema,
  ResourceLimitExceededError,
  SubAgentConfig,
  SubAgentExecutionError,
  SubAgentResult,
  ToolAccessDeniedError,
  ToolExecution
} from '../types.js';

describe('AgentTool Types', () => {
  describe('AgentToolParams', () => {
    it('should accept valid parameters', () => {
      const params: AgentToolParams = {
        agentType: 'file-analyst',
        task: 'Analyze the project structure',
        context: 'partial',
        maxTurns: 10,
        timeoutMs: 300000,
        priority: 'normal',
      };

      expect(params.agentType).toBe('file-analyst');
      expect(params.task).toBe('Analyze the project structure');
      expect(params.context).toBe('partial');
      expect(params.maxTurns).toBe(10);
      expect(params.timeoutMs).toBe(300000);
      expect(params.priority).toBe('normal');
    });

    it('should accept minimal required parameters', () => {
      const params: AgentToolParams = {
        agentType: 'research-agent',
        task: 'Research the latest trends',
      };

      expect(params.agentType).toBe('research-agent');
      expect(params.task).toBe('Research the latest trends');
      expect(params.context).toBeUndefined();
      expect(params.maxTurns).toBeUndefined();
      expect(params.timeoutMs).toBeUndefined();
      expect(params.priority).toBeUndefined();
    });
  });

  describe('SubAgentConfig', () => {
    it('should accept valid configuration', () => {
      const config: SubAgentConfig = {
        type: 'file-analyst',
        displayName: 'File Analysis Agent',
        description: 'Specialized in analyzing file structures and content',
        allowedTools: ['read_file', 'ls', 'grep'],
        contextSharing: 'partial',
        maxTurns: 15,
        timeoutMs: 300000,
        systemPrompt: 'You are a file analysis specialist.',
        resourceLimits: {
          maxConcurrent: 2,
          maxMemoryMb: 512,
          maxTokens: 50000,
        },
      };

      expect(config.type).toBe('file-analyst');
      expect(config.displayName).toBe('File Analysis Agent');
      expect(config.allowedTools).toEqual(['read_file', 'ls', 'grep']);
      expect(config.resourceLimits.maxConcurrent).toBe(2);
    });
  });

  describe('SubAgentResult', () => {
    it('should accept valid result structure', () => {
      const result: SubAgentResult = {
        subAgentId: 'agent-123',
        agentType: 'file-analyst',
        task: 'Analyze project files',
        status: 'completed',
        summary: 'Analysis completed successfully',
        detailedResults: {
          conversationHistory: [],
          toolExecutions: [],
          performance: {
            turnsUsed: 5,
            timeElapsed: 30000,
            tokensUsed: 1500,
            memoryUsed: 128,
          },
        },
      };

      expect(result.subAgentId).toBe('agent-123');
      expect(result.status).toBe('completed');
      expect(result.detailedResults.performance.turnsUsed).toBe(5);
    });

    it('should accept result with error', () => {
      const result: SubAgentResult = {
        subAgentId: 'agent-456',
        agentType: 'research-agent',
        task: 'Research task',
        status: 'failed',
        summary: 'Task failed due to timeout',
        detailedResults: {
          conversationHistory: [],
          toolExecutions: [],
          performance: {
            turnsUsed: 3,
            timeElapsed: 60000,
            tokensUsed: 800,
            memoryUsed: 64,
          },
        },
        error: {
          type: 'TimeoutError',
          message: 'Task execution timed out',
          stack: 'Error stack trace...',
        },
      };

      expect(result.status).toBe('failed');
      expect(result.error?.type).toBe('TimeoutError');
      expect(result.error?.message).toBe('Task execution timed out');
    });
  });

  describe('ToolExecution', () => {
    it('should accept valid tool execution record', () => {
      const execution: ToolExecution = {
        toolName: 'read_file',
        parameters: { absolute_path: '/path/to/file.txt' },
        result: {
          summary: 'Read file successfully',
          llmContent: 'File content here',
          returnDisplay: 'File content display',
        },
        timestamp: new Date('2024-01-01T10:00:00Z'),
        duration: 1500,
      };

      expect(execution.toolName).toBe('read_file');
      expect(execution.parameters.absolute_path).toBe('/path/to/file.txt');
      expect(execution.duration).toBe(1500);
      expect(execution.timestamp).toBeInstanceOf(Date);
    });
  });

  describe('Error Types', () => {
    describe('SubAgentExecutionError', () => {
      it('should create error with sub-agent ID and original error', () => {
        const originalError = new Error('Original error message');
        const error = new SubAgentExecutionError('agent-123', originalError);

        expect(error.name).toBe('SubAgentExecutionError');
        expect(error.subAgentId).toBe('agent-123');
        expect(error.originalError).toBe(originalError);
        expect(error.message).toContain('agent-123');
        expect(error.message).toContain('Original error message');
      });

      it('should accept custom message', () => {
        const originalError = new Error('Original error');
        const error = new SubAgentExecutionError(
          'agent-456',
          originalError,
          'Custom error message'
        );

        expect(error.message).toBe('Custom error message');
      });
    });

    describe('ToolAccessDeniedError', () => {
      it('should create error with tool name and sub-agent ID', () => {
        const error = new ToolAccessDeniedError('shell', 'agent-789');

        expect(error.name).toBe('ToolAccessDeniedError');
        expect(error.toolName).toBe('shell');
        expect(error.subAgentId).toBe('agent-789');
        expect(error.message).toContain('shell');
        expect(error.message).toContain('agent-789');
      });
    });

    describe('AgentConfigurationError', () => {
      it('should create error with config path and validation errors', () => {
        const validationErrors = ['Missing displayName', 'Invalid tool list'];
        const error = new AgentConfigurationError(
          '/path/to/config.md',
          validationErrors
        );

        expect(error.name).toBe('AgentConfigurationError');
        expect(error.configPath).toBe('/path/to/config.md');
        expect(error.validationErrors).toEqual(validationErrors);
        expect(error.message).toContain('/path/to/config.md');
        expect(error.message).toContain('Missing displayName');
      });
    });

    describe('ResourceLimitExceededError', () => {
      it('should create error with limit details', () => {
        const error = new ResourceLimitExceededError('memory', 1024, 512);

        expect(error.name).toBe('ResourceLimitExceededError');
        expect(error.limitType).toBe('memory');
        expect(error.currentValue).toBe(1024);
        expect(error.maxValue).toBe(512);
        expect(error.message).toContain('memory');
        expect(error.message).toContain('1024');
        expect(error.message).toContain('512');
      });
    });
  });

  describe('AgentToolSchema', () => {
    it('should have correct structure and properties', () => {
      expect(AgentToolSchema.type).toBe(Type.OBJECT);
      expect(AgentToolSchema.properties).toBeDefined();
      expect(AgentToolSchema.required).toEqual(['agentType', 'task']);
    });

    it('should define agentType property correctly', () => {
      const agentTypeProp = AgentToolSchema.properties?.agentType;
      expect(agentTypeProp).toBeDefined();
      expect(agentTypeProp?.type).toBe(Type.STRING);
      expect(agentTypeProp?.enum).toEqual(['file-analyst', 'research-agent', 'code-writer', 'shell-executor']);
      expect(agentTypeProp?.description).toContain('Type of sub-agent to create');
    });

    it('should define task property correctly', () => {
      const taskProp = AgentToolSchema.properties?.task;
      expect(taskProp).toBeDefined();
      expect(taskProp?.type).toBe(Type.STRING);
      expect(taskProp?.description).toContain('Specific task for the sub-agent');
    });

    it('should define context property with correct enum and default', () => {
      const contextProp = AgentToolSchema.properties?.context;
      expect(contextProp).toBeDefined();
      expect(contextProp?.type).toBe(Type.STRING);
      expect(contextProp?.enum).toEqual(['full', 'partial', 'minimal']);
      expect(contextProp?.default).toBe('partial');
    });

    it('should define maxTurns property with correct constraints', () => {
      const maxTurnsProp = AgentToolSchema.properties?.maxTurns;
      expect(maxTurnsProp).toBeDefined();
      expect(maxTurnsProp?.type).toBe(Type.INTEGER);
      expect(maxTurnsProp?.minimum).toBe(1);
      expect(maxTurnsProp?.maximum).toBe(50);
      expect(maxTurnsProp?.default).toBe(15);
    });

    it('should define timeoutMs property with correct constraints', () => {
      const timeoutProp = AgentToolSchema.properties?.timeoutMs;
      expect(timeoutProp).toBeDefined();
      expect(timeoutProp?.type).toBe(Type.INTEGER);
      expect(timeoutProp?.minimum).toBe(30000);  // 30 seconds
      expect(timeoutProp?.maximum).toBe(1800000); // 30 minutes
      expect(timeoutProp?.default).toBe(300000);  // 5 minutes
    });

    it('should define priority property with correct enum and default', () => {
      const priorityProp = AgentToolSchema.properties?.priority;
      expect(priorityProp).toBeDefined();
      expect(priorityProp?.type).toBe(Type.STRING);
      expect(priorityProp?.enum).toEqual(['high', 'normal', 'low']);
      expect(priorityProp?.default).toBe('normal');
    });

    it('should have all optional properties except required ones', () => {
      const properties = AgentToolSchema.properties;
      expect(properties).toBeDefined();

      // Required properties
      expect(AgentToolSchema.required).toContain('agentType');
      expect(AgentToolSchema.required).toContain('task');

      // Optional properties should have defaults or be truly optional
      expect(properties?.context?.default).toBeDefined();
      expect(properties?.maxTurns?.default).toBeDefined();
      expect(properties?.timeoutMs?.default).toBeDefined();
      expect(properties?.priority?.default).toBeDefined();
    });
  });
});
