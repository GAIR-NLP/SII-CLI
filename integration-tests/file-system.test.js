/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { strict as assert } from 'assert';
import { test } from 'node:test';
import { TestRig } from './test-helper.js';

test('reads a file', async (t) => {
  const rig = new TestRig();
  try {
    rig.setup(t.name);
    rig.createFile('test.txt', 'hello world');

    const output = rig.run(`read the file name test.txt`);

    // Use reliable telemetry-based verification
    const toolCalled = await rig.waitForSIIToolCall('read_file', {
      timeout: 5000,
      expectSuccess: true,
    });

    assert.ok(
      toolCalled,
      'read_file tool was not called according to telemetry',
    );

    // Optional: Also verify output contains expected content
    assert.ok(
      output.toLowerCase().includes('hello'),
      'Output should contain file content',
    );
  } finally {
    await rig.cleanup();
  }
});

test('writes a file', async (t) => {
  const rig = new TestRig();
  try {
    rig.setup(t.name);
    rig.createFile('test.txt', '');

    rig.run(`edit test.txt to have a hello world message`);

    // Use reliable telemetry-based verification
    const toolCalled = await rig.waitForSIIToolCall('write_file', {
      timeout: 5000,
      expectSuccess: true,
    });

    assert.ok(
      toolCalled,
      'write_file tool was not called according to telemetry',
    );

    // Verify the file was actually modified
    const fileContent = rig.readFile('test.txt');
    assert.ok(
      fileContent.toLowerCase().includes('hello'),
      'File should contain hello world message',
    );
  } finally {
    await rig.cleanup();
  }
});
