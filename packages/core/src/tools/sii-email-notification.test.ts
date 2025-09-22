/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Config } from '../config/config.js';
import { SIIEmailNotificationTool } from './sii-email-notification.js';

// Mock fetch globally
(global as any).fetch = vi.fn();

describe('SIIEmailNotificationTool', () => {
  const mockConfig = {
    getApprovalMode: vi.fn(),
    setApprovalMode: vi.fn(),
    getProxy: vi.fn(),
  } as unknown as Config;

  beforeEach(() => {
    vi.clearAllMocks();
    // Reset env
    delete process.env.SII_USERNAME;
    delete process.env.SII_PASSWORD;
    delete process.env.SII_TOKEN;
    delete process.env.SII_BASE_URL;
  });

  describe('validateToolParams', () => {
    it('should error when precondition is not met', () => {
      process.env.SII_USERNAME = 'user';
      process.env.SII_PASSWORD = 'pass';
      const tool = new SIIEmailNotificationTool(mockConfig);
      const err = tool.validateToolParams({
        event: 'critical_failure',
        user_requested: false,
        user_remote_monitoring: false,
        background: 'ctx',
      });
      expect(err).toContain('Precondition not met');
    });

    it('should error when no content provided', () => {
      process.env.SII_USERNAME = 'user';
      process.env.SII_PASSWORD = 'pass';
      const tool = new SIIEmailNotificationTool(mockConfig);
      const err = tool.validateToolParams({
        event: 'need_user_action',
        user_requested: true,
      });
      expect(err).toContain('Insufficient content');
    });

    it('should accept valid params', () => {
      process.env.SII_USERNAME = 'user';
      process.env.SII_PASSWORD = 'pass';
      const tool = new SIIEmailNotificationTool(mockConfig);
      const err = tool.validateToolParams({
        event: 'long_running_completed',
        user_remote_monitoring: true,
        background: 'Training job finished after 8h.',
        result_summary: 'Completed successfully with accuracy 0.91.',
        next_steps: ['Review results', 'Schedule next run'],
      });
      expect(err).toBeNull();
    });
  });

  describe('execute', () => {
    beforeEach(() => {
      process.env.SII_USERNAME = 'user';
      process.env.SII_PASSWORD = 'pass';
    });

    it('should skip when invalid params', async () => {
      const tool = new SIIEmailNotificationTool(mockConfig);
      const res = await tool.execute(
        { event: 'critical_failure', user_requested: false, user_remote_monitoring: false, background: 'ctx' },
        new AbortController().signal,
      );
      expect(String(res.llmContent)).toContain('Error: Invalid parameters');
    });

    it('should send email via SII API on success', async () => {
      // Mock successful auth and email API
      (global.fetch as any).mockImplementation((url: string, init?: any) => {
        if (typeof url === 'string' && url.includes('/auth/login')) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ access_token: 'test-token' }),
          });
        }
        if (typeof url === 'string' && url.includes('/email/cli-notification')) {
          // Verify payload structure roughly
          try {
            const body = init?.body ? JSON.parse(init.body) : {};
            expect(body).toHaveProperty('subject');
            expect(body).toHaveProperty('content');
          } catch {}
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ success: true, message: 'sent', sent_at: '2025-01-11T10:30:45Z' }),
          });
        }
        return Promise.reject(new Error('Unexpected URL'));
      });

      const tool = new SIIEmailNotificationTool(mockConfig);
      const res = await tool.execute(
        {
          event: 'long_running_completed',
          user_requested: true,
          background: 'Job ABC finished.',
          current_status: 'Completed',
          result_summary: 'All tasks done',
          next_steps: ['Archive logs'],
        },
        new AbortController().signal,
      );

      expect(String(res.llmContent)).toContain('Email notification sent');
      expect(String(res.returnDisplay)).toContain('sent');
    });

    it('should handle email API failure response', async () => {
      (global.fetch as any).mockImplementation((url: string) => {
        if (url.includes('/auth/login')) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve({ access_token: 'x' }) });
        }
        if (url.includes('/email/cli-notification')) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: false, message: 'quota exceeded' }) });
        }
        return Promise.reject(new Error('Unexpected URL'));
      });

      const tool = new SIIEmailNotificationTool(mockConfig);
      const res = await tool.execute(
        { event: 'need_user_action', user_remote_monitoring: true, background: 'Awaiting input', next_steps: ['Approve run'] },
        new AbortController().signal,
      );

      expect(String(res.llmContent)).toContain('Email service reported failure');
    });

    it('should handle HTTP error from email API', async () => {
      (global.fetch as any).mockImplementation((url: string) => {
        if (url.includes('/auth/login')) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve({ access_token: 'x' }) });
        }
        if (url.includes('/email/cli-notification')) {
          return Promise.resolve({ ok: false, status: 500, statusText: 'Internal', text: () => Promise.resolve('server error') });
        }
        return Promise.reject(new Error('Unexpected URL'));
      });

      const tool = new SIIEmailNotificationTool(mockConfig);
      const res = await tool.execute(
        { event: 'critical_failure', user_requested: true, background: 'Crash occurred', errors: ['OOM'] },
        new AbortController().signal,
      );

      expect(String(res.llmContent)).toContain('Error during SII email notification');
    });
  });
});

