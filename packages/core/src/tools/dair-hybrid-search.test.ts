/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { DAIRHybridSearchTool, DAIRHybridSearchToolParams } from './dair-hybrid-search.js';
import { Config } from '../config/config.js';

// Mock the dependencies
vi.mock('./dair-web-search.js', () => ({
  DAIRWebSearchTool: vi.fn().mockImplementation(() => ({
    execute: vi.fn().mockResolvedValue({
      sources: [
        {
          title: 'Test Web Result',
          url: 'https://example.com',
          snippet: 'This is a test web result',
        },
      ],
    }),
  })),
}));

vi.mock('./dair-cognitions.js', () => ({
  DAIRCognitionsTool: vi.fn().mockImplementation(() => ({
    execute: vi.fn().mockResolvedValue({
      llmContent: `Found 1 cognitions (showing 1):

1. **Test Cognition**
   Author: Test Author | Source: Test Source | Likes: 5
   Topics: AI, Testing
   ID: test-cognition-1
   Created: 2025-01-01T00:00:00Z`,
    }),
  })),
}));

describe('DAIRHybridSearchTool', () => {
  let tool: DAIRHybridSearchTool;
  let mockConfig: Config;

  beforeEach(() => {
    // Mock the Config class
    mockConfig = {
      getContentGeneratorConfig: vi.fn().mockReturnValue({ authType: 'USE_DAIR' }),
    } as any;

    // Mock environment variables
    process.env.SII_DAIR_USERNAME = 'test-user';
    process.env.SII_DAIR_PASSWORD = 'test-password';

    tool = new DAIRHybridSearchTool(mockConfig);
  });

  describe('validateToolParams', () => {
    it('should return null for valid parameters', () => {
      const params: DAIRHybridSearchToolParams = {
        query: 'test query',
        max_web_results: 5,
        max_cognition_results: 10,
        result_limit: 15,
      };

      const result = tool.validateToolParams(params);
      expect(result).toBeNull();
    });

    it('should return error for empty query', () => {
      const params: DAIRHybridSearchToolParams = {
        query: '',
      };

      const result = tool.validateToolParams(params);
      expect(result).toContain('cannot be empty');
    });

    it('should return error for invalid max_web_results', () => {
      const params: DAIRHybridSearchToolParams = {
        query: 'test',
        max_web_results: 15, // exceeds max of 10
      };

      const result = tool.validateToolParams(params);
      expect(result).toContain('max_web_results');
    });

    it('should return error for invalid max_cognition_results', () => {
      const params: DAIRHybridSearchToolParams = {
        query: 'test',
        max_cognition_results: 25, // exceeds max of 20
      };

      const result = tool.validateToolParams(params);
      expect(result).toContain('max_cognition_results');
    });

    it('should return error for invalid result_limit', () => {
      const params: DAIRHybridSearchToolParams = {
        query: 'test',
        result_limit: 35, // exceeds max of 30
      };

      const result = tool.validateToolParams(params);
      expect(result).toContain('result_limit');
    });

    it('should return error when both search types are disabled', () => {
      const params: DAIRHybridSearchToolParams = {
        query: 'test',
        include_web: false,
        include_cognitions: false,
      };

      const result = tool.validateToolParams(params);
      expect(result).toContain('At least one');
    });

    it('should return error when DAIR credentials are missing', () => {
      delete process.env.SII_DAIR_USERNAME;
      delete process.env.SII_DAIR_PASSWORD;

      const params: DAIRHybridSearchToolParams = {
        query: 'test',
      };

      const result = tool.validateToolParams(params);
      expect(result).toContain('DAIR credentials not found');
    });
  });

  describe('getDescription', () => {
    it('should return description for default parameters', () => {
      const params: DAIRHybridSearchToolParams = {
        query: 'test query',
      };

      const description = tool.getDescription(params);
      expect(description).toContain('test query');
      expect(description).toContain('web and cognitions');
    });

    it('should return description for web-only search', () => {
      const params: DAIRHybridSearchToolParams = {
        query: 'test query',
        include_cognitions: false,
      };

      const description = tool.getDescription(params);
      expect(description).toContain('web');
      expect(description).not.toContain('cognitions');
    });

    it('should return description for cognitions-only search', () => {
      const params: DAIRHybridSearchToolParams = {
        query: 'test query',
        include_web: false,
      };

      const description = tool.getDescription(params);
      expect(description).toContain('cognitions');
      expect(description).not.toContain('web');
    });
  });

  describe('execute', () => {
    it('should return validation error for invalid parameters', async () => {
      const params: DAIRHybridSearchToolParams = {
        query: '', // invalid
      };

      const signal = new AbortController().signal;
      const result = await tool.execute(params, signal);

      expect(result.llmContent).toContain('Error: Invalid parameters');
      expect(result.returnDisplay).toContain('cannot be empty');
    });

    it('should execute hybrid search successfully', async () => {
      const params: DAIRHybridSearchToolParams = {
        query: 'test query',
        max_web_results: 3,
        max_cognition_results: 5,
        result_limit: 8,
      };

      const signal = new AbortController().signal;
      const result = await tool.execute(params, signal);

      expect(result.llmContent).toContain('Hybrid search results');
      expect(result.llmContent).toContain('test query');
      expect(result.returnDisplay).toContain('hybrid search results');
      expect(result.sources).toBeDefined();
      expect(result.searchStats).toBeDefined();
    });

    it('should handle web-only search', async () => {
      const params: DAIRHybridSearchToolParams = {
        query: 'test query',
        include_cognitions: false,
      };

      const signal = new AbortController().signal;
      const result = await tool.execute(params, signal);

      expect(result.llmContent).toContain('Hybrid search results');
      expect(result.sources).toBeDefined();
      expect(result.searchStats?.cognitionResults).toBe(0);
    });

    it('should handle cognitions-only search', async () => {
      const params: DAIRHybridSearchToolParams = {
        query: 'test query',
        include_web: false,
      };

      const signal = new AbortController().signal;
      const result = await tool.execute(params, signal);

      expect(result.llmContent).toContain('Hybrid search results');
      expect(result.sources).toBeDefined();
      expect(result.searchStats?.webResults).toBe(0);
    });
  });

  describe('getHybridSearchInfo', () => {
    it('should return tool information', () => {
      const info = tool.getHybridSearchInfo();

      expect(info.name).toBe('DAIR Hybrid Search');
      expect(info.description).toContain('hybrid search');
      expect(info.capabilities).toBeInstanceOf(Array);
      expect(info.capabilities.length).toBeGreaterThan(0);
    });
  });
});
