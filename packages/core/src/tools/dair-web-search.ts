/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Type } from '@google/genai';
import { Config } from '../config/config.js';
import { getErrorMessage } from '../utils/errors.js';
import { SchemaValidator } from '../utils/schemaValidator.js';
import { BaseTool, Icon, ToolResult } from './tools.js';

/**
 * Parameters for the DAIRWebSearchTool.
 */
export interface DAIRWebSearchToolParams {
  /**
   * The search query.
   */
  query: string;
}

/**
 * Search result from DAIR backend.
 */
interface DAIRSearchResult {
  title: string;
  url: string;
  snippet?: string;
  content?: string;
}

/**
 * Extends ToolResult to include sources for web search.
 */
export interface DAIRWebSearchToolResult extends ToolResult {
  sources?: DAIRSearchResult[];
}

/**
 * A tool to perform web searches using DAIR backend search API.
 */
export class DAIRWebSearchTool extends BaseTool<
  DAIRWebSearchToolParams,
  DAIRWebSearchToolResult
> {
  static readonly Name: string = 'dair_web_search';
  private dairBaseUrl: string;
  private dairToken: string | null = null;

  constructor(private readonly config: Config) {
    super(
      DAIRWebSearchTool.Name,
      'DAIRSearch',
      'Performs a web search using DAIR backend search service and returns the results. This tool is useful for finding information on the internet based on a query.',
      Icon.Globe,
      {
        type: Type.OBJECT,
        properties: {
          query: {
            type: Type.STRING,
            description: 'The search query to find information on the web.',
          },
        },
        required: ['query'],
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
   * Make request with automatic token refresh on 401 errors
   */
  private async makeRequestWithRetry(
    requestFn: () => Promise<Response>,
  ): Promise<Response> {
    let response: Response;

    try {
      response = await requestFn();
    } catch (error: any) {
      console.error('DAIR request failed:', error);
      throw new Error(`DAIR request failed: ${getErrorMessage(error)}`);
    }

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

  /**
   * Validates the parameters for the DAIRWebSearchTool.
   * @param params The parameters to validate
   * @returns An error message string if validation fails, null if valid
   */
  validateToolParams(params: DAIRWebSearchToolParams): string | null {
    const errors = SchemaValidator.validate(this.schema.parameters, params);
    if (errors) {
      return errors;
    }

    if (!params.query || params.query.trim() === '') {
      return "The 'query' parameter cannot be empty.";
    }

    // Check if we have credentials to acquire token
    const username = process.env.SII_DAIR_USERNAME;
    const password = process.env.SII_DAIR_PASSWORD;

    if (!username || !password) {
      return 'DAIR credentials not found. Please set SII_DAIR_USERNAME and SII_DAIR_PASSWORD environment variables.';
    }

    return null;
  }

  getDescription(params: DAIRWebSearchToolParams): string {
    return `Searching the web via DAIR for: "${params.query}"`;
  }

  async execute(
    params: DAIRWebSearchToolParams,
    signal: AbortSignal,
  ): Promise<DAIRWebSearchToolResult> {
    const validationError = this.validateToolParams(params);
    if (validationError) {
      return {
        llmContent: `Error: Invalid parameters provided. Reason: ${validationError}`,
        returnDisplay: validationError,
      };
    }

    try {
      // First try regular search
      const searchResults = await this.performSearch(params.query, signal);

      if (searchResults.length === 0) {
        return {
          llmContent: `No search results found for query: "${params.query}"`,
          returnDisplay: 'No search results found.',
          sources: [],
        };
      }

      // Format results for display
      let responseText = `Search results for "${params.query}":\n\n`;
      const sourceListFormatted: string[] = [];

      searchResults.forEach((result, index) => {
        const title = result.title || 'Untitled';
        const url = result.url || 'No URL';
        const snippet = result.snippet || 'No snippet available';

        responseText += `${index + 1}. **${title}**\n`;
        responseText += `   ${snippet}\n`;
        responseText += `   Source: ${url}\n\n`;

        sourceListFormatted.push(`[${index + 1}] ${title} (${url})`);
      });

      if (sourceListFormatted.length > 0) {
        responseText += '\nSources:\n' + sourceListFormatted.join('\n');
      }

      return {
        llmContent: responseText,
        returnDisplay: `Found ${searchResults.length} search results for "${params.query}".`,
        sources: searchResults,
      };
    } catch (error: unknown) {
      const errorMessage = `Error during DAIR web search for query "${params.query}": ${getErrorMessage(error)}`;
      console.error(errorMessage, error);
      return {
        llmContent: `Error: ${errorMessage}`,
        returnDisplay: `Error performing web search via DAIR.`,
      };
    }
  }

  /**
   * Perform search using DAIR backend API
   */
  private async performSearch(
    query: string,
    signal: AbortSignal,
  ): Promise<DAIRSearchResult[]> {
    const searchUrl = `${this.dairBaseUrl}/engineer/search`;

    const requestBody = {
      query,
      max_results: 5,
    };

    const response = await this.makeRequestWithRetry(async () => {
      const token = await this.ensureValidToken();
      return fetch(searchUrl, {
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
      throw new Error(
        `DAIR search API returned status ${response.status}: ${response.statusText}`,
      );
    }

    const results = await response.json();

    // Convert DAIR API response format to our internal format
    if (Array.isArray(results)) {
      return results.map((result: any) => ({
        title: result.title || 'Untitled',
        url: result.url || result.link || '',
        snippet: result.snippet || result.description || '',
        content: result.content || undefined,
      }));
    }

    return [];
  }

  /**
   * Perform search and browse (enhanced search with content fetching)
   */
  async performSearchAndBrowse(
    query: string,
    signal: AbortSignal,
  ): Promise<DAIRSearchResult[]> {
    const searchBrowseUrl = `${this.dairBaseUrl}/engineer/search-and-browse`;

    const requestBody = {
      query,
      max_results: 3,
      browse_top_results: true,
    };

    const response = await this.makeRequestWithRetry(async () => {
      const token = await this.ensureValidToken();
      return fetch(searchBrowseUrl, {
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
      throw new Error(
        `DAIR search-and-browse API returned status ${response.status}: ${response.statusText}`,
      );
    }

    const results = await response.json();

    if (Array.isArray(results)) {
      return results.map((result: any) => ({
        title: result.title || 'Untitled',
        url: result.url || result.link || '',
        snippet: result.snippet || result.description || '',
        content: result.browse?.content || result.content || undefined,
      }));
    }

    return [];
  }

  /**
   * Browse a specific URL using DAIR backend
   */
  async browseUrl(url: string, signal: AbortSignal): Promise<string | null> {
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
}
