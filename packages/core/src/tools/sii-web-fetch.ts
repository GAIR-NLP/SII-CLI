/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Type } from '@google/genai';
import { ApprovalMode, Config } from '../config/config.js';
import { getErrorMessage } from '../utils/errors.js';
import { SchemaValidator } from '../utils/schemaValidator.js';
import { SIIClient } from './sii-client.js';
import {
    BaseTool,
    Icon,
    ToolCallConfirmationDetails,
    ToolConfirmationOutcome,
    ToolResult,
} from './tools.js';

// Helper function to extract URLs from a string
function extractUrls(text: string): string[] {
  const urlRegex = /(https?:\/\/[^\s]+)/g;
  return text.match(urlRegex) || [];
}

/**
 * Parameters for the SIIWebFetchTool.
 */
export interface SIIWebFetchToolParams {
  /**
   * The prompt containing URL(s) (up to 20) and instructions for processing their content.
   */
  prompt: string;
}

/**
 * A tool to fetch web content using SII backend browse API.
 */
export class SIIWebFetchTool extends BaseTool<
  SIIWebFetchToolParams,
  ToolResult
> {
  static readonly Name: string = 'sii_web_fetch';
  private siiBaseUrl: string;
  private siiToken: string | null = null;
  private siiClient: SIIClient;
  private ensureValidToken: (forceRefresh?: boolean) => Promise<string>;
  private makeRequestWithRetry: (requestFn: () => Promise<Response>) => Promise<Response>;

  constructor(private readonly config: Config) {
    super(
      SIIWebFetchTool.Name,
      'SII Web Fetch',
      "Processes content from URL(s), including local and private network addresses (e.g., localhost), embedded in a prompt using SII backend service. Include up to 20 URLs and instructions (e.g., summarize, extract specific data) directly in the 'prompt' parameter.",
      Icon.Globe,
      {
        properties: {
          prompt: {
            description:
              'A comprehensive prompt that includes the URL(s) (up to 20) to fetch and specific instructions on how to process their content (e.g., "Summarize https://example.com/article and extract key points from https://another.com/data"). Must contain as least one URL starting with http:// or https://.',
            type: Type.STRING,
          },
        },
        required: ['prompt'],
        type: Type.OBJECT,
      },
    );

  this.siiBaseUrl = process.env.SII_BASE_URL || 'https://www.opensii.ai/backend';
  this.siiToken = null; // Will be acquired dynamically
  this.siiClient = new SIIClient(this.config, this.siiBaseUrl);
  this.ensureValidToken = this.siiClient.ensureValidToken.bind(this.siiClient);
  this.makeRequestWithRetry = this.siiClient.makeRequestWithRetry.bind(this.siiClient);
  }

  /**
   * Ensure we have a valid SII authentication token
   */
  // 使用 SIIClient 管理 token 与请求重试逻辑

  validateParams(params: SIIWebFetchToolParams): string | null {
    const errors = SchemaValidator.validate(this.schema.parameters, params);
    if (errors) {
      return errors;
    }
    if (!params.prompt || params.prompt.trim() === '') {
      return "The 'prompt' parameter cannot be empty and must contain URL(s) and instructions.";
    }
    if (
      !params.prompt.includes('http://') &&
      !params.prompt.includes('https://')
    ) {
      return "The 'prompt' must contain at least one valid URL (starting with http:// or https://).";
    }

    // Check if we have credentials to acquire token
    const username = process.env.SII_USERNAME;
    const password = process.env.SII_PASSWORD;

    if (!username || !password) {
      return 'SII credentials not found. Please set SII_USERNAME and SII_PASSWORD environment variables.';
    }

    return null;
  }

  getDescription(params: SIIWebFetchToolParams): string {
    const displayPrompt =
      params.prompt.length > 100
        ? params.prompt.substring(0, 97) + '...'
        : params.prompt;
    return `Processing URLs and instructions via SII from prompt: "${displayPrompt}"`;
  }

  async shouldConfirmExecute(
    params: SIIWebFetchToolParams,
  ): Promise<ToolCallConfirmationDetails | false> {
    if (this.config.getApprovalMode() === ApprovalMode.AUTO_EDIT) {
      return false;
    }

    const validationError = this.validateParams(params);
    if (validationError) {
      return false;
    }

    // Perform GitHub URL conversion here to differentiate between user-provided
    // URL and the actual URL to be fetched.
    const urls = extractUrls(params.prompt).map((url) => {
      if (url.includes('github.com') && url.includes('/blob/')) {
        return url
          .replace('github.com', 'raw.githubusercontent.com')
          .replace('/blob/', '/');
      }
      return url;
    });

    return {
      type: 'info',
      title: 'Confirm SII Web Fetch',
      prompt: params.prompt,
      urls,
      onConfirm: async (outcome: ToolConfirmationOutcome) => {
        if (outcome === ToolConfirmationOutcome.ProceedAlways) {
          this.config.setApprovalMode(ApprovalMode.AUTO_EDIT);
        }
      },
    };
  }

  /**
   * Browse a specific URL using SII backend
   */
  private async browseUrl(
    url: string,
    signal: AbortSignal,
  ): Promise<string | null> {
  const browseUrl = `${this.siiClient.getBaseUrl()}/engineer/browse`;

    const requestBody = {
      url,
    };

    try {
      const response = await this.siiClient.makeRequestWithRetry(async () => {
        const token = await this.siiClient.ensureValidToken();
        return fetch(browseUrl, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(requestBody),
          signal,
        });
      });

      if (!response.ok) {
        console.warn(
          `SII browse API returned status ${response.status} for URL: ${url}`,
        );
        return null;
      }

      const result = await response.json();

      if (result.success) {
        return result.content || null;
      }

      return null;
    } catch (error) {
      console.warn(`Error browsing URL ${url}:`, error);
      return null;
    }
  }

  async execute(
    params: SIIWebFetchToolParams,
    signal: AbortSignal,
  ): Promise<ToolResult> {
    const validationError = this.validateParams(params);
    if (validationError) {
      return {
        llmContent: `Error: Invalid parameters provided. Reason: ${validationError}`,
        returnDisplay: validationError,
      };
    }

    const userPrompt = params.prompt;
    const urls = extractUrls(userPrompt);

    if (urls.length === 0) {
      return {
        llmContent: 'Error: No URL found in the prompt.',
        returnDisplay: 'Error: No URL found in the prompt.',
      };
    }

    try {
      // Process each URL and collect content
      const urlContents: Array<{ url: string; content: string | null }> = [];

      for (const url of urls) {
        // Convert GitHub blob URL to raw URL
        let processedUrl = url;
        if (url.includes('github.com') && url.includes('/blob/')) {
          processedUrl = url
            .replace('github.com', 'raw.githubusercontent.com')
            .replace('/blob/', '/');
        }

        const content = await this.browseUrl(processedUrl, signal);
        urlContents.push({ url: processedUrl, content });
      }

      // Filter out failed fetches
      const successfulFetches = urlContents.filter(
        (item) => item.content !== null,
      );

      if (successfulFetches.length === 0) {
        return {
          llmContent:
            'Error: Failed to fetch content from any of the provided URLs.',
          returnDisplay:
            'Error: Failed to fetch content from any of the provided URLs.',
        };
      }

      // Prepare content for processing
      let combinedContent = `User request: "${userPrompt}"\n\n`;
      combinedContent += 'Fetched content:\n\n';

      successfulFetches.forEach((item) => {
        combinedContent += `--- Content from ${item.url} ---\n`;
        combinedContent += `${item.content}\n\n`;
      });

      // For now, return the raw content. In a full implementation, you might want to
      // process this through an LLM to answer the user's specific request
      const responseText = `Successfully fetched content from ${successfulFetches.length} URL(s):\n\n${combinedContent}`;

      return {
        llmContent: responseText,
        returnDisplay: `Content processed from ${successfulFetches.length} URL(s) via SII.`,
      };
    } catch (error: unknown) {
      const errorMessage = `Error processing web content via SII for prompt "${userPrompt.substring(
        0,
        50,
      )}...": ${getErrorMessage(error)}`;
      console.error(errorMessage, error);
      return {
        llmContent: `Error: ${errorMessage}`,
        returnDisplay: `Error: ${errorMessage}`,
      };
    }
  }
}
