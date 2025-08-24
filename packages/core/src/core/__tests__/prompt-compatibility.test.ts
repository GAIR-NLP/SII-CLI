/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, expect, it } from 'vitest';
import { getCoreSystemPrompt } from '../prompts.js';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Backward compatibility tests for the modular prompt system
 * These tests ensure that the new PromptManager system produces identical output
 * to what the legacy monolithic system would have produced
 */
describe('Prompt System Backward Compatibility', () => {
  const testCases = [
    {
      name: 'Basic system prompt without user memory',
      userMemory: undefined,
      config: undefined,
    },
    {
      name: 'System prompt with user memory',
      userMemory: 'User prefers TypeScript and uses VS Code. Always suggest type annotations.',
      config: undefined,
    },
    {
      name: 'Empty user memory',
      userMemory: '',
      config: undefined,
    },
    {
      name: 'System prompt with whitespace-only user memory',
      userMemory: '   \n  \t  \n   ',
      config: undefined,
    },
  ];

  // Test each case for consistency
  testCases.forEach(testCase => {
    it(`should generate consistent output for: ${testCase.name}`, async () => {
      const result = await getCoreSystemPrompt(testCase.userMemory, testCase.config);
      
      // Basic validation
      expect(result).toBeDefined();
      expect(typeof result).toBe('string');
      expect(result.length).toBeGreaterThan(100); // Should be substantial
      
      // Check that core sections are present
      expect(result).toContain('SII Cli');
      expect(result).toContain('Core Mandates');
      expect(result).toContain('Security');
      expect(result).toContain('Tool Usage');
      
      // Check user memory handling
      if (testCase.userMemory && testCase.userMemory.trim().length > 0) {
        expect(result).toContain(testCase.userMemory.trim());
        expect(result).toContain('---'); // Memory separator
      } else {
        // Should not contain memory separator if no meaningful user memory
        expect(result).not.toContain('---');
      }
      
      // Snapshot test for regression detection
      expect(result).toMatchSnapshot(`${testCase.name}.txt`);
    });
  });

  it('should handle environment variables correctly', async () => {
    // Test that environment detection works
    const originalSandbox = process.env.SANDBOX;
    
    try {
      // Test without sandbox
      delete process.env.SANDBOX;
      const resultNoSandbox = await getCoreSystemPrompt();
      expect(resultNoSandbox).toContain('Outside of Sandbox');
      
      // Test with sandbox
      process.env.SANDBOX = 'true';
      const resultWithSandbox = await getCoreSystemPrompt();
      expect(resultWithSandbox).toContain('Sandbox');
      
      // Test with sandbox-exec
      process.env.SANDBOX = 'sandbox-exec';
      const resultSandboxExec = await getCoreSystemPrompt();
      expect(resultSandboxExec).toContain('macOS Seatbelt');
      
    } finally {
      // Restore original environment
      if (originalSandbox) {
        process.env.SANDBOX = originalSandbox;
      } else {
        delete process.env.SANDBOX;
      }
    }
  });

  it('should handle git repository detection', async () => {
    const result = await getCoreSystemPrompt();
    
    // Should contain git-related content if in git repo
    // (This will depend on whether the test is run from a git repo)
    if (fs.existsSync(path.join(process.cwd(), '.git'))) {
      expect(result).toContain('Git Repository');
      expect(result).toContain('git status');
    }
  });

  it('should be deterministic across multiple calls', async () => {
    const userMemory = 'Test user memory for consistency check';
    
    const result1 = await getCoreSystemPrompt(userMemory);
    const result2 = await getCoreSystemPrompt(userMemory);
    const result3 = await getCoreSystemPrompt(userMemory);
    
    expect(result1).toBe(result2);
    expect(result2).toBe(result3);
  });

  it('should handle malformed inputs gracefully', async () => {
    // Test with various edge cases
    const edgeCases = [
      null as any,
      undefined,
      '',
      '   ',
      '\n\n\n',
      'A'.repeat(10000), // Very long string
    ];
    
    for (const edgeCase of edgeCases) {
      const result = await getCoreSystemPrompt(edgeCase);
      expect(result).toBeDefined();
      expect(typeof result).toBe('string');
      expect(result.length).toBeGreaterThan(0);
    }
  });

  it('should maintain tool name consistency', async () => {
    const result = await getCoreSystemPrompt();
    
    // Check that all expected tool names are present
    const expectedTools = [
      'read_file',
      'write_file', 
      'edit_file',
      'run_shell_command',
      'glob',
      'grep',
    ];
    
    for (const tool of expectedTools) {
      // Tool names should appear in the prompt (in various contexts)
      expect(result.toLowerCase()).toContain(tool.toLowerCase());
    }
  });

  it('should preserve prompt structure and sections', async () => {
    const result = await getCoreSystemPrompt();
    
    // Key sections that should be present in order
    const expectedSections = [
      'SII Cli',
      'Core Mandates',
      'Primary Workflows',
      'Operational Guidelines', 
      'Security and Safety Rules',
      'Tool Usage',
      'Examples',
      'Final Reminder'
    ];
    
    let lastIndex = -1;
    for (const section of expectedSections) {
      const index = result.indexOf(section);
      expect(index).toBeGreaterThan(-1); // Section should exist
      expect(index).toBeGreaterThan(lastIndex); // Should be in order
      lastIndex = index;
    }
  });
});