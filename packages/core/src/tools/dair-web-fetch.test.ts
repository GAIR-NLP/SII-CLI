/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DAIRWebFetchTool } from './dair-web-fetch.js';
import { Config, ApprovalMode } from '../config/config.js';
import { ToolConfirmationOutcome } from './tools.js';

// Mock fetch globally
global.fetch = vi.fn();

describe('DAIRWebFetchTool', () => {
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

  describe('validateParams', () => {
    it('should return error if prompt is empty', () => {
      const tool = new DAIRWebFetchTool(mockConfig);
      const result = tool.validateParams({ prompt: '' });
      expect(result).toContain('cannot be empty');
    });

    it('should return error if no URL in prompt', () => {
      const tool = new DAIRWebFetchTool(mockConfig);
      const result = tool.validateParams({ prompt: 'no url here' });
      expect(result).toContain('must contain at least one valid URL');
    });

    it('should return error if no DAIR credentials', () => {
      const tool = new DAIRWebFetchTool(mockConfig);
      const result = tool.validateParams({
        prompt: 'fetch https://example.com',
      });
      expect(result).toContain('DAIR credentials not found');
    });

    it('should return null for valid params with credentials', () => {
      process.env.SII_DAIR_USERNAME = 'testuser';
      process.env.SII_DAIR_PASSWORD = 'testpass';

      const tool = new DAIRWebFetchTool(mockConfig);
      const result = tool.validateParams({
        prompt: 'fetch https://example.com',
      });
      expect(result).toBeNull();
    });
  });

  describe('shouldConfirmExecute', () => {
    beforeEach(() => {
      process.env.SII_DAIR_USERNAME = 'testuser';
      process.env.SII_DAIR_PASSWORD = 'testpass';
    });

    it('should return confirmation details with the correct prompt and urls', async () => {
      const tool = new DAIRWebFetchTool(mockConfig);
      const params = { prompt: 'fetch https://example.com' };
      const confirmationDetails = await tool.shouldConfirmExecute(params);

      expect(confirmationDetails).toEqual({
        type: 'info',
        title: 'Confirm DAIR Web Fetch',
        prompt: 'fetch https://example.com',
        urls: ['https://example.com'],
        onConfirm: expect.any(Function),
      });
    });

    it('should convert github urls to raw format', async () => {
      const tool = new DAIRWebFetchTool(mockConfig);
      const params = {
        prompt:
          'fetch https://github.com/google/gemini-react/blob/main/README.md',
      };
      const confirmationDetails = await tool.shouldConfirmExecute(params);

      expect(confirmationDetails).toEqual({
        type: 'info',
        title: 'Confirm DAIR Web Fetch',
        prompt:
          'fetch https://github.com/google/gemini-react/blob/main/README.md',
        urls: [
          'https://raw.githubusercontent.com/google/gemini-react/main/README.md',
        ],
        onConfirm: expect.any(Function),
      });
    });

    it('should return false if approval mode is AUTO_EDIT', async () => {
      const tool = new DAIRWebFetchTool({
        ...mockConfig,
        getApprovalMode: () => ApprovalMode.AUTO_EDIT,
      } as unknown as Config);
      const params = { prompt: 'fetch https://example.com' };
      const confirmationDetails = await tool.shouldConfirmExecute(params);

      expect(confirmationDetails).toBe(false);
    });

    it('should call setApprovalMode when onConfirm is called with ProceedAlways', async () => {
      const setApprovalMode = vi.fn();
      const tool = new DAIRWebFetchTool({
        ...mockConfig,
        setApprovalMode,
      } as unknown as Config);
      const params = { prompt: 'fetch https://example.com' };
      const confirmationDetails = await tool.shouldConfirmExecute(params);

      if (
        confirmationDetails &&
        typeof confirmationDetails === 'object' &&
        'onConfirm' in confirmationDetails
      ) {
        await confirmationDetails.onConfirm(
          ToolConfirmationOutcome.ProceedAlways,
        );
      }

      expect(setApprovalMode).toHaveBeenCalledWith(ApprovalMode.AUTO_EDIT);
    });
  });

  describe('execute', () => {
    beforeEach(() => {
      process.env.SII_DAIR_USERNAME = 'testuser';
      process.env.SII_DAIR_PASSWORD = 'testpass';
    });

    it('should return error for invalid params', async () => {
      const tool = new DAIRWebFetchTool(mockConfig);
      const result = await tool.execute(
        { prompt: '' },
        new AbortController().signal,
      );

      expect(result.llmContent).toContain('Error: Invalid parameters');
    });

    it('should return error if no URLs found', async () => {
      const tool = new DAIRWebFetchTool(mockConfig);
      const result = await tool.execute(
        { prompt: 'no urls here' },
        new AbortController().signal,
      );

      expect(result.llmContent).toContain('No URL found');
    });

    it('should successfully fetch content from DAIR API', async () => {
      // Mock successful authentication
      (global.fetch as any).mockImplementation((url: string) => {
        if (url.includes('/auth/login')) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ access_token: 'test-token' }),
          });
        }
        if (url.includes('/engineer/browse')) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                success: true,
                content: 'Test content from the webpage',
              }),
          });
        }
        return Promise.reject(new Error('Unexpected URL'));
      });

      const tool = new DAIRWebFetchTool(mockConfig);
      const result = await tool.execute(
        { prompt: 'fetch https://example.com' },
        new AbortController().signal,
      );

      expect(result.llmContent).toContain('Successfully fetched content');
      expect(result.llmContent).toContain('Test content from the webpage');
      expect(result.returnDisplay).toContain(
        'Content processed from 1 URL(s) via DAIR',
      );
    });

    it('should handle authentication failure', async () => {
      // Mock failed authentication
      (global.fetch as any).mockImplementation((url: string) => {
        if (url.includes('/auth/login')) {
          return Promise.resolve({
            ok: false,
            status: 401,
            text: () => Promise.resolve('Invalid credentials'),
          });
        }
        return Promise.reject(new Error('Unexpected URL'));
      });

      const tool = new DAIRWebFetchTool(mockConfig);
      const result = await tool.execute(
        { prompt: 'fetch https://example.com' },
        new AbortController().signal,
      );

      expect(result.llmContent).toContain('Error');
      expect(result.llmContent).toContain('Failed to authenticate');
    });

    it('should handle browse API failure', async () => {
      // Mock successful auth but failed browse
      (global.fetch as any).mockImplementation((url: string) => {
        if (url.includes('/auth/login')) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ access_token: 'test-token' }),
          });
        }
        if (url.includes('/engineer/browse')) {
          return Promise.resolve({
            ok: false,
            status: 500,
          });
        }
        return Promise.reject(new Error('Unexpected URL'));
      });

      const tool = new DAIRWebFetchTool(mockConfig);
      const result = await tool.execute(
        { prompt: 'fetch https://example.com' },
        new AbortController().signal,
      );

      expect(result.llmContent).toContain('Failed to fetch content');
    });
  });

  describe('getDescription', () => {
    it('should return description with truncated prompt', () => {
      const tool = new DAIRWebFetchTool(mockConfig);
      const longPrompt = 'a'.repeat(150);
      const description = tool.getDescription({ prompt: longPrompt });

      expect(description).toContain(
        'Processing URLs and instructions via DAIR',
      );
      expect(description.length).toBeLessThan(200);
    });
  });
});
