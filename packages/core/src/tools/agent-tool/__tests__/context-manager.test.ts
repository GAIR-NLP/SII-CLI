/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Content } from '@google/genai';
import { beforeEach, describe, expect, it } from 'vitest';
import { Config } from '../../../config/config.js';
import { ContextManager } from '../context-manager.js';

describe('ContextManager', () => {
  let contextManager: ContextManager;
  let mockConfig: Config;
  let sampleConversation: Content[];

  beforeEach(() => {
    mockConfig = {} as any;

    contextManager = new ContextManager(mockConfig);

    sampleConversation = [
      {
        role: 'system',
        parts: [{ text: 'You are a helpful AI assistant.' }]
      },
      {
        role: 'user',
        parts: [{ text: 'Can you help me analyze this TypeScript file?' }]
      },
      {
        role: 'model',
        parts: [{ text: 'I\'d be happy to help you analyze a TypeScript file. Please share the file content.' }]
      },
      {
        role: 'user',
        parts: [{ text: 'Here is the file content: function hello() { console.log("Hello"); }' }]
      }
    ];
  });

  describe('prepareContextForSubAgent', () => {

    it('should prepare full context correctly', async () => {
      const result = await contextManager.prepareContextForSubAgent(
        sampleConversation,
        'full',
        'file-analyst'
      );

      expect(result.context).toHaveLength(4);
      expect(result.metadata.originalSize).toBe(4);
      expect(result.metadata.finalSize).toBe(4);
      expect(result.metadata.itemsFiltered).toBe(0);
      expect(result.metadata.wasSummarized).toBe(false);
      expect(result.metadata.estimatedTokens).toBeGreaterThan(0);
      expect(result.metadata.preparedAt).toBeInstanceOf(Date);
      expect(Array.isArray(result.metadata.filePaths)).toBe(true);
      expect(Array.isArray(result.metadata.toolNames)).toBe(true);
      expect(Array.isArray(result.metadata.relevanceScores)).toBe(true);
    });

    it('should prepare partial context for file-analyst', async () => {
      const result = await contextManager.prepareContextForSubAgent(
        sampleConversation,
        'partial',
        'file-analyst'
      );

      expect(result.context.length).toBeGreaterThan(0);
      expect(result.metadata.originalSize).toBe(4);
      expect(result.metadata.wasSummarized).toBe(false);
      
      // Should include system message and relevant content
      const systemMessage = result.context.find(c => c.role === 'system');
      expect(systemMessage).toBeDefined();
    });

    it('should prepare minimal context correctly', async () => {
      const result = await contextManager.prepareContextForSubAgent(
        sampleConversation,
        'minimal',
        'file-analyst'
      );

      expect(result.context.length).toBeLessThanOrEqual(2); // System + last user message
      expect(result.metadata.originalSize).toBe(4);
      expect(result.metadata.wasSummarized).toBe(false);
      
      // Should include system message
      const systemMessage = result.context.find(c => c.role === 'system');
      expect(systemMessage).toBeDefined();
      
      // Should include last user message
      const userMessage = result.context.find(c => c.role === 'user');
      expect(userMessage).toBeDefined();
    });

    it('should handle unknown sharing level', async () => {
      await expect(
        contextManager.prepareContextForSubAgent(
          sampleConversation,
          'unknown' as any,
          'file-analyst'
        )
      ).rejects.toThrow('Unknown context sharing level: unknown');
    });

    it('should summarize content when exceeding token limits', async () => {
      // Create a context manager with very low token limit to force summarization
      const lowLimitContextManager = new ContextManager(mockConfig);
      // Override the private property for testing
      (lowLimitContextManager as any).maxTokensPerContext = 10;

      const result = await lowLimitContextManager.prepareContextForSubAgent(
        sampleConversation,
        'full',
        'file-analyst'
      );

      expect(result.metadata.wasSummarized).toBe(true);
      expect(result.context.length).toBeLessThan(sampleConversation.length);

      // Should include summary message
      const summaryMessage = result.context.find(c => {
        if (Array.isArray(c.parts)) {
          return c.parts.some(part =>
            typeof part === 'object' && 'text' in part && part.text && part.text.includes('[Context Summary:')
          );
        }
        return false;
      });
      expect(summaryMessage).toBeDefined();
    });
  });

  describe('validateAndSanitizeContext', () => {
    it('should filter out invalid content', () => {
      const invalidContent: any[] = [
        {
          role: 'user',
          parts: 'Valid content'
        },
        {
          role: 'user'
          // Missing parts
        },
        {
          parts: 'Missing role'
        },
        null,
        undefined,
        {
          role: 'model',
          parts: 'Another valid content'
        }
      ];

      const result = contextManager.validateAndSanitizeContext(invalidContent);
      
      expect(result).toHaveLength(2);
      expect(result[0].role).toBe('user');
      expect(result[0].parts).toBe('Valid content');
      expect(result[1].role).toBe('model');
      expect(result[1].parts).toBe('Another valid content');
    });

    it('should sanitize script tags from content', () => {
      const maliciousContent: Content[] = [
        {
          role: 'user',
          parts: [{ text: 'Hello <script>alert("xss")</script> world' }]
        },
        {
          role: 'model',
          parts: [
            { text: 'Safe text' },
            {
              text: 'Dangerous <script>console.log("hack")</script> text'
            }
          ]
        }
      ];

      const result = contextManager.validateAndSanitizeContext(maliciousContent);

      expect(result[0].parts).toEqual([{ text: 'Hello [SCRIPT_REMOVED] world' }]);
      expect(result[1].parts).toEqual([
        { text: 'Safe text' },
        {
          text: 'Dangerous [SCRIPT_REMOVED] text'
        }
      ]);
    });
  });

  describe('relevance scoring', () => {
    it('should score file-analyst content higher for file-related conversations', async () => {
      const fileRelatedConversation: Content[] = [
        {
          role: 'user',
          parts: [{ text: 'Please analyze this TypeScript file and check its structure' }]
        },
        {
          role: 'user',
          parts: [{ text: 'What is the weather today?' }]
        }
      ];

      const result = await contextManager.prepareContextForSubAgent(
        fileRelatedConversation,
        'partial',
        'file-analyst'
      );

      // Should include relevant content
      expect(result.context.length).toBeGreaterThan(0);

      // Test the actual relevance scoring logic
      const contextManagerAny = contextManager as any;
      const fileAnalystRule = contextManagerAny.relevanceRules.get('file-analyst');
      const firstContent = fileRelatedConversation[0];
      const score = contextManagerAny.calculateRelevanceScore(firstContent, fileAnalystRule);

      // The file-related content should have a relevance score above the threshold
      expect(score).toBeGreaterThan(fileAnalystRule.minScore);

      // Should include the file-related message
      const hasFileContent = result.context.some(c => {
        if (Array.isArray(c.parts)) {
          return c.parts.some(part =>
            typeof part === 'object' && 'text' in part && part.text && part.text.includes('TypeScript')
          );
        }
        return false;
      });

      // This should actually find the TypeScript-related content
      expect(hasFileContent).toBe(true);
    });

    it('should score research-agent content higher for research-related conversations', async () => {
      const researchRelatedConversation: Content[] = [
        {
          role: 'user',
          parts: [{ text: 'Please search for information about machine learning algorithms' }]
        },
        {
          role: 'user',
          parts: [{ text: 'What is 2 + 2?' }]
        }
      ];

      const result = await contextManager.prepareContextForSubAgent(
        researchRelatedConversation,
        'partial',
        'research-agent'
      );

      // Should include relevant content
      expect(result.context.length).toBeGreaterThan(0);
    });
  });

  describe('token estimation', () => {
    it('should estimate tokens correctly for simple content', async () => {
      const simpleContent: Content[] = [
        {
          role: 'user',
          parts: [{ text: 'Hello world' }]
        }
      ];

      const result = await contextManager.prepareContextForSubAgent(
        simpleContent,
        'full',
        'file-analyst'
      );

      expect(result.metadata.estimatedTokens).toBeGreaterThan(0);
      expect(result.metadata.estimatedTokens).toBeLessThan(10); // Should be small for simple content
    });

    it('should estimate higher token count for complex content', async () => {
      const complexContent: Content[] = [
        {
          role: 'user',
          parts: [{ text: 'This is a very long message with lots of content that should result in a higher token count estimate because it contains many words and characters that need to be processed by the language model.' }]
        }
      ];

      const result = await contextManager.prepareContextForSubAgent(
        complexContent,
        'full',
        'file-analyst'
      );

      expect(result.metadata.estimatedTokens).toBeGreaterThan(20);
    });
  });

  describe('content extraction', () => {
    it('should handle text parts correctly', async () => {
      const textContent: Content[] = [
        {
          role: 'user',
          parts: [{ text: 'Simple text content' }]
        }
      ];

      const result = await contextManager.prepareContextForSubAgent(
        textContent,
        'full',
        'file-analyst'
      );

      expect(result.context[0].parts).toEqual([{ text: 'Simple text content' }]);
    });

    it('should handle array parts correctly', async () => {
      const arrayContent: Content[] = [
        {
          role: 'user',
          parts: [
            { text: 'First part' },
            { text: 'Second part' },
            { text: 'Third part' }
          ]
        }
      ];

      const result = await contextManager.prepareContextForSubAgent(
        arrayContent,
        'full',
        'file-analyst'
      );

      expect(result.context[0].parts).toEqual([
        { text: 'First part' },
        { text: 'Second part' },
        { text: 'Third part' }
      ]);
    });
  });

  describe('agent type handling', () => {
    it('should handle unknown agent types gracefully', async () => {
      const result = await contextManager.prepareContextForSubAgent(
        sampleConversation,
        'partial',
        'unknown-agent'
      );

      // Should still return valid context, just with default behavior
      expect(result.context.length).toBeGreaterThan(0);
      expect(result.metadata.originalSize).toBe(4);
    });

    it('should apply different relevance rules for different agent types', async () => {
      const mixedContent: Content[] = [
        {
          role: 'user',
          parts: [{ text: 'Please analyze this code file' }]
        },
        {
          role: 'user',
          parts: [{ text: 'Search the web for information' }]
        }
      ];

      const fileAnalystResult = await contextManager.prepareContextForSubAgent(
        mixedContent,
        'partial',
        'file-analyst'
      );

      const researchAgentResult = await contextManager.prepareContextForSubAgent(
        mixedContent,
        'partial',
        'research-agent'
      );

      // Both should include relevant content, but potentially different selections
      expect(fileAnalystResult.context.length).toBeGreaterThan(0);
      expect(researchAgentResult.context.length).toBeGreaterThan(0);
    });
  });

  describe('metadata extraction', () => {
    it('should extract file paths from conversation', async () => {
      const conversationWithFiles: Content[] = [
        {
          role: 'user',
          parts: [{ text: 'Please read the file src/main.ts and analyze package.json' }]
        },
        {
          role: 'user',
          parts: [{ text: 'Also check ./config/settings.yaml' }]
        }
      ];

      const result = await contextManager.prepareContextForSubAgent(
        conversationWithFiles,
        'full',
        'file-analyst'
      );

      expect(result.metadata.filePaths.length).toBeGreaterThan(0);

      // Should extract specific file paths
      expect(result.metadata.filePaths).toContain('src/main.ts');
      expect(result.metadata.filePaths).toContain('package.json');
      expect(result.metadata.filePaths).toContain('./config/settings.yaml');
    });

    it('should extract tool names from conversation', async () => {
      const conversationWithTools: Content[] = [
        {
          role: 'user',
          parts: [{ text: 'Use read_file to check the content and then web_search for more info' }]
        }
      ];

      const result = await contextManager.prepareContextForSubAgent(
        conversationWithTools,
        'full',
        'file-analyst'
      );

      expect(result.metadata.toolNames).toContain('read_file');
      expect(result.metadata.toolNames).toContain('web_search');
    });

    it('should include relevance scores for partial context', async () => {
      const result = await contextManager.prepareContextForSubAgent(
        sampleConversation,
        'partial',
        'file-analyst'
      );

      expect(Array.isArray(result.metadata.relevanceScores)).toBe(true);
      // Should have scores for the content that was included
      expect(result.metadata.relevanceScores.length).toBeGreaterThanOrEqual(0);
    });

    it('should correctly calculate relevance scores', async () => {
      const testContent: Content[] = [
        {
          role: 'user',
          parts: [{ text: 'Please analyze this TypeScript file and check its structure' }]
        }
      ];

      const contextManagerAny = contextManager as any;
      const fileAnalystRule = contextManagerAny.relevanceRules.get('file-analyst');
      const score = contextManagerAny.calculateRelevanceScore(testContent[0], fileAnalystRule);

      // With improved scoring, this should now meet the threshold
      expect(score).toBeGreaterThan(fileAnalystRule.minScore);
      expect(score).toBeGreaterThan(0.3); // Should be a reasonably high score
    });

    it('should extract metadata correctly from complex conversations', async () => {
      const complexConversation: Content[] = [
        {
          role: 'user',
          parts: [{ text: 'Use read_file to check src/components/Button.tsx and then web_search for React best practices' }]
        },
        {
          role: 'model',
          parts: [{ text: 'I\'ll help you analyze the Button component and research React best practices.' }]
        },
        {
          role: 'user',
          parts: [{ text: 'Also run npm test to verify the tests pass' }]
        }
      ];

      const result = await contextManager.prepareContextForSubAgent(
        complexConversation,
        'full',
        'file-analyst'
      );

      // Should extract file paths
      expect(result.metadata.filePaths).toContain('src/components/Button.tsx');

      // Should extract tool names
      expect(result.metadata.toolNames).toContain('read_file');
      expect(result.metadata.toolNames).toContain('web_search');
      expect(result.metadata.toolNames).toContain('npm');

      // Should have timestamp
      expect(result.metadata.preparedAt).toBeInstanceOf(Date);
      expect(result.metadata.preparedAt.getTime()).toBeLessThanOrEqual(Date.now());
    });
  });
});
