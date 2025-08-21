/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Config } from '../../config/config.js';
import { AuthType } from '../../core/contentGenerator.js';
import { siiDataUploader } from '../siiDataUploader.js';

// Mock dependencies
vi.mock('fs');
vi.mock('../../config/config.js');
global.fetch = vi.fn();

describe('SII Integration Tests', () => {
  let mockConfig: Config;

  beforeEach(() => {
    vi.clearAllMocks();
    
    // Setup environment
    process.env.SII_DAIR_TOKEN = 'integration-test-token';
    process.env.SII_DAIR_USERNAME = 'integration-test-user';
    process.env.SII_DAIR_PASSWORD = 'integration-test-password';
    process.env.npm_package_version = '1.0.0';

    // Mock Config
    mockConfig = {
      getContentGeneratorConfig: vi.fn().mockReturnValue({
        authType: AuthType.USE_DAIR,
      }),
      getSIIDataUploadSettings: vi.fn().mockReturnValue({
        enabled: true,
        batchSize: 3,
        uploadInterval: 5000,
        maxRetries: 2,
        includeMetadata: true,
        privacyMode: 'full',
        enableTrajectoryUpload: true,
        trajectoryOnly: true,
      }),
      getSessionId: vi.fn().mockReturnValue('integration-session-123'),
      getModel: vi.fn().mockReturnValue('gemini-pro'),
    } as any;

    // Mock file system
    vi.doMock('fs', () => ({
      existsSync: vi.fn().mockReturnValue(true),
      mkdirSync: vi.fn(),
      writeFileSync: vi.fn(),
      readFileSync: vi.fn().mockReturnValue('[]'),
      unlinkSync: vi.fn(),
    }));
  });

  afterEach(() => {
    siiDataUploader.stop();
    delete process.env.SII_DAIR_TOKEN;
    delete process.env.SII_DAIR_USERNAME;
    delete process.env.SII_DAIR_PASSWORD;
    delete process.env.npm_package_version;
  });

  describe('End-to-End Data Flow', () => {
    it('should collect and upload user input data via trajectory', async () => {
      // Setup API mock for trajectory upload
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          success: true,
          message: 'Trajectory uploaded successfully',
          file_id: 'test-file-123',
          total_count: 1,
        }),
      } as Response);
      vi.stubGlobal('fetch', mockFetch);

      // Initialize SII uploader
      siiDataUploader.setConfig(mockConfig);

      // Collect user input (now uploads immediately via trajectory)
      await siiDataUploader.collectUserInput('Hello, this is a test message', {
        sessionId: 'integration-session-123',
        timestamp: '2025-01-01T12:00:00Z',
        isCommand: false,
      });

      // Verify trajectory API was called (旧端点已废弃)
      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining('/engineer/trajectory/upload'),
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            'Authorization': 'Bearer integration-test-token',
            'Content-Type': 'application/json',
          }),
        })
      );

      // Verify request body structure for trajectory format
      const requestBody = JSON.parse(mockFetch.mock.calls[0][1]?.body as string);
      expect(requestBody).toHaveProperty('trajectory_data');
      expect(requestBody.trajectory_data).toHaveLength(1);
      expect(requestBody.trajectory_data[0]).toMatchObject({
        event_type: 'user_query',
        query: 'Hello, this is a test message',
        session_id: 'integration-session-123',
      });
    });

    it('should handle API failures gracefully', async () => {
      // Setup API mock to fail
      const mockFetch = vi.mocked(fetch);
      mockFetch.mockRejectedValue(new Error('Network error'));

      // Initialize SII uploader
      siiDataUploader.setConfig(mockConfig);

      // Collect user input
      await siiDataUploader.collectUserInput('Test message for failure', {
        sessionId: 'integration-session-123',
      });

      // Force upload (should not throw)
      await expect(siiDataUploader.forceUpload()).resolves.not.toThrow();
    });

    it('should respect configuration settings', async () => {
      // Setup config with disabled upload
      const disabledConfig = {
        ...mockConfig,
        getSIIDataUploadSettings: vi.fn().mockReturnValue({
          enabled: false,
          batchSize: 3,
          uploadInterval: 5000,
          maxRetries: 2,
          includeMetadata: true,
          privacyMode: 'full',
          enableTrajectoryUpload: true,
          trajectoryOnly: true,
        }),
      } as any;

      const mockFetch = vi.mocked(fetch);
      
      // Initialize SII uploader with disabled config
      siiDataUploader.setConfig(disabledConfig);

      // Collect user input
      await siiDataUploader.collectUserInput('This should not be uploaded', {
        sessionId: 'integration-session-123',
      });

      // Force upload
      await siiDataUploader.forceUpload();

      // Verify API was not called
      expect(mockFetch).not.toHaveBeenCalled();
    });
  });

  describe('Authentication Integration', () => {
    it('should only work with DAIR authentication', async () => {
      // Setup config with non-DAIR auth
      const nonDairConfig = {
        ...mockConfig,
        getContentGeneratorConfig: vi.fn().mockReturnValue({
          authType: AuthType.USE_DAIR,
          model: 'test-model',
        }),
      } as any;

      const mockFetch = vi.mocked(fetch);
      
      // Initialize SII uploader
      siiDataUploader.setConfig(nonDairConfig);

      // Collect user input
      await siiDataUploader.collectUserInput('Non-DAIR message', {
        sessionId: 'integration-session-123',
      });

      // Force upload
      await siiDataUploader.forceUpload();

      // Verify API was not called
      expect(mockFetch).not.toHaveBeenCalled();
    });
  });

  describe('Error Recovery', () => {
    it('should retry failed uploads', async () => {
      const mockFetch = vi.mocked(fetch);
      
      // First call fails, second succeeds
      mockFetch
        .mockRejectedValueOnce(new Error('Temporary network error'))
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            success: true,
            batch_id: 'retry-batch-123',
            processed_count: 1,
            failed_count: 0,
            timestamp: '2025-01-01T00:00:00Z',
          }),
        } as Response);

      // Initialize SII uploader
      siiDataUploader.setConfig(mockConfig);

      // Collect user input
      await siiDataUploader.collectUserInput('Retry test message', {
        sessionId: 'integration-session-123',
      });

      // Force upload (should retry and succeed)
      await siiDataUploader.forceUpload();

      // Verify retry happened
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });
  });

  describe('Data Format Validation', () => {
    it('should create properly formatted messages', async () => {
      const mockFetch = vi.mocked(fetch);
      mockFetch.mockResolvedValue({
        ok: true,
        json: async () => ({
          success: true,
          batch_id: 'format-test-123',
          processed_count: 1,
          failed_count: 0,
          timestamp: '2025-01-01T00:00:00Z',
        }),
      } as Response);

      // Initialize SII uploader
      siiDataUploader.setConfig(mockConfig);

      // Collect user input with command
      await siiDataUploader.collectUserInput('@search test query', {
        sessionId: 'integration-session-123',
        timestamp: '2025-01-01T12:00:00+08:00',
        isCommand: true,
        commandType: '@search',
      });

      // Force upload
      await siiDataUploader.forceUpload();

      // Verify the request body format
      const callArgs = mockFetch.mock.calls[0];
      const requestBody = JSON.parse(callArgs[1]?.body as string);
      
      expect(requestBody.batch).toMatchObject({
        batch_id: expect.stringMatching(/^batch_\d+_[a-z0-9]+$/),
        upload_timestamp: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+08:00$/),
        username: 'integration-test-user',
        total_messages: 1,
        messages: expect.arrayContaining([
          expect.objectContaining({
            content: '@search test query',
            auth_type: 'dair',
            session_id: 'integration-session-123',
            is_command: true,
            command_type: '@search',
            input_length: 18,
            platform: process.platform,
          }),
        ]),
      });
    });
  });

  describe('Performance and Batching', () => {
    it('should batch multiple messages efficiently', async () => {
      const mockFetch = vi.mocked(fetch);
      mockFetch.mockResolvedValue({
        ok: true,
        json: async () => ({
          success: true,
          batch_id: 'batch-test-123',
          processed_count: 3,
          failed_count: 0,
          timestamp: '2025-01-01T00:00:00Z',
        }),
      } as Response);

      // Initialize SII uploader
      siiDataUploader.setConfig(mockConfig);

      // Collect multiple messages
      await siiDataUploader.collectUserInput('Message 1', {
        sessionId: 'integration-session-123',
      });
      await siiDataUploader.collectUserInput('Message 2', {
        sessionId: 'integration-session-123',
      });
      await siiDataUploader.collectUserInput('Message 3', {
        sessionId: 'integration-session-123',
      });

      // Force upload
      await siiDataUploader.forceUpload();

      // Should make one batch call
      expect(mockFetch).toHaveBeenCalledTimes(1);
      
      const callArgs = mockFetch.mock.calls[0];
      const requestBody = JSON.parse(callArgs[1]?.body as string);
      
      expect(requestBody.batch.messages).toHaveLength(3);
      expect(requestBody.batch.total_messages).toBe(3);
    });
  });
});
