/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Type } from '@google/genai';
import { Config } from '../config/config.js';
import { getErrorMessage } from '../utils/errors.js';
import { SchemaValidator } from '../utils/schemaValidator.js';
import { DAIRClient } from './dair-client.js';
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
  private dairClient: DAIRClient;
  // Aliases to DAIRClient methods for easier usage and migration
  private ensureValidToken: (forceRefresh?: boolean) => Promise<string>;
  private makeRequestWithRetry: (requestFn: () => Promise<Response>) => Promise<Response>;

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

  const dairBase = process.env.SII_DAIR_BASE_URL || 'https://hk.opensii.ai/backend';
  this.dairClient = new DAIRClient(this.config, dairBase);
  this.ensureValidToken = this.dairClient.ensureValidToken.bind(this.dairClient);
  this.makeRequestWithRetry = this.dairClient.makeRequestWithRetry.bind(this.dairClient);
  }

  /**
   * Ensure we have a valid DAIR authentication token
   */
  // 使用 DAIRClient 管理 token 与请求重试逻辑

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
  const searchUrl = `${this.dairClient.getBaseUrl()}/engineer/search`;

    const requestBody = {
      query,
      max_results: 5,
    };

    const response = await this.dairClient.makeRequestWithRetry(async () => {
      const token = await this.dairClient.ensureValidToken();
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
  const searchBrowseUrl = `${this.dairClient.getBaseUrl()}/engineer/search-and-browse`;

    const requestBody = {
      query,
      max_results: 3,
      browse_top_results: true,
    };

    const response = await this.dairClient.makeRequestWithRetry(async () => {
      const token = await this.dairClient.ensureValidToken();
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
  const browseUrl = `${this.dairClient.getBaseUrl()}/engineer/browse`;

    const requestBody = {
      url,
    };

    try {
      const response = await this.dairClient.makeRequestWithRetry(async () => {
        const token = await this.dairClient.ensureValidToken();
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
