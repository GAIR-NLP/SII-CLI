#!/usr/bin/env node
/**
 * Simple internal benchmark runner for SII CLI core
 * Usage:
 *   node packages/core/scripts/bench-runner.js \
 *     --dataset ./bench.json[.jsonl] \
 *     --models "modelA,modelB" \
 *     --out ./bench-results \
 *     [--turns 8] [--timeoutMs 120000] [--auth auto|gemini|vertex|openai|dair]
 *
 * Dataset format:
 *   - JSON array: [{ id: string, prompt: string, expected?: string }]
 *   - or JSONL with the same shape per line
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Import from core package (built dist is required for local runs)
import {
    AuthType,
    Config,
    executeToolCall,
} from '@gair/sii-cli-core';

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        args[key] = true;
      } else {
        args[key] = next;
        i++;
      }
    }
  }
  return {
    dataset: args.dataset,
    models: (args.models || '').split(',').map((s) => s.trim()).filter(Boolean),
    outDir: args.out || './bench-results',
    turns: Number(args.turns ?? 8),
    timeoutMs: Number(args.timeoutMs ?? 120000),
    auth: (args.auth || 'auto').toLowerCase(),
  };
}

function readDataset(filePath) {
  const text = fs.readFileSync(filePath, 'utf8');
  if (filePath.endsWith('.jsonl')) {
    return text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => JSON.parse(l));
  }
  const data = JSON.parse(text);
  if (Array.isArray(data)) return data;
  throw new Error('Dataset must be an array or JSONL lines');
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function nowIso() {
  return new Date().toISOString();
}

function randomId(prefix = 'run') {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

function detectAuthType(preferred) {
  if (preferred && preferred !== 'auto') {
    switch (preferred) {
      case 'gemini':
        return AuthType.USE_GEMINI;
      case 'vertex':
        return AuthType.USE_VERTEX_AI;
      case 'openai':
        return AuthType.USE_OPENAI;
      case 'dair':
        return AuthType.USE_DAIR;
      default:
        console.warn(`Unknown --auth=${preferred}, falling back to auto`);
    }
  }
  // Heuristics based on env
  if (process.env.SII_OPENAI_API_KEY || process.env.OPENAI_API_KEY) {
    return AuthType.USE_OPENAI;
  }
  if (process.env.SII_DAIR_USERNAME) {
    return AuthType.USE_DAIR;
  }
  if (process.env.GEMINI_API_KEY) {
    return AuthType.USE_GEMINI;
  }
  if (process.env.GOOGLE_API_KEY || (process.env.GOOGLE_CLOUD_PROJECT && process.env.GOOGLE_CLOUD_LOCATION)) {
    return AuthType.USE_VERTEX_AI;
  }
  // Default to Gemini key mode; CLI auth flows are out-of-scope for this script
  return AuthType.USE_GEMINI;
}

function getResponseText(resp) {
  if (resp?.candidates?.length) {
    const c = resp.candidates[0];
    const parts = c?.content?.parts || [];
    // Omit thoughts in headless mode
    const texts = [];
    for (const p of parts) {
      if (p?.thought) continue;
      if (p?.text) texts.push(p.text);
    }
    if (texts.length) return texts.join('');
  }
  return null;
}

async function runOneSample({ config, prompt, promptId, turns, timeoutMs }) {
  const toolRegistry = await config.getToolRegistry();
  const chat = await config.getGeminiClient().getChat();

  const abortController = new AbortController();
  const timer = setTimeout(() => abortController.abort(), timeoutMs);

  let currentMessages = [{ role: 'user', parts: [{ text: prompt }] }];
  let textCollected = '';
  let functionCalls = [];
  let lastUsage = undefined;
  let turnCount = 0;

  const start = Date.now();
  try {
    while (true) {
      turnCount++;
      if (turnCount > turns) {
        return {
          ok: false,
          error: `max_turns_exceeded(${turns})`,
          text: textCollected,
          usage: lastUsage,
          duration_ms: Date.now() - start,
        };
      }

      functionCalls = [];

      const stream = await chat.sendMessageStream(
        {
          message: currentMessages[0]?.parts || [],
          config: {
            abortSignal: abortController.signal,
            tools: [{ functionDeclarations: toolRegistry.getFunctionDeclarations() }],
          },
        },
        promptId,
      );

      for await (const resp of stream) {
        const t = getResponseText(resp);
        if (t) textCollected += t;
        if (resp?.functionCalls?.length) {
          functionCalls.push(...resp.functionCalls);
        }
        if (resp?.usageMetadata) {
          lastUsage = resp.usageMetadata;
        }
      }

      if (functionCalls.length > 0) {
        // Execute tools and send results back
        const parts = [];
        for (const fc of functionCalls) {
          const callId = fc.id ?? `${fc.name}-${Date.now()}`;
          const req = {
            callId,
            name: fc.name,
            args: fc.args ?? {},
            isClientInitiated: false,
            prompt_id: promptId,
          };
          const result = await executeToolCall(
            config,
            req,
            toolRegistry,
            abortController.signal,
          );
          const respParts = Array.isArray(result.responseParts)
            ? result.responseParts
            : [result.responseParts];
          for (const p of respParts) parts.push(p);
        }
        currentMessages = [{ role: 'user', parts }];
        // Loop to next turn
      } else {
        return {
          ok: true,
          error: null,
          text: textCollected,
          usage: lastUsage,
          duration_ms: Date.now() - start,
        };
      }
    }
  } catch (e) {
    const err = e instanceof Error ? e.message : String(e);
    return {
      ok: false,
      error: abortController.signal.aborted ? `aborted:${err}` : err,
      text: textCollected,
      usage: lastUsage,
      duration_ms: Date.now() - start,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function createConfig(model, preferredAuth) {
  const cfg = new Config({
    sessionId: randomId('bench'),
    targetDir: process.cwd(),
    debugMode: false,
    cwd: process.cwd(),
    model,
    maxSessionTurns: 100,
    sessionTokenLimit: 256000,
  });
  await cfg.initialize();
  const authType = detectAuthType(preferredAuth || process.env.SII_AUTH_TYPE || 'auto');
  await cfg.refreshAuth(authType);
  return cfg;
}

function asCsvRow(obj, headers) {
  return headers
    .map((h) => {
      const v = obj[h];
      if (v === null || v === undefined) return '';
      const s = String(v);
      const needsQuote = /[",\n]/.test(s);
      return needsQuote ? '"' + s.replace(/"/g, '""') + '"' : s;
    })
    .join(',');
}

async function main() {
  const args = parseArgs(process.argv);
  if (!args.dataset || args.models.length === 0) {
    console.error('Usage: --dataset <path.json|jsonl> --models "m1,m2" [--out <dir>]');
    process.exit(1);
  }

  const datasetPath = path.resolve(args.dataset);
  const items = readDataset(datasetPath);
  ensureDir(args.outDir);

  const resultsPath = path.join(args.outDir, `results_${Date.now()}.jsonl`);
  const summaryPath = path.join(args.outDir, `summary_${Date.now()}.csv`);
  const jsonl = fs.createWriteStream(resultsPath, { flags: 'a' });

  const csvHeaders = [
    'timestamp',
    'model',
    'id',
    'status',
    'duration_ms',
    'prompt_tokens',
    'candidates_tokens',
    'total_tokens',
    'text_length',
    'error',
  ];
  const csvRows = [csvHeaders.join(',')];

  for (const model of args.models) {
    console.log(`[bench] model=${model} items=${items.length}`);
    const config = await createConfig(model, args.auth);

    for (const it of items) {
      const id = it.id || randomId('item');
      const prompt = it.prompt ?? it.input ?? it.question;
      if (!prompt) {
        console.warn(`[skip] ${id}: empty prompt`);
        continue;
      }
      const promptId = `${model}:${id}`;

      const result = await runOneSample({
        config,
        prompt,
        promptId,
        turns: args.turns,
        timeoutMs: args.timeoutMs,
      });

      const record = {
        timestamp: nowIso(),
        model,
        id,
        prompt,
        duration_ms: result.duration_ms,
        status: result.ok ? 'ok' : 'error',
        error: result.error,
        text: result.text,
        usage: result.usage || null,
      };
      jsonl.write(JSON.stringify(record) + '\n');

      const usage = result.usage || {};
      const row = {
        timestamp: record.timestamp,
        model,
        id,
        status: record.status,
        duration_ms: record.duration_ms,
        prompt_tokens: usage.promptTokenCount ?? '',
        candidates_tokens: usage.candidatesTokenCount ?? '',
        total_tokens: usage.totalTokenCount ?? '',
        text_length: record.text ? record.text.length : 0,
        error: record.error || '',
      };
      csvRows.push(asCsvRow(row, csvHeaders));
      console.log(`[done] ${promptId} status=${record.status} dur=${record.duration_ms}ms tokens=${usage.totalTokenCount ?? ''}`);
    }
  }

  jsonl.end();
  fs.writeFileSync(summaryPath, csvRows.join(os.EOL), 'utf8');
  console.log(`\nResults:`);
  console.log(`  JSONL: ${resultsPath}`);
  console.log(`  CSV  : ${summaryPath}`);
}

// Run
main().catch((e) => {
  console.error('Benchmark runner failed:', e);
  process.exit(1);
});
