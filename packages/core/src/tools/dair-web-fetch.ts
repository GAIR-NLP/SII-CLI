/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Type } from '@google/genai';
import { ApprovalMode, Config } from '../config/config.js';
import { getErrorMessage } from '../utils/errors.js';
import { SchemaValidator } from '../utils/schemaValidator.js';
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
 * Parameters for the DAIRWebFetchTool.
 */
export interface DAIRWebFetchToolParams {
  /**
   * The prompt containing URL(s) (up to 20) and instructions for processing their content.
   */
  prompt: string;
}

/**
 * A tool to fetch web content using DAIR backend browse API.
 */
export class DAIRWebFetchTool extends BaseTool<
  DAIRWebFetchToolParams,
  ToolResult
> {
  static readonly Name: string = 'dair_web_fetch';
  private dairBaseUrl: string;
  private dairToken: string | null = null;

  constructor(private readonly config: Config) {
    super(
      DAIRWebFetchTool.Name,
      'DAIRWebFetch',
      "Processes content from URL(s), including local and private network addresses (e.g., localhost), embedded in a prompt using DAIR backend service. Include up to 20 URLs and instructions (e.g., summarize, extract specific data) directly in the 'prompt' parameter.",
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

    this.dairBaseUrl =
      process.env.SII_DAIR_BASE_URL || 'http://www.opensii.ai:8001';
    this.dairToken = null; // Will be acquired dynamically
  }

  /**
   * Ensure we have a valid DAIR authentication token
   */
  private async ensureValidToken(
    forceRefresh: boolean = false,
  ): Promise<string> {
    // If force refresh is requested, clear existing token
    if (forceRefresh) {
      this.dairToken = null;
      delete process.env.SII_DAIR_TOKEN;
    }

    // Check if we already have a token (and not forcing refresh)
    if (this.dairToken && !forceRefresh) {
      return this.dairToken;
    }

    // Check environment for existing token (and not forcing refresh)
    const envToken = process.env.SII_DAIR_TOKEN;
    if (envToken && !forceRefresh) {
      this.dairToken = envToken;
      return envToken;
    }

    // Try to acquire token using stored credentials
    const username = process.env.SII_DAIR_USERNAME;
    const password = process.env.SII_DAIR_PASSWORD;

    if (!username || !password) {
      throw new Error(
        'DAIR credentials not found. Please set SII_DAIR_USERNAME and SII_DAIR_PASSWORD environment variables.',
      );
    }

    console.log('🔐 Authenticating with DAIR service...');

    // Login to get new token
    const response = await fetch(`${this.dairBaseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`,
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => 'No response body');
      throw new Error(
        `Failed to authenticate with DAIR (${response.status}): ${errorText}. Please check your credentials.`,
      );
    }

    const data = await response.json();
    const token = data.access_token;

    if (!token) {
      throw new Error(
        'Failed to get access token from DAIR authentication response.',
      );
    }

    console.log('[OK] DAIR authentication successful');

    // Store the token
    this.dairToken = token;
    process.env.SII_DAIR_TOKEN = token;

    return token;
  }

  /**
   * Make a request with automatic retry on 401 (token expiry)
   */
  private async makeRequestWithRetry(
    requestFn: () => Promise<Response>,
  ): Promise<Response> {
    let response = await requestFn();

    // If we get a 401, try refreshing the token and retry once
    if (response.status === 401) {
      console.log('🔄 DAIR token expired, refreshing...');

      try {
        // Force refresh the token
        await this.ensureValidToken(true);

        // Retry the request with new token
        response = await requestFn();

        if (response.status === 401) {
          throw new Error(
            'DAIR authentication failed even after token refresh. Please check your credentials.',
          );
        }
      } catch (retryError: any) {
        console.error('DAIR token refresh failed:', retryError);
        throw new Error(
          `DAIR authentication failed after token refresh: ${getErrorMessage(retryError)}`,
        );
      }
    }

    return response;
  }

  validateParams(params: DAIRWebFetchToolParams): string | null {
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
    const username = process.env.SII_DAIR_USERNAME;
    const password = process.env.SII_DAIR_PASSWORD;

    if (!username || !password) {
      return 'DAIR credentials not found. Please set SII_DAIR_USERNAME and SII_DAIR_PASSWORD environment variables.';
    }

    return null;
  }

  getDescription(params: DAIRWebFetchToolParams): string {
    const displayPrompt =
      params.prompt.length > 100
        ? params.prompt.substring(0, 97) + '...'
        : params.prompt;
    return `Processing URLs and instructions via DAIR from prompt: "${displayPrompt}"`;
  }

  async shouldConfirmExecute(
    params: DAIRWebFetchToolParams,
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
      title: 'Confirm DAIR Web Fetch',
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
   * Browse a specific URL using DAIR backend
   */
  private async browseUrl(
    url: string,
    signal: AbortSignal,
  ): Promise<string | null> {
    const browseUrl = `${this.dairBaseUrl}/engineer/browse`;

    const requestBody = {
      url,
    };

    try {
      const response = await this.makeRequestWithRetry(async () => {
        const token = await this.ensureValidToken();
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
          `DAIR browse API returned status ${response.status} for URL: ${url}`,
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
    params: DAIRWebFetchToolParams,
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
        returnDisplay: `Content processed from ${successfulFetches.length} URL(s) via DAIR.`,
      };
    } catch (error: unknown) {
      const errorMessage = `Error processing web content via DAIR for prompt "${userPrompt.substring(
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
