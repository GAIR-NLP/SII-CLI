/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Config } from '../config/config.js';
import { DAIRCognitionExtractUploadTool, DAIRCognitionExtractUploadToolParams } from './dair-cognition-extract-upload.js';

// Mock fetch globally
global.fetch = vi.fn();

describe('DAIRCognitionExtractUploadTool', () => {
  let tool: DAIRCognitionExtractUploadTool;
  let mockConfig: Config;
  let signal: AbortSignal;

  beforeEach(() => {
    vi.clearAllMocks();
    // Reset environment variables
    delete process.env.SII_DAIR_USERNAME;
    delete process.env.SII_DAIR_PASSWORD;
    delete process.env.SII_DAIR_TOKEN;
    delete process.env.SII_DAIR_BASE_URL;

    mockConfig = {
      getApprovalMode: vi.fn().mockReturnValue('default'),
    } as unknown as Config;

    tool = new DAIRCognitionExtractUploadTool(mockConfig);
    signal = new AbortController().signal;
  });

  describe('validateToolParams', () => {
    it('should return null for valid parameters', () => {
      process.env.SII_DAIR_USERNAME = 'testuser';
      process.env.SII_DAIR_PASSWORD = 'testpass';

      const params: DAIRCognitionExtractUploadToolParams = {
        url: 'https://example.com/article',
      };
      expect(tool.validateToolParams(params)).toBeNull();
    });

    it('should return error for empty URL', () => {
      const params: DAIRCognitionExtractUploadToolParams = {
        url: '',
      };
      expect(tool.validateToolParams(params)).toContain('cannot be empty');
    });

    it('should return error for invalid URL format', () => {
      const params: DAIRCognitionExtractUploadToolParams = {
        url: 'not-a-valid-url',
      };
      expect(tool.validateToolParams(params)).toContain('valid URL format');
    });

    it('should return error for non-HTTP/HTTPS URL', () => {
      const params: DAIRCognitionExtractUploadToolParams = {
        url: 'ftp://example.com/file',
      };
      expect(tool.validateToolParams(params)).toContain('HTTP or HTTPS URL');
    });

    it('should return error for invalid language preference', () => {
      const params: DAIRCognitionExtractUploadToolParams = {
        url: 'https://example.com',
        language_preference: 'fr' as any,
      };
      expect(tool.validateToolParams(params)).toContain('must be');
    });

    it('should return error when DAIR credentials are missing', () => {
      delete process.env.SII_DAIR_USERNAME;
      delete process.env.SII_DAIR_PASSWORD;

      const params: DAIRCognitionExtractUploadToolParams = {
        url: 'https://example.com',
      };
      expect(tool.validateToolParams(params)).toContain('credentials not found');
    });

    it('should accept valid parameters with all optional fields', () => {
      process.env.SII_DAIR_USERNAME = 'testuser';
      process.env.SII_DAIR_PASSWORD = 'testpass';

      const params: DAIRCognitionExtractUploadToolParams = {
        url: 'https://example.com/article',
        source: '技术博客',
        custom_prompt: '重点关注技术细节',
        language_preference: 'zh',
        save_raw_content: true,
      };
      expect(tool.validateToolParams(params)).toBeNull();
    });

    it('should accept YouTube URLs', () => {
      process.env.SII_DAIR_USERNAME = 'testuser';
      process.env.SII_DAIR_PASSWORD = 'testpass';

      const params: DAIRCognitionExtractUploadToolParams = {
        url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        save_raw_content: true,
      };
      expect(tool.validateToolParams(params)).toBeNull();
    });
  });

  describe('getDescription', () => {
    it('should return appropriate description', () => {
      const params: DAIRCognitionExtractUploadToolParams = {
        url: 'https://example.com/article',
      };
      const description = tool.getDescription(params);
      expect(description).toContain('https://example.com/article');
    });
  });

  describe('execute', () => {
    it('should return error for invalid parameters', async () => {
      const params: DAIRCognitionExtractUploadToolParams = {
        url: '',
      };
      const result = await tool.execute(params, signal);
      expect(result.llmContent).toContain('Error: Invalid parameters');
    });

    it('should handle successful API response', async () => {
      process.env.SII_DAIR_USERNAME = 'testuser';
      process.env.SII_DAIR_PASSWORD = 'testpass';

      const mockResponse = {
        success: true,
        message: '成功从URL抽取并保存了1个认知到私有认知库（共抽取1个，0个保存失败）',
        url: 'https://example.com/article',
        cognitions_created: 1,
        cognition_ids: ['507f1f77bcf86cd799439011'],
        cognition_details: [
          {
            id: '507f1f77bcf86cd799439011',
            abstract_zh: 'AI技术飞速发展，重大突破在即 🚀',
            question_zh: 'AI发展的未来趋势如何？',
            answer_zh: 'AI将继续快速发展，预计将带来重大技术突破和应用创新。',
            background_zh: '当前AI技术正处于快速发展期，各大科技公司都在加大投入。',
            think_zh: '从技术发展角度看，AI的进步速度超出了很多人的预期。',
          },
        ],
        processing_time: 45.67,
        source: '技术博客',
        error_details: null,
        // 🆕 新增API字段
        raw_content: '这是从网页抓取的原始内容...',
        content_type: 'webpage_text',
        content_length: 1024,
      };

      // Mock successful authentication and API call
      (global.fetch as any).mockImplementation((url: string) => {
        if (url.includes('/auth/login')) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ access_token: 'test-token' }),
          });
        }
        if (url.includes('/engineer/extract-cognition-from-url')) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve(mockResponse),
          });
        }
        return Promise.reject(new Error('Unexpected URL'));
      });

      const params: DAIRCognitionExtractUploadToolParams = {
        url: 'https://example.com/article',
        source: '技术博客',
      };

      const result = await tool.execute(params, signal);
      expect(result.llmContent).toContain('认知抽取和上传成功');
      expect(result.llmContent).toContain('507f1f77bcf86cd799439011');
      expect(result.llmContent).toContain('AI技术飞速发展');
      expect(result.llmContent).toContain('**创建认知数**: 1');
      expect(result.returnDisplay).toContain('Successfully extracted 1 cognition(s)');
    });

    it('should handle API error response', async () => {
      process.env.SII_DAIR_USERNAME = 'testuser';
      process.env.SII_DAIR_PASSWORD = 'testpass';

      const mockErrorResponse = {
        success: false,
        message: '请求参数无效',
        url: 'https://example.com/article',
        cognitions_created: 0,
        cognition_ids: [],
        cognition_details: [],
        processing_time: 0,
        source: '',
        error_details: 'INVALID_PARAMETERS: URL格式不正确',
      };

      // Mock successful authentication but failed API call
      (global.fetch as any).mockImplementation((url: string) => {
        if (url.includes('/auth/login')) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ access_token: 'test-token' }),
          });
        }
        if (url.includes('/engineer/extract-cognition-from-url')) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve(mockErrorResponse),
          });
        }
        return Promise.reject(new Error('Unexpected URL'));
      });

      const params: DAIRCognitionExtractUploadToolParams = {
        url: 'https://example.com/article',
      };

      const result = await tool.execute(params, signal);
      expect(result.llmContent).toContain('认知抽取失败');
      expect(result.llmContent).toContain('INVALID_PARAMETERS: URL格式不正确');
    });

    it('should handle successful response with no cognitions created', async () => {
      process.env.SII_DAIR_USERNAME = 'testuser';
      process.env.SII_DAIR_PASSWORD = 'testpass';

      const mockResponse = {
        success: true,
        message: '处理完成，但未找到可提取的认知内容',
        url: 'https://example.com/empty-page',
        cognitions_created: 0,
        cognition_ids: [],
        cognition_details: [],
        processing_time: 5.2,
        source: '空白页面',
        error_details: null,
      };

      // Mock successful authentication and API call
      (global.fetch as any).mockImplementation((url: string) => {
        if (url.includes('/auth/login')) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ access_token: 'test-token' }),
          });
        }
        if (url.includes('/engineer/extract-cognition-from-url')) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve(mockResponse),
          });
        }
        return Promise.reject(new Error('Unexpected URL'));
      });

      const params: DAIRCognitionExtractUploadToolParams = {
        url: 'https://example.com/empty-page',
      };

      const result = await tool.execute(params, signal);
      expect(result.llmContent).toContain('认知抽取完成，但未创建认知');
      expect(result.llmContent).toContain('**创建认知数**: 0');
      expect(result.llmContent).toContain('**处理时间**: 5.2秒');
      expect(result.returnDisplay).toContain('no cognitions created: 0 cognitions');
    });

    it('should handle network errors gracefully', async () => {
      process.env.SII_DAIR_USERNAME = 'testuser';
      process.env.SII_DAIR_PASSWORD = 'testpass';

      // Mock authentication failure
      (global.fetch as any).mockImplementation((url: string) => {
        if (url.includes('/auth/login')) {
          return Promise.resolve({
            ok: false,
            status: 401,
            text: () => Promise.resolve('Invalid credentials'),
          });
        }
        return Promise.reject(new Error('Network error'));
      });

      const params: DAIRCognitionExtractUploadToolParams = {
        url: 'https://example.com/article',
      };

      const result = await tool.execute(params, signal);
      expect(result.llmContent).toContain('认知抽取过程中发生错误');
      expect(result.llmContent).toContain('authenticate');
    });

    it('should handle YouTube URL with raw content saving', async () => {
      process.env.SII_DAIR_USERNAME = 'testuser';
      process.env.SII_DAIR_PASSWORD = 'testpass';

      const mockResponse = {
        success: true,
        message: '成功从YouTube视频抽取并保存了1个认知到私有认知库',
        url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        cognitions_created: 1,
        cognition_ids: ['507f1f77bcf86cd799439012'],
        cognition_details: [
          {
            id: '507f1f77bcf86cd799439012',
            abstract_zh: 'YouTube视频内容分析',
            question_zh: '这个视频讲了什么？',
            answer_zh: '这是一个经典的网络视频。',
            background_zh: 'YouTube平台上的热门视频。',
            think_zh: '这个视频具有很高的娱乐价值。',
          },
        ],
        processing_time: 30.5,
        source: 'YouTube视频',
        error_details: null,
        // YouTube特定的API响应
        raw_content: '[00:00] Never gonna give you up\n[00:05] Never gonna let you down...',
        content_type: 'youtube_transcript',
        content_length: 2048,
      };

      // Mock successful authentication and API call
      (global.fetch as any).mockImplementation((url: string) => {
        if (url.includes('/auth/login')) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ access_token: 'test-token' }),
          });
        }
        if (url.includes('/engineer/extract-cognition-from-url')) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve(mockResponse),
          });
        }
        return Promise.reject(new Error('Unexpected URL'));
      });

      const params: DAIRCognitionExtractUploadToolParams = {
        url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        save_raw_content: true,
      };

      const result = await tool.execute(params, signal);
      expect(result.llmContent).toContain('认知抽取和上传成功');
      expect(result.llmContent).toContain('youtube_transcript');
      expect(result.llmContent).toContain('2048 字符');
      expect(result.llmContent).toContain('YouTube视频内容分析');
      expect(result.returnDisplay).toContain('Successfully extracted 1 cognition(s)');
    });

    it('should handle response with raw content but no file saving', async () => {
      process.env.SII_DAIR_USERNAME = 'testuser';
      process.env.SII_DAIR_PASSWORD = 'testpass';

      const mockResponse = {
        success: true,
        message: '成功抽取认知',
        url: 'https://example.com/article',
        cognitions_created: 1,
        cognition_ids: ['507f1f77bcf86cd799439013'],
        cognition_details: [
          {
            id: '507f1f77bcf86cd799439013',
            abstract_zh: '技术文章分析',
            question_zh: '文章的主要内容是什么？',
            answer_zh: '这是一篇关于技术发展的文章。',
            background_zh: '技术博客文章。',
            think_zh: '内容很有价值。',
          },
        ],
        processing_time: 25.3,
        source: '技术博客',
        error_details: null,
        raw_content: '这是一篇很长的技术文章内容...',
        content_type: 'webpage_text',
        content_length: 1500,
      };

      // Mock successful authentication and API call
      (global.fetch as any).mockImplementation((url: string) => {
        if (url.includes('/auth/login')) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ access_token: 'test-token' }),
          });
        }
        if (url.includes('/engineer/extract-cognition-from-url')) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve(mockResponse),
          });
        }
        return Promise.reject(new Error('Unexpected URL'));
      });

      const params: DAIRCognitionExtractUploadToolParams = {
        url: 'https://example.com/article',
        save_raw_content: false, // 不保存文件
      };

      const result = await tool.execute(params, signal);
      expect(result.llmContent).toContain('认知抽取和上传成功');
      expect(result.llmContent).toContain('webpage_text');
      expect(result.llmContent).toContain('1500 字符');
      expect(result.llmContent).toContain('原始内容预览'); // 应该显示预览
      expect(result.llmContent).not.toContain('原始内容已保存'); // 不应该显示文件保存信息
    });
  });

  describe('shouldConfirmExecute', () => {
    it('should return confirmation details for valid parameters', async () => {
      process.env.SII_DAIR_USERNAME = 'testuser';
      process.env.SII_DAIR_PASSWORD = 'testpass';

      const params: DAIRCognitionExtractUploadToolParams = {
        url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      };

      const signal = new AbortController().signal;
      const confirmationDetails = await tool.shouldConfirmExecute(params, signal);

      expect(confirmationDetails).not.toBe(false);
      if (confirmationDetails && confirmationDetails.type === 'info') {
        expect(confirmationDetails.title).toBe('Content Extraction Options');
        expect(confirmationDetails.prompt).toContain('Extract cognition from this URL?');
        expect(confirmationDetails.prompt).toContain('YouTube视频字幕');
        expect(confirmationDetails.prompt).toContain('.sii/cognition-extract/youtube/');
        expect(confirmationDetails.prompt).toContain('Yes, allow once');
        expect(confirmationDetails.prompt).toContain('Yes, allow always');
      }
    });

    it('should return confirmation details for webpage URL', async () => {
      process.env.SII_DAIR_USERNAME = 'testuser';
      process.env.SII_DAIR_PASSWORD = 'testpass';

      const params: DAIRCognitionExtractUploadToolParams = {
        url: 'https://example.com/article',
      };

      const signal = new AbortController().signal;
      const confirmationDetails = await tool.shouldConfirmExecute(params, signal);

      expect(confirmationDetails).not.toBe(false);
      if (confirmationDetails && confirmationDetails.type === 'info') {
        expect(confirmationDetails.prompt).toContain('网页内容');
        expect(confirmationDetails.prompt).toContain('.sii/cognition-extract/webpages/');
      }
    });

    it('should return false in auto mode', async () => {
      process.env.SII_DAIR_USERNAME = 'testuser';
      process.env.SII_DAIR_PASSWORD = 'testpass';

      // Mock auto mode - use the correct enum value
      mockConfig.getApprovalMode = vi.fn().mockReturnValue('autoEdit');

      const params: DAIRCognitionExtractUploadToolParams = {
        url: 'https://example.com/article',
      };

      const signal = new AbortController().signal;
      const confirmationDetails = await tool.shouldConfirmExecute(params, signal);

      expect(confirmationDetails).toBe(false);
    });

    it('should return false for invalid parameters', async () => {
      const params: DAIRCognitionExtractUploadToolParams = {
        url: '', // Invalid URL
      };

      const signal = new AbortController().signal;
      const confirmationDetails = await tool.shouldConfirmExecute(params, signal);

      expect(confirmationDetails).toBe(false);
    });
  });
});
