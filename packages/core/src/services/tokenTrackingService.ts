
/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { GenerateContentResponse } from '@google/genai';
import { tokenLimit } from '../core/tokenLimits.js';

/**
 * Token usage data structure - compatible with conversationLogger format
 */
export interface TokenUsageData {
  input?: number;      // prompt tokens
  output?: number;     // completion/candidates tokens
  total?: number;      // total tokens
  cached?: number;     // cached tokens
  isEstimated?: boolean; // whether this is an estimated value
  timestamp?: Date;    // when this usage was recorded
}

/**
 * Context compression action types
 */
export interface CompressionAction {
  type: 'NO_ACTION' | 'WARN_USER' | 'AUTO_COMPRESS';
  usage: number;       // current usage percentage (0-1)
  urgent: boolean;     // whether this requires immediate action
  currentTokens: number;
  tokenLimit: number;
  estimatedSavings?: number;
}

/**
 * Session-level token tracking state
 */
export interface SessionTokenState {
  totalTokensUsed: number;
  userFacingTokens: number;
  internalTokens: number;
  currentContextTokens: number;
  lastUpdated: Date;
  compressionHistory: Array<{
    timestamp: Date;
    beforeTokens: number;
    afterTokens: number;
    savings: number;
  }>;
}

/**
 * Central token tracking service that provides accurate token usage monitoring
 * and context compression management. Integrates with existing conversationLogger
 * to maintain consistency.
 */
export class TokenTrackingService {
  private sessionState: SessionTokenState;
  private readonly WARNING_THRESHOLD = 0.5;    // 50%
  private readonly AUTO_COMPRESSION_THRESHOLD = 0.8;  // 80%
  private readonly instanceId: string;

  constructor() {
    this.instanceId = `TokenTracker-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    this.sessionState = {
      totalTokensUsed: 0,
      userFacingTokens: 0,
      internalTokens: 0,
      currentContextTokens: 0,
      lastUpdated: new Date(),
      compressionHistory: []
    };
  }

  /**
   * Extract token usage from Gemini API response
   * Compatible with conversationLogger's token format
   */
  extractUsageFromResponse(response: GenerateContentResponse): TokenUsageData | null {
    if (!response.usageMetadata) {
      return null;
    }

    const metadata = response.usageMetadata;
    return {
      input: metadata.promptTokenCount || 0,
      output: metadata.candidatesTokenCount || 0,
      total: metadata.totalTokenCount || 0,
      cached: metadata.cachedContentTokenCount || 0,
      isEstimated: false,
      timestamp: new Date()
    };
  }

  /**
   * Update session token usage with new data
   */
  updateSessionUsage(usage: TokenUsageData, isInternal: boolean = false): void {
    const totalTokens = usage.total || 0;

    console.log('[TokenTracker DEBUG] updateSessionUsage called:', {
      instanceId: this.instanceId,
      usage,
      isInternal,
      totalTokens,
      beforeUpdate: {
        currentContextTokens: this.sessionState.currentContextTokens,
        totalTokensUsed: this.sessionState.totalTokensUsed,
        userFacingTokens: this.sessionState.userFacingTokens,
        internalTokens: this.sessionState.internalTokens
      }
    });

    this.sessionState.totalTokensUsed += totalTokens;

    // Only add to context if it's NOT an internal call
    if (!isInternal) {
      this.sessionState.userFacingTokens += totalTokens;
      this.sessionState.currentContextTokens = Math.max(0, usage.total || 0); // 重置为本轮输入
    } else {
      this.sessionState.internalTokens += totalTokens;
    }

    this.sessionState.lastUpdated = new Date();

    console.log('[TokenTracker DEBUG] After update:', {
      currentContextTokens: this.sessionState.currentContextTokens,
      totalTokensUsed: this.sessionState.totalTokensUsed,
      userFacingTokens: this.sessionState.userFacingTokens,
      internalTokens: this.sessionState.internalTokens
    });

    // Only log significant updates to avoid console spam
    if (totalTokens > 0) {
      const tokenInfo = usage.isEstimated ?
        `~${totalTokens} tokens (estimated)` :
        `${totalTokens} tokens`;
      console.log(`🔢 TokenTracker: Updated usage - ${tokenInfo} (${isInternal ? 'internal' : 'user-facing'})`);
    }
  }

  /**
   * Get current context token usage
   */
  getCurrentContextUsage(): number {
    // TEMPORARY DEBUG: Log when Footer calls this method
    // console.log(`🔍 TokenTracker.getCurrentContextUsage() called, returning: ${this.sessionState.currentContextTokens}`);
    return this.sessionState.currentContextTokens;
  }

  /**
   * Diagnostic function to check TokenTracker state
   */
  diagnoseState(): void {
    console.log(`🔍 TokenTracker Diagnosis [${this.instanceId}]:`, {
      totalTokensUsed: this.sessionState.totalTokensUsed,
      userFacingTokens: this.sessionState.userFacingTokens,
      internalTokens: this.sessionState.internalTokens,
      currentContextTokens: this.sessionState.currentContextTokens,
      lastUpdated: this.sessionState.lastUpdated,
      compressionHistory: this.sessionState.compressionHistory.length
    });
  }

  /**
   * Get session token statistics
   */
  getSessionStats(): SessionTokenState {
    return { ...this.sessionState };
  }

  /**
  /**
   * Check compression need with an explicit limit (effective limit)
   */
  shouldCompressWithLimit(limit: number): CompressionAction {
    const currentTokens = this.sessionState.currentContextTokens;
    const usage = currentTokens / limit;

    const estimatedSavings = Math.round(currentTokens * 0.7);

    if (usage >= this.AUTO_COMPRESSION_THRESHOLD) {
      return {
        type: 'AUTO_COMPRESS',
        usage,
        urgent: true,
        currentTokens,
        tokenLimit: limit,
        estimatedSavings,
      };
    } else if (usage >= this.WARNING_THRESHOLD) {
      return {
        type: 'WARN_USER',
        usage,
        urgent: false,
        currentTokens,
        tokenLimit: limit,
        estimatedSavings,
      };
    }

    return {
      type: 'NO_ACTION',
      usage,
      urgent: false,
      currentTokens,
      tokenLimit: limit,
    };
  }
  /**
   * Check if compression is needed based on current usage and model limits
   */
  shouldCompress(model: string): CompressionAction {
    const modelLimit = tokenLimit(model);
    const currentTokens = this.sessionState.currentContextTokens;
    const usage = currentTokens / modelLimit;

    // Calculate estimated savings (assume 70% compression like existing logic)
    const estimatedSavings = Math.round(currentTokens * 0.7);

    if (usage >= this.AUTO_COMPRESSION_THRESHOLD) {
      return {
        type: 'AUTO_COMPRESS',
        usage,
        urgent: true,
        currentTokens,
        tokenLimit: modelLimit,
        estimatedSavings
      };
    } else if (usage >= this.WARNING_THRESHOLD) {
      return {
        type: 'WARN_USER',
        usage,
        urgent: false,
        currentTokens,
        tokenLimit: modelLimit,
        estimatedSavings
      };
    }

    return {
      type: 'NO_ACTION',
      usage,
      urgent: false,
      currentTokens,
      tokenLimit: modelLimit
    };
  }

  /**
   * Record a compression event
   */
  recordCompression(beforeTokens: number, afterTokens: number): void {
    const savings = beforeTokens - afterTokens;

    this.sessionState.compressionHistory.push({
      timestamp: new Date(),
      beforeTokens,
      afterTokens,
      savings
    });

    // Update current context tokens to reflect compression
    this.sessionState.currentContextTokens = afterTokens;

    console.log(`🗜️ TokenTracker: Compression recorded - ${beforeTokens} → ${afterTokens} tokens (saved ${savings})`);
  }

  /**
   * Reset session state (for new sessions)
   */
  resetSession(): void {
    this.sessionState = {
      totalTokensUsed: 0,
      userFacingTokens: 0,
      internalTokens: 0,
      currentContextTokens: 0,
      lastUpdated: new Date(),
      compressionHistory: []
    };

    console.log('🔄 TokenTracker: Session reset');
  }

  /**
   * Get compression efficiency metrics
   */
  getCompressionMetrics(): {
    totalCompressions: number;
    totalTokensSaved: number;
    averageSavingsPerCompression: number;
    compressionEfficiency: number; // percentage
  } {
    const history = this.sessionState.compressionHistory;

    if (history.length === 0) {
      return {
        totalCompressions: 0,
        totalTokensSaved: 0,
        averageSavingsPerCompression: 0,
        compressionEfficiency: 0
      };
    }

    const totalSaved = history.reduce((sum, compression) => sum + compression.savings, 0);
    const totalBefore = history.reduce((sum, compression) => sum + compression.beforeTokens, 0);

    return {
      totalCompressions: history.length,
      totalTokensSaved: totalSaved,
      averageSavingsPerCompression: Math.round(totalSaved / history.length),
      compressionEfficiency: totalBefore > 0 ? Math.round((totalSaved / totalBefore) * 100) : 0
    };
  }
}

declare global {
  // eslint-disable-next-line no-var
  var __SII_GLOBAL_TOKEN_TRACKER__: TokenTrackingService | undefined;
}

/**
 * Get the global token tracking service instance
 */
export const getTokenTracker = (): TokenTrackingService => {
  if (!globalThis.__SII_GLOBAL_TOKEN_TRACKER__) {
    globalThis.__SII_GLOBAL_TOKEN_TRACKER__ = new TokenTrackingService();
  }
  return globalThis.__SII_GLOBAL_TOKEN_TRACKER__;
};

/**
 * Reset the global token tracker (useful for testing)
 */
export const resetTokenTracker = (): void => {
  globalThis.__SII_GLOBAL_TOKEN_TRACKER__ = undefined;
};

