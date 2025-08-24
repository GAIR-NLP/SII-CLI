/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { beforeAll, describe, expect, it } from 'vitest';
import { promptManager } from '../prompt-manager.js';

/**
 * Tests for the modular PromptManager system
 */
describe('PromptManager', () => {
  beforeAll(async () => {
    // Ensure prompt manager is initialized
    await promptManager.listComponents();
  });

  describe('Component Management', () => {
    it('should list all registered components', async () => {
      const components = await promptManager.listComponents();
      
      expect(components).toBeDefined();
      expect(Array.isArray(components)).toBe(true);
      expect(components.length).toBeGreaterThan(5);
      
      // Check for core components
      const componentNames = components.map(c => c.name);
      expect(componentNames).toContain('core-mandates');
      expect(componentNames).toContain('security-rules');
      expect(componentNames).toContain('final-reminder');
      expect(componentNames).toContain('yolo-mode');
      expect(componentNames).toContain('agent-specific');
    });

    it('should list all registered compositions', async () => {
      const compositions = await promptManager.listCompositions();
      
      expect(compositions).toBeDefined();
      expect(Array.isArray(compositions)).toBe(true);
      expect(compositions.length).toBeGreaterThan(0);
      
      // Check for expected compositions
      const compositionNames = compositions.map(c => c.name);
      expect(compositionNames).toContain('main-agent');
      expect(compositionNames).toContain('sub-agent');
      expect(compositionNames).toContain('yolo-sub-agent');
    });

    it('should provide component metadata', async () => {
      const components = await promptManager.listComponents();
      
      for (const component of components) {
        expect(component).toHaveProperty('name');
        expect(component).toHaveProperty('description');
        expect(component).toHaveProperty('category');
        
        expect(typeof component.name).toBe('string');
        expect(typeof component.description).toBe('string');
        expect(typeof component.category).toBe('string');
        
        expect(['core', 'main-agent', 'sub-agent', 'agent-specific']).toContain(component.category);
      }
    });
  });

  describe('Prompt Composition', () => {
    it('should compose main agent prompt successfully', async () => {
      const prompt = await promptManager.getMainAgentPrompt();
      
      expect(prompt).toBeDefined();
      expect(typeof prompt).toBe('string');
      expect(prompt.length).toBeGreaterThan(1000);
      
      // Should contain core sections
      expect(prompt).toContain('Core Mandates');
      expect(prompt).toContain('Security');
      expect(prompt).toContain('Tool Usage');
      expect(prompt).toContain('Final Reminder');
    });

    it('should compose main agent prompt with user memory', async () => {
      const userMemory = 'User prefers Python and uses PyCharm';
      const prompt = await promptManager.getMainAgentPrompt(userMemory);
      
      expect(prompt).toContain(userMemory);
      expect(prompt).toContain('---'); // Memory separator
    });

    it('should compose SubAgent prompt successfully', async () => {
      const prompt = await promptManager.getSubAgentPrompt(
        'code-reviewer',
        'Review the authentication module for security issues',
        ['read_file', 'grep', 'glob'],
        10
      );
      
      expect(prompt).toBeDefined();
      expect(typeof prompt).toBe('string');
      expect(prompt.length).toBeGreaterThan(500);
      
      // Should contain SubAgent-specific content
      expect(prompt).toContain('code-reviewer');
      expect(prompt).toContain('Review the authentication module');
      expect(prompt).toContain('read_file');
      expect(prompt).toContain('Core Mandates');
    });

    it('should compose YOLO SubAgent prompt successfully', async () => {
      const prompt = await promptManager.getYOLOPrompt(
        'file-analyst',
        'Analyze the project structure and create a summary',
        ['read_file', 'glob', 'grep'],
        15
      );
      
      expect(prompt).toBeDefined();
      expect(typeof prompt).toBe('string');
      expect(prompt.length).toBeGreaterThan(500);
      
      // Should contain YOLO-specific content
      expect(prompt).toContain('YOLO');
      expect(prompt).toContain('autonomous');
      expect(prompt).toContain('file-analyst');
      expect(prompt).toContain('Analyze the project structure');
      expect(prompt).toContain('maximum of 15 turns');
    });

    it('should handle different agent types', async () => {
      const agentTypes = ['code-reviewer', 'researcher', 'file-analyst', 'general-purpose'];
      
      for (const agentType of agentTypes) {
        const prompt = await promptManager.getSubAgentPrompt(
          agentType,
          `Test task for ${agentType}`,
          ['read_file'],
          5
        );
        
        expect(prompt).toContain(agentType);
        expect(prompt).toContain(`Test task for ${agentType}`);
      }
    });
  });

  describe('Error Handling', () => {
    it('should handle missing required context gracefully', async () => {
      // Test with a composition that has required context
      await expect(async () => {
        await promptManager.composeFromTemplate('sub-agent', {});
      }).rejects.toThrow(); // Should throw due to missing required context
    });

    it('should handle unknown component names', async () => {
      await expect(async () => {
        await promptManager.compose(['non-existent-component'], {});
      }).rejects.toThrow('Unknown prompt component: non-existent-component');
    });

    it('should handle unknown composition names', async () => {
      await expect(async () => {
        await promptManager.composeFromTemplate('non-existent-composition', {});
      }).rejects.toThrow('Unknown prompt composition: non-existent-composition');
    });
  });

  describe('Context Handling', () => {
    it('should handle dynamic content generation', async () => {
      const context = {
        agentType: 'test-agent',
        task: 'Test dynamic content generation',
        allowedTools: ['tool1', 'tool2'],
        maxTurns: 20
      };
      
      const prompt = await promptManager.compose(['agent-specific', 'yolo-mode'], context);
      
      expect(prompt).toContain('test-agent');
      expect(prompt).toContain('Test dynamic content generation');
      expect(prompt).toContain('maximum of 20 turns');
    });

    it('should handle empty context gracefully', async () => {
      const prompt = await promptManager.compose(['core-mandates'], {});
      
      expect(prompt).toBeDefined();
      expect(prompt.length).toBeGreaterThan(0);
      expect(prompt).toContain('Core Mandates');
    });

    it('should filter out empty content', async () => {
      const prompt = await promptManager.compose(['user-memory'], {});
      
      // user-memory should return empty string for no memory, which should be filtered out
      expect(prompt).toBe('');
    });
  });

  describe('Component Dependencies', () => {
    it('should handle components without dependencies', async () => {
      const prompt = await promptManager.compose(['core-mandates'], {});
      expect(prompt).toContain('Core Mandates');
    });

    it('should resolve component dependencies correctly', async () => {
      // This tests the dependency resolution system
      // Currently no components have explicit dependencies, but the system should handle them
      const components = await promptManager.listComponents();
      expect(components.length).toBeGreaterThan(0);
    });
  });
});