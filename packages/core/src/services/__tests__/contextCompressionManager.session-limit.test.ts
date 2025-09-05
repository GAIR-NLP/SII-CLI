/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { ContextCompressionManager, resetCompressionManager } from '../contextCompressionManager.js';
import { getTokenTracker, resetTokenTracker } from '../tokenTrackingService.js';

// A tiny helper to set current context tokens in tracker via public API
function setCurrentTokens(total: number) {
  const tracker = getTokenTracker();
  // simulate a user-facing call so tokens count toward context
  tracker.updateSessionUsage({ total, input: Math.floor(total/2), output: total - Math.floor(total/2), isEstimated: false, timestamp: new Date(), cached: 0 }, false);
}

describe('ContextCompressionManager with session limit (min logic)', () => {
  beforeEach(() => {
    resetCompressionManager();
    resetTokenTracker();
  });

  it('should use min(sessionLimit, modelLimit) when sessionLimit provided', () => {
    const manager = new ContextCompressionManager();

    // Given: session limit smaller than model limit
    const sessionLimit = 131072;

    // Make current tokens 0.6 * sessionLimit (WARN territory: >=0.5 and <0.8)
    const current = Math.floor(sessionLimit * 0.6);
    setCurrentTokens(current);

    const decision = manager.checkCompressionNeeds('gemini-2.5-pro', sessionLimit);
    expect(decision.action.tokenLimit).toBe(sessionLimit);
    expect(decision.action.usage).toBeGreaterThan(0.5);
    expect(decision.action.usage).toBeLessThan(0.8);
    expect(decision.action.type).toBe('WARN_USER');
  });
});

