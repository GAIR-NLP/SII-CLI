/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from 'node:assert';
import { test } from 'node:test';
import { TestRig } from './test-helper.js';

test('waitForSIIToolCall should detect successful tool calls', async () => {
  const rig = new TestRig();

  try {
    rig.setup('test-waitForSIIToolCall-success');
    rig.createFile('test.txt', 'Hello, world!');

    // Run CLI command that should trigger read_file tool
    rig.run('请读取test.txt文件的内容');

    // Use new telemetry-based verification
    const toolCalled = await rig.waitForSIIToolCall('read_file', {
      timeout: 5000,
      expectSuccess: true,
    });

    assert.ok(
      toolCalled,
      'read_file tool was not called according to telemetry',
    );

    // Optional: Also verify output contains expected content
    const output = rig.getLastOutput();
    assert.ok(
      output.includes('Hello, world!'),
      'Output should contain file content',
    );
  } finally {
    await rig.cleanup();
  }
});

test('waitForSIIToolCall should detect successful write_file tool calls', async () => {
  const rig = new TestRig();

  try {
    rig.setup('test-waitForSIIToolCall-write');

    // Run CLI command that should trigger a successful write_file tool call
    rig.run('请创建一个新文件test.txt，内容是Hello from test');

    // Use new telemetry-based verification for successful tool call
    const toolCalled = await rig.waitForSIIToolCall('write_file', {
      timeout: 5000,
      expectSuccess: true, // write_file tool is available and should succeed
    });

    assert.ok(toolCalled, 'write_file tool call was not detected in telemetry');

    // Verify the file was actually created
    const fileContent = rig.readFile('test.txt');
    assert.ok(
      fileContent.includes('Hello from test'),
      'File should contain expected content',
    );
  } finally {
    await rig.cleanup();
  }
});

test('waitForSIIToolCall should timeout when looking for non-existent tool', async () => {
  const rig = new TestRig();

  try {
    rig.setup('test-waitForSIIToolCall-timeout');
    rig.createFile('test.txt', 'Hello, world!');

    // Run CLI command that will trigger read_file tool
    rig.run('请读取test.txt文件的内容');

    // But look for a non-existent tool - this should timeout
    const toolCalled = await rig.waitForSIIToolCall('non_existent_tool', {
      timeout: 2000, // Short timeout for this test
    });

    assert.ok(!toolCalled, 'non_existent_tool should not have been called');

    // Verify that read_file was actually called (sanity check)
    const readFileCalled = await rig.waitForSIIToolCall('read_file', {
      timeout: 1000,
    });
    assert.ok(readFileCalled, 'read_file tool should have been called');
  } finally {
    await rig.cleanup();
  }
});
