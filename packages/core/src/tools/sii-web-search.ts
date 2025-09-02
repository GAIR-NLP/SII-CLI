/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Type } from '@google/genai';
import { Config } from '../config/config.js';
import { getErrorMessage } from '../utils/errors.js';
import { SchemaValidator } from '../utils/schemaValidator.js';
import { SIIClient } from './sii-client.js';
import { BaseTool, Icon, ToolResult } from './tools.js';

/**
 * Parameters for the SIIWebSearchTool.
 */
export interface SIIWebSearchToolParams {
  /**
   * The search query.
   */
  query: string;
}

/**
 * Search result from SII backend.
 */
interface SIISearchResult {
  title: string;
  url: string;
  snippet?: string;
  content?: string;
}

/**
 * Extends ToolResult to include sources for web search.
 */
export interface SIIWebSearchToolResult extends ToolResult {
  sources?: SIISearchResult[];
}

/**
 * A tool to perform web searches using SII backend search API.
 */
export class SIIWebSearchTool extends BaseTool<
  SIIWebSearchToolParams,
  SIIWebSearchToolResult
> {
  static readonly Name: string = 'sii_web_search';
  private siiClient: SIIClient;
  // Aliases to SIIClient methods for easier usage and migration
  private ensureValidToken: (forceRefresh?: boolean) => Promise<string>;
  private makeRequestWithRetry: (requestFn: () => Promise<Response>) => Promise<Response>;

  constructor(private readonly config: Config) {
    super(
      SIIWebSearchTool.Name,
      'SII Search',
      'Performs a web search using SII backend search service and returns the results. This tool is useful for finding information on the internet based on a query.',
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

  const siiBase = process.env.SII_BASE_URL || 'https://www.opensii.ai/backend';
  this.siiClient = new SIIClient(this.config, siiBase);
  this.ensureValidToken = this.siiClient.ensureValidToken.bind(this.siiClient);
  this.makeRequestWithRetry = this.siiClient.makeRequestWithRetry.bind(this.siiClient);
  }

  /**
   * Ensure we have a valid SII authentication token
   */
  // 使用 SIIClient 管理 token 与请求重试逻辑

  /**
   * Validates the parameters for the SIIWebSearchTool.
   * @param params The parameters to validate
   * @returns An error message string if validation fails, null if valid
   */
  validateToolParams(params: SIIWebSearchToolParams): string | null {
    const errors = SchemaValidator.validate(this.schema.parameters, params);
    if (errors) {
      return errors;
    }

    if (!params.query || params.query.trim() === '') {
      return "The 'query' parameter cannot be empty.";
    }

    // Check if we have credentials to acquire token
    const username = process.env.SII_USERNAME;
    const password = process.env.SII_PASSWORD;

    if (!username || !password) {
      return 'SII credentials not found. Please set SII_USERNAME and SII_PASSWORD environment variables.';
    }

    return null;
  }

  getDescription(params: SIIWebSearchToolParams): string {
    return `Searching the web via SII for: "${params.query}"`;
  }

  async execute(
    params: SIIWebSearchToolParams,
    signal: AbortSignal,
  ): Promise<SIIWebSearchToolResult> {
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
      const errorMessage = `Error during SII web search for query "${params.query}": ${getErrorMessage(error)}`;
      console.error(errorMessage, error);
      return {
        llmContent: `Error: ${errorMessage}`,
        returnDisplay: `Error performing web search via SII.`,
      };
    }
  }

  /**
   * Perform search using SII backend API
   */
  private async performSearch(
    query: string,
    signal: AbortSignal,
  ): Promise<SIISearchResult[]> {
  const searchUrl = `${this.siiClient.getBaseUrl()}/engineer/search`;

    const requestBody = {
      query,
      max_results: 5,
    };

    const response = await this.siiClient.makeRequestWithRetry(async () => {
      const token = await this.siiClient.ensureValidToken();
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
        `SII search API returned status ${response.status}: ${response.statusText}`,
      );
    }

    const results = await response.json();

    // Convert SII API response format to our internal format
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
  ): Promise<SIISearchResult[]> {
  const searchBrowseUrl = `${this.siiClient.getBaseUrl()}/engineer/search-and-browse`;

    const requestBody = {
      query,
      max_results: 3,
      browse_top_results: true,
    };

    const response = await this.siiClient.makeRequestWithRetry(async () => {
      const token = await this.siiClient.ensureValidToken();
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
        `SII search-and-browse API returned status ${response.status}: ${response.statusText}`,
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
   * Browse a specific URL using SII backend
   */
  async browseUrl(url: string, signal: AbortSignal): Promise<string | null> {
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
}
