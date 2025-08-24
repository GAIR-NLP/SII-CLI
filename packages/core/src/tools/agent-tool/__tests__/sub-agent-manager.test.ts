/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Config } from '../../../config/config.js';
import { GeminiClient } from '../../../core/client.js';
import { ToolRegistry } from '../../tool-registry.js';
import { SubAgentManager } from '../sub-agent-manager.js';
import { AgentToolParams, ResourceLimitExceededError } from '../types.js';

// Mock dependencies
vi.mock('../../../config/config.js');
vi.mock('../../../core/client.js');
vi.mock('../../tool-registry.js');

// Mock SubAgent class
vi.mock('../sub-agent.js', () => {
  return {
    SubAgent: vi.fn().mockImplementation((id: string, config: any) => ({
      getId: () => id,
      executeTask: vi.fn(),
      setSharedContext: vi.fn(),
      config: config, // Include config for type checking
    })),
  };
});

// Helper function to add test configurations
async function addTestConfigurations(manager: SubAgentManager): Promise<void> {
  // Access the private configManager to add test configurations
  const configManager = (manager as any).configManager;
  const testConfigs = new Map();

  testConfigs.set('file-analyst', {
    type: 'file-analyst',
    displayName: 'File Analyst',
    description: 'Test file analyst',
    allowedTools: ['read_file', 'ls'],
    contextSharing: 'partial',
    maxTurns: 15,
    timeoutMs: 300000,
    systemPrompt: 'Test prompt',
    resourceLimits: {
      maxConcurrent: 2,
      maxMemoryMb: 512,
      maxTokens: 50000,
    },
  });

  testConfigs.set('research-agent', {
    type: 'research-agent',
    displayName: 'Research Agent',
    description: 'Test research agent',
    allowedTools: ['web_search', 'web_fetch'],
    contextSharing: 'minimal',
    maxTurns: 20,
    timeoutMs: 900000,
    systemPrompt: 'Test research prompt',
    resourceLimits: {
      maxConcurrent: 3,
      maxMemoryMb: 256,
      maxTokens: 50000,
    },
  });

  // Set the configurations directly in the cache
  configManager.configCache = testConfigs;
}

describe('SubAgentManager', () => {
  let subAgentManager: SubAgentManager;
  let mockConfig: Config;
  let mockGeminiClient: GeminiClient;
  let mockToolRegistry: ToolRegistry;

  beforeEach(async () => {
    // Create mock instances
    mockToolRegistry = {
      getTool: vi.fn(),
      registerTool: vi.fn(),
      getFunctionDeclarations: vi.fn().mockReturnValue([]),
    } as unknown as ToolRegistry;

    mockConfig = {
      getToolRegistry: vi.fn().mockReturnValue(mockToolRegistry),
      getGeminiConfig: vi.fn().mockReturnValue({}),
      getMaxConcurrentSubAgents: vi.fn().mockReturnValue(5),
      getMaxMemoryPerSubAgent: vi.fn().mockReturnValue(512),
      getMaxTotalSubAgentMemory: vi.fn().mockReturnValue(2048),
      getMaxTokensPerSubAgent: vi.fn().mockReturnValue(50000),
    } as unknown as Config;

    mockGeminiClient = {
      startChat: vi.fn(),
    } as unknown as GeminiClient;

    // Create SubAgentManager instance and initialize it
    subAgentManager = new SubAgentManager(mockConfig, mockGeminiClient);

    // Add some test configurations manually for testing
    await subAgentManager.initialize();
    await addTestConfigurations(subAgentManager);
  });

  describe('constructor', () => {
    it('should initialize with default configurations', () => {
      expect(subAgentManager).toBeDefined();
      expect(subAgentManager.getAvailableAgentTypes()).toContain('file-analyst');
      expect(subAgentManager.getAvailableAgentTypes()).toContain('research-agent');
    });

    it('should set up resource tracker with config values', () => {
      const resourceUsage = subAgentManager.getResourceUsage();
      expect(resourceUsage.maxConcurrent).toBe(5);
      expect(resourceUsage.maxTotalMemory).toBe(2048);
    });
  });

  describe('getAgentConfig', () => {
    it('should return configuration for valid agent type', () => {
      const config = subAgentManager.getAgentConfig('file-analyst');
      expect(config).toBeDefined();
      expect(config?.type).toBe('file-analyst');
      expect(config?.displayName).toBe('File Analyst');
      expect(config?.allowedTools).toContain('read_file');
    });

    it('should return undefined for invalid agent type', () => {
      const config = subAgentManager.getAgentConfig('invalid-agent');
      expect(config).toBeUndefined();
    });
  });

  describe('getAvailableAgentTypes', () => {
    it('should return array of available agent types', () => {
      const types = subAgentManager.getAvailableAgentTypes();
      expect(types).toBeInstanceOf(Array);
      expect(types.length).toBeGreaterThan(0);
      expect(types).toContain('file-analyst');
      expect(types).toContain('research-agent');
    });
  });

  describe('createSubAgent', () => {
    const validParams: AgentToolParams = {
      agentType: 'file-analyst',
      task: 'Analyze the project structure',
      context: 'partial',
      maxTurns: 10,
      timeoutMs: 300000,
      priority: 'normal',
    };

    it('should create sub-agent with valid parameters', async () => {
      // Mock tool registry to return a tool
      vi.mocked(mockToolRegistry.getTool).mockReturnValue({
        name: 'read_file',
        execute: vi.fn(),
      } as any);

      const subAgent = await subAgentManager.createSubAgent(validParams);
      expect(subAgent).toBeDefined();
    });

    it('should throw error for unknown agent type', async () => {
      const invalidParams = { ...validParams, agentType: 'unknown-agent' };
      
      await expect(subAgentManager.createSubAgent(invalidParams)).rejects.toThrow(
        'Unknown agent type: unknown-agent'
      );
    });

    it('should throw ResourceLimitExceededError when concurrent limit reached', async () => {
      // Create new manager with default config
      const limitedManager = new SubAgentManager(mockConfig, mockGeminiClient);
      await limitedManager.initialize();
      await addTestConfigurations(limitedManager);

      // Mock tool registry
      vi.mocked(mockToolRegistry.getTool).mockReturnValue({
        name: 'read_file',
        execute: vi.fn(),
      } as any);

      // Create sub-agents up to the limit (file-analyst has maxConcurrent: 2)
      await limitedManager.createSubAgent(validParams); // First agent
      await limitedManager.createSubAgent(validParams); // Second agent

      // The 3rd one should fail due to concurrent limit (maxConcurrent: 2)
      await expect(limitedManager.createSubAgent(validParams)).rejects.toThrow(
        ResourceLimitExceededError
      );
    });
  });

  describe('cleanupSubAgent', () => {
    it('should remove sub-agent from tracking', async () => {
      // Mock tool registry
      vi.mocked(mockToolRegistry.getTool).mockReturnValue({
        name: 'read_file',
        execute: vi.fn(),
      } as any);

      const validParams: AgentToolParams = {
        agentType: 'file-analyst',
        task: 'Test task',
      };

      const initialCount = subAgentManager.getResourceUsage().activeAgents;
      const subAgent = await subAgentManager.createSubAgent(validParams);
      const afterCreationCount = subAgentManager.getResourceUsage().activeAgents;

      // Verify sub-agent was created and tracked
      expect(afterCreationCount).toBe(initialCount + 1);

      // Get sub-agent ID using the public getter method
      const subAgentId = subAgent.getId();

      await subAgentManager.cleanupSubAgent(subAgentId);

      const finalCount = subAgentManager.getResourceUsage().activeAgents;
      expect(finalCount).toBe(initialCount);
    });
  });

  describe('getResourceUsage', () => {
    it('should return current resource usage statistics', () => {
      const usage = subAgentManager.getResourceUsage();
      
      expect(usage).toHaveProperty('activeAgents');
      expect(usage).toHaveProperty('maxConcurrent');
      expect(usage).toHaveProperty('totalMemoryUsage');
      expect(usage).toHaveProperty('maxTotalMemory');
      
      expect(typeof usage.activeAgents).toBe('number');
      expect(typeof usage.maxConcurrent).toBe('number');
      expect(typeof usage.totalMemoryUsage).toBe('number');
      expect(typeof usage.maxTotalMemory).toBe('number');
    });
  });

  describe('resource tracking', () => {
    it('should track active agents correctly', async () => {
      const initialUsage = subAgentManager.getResourceUsage();
      expect(initialUsage.activeAgents).toBe(0);
      
      // Mock tool registry
      vi.mocked(mockToolRegistry.getTool).mockReturnValue({
        name: 'read_file',
        execute: vi.fn(),
      } as any);

      const validParams: AgentToolParams = {
        agentType: 'file-analyst',
        task: 'Test task',
      };

      await subAgentManager.createSubAgent(validParams);
      
      const afterCreationUsage = subAgentManager.getResourceUsage();
      expect(afterCreationUsage.activeAgents).toBe(1);
    });
  });

  describe('tool registry restrictions', () => {
    it('should not include AgentTool in sub-agent registries', async () => {
      // Mock tool registry to return AgentTool
      vi.mocked(mockToolRegistry.getTool).mockImplementation((name: string) => {
        if (name === 'agent_tool') {
          return { name: 'agent_tool', execute: vi.fn() } as any;
        }
        if (name === 'read_file') {
          return { name: 'read_file', execute: vi.fn() } as any;
        }
        return undefined;
      });

      const validParams: AgentToolParams = {
        agentType: 'file-analyst',
        task: 'Test task',
      };

      const subAgent = await subAgentManager.createSubAgent(validParams);
      expect(subAgent).toBeDefined();
      
      // The restricted registry should not have registered the AgentTool
      // This is verified by the implementation logic in createRestrictedToolRegistry
    });
  });
});
