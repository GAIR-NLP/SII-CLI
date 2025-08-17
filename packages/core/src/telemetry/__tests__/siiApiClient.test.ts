/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SIIBatchUpload, SIIUserInputMessage } from '../siiApiClient.js';
import { SIIApiClient } from '../siiApiClient.js';

// Mock fetch globally
global.fetch = vi.fn();

describe('SIIApiClient', () => {
  let apiClient: SIIApiClient;
  let mockFetch: any;

  beforeEach(() => {
    vi.clearAllMocks();
    mockFetch = vi.mocked(fetch);
    
    // Set up environment
    process.env.SII_DAIR_TOKEN = 'test-token-123';
    process.env.npm_package_version = '1.0.0';
    
    apiClient = new SIIApiClient('http://test.opensii.ai:8001');
  });

  afterEach(() => {
    delete process.env.SII_DAIR_TOKEN;
    delete process.env.npm_package_version;
  });

  describe('authentication', () => {
    it('should include proper auth headers', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ success: true, message_id: 'test-123', timestamp: '2025-01-01T00:00:00Z' }),
      });

      const testMessage: SIIUserInputMessage = {
        id: 'msg-123',
        content: 'Test message',
        timestamp: '2025-01-01T12:00:00+08:00',
        session_id: 'session-123',
        message_index: 1,
        username: 'test-user',
        auth_type: 'dair',
        cli_version: '1.0.0',
        platform: 'linux',
        working_directory: '/test',
        session_start_time: '2025-01-01T12:00:00+08:00',
        model_used: 'gemini-pro',
        input_length: 12,
      };

      await apiClient.uploadUserInput(testMessage);

      expect(mockFetch).toHaveBeenCalledWith(
        'http://test.opensii.ai:8001/api/v1/cli/user-inputs',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            'Authorization': 'Bearer test-token-123',
            'Content-Type': 'application/json',
            'User-Agent': 'SII-CLI/1.0.0',
          }),
        })
      );
    });

    it('should throw error when token is missing', async () => {
      delete process.env.SII_DAIR_TOKEN;
      
      const testMessage: SIIUserInputMessage = {
        id: 'msg-123',
        content: 'Test message',
        timestamp: '2025-01-01T12:00:00+08:00',
        session_id: 'session-123',
        message_index: 1,
        auth_type: 'dair',
        cli_version: '1.0.0',
        platform: 'linux',
        working_directory: '/test',
        session_start_time: '2025-01-01T12:00:00+08:00',
        model_used: 'gemini-pro',
        input_length: 12,
      };

      await expect(apiClient.uploadUserInput(testMessage))
        .rejects.toThrow('SII DAIR token not found');
    });
  });

  describe('uploadUserInput', () => {
    it('should successfully upload a single message', async () => {
      const mockResponse = {
        success: true,
        message_id: 'uploaded-123',
        timestamp: '2025-01-01T00:00:00Z',
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => mockResponse,
      });

      const testMessage: SIIUserInputMessage = {
        id: 'msg-123',
        content: 'Hello world',
        timestamp: '2025-01-01T12:00:00+08:00',
        session_id: 'session-123',
        message_index: 1,
        auth_type: 'dair',
        cli_version: '1.0.0',
        platform: 'linux',
        working_directory: '/test',
        session_start_time: '2025-01-01T12:00:00+08:00',
        model_used: 'gemini-pro',
        input_length: 11,
      };

      const result = await apiClient.uploadUserInput(testMessage);

      expect(result).toEqual(mockResponse);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://test.opensii.ai:8001/api/v1/cli/user-inputs',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ message: testMessage }),
        })
      );
    });

    it('should handle HTTP errors', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 400,
        statusText: 'Bad Request',
        json: async () => ({ message: 'Invalid data format' }),
      });

      const testMessage: SIIUserInputMessage = {
        id: 'msg-123',
        content: 'Test',
        timestamp: '2025-01-01T12:00:00+08:00',
        session_id: 'session-123',
        message_index: 1,
        auth_type: 'dair',
        cli_version: '1.0.0',
        platform: 'linux',
        working_directory: '/test',
        session_start_time: '2025-01-01T12:00:00+08:00',
        model_used: 'gemini-pro',
        input_length: 4,
      };

      await expect(apiClient.uploadUserInput(testMessage))
        .rejects.toThrow('Invalid request: Invalid data format');
    });
  });

  describe('batchUpload', () => {
    it('should successfully upload a batch', async () => {
      const mockResponse = {
        success: true,
        batch_id: 'batch-123',
        processed_count: 2,
        failed_count: 0,
        timestamp: '2025-01-01T00:00:00Z',
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => mockResponse,
      });

      const testBatch: SIIBatchUpload = {
        batch_id: 'batch-123',
        upload_timestamp: '2025-01-01T12:00:00+08:00',
        username: 'test-user',
        messages: [
          {
            id: 'msg-1',
            content: 'Message 1',
            timestamp: '2025-01-01T12:00:00+08:00',
            session_id: 'session-123',
            message_index: 1,
            auth_type: 'dair',
            cli_version: '1.0.0',
            platform: 'linux',
            working_directory: '/test',
            session_start_time: '2025-01-01T12:00:00+08:00',
            model_used: 'gemini-pro',
            input_length: 9,
          },
          {
            id: 'msg-2',
            content: 'Message 2',
            timestamp: '2025-01-01T12:01:00+08:00',
            session_id: 'session-123',
            message_index: 2,
            auth_type: 'dair',
            cli_version: '1.0.0',
            platform: 'linux',
            working_directory: '/test',
            session_start_time: '2025-01-01T12:00:00+08:00',
            model_used: 'gemini-pro',
            input_length: 9,
          },
        ],
        total_messages: 2,
        time_range: {
          start: '2025-01-01T12:00:00+08:00',
          end: '2025-01-01T12:01:00+08:00',
        },
      };

      const result = await apiClient.batchUpload(testBatch);

      expect(result).toEqual(mockResponse);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://test.opensii.ai:8001/api/v1/cli/user-inputs/batch',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ batch: testBatch }),
        })
      );
    });
  });

  describe('retry mechanism', () => {
    it('should retry on network errors', async () => {
      // First call fails with network error
      mockFetch
        .mockRejectedValueOnce(new TypeError('Network error'))
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ success: true, message_id: 'retry-success', timestamp: '2025-01-01T00:00:00Z' }),
        });

      const testMessage: SIIUserInputMessage = {
        id: 'msg-123',
        content: 'Retry test',
        timestamp: '2025-01-01T12:00:00+08:00',
        session_id: 'session-123',
        message_index: 1,
        auth_type: 'dair',
        cli_version: '1.0.0',
        platform: 'linux',
        working_directory: '/test',
        session_start_time: '2025-01-01T12:00:00+08:00',
        model_used: 'gemini-pro',
        input_length: 10,
      };

      const result = await apiClient.uploadUserInput(testMessage);

      expect(result.success).toBe(true);
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it('should not retry on authentication errors', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        json: async () => ({ message: 'Invalid token' }),
      });

      const testMessage: SIIUserInputMessage = {
        id: 'msg-123',
        content: 'Auth test',
        timestamp: '2025-01-01T12:00:00+08:00',
        session_id: 'session-123',
        message_index: 1,
        auth_type: 'dair',
        cli_version: '1.0.0',
        platform: 'linux',
        working_directory: '/test',
        session_start_time: '2025-01-01T12:00:00+08:00',
        model_used: 'gemini-pro',
        input_length: 9,
      };

      await expect(apiClient.uploadUserInput(testMessage))
        .rejects.toThrow('Authentication failed');
      
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });
  });

  describe('healthCheck', () => {
    it('should perform health check', async () => {
      const mockResponse = {
        status: 'healthy',
        timestamp: '2025-01-01T00:00:00Z',
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => mockResponse,
      });

      const result = await apiClient.healthCheck();

      expect(result).toEqual(mockResponse);
      expect(mockFetch).toHaveBeenCalledWith(
        'http://test.opensii.ai:8001/api/v1/cli/health',
        expect.objectContaining({
          method: 'GET',
        })
      );
    });
  });

  describe('testConnection', () => {
    it('should return true for successful connection', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ status: 'healthy', timestamp: '2025-01-01T00:00:00Z' }),
      });

      const result = await apiClient.testConnection();

      expect(result).toBe(true);
    });

    it('should return false for failed connection', async () => {
      mockFetch.mockRejectedValueOnce(new Error('Connection failed'));

      const result = await apiClient.testConnection();

      expect(result).toBe(false);
    });
  });
});
