/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { GenerateContentResponse } from '@google/genai';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TokenTrackingService, getTokenTracker, resetTokenTracker } from '../tokenTrackingService.js';

describe('TokenTrackingService', () => {
  let tokenTracker: TokenTrackingService;

  beforeEach(() => {
    resetTokenTracker();
    tokenTracker = getTokenTracker();
  });

  afterEach(() => {
    resetTokenTracker();
  });

  describe('extractUsageFromResponse', () => {
    it('should extract usage metadata from response', () => {
      const mockResponse: Partial<GenerateContentResponse> = {
        usageMetadata: {
          promptTokenCount: 100,
          candidatesTokenCount: 50,
          totalTokenCount: 150,
          cachedContentTokenCount: 20,
        },
      };

      const usage = tokenTracker.extractUsageFromResponse(mockResponse as GenerateContentResponse);

      expect(usage).toEqual({
        input: 100,
        output: 50,
        total: 150,
        cached: 20,
        isEstimated: false,
        timestamp: expect.any(Date),
      });
    });

    it('should return null when no usage metadata', () => {
      const mockResponse: Partial<GenerateContentResponse> = {};

      const usage = tokenTracker.extractUsageFromResponse(mockResponse as GenerateContentResponse);

      expect(usage).toBeNull();
    });
  });

  describe('updateSessionUsage', () => {
    it('should update session statistics correctly', () => {
      const usage = {
        input: 100,
        output: 50,
        total: 150,
        cached: 20,
        isEstimated: false,
        timestamp: new Date(),
      };

      tokenTracker.updateSessionUsage(usage, false);

      const stats = tokenTracker.getSessionStats();
      expect(stats.totalTokensUsed).toBe(150);
      expect(stats.userFacingTokens).toBe(150);
      expect(stats.internalTokens).toBe(0);
      expect(stats.currentContextTokens).toBe(150);
    });

    it('should track internal vs user-facing tokens separately', () => {
      const userUsage = { total: 100, isEstimated: false, timestamp: new Date() };
      const internalUsage = { total: 50, isEstimated: false, timestamp: new Date() };

      tokenTracker.updateSessionUsage(userUsage, false); // user-facing
      tokenTracker.updateSessionUsage(internalUsage, true); // internal

      const stats = tokenTracker.getSessionStats();
      expect(stats.totalTokensUsed).toBe(150);
      expect(stats.userFacingTokens).toBe(100);
      expect(stats.internalTokens).toBe(50);
    });
  });

  describe('shouldCompress', () => {
    it('should return NO_ACTION when usage is low', () => {
      // Set up low usage (less than 50%)
      const usage = { total: 100000, isEstimated: false, timestamp: new Date() }; // 100k tokens
      tokenTracker.updateSessionUsage(usage, false);

      const action = tokenTracker.shouldCompress('gemini-1.5-flash'); // 1M token limit

      expect(action.type).toBe('NO_ACTION');
      expect(action.usage).toBeLessThan(0.5);
    });

    it('should return WARN_USER when usage is 50-80%', () => {
      // Set up medium usage (50-80%)
      const usage = { total: 600000, isEstimated: false, timestamp: new Date() }; // 600k tokens
      tokenTracker.updateSessionUsage(usage, false);

      const action = tokenTracker.shouldCompress('gemini-1.5-flash'); // 1M token limit

      expect(action.type).toBe('WARN_USER');
      expect(action.usage).toBeGreaterThanOrEqual(0.5);
      expect(action.usage).toBeLessThan(0.8);
      expect(action.urgent).toBe(false);
    });

    it('should return AUTO_COMPRESS when usage is 80%+', () => {
      // Set up high usage (80%+)
      const usage = { total: 900000, isEstimated: false, timestamp: new Date() }; // 900k tokens
      tokenTracker.updateSessionUsage(usage, false);

      const action = tokenTracker.shouldCompress('gemini-1.5-flash'); // 1M token limit

      expect(action.type).toBe('AUTO_COMPRESS');
      expect(action.usage).toBeGreaterThanOrEqual(0.8);
      expect(action.urgent).toBe(true);
    });
  });

  describe('recordCompression', () => {
    it('should record compression history and update context tokens', () => {
      // Set up initial usage
      const initialUsage = { total: 1000, isEstimated: false, timestamp: new Date() };
      tokenTracker.updateSessionUsage(initialUsage, false);

      // Record compression
      tokenTracker.recordCompression(1000, 300);

      const stats = tokenTracker.getSessionStats();
      expect(stats.currentContextTokens).toBe(300);
      expect(stats.compressionHistory).toHaveLength(1);
      expect(stats.compressionHistory[0].beforeTokens).toBe(1000);
      expect(stats.compressionHistory[0].afterTokens).toBe(300);
      expect(stats.compressionHistory[0].savings).toBe(700);
    });
  });

  describe('getCompressionMetrics', () => {
    it('should calculate compression metrics correctly', () => {
      // Record multiple compressions
      tokenTracker.recordCompression(1000, 300); // 700 saved
      tokenTracker.recordCompression(800, 200);  // 600 saved

      const metrics = tokenTracker.getCompressionMetrics();

      expect(metrics.totalCompressions).toBe(2);
      expect(metrics.totalTokensSaved).toBe(1300);
      expect(metrics.averageSavingsPerCompression).toBe(650);
      expect(metrics.compressionEfficiency).toBe(72); // 1300 / 1800 * 100
    });

    it('should return zero metrics when no compressions', () => {
      const metrics = tokenTracker.getCompressionMetrics();

      expect(metrics.totalCompressions).toBe(0);
      expect(metrics.totalTokensSaved).toBe(0);
      expect(metrics.averageSavingsPerCompression).toBe(0);
      expect(metrics.compressionEfficiency).toBe(0);
    });
  });

  describe('resetSession', () => {
    it('should reset all session data', () => {
      // Set up some data
      const usage = { total: 1000, isEstimated: false, timestamp: new Date() };
      tokenTracker.updateSessionUsage(usage, false);
      tokenTracker.recordCompression(1000, 300);

      // Reset
      tokenTracker.resetSession();

      const stats = tokenTracker.getSessionStats();
      expect(stats.totalTokensUsed).toBe(0);
      expect(stats.currentContextTokens).toBe(0);
      expect(stats.compressionHistory).toHaveLength(0);
    });
  });
});
