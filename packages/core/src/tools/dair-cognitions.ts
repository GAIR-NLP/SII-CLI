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
 * Parameters for the DAIRCognitionsTool.
 */
export interface DAIRCognitionsToolParams {
  /**
   * The action to perform: 'list' for getting cognitions list, 'detail' for getting specific cognition details.
   */
  action: 'list' | 'detail';

  /**
   * Search keyword for filtering cognitions (only for 'list' action).
   */
  search?: string;

  /**
   * Number of records to skip for pagination (only for 'list' action, default: 0).
   */
  skip?: number;

  /**
   * Number of results to return (only for 'list' action, default: 20, max: 100).
   */
  limit?: number;

  /**
   * Time filter: 'day', 'week', 'month', 'all' (only for 'list' action, default: 'day').
   */
  time_filter?: 'day' | 'week' | 'month' | 'all';

  /**
   * Sort method: 'latest', 'hot', 'most_liked' (only for 'list' action, default: 'latest').
   */
  sort?: 'latest' | 'hot' | 'most_liked';

  /**
   * Topics to filter by (only for 'list' action).
   */
  topics?: string[];

  /**
   * Source filter (only for 'list' action, default: 'all').
   */
  source_filter?: string;

  /**
   * Author filter (only for 'list' action).
   */
  author_filter?: string;

  /**
   * Cognition ID for getting details (only for 'detail' action).
   */
  cognition_id?: string;
}

/**
 * Cognition item from DAIR backend.
 */
interface DAIRCognition {
  id: string;
  abstract_zh?: string;
  abstract_en?: string;
  question_zh?: string;
  question_en?: string;
  answer_zh?: string;
  answer_en?: string;
  source?: string;
  author_name?: string;
  likes: number;
  neutral: number;
  dislikes: number;
  created_at: string;
  raw_at?: string;
  primary_topic?: string;
  related_topics?: string[];
  user_vote?: string;
}

/**
 * Response from DAIR cognitions list API.
 */
interface DAIRCognitionsListResponse {
  items: DAIRCognition[];
  total: number;
  page: number;
  size: number;
  pages: number;
}

/**
 * A tool to access cognitions using DAIR backend cognitions API.
 */
export class DAIRCognitionsTool extends BaseTool<
  DAIRCognitionsToolParams,
  ToolResult
> {
  static readonly Name: string = 'dair_cognitions';
  private dairBaseUrl: string;
  private dairToken: string | null = null;

  constructor(private readonly config: Config) {
    super(
      DAIRCognitionsTool.Name,
      'DAIRCognitions',
      'Access and search cognitions from DAIR backend. Can list cognitions with various filters or get detailed information about specific cognitions. Only available when authenticated with DAIR.',
      Icon.LightBulb,
      {
        type: Type.OBJECT,
        properties: {
          action: {
            type: Type.STRING,
            description:
              'The action to perform: "list" for getting cognitions list, "detail" for getting specific cognition details.',
            enum: ['list', 'detail'],
          },
          search: {
            type: Type.STRING,
            description:
              'Search keyword for filtering cognitions (only for "list" action).',
          },
          skip: {
            type: Type.NUMBER,
            description:
              'Number of records to skip for pagination (only for "list" action, default: 0).',
          },
          limit: {
            type: Type.NUMBER,
            description:
              'Number of results to return (only for "list" action, default: 20, max: 100).',
          },
          time_filter: {
            type: Type.STRING,
            description:
              'Time filter: "day", "week", "month", "all" (only for "list" action, default: "day").',
            enum: ['day', 'week', 'month', 'all'],
          },
          sort: {
            type: Type.STRING,
            description:
              'Sort method: "latest", "hot", "most_liked" (only for "list" action, default: "latest").',
            enum: ['latest', 'hot', 'most_liked'],
          },
          topics: {
            type: Type.ARRAY,
            description: 'Topics to filter by (only for "list" action).',
            items: { type: Type.STRING },
          },
          source_filter: {
            type: Type.STRING,
            description:
              'Source filter (only for "list" action, default: "all").',
          },
          author_filter: {
            type: Type.STRING,
            description: 'Author filter (only for "list" action).',
          },
          cognition_id: {
            type: Type.STRING,
            description:
              'Cognition ID for getting details (only for "detail" action).',
          },
        },
        required: ['action'],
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
    console.log(`[DEBUG] DAIR base URL: ${this.dairBaseUrl}`);
    console.log(`[DEBUG] DAIR username: ${username}`);

    // Login to get new token
    const response = await fetch(`${this.dairBaseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`,
    });

    console.log(`[DEBUG] DAIR auth response status: ${response.status}`);

    if (!response.ok) {
      const errorText = await response.text().catch(() => 'No response body');
      console.error(`[DEBUG] DAIR auth error response:`, errorText);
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
   * Validates the parameters for the DAIRCognitionsTool.
   * @param params The parameters to validate
   * @returns An error message string if validation fails, null if valid
   */
  validateToolParams(params: DAIRCognitionsToolParams): string | null {
    const errors = SchemaValidator.validate(this.schema.parameters, params);
    if (errors) {
      return errors;
    }

    if (!params.action) {
      return "The 'action' parameter is required.";
    }

    if (params.action === 'detail' && !params.cognition_id) {
      return "The 'cognition_id' parameter is required when action is 'detail'.";
    }

    if (params.skip && params.skip < 0) {
      return "The 'skip' parameter must be non-negative.";
    }

    if (params.limit && (params.limit < 1 || params.limit > 100)) {
      return "The 'limit' parameter must be between 1 and 100.";
    }

    // Check if we have credentials to acquire token
    const username = process.env.SII_DAIR_USERNAME;
    const password = process.env.SII_DAIR_PASSWORD;

    if (!username || !password) {
      return 'DAIR credentials not found. Please set SII_DAIR_USERNAME and SII_DAIR_PASSWORD environment variables.';
    }

    return null;
  }

  getDescription(params: DAIRCognitionsToolParams): string {
    if (params.action === 'detail') {
      return `Getting cognition details for ID: ${params.cognition_id}`;
    } else {
      const filters = [];
      if (params.search) filters.push(`search: "${params.search}"`);
      if (params.time_filter) filters.push(`time: ${params.time_filter}`);
      if (params.topics?.length)
        filters.push(`topics: ${params.topics.join(', ')}`);

      const filterStr =
        filters.length > 0 ? ` with filters: ${filters.join(', ')}` : '';
      return `Getting cognitions list${filterStr}`;
    }
  }

  async execute(
    params: DAIRCognitionsToolParams,
    signal: AbortSignal,
  ): Promise<ToolResult> {
    const validationError = this.validateToolParams(params);
    if (validationError) {
      return {
        llmContent: `Error: Invalid parameters provided. Reason: ${validationError}`,
        returnDisplay: validationError,
      };
    }

    try {
      if (params.action === 'detail') {
        return await this.getCognitionDetail(params.cognition_id!, signal);
      } else {
        return await this.getCognitionsList(params, signal);
      }
    } catch (error: unknown) {
      const errorMessage = `Error during DAIR cognitions ${params.action}: ${getErrorMessage(error)}`;
      console.error(errorMessage, error);
      return {
        llmContent: `Error: ${errorMessage}`,
        returnDisplay: `Error accessing DAIR cognitions.`,
      };
    }
  }

  /**
   * Get cognitions list using DAIR backend API
   */
  private async getCognitionsList(
    params: DAIRCognitionsToolParams,
    signal: AbortSignal,
  ): Promise<ToolResult> {
    const cognitionsUrl = `${this.dairBaseUrl}/engineer/cognitions`;

    const queryParams: Record<string, any> = {
      skip: params.skip || 0,
      limit: params.limit || 20,
      time_filter: params.time_filter || 'day',
      sort: params.sort || 'latest',
      source_filter: params.source_filter || 'all',
    };

    if (params.search) {
      queryParams.search = params.search;
    }

    if (params.topics && params.topics.length > 0) {
      queryParams.topics = params.topics;
    }

    if (params.author_filter) {
      queryParams.author_filter = params.author_filter;
    }

    // Build query string
    const searchParams = new URLSearchParams();
    Object.entries(queryParams).forEach(([key, value]) => {
      if (Array.isArray(value)) {
        value.forEach((item) => searchParams.append(key, item));
      } else {
        searchParams.append(key, value.toString());
      }
    });

    const fullUrl = `${cognitionsUrl}?${searchParams.toString()}`;
    console.log(`[DEBUG] DAIR Cognitions request URL: ${fullUrl}`);
    console.log(`[DEBUG] DAIR Cognitions query params:`, queryParams);

    const response = await this.makeRequestWithRetry(async () => {
      const token = await this.ensureValidToken();
      console.log(
        `[DEBUG] DAIR Cognitions using token: ${token ? token.substring(0, 20) + '...' : 'null'}`,
      );
      return fetch(fullUrl, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        signal,
      });
    });

    console.log(`[DEBUG] DAIR Cognitions response status: ${response.status}`);

    if (!response.ok) {
      const errorText = await response.text().catch(() => 'No response body');
      console.error(`[DEBUG] DAIR Cognitions error response:`, errorText);
      throw new Error(
        `DAIR cognitions API returned status ${response.status}: ${response.statusText}. Response: ${errorText}`,
      );
    }

    const result: DAIRCognitionsListResponse = await response.json();

    if (!result.items || result.items.length === 0) {
      return {
        llmContent: `No cognitions found with the specified criteria.`,
        returnDisplay: 'No cognitions found.',
      };
    }

    // Format results for display
    let responseText = `Found ${result.total} cognitions (showing ${result.items.length}):\n\n`;

    result.items.forEach((cognition, index) => {
      const title =
        cognition.abstract_zh ||
        cognition.question_zh ||
        cognition.abstract_en ||
        cognition.question_en ||
        'Untitled';
      const author = cognition.author_name || 'Unknown';
      const source = cognition.source || 'Unknown';
      const likes = cognition.likes || 0;
      const topics =
        cognition.related_topics?.join(', ') ||
        cognition.primary_topic ||
        'No topics';

      responseText += `${index + 1}. **${title}**\n`;
      responseText += `   Author: ${author} | Source: ${source} | Likes: ${likes}\n`;
      responseText += `   Topics: ${topics}\n`;
      responseText += `   ID: ${cognition.id}\n`;
      responseText += `   Created: ${cognition.created_at}\n\n`;
    });

    responseText += `\nPagination: Page ${result.page} of ${result.pages} (${result.size} per page)`;

    return {
      llmContent: responseText,
      returnDisplay: `Found ${result.total} cognitions matching the criteria.`,
    };
  }

  /**
   * Get cognition detail using DAIR backend API
   */
  private async getCognitionDetail(
    cognitionId: string,
    signal: AbortSignal,
  ): Promise<ToolResult> {
    const cognitionUrl = `${this.dairBaseUrl}/engineer/cognitions/${cognitionId}`;

    const response = await this.makeRequestWithRetry(async () => {
      const token = await this.ensureValidToken();
      return fetch(cognitionUrl, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        signal,
      });
    });

    if (!response.ok) {
      if (response.status === 404) {
        return {
          llmContent: `Cognition with ID "${cognitionId}" not found.`,
          returnDisplay: 'Cognition not found.',
        };
      }
      throw new Error(
        `DAIR cognitions API returned status ${response.status}: ${response.statusText}`,
      );
    }

    const cognition: DAIRCognition = await response.json();

    // Format detailed cognition information
    let responseText = `**Cognition Details**\n\n`;
    responseText += `**ID:** ${cognition.id}\n\n`;

    if (cognition.abstract_zh) {
      responseText += `**摘要 (中文):** ${cognition.abstract_zh}\n\n`;
    }
    if (cognition.abstract_en) {
      responseText += `**Abstract (English):** ${cognition.abstract_en}\n\n`;
    }

    if (cognition.question_zh) {
      responseText += `**问题 (中文):** ${cognition.question_zh}\n\n`;
    }
    if (cognition.question_en) {
      responseText += `**Question (English):** ${cognition.question_en}\n\n`;
    }

    if (cognition.answer_zh) {
      responseText += `**答案 (中文):** ${cognition.answer_zh}\n\n`;
    }
    if (cognition.answer_en) {
      responseText += `**Answer (English):** ${cognition.answer_en}\n\n`;
    }

    responseText += `**Metadata:**\n`;
    responseText += `- Author: ${cognition.author_name || 'Unknown'}\n`;
    responseText += `- Source: ${cognition.source || 'Unknown'}\n`;
    responseText += `- Created: ${cognition.created_at}\n`;
    if (cognition.raw_at) {
      responseText += `- Raw Date: ${cognition.raw_at}\n`;
    }
    responseText += `- Likes: ${cognition.likes} | Neutral: ${cognition.neutral} | Dislikes: ${cognition.dislikes}\n`;

    if (cognition.primary_topic) {
      responseText += `- Primary Topic: ${cognition.primary_topic}\n`;
    }
    if (cognition.related_topics && cognition.related_topics.length > 0) {
      responseText += `- Related Topics: ${cognition.related_topics.join(', ')}\n`;
    }
    if (cognition.user_vote) {
      responseText += `- User Vote: ${cognition.user_vote}\n`;
    }

    return {
      llmContent: responseText,
      returnDisplay: `Retrieved cognition details for ID: ${cognitionId}`,
    };
  }
}
