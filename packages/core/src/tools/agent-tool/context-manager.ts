/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Content } from '@google/genai';
import { Config } from '../../config/config.js';

/**
 * Relevance rules for filtering content based on agent type
 */
interface RelevanceRule {
  /** Keywords that indicate relevance for this agent type */
  keywords: string[];
  /** File extensions that are relevant for this agent type */
  fileExtensions: string[];
  /** Tool names that indicate relevant context */
  toolNames: string[];
  /** Minimum relevance score (0-1) to include content */
  minScore: number;
}

/**
 * Context preparation result
 */
interface ContextPreparationResult {
  /** Prepared context content */
  context: Content[];
  /** Metadata about the preparation process */
  metadata: {
    /** Original context size */
    originalSize: number;
    /** Final context size */
    finalSize: number;
    /** Number of items filtered out */
    itemsFiltered: number;
    /** Estimated token count */
    estimatedTokens: number;
    /** Whether content was summarized */
    wasSummarized: boolean;
    /** Timestamp when context was prepared */
    preparedAt: Date;
    /** File paths mentioned in the context */
    filePaths: string[];
    /** Tool names mentioned in the context */
    toolNames: string[];
    /** Relevance scores for filtered content */
    relevanceScores: number[];
  };
}

/**
 * Manages context sharing between main agent and sub-agents
 */
export class ContextManager {
  private readonly relevanceRules: Map<string, RelevanceRule>;
  private readonly maxTokensPerContext: number;
  private readonly tokenEstimateRatio: number = 4; // Rough estimate: 1 token per 4 characters

  constructor(private readonly config: Config) {
    // Use a default value since getMaxTokensPerSubAgent might not exist yet
    this.maxTokensPerContext = 30000;
    this.relevanceRules = this.initializeRelevanceRules();
  }

  /**
   * Prepares context for a sub-agent based on sharing level and agent type
   */
  async prepareContextForSubAgent(
    mainConversation: Content[],
    sharingLevel: 'full' | 'partial' | 'minimal',
    agentType: string
  ): Promise<ContextPreparationResult> {
    switch (sharingLevel) {
      case 'full':
        return this.prepareFullContext(mainConversation);
      case 'partial':
        return this.preparePartialContext(mainConversation, agentType);
      case 'minimal':
        return this.prepareMinimalContext(mainConversation);
      default:
        throw new Error(`Unknown context sharing level: ${sharingLevel}`);
    }
  }

  /**
   * Prepares full context sharing (complete conversation history)
   */
  private async prepareFullContext(conversation: Content[]): Promise<ContextPreparationResult> {
    const estimatedTokens = this.estimateTokenCount(conversation);

    let finalContext = conversation;
    let wasSummarized = false;

    // If context exceeds token limit, summarize older content
    if (estimatedTokens > this.maxTokensPerContext) {
      finalContext = await this.summarizeContent(conversation);
      wasSummarized = true;
    }

    return {
      context: finalContext,
      metadata: this.createContextMetadata(
        conversation,
        finalContext,
        wasSummarized,
        []
      )
    };
  }

  /**
   * Prepares partial context sharing (relevant content only)
   */
  private async preparePartialContext(
    conversation: Content[],
    agentType: string
  ): Promise<ContextPreparationResult> {
    // Extract relevant content based on agent type
    const { relevantContent, relevanceScores } = this.extractRelevantContentWithScores(conversation, agentType);

    let finalContext = relevantContent;
    let wasSummarized = false;

    // Check if we still exceed token limits after filtering
    const estimatedTokens = this.estimateTokenCount(relevantContent);
    if (estimatedTokens > this.maxTokensPerContext) {
      finalContext = await this.summarizeContent(relevantContent);
      wasSummarized = true;
    }

    return {
      context: finalContext,
      metadata: this.createContextMetadata(
        conversation,
        finalContext,
        wasSummarized,
        relevanceScores
      )
    };
  }

  /**
   * Prepares minimal context sharing (task only + essential metadata)
   */
  private async prepareMinimalContext(conversation: Content[]): Promise<ContextPreparationResult> {
    // For minimal context, only include the most recent user message and system context
    const minimalContent: Content[] = [];

    // Include the most recent user message if available
    for (let i = conversation.length - 1; i >= 0; i--) {
      const content = conversation[i];
      if (content.role === 'user') {
        minimalContent.unshift(content);
        break;
      }
    }

    // Include any system messages
    const systemMessages = conversation.filter(content => content.role === 'system');
    minimalContent.unshift(...systemMessages);

    return {
      context: minimalContent,
      metadata: this.createContextMetadata(
        conversation,
        minimalContent,
        false,
        [] // No relevance scores for minimal context
      )
    };
  }

  /**
   * Extracts relevant content based on agent type and relevance rules
   */
  private extractRelevantContent(conversation: Content[], agentType: string): Content[] {
    const { relevantContent } = this.extractRelevantContentWithScores(conversation, agentType);
    return relevantContent;
  }

  /**
   * Extracts relevant content with relevance scores
   */
  private extractRelevantContentWithScores(
    conversation: Content[],
    agentType: string
  ): { relevantContent: Content[]; relevanceScores: number[] } {
    const relevanceRule = this.relevanceRules.get(agentType);
    if (!relevanceRule) {
      // If no specific rules, return recent content
      const recentContent = conversation.slice(-10); // Last 10 messages
      return {
        relevantContent: recentContent,
        relevanceScores: new Array(recentContent.length).fill(0.5) // Default score
      };
    }

    const relevantContent: Content[] = [];
    const relevanceScores: number[] = [];

    for (const content of conversation) {
      const relevanceScore = this.calculateRelevanceScore(content, relevanceRule);
      if (relevanceScore >= relevanceRule.minScore) {
        relevantContent.push(content);
        relevanceScores.push(relevanceScore);
      }
    }

    // Always include system messages and the most recent user message
    const systemMessages = conversation.filter(c => c.role === 'system');
    const lastUserMessage = [...conversation].reverse().find(c => c.role === 'user');

    if (lastUserMessage && !relevantContent.includes(lastUserMessage)) {
      relevantContent.push(lastUserMessage);
      relevanceScores.push(1.0); // High score for last user message
    }

    systemMessages.forEach(msg => {
      if (!relevantContent.includes(msg)) {
        relevantContent.unshift(msg);
        relevanceScores.unshift(1.0); // High score for system messages
      }
    });

    return { relevantContent, relevanceScores };
  }

  /**
   * Calculates relevance score for content based on relevance rules
   */
  private calculateRelevanceScore(content: Content, rule: RelevanceRule): number {
    let score = 0;
    const contentText = this.extractTextFromContent(content).toLowerCase();

    // Check for keyword matches - improved scoring
    const keywordMatches = rule.keywords.filter(keyword =>
      contentText.includes(keyword.toLowerCase())
    ).length;

    // Give higher weight to keyword matches and use a more generous scoring
    if (keywordMatches > 0) {
      score += Math.min((keywordMatches / rule.keywords.length) * 0.6 + 0.2, 0.6);
    }

    // Check for file extension mentions
    const extensionMatches = rule.fileExtensions.filter(ext =>
      contentText.includes(ext.toLowerCase())
    ).length;
    if (extensionMatches > 0) {
      score += 0.3; // Fixed bonus for any file extension match
    }

    // Check for tool name mentions
    const toolMatches = rule.toolNames.filter(tool =>
      contentText.includes(tool.toLowerCase())
    ).length;
    if (toolMatches > 0) {
      score += 0.2; // Fixed bonus for any tool name match
    }

    return Math.min(score, 1.0);
  }

  /**
   * Extracts text content from a Content object
   */
  private extractTextFromContent(content: Content): string {
    if (Array.isArray(content.parts)) {
      return content.parts
        .map(part => {
          if (typeof part === 'string') return part;
          if (typeof part === 'object' && 'text' in part) return part.text;
          return '';
        })
        .join(' ');
    }

    return '';
  }

  /**
   * Estimates token count for content array
   */
  private estimateTokenCount(content: Content[]): number {
    const totalText = content
      .map(c => this.extractTextFromContent(c))
      .join(' ');
    
    return Math.ceil(totalText.length / this.tokenEstimateRatio);
  }

  /**
   * Summarizes content when it exceeds token limits
   */
  private async summarizeContent(content: Content[]): Promise<Content[]> {
    // For now, implement a simple truncation strategy
    // In the future, this could use AI to create intelligent summaries
    
    const targetSize = Math.floor(content.length * 0.7); // Keep 70% of content
    const recentContent = content.slice(-targetSize);
    
    // Add a summary message indicating content was truncated
    const summaryMessage: Content = {
      role: 'system',
      parts: [{ text: `[Context Summary: Previous conversation history has been truncated. ${content.length - targetSize} earlier messages were removed to stay within token limits.]` }]
    };

    return [summaryMessage, ...recentContent];
  }

  /**
   * Validates and sanitizes context content
   */
  validateAndSanitizeContext(context: Content[]): Content[] {
    return context
      .filter(content => content && content.role && content.parts)
      .map(content => ({
        ...content,
        parts: this.sanitizeContentParts(content.parts)
      }));
  }

  /**
   * Sanitizes content parts to remove potentially harmful content
   */
  private sanitizeContentParts(parts: any): any {
    if (Array.isArray(parts)) {
      return parts.map(part => {
        if (typeof part === 'string') {
          return part.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '[SCRIPT_REMOVED]');
        }
        if (typeof part === 'object' && 'text' in part) {
          return {
            ...part,
            text: part.text.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '[SCRIPT_REMOVED]')
          };
        }
        return part;
      });
    }

    return parts;
  }

  /**
   * Initializes relevance rules for different agent types
   */
  private initializeRelevanceRules(): Map<string, RelevanceRule> {
    const rules = new Map<string, RelevanceRule>();

    // File analyst agent rules
    rules.set('file-analyst', {
      keywords: ['file', 'directory', 'code', 'structure', 'analyze', 'read', 'content', 'typescript', 'javascript'],
      fileExtensions: ['.ts', '.js', '.py', '.java', '.cpp', '.h', '.md', '.json', '.yaml', '.xml','.txt'],
      toolNames: ['read_file', 'read_many_files', 'ls', 'grep', 'glob'],
      minScore: 0.15  // Lowered threshold for better sensitivity
    });

    // Research agent rules
    rules.set('research-agent', {
      keywords: ['search', 'research', 'find', 'information', 'web', 'data', 'source', 'lookup', 'investigate'],
      fileExtensions: ['.md', '.txt', '.pdf', '.html'],
      toolNames: ['web_search', 'web_fetch', 'dair_web_search', 'dair_web_fetch'],
      minScore: 0.15  // Lowered threshold for better sensitivity
    });

    // Code writer agent rules
    rules.set('code-writer', {
      keywords: ['write', 'create', 'implement', 'code', 'function', 'class', 'method', 'develop', 'build'],
      fileExtensions: ['.ts', '.js', '.py', '.java', '.cpp', '.h', '.css', '.html'],
      toolNames: ['write_file', 'edit', 'read_file'],
      minScore: 0.15  // Lowered threshold for better sensitivity
    });

    // Shell executor agent rules
    rules.set('shell-executor', {
      keywords: ['command', 'execute', 'run', 'shell', 'terminal', 'script', 'install', 'launch', 'start'],
      fileExtensions: ['.sh', '.bat', '.ps1', '.py'],
      toolNames: ['shell', 'ls', 'grep'],
      minScore: 0.15  // Lowered threshold for better sensitivity
    });

    return rules;
  }

  /**
   * Creates comprehensive metadata for context preparation result
   */
  private createContextMetadata(
    originalConversation: Content[],
    finalContext: Content[],
    wasSummarized: boolean,
    relevanceScores: number[]
  ): ContextPreparationResult['metadata'] {
    const filePaths = this.extractFilePaths(originalConversation);
    const toolNames = this.extractToolNames(originalConversation);

    return {
      originalSize: originalConversation.length,
      finalSize: finalContext.length,
      itemsFiltered: originalConversation.length - finalContext.length,
      estimatedTokens: this.estimateTokenCount(finalContext),
      wasSummarized,
      preparedAt: new Date(),
      filePaths,
      toolNames,
      relevanceScores
    };
  }

  /**
   * Extracts file paths mentioned in the conversation
   */
  private extractFilePaths(conversation: Content[]): string[] {
    const filePaths = new Set<string>();

    for (const content of conversation) {
      const text = this.extractTextFromContent(content);

      // Multiple regex patterns to catch different file path formats
      const patterns = [
        // Relative paths with ./ or ../
        /(?:^|\s)(\.\.?\/[\w.-]+(?:\/[\w.-]+)*\.[\w]+)(?:\s|$)/g,
        // Absolute or relative paths
        /(?:^|\s)([a-zA-Z]?:?\/[\w.-]+(?:\/[\w.-]+)*\.[\w]+)(?:\s|$)/g,
        // Simple paths without leading slash
        /(?:^|\s)([\w-]+(?:\/[\w.-]+)+\.[\w]+)(?:\s|$)/g,
        // Files with extensions (simple names)
        /(?:^|\s)([\w-]+\.(ts|js|py|java|cpp|h|md|json|yaml|xml|css|html|sh|bat|ps1))(?:\s|$)/g
      ];

      for (const pattern of patterns) {
        let match;
        while ((match = pattern.exec(text)) !== null) {
          filePaths.add(match[1]);
        }
      }
    }

    return Array.from(filePaths);
  }

  /**
   * Extracts tool names mentioned in the conversation
   */
  private extractToolNames(conversation: Content[]): string[] {
    const toolNames = new Set<string>();
    // Expanded tool name recognition
    const toolNameRegex = /\b(read_file|read_many_files|write_file|edit|ls|grep|glob|shell|web_search|web_fetch|dair_web_search|dair_web_fetch|npm|yarn|git|docker|kubectl|curl|wget|ssh|scp|rsync)\b/g;

    for (const content of conversation) {
      const text = this.extractTextFromContent(content);
      let match;
      while ((match = toolNameRegex.exec(text)) !== null) {
        toolNames.add(match[1]);
      }
    }

    return Array.from(toolNames);
  }
}
