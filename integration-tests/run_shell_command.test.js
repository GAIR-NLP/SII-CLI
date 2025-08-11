/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { strict as assert } from 'assert';
import { test } from 'node:test';
import { TestRig } from './test-helper.js';

test('should be able to run a shell command', async (t) => {
  const rig = new TestRig();
  try {
    rig.setup(t.name);
    rig.createFile('blah.txt', 'some content');

    const prompt = `Can you use ls to list the contexts of the current folder`;
    const result = rig.run(prompt);

    // Use reliable telemetry-based verification for run_shell_command tool
    const toolCalled = await rig.waitForSIIToolCall('run_shell_command', {
      timeout: 5000,
      expectSuccess: true,
    });

    assert.ok(
      toolCalled,
      'run_shell_command tool was not called according to telemetry',
    );

    // Optional: Also verify output contains expected content
    assert.ok(result.includes('blah.txt'), 'Output should contain blah.txt');
  } finally {
    await rig.cleanup();
  }
});

test('should be able to run a shell command via stdin', async (t) => {
  const rig = new TestRig();
  try {
    rig.setup(t.name);
    rig.createFile('blah.txt', 'some content');

    const prompt = `Can you use ls to list the contexts of the current folder`;
    const result = rig.run({ stdin: prompt });

    // Use reliable telemetry-based verification for run_shell_command tool
    const toolCalled = await rig.waitForSIIToolCall('run_shell_command', {
      timeout: 5000,
      expectSuccess: true,
    });

    assert.ok(
      toolCalled,
      'run_shell_command tool was not called according to telemetry',
    );

    // Optional: Also verify output contains expected content
    assert.ok(result.includes('blah.txt'), 'Output should contain blah.txt');
  } finally {
    await rig.cleanup();
  }
});
