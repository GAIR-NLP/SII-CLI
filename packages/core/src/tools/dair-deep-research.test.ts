/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Config } from '../config/config.js';
import { DAIRDeepResearchTool } from './dair-deep-research.js';

// Mock fetch globally
global.fetch = vi.fn();

describe('DAIRDeepResearchTool', () => {
  const mockConfig = {
    getApprovalMode: vi.fn(),
    setApprovalMode: vi.fn(),
    getProxy: vi.fn(),
  } as unknown as Config;

  beforeEach(() => {
    vi.clearAllMocks();
    // Reset environment variables
    delete process.env.SII_DAIR_USERNAME;
    delete process.env.SII_DAIR_PASSWORD;
    delete process.env.SII_DAIR_TOKEN;
    delete process.env.SII_DAIR_BASE_URL;
  });

  describe('validateToolParams', () => {
    it('should return error if research_question is empty for start action', () => {
      const tool = new DAIRDeepResearchTool(mockConfig);
      const result = tool.validateToolParams({ 
        action: 'start',
        research_question: '' 
      });
      expect(result).toContain('cannot be empty');
    });

    it('should return error if session_id is missing for history action', () => {
      const tool = new DAIRDeepResearchTool(mockConfig);
      const result = tool.validateToolParams({
        action: 'history'
      });
      expect(result).toContain('session_id');
    });

    it('should return error if target_phase is missing for extract_phase_info action', () => {
      const tool = new DAIRDeepResearchTool(mockConfig);
      const result = tool.validateToolParams({ 
        action: 'extract_phase_info',
        session_id: 'test-session'
      });
      expect(result).toContain('target_phase');
    });

    it('should return error if limit is out of range', () => {
      const tool = new DAIRDeepResearchTool(mockConfig);
      const result = tool.validateToolParams({ 
        action: 'history',
        session_id: 'test-session',
        limit: 2000
      });
      expect(result).toContain('between 1 and 1000');
    });

    it('should return error if no DAIR credentials for non-health actions', () => {
      const tool = new DAIRDeepResearchTool(mockConfig);
      const result = tool.validateToolParams({
        action: 'start',
        research_question: 'Test question'
      });
      expect(result).toContain('DAIR credentials not found');
    });

    it('should allow health check without credentials', () => {
      const tool = new DAIRDeepResearchTool(mockConfig);
      const result = tool.validateToolParams({
        action: 'health'
      });
      expect(result).toBeNull();
    });

    it('should return error for invalid target_phase', () => {
      process.env.SII_DAIR_USERNAME = 'test';
      process.env.SII_DAIR_PASSWORD = 'test';

      const tool = new DAIRDeepResearchTool(mockConfig);
      const result = tool.validateToolParams({
        action: 'extract_phase_info',
        session_id: 'test-session',
        target_phase: 'invalid_phase' as any
      });
      expect(result).toContain('target_phase must be equal to one of the allowed values');
    });

    it('should return error for invalid language', () => {
      process.env.SII_DAIR_USERNAME = 'test';
      process.env.SII_DAIR_PASSWORD = 'test';

      const tool = new DAIRDeepResearchTool(mockConfig);
      const result = tool.validateToolParams({
        action: 'start',
        research_question: 'Test question',
        language: 'fr' as any
      });
      expect(result).toContain('language must be equal to one of the allowed values');
    });

    it('should return null for valid start parameters with credentials', () => {
      process.env.SII_DAIR_USERNAME = 'test';
      process.env.SII_DAIR_PASSWORD = 'test';

      const tool = new DAIRDeepResearchTool(mockConfig);
      const result = tool.validateToolParams({
        action: 'start',
        research_question: 'How does DAIR deep research work?',
        language: 'zh'
      });
      expect(result).toBeNull();
    });
  });

  describe('getDescription', () => {
    it('should return correct description for start action', () => {
      const tool = new DAIRDeepResearchTool(mockConfig);
      const description = tool.getDescription({
        action: 'start',
        research_question: 'Test question'
      });
      expect(description).toContain('Starting SII deep research');
      expect(description).toContain('Test question');
    });

    it('should return correct description for health action', () => {
      const tool = new DAIRDeepResearchTool(mockConfig);
      const description = tool.getDescription({
        action: 'health'
      });
      expect(description).toContain('Checking DAIR Deep Research service health');
    });

    it('should return correct description for phase_analysis action', () => {
      const tool = new DAIRDeepResearchTool(mockConfig);
      const description = tool.getDescription({
        action: 'phase_analysis',
        session_id: 'test-session'
      });
      expect(description).toContain('Analyzing research phase');
      expect(description).toContain('test-session');
    });

    it('should return correct description for extract_phase_info action', () => {
      const tool = new DAIRDeepResearchTool(mockConfig);
      const description = tool.getDescription({
        action: 'extract_phase_info',
        session_id: 'test-session',
        target_phase: 'planning'
      });
      expect(description).toContain('Extracting planning phase info');
      expect(description).toContain('test-session');
    });

    it('should return correct description for monitor action', () => {
      const tool = new DAIRDeepResearchTool(mockConfig);
      const description = tool.getDescription({
        action: 'monitor',
        session_id: 'test-session'
      });
      expect(description).toContain('Monitoring research progress');
      expect(description).toContain('test-session');
    });

    it('should return correct description for milestone_summary action', () => {
      const tool = new DAIRDeepResearchTool(mockConfig);
      const description = tool.getDescription({
        action: 'milestone_summary',
        session_id: 'test-session'
      });
      expect(description).toContain('Getting milestone summary');
      expect(description).toContain('test-session');
    });

    it('should return correct description for save_results action', () => {
      const tool = new DAIRDeepResearchTool(mockConfig);
      const description = tool.getDescription({
        action: 'save_results',
        session_id: 'test-session'
      });
      expect(description).toContain('Saving research results');
      expect(description).toContain('test-session');
    });
  });

  describe('execute', () => {
    beforeEach(() => {
      process.env.SII_DAIR_USERNAME = 'test';
      process.env.SII_DAIR_PASSWORD = 'test';
      process.env.SII_DAIR_BASE_URL = 'https://hk.opensii.ai/backend';
    });

    it('should handle validation errors', async () => {
      const tool = new DAIRDeepResearchTool(mockConfig);
      const signal = new AbortController().signal;
      
      const result = await tool.execute({
        action: 'start',
        research_question: ''
      }, signal);
      
      expect(result.llmContent).toContain('Error: Invalid parameters');
    });

    it('should handle unknown actions', async () => {
      const tool = new DAIRDeepResearchTool(mockConfig);
      const signal = new AbortController().signal;

      const result = await tool.execute({
        action: 'unknown' as any,
        research_question: 'Test'
      }, signal);

      expect(result.llmContent).toContain('Error');
      expect(result.llmContent).toContain('action must be equal to one of the allowed values');
    });

    it('should handle health check action', async () => {
      const tool = new DAIRDeepResearchTool(mockConfig);
      const signal = new AbortController().signal;

      // Mock successful health check response
      const mockHealthResponse = {
        status: 'healthy',
        version: '1.0.0',
        timestamp: '2025-08-19T08:20:00.000000+00:00',
        dependencies: {
          conversation_manager: 'healthy'
        },
        sessions_count: 3
      };

      (global.fetch as any).mockResolvedValueOnce({
        ok: true,
        json: async () => mockHealthResponse,
      });

      const result = await tool.execute({
        action: 'health'
      }, signal);

      expect(result.llmContent).toContain('Service Health Check');
      expect(result.llmContent).toContain('healthy');
      expect(result.status).toBe('healthy');
    });
  });

  describe('formatMilestoneType', () => {
    it('should format known milestone types correctly', () => {
      const tool = new DAIRDeepResearchTool(mockConfig);
      // Access private method for testing
      const formatMethod = (tool as any).formatMilestoneType.bind(tool);
      
      expect(formatMethod('plan')).toBe('Research Plan Generated');
      expect(formatMethod('web_search_results')).toBe('Web Search Completed');
      expect(formatMethod('writing_end')).toBe('Writing Phase Completed');
      expect(formatMethod('research_completion')).toBe('Research Completed');
    });

    it('should return original type for unknown milestone types', () => {
      const tool = new DAIRDeepResearchTool(mockConfig);
      const formatMethod = (tool as any).formatMilestoneType.bind(tool);
      
      expect(formatMethod('unknown_type')).toBe('unknown_type');
    });
  });
});
