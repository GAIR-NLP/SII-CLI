/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Type } from '@google/genai';
import { Config } from '../config/config.js';
import { getErrorMessage } from '../utils/errors.js';
import { SchemaValidator } from '../utils/schemaValidator.js';
import { DAIRCognitionsTool } from './dair-cognitions.js';
import { DAIRWebSearchTool, DAIRWebSearchToolResult } from './dair-web-search.js';
import { BaseTool, Icon, ToolResult } from './tools.js';

/**
 * Parameters for the DAIRHybridSearchTool.
 */
export interface DAIRHybridSearchToolParams {
  /**
   * The search query.
   */
  query: string;

  /**
   * Maximum number of web search results to fetch (default: 5).
   */
  max_web_results?: number;

  /**
   * Maximum number of cognition results to fetch (default: 10).
   */
  max_cognition_results?: number;

  /**
   * Time filter for cognitions: 'day', 'week', 'month', 'all' (default: 'all').
   */
  cognition_time_filter?: 'day' | 'week' | 'month' | 'all';

  /**
   * Whether to include web search results (default: true).
   */
  include_web?: boolean;

  /**
   * Whether to include cognition search results (default: true).
   */
  include_cognitions?: boolean;

  /**
   * Maximum number of final merged results to return (default: 15).
   */
  result_limit?: number;
}

/**
 * Unified search result that can represent both web and cognition results.
 */
export interface HybridSearchResult {
  id: string;
  title: string;
  content: string;
  url?: string;
  source: 'web' | 'cognition';
  relevanceScore: number;
  metadata: {
    author?: string;
    created_at?: string;
    likes?: number;
    topics?: string[];
    snippet?: string;
  };
}

/**
 * Extended ToolResult for hybrid search with sources.
 */
export interface DAIRHybridSearchToolResult extends ToolResult {
  sources?: HybridSearchResult[];
  searchStats?: {
    webResults: number;
    cognitionResults: number;
    totalMerged: number;
    searchTime: number;
  };
}

/**
 * A tool that performs hybrid search combining web search and cognitions from DAIR backend.
 */
export class DAIRHybridSearchTool extends BaseTool<
  DAIRHybridSearchToolParams,
  DAIRHybridSearchToolResult
> {
  static readonly Name: string = 'dair_hybrid_search';
  private webSearchTool: DAIRWebSearchTool;
  private cognitionsTool: DAIRCognitionsTool;

  constructor(private readonly config: Config) {
    super(
      DAIRHybridSearchTool.Name,
      'DAIRHybridSearch',
      'Performs hybrid search combining web search and cognitions from DAIR backend. This tool searches both the internet and the cognition knowledge base simultaneously, then merges and ranks the results by relevance.',
      Icon.Globe,
      {
        type: Type.OBJECT,
        properties: {
          query: {
            type: Type.STRING,
            description: 'The search query to find information from both web and cognitions.',
          },
          max_web_results: {
            type: Type.NUMBER,
            description: 'Maximum number of web search results to fetch (default: 5, max: 10).',
          },
          max_cognition_results: {
            type: Type.NUMBER,
            description: 'Maximum number of cognition results to fetch (default: 10, max: 20).',
          },
          cognition_time_filter: {
            type: Type.STRING,
            description: 'Time filter for cognitions: "day", "week", "month", "all" (default: "all").',
            enum: ['day', 'week', 'month', 'all'],
          },
          include_web: {
            type: Type.BOOLEAN,
            description: 'Whether to include web search results (default: true).',
          },
          include_cognitions: {
            type: Type.BOOLEAN,
            description: 'Whether to include cognition search results (default: true).',
          },
          result_limit: {
            type: Type.NUMBER,
            description: 'Maximum number of final merged results to return (default: 15, max: 30).',
          },
        },
        required: ['query'],
      },
    );

    // Initialize the underlying search tools
    this.webSearchTool = new DAIRWebSearchTool(config);
    this.cognitionsTool = new DAIRCognitionsTool(config);
  }

  /**
   * Validates the parameters for the DAIRHybridSearchTool.
   */
  validateToolParams(params: DAIRHybridSearchToolParams): string | null {
    const errors = SchemaValidator.validate(this.schema.parameters, params);
    if (errors) {
      return errors;
    }

    if (!params.query || params.query.trim() === '') {
      return "The 'query' parameter cannot be empty.";
    }

    if (params.max_web_results && (params.max_web_results < 1 || params.max_web_results > 10)) {
      return "The 'max_web_results' parameter must be between 1 and 10.";
    }

    if (params.max_cognition_results && (params.max_cognition_results < 1 || params.max_cognition_results > 20)) {
      return "The 'max_cognition_results' parameter must be between 1 and 20.";
    }

    if (params.result_limit && (params.result_limit < 1 || params.result_limit > 30)) {
      return "The 'result_limit' parameter must be between 1 and 30.";
    }

    if (params.include_web === false && params.include_cognitions === false) {
      return "At least one of 'include_web' or 'include_cognitions' must be true.";
    }

    // Check if we have credentials for DAIR authentication
    const username = process.env.SII_DAIR_USERNAME;
    const password = process.env.SII_DAIR_PASSWORD;

    if (!username || !password) {
      return 'DAIR credentials not found. Please set SII_DAIR_USERNAME and SII_DAIR_PASSWORD environment variables.';
    }

    return null;
  }

  getDescription(params: DAIRHybridSearchToolParams): string {
    const sources = [];
    if (params.include_web !== false) sources.push('web');
    if (params.include_cognitions !== false) sources.push('cognitions');
    
    return `Performing hybrid search across ${sources.join(' and ')} for: "${params.query}"`;
  }

  async execute(
    params: DAIRHybridSearchToolParams,
    signal: AbortSignal,
  ): Promise<DAIRHybridSearchToolResult> {
    const validationError = this.validateToolParams(params);
    if (validationError) {
      return {
        llmContent: `Error: Invalid parameters provided. Reason: ${validationError}`,
        returnDisplay: validationError,
      };
    }

    const startTime = Date.now();

    try {
      // Set default values
      const includeWeb = params.include_web !== false;
      const includeCognitions = params.include_cognitions !== false;
      const maxWebResults = params.max_web_results || 5;
      const maxCognitionResults = params.max_cognition_results || 10;
      const resultLimit = params.result_limit || 15;

      console.log(`🔍 Starting hybrid search for: "${params.query}"`);
      console.log(`📊 Search configuration: web=${includeWeb}(${maxWebResults}), cognitions=${includeCognitions}(${maxCognitionResults}), limit=${resultLimit}`);

      // Perform parallel searches with timeout
      const searchPromises: Promise<any>[] = [];
      const SEARCH_TIMEOUT = 30000; // 30 seconds timeout

      if (includeWeb) {
        searchPromises.push(
          this.withTimeout(
            this.performWebSearch(params.query, maxWebResults, signal),
            SEARCH_TIMEOUT,
            'Web search'
          )
        );
      }

      if (includeCognitions) {
        searchPromises.push(
          this.withTimeout(
            this.performCognitionSearch(params.query, maxCognitionResults, params.cognition_time_filter || 'all', signal),
            SEARCH_TIMEOUT,
            'Cognition search'
          )
        );
      }

      const searchResults = await Promise.allSettled(searchPromises);
      
      // Process search results
      let webResults: HybridSearchResult[] = [];
      let cognitionResults: HybridSearchResult[] = [];
      
      let resultIndex = 0;
      if (includeWeb) {
        const webSearchResult = searchResults[resultIndex++];
        if (webSearchResult.status === 'fulfilled') {
          webResults = webSearchResult.value;
        } else {
          console.warn('Web search failed:', webSearchResult.reason);
        }
      }
      
      if (includeCognitions) {
        const cognitionSearchResult = searchResults[resultIndex++];
        if (cognitionSearchResult.status === 'fulfilled') {
          cognitionResults = cognitionSearchResult.value;
        } else {
          console.warn('Cognition search failed:', cognitionSearchResult.reason);
        }
      }

      // Merge and rank results
      const mergedResults = this.mergeAndRankResults(webResults, cognitionResults, params.query, resultLimit);
      
      const searchTime = Date.now() - startTime;
      const stats = {
        webResults: webResults.length,
        cognitionResults: cognitionResults.length,
        totalMerged: mergedResults.length,
        searchTime,
      };

      console.log(`✅ Hybrid search completed in ${searchTime}ms: ${stats.webResults} web + ${stats.cognitionResults} cognitions = ${stats.totalMerged} merged results`);

      if (mergedResults.length === 0) {
        return {
          llmContent: `No results found for query: "${params.query}"`,
          returnDisplay: 'No search results found.',
          sources: [],
          searchStats: stats,
        };
      }

      // Format results for display
      const responseText = this.formatResults(params.query, mergedResults, stats);

      return {
        llmContent: responseText,
        returnDisplay: `Found ${mergedResults.length} hybrid search results for "${params.query}".`,
        sources: mergedResults,
        searchStats: stats,
      };
    } catch (error: unknown) {
      const errorMessage = `Error during hybrid search for query "${params.query}": ${getErrorMessage(error)}`;
      console.error(errorMessage, error);
      return {
        llmContent: `Error: ${errorMessage}`,
        returnDisplay: `Error performing hybrid search.`,
      };
    }
  }

  /**
   * Perform web search and convert results to unified format.
   */
  private async performWebSearch(
    query: string,
    maxResults: number,
    signal: AbortSignal,
  ): Promise<HybridSearchResult[]> {
    try {
      const webSearchParams = { query };
      const webSearchResult = await this.webSearchTool.execute(webSearchParams, signal) as DAIRWebSearchToolResult;

      if (!webSearchResult.sources || webSearchResult.sources.length === 0) {
        return [];
      }

      return webSearchResult.sources.slice(0, maxResults).map((result, index) => ({
        id: `web_${index}_${Date.now()}`,
        title: result.title || 'Untitled',
        content: result.snippet || result.content || 'No content available',
        url: result.url,
        source: 'web' as const,
        relevanceScore: this.calculateWebRelevanceScore(result, query, index),
        metadata: {
          snippet: result.snippet,
        },
      }));
    } catch (error) {
      console.error('Web search failed:', error);
      throw new Error(`Web search failed: ${getErrorMessage(error)}`);
    }
  }

  /**
   * Perform cognition search and convert results to unified format.
   */
  private async performCognitionSearch(
    query: string,
    maxResults: number,
    timeFilter: string,
    signal: AbortSignal,
  ): Promise<HybridSearchResult[]> {
    try {
      const cognitionParams = {
        action: 'list' as const,
        search: query,
        limit: maxResults,
        time_filter: timeFilter as any,
        sort: 'hot' as const, // Use 'hot' for better relevance
      };

      const cognitionResult = await this.cognitionsTool.execute(cognitionParams, signal);

      // Parse cognition results from the llmContent
      const llmContentStr = typeof cognitionResult.llmContent === 'string'
        ? cognitionResult.llmContent
        : JSON.stringify(cognitionResult.llmContent);
      const cognitions = this.parseCognitionResults(llmContentStr);

      return cognitions.map((cognition, index) => ({
        id: `cognition_${cognition.id || index}_${Date.now()}`,
        title: cognition.title,
        content: cognition.content,
        source: 'cognition' as const,
        relevanceScore: this.calculateCognitionRelevanceScore(cognition, query, index),
        metadata: {
          author: cognition.author,
          created_at: cognition.created_at,
          likes: cognition.likes,
          topics: cognition.topics,
        },
      }));
    } catch (error) {
      console.error('Cognition search failed:', error);
      throw new Error(`Cognition search failed: ${getErrorMessage(error)}`);
    }
  }

  /**
   * Parse cognition results from the formatted text response.
   */
  private parseCognitionResults(llmContent: string): Array<{
    id?: string;
    title: string;
    content: string;
    author?: string;
    created_at?: string;
    likes?: number;
    topics?: string[];
  }> {
    const results: Array<any> = [];

    if (!llmContent || llmContent.includes('No cognitions found')) {
      return results;
    }

    // Split by numbered entries (1., 2., etc.)
    const entries = llmContent.split(/\n\d+\.\s+\*\*/).slice(1);

    for (const entry of entries) {
      try {
        const lines = entry.split('\n').filter(line => line.trim());
        if (lines.length === 0) continue;

        // Extract title (first line, remove ** markers)
        const title = lines[0].replace(/\*\*/g, '').trim();

        // Extract metadata from subsequent lines
        let author = 'Unknown';
        let likes = 0;
        let topics: string[] = [];
        let id = '';
        let created_at = '';

        for (const line of lines.slice(1)) {
          const trimmed = line.trim();
          if (trimmed.startsWith('Author:')) {
            const match = trimmed.match(/Author:\s*([^|]+)/);
            if (match) author = match[1].trim();
          } else if (trimmed.includes('Likes:')) {
            const match = trimmed.match(/Likes:\s*(\d+)/);
            if (match) likes = parseInt(match[1], 10);
          } else if (trimmed.startsWith('Topics:')) {
            const match = trimmed.match(/Topics:\s*(.+)/);
            if (match) topics = match[1].split(',').map(t => t.trim());
          } else if (trimmed.startsWith('ID:')) {
            const match = trimmed.match(/ID:\s*(.+)/);
            if (match) id = match[1].trim();
          } else if (trimmed.startsWith('Created:')) {
            const match = trimmed.match(/Created:\s*(.+)/);
            if (match) created_at = match[1].trim();
          }
        }

        results.push({
          id,
          title,
          content: title, // Use title as content for now
          author,
          created_at,
          likes,
          topics,
        });
      } catch (error) {
        console.warn('Failed to parse cognition entry:', error);
      }
    }

    return results;
  }

  /**
   * Calculate relevance score for web search results.
   */
  private calculateWebRelevanceScore(result: any, query: string, position: number): number {
    let score = 1.0;

    // Position penalty (earlier results are more relevant)
    score -= position * 0.1;

    // Title relevance boost
    if (result.title && this.containsQueryTerms(result.title, query)) {
      score += 0.3;
    }

    // Content relevance boost
    if (result.snippet && this.containsQueryTerms(result.snippet, query)) {
      score += 0.2;
    }

    // Ensure score is between 0 and 1
    return Math.max(0, Math.min(1, score));
  }

  /**
   * Calculate relevance score for cognition results.
   */
  private calculateCognitionRelevanceScore(cognition: any, query: string, position: number): number {
    let score = 0.8; // Base score for cognitions (slightly lower than web)

    // Position penalty
    score -= position * 0.05;

    // Title relevance boost
    if (cognition.title && this.containsQueryTerms(cognition.title, query)) {
      score += 0.4;
    }

    // Likes boost (normalized)
    if (cognition.likes && cognition.likes > 0) {
      score += Math.min(0.2, cognition.likes * 0.01);
    }

    // Topic relevance boost
    if (cognition.topics && cognition.topics.length > 0) {
      const topicRelevance = cognition.topics.some((topic: string) =>
        this.containsQueryTerms(topic, query)
      );
      if (topicRelevance) {
        score += 0.15;
      }
    }

    return Math.max(0, Math.min(1, score));
  }

  /**
   * Check if text contains query terms (case-insensitive).
   */
  private containsQueryTerms(text: string, query: string): boolean {
    const queryTerms = query.toLowerCase().split(/\s+/).filter(term => term.length > 2);
    const textLower = text.toLowerCase();

    return queryTerms.some(term => textLower.includes(term));
  }

  /**
   * Merge and rank results from both sources.
   */
  private mergeAndRankResults(
    webResults: HybridSearchResult[],
    cognitionResults: HybridSearchResult[],
    query: string,
    limit: number,
  ): HybridSearchResult[] {
    // Combine all results
    const allResults = [...webResults, ...cognitionResults];

    // Remove duplicates based on title similarity
    const uniqueResults = this.removeDuplicates(allResults);

    // Sort by relevance score (descending)
    uniqueResults.sort((a, b) => b.relevanceScore - a.relevanceScore);

    // Apply final limit
    return uniqueResults.slice(0, limit);
  }

  /**
   * Remove duplicate results based on title similarity.
   */
  private removeDuplicates(results: HybridSearchResult[]): HybridSearchResult[] {
    const unique: HybridSearchResult[] = [];
    const seenTitles = new Set<string>();

    for (const result of results) {
      const normalizedTitle = result.title.toLowerCase().trim();

      // Check for exact title matches
      if (seenTitles.has(normalizedTitle)) {
        continue;
      }

      // Check for similar titles (simple similarity check)
      let isDuplicate = false;
      for (const existingTitle of seenTitles) {
        if (this.areTitlesSimilar(normalizedTitle, existingTitle)) {
          isDuplicate = true;
          break;
        }
      }

      if (!isDuplicate) {
        unique.push(result);
        seenTitles.add(normalizedTitle);
      }
    }

    return unique;
  }

  /**
   * Check if two titles are similar (simple similarity check).
   */
  private areTitlesSimilar(title1: string, title2: string): boolean {
    // Simple similarity check: if one title contains most words of the other
    const words1 = title1.split(/\s+/).filter(w => w.length > 3);
    const words2 = title2.split(/\s+/).filter(w => w.length > 3);

    if (words1.length === 0 || words2.length === 0) {
      return false;
    }

    const commonWords = words1.filter(word => words2.includes(word));
    const similarity = commonWords.length / Math.min(words1.length, words2.length);

    return similarity > 0.6; // 60% similarity threshold
  }

  /**
   * Format results for display.
   */
  private formatResults(
    query: string,
    results: HybridSearchResult[],
    stats: any,
  ): string {
    let responseText = `Hybrid search results for "${query}":\n\n`;
    responseText += `📊 Search Statistics: ${stats.webResults} web + ${stats.cognitionResults} cognitions = ${stats.totalMerged} merged results (${stats.searchTime}ms)\n\n`;

    results.forEach((result, index) => {
      const sourceIcon = result.source === 'web' ? '🌐' : '🧠';
      const relevancePercent = Math.round(result.relevanceScore * 100);

      responseText += `${index + 1}. ${sourceIcon} **${result.title}** (${relevancePercent}% relevance)\n`;
      responseText += `   ${result.content}\n`;

      if (result.url) {
        responseText += `   🔗 ${result.url}\n`;
      }

      if (result.metadata.author) {
        responseText += `   👤 Author: ${result.metadata.author}`;
        if (result.metadata.likes !== undefined) {
          responseText += ` | 👍 ${result.metadata.likes}`;
        }
        responseText += '\n';
      }

      if (result.metadata.topics && result.metadata.topics.length > 0) {
        responseText += `   🏷️ Topics: ${result.metadata.topics.join(', ')}\n`;
      }

      if (result.metadata.created_at) {
        responseText += `   📅 Created: ${result.metadata.created_at}\n`;
      }

      responseText += '\n';
    });

    // Add source summary
    const webCount = results.filter(r => r.source === 'web').length;
    const cognitionCount = results.filter(r => r.source === 'cognition').length;

    responseText += `\n📈 Result Distribution: ${webCount} web results, ${cognitionCount} cognition results\n`;
    responseText += `⚡ Search completed in ${stats.searchTime}ms`;

    return responseText;
  }

  /**
   * Wrap a promise with timeout functionality.
   */
  private async withTimeout<T>(
    promise: Promise<T>,
    timeoutMs: number,
    operationName: string,
  ): Promise<T> {
    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(() => {
        reject(new Error(`${operationName} timed out after ${timeoutMs}ms`));
      }, timeoutMs);
    });

    return Promise.race([promise, timeoutPromise]);
  }

  /**
   * Get information about the hybrid search tool configuration.
   */
  getHybridSearchInfo(): {
    name: string;
    description: string;
    capabilities: string[];
  } {
    return {
      name: 'DAIR Hybrid Search',
      description: 'Advanced search combining web search and cognition knowledge base',
      capabilities: [
        'Parallel web and cognition search',
        'Relevance-based ranking',
        'Configurable result limits and filters',
        'Real-time search statistics',
      ],
    };
  }
}
