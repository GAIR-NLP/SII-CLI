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
   * Natural language query for web search (e.g., "latest artificial intelligence developments").
   * If not provided, web search will be skipped.
   */
  web_query?: string;

  /**
   * Space-separated keywords for cognition search (e.g., "artificial intelligence development trends").
   * If not provided, cognition search will be skipped.
   */
  cognition_query?: string;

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
   * Sort method for cognitions: 'latest', 'hot', 'most_liked' (default: 'hot').
   */
  cognition_sort?: 'latest' | 'hot' | 'most_liked';

  /**
   * Topics to filter cognitions by (e.g., ['AI', 'Technology']).
   */
  cognition_topics?: string[];

  /**
   * Source filter for cognitions (e.g., 'arxiv', 'reddit', 'twitter').
   */
  cognition_source_filter?: string;

  /**
   * Author filter for cognitions.
   */
  cognition_author_filter?: string;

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
      'SII Hybrid Search',
      'Performs intelligent hybrid search combining web search and cognitions from DAIR backend. Use separate queries for different sources: natural language for web search, keywords for cognition search. Features advanced relevance scoring, comprehensive filtering options, and intelligent result merging with source diversity.',
      Icon.Globe,
      {
        type: Type.OBJECT,
        properties: {
          web_query: {
            type: Type.STRING,
            description: 'Natural language query for web search (e.g., "latest artificial intelligence developments"). Use descriptive, conversational language. If not provided, web search will be skipped.',
          },
          cognition_query: {
            type: Type.STRING,
            description: 'Space-separated keywords for cognition search (e.g., "artificial intelligence development trends"). Use specific keywords separated by spaces. If not provided, cognition search will be skipped.',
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
          cognition_sort: {
            type: Type.STRING,
            description: 'Sort method for cognitions: "latest", "hot", "most_liked" (default: "hot").',
            enum: ['latest', 'hot', 'most_liked'],
          },
          cognition_topics: {
            type: Type.ARRAY,
            description: 'Topics to filter cognitions by (e.g., ["AI", "Technology"]).',
            items: { type: Type.STRING },
          },
          cognition_source_filter: {
            type: Type.STRING,
            description: 'Source filter for cognitions (e.g., "arxiv", "reddit", "twitter").',
          },
          cognition_author_filter: {
            type: Type.STRING,
            description: 'Author filter for cognitions.',
          },
          result_limit: {
            type: Type.NUMBER,
            description: 'Maximum number of final merged results to return (default: 15, max: 30).',
          },
        },
        required: [],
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

    // Check that at least one query is provided
    if ((!params.web_query || params.web_query.trim() === '') &&
        (!params.cognition_query || params.cognition_query.trim() === '')) {
      return "At least one of 'web_query' or 'cognition_query' must be provided and non-empty.";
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

    // Validate cognition-specific parameters
    if (params.cognition_topics && params.cognition_topics.length > 10) {
      return "The 'cognition_topics' parameter cannot have more than 10 topics.";
    }

    if (params.cognition_source_filter && params.cognition_source_filter.trim() === '') {
      return "The 'cognition_source_filter' parameter cannot be empty if provided.";
    }

    if (params.cognition_author_filter && params.cognition_author_filter.trim() === '') {
      return "The 'cognition_author_filter' parameter cannot be empty if provided.";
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
    const queries = [];

    if (params.web_query && params.web_query.trim()) {
      sources.push('web');
      queries.push(`web: "${params.web_query}"`);
    }
    if (params.cognition_query && params.cognition_query.trim()) {
      sources.push('cognitions');
      queries.push(`cognitions: "${params.cognition_query}"`);
    }

    let description = `Performing hybrid search across ${sources.join(' and ')}`;
    if (queries.length > 0) {
      description += ` (${queries.join(', ')})`;
    }

    // Add filter information if provided
    const filters = [];
    if (params.cognition_time_filter && params.cognition_time_filter !== 'all') {
      filters.push(`time: ${params.cognition_time_filter}`);
    }
    if (params.cognition_topics && params.cognition_topics.length > 0) {
      filters.push(`topics: ${params.cognition_topics.join(', ')}`);
    }
    if (params.cognition_source_filter) {
      filters.push(`source: ${params.cognition_source_filter}`);
    }
    if (params.cognition_author_filter) {
      filters.push(`author: ${params.cognition_author_filter}`);
    }

    if (filters.length > 0) {
      description += ` [filters: ${filters.join(', ')}]`;
    }

    return description;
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
      // Determine which searches to perform based on provided queries
      const includeWeb = !!(params.web_query && params.web_query.trim());
      const includeCognitions = !!(params.cognition_query && params.cognition_query.trim());
      const maxWebResults = params.max_web_results || 5;
      const maxCognitionResults = params.max_cognition_results || 10;
      const resultLimit = params.result_limit || 15;

      console.log(`🔍 Starting hybrid search`);
      console.log(`📊 Search configuration: web=${includeWeb}(${maxWebResults}), cognitions=${includeCognitions}(${maxCognitionResults}), limit=${resultLimit}`);
      if (includeWeb) {
        console.log(`   Web query: "${params.web_query}"`);
      }
      if (includeCognitions) {
        console.log(`   Cognition query: "${params.cognition_query}"`);
      }

      // Perform parallel searches with timeout
      const searchPromises: Promise<any>[] = [];
      const SEARCH_TIMEOUT = 30000; // 30 seconds timeout

      if (includeWeb) {
        searchPromises.push(
          this.withTimeout(
            this.performWebSearch(params.web_query!, maxWebResults, signal),
            SEARCH_TIMEOUT,
            'Web search'
          )
        );
      }

      if (includeCognitions) {
        searchPromises.push(
          this.withTimeout(
            this.performCognitionSearch(
              params.cognition_query!,
              maxCognitionResults,
              params.cognition_time_filter || 'all',
              params.cognition_sort || 'hot',
              signal,
              params.cognition_topics,
              params.cognition_source_filter,
              params.cognition_author_filter
            ),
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
      const originalQuery = params.web_query || params.cognition_query || '';
      const mergedResults = this.mergeAndRankResults(webResults, cognitionResults, originalQuery, resultLimit);

      const searchTime = Date.now() - startTime;
      const stats = {
        webResults: webResults.length,
        cognitionResults: cognitionResults.length,
        totalMerged: mergedResults.length,
        searchTime,
      };

      console.log(`✅ Hybrid search completed in ${searchTime}ms: ${stats.webResults} web + ${stats.cognitionResults} cognitions = ${stats.totalMerged} merged results`);

      if (mergedResults.length === 0) {
        const queryDescription = includeWeb && includeCognitions
          ? `web: "${params.web_query}", cognitions: "${params.cognition_query}"`
          : includeWeb
            ? `web: "${params.web_query}"`
            : `cognitions: "${params.cognition_query}"`;

        return {
          llmContent: `No results found for queries: ${queryDescription}`,
          returnDisplay: 'No search results found.',
          sources: [],
          searchStats: stats,
        };
      }

      // Format results for display
      const responseText = this.formatResults(originalQuery, mergedResults, stats);

      const queryDescription = includeWeb && includeCognitions
        ? `web and cognition searches`
        : includeWeb
          ? `web search`
          : `cognition search`;

      return {
        llmContent: responseText,
        returnDisplay: `Found ${mergedResults.length} hybrid search results from ${queryDescription}.`,
        sources: mergedResults,
        searchStats: stats,
      };
    } catch (error: unknown) {
      const queryDescription = params.web_query || params.cognition_query || 'unknown';
      const errorMessage = `Error during hybrid search for query "${queryDescription}": ${getErrorMessage(error)}`;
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
          // preserve original source position so we can reuse it during final ranking
          sourcePosition: index,
          // preserve original url and a canonicalized form for deduplication
          originalUrl: result.url,
          originalUrlCanonical: result.url ? this.canonicalizeUrl(result.url) : undefined,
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
    sort: string,
    signal: AbortSignal,
    topics?: string[],
    sourceFilter?: string,
    authorFilter?: string,
  ): Promise<HybridSearchResult[]> {
    try {
      const cognitionParams: any = {
        action: 'list' as const,
        search: query,
        limit: maxResults,
        time_filter: timeFilter as any,
        sort: sort as any,
      };

      // Add optional filters if provided
      if (topics && topics.length > 0) {
        cognitionParams.topics = topics;
      }
      if (sourceFilter) {
        cognitionParams.source_filter = sourceFilter;
      }
      if (authorFilter) {
        cognitionParams.author_filter = authorFilter;
      }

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
          // preserve original source position and original cognition id for dedupe
          sourcePosition: index,
          originalId: cognition.id,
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
    let score = 0.9; // Base score for web results

    // Position penalty (earlier results are more relevant)
    score -= position * 0.05;

    // Title relevance boost with term frequency
    if (result.title) {
      const titleRelevance = this.calculateTextRelevance(result.title, query);
      score += titleRelevance * 0.4;
    }

    // Content relevance boost
    if (result.snippet || result.content) {
      const content = result.snippet || result.content;
      const contentRelevance = this.calculateTextRelevance(content, query);
      score += contentRelevance * 0.3;
    }

    // URL quality boost (prefer certain domains)
    if (result.url) {
      const urlScore = this.calculateUrlQuality(result.url);
      score += urlScore * 0.1;
    }

    // Ensure score is between 0 and 1
    return Math.max(0, Math.min(1, score));
  }

  /**
   * Calculate relevance score for cognition results.
   */
  private calculateCognitionRelevanceScore(cognition: any, query: string, position: number): number {
    let score = 0.85; // Base score for cognitions

    // Position penalty
    score -= position * 0.03;

    // Title relevance boost with better text analysis
    if (cognition.title) {
      const titleRelevance = this.calculateTextRelevance(cognition.title, query);
      score += titleRelevance * 0.5;
    }

    // Content relevance boost
    if (cognition.content && cognition.content !== cognition.title) {
      const contentRelevance = this.calculateTextRelevance(cognition.content, query);
      score += contentRelevance * 0.3;
    }

    // Social signals boost
    if (cognition.likes && cognition.likes > 0) {
      // Logarithmic scaling for likes to prevent dominance
      const likesScore = Math.log(cognition.likes + 1) / Math.log(100); // Normalize to 0-1 range
      score += Math.min(0.15, likesScore);
    }

    // Topic relevance boost with better matching
    if (cognition.topics && cognition.topics.length > 0) {
      let topicRelevance = 0;
      for (const topic of cognition.topics) {
        const relevance = this.calculateTextRelevance(topic, query);
        topicRelevance = Math.max(topicRelevance, relevance);
      }
      score += topicRelevance * 0.2;
    }

    // Author reputation boost (if available)
    if (cognition.author && cognition.author !== 'Unknown') {
      score += 0.05; // Small boost for known authors
    }

    // Recency boost (if created_at is available)
    if (cognition.created_at) {
      const recencyScore = this.calculateRecencyScore(cognition.created_at);
      score += recencyScore * 0.1;
    }

    return Math.max(0, Math.min(1, score));
  }

  /**
   * Calculate recency score based on creation date.
   */
  private calculateRecencyScore(createdAt: string): number {
    try {
      const createdDate = new Date(createdAt);
      const now = new Date();
      const daysDiff = (now.getTime() - createdDate.getTime()) / (1000 * 60 * 60 * 24);

      // Exponential decay: newer content gets higher scores
      if (daysDiff <= 1) return 1.0;
      if (daysDiff <= 7) return 0.8;
      if (daysDiff <= 30) return 0.6;
      if (daysDiff <= 90) return 0.4;
      if (daysDiff <= 365) return 0.2;
      return 0.1;
    } catch {
      return 0.5; // Default score if date parsing fails
    }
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
   * Calculate text relevance based on term frequency and coverage.
   */
  private calculateTextRelevance(text: string, query: string): number {
    if (!text || !query) return 0;

    const queryTerms = query.toLowerCase().split(/\s+/).filter(term => term.length > 2);
    const textLower = text.toLowerCase();

    if (queryTerms.length === 0) return 0;

    let matchedTerms = 0;
    let totalMatches = 0;

    for (const term of queryTerms) {
      const matches = (textLower.match(new RegExp(term, 'g')) || []).length;
      if (matches > 0) {
        matchedTerms++;
        totalMatches += matches;
      }
    }

    // Calculate coverage (percentage of query terms found)
    const coverage = matchedTerms / queryTerms.length;

    // Calculate frequency score (normalized by text length)
    const frequency = Math.min(1, totalMatches / Math.max(1, text.length / 100));

    // Combine coverage and frequency
    return (coverage * 0.7) + (frequency * 0.3);
  }

  /**
   * Calculate URL quality score based on domain reputation.
   */
  private calculateUrlQuality(url: string): number {
    try {
      const domain = new URL(url).hostname.toLowerCase();

      // High-quality domains
      const highQualityDomains = [
        'wikipedia.org', 'github.com', 'stackoverflow.com', 'arxiv.org',
        'nature.com', 'science.org', 'ieee.org', 'acm.org', 'mit.edu',
        'stanford.edu', 'harvard.edu', 'cambridge.org', 'springer.com'
      ];

      // Medium-quality domains
      const mediumQualityDomains = [
        'medium.com', 'dev.to', 'techcrunch.com', 'wired.com', 'arstechnica.com',
        'reuters.com', 'bbc.com', 'cnn.com', 'nytimes.com'
      ];

      if (highQualityDomains.some(d => domain.includes(d))) {
        return 1.0;
      }

      if (mediumQualityDomains.some(d => domain.includes(d))) {
        return 0.7;
      }

      // Educational domains
      if (domain.endsWith('.edu') || domain.endsWith('.ac.uk')) {
        return 0.8;
      }

      // Government domains
      if (domain.endsWith('.gov')) {
        return 0.6;
      }

      return 0.3; // Default score for other domains
    } catch {
      return 0.3;
    }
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

    // Remove duplicates preferring canonical URL / original ID when available
    const uniqueResults = this.removeDuplicates(allResults);

    // Re-calculate relevance scores considering the original query
    uniqueResults.forEach(result => {
      // Use preserved sourcePosition if available to keep original ranking signal
      const pos = (result.metadata && (result.metadata as any).sourcePosition) || 0;
      if (result.source === 'web') {
        result.relevanceScore = this.calculateWebRelevanceScore(result, query, pos);
      } else {
        result.relevanceScore = this.calculateCognitionRelevanceScore(result, query, pos);
      }
    });

    // Sort by relevance score (descending) with source diversity
    uniqueResults.sort((a, b) => {
      // Primary sort by relevance score
      const scoreDiff = b.relevanceScore - a.relevanceScore;
      if (Math.abs(scoreDiff) > 0.1) {
        return scoreDiff;
      }

      // Secondary sort: prefer diversity (alternate between sources)
      if (a.source !== b.source) {
        return a.source === 'web' ? -1 : 1; // Slightly prefer web results for ties
      }

      return scoreDiff;
    });

    // Apply final limit
    return uniqueResults.slice(0, limit);
  }

  /**
   * Remove duplicate results based on title similarity.
   */
  private removeDuplicates(results: HybridSearchResult[]): HybridSearchResult[] {
    const unique: HybridSearchResult[] = [];

    // We'll track seen canonical urls and seen original ids first
    const seenCanonicalUrls = new Set<string>();
    const seenOriginalIds = new Set<string>();
    const seenTitles = new Set<string>();

    for (const result of results) {
      // Prefer canonical url dedupe
      const meta: any = result.metadata || {};

      if (meta.originalUrlCanonical) {
        if (seenCanonicalUrls.has(meta.originalUrlCanonical)) {
          continue;
        }
      }

      if (meta.originalId) {
        if (seenOriginalIds.has(meta.originalId)) {
          continue;
        }
      }

      const normalizedTitle = result.title.toLowerCase().trim();

      // Exact title match
      if (seenTitles.has(normalizedTitle)) {
        continue;
      }

      // Fallback: title similarity
      let isDuplicate = false;
      for (const existingTitle of seenTitles) {
        if (this.areTitlesSimilar(normalizedTitle, existingTitle)) {
          isDuplicate = true;
          break;
        }
      }

      if (!isDuplicate) {
        unique.push(result);
        // record seen signatures
        if (meta.originalUrlCanonical) seenCanonicalUrls.add(meta.originalUrlCanonical);
        if (meta.originalId) seenOriginalIds.add(meta.originalId);
        seenTitles.add(normalizedTitle);
      }
    }

    return unique;
  }

  /**
   * Return a simple canonicalized URL string for deduplication (strip protocol, www, trailing slash, query params ordering)
   */
  private canonicalizeUrl(raw: string): string {
    try {
      const u = new URL(raw);
      const host = u.hostname.replace(/^www\./, '').toLowerCase();
      // Keep pathname, remove trailing slash
      let path = u.pathname.replace(/\/$/, '').toLowerCase();
      // Sort query params deterministically
      const params = Array.from(u.searchParams.entries()).sort();
      const query = params.map(([k, v]) => `${k}=${v}`).join('&');
      return `${host}${path ? '/' + path : ''}${query ? '?' + query : ''}`;
    } catch {
      return raw.toLowerCase();
    }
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

    return similarity > 0.8; // 80% similarity threshold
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
    optimizations: string[];
  } {
    return {
      name: 'DAIR Hybrid Search',
      description: 'Advanced search combining web search and cognition knowledge base with intelligent query optimization',
      capabilities: [
        'Parallel web and cognition search',
        'Intelligent query optimization for different sources',
        'Advanced relevance-based ranking',
        'Configurable result limits and filters',
        'Real-time search statistics',
        'Source diversity in results',
        'Duplicate detection and removal',
      ],
      optimizations: [
        'Automatic keyword extraction for cognition search',
        'Natural language preservation for web search',
        'Multi-factor relevance scoring',
        'Social signals integration',
        'Recency-based scoring',
        'Domain quality assessment',
        'Topic and source filtering',
      ],
    };
  }
}
