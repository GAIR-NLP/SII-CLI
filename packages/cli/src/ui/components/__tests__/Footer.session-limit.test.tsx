/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { render } from 'ink-testing-library';
import { describe, it, expect, vi } from 'vitest';
import { Footer } from '../Footer.js';
import * as core from '@gair/sii-cli-core';

// Mock the core module
vi.mock('@gair/sii-cli-core', () => ({
  getTokenTracker: vi.fn(),
  tokenLimit: vi.fn(),
  shortenPath: vi.fn(),
  tildeifyPath: vi.fn(),
}));

const mockGetTokenTracker = vi.mocked(core.getTokenTracker);
const mockTokenLimit = vi.mocked(core.tokenLimit);

describe('Footer with session limit', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    
    // Mock token tracker
    mockGetTokenTracker.mockReturnValue({
      getCurrentContextUsage: vi.fn().mockReturnValue(20000), // 20k tokens
    } as any);
    
    // Mock model limit (e.g., 128k for unknown models)
    mockTokenLimit.mockReturnValue(131072);
  });

  it('should use sessionLimit when smaller than modelLimit', () => {
    const mockConfig = {
      getSessionTokenLimit: vi.fn().mockReturnValue(31072),
    } as any;

    const { lastFrame } = render(
      <Footer
        model="test-model"
        targetDir="/test"
        debugMode={false}
        debugMessage=""
        corgiMode={false}
        errorCount={0}
        showErrorDetails={false}
        promptTokenCount={0}
        nightly={false}
        config={mockConfig}
      />
    );

    // With 20k current tokens and 31072 limit: 20000/31072 ≈ 64.4%
    // Should show much higher percentage than 21%
    expect(lastFrame()).toContain('64%');
  });

  it('should use modelLimit when sessionLimit is larger', () => {
    const mockConfig = {
      getSessionTokenLimit: vi.fn().mockReturnValue(200000), // Larger than model limit
    } as any;

    const { lastFrame } = render(
      <Footer
        model="test-model"
        targetDir="/test"
        debugMode={false}
        debugMessage=""
        corgiMode={false}
        errorCount={0}
        showErrorDetails={false}
        promptTokenCount={0}
        nightly={false}
        config={mockConfig}
      />
    );

    // With 20k current tokens and 131072 model limit: 20000/131072 ≈ 15.3%
    expect(lastFrame()).toContain('15%');
  });
});
