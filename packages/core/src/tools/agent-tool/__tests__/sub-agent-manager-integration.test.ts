/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { Config } from '../../../config/config.js';
import { GeminiClient } from '../../../core/client.js';
import { ToolRegistry } from '../../tool-registry.js';
import { SubAgentManager } from '../sub-agent-manager.js';
import { AgentToolParams, ResourceLimitExceededError } from '../types.js';

// Mock only the external dependencies, not our core logic
vi.mock('../../../config/config.js');
vi.mock('../../../core/client.js');
vi.mock('../../tool-registry.js');

/**
 * Integration tests for SubAgentManager with real configuration files
 * This tests the actual integration without mocking our core logic
 */
describe('SubAgentManager Integration Tests', () => {
  let tempDir: string;
  let subAgentManager: SubAgentManager;
  let mockConfig: Config;
  let mockGeminiClient: GeminiClient;
  let mockToolRegistry: ToolRegistry;

  beforeEach(async () => {
    // Create a temporary directory for test configs
    tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'sii-agent-test-'));
    
    // Setup mocks for external dependencies only
    mockToolRegistry = {
      getTool: vi.fn().mockReturnValue({
        name: 'read_file',
        execute: vi.fn(),
      }),
      registerTool: vi.fn(),
      getFunctionDeclarations: vi.fn().mockReturnValue([]),
    } as unknown as ToolRegistry;

    mockConfig = {
      getToolRegistry: vi.fn().mockReturnValue(mockToolRegistry),
    } as unknown as Config;

    mockGeminiClient = {
      startChat: vi.fn(),
    } as unknown as GeminiClient;

    // Create SubAgentManager with real config system
    subAgentManager = new SubAgentManager(mockConfig, mockGeminiClient);
    
    // Override config paths to use temp directory
    const configManager = (subAgentManager as any).configManager;
    configManager.configPaths = [tempDir];
  });

  afterEach(async () => {
    // Clean up temp directory
    if (fs.existsSync(tempDir)) {
      await fs.promises.rm(tempDir, { recursive: true, force: true });
    }
  });

  describe('Real Configuration Integration', () => {
    it('should load and use real configuration files', async () => {
      // Copy real fixture files to temp directory
      const fixturesDir = path.join(__dirname, 'fixtures');
      const files = await fs.promises.readdir(fixturesDir);
      for (const file of files) {
        const srcPath = path.join(fixturesDir, file);
        const destPath = path.join(tempDir, file);
        await fs.promises.copyFile(srcPath, destPath);
      }

      // Initialize with real configs
      await subAgentManager.initialize();

      // Verify configurations were loaded
      const availableTypes = subAgentManager.getAvailableAgentTypes();
      expect(availableTypes).toContain('file-analyst');
      expect(availableTypes).toContain('research-agent');
      expect(availableTypes).toContain('code-reviewer');

      // Test getting specific configurations
      const fileAnalyst = subAgentManager.getAgentConfig('file-analyst');
      expect(fileAnalyst).toBeDefined();
      expect(fileAnalyst?.displayName).toBe('File Analyst');
      expect(fileAnalyst?.allowedTools).toContain('read_file');

      const researchAgent = subAgentManager.getAgentConfig('research-agent');
      expect(researchAgent).toBeDefined();
      expect(researchAgent?.displayName).toBe('Research Agent');
      expect(researchAgent?.allowedTools).toContain('web_search');

      const codeReviewer = subAgentManager.getAgentConfig('code-reviewer');
      expect(codeReviewer).toBeDefined();
      expect(codeReviewer?.displayName).toBe('Code Reviewer');
      expect(codeReviewer?.resourceLimits.maxTokens).toBe(40000);
    });

    it('should handle missing configuration directory gracefully', async () => {
      // Don't create any config files
      await subAgentManager.initialize();

      // Should have no configurations
      const availableTypes = subAgentManager.getAvailableAgentTypes();
      expect(availableTypes).toEqual([]);

      // Should handle unknown agent type gracefully
      const params: AgentToolParams = {
        agentType: 'non-existent',
        task: 'Test task',
      };

      await expect(subAgentManager.createSubAgent(params)).rejects.toThrow(
        'Unknown agent type: non-existent'
      );
    });

    it('should enforce resource limits from real configurations', async () => {
      // Create a config with low concurrent limit
      const lowLimitConfig = {
        type: 'limited-agent',
        displayName: 'Limited Agent',
        description: 'Agent with low limits for testing',
        allowedTools: ['read_file'],
        contextSharing: 'partial',
        maxTurns: 5,
        timeoutMs: 60000,
        systemPrompt: 'Test agent with limits',
        resourceLimits: {
          maxConcurrent: 1, // Very low limit
          maxMemoryMb: 128,
          maxTokens: 1000,
        },
      };

      await fs.promises.writeFile(
        path.join(tempDir, 'limited-agent.json'),
        JSON.stringify(lowLimitConfig, null, 2)
      );

      await subAgentManager.initialize();

      const params: AgentToolParams = {
        agentType: 'limited-agent',
        task: 'Test task',
      };

      // Create first agent (should succeed)
      const firstAgent = await subAgentManager.createSubAgent(params);
      expect(firstAgent).toBeDefined();

      // Try to create second agent (should fail due to concurrent limit)
      await expect(subAgentManager.createSubAgent(params)).rejects.toThrow(
        ResourceLimitExceededError
      );

      // Clean up first agent
      await subAgentManager.cleanupSubAgent(firstAgent.getId());

      // Now should be able to create another agent
      const secondAgent = await subAgentManager.createSubAgent(params);
      expect(secondAgent).toBeDefined();
    });

    it('should validate tool availability in real configurations', async () => {
      // Create config with invalid tool
      const invalidConfig = {
        type: 'invalid-agent',
        displayName: 'Invalid Agent',
        description: 'Agent with invalid tools',
        allowedTools: ['non_existent_tool', 'another_invalid_tool'],
        contextSharing: 'partial',
        maxTurns: 10,
        timeoutMs: 300000,
        systemPrompt: 'Test agent with invalid tools',
        resourceLimits: {
          maxConcurrent: 2,
          maxMemoryMb: 512,
          maxTokens: 50000,
        },
      };

      await fs.promises.writeFile(
        path.join(tempDir, 'invalid-agent.json'),
        JSON.stringify(invalidConfig, null, 2)
      );

      await subAgentManager.initialize();

      // Should not load the invalid configuration
      const availableTypes = subAgentManager.getAvailableAgentTypes();
      expect(availableTypes).not.toContain('invalid-agent');
    });

    it('should track resource usage accurately', async () => {
      // Copy real fixture files
      const fixturesDir = path.join(__dirname, 'fixtures');
      const files = await fs.promises.readdir(fixturesDir);
      for (const file of files) {
        const srcPath = path.join(fixturesDir, file);
        const destPath = path.join(tempDir, file);
        await fs.promises.copyFile(srcPath, destPath);
      }

      await subAgentManager.initialize();

      const initialUsage = subAgentManager.getResourceUsage();
      expect(initialUsage.activeAgents).toBe(0);

      // Create some agents
      const params: AgentToolParams = {
        agentType: 'file-analyst',
        task: 'Test task',
      };

      const agent1 = await subAgentManager.createSubAgent(params);
      const agent2 = await subAgentManager.createSubAgent(params);

      const midUsage = subAgentManager.getResourceUsage();
      expect(midUsage.activeAgents).toBe(2);

      // Clean up one agent
      await subAgentManager.cleanupSubAgent(agent1.getId());

      const finalUsage = subAgentManager.getResourceUsage();
      expect(finalUsage.activeAgents).toBe(1);

      // Clean up remaining agent
      await subAgentManager.cleanupSubAgent(agent2.getId());

      const endUsage = subAgentManager.getResourceUsage();
      expect(endUsage.activeAgents).toBe(0);
    });
  });

  describe('Configuration Priority System', () => {
    it('should handle project configs overriding global configs', async () => {
      // Create global config directory
      const globalDir = path.join(tempDir, 'global');
      await fs.promises.mkdir(globalDir);

      // Create project config directory  
      const projectDir = path.join(tempDir, 'project');
      await fs.promises.mkdir(projectDir);

      // Override config paths
      const configManager = (subAgentManager as any).configManager;
      configManager.configPaths = [globalDir, projectDir];

      // Create global config
      const globalConfig = {
        type: 'test-agent',
        displayName: 'Global Agent',
        description: 'Global configuration',
        allowedTools: ['read_file'],
        contextSharing: 'partial',
        maxTurns: 10,
        timeoutMs: 300000,
        systemPrompt: 'Global prompt',
        resourceLimits: {
          maxConcurrent: 2,
          maxMemoryMb: 256,
          maxTokens: 25000,
        },
      };

      await fs.promises.writeFile(
        path.join(globalDir, 'test-agent.json'),
        JSON.stringify(globalConfig, null, 2)
      );

      // Create project config that overrides global
      const projectConfig = {
        type: 'test-agent',
        displayName: 'Project Agent', // Different display name
        description: 'Project-specific configuration',
        allowedTools: ['read_file', 'grep'], // Additional tools
        contextSharing: 'full', // Different sharing mode
        maxTurns: 20, // Higher limit
        timeoutMs: 600000,
        systemPrompt: 'Project-specific prompt',
        resourceLimits: {
          maxConcurrent: 4, // Higher limit
          maxMemoryMb: 512,
          maxTokens: 50000,
        },
      };

      await fs.promises.writeFile(
        path.join(projectDir, 'test-agent.json'),
        JSON.stringify(projectConfig, null, 2)
      );

      await subAgentManager.initialize();

      // Should use project config (overrides global)
      const config = subAgentManager.getAgentConfig('test-agent');
      expect(config).toBeDefined();
      expect(config?.displayName).toBe('Project Agent'); // From project config
      expect(config?.allowedTools).toContain('grep'); // From project config
      expect(config?.contextSharing).toBe('full'); // From project config
      expect(config?.maxTurns).toBe(20); // From project config
      expect(config?.resourceLimits.maxConcurrent).toBe(4); // From project config
    });
  });
});
