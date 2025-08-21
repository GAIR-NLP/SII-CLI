/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Config } from '../config/config.js';
import { YoutubeAnalyseTool } from './youtube-analyse.js';

// Mock fetch globally
global.fetch = vi.fn();

// Mock fs module
vi.mock('fs', () => ({
  existsSync: vi.fn(),
  mkdirSync: vi.fn(),
  writeFileSync: vi.fn(),
}));

describe('YoutubeAnalyseTool', () => {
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
    it('should return error if video_url is missing', () => {
      const tool = new YoutubeAnalyseTool(mockConfig);
      const result = tool.validateToolParams({ video_url: '' });
      expect(result).toContain('video_url');
    });

    it('should return error if video_url is not a valid YouTube URL', () => {
      const tool = new YoutubeAnalyseTool(mockConfig);
      const result = tool.validateToolParams({ video_url: 'https://example.com' });
      expect(result).toContain('valid YouTube URL');
    });

    it('should return error if no DAIR credentials', () => {
      const tool = new YoutubeAnalyseTool(mockConfig);
      const result = tool.validateToolParams({
        video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      });
      expect(result).toContain('DAIR credentials not found');
    });

    it('should return null for valid YouTube URL with credentials', () => {
      process.env.SII_DAIR_USERNAME = 'test';
      process.env.SII_DAIR_PASSWORD = 'test';
      
      const tool = new YoutubeAnalyseTool(mockConfig);
      const result = tool.validateToolParams({
        video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      });
      expect(result).toBeNull();
    });

    it('should accept youtu.be URLs', () => {
      process.env.SII_DAIR_USERNAME = 'test';
      process.env.SII_DAIR_PASSWORD = 'test';
      
      const tool = new YoutubeAnalyseTool(mockConfig);
      const result = tool.validateToolParams({
        video_url: 'https://youtu.be/dQw4w9WgXcQ',
      });
      expect(result).toBeNull();
    });
  });

  describe('getDescription', () => {
    it('should return description with video URL', () => {
      const tool = new YoutubeAnalyseTool(mockConfig);
      const description = tool.getDescription({
        video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      });
      expect(description).toContain('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    });
  });

  describe('extractVideoId', () => {
    it('should extract video ID from youtube.com URL', () => {
      const tool = new YoutubeAnalyseTool(mockConfig);
      // Access private method for testing
      const extractVideoId = (tool as any).extractVideoId.bind(tool);
      const videoId = extractVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
      expect(videoId).toBe('dQw4w9WgXcQ');
    });

    it('should extract video ID from youtu.be URL', () => {
      const tool = new YoutubeAnalyseTool(mockConfig);
      // Access private method for testing
      const extractVideoId = (tool as any).extractVideoId.bind(tool);
      const videoId = extractVideoId('https://youtu.be/dQw4w9WgXcQ');
      expect(videoId).toBe('dQw4w9WgXcQ');
    });

    it('should return "unknown" for invalid URL', () => {
      const tool = new YoutubeAnalyseTool(mockConfig);
      // Access private method for testing
      const extractVideoId = (tool as any).extractVideoId.bind(tool);
      const videoId = extractVideoId('https://example.com');
      expect(videoId).toBe('unknown');
    });

    it('should save file with .md extension', () => {
      process.env.SII_DAIR_USERNAME = 'test';
      process.env.SII_DAIR_PASSWORD = 'test';

      const tool = new YoutubeAnalyseTool(mockConfig);
      const saveTranscriptToFile = (tool as any).saveTranscriptToFile.bind(tool);
      const result = saveTranscriptToFile('test transcript', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', [], 100);

      expect(result.fileName).toMatch(/\.md$/);
      expect(result.fileName).toMatch(/^YouTube_Analysis_/);
    });
  });

  describe('execute', () => {
    it('should return error for invalid parameters', async () => {
      const tool = new YoutubeAnalyseTool(mockConfig);
      const result = await tool.execute(
        { video_url: '' },
        new AbortController().signal,
      );
      expect(result.llmContent).toContain('Error: Invalid parameters');
    });

    it('should handle successful API response', async () => {
      process.env.SII_DAIR_USERNAME = 'test';
      process.env.SII_DAIR_PASSWORD = 'test';
      process.env.SII_DAIR_TOKEN = 'test-token';

      const mockResponse = {
        status: 'success',
        video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        transcript_length: 1000,
        cognitions: [
          {
            question_zh: '这个视频讲了什么？',
            answer_zh: '这是一个测试视频。',
          },
        ],
        raw_transcript: 'This is a test transcript.',
        engineer_session_id: 'eng_123',
        conversation_session_id: 'conv_123',
      };

      (global.fetch as any).mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: () => Promise.resolve(mockResponse),
      });

      const tool = new YoutubeAnalyseTool(mockConfig);
      const result = await tool.execute(
        { video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
        new AbortController().signal,
      );

      expect(result.llmContent).toContain('YouTube视频分析完成');
      expect(result.llmContent).toContain('**认知数量**: 1');
      expect(result.returnDisplay).toContain('1 cognitions extracted');
    });

    it('should handle API error response', async () => {
      process.env.SII_DAIR_USERNAME = 'test';
      process.env.SII_DAIR_PASSWORD = 'test';
      process.env.SII_DAIR_TOKEN = 'test-token';

      (global.fetch as any).mockResolvedValueOnce({
        ok: false,
        status: 400,
        statusText: 'Bad Request',
        text: () => Promise.resolve('Invalid video URL'),
      });

      const tool = new YoutubeAnalyseTool(mockConfig);
      const result = await tool.execute(
        { video_url: 'https://www.youtube.com/watch?v=invalid' },
        new AbortController().signal,
      );

      expect(result.llmContent).toContain('YouTube视频分析失败');
    });

    it('should handle failed analysis status', async () => {
      process.env.SII_DAIR_USERNAME = 'test';
      process.env.SII_DAIR_PASSWORD = 'test';
      process.env.SII_DAIR_TOKEN = 'test-token';

      const mockResponse = {
        status: 'error',
        video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      };

      (global.fetch as any).mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: () => Promise.resolve(mockResponse),
      });

      const tool = new YoutubeAnalyseTool(mockConfig);
      const result = await tool.execute(
        { video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
        new AbortController().signal,
      );

      expect(result.llmContent).toContain('YouTube视频分析失败');
      expect(result.llmContent).toContain('状态: error');
    });
  });

  describe('shouldConfirmExecute', () => {
    it('should return false for auto edit mode', async () => {
      process.env.SII_DAIR_USERNAME = 'test';
      process.env.SII_DAIR_PASSWORD = 'test';

      const mockConfigAutoEdit = {
        getApprovalMode: vi.fn().mockReturnValue('autoEdit'),
        setApprovalMode: vi.fn(),
        getProxy: vi.fn(),
      } as unknown as Config;

      const tool = new YoutubeAnalyseTool(mockConfigAutoEdit);
      const result = await tool.shouldConfirmExecute(
        { video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
        new AbortController().signal,
      );
      expect(result).toBe(false);
    });

    it('should return false for invalid parameters', async () => {
      const tool = new YoutubeAnalyseTool(mockConfig);
      const result = await tool.shouldConfirmExecute(
        { video_url: '' },
        new AbortController().signal,
      );
      expect(result).toBe(false);
    });

    it('should return confirmation details for valid parameters', async () => {
      process.env.SII_DAIR_USERNAME = 'test';
      process.env.SII_DAIR_PASSWORD = 'test';

      const tool = new YoutubeAnalyseTool(mockConfig);
      const result = await tool.shouldConfirmExecute(
        { video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
        new AbortController().signal,
      );

      expect(result).not.toBe(false);
      if (result !== false) {
        expect(result.type).toBe('info');
        expect(result.title).toBe('Confirm YouTube Video Analysis');
        const infoResult = result as any;
        expect(infoResult.prompt).toContain('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
        expect(infoResult.prompt).toContain('.sii/youtube-transcripts');
        expect(infoResult.prompt).toContain('YouTube_Analysis_');
        expect(infoResult.prompt).toContain('.md');
      }
    });
  });

  describe('tool properties', () => {
    it('should have correct tool name', () => {
      const tool = new YoutubeAnalyseTool(mockConfig);
      expect(tool.name).toBe('youtube_analyse');
    });

    it('should have correct display name', () => {
      const tool = new YoutubeAnalyseTool(mockConfig);
      expect(tool.displayName).toBe('YoutubeAnalyseTool');
    });

    it('should have correct description', () => {
      const tool = new YoutubeAnalyseTool(mockConfig);
      expect(tool.description).toContain('Analyze YouTube videos');
      expect(tool.description).toContain('DAIR backend service');
    });
  });
});
