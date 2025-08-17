/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { strict as assert } from 'assert';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { test } from 'node:test';
import { tmpdir } from 'os';
import { join } from 'path';
import { env } from 'process';

// Mock TestRig class for testing telemetry validation without API calls
class MockTestRig {
  constructor() {
    this.testDir = null;
    this.telemetryFile = null;
  }

  setup(testName) {
    this.testName = testName;
    const sanitizedName = testName.toLowerCase().replace(/[^a-z0-9]/g, '-');
    this.testDir = join(tmpdir(), `mock-test-${sanitizedName}-${Date.now()}`);
    mkdirSync(this.testDir, { recursive: true });
    this.telemetryFile = join(this.testDir, 'telemetry.log');
  }

  // Simulate a CLI run by creating mock telemetry data
  simulateRun(toolCalls = []) {
    const telemetryEntries = toolCalls.map((toolCall) => ({
      timestamp: new Date().toISOString(),
      body: `Tool call: ${toolCall.name}. Success: ${toolCall.success}. Duration: ${toolCall.duration_ms}ms.`,
      attributes: {
        'event.name': 'sii-cli.tool_call',
        'event.timestamp': new Date().toISOString(),
        prompt_id: toolCall.prompt_id || 'mock-prompt-123',
        function_name: toolCall.name,
        function_args: toolCall.args || '{}',
        success: toolCall.success,
        duration_ms: toolCall.duration_ms || 100,
      },
    }));

    // Write telemetry data to file in the expected format
    const logContent = telemetryEntries
      .map((entry) => JSON.stringify(entry, null, 2))
      .join('\n');

    writeFileSync(this.telemetryFile, logContent);

    return `Mock CLI output for ${this.testName}`;
  }

  // Copy the readToolLogs implementation from test-helper.js
  readToolLogs() {
    const logFilePath = this.telemetryFile;

    if (!logFilePath) {
      console.warn(`Telemetry file not set`);
      return [];
    }

    try {
      const content = readFileSync(logFilePath, 'utf-8');

      // Split the content into individual JSON objects
      const jsonObjects = content
        .split(/}\s*\n\s*{/)
        .map((obj, index, array) => {
          if (index > 0) obj = '{' + obj;
          if (index < array.length - 1) obj = obj + '}';
          return obj.trim();
        })
        .filter((obj) => obj);

      const logs = [];

      for (const jsonStr of jsonObjects) {
        try {
          const logData = JSON.parse(jsonStr);
          // Look for tool call logs - adapted for sii-cli
          if (
            logData.attributes &&
            logData.attributes['event.name'] === 'sii-cli.tool_call'
          ) {
            const toolName = logData.attributes.function_name;
            logs.push({
              toolRequest: {
                name: toolName,
                args: logData.attributes.function_args,
                success: logData.attributes.success,
                duration_ms: logData.attributes.duration_ms,
              },
            });
          }
        } catch (_e) {
          // Skip objects that aren't valid JSON
          if (env.VERBOSE === 'true') {
            console.error('Failed to parse telemetry object:', _e.message);
          }
        }
      }

      return logs;
    } catch (_e) {
      // File doesn't exist or can't be read
      return [];
    }
  }

  async waitForToolCall(toolName, timeout = 5000) {
    return this.poll(
      () => {
        const toolLogs = this.readToolLogs();
        return toolLogs.some((log) => log.toolRequest.name === toolName);
      },
      timeout,
      100,
    );
  }

  async poll(predicate, timeout, interval) {
    const startTime = Date.now();
    let attempts = 0;
    while (Date.now() - startTime < timeout) {
      attempts++;
      const result = predicate();
      if (result) {
        return true;
      }
      await new Promise((resolve) => setTimeout(resolve, interval));
    }
    return false;
  }

  cleanup() {
    if (this.testDir) {
      rmSync(this.testDir, { recursive: true, force: true });
    }
  }
}

// Helper functions from test-helper.js
function createToolCallErrorMessage(expectedTools, foundTools, result) {
  const expectedStr = Array.isArray(expectedTools)
    ? expectedTools.join(' or ')
    : expectedTools;
  return (
    `Expected to find ${expectedStr} tool call(s). ` +
    `Found: ${foundTools.length > 0 ? foundTools.join(', ') : 'none'}. ` +
    `Output preview: ${result ? result.substring(0, 200) + '...' : 'no output'}`
  );
}

function printDebugInfo(rig, result, context = {}) {
  console.error('Test failed - Debug info:');
  console.error('Result length:', result.length);
  console.error('Result (first 500 chars):', result.substring(0, 500));

  Object.entries(context).forEach(([key, value]) => {
    console.error(`${key}:`, value);
  });

  const allTools = rig.readToolLogs();
  console.error(
    'All tool calls found:',
    allTools.map((t) => t.toolRequest.name),
  );

  return allTools;
}

// Test cases
test('should validate successful tool call', async (t) => {
  const rig = new MockTestRig();
  rig.setup(t.name);

  try {
    // Simulate a successful write_file tool call
    const result = rig.simulateRun([
      {
        name: 'write_file',
        args: '{"path": "test.txt", "content": "Hello World"}',
        success: true,
        duration_ms: 150,
        prompt_id: 'test-prompt-123',
      },
    ]);

    const foundToolCall = await rig.waitForToolCall('write_file');

    if (!foundToolCall) {
      printDebugInfo(rig, result);
    }

    const allTools = rig.readToolLogs();
    assert.ok(
      foundToolCall,
      createToolCallErrorMessage(
        'write_file',
        allTools.map((t) => t.toolRequest.name),
        result,
      ),
    );

    // Verify tool call details
    const writeFileCall = allTools.find(
      (t) => t.toolRequest.name === 'write_file',
    );
    assert.ok(writeFileCall, 'Should find write_file tool call');
    assert.strictEqual(
      writeFileCall.toolRequest.success,
      true,
      'Tool call should be successful',
    );
    assert.strictEqual(
      writeFileCall.toolRequest.duration_ms,
      150,
      'Duration should match',
    );

    console.log('[OK] Tool call validation test passed');
  } finally {
    rig.cleanup();
  }
});

test('should validate multiple tool calls', async (t) => {
  const rig = new MockTestRig();
  rig.setup(t.name);

  try {
    // Simulate multiple tool calls
    const result = rig.simulateRun([
      {
        name: 'write_file',
        args: '{"path": "file1.txt", "content": "Content 1"}',
        success: true,
        duration_ms: 120,
        prompt_id: 'test-prompt-multi-1',
      },
      {
        name: 'read_file',
        args: '{"path": "file1.txt"}',
        success: true,
        duration_ms: 80,
        prompt_id: 'test-prompt-multi-2',
      },
      {
        name: 'write_file',
        args: '{"path": "file2.txt", "content": "Content 2"}',
        success: true,
        duration_ms: 110,
        prompt_id: 'test-prompt-multi-3',
      },
    ]);

    // Verify all tool calls are found
    const foundWriteFile = await rig.waitForToolCall('write_file');
    const foundReadFile = await rig.waitForToolCall('read_file');

    assert.ok(foundWriteFile, 'Should find write_file tool call');
    assert.ok(foundReadFile, 'Should find read_file tool call');

    const allTools = rig.readToolLogs();
    assert.strictEqual(allTools.length, 3, 'Should have 3 tool calls');

    // Verify specific tool calls
    const writeFileCalls = allTools.filter(
      (t) => t.toolRequest.name === 'write_file',
    );
    const readFileCalls = allTools.filter(
      (t) => t.toolRequest.name === 'read_file',
    );

    assert.strictEqual(
      writeFileCalls.length,
      2,
      'Should have 2 write_file calls',
    );
    assert.strictEqual(readFileCalls.length, 1, 'Should have 1 read_file call');

    console.log('[OK] Multiple tool calls validation test passed');
  } finally {
    rig.cleanup();
  }
});

test('should handle failed tool calls', async (t) => {
  const rig = new MockTestRig();
  rig.setup(t.name);

  try {
    // Simulate a failed tool call
    const result = rig.simulateRun([
      {
        name: 'read_file',
        args: '{"path": "nonexistent.txt"}',
        success: false,
        duration_ms: 50,
        prompt_id: 'test-prompt-fail',
      },
    ]);

    const foundToolCall = await rig.waitForToolCall('read_file');
    assert.ok(
      foundToolCall,
      'Should find read_file tool call even if it failed',
    );

    const allTools = rig.readToolLogs();
    const readFileCall = allTools.find(
      (t) => t.toolRequest.name === 'read_file',
    );

    assert.ok(readFileCall, 'Should find read_file tool call');
    assert.strictEqual(
      readFileCall.toolRequest.success,
      false,
      'Tool call should be marked as failed',
    );
    assert.strictEqual(
      readFileCall.toolRequest.duration_ms,
      50,
      'Duration should match',
    );

    console.log('[OK] Failed tool call validation test passed');
  } finally {
    rig.cleanup();
  }
});

test('should handle malformed telemetry data gracefully', async (t) => {
  const rig = new MockTestRig();
  rig.setup(t.name);

  try {
    // Write malformed telemetry data
    const malformedContent = `{
  "timestamp": "2025-08-05T10:30:00.000Z",
  "attributes": {
    "event.name": "sii-cli.tool_call",
    "function_name": "write_file",
    "success": true,
    "duration_ms": 90
  }
}
{ invalid json here }
{
  "timestamp": "2025-08-05T10:30:01.000Z",
  "attributes": {
    "event.name": "sii-cli.tool_call",
    "function_name": "read_file",
    "success": true,
    "duration_ms": 100
  }
}`;

    writeFileSync(rig.telemetryFile, malformedContent);

    const allTools = rig.readToolLogs();

    // Should parse valid entries and skip malformed ones
    assert.strictEqual(allTools.length, 2, 'Should parse 2 valid tool calls');
    assert.strictEqual(allTools[0].toolRequest.name, 'write_file');
    assert.strictEqual(allTools[1].toolRequest.name, 'read_file');

    console.log('[OK] Malformed data handling test passed');
  } finally {
    rig.cleanup();
  }
});
