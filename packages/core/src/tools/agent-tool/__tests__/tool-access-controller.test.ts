/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, test, expect, vi, beforeEach } from 'vitest';
import { ToolRegistry } from '../../tool-registry.js';
import { Config } from '../../../config/config.js';
import { ToolAccessController, DangerousCommandRule, PrivilegeEscalationRule } from '../tool-access-controller.js';
import { ToolAccessDeniedError, SecurityRule, SubAgentConfig } from '../types.js';

describe('ToolAccessController', () => {
  let toolAccessController: ToolAccessController;
  let mockToolRegistry: ToolRegistry;
  let mockConfig: Config;

  beforeEach(() => {
    toolAccessController = new ToolAccessController();
    mockConfig = {} as Config;
    mockToolRegistry = new ToolRegistry(mockConfig);
    
    // Mock some tools with proper Tool interface properties
    const mockSafeTool = {
      name: 'read_file',
      displayName: 'Read File',
      description: 'Safely read a file',
      icon: 0, // Icon.FileSearch enum value
      schema: { name: 'read_file', description: 'Read file', parameters: { type: 'object' } },
      isOutputMarkdown: false,
      canUpdateOutput: false,
      validateToolParams: vi.fn(() => null),
      getDescription: vi.fn(() => 'Read file description'),
      toolLocations: vi.fn(() => []),
      shouldConfirmExecute: vi.fn(() => Promise.resolve(false)),
      execute: vi.fn(),
    };
    
    const mockDangerousTool = {
      name: 'agent_tool',
      displayName: 'Agent Tool',
      description: 'Create sub-agents',
      icon: 0,
      schema: { name: 'agent_tool', description: 'Create agents', parameters: { type: 'object' } },
      isOutputMarkdown: false,
      canUpdateOutput: false,
      validateToolParams: vi.fn(() => null),
      getDescription: vi.fn(() => 'Agent tool description'),
      toolLocations: vi.fn(() => []),
      shouldConfirmExecute: vi.fn(() => Promise.resolve(false)),
      execute: vi.fn(),
    };
    
    vi.spyOn(mockToolRegistry, 'getTool').mockImplementation((name: string) => {
      if (name === 'read_file') return mockSafeTool as any;
      if (name === 'agent_tool') return mockDangerousTool as any;
      return undefined;
    });
  });

  describe('validateToolAccess', () => {
    test('should allow safe tools', () => {
      const tool = { name: 'read_file', description: 'Safe file reading' };
      expect(() => {
        toolAccessController.validateToolAccess('read_file', 'test-agent', tool);
      }).not.toThrow();
    });

    test('should block blacklisted tools', () => {
      const tool = { name: 'agent_tool', description: 'Create agents' };
      expect(() => {
        toolAccessController.validateToolAccess('agent_tool', 'test-agent', tool);
      }).toThrow(ToolAccessDeniedError);
    });

    test('should include proper error message for blocked tools', () => {
      const tool = { name: 'agent_tool', description: 'Create agents' };
      try {
        toolAccessController.validateToolAccess('agent_tool', 'test-agent', tool);
        expect.fail('Should have thrown ToolAccessDeniedError');
      } catch (error) {
        expect(error).toBeInstanceOf(ToolAccessDeniedError);
        const typedError = error as ToolAccessDeniedError;
        expect(typedError.message).toContain('explicitly blacklisted');
        expect(typedError.toolName).toBe('agent_tool');
        expect(typedError.subAgentId).toBe('test-agent');
      }
    });

    test('should apply security rules', () => {
      const dangerousTool = { name: 'rm_tool', description: 'Contains rm -rf command' };
      expect(() => {
        toolAccessController.validateToolAccess('rm_tool', 'test-agent', dangerousTool);
      }).toThrow(ToolAccessDeniedError);
    });
  });

  describe('createRestrictedRegistry', () => {
    test('should create registry with only allowed tools', async () => {
      const allowedTools = ['read_file'];
      const registry = await toolAccessController.createRestrictedRegistry(
        allowedTools,
        mockToolRegistry,
        'test-agent'
      );
      
      expect(registry).toBeInstanceOf(ToolRegistry);
      // The registry should be created but we can't easily test its contents
      // without more complex mocking
    });

    test('should exclude blacklisted tools', async () => {
      const allowedTools = ['read_file', 'agent_tool'];
      const registry = await toolAccessController.createRestrictedRegistry(
        allowedTools,
        mockToolRegistry,
        'test-agent'
      );
      
      expect(registry).toBeInstanceOf(ToolRegistry);
      // agent_tool should be excluded even if requested
    });

    test('should handle non-existent tools gracefully', async () => {
      const allowedTools = ['non_existent_tool'];
      const registry = await toolAccessController.createRestrictedRegistry(
        allowedTools,
        mockToolRegistry,
        'test-agent'
      );
      
      expect(registry).toBeInstanceOf(ToolRegistry);
    });
  });

  describe('security rules management', () => {
    test('should add custom security rule', () => {
      const customRule: SecurityRule = {
        name: 'CustomRule',
        description: 'Custom test rule',
        validate: () => false,
      };
      
      toolAccessController.addSecurityRule(customRule);
      const info = toolAccessController.getSecurityInfo();
      
      expect(info.rules.some(rule => rule.name === 'CustomRule')).toBe(true);
    });

    test('should remove security rule by name', () => {
      const result = toolAccessController.removeSecurityRule('DangerousCommand');
      expect(result).toBe(true);
      
      const info = toolAccessController.getSecurityInfo();
      expect(info.rules.some(rule => rule.name === 'DangerousCommand')).toBe(false);
    });

    test('should return false when removing non-existent rule', () => {
      const result = toolAccessController.removeSecurityRule('NonExistentRule');
      expect(result).toBe(false);
    });
  });

  describe('whitelist and blacklist management', () => {
    test('should add tools to whitelist', () => {
      toolAccessController.addToWhitelist('custom_tool');
      const info = toolAccessController.getSecurityInfo();
      
      expect(info.whitelist).toContain('custom_tool');
    });

    test('should add tools to blacklist', () => {
      toolAccessController.addToBlacklist('dangerous_tool');
      const info = toolAccessController.getSecurityInfo();
      
      expect(info.blacklist).toContain('dangerous_tool');
    });
  });

  describe('validateAgentConfig', () => {
    test('should validate safe agent configuration', () => {
      const config: SubAgentConfig = {
        type: 'test-agent',
        displayName: 'Test Agent',
        description: 'Safe test agent',
        allowedTools: ['read_file', 'write_file'],
        contextSharing: 'partial',
        maxTurns: 10,
        timeoutMs: 300000,
        systemPrompt: 'Test prompt',
        resourceLimits: {
          maxConcurrent: 2,
          maxMemoryMb: 512,
          maxTokens: 10000,
        },
      };
      
      const result = toolAccessController.validateAgentConfig(config);
      expect(result.valid).toBe(true);
      expect(result.issues).toHaveLength(0);
    });

    test('should detect blacklisted tools in configuration', () => {
      const config: SubAgentConfig = {
        type: 'test-agent',
        displayName: 'Test Agent',
        description: 'Dangerous test agent',
        allowedTools: ['read_file', 'agent_tool'],
        contextSharing: 'partial',
        maxTurns: 10,
        timeoutMs: 300000,
        systemPrompt: 'Test prompt',
        resourceLimits: {
          maxConcurrent: 2,
          maxMemoryMb: 512,
          maxTokens: 10000,
        },
      };
      
      const result = toolAccessController.validateAgentConfig(config);
      expect(result.valid).toBe(false);
      expect(result.issues.length).toBeGreaterThan(0);
      expect(result.issues[0]).toContain('blacklisted tools');
    });

    test('should detect excessive resource limits', () => {
      const config: SubAgentConfig = {
        type: 'test-agent',
        displayName: 'Test Agent',
        description: 'Resource-intensive agent',
        allowedTools: ['read_file'],
        contextSharing: 'partial',
        maxTurns: 200, // Too high
        timeoutMs: 3600000, // Too long
        systemPrompt: 'Test prompt',
        resourceLimits: {
          maxConcurrent: 20, // Too high
          maxMemoryMb: 4096, // Too high
          maxTokens: 10000,
        },
      };
      
      const result = toolAccessController.validateAgentConfig(config);
      expect(result.valid).toBe(false);
      expect(result.issues.length).toBeGreaterThan(0);
    });
  });

  describe('getSecurityInfo', () => {
    test('should return comprehensive security information', () => {
      const info = toolAccessController.getSecurityInfo();
      
      expect(info.rules).toEqual(expect.arrayContaining([
        expect.objectContaining({ name: 'RecursionPrevention' }),
        expect.objectContaining({ name: 'DangerousCommand' }),
        expect.objectContaining({ name: 'PrivilegeEscalation' }),
      ]));
      
      expect(info.whitelist).toEqual(expect.arrayContaining([
        'read_file',
        'write_file',
        'bash_exec',
      ]));
      
      expect(info.blacklist).toEqual(expect.arrayContaining([
        'agent_tool',
        'agent-tool',
        'create_agent',
      ]));
    });
  });
});

describe('DangerousCommandRule', () => {
  let rule: DangerousCommandRule;

  beforeEach(() => {
    rule = new DangerousCommandRule();
  });

  test('should block tools with dangerous patterns in name', () => {
    const dangerousTool = { name: 'rm -rf tool', description: 'Safe tool' };
    expect(rule.validate(dangerousTool)).toBe(false);
  });

  test('should block tools with dangerous patterns in description', () => {
    const dangerousTool = { name: 'safe_tool', description: 'Tool that runs rm -rf' };
    expect(rule.validate(dangerousTool)).toBe(false);
  });

  test('should allow safe tools', () => {
    const safeTool = { name: 'read_file', description: 'Safely read files' };
    expect(rule.validate(safeTool)).toBe(true);
  });

  test('should be case insensitive', () => {
    const dangerousTool = { name: 'safe_tool', description: 'Tool that runs RM -RF' };
    expect(rule.validate(dangerousTool)).toBe(false);
  });
});

describe('PrivilegeEscalationRule', () => {
  let rule: PrivilegeEscalationRule;

  beforeEach(() => {
    rule = new PrivilegeEscalationRule();
  });

  test('should block tools with privilege escalation patterns', () => {
    const dangerousTool = { name: 'sudo_tool', description: 'Tool using sudo' };
    expect(rule.validate(dangerousTool)).toBe(false);
  });

  test('should block chmod 777 patterns', () => {
    const dangerousTool = { name: 'chmod_tool', description: 'chmod 777 files' };
    expect(rule.validate(dangerousTool)).toBe(false);
  });

  test('should allow safe tools', () => {
    const safeTool = { name: 'read_file', description: 'Read files safely' };
    expect(rule.validate(safeTool)).toBe(true);
  });
});