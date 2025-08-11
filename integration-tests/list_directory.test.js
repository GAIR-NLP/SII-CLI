/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { strict as assert } from 'assert';
import { test } from 'node:test';
import { TestRig } from './test-helper.js';

test('should be able to list a directory', async (t) => {
  const rig = new TestRig();
  try {
    rig.setup(t.name);
    rig.createFile('file1.txt', 'file 1 content');
    rig.mkdir('subdir');
    rig.sync();

    const prompt = `Can you list the files in the current directory. Display them in the style of 'ls'`;
    const result = rig.run(prompt);

    // Use reliable telemetry-based verification for list_directory tool
    const toolCalled = await rig.waitForSIIToolCall('list_directory', {
      timeout: 5000,
      expectSuccess: true,
    });

    assert.ok(
      toolCalled,
      'list_directory tool was not called according to telemetry',
    );

    // Optional: Also verify output contains expected content
    const lines = result.split('\n').filter((line) => line.trim() !== '');
    assert.ok(
      lines.some((line) => line.includes('file1.txt')),
      'Output should contain file1.txt',
    );
    assert.ok(
      lines.some((line) => line.includes('subdir')),
      'Output should contain subdir',
    );
  } finally {
    await rig.cleanup();
  }
});
