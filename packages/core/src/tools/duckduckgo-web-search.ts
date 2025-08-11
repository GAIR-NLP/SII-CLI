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
 * Parameters for the DuckDuckGoWebSearchTool.
 */
export interface DuckDuckGoWebSearchToolParams {
  /**
   * The search query.
   */
  query: string;
}

/**
 * Search result from DuckDuckGo.
 */
interface DuckDuckGoSearchResult {
  title: string;
  url: string;
  description?: string;
  hostname?: string;
  icon?: string;
  bang?: {
    prefix: string;
    title: string;
    domain: string;
  };
}

/**
 * Extends ToolResult to include sources for web search.
 */
export interface DuckDuckGoWebSearchToolResult extends ToolResult {
  sources?: DuckDuckGoSearchResult[];
}

/**
 * A tool to perform web searches using DuckDuckGo as a free alternative.
 * This tool is designed as a fallback when other search services are not available.
 */
export class DuckDuckGoWebSearchTool extends BaseTool<
  DuckDuckGoWebSearchToolParams,
  DuckDuckGoWebSearchToolResult
> {
  static readonly Name: string = 'duckduckgo_web_search';
  private lastRequestTime: number = 0;
  private readonly minRequestInterval: number = 1000; // 1 second between requests

  constructor(private readonly config: Config) {
    super(
      DuckDuckGoWebSearchTool.Name,
      'DuckDuckGo Search',
      'Performs a web search using DuckDuckGo search engine and returns the results. This is a free search service with rate limiting. Use sparingly to avoid being blocked.',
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
  }

  /**
   * Validates the parameters for the DuckDuckGoWebSearchTool.
   * @param params The parameters to validate
   * @returns An error message string if validation fails, null if valid
   */
  validateParams(params: DuckDuckGoWebSearchToolParams): string | null {
    const errors = SchemaValidator.validate(this.schema.parameters, params);
    if (errors) {
      return errors;
    }

    if (!params.query || params.query.trim() === '') {
      return "The 'query' parameter cannot be empty.";
    }

    return null;
  }

  getDescription(params: DuckDuckGoWebSearchToolParams): string {
    return `Searching DuckDuckGo for: "${params.query}"`;
  }

  /**
   * Rate limiting to avoid being blocked by DuckDuckGo
   */
  private async enforceRateLimit(): Promise<void> {
    const now = Date.now();
    const timeSinceLastRequest = now - this.lastRequestTime;

    if (timeSinceLastRequest < this.minRequestInterval) {
      const waitTime = this.minRequestInterval - timeSinceLastRequest;
      await new Promise((resolve) => setTimeout(resolve, waitTime));
    }

    this.lastRequestTime = Date.now();
  }

  async execute(
    params: DuckDuckGoWebSearchToolParams,
    signal: AbortSignal,
  ): Promise<DuckDuckGoWebSearchToolResult> {
    const validationError = this.validateToolParams(params);
    if (validationError) {
      return {
        llmContent: `Error: Invalid parameters provided. Reason: ${validationError}`,
        returnDisplay: validationError,
      };
    }

    try {
      // Enforce rate limiting
      await this.enforceRateLimit();

      // Dynamic import to avoid issues with ESM/CommonJS
      const { search, SafeSearchType } = await import('duck-duck-scrape');

      // Perform the search with safe search enabled
      const searchResults = await search(params.query, {
        safeSearch: SafeSearchType.MODERATE,
        region: 'us-en',
        offset: 0,
        vqd: undefined, // Let the library handle VQD
      });

      if (
        searchResults.noResults ||
        !searchResults.results ||
        searchResults.results.length === 0
      ) {
        return {
          llmContent: `No search results found for query: "${params.query}"`,
          returnDisplay: 'No search results found.',
          sources: [],
        };
      }

      // Format results for display
      let responseText = `Search results for "${params.query}":\n\n`;
      const sourceListFormatted: string[] = [];
      const formattedResults: DuckDuckGoSearchResult[] = [];

      searchResults.results
        .slice(0, 5)
        .forEach((result: any, index: number) => {
          const title = result.title || 'Untitled';
          const url = result.url || 'No URL';
          const description = result.description || 'No description available';

          responseText += `${index + 1}. **${title}**\n`;
          responseText += `   ${description}\n`;
          responseText += `   Source: ${url}\n\n`;

          sourceListFormatted.push(`[${index + 1}] ${title} (${url})`);

          formattedResults.push({
            title,
            url,
            description,
            hostname: result.hostname,
            icon: result.icon,
            bang: result.bang,
          });
        });

      if (sourceListFormatted.length > 0) {
        responseText += '\nSources:\n' + sourceListFormatted.join('\n');
      }

      // Add user guidance notice
      responseText +=
        '\n\n*Note: This search uses DuckDuckGo (free service with rate limiting). For better performance and reliability:*\n';
      responseText +=
        '*- Use DAIR authentication for enhanced search capabilities*\n';
      responseText +=
        '*- Or use Google/Gemini authentication for Google Search integration*';

      return {
        llmContent: responseText,
        returnDisplay: `Found ${formattedResults.length} search results for "${params.query}".`,
        sources: formattedResults,
      };
    } catch (error: unknown) {
      const errorMessage = getErrorMessage(error);

      // Handle specific DuckDuckGo errors
      if (
        errorMessage.includes('VQD') ||
        errorMessage.includes('rate limit') ||
        errorMessage.includes('blocked')
      ) {
        return {
          llmContent: `DuckDuckGo search temporarily unavailable due to rate limiting. Please try again later or use a different search method.`,
          returnDisplay: `DuckDuckGo search rate limited. Please try again later.`,
        };
      }

      const fullErrorMessage = `Error during DuckDuckGo web search for query "${params.query}": ${errorMessage}`;
      console.error(fullErrorMessage, error);
      return {
        llmContent: `Error: ${fullErrorMessage}`,
        returnDisplay: `Error performing DuckDuckGo web search.`,
      };
    }
  }
}
