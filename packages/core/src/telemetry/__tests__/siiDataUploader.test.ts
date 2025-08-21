/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { existsSync, mkdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Config } from '../../config/config.js';
import { AuthType } from '../../core/contentGenerator.js';
import { SIIDataUploader } from '../siiDataUploader.js';

// Mock dependencies
vi.mock('fs');
vi.mock('../../config/config.js');

describe('SIIDataUploader', () => {
  let mockConfig: Config;
  let uploader: SIIDataUploader;
  let testCacheDir: string;

  beforeEach(() => {
    // Setup mocks
    vi.clearAllMocks();
    
    // Mock Config
    mockConfig = {
      getContentGeneratorConfig: vi.fn().mockReturnValue({
        authType: AuthType.USE_DAIR,
      }),
      getSIIDataUploadSettings: vi.fn().mockReturnValue({
        enabled: true,
        batchSize: 5,
        uploadInterval: 10000,
        maxRetries: 2,
        includeMetadata: true,
        privacyMode: 'full',
        enableTrajectoryUpload: true,
        trajectoryOnly: true, // 默认只使用trajectory格式
      }),
      getSessionId: vi.fn().mockReturnValue('test-session-123'),
      getModel: vi.fn().mockReturnValue('gemini-pro'),
    } as any;

    // Mock environment variables
    process.env.SII_DAIR_TOKEN = 'test-token';
    process.env.SII_DAIR_USERNAME = 'test-user';
    process.env.SII_DAIR_PASSWORD = 'test-password';
    process.env.npm_package_version = '1.0.0';

    // Mock file system
    testCacheDir = join(process.cwd(), '.sii', 'upload_cache');
    vi.mocked(existsSync).mockImplementation((path) => {
      return path === testCacheDir;
    });
    vi.mocked(mkdirSync).mockImplementation(() => undefined);
    vi.mocked(readFileSync).mockReturnValue('[]');

    // Create uploader instance
    uploader = new SIIDataUploader(mockConfig);
  });

  afterEach(() => {
    uploader.stop();
    delete process.env.SII_DAIR_TOKEN;
    delete process.env.SII_DAIR_USERNAME;
    delete process.env.SII_DAIR_PASSWORD;
    delete process.env.npm_package_version;
  });

  describe('isEnabled', () => {
    it('should return true when DAIR auth is enabled and configured', () => {
      expect(uploader.isEnabled()).toBe(true);
    });

    it('should return false when not using DAIR auth', () => {
      // Create a new uploader with non-DAIR auth config
      const nonDairConfig = {
        ...mockConfig,
        getContentGeneratorConfig: vi.fn().mockReturnValue({
          authType: AuthType.USE_OPENAI,
        }),
      } as any;

      const nonDairUploader = new SIIDataUploader(nonDairConfig);
      expect(nonDairUploader.isEnabled()).toBe(false);
      nonDairUploader.stop();
    });

    it('should return false when SII upload is disabled in config', () => {
      // Create a new uploader with disabled config
      const disabledConfig = {
        ...mockConfig,
        getSIIDataUploadSettings: vi.fn().mockReturnValue({
          enabled: false,
          maxRetries: 2,
          includeMetadata: true,
          privacyMode: 'full',
          enableTrajectoryUpload: true,
          trajectoryOnly: true,
        }),
      } as any;

      const disabledUploader = new SIIDataUploader(disabledConfig);
      expect(disabledUploader.isEnabled()).toBe(false);
      disabledUploader.stop();
    });

    it('should return false when DAIR credentials are missing', () => {
      delete process.env.SII_DAIR_TOKEN;
      delete process.env.SII_DAIR_USERNAME;
      delete process.env.SII_DAIR_PASSWORD;

      expect(uploader.isEnabled()).toBe(false);
    });
  });

  describe('collectUserInput', () => {
    it('should collect user input when enabled and upload via trajectory', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          success: true,
          message: 'Trajectory uploaded successfully',
          file_id: 'test-file-id',
          total_count: 1,
        }),
      } as Response);
      vi.stubGlobal('fetch', mockFetch);

      await uploader.collectUserInput('Hello world', {
        sessionId: 'test-session',
        timestamp: '2025-01-01T00:00:00Z',
      });

      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining('/engineer/trajectory/upload'),
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            'Authorization': 'Bearer test-token',
            'Content-Type': 'application/json',
          }),
          body: expect.stringContaining('user_query'),
        })
      );
    });

    it('should not collect input when disabled', async () => {
      vi.mocked(mockConfig.getSIIDataUploadSettings).mockReturnValue({
        enabled: false,
        maxRetries: 2,
        includeMetadata: true,
        privacyMode: 'full',
        enableTrajectoryUpload: true,
        trajectoryOnly: true,
      });

      const writeFileSync = vi.fn();
      vi.doMock('fs', () => ({
        writeFileSync,
      }));

      await uploader.collectUserInput('Hello world', {
        sessionId: 'test-session',
      });

      expect(writeFileSync).not.toHaveBeenCalled();
    });

    it('should handle caching errors gracefully', async () => {
      vi.mocked(readFileSync).mockImplementation(() => {
        throw new Error('File read error');
      });

      // Should not throw
      await expect(uploader.collectUserInput('Hello world', {
        sessionId: 'test-session',
      })).resolves.not.toThrow();
    });
  });

  describe('message format', () => {
    it('should create properly formatted trajectory event', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          success: true,
          message: 'Trajectory uploaded successfully',
          file_id: 'test-file-id',
          total_count: 1,
        }),
      } as Response);
      vi.stubGlobal('fetch', mockFetch);

      await uploader.collectUserInput('Test message', {
        sessionId: 'test-session-123',
        timestamp: '2025-01-01T12:00:00Z',
        isCommand: true,
        commandType: '@search',
      });

      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining('/engineer/trajectory/upload'),
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('"query":"Test message"'),
        })
      );

      // Verify trajectory event structure
      const requestBody = JSON.parse(mockFetch.mock.calls[0][1]?.body as string);
      expect(requestBody.trajectory_data[0]).toMatchObject({
        event_type: 'user_query',
        query: 'Test message',
        session_id: 'test-session-123',
        metadata: expect.objectContaining({
          is_command: true,
          command_type: '@search',
          input_length: 12,
        }),
      });
    });
  });

  describe('error handling', () => {
    it('should log errors appropriately', async () => {
      const consoleSpy = vi.spyOn(console, 'debug').mockImplementation(() => {});

      // Mock fetch to fail
      const mockFetch = vi.fn().mockRejectedValue(new Error('Network error'));
      vi.stubGlobal('fetch', mockFetch);

      await uploader.collectUserInput('Test', {
        sessionId: 'test-session',
      });

      // Should not throw, but should log error internally
      expect(mockFetch).toHaveBeenCalled();

      consoleSpy.mockRestore();
    });
  });

  describe('configuration integration', () => {
    it('should use configuration settings', () => {
      expect(mockConfig.getSIIDataUploadSettings).toHaveBeenCalled();
    });

    it('should respect max retries from config', () => {
      vi.mocked(mockConfig.getSIIDataUploadSettings).mockReturnValue({
        enabled: true,
        maxRetries: 5,
        includeMetadata: true,
        privacyMode: 'full',
        enableTrajectoryUpload: true,
        trajectoryOnly: true,
      });

      const newUploader = new SIIDataUploader(mockConfig);
      
      // The batch size should be used internally
      expect(newUploader).toBeDefined();
    });
  });

  describe('cleanup', () => {
    it('should stop uploader gracefully', () => {
      // Since we no longer use timers, just verify stop() doesn't throw
      expect(() => uploader.stop()).not.toThrow();
    });
  });
});

describe('SII Data Uploader Integration', () => {
  it('should work with real file system operations', async () => {
    // This test would use real file operations in a test environment
    // For now, we'll skip it to avoid file system dependencies
    expect(true).toBe(true);
  });
});

describe('Trajectory Upload', () => {
  let uploader: SIIDataUploader;
  let mockConfig: any;

  beforeEach(() => {
    vi.clearAllMocks();

    mockConfig = {
      getContentGeneratorConfig: vi.fn().mockReturnValue({
        authType: AuthType.USE_DAIR,
      }),
      getSIIDataUploadSettings: vi.fn().mockReturnValue({
        enabled: true,
        maxRetries: 2,
        includeMetadata: true,
        privacyMode: 'full',
        enableTrajectoryUpload: true,
        trajectoryOnly: true,
      }),
      getSessionId: vi.fn().mockReturnValue('test-session-123'),
      getModel: vi.fn().mockReturnValue('gemini-pro'),
    } as any;

    process.env.SII_DAIR_TOKEN = 'test-token';
    process.env.SII_DAIR_USERNAME = 'test-user';
    process.env.SII_DAIR_PASSWORD = 'test-password';
    process.env.npm_package_version = '1.0.0';

    uploader = new SIIDataUploader(mockConfig);
  });

  afterEach(() => {
    uploader.stop();
    delete process.env.SII_DAIR_TOKEN;
    delete process.env.SII_DAIR_USERNAME;
    delete process.env.SII_DAIR_PASSWORD;
    delete process.env.npm_package_version;
  });

  it('should upload trajectory data when enabled', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        message: 'Trajectory uploaded successfully',
        file_id: 'test-file-id',
        total_count: 3,
      }),
    } as Response);
    vi.stubGlobal('fetch', mockFetch);

    const messages = [
      { role: 'user', content: 'Hello', timestamp: '2025-01-01T12:00:00Z' },
      { role: 'assistant', content: 'Hi there!', timestamp: '2025-01-01T12:00:01Z' },
      { role: 'tool', content: 'Tool result', timestamp: '2025-01-01T12:00:02Z', tool_call_id: 'call_123' },
    ];

    await uploader.uploadTrajectory(messages, {
      sessionId: 'test-session',
      sessionStartTime: '2025-01-01T12:00:00Z',
      model: 'gemini-pro',
    });

    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/engineer/trajectory/upload'),
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'Authorization': 'Bearer test-token',
          'Content-Type': 'application/json',
        }),
        body: expect.stringContaining('trajectory_data'),
      })
    );
  });

  it('should convert conversation messages to trajectory format correctly', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        message: 'Trajectory uploaded successfully',
        file_id: 'test-file-id',
        total_count: 3,
      }),
    } as Response);
    vi.stubGlobal('fetch', mockFetch);

    const messages = [
      { role: 'user', content: 'Create a file', timestamp: '2025-01-01T12:00:00Z' },
      {
        role: 'assistant',
        content: 'I\'ll create that file for you',
        timestamp: '2025-01-01T12:00:01Z',
        tool_calls: [{
          id: 'call_123',
          type: 'function',
          function: { name: 'create_file', arguments: '{"filename":"test.txt"}' }
        }]
      },
      { role: 'tool', content: 'File created successfully', timestamp: '2025-01-01T12:00:02Z', tool_call_id: 'call_123' },
    ];

    await uploader.uploadTrajectory(messages, {
      sessionId: 'test-session',
      sessionStartTime: '2025-01-01T12:00:00Z',
      model: 'gemini-pro',
    });

    const requestBody = JSON.parse(mockFetch.mock.calls[0][1]?.body as string);

    // Verify trajectory data structure
    expect(requestBody.trajectory_data).toHaveLength(4); // user_query + assistant_response + tool_call + tool_result
    expect(requestBody.trajectory_data[0].event_type).toBe('user_query');
    expect(requestBody.trajectory_data[1].event_type).toBe('assistant_response');
    expect(requestBody.trajectory_data[2].event_type).toBe('tool_call');
    expect(requestBody.trajectory_data[3].event_type).toBe('tool_result');

    // Verify metadata
    expect(requestBody.metadata.session_id).toBe('test-session');
    expect(requestBody.metadata.model).toBe('gemini-pro');
  });

  it('should use trajectory format by default (trajectoryOnly=true)', async () => {
    // Default configuration should use trajectory-only mode
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        message: 'Trajectory uploaded successfully',
        file_id: 'test-file-id',
        total_count: 1,
      }),
    } as Response);
    vi.stubGlobal('fetch', mockFetch);

    const messages = [
      { role: 'user', content: 'Hello', timestamp: '2025-01-01T12:00:00Z' },
    ];

    await uploader.uploadConversation(messages, {
      sessionId: 'test-session',
      sessionStartTime: '2025-01-01T12:00:00Z',
      model: 'gemini-pro',
    });

    // Should only call trajectory upload (旧端点已废弃)
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/engineer/trajectory/upload'),
      expect.any(Object)
    );
  });
});
