/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { PromptManager } from '../prompt-manager.js';

describe('Enhanced PromptManager', () => {
  let promptManager: PromptManager;

  beforeEach(async () => {
    promptManager = new PromptManager();
    await promptManager.initialize();
  });

  describe('Custom SubAgent Prompt Generation', () => {
    it('should generate custom prompts with flexible component selection', async () => {
      const prompt = await promptManager.getCustomSubAgentPrompt({
        agentType: 'research-agent',
        task: 'Research AI best practices',
        mode: 'yolo',
        allowedTools: ['web-search', 'web-fetch'],
        includeComponents: ['examples'],
        excludeComponents: ['security-rules'],
        maxTurns: 15,
        customContext: { outputFormat: 'markdown' }
      });
      
      expect(prompt).toContain('research-agent');
      expect(prompt).toContain('Research AI best practices');
      expect(prompt).toContain('YOLO');
      expect(prompt).toContain('web-search');
      expect(prompt).toContain('markdown');
      // Should not contain excluded components
      expect(prompt).not.toContain('Security and Safety Rules');
    });

    it('should handle minimal mode correctly', async () => {
      const prompt = await promptManager.getCustomSubAgentPrompt({
        agentType: 'simple-task',
        task: 'Basic file operation',
        mode: 'minimal',
        allowedTools: ['view']
      });
      
      expect(prompt).toContain('simple-task');
      expect(prompt).toContain('Basic file operation');
      
      // Should be shorter than full sub-agent prompt
      const fullPrompt = await promptManager.getCustomSubAgentPrompt({
        agentType: 'simple-task',
        task: 'Basic file operation',
        mode: 'interactive',
        allowedTools: ['view']
      });
      expect(prompt.length).toBeLessThan(fullPrompt.length);
    });

    it('should handle interactive mode as default', async () => {
      const prompt = await promptManager.getCustomSubAgentPrompt({
        agentType: 'file-analyst',
        task: 'Analyze code',
        allowedTools: ['view']
      });
      
      expect(prompt).toContain('file-analyst');
      expect(prompt).toContain('Analyze code');
      expect(prompt).not.toContain('YOLO'); // Should not contain YOLO mode
    });
  });

  describe('Agent Type Specific Prompts', () => {
    it('should generate file-analyst specific prompts', async () => {
      const prompt = await promptManager.getAgentTypePrompt(
        'file-analyst',
        'Analyze code structure',
        {
          mode: 'yolo',
          allowedTools: ['view', 'codebase-retrieval'],
          includeExamples: true,
          maxTurns: 12
        }
      );
      
      expect(prompt).toContain('file-analyst');
      expect(prompt).toContain('Analyze code structure');
      expect(prompt).toContain('YOLO');
      expect(prompt).toContain('view');
      expect(prompt).toContain('codebase-retrieval');
    });

    it('should generate research-agent specific prompts', async () => {
      const prompt = await promptManager.getAgentTypePrompt(
        'research-agent',
        'Research topic',
        {
          mode: 'interactive',
          allowedTools: ['web-search'],
          includeExamples: false
        }
      );
      
      expect(prompt).toContain('research-agent');
      expect(prompt).toContain('Research topic');
      expect(prompt).not.toContain('YOLO');
      expect(prompt).toContain('web-search');
    });

    it('should handle unknown agent types gracefully', async () => {
      const prompt = await promptManager.getAgentTypePrompt(
        'unknown-agent',
        'Some task',
        { mode: 'yolo' }
      );
      
      expect(prompt).toContain('unknown-agent');
      expect(prompt).toContain('Some task');
      expect(prompt).toContain('YOLO'); // Should fall back to generic YOLO
    });
  });

  describe('New Composition Templates', () => {
    it('should support minimal-sub-agent composition', async () => {
      const prompt = await promptManager.composeFromTemplate('minimal-sub-agent', {
        agentType: 'simple-task',
        task: 'Basic operation'
      });
      
      expect(prompt).toContain('simple-task');
      expect(prompt).toContain('Basic operation');
      expect(prompt).toContain('Core Mandates'); // Should have core mandates
      expect(prompt).not.toContain('Security and Safety Rules'); // Should not have security rules
    });

    it('should support agent-specific compositions', async () => {
      const compositions = [
        'file-analyst',
        'research-agent', 
        'code-reviewer',
        'documentation-writer'
      ];
      
      for (const composition of compositions) {
        const prompt = await promptManager.composeFromTemplate(composition, {
          agentType: composition,
          task: `Test task for ${composition}`,
          allowedTools: ['view']
        });
        
        expect(prompt).toContain(composition);
        expect(prompt).toContain(`Test task for ${composition}`);
        expect(prompt).toContain('Core Mandates');
      }
    });

    it('should support YOLO variants of agent-specific compositions', async () => {
      const yoloCompositions = [
        'yolo-file-analyst',
        'yolo-research-agent',
        'yolo-code-reviewer', 
        'yolo-documentation-writer'
      ];
      
      for (const composition of yoloCompositions) {
        const agentType = composition.replace('yolo-', '');
        const prompt = await promptManager.composeFromTemplate(composition, {
          agentType: agentType,
          task: `YOLO test task for ${agentType}`,
          allowedTools: ['view']
        });
        
        expect(prompt).toContain(agentType);
        expect(prompt).toContain(`YOLO test task for ${agentType}`);
        expect(prompt).toContain('YOLO');
        expect(prompt).toContain('Core Mandates');
      }
    });
  });

  describe('Backward Compatibility', () => {
    it('should maintain existing YOLO prompt API', async () => {
      const prompt = await promptManager.getYOLOPrompt(
        'file-analyst',
        'Analyze code structure',
        ['view', 'codebase-retrieval'],
        10
      );
      
      expect(prompt).toContain('YOLO');
      expect(prompt).toContain('file-analyst');
      expect(prompt).toContain('Analyze code structure');
      expect(prompt).toContain('view');
      expect(prompt).toContain('codebase-retrieval');
    });

    it('should maintain existing sub-agent prompt API', async () => {
      const prompt = await promptManager.getSubAgentPrompt(
        'research-agent',
        'Research task',
        ['web-search']
      );
      
      expect(prompt).toContain('research-agent');
      expect(prompt).toContain('Research task');
      expect(prompt).toContain('web-search');
      expect(prompt).not.toContain('YOLO');
    });

    it('should maintain existing main agent prompt API', async () => {
      const prompt = await promptManager.getMainAgentPrompt();
      
      expect(prompt).toContain('SII Cli');
      expect(prompt).toContain('Core Mandates');
      expect(prompt).toContain('Primary Workflows');
      expect(prompt).toContain('Tool Usage');
    });
  });

  describe('Error Handling', () => {
    it('should handle missing required context gracefully', async () => {
      await expect(
        promptManager.getCustomSubAgentPrompt({
          agentType: '',
          task: '',
          allowedTools: []
        })
      ).resolves.toBeDefined();
    });

    it('should handle invalid composition names', async () => {
      await expect(
        promptManager.composeFromTemplate('non-existent-composition', {})
      ).rejects.toThrow();
    });

    it('should handle empty component arrays', async () => {
      const prompt = await promptManager.compose([], {});
      expect(prompt).toBe('');
    });
  });

  describe('Performance and Consistency', () => {
    it('should generate consistent prompts across multiple calls', async () => {
      const options = {
        agentType: 'file-analyst',
        task: 'Test consistency',
        mode: 'yolo' as const,
        allowedTools: ['view'],
        maxTurns: 10
      };
      
      const prompt1 = await promptManager.getCustomSubAgentPrompt(options);
      const prompt2 = await promptManager.getCustomSubAgentPrompt(options);
      const prompt3 = await promptManager.getCustomSubAgentPrompt(options);
      
      expect(prompt1).toBe(prompt2);
      expect(prompt2).toBe(prompt3);
    });

    it('should handle concurrent prompt generation', async () => {
      const promises = Array.from({ length: 10 }, (_, i) =>
        promptManager.getAgentTypePrompt(
          'research-agent',
          `Concurrent task ${i}`,
          { mode: 'yolo' }
        )
      );
      
      const results = await Promise.all(promises);
      
      // All should complete successfully
      expect(results).toHaveLength(10);
      results.forEach((result, i) => {
        expect(result).toContain(`Concurrent task ${i}`);
        expect(result).toContain('research-agent');
      });
    });
  });
});
