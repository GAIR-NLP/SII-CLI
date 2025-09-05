/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { DEFAULT_TOKEN_LIMIT, tokenLimit } from '../core/tokenLimits.js';
import { getGlobalSessionLimit } from './sessionLimitStore.js';
import { CompressionAction, getTokenTracker } from './tokenTrackingService.js';

/**
 * Compression strategy configuration
 */
export interface CompressionConfig {
  warningThreshold: number;      // Default 0.5 (50%)
  autoCompressionThreshold: number;  // Default 0.8 (80%)
  preserveRatio: number;         // Default 0.3 (preserve 30% of latest content)
  enableAutoCompression: boolean; // Default true
  enableUserPrompts: boolean;    // Default true - show user confirmation dialogs
}

/**
 * Compression event types for UI handling
 */
export interface CompressionEvent {
  type: 'WARNING' | 'AUTO_COMPRESS' | 'COMPRESSION_COMPLETED';
  data: {
    currentTokens: number;
    tokenLimit: number;
    usage: number; // 0-1
    estimatedSavings?: number;
    beforeTokens?: number;
    afterTokens?: number;
    actualSavings?: number;
  };
  timestamp: Date;
  requiresUserAction: boolean;
}

/**
 * Compression decision result
 */
export interface CompressionDecision {
  shouldCompress: boolean;
  isUrgent: boolean;
  action: CompressionAction;
  event?: CompressionEvent;
}

/**
 * Context compression manager that implements intelligent compression strategies
 * with user-friendly thresholds and notifications.
 */
export class ContextCompressionManager {
  private config: CompressionConfig;
  private eventListeners: Array<(event: CompressionEvent) => void> = [];

  constructor(config?: Partial<CompressionConfig>) {
    this.config = {
      warningThreshold: 0.5,
      autoCompressionThreshold: 0.8,
      preserveRatio: 0.3,
      enableAutoCompression: true,
      enableUserPrompts: true,
      ...config
    };
  }

  /**
   * Check if compression is needed and return appropriate action
   */
  checkCompressionNeeds(model: string, sessionLimit?: number): CompressionDecision {
    const tokenTracker = getTokenTracker();
    const globalSession = getGlobalSessionLimit();
    const effSessionLimit = (typeof sessionLimit === 'number' && sessionLimit > 0)
      ? sessionLimit
      : (typeof globalSession === 'number' && globalSession > 0 ? globalSession : undefined);

    if (typeof effSessionLimit === 'number') {
      const modelLimit = tokenLimit(model);
      const effectiveLimit = Math.min(modelLimit, effSessionLimit);
      const action = tokenTracker.shouldCompressWithLimit(effectiveLimit);
      return this.#mapActionToDecision(action);
    }
    const action = tokenTracker.shouldCompress(model);
    return this.#mapActionToDecision(action);
  }

  // helper to keep mapping logic in one place
  #mapActionToDecision(action: CompressionAction): CompressionDecision {
    let event: CompressionEvent | undefined;
    let shouldCompress = false;
    let isUrgent = false;

    switch (action.type) {
      case 'AUTO_COMPRESS':
        shouldCompress = this.config.enableAutoCompression;
        isUrgent = true;
        if (this.config.enableUserPrompts || this.config.enableAutoCompression) {
          event = {
            type: 'AUTO_COMPRESS',
            data: {
              currentTokens: action.currentTokens,
              tokenLimit: action.tokenLimit,
              usage: action.usage,
              estimatedSavings: action.estimatedSavings
            },
            timestamp: new Date(),
            requiresUserAction: !this.config.enableAutoCompression
          };
        }
        break;

      case 'WARN_USER':
        shouldCompress = false; // Only warn, don't auto-compress
        isUrgent = false;
        if (this.config.enableUserPrompts) {
          event = {
            type: 'WARNING',
            data: {
              currentTokens: action.currentTokens,
              tokenLimit: action.tokenLimit,
              usage: action.usage,
              estimatedSavings: action.estimatedSavings
            },
            timestamp: new Date(),
            requiresUserAction: true
          };
        }
        break;

      case 'NO_ACTION':
      default:
        // No action needed
        break;
    }

    return { shouldCompress, isUrgent, action, event };
  }

  /**
   * Record a completed compression event
   */
  recordCompressionCompleted(beforeTokens: number, afterTokens: number): void {
    const actualSavings = beforeTokens - afterTokens;
    const tokenTracker = getTokenTracker();
    
    // Update token tracker
    tokenTracker.recordCompression(beforeTokens, afterTokens);

    // Emit completion event
    const event: CompressionEvent = {
      type: 'COMPRESSION_COMPLETED',
      data: {
        currentTokens: afterTokens,
        tokenLimit: 0, // Will be filled by caller if needed
        usage: 0, // Will be calculated by caller if needed
        beforeTokens,
        afterTokens,
        actualSavings
      },
      timestamp: new Date(),
      requiresUserAction: false
    };

    this.emitEvent(event);
  }

  /**
   * Get current compression configuration
   */
  getConfig(): CompressionConfig {
    return { ...this.config };
  }

  /**
   * Update compression configuration
   */
  updateConfig(newConfig: Partial<CompressionConfig>): void {
    this.config = { ...this.config, ...newConfig };
  }

  /**
   * Add event listener for compression events
   */
  addEventListener(listener: (event: CompressionEvent) => void): void {
    this.eventListeners.push(listener);
  }

  /**
   * Remove event listener
   */
  removeEventListener(listener: (event: CompressionEvent) => void): void {
    const index = this.eventListeners.indexOf(listener);
    if (index > -1) {
      this.eventListeners.splice(index, 1);
    }
  }

  /**
   * Emit compression event to all listeners
   */
  private emitEvent(event: CompressionEvent): void {
    this.eventListeners.forEach(listener => {
      try {
        listener(event);
      } catch (error) {
        console.error('Error in compression event listener:', error);
      }
    });
  }

  /**
   * Calculate compression metrics for display
   */
  getCompressionMetrics(model?: string, sessionLimit?: number): {
    currentUsage: number;
    warningThreshold: number;
    autoCompressionThreshold: number;
    isNearWarning: boolean;
    isNearAutoCompression: boolean;
    compressionHistory: ReturnType<ReturnType<typeof getTokenTracker>['getCompressionMetrics']>;
  } {
    const tokenTracker = getTokenTracker();
    const stats = tokenTracker.getSessionStats();
    const compressionHistory = tokenTracker.getCompressionMetrics();

    // Determine effective limit = min(model limit, session limit)
    const modelLimit = model ? tokenLimit(model) : DEFAULT_TOKEN_LIMIT;
    const effectiveSessionLimit = typeof sessionLimit === 'number' && sessionLimit > 0
      ? sessionLimit
      : DEFAULT_TOKEN_LIMIT;
    const effectiveLimit = Math.min(modelLimit, effectiveSessionLimit);

    const currentUsage = effectiveLimit > 0
      ? stats.currentContextTokens / effectiveLimit
      : 0;

    return {
      currentUsage,
      warningThreshold: this.config.warningThreshold,
      autoCompressionThreshold: this.config.autoCompressionThreshold,
      isNearWarning: currentUsage >= this.config.warningThreshold * 0.9,
      isNearAutoCompression: currentUsage >= this.config.autoCompressionThreshold * 0.9,
      compressionHistory
    };
  }

  /**
   * Get user-friendly compression status message
   */
  getStatusMessage(model: string): string {
    const decision = this.checkCompressionNeeds(model);
    const usage = (decision.action.usage * 100).toFixed(1);

    switch (decision.action.type) {
      case 'AUTO_COMPRESS':
        return `Context is ${usage}% full. ${decision.isUrgent ? 'Automatic compression will be triggered.' : 'Compression recommended.'}`;
      case 'WARN_USER':
        return `Context is ${usage}% full. Consider compressing to improve performance.`;
      case 'NO_ACTION':
      default:
        return `Context usage: ${usage}%`;
    }
  }
}

declare global {
  // eslint-disable-next-line no-var
  var __SII_GLOBAL_COMPRESSION_MANAGER__: ContextCompressionManager | undefined;
}

/**
 * Get the global context compression manager instance
 */
export const getCompressionManager = (config?: Partial<CompressionConfig>): ContextCompressionManager => {
  if (!globalThis.__SII_GLOBAL_COMPRESSION_MANAGER__) {
    globalThis.__SII_GLOBAL_COMPRESSION_MANAGER__ = new ContextCompressionManager(config);
  }
  return globalThis.__SII_GLOBAL_COMPRESSION_MANAGER__;
};

/**
 * Reset the global compression manager (useful for testing)
 */
export const resetCompressionManager = (): void => {
  globalThis.__SII_GLOBAL_COMPRESSION_MANAGER__ = undefined;
};
