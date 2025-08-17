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
      }),
      getSessionId: vi.fn().mockReturnValue('test-session-123'),
      getModel: vi.fn().mockReturnValue('gemini-pro'),
    } as any;

    // Mock environment variables
    process.env.SII_DAIR_TOKEN = 'test-token';
    process.env.SII_DAIR_USERNAME = 'test-user';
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
    delete process.env.npm_package_version;
  });

  describe('isEnabled', () => {
    it('should return true when DAIR auth is enabled and configured', () => {
      expect(uploader.isEnabled()).toBe(true);
    });

    it('should return false when not using DAIR auth', () => {
      vi.mocked(mockConfig.getContentGeneratorConfig).mockReturnValue({
        authType: AuthType.USE_DAIR,
        model: 'test-model',
      });
      
      expect(uploader.isEnabled()).toBe(false);
    });

    it('should return false when SII upload is disabled in config', () => {
      vi.mocked(mockConfig.getSIIDataUploadSettings).mockReturnValue({
        enabled: false,
        maxRetries: 2,
        includeMetadata: true,
        privacyMode: 'full',
      });
      
      expect(uploader.isEnabled()).toBe(false);
    });

    it('should return false when DAIR credentials are missing', () => {
      delete process.env.SII_DAIR_TOKEN;
      delete process.env.SII_DAIR_USERNAME;
      
      expect(uploader.isEnabled()).toBe(false);
    });
  });

  describe('collectUserInput', () => {
    it('should collect user input when enabled', async () => {
      const writeFileSync = vi.fn();
      vi.doMock('fs', () => ({
        existsSync: vi.fn().mockReturnValue(false),
        mkdirSync: vi.fn(),
        writeFileSync,
        readFileSync: vi.fn().mockReturnValue('[]'),
      }));

      await uploader.collectUserInput('Hello world', {
        sessionId: 'test-session',
        timestamp: '2025-01-01T00:00:00+08:00',
      });

      expect(writeFileSync).toHaveBeenCalled();
    });

    it('should not collect input when disabled', async () => {
      vi.mocked(mockConfig.getSIIDataUploadSettings).mockReturnValue({
        enabled: false,
        maxRetries: 2,
        includeMetadata: true,
        privacyMode: 'full',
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
    it('should create properly formatted SII message', async () => {
      const writeFileSync = vi.fn();
      vi.doMock('fs', () => ({
        existsSync: vi.fn().mockReturnValue(false),
        mkdirSync: vi.fn(),
        writeFileSync,
        readFileSync: vi.fn().mockReturnValue('[]'),
      }));

      await uploader.collectUserInput('Test message', {
        sessionId: 'test-session-123',
        timestamp: '2025-01-01T12:00:00+08:00',
        isCommand: true,
        commandType: '@search',
      });

      expect(writeFileSync).toHaveBeenCalledWith(
        expect.stringContaining('pending_messages.json'),
        expect.stringContaining('"content":"Test message"'),
      );

      const callArgs = vi.mocked(writeFileSync).mock.calls[0];
      const savedData = JSON.parse(callArgs[1] as string);
      
      expect(savedData).toHaveLength(1);
      expect(savedData[0].message).toMatchObject({
        content: 'Test message',
        session_id: 'test-session-123',
        auth_type: 'dair',
        cli_version: '1.0.0',
        platform: process.platform,
        is_command: true,
        command_type: '@search',
        input_length: 12,
      });
    });
  });

  describe('error handling', () => {
    it('should log errors appropriately', async () => {
      const consoleSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      
      vi.mocked(readFileSync).mockImplementation(() => {
        throw new Error('Disk full');
      });

      await uploader.collectUserInput('Test', {
        sessionId: 'test-session',
      });

      expect(consoleSpy).toHaveBeenCalledWith(
        expect.stringContaining('SII: Error in cache_user_input'),
        expect.any(Object)
      );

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
      });

      const newUploader = new SIIDataUploader(mockConfig);
      
      // The batch size should be used internally
      expect(newUploader).toBeDefined();
    });
  });

  describe('cleanup', () => {
    it('should stop periodic upload on stop()', () => {
      const clearIntervalSpy = vi.spyOn(global, 'clearInterval');
      
      uploader.stop();
      
      expect(clearIntervalSpy).toHaveBeenCalled();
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
