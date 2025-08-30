/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Type } from '@google/genai';
import { spawn } from 'child_process';
import fs, { createReadStream, promises as fsPromises } from 'fs';
import { globIterate } from 'glob';
import { EOL, cpus } from 'os';
import path from 'path';
import { Config } from '../config/config.js';
import { getErrorMessage, isNodeError } from '../utils/errors.js';
import { isGitRepository } from '../utils/gitUtils.js';
import { makeRelative, shortenPath } from '../utils/paths.js';
import { SchemaValidator } from '../utils/schemaValidator.js';
import { BaseTool, Icon, ToolResult } from './tools.js';

// --- Interfaces ---

/**
 * Parameters for the GrepTool
 */
export interface GrepToolParams {
  /**
   * The regular expression pattern to search for in file contents
   */
  pattern: string;

  /**
   * The directory to search in (optional, defaults to current directory relative to root)
   */
  path?: string;

  /**
   * File patterns to include in the search (e.g. ["*.js", "*.ts"], ["*.{ts,tsx}", "*.jsx"])
   * Each pattern will be searched separately and results will be merged
   */
  include?: string[];

  /**
   * Maximum number of results to return per file pattern (default: 20)
   * Helps prevent overwhelming results for broad searches
   */
  limit?: number;

  /**
   * Maximum total number of results across all patterns (default: 100)
   * Provides overall result limit regardless of pattern count
   */
  totalLimit?: number;

  /**
   * Number of results to skip (for pagination, default: 0)
   * Use with limit to implement pagination: offset=0,limit=20 for page 1, offset=20,limit=20 for page 2
   */
  offset?: number;
}

/**
 * Result object for a single grep match
 */
interface GrepMatch {
  filePath: string;
  lineNumber: number;
  line: string;
}

/**
 * Enhanced grep result with pagination metadata
 */
interface GrepResult {
  matches: GrepMatch[];
  metadata: {
    totalMatches: number;
    returnedMatches: number;
    hasMore: boolean;
    currentOffset: number;
    patternsSearched: string[];
    searchSummary: string;
  };
}

interface SearchResults {
  matches: GrepMatch[];
  processedFiles: number;
  skippedFiles: number;
}



// --- GrepLogic Class ---

/**
 * Implementation of the Grep tool logic (moved from CLI)
 */
export class GrepTool extends BaseTool<GrepToolParams, ToolResult> {
  static readonly Name = 'search_file_content'; // Keep static name

  constructor(private readonly config: Config) {
    super(
      GrepTool.Name,
      'SearchText',
      'Searches for a regular expression pattern within the content of files in a specified directory (or current working directory). Can filter files by a glob pattern. Returns the lines containing matches, along with their file paths and line numbers.',
      Icon.Regex,
      {
        properties: {
          pattern: {
            description:
              "The regular expression (regex) pattern to search for within file contents (e.g., 'function\\s+myFunction', 'import\\s+\\{.*\\}\\s+from\\s+.*').",
            type: Type.STRING,
          },
          path: {
            description:
              'Optional: The absolute path to the directory to search within. If omitted, searches the current working directory.',
            type: Type.STRING,
          },
          include: {
            description:
              "Optional: Array of glob patterns to filter which files are searched (e.g., ['*.js', '*.ts'], ['*.{ts,tsx}', 'src/**']). Each pattern is searched separately and results are merged. If omitted, searches all files (respecting potential global ignores).",
            type: Type.ARRAY,
            items: { type: Type.STRING, minLength: '1' },
          },
          limit: {
            description:
              'Optional: Maximum number of results to return per file pattern (default: 20). Helps prevent overwhelming results for broad searches.',
            type: Type.NUMBER,
          },
          totalLimit: {
            description:
              'Optional: Maximum total number of results across all patterns (default: 100). Provides overall result limit regardless of pattern count.',
            type: Type.NUMBER,
          },
          offset: {
            description:
              'Optional: Number of results to skip for pagination (default: 0). Use with limit to implement pagination: offset=0,limit=20 for page 1, offset=20,limit=20 for page 2.',
            type: Type.NUMBER,
          },
        },
        required: ['pattern'],
        type: Type.OBJECT,
      },
    );
  }

  // --- Validation Methods ---

  /**
   * Checks if a path is within the root directory and resolves it.
   * @param relativePath Path relative to the root directory (or undefined for root).
   * @returns The absolute path if valid and exists.
   * @throws {Error} If path is outside root, doesn't exist, or isn't a directory.
   */
  private resolveAndValidatePath(relativePath?: string): string {
    const targetPath = path.resolve(
      this.config.getTargetDir(),
      relativePath || '.',
    );

    // Security Check: Ensure the resolved path is still within the root directory.
    if (
      !targetPath.startsWith(this.config.getTargetDir()) &&
      targetPath !== this.config.getTargetDir()
    ) {
      throw new Error(
        `Path validation failed: Attempted path "${relativePath || '.'}" resolves outside the allowed root directory "${this.config.getTargetDir()}".`,
      );
    }

    // Check existence and type after resolving
    try {
      const stats = fs.statSync(targetPath);
      if (!stats.isDirectory()) {
        throw new Error(`Path is not a directory: ${targetPath}`);
      }
    } catch (error: unknown) {
      if (isNodeError(error) && error.code === 'ENOENT') {
        throw new Error(`Path does not exist: ${targetPath}`);
      }
      throw new Error(`Failed to access path stats for ${targetPath}: ${getErrorMessage(error)}`);
    }

    return targetPath;
  }

  /**
   * Validates the parameters for the tool
   * @param params Parameters to validate
   * @returns An error message string if invalid, null otherwise
   */
  validateToolParams(params: GrepToolParams): string | null {
    const errors = SchemaValidator.validate(this.schema.parameters, params);
    if (errors) {
      return errors;
    }

    try {
      new RegExp(params.pattern);
    } catch (error) {
      return `Invalid regular expression pattern provided: ${params.pattern}. Error: ${getErrorMessage(error)}`;
    }

    try {
      this.resolveAndValidatePath(params.path);
    } catch (error) {
      return getErrorMessage(error);
    }

    return null; // Parameters are valid
  }

  // --- Core Execution ---

  /**
   * Executes the grep search with the given parameters
   * @param params Parameters for the grep search
   * @returns Result of the grep search
   */
  async execute(
    params: GrepToolParams,
    signal: AbortSignal,
    updateOutput?: (output: string) => void,
  ): Promise<ToolResult> {
    const validationError = this.validateToolParams(params);
    if (validationError) {
      return {
        llmContent: `Error: Invalid parameters provided. Reason: ${validationError}`,
        returnDisplay: `Model provided invalid parameters. Error: ${validationError}`,
      };
    }

    let searchDirAbs: string;
    try {
      searchDirAbs = this.resolveAndValidatePath(params.path);
      const searchDirDisplay = params.path || '.';

      // 使用增强搜索功能，支持多模式和分页
      const searchResult: GrepResult = await this.executeWithTimeout(
        async (timeoutSignal) => {
          return await this.performEnhancedSearch({
            ...params,
            path: searchDirAbs
          });
        },
        {
          toolName: 'SearchText',
          operationDescription: `Searching for pattern "${params.pattern}" in ${searchDirDisplay}`,
          timeoutConfig: {
            warningThreshold: 3 * 60 * 1000, // 3分钟警告
            userInteractionThreshold: 15 * 60 * 1000, // 15分钟用户交互询问（搜索可能需要更长时间）
            progressReportInterval: 30 * 1000, // 30秒进度报告
            userInteractionInterval: 10 * 60 * 1000, // 10分钟后续询问间隔
          },
          signal,
          updateOutput,
        },
      );

      const { matches, metadata } = searchResult;

      if (matches.length === 0) {
        const noMatchMsg = `No matches found for pattern "${params.pattern}" in path "${searchDirDisplay}"${params.include ? ` (filter: [${params.include.join(', ')}])` : ''}.`;
        return { llmContent: noMatchMsg, returnDisplay: `No matches found` };
      }

      const matchesByFile = matches.reduce(
        (acc: Record<string, GrepMatch[]>, match) => {
          const relativeFilePath =
            path.relative(
              searchDirAbs,
              path.resolve(searchDirAbs, match.filePath),
            ) || path.basename(match.filePath);
          if (!acc[relativeFilePath]) {
            acc[relativeFilePath] = [];
          }
          acc[relativeFilePath].push(match);
          acc[relativeFilePath].sort((a, b) => a.lineNumber - b.lineNumber);
          return acc;
        },
        {} as Record<string, GrepMatch[]>,
      );

      const matchCount = matches.length;
      const matchTerm = matchCount === 1 ? 'match' : 'matches';

      // 构建包含分页信息的内容
      let llmContent = `${metadata.searchSummary}\n---\n`;

      for (const filePath in matchesByFile) {
        llmContent += `File: ${filePath}\n`;
        matchesByFile[filePath].forEach((match) => {
          const trimmedLine = match.line.trim();
          llmContent += `L${match.lineNumber}: ${trimmedLine}\n`;
        });
        llmContent += '---\n';
      }

      // 添加分页提示
      if (metadata.hasMore) {
        const nextOffset = metadata.currentOffset + matchCount;
        llmContent += `\nMore results available. To see next batch, use: offset=${nextOffset}, limit=${params.limit || 20}`;
      }

      return {
        llmContent: llmContent.trim(),
        returnDisplay: `Found ${metadata.totalMatches} total ${metadata.totalMatches === 1 ? 'match' : 'matches'} (showing ${matchCount})`,
      };
    } catch (error) {
      console.error(`Error during GrepLogic execution: ${error}`);
      const errorMessage = getErrorMessage(error);
      return {
        llmContent: `Error during grep search operation: ${errorMessage}`,
        returnDisplay: `Error: ${errorMessage}`,
      };
    }
  }

  // --- Grep Implementation Logic ---

  /**
   * Checks if a command is available in the system's PATH.
   * @param {string} command The command name (e.g., 'git', 'grep').
   * @returns {Promise<boolean>} True if the command is available, false otherwise.
   */
  private isCommandAvailable(command: string): Promise<boolean> {
    return new Promise((resolve) => {
      const checkCommand = process.platform === 'win32' ? 'where' : 'command';
      const checkArgs =
        process.platform === 'win32' ? [command] : ['-v', command];
      try {
        const child = spawn(checkCommand, checkArgs, {
          stdio: 'ignore',
          shell: process.platform === 'win32',
        });
        child.on('close', (code) => resolve(code === 0));
        child.on('error', () => resolve(false));
      } catch {
        resolve(false);
      }
    });
  }

  /**
   * Executes a search command with proper signal handling and error management.
   * @param command The command to execute (e.g., 'rg', 'ag', 'grep')
   * @param args Command arguments
   * @param cwd Working directory
   * @param signal Abort signal for cancellation
   * @returns Promise resolving to command output
   */
  private executeSearchCommand(
    command: string,
    args: string[],
    cwd: string,
    signal: AbortSignal,
  ): Promise<string> {
    return new Promise((resolve, reject) => {
      const child = spawn(command, args, {
        cwd,
        windowsHide: true,
      });

      const stdoutChunks: Buffer[] = [];
      const stderrChunks: Buffer[] = [];

      const onData = (chunk: Buffer) => stdoutChunks.push(chunk);
      const onStderr = (chunk: Buffer) => {
        const stderrStr = chunk.toString();
        // Suppress common harmless stderr messages for all tools
        if (
          !stderrStr.includes('Permission denied') &&
          !stderrStr.includes('Is a directory') &&
          !stderrStr.includes('No such file or directory')
        ) {
          stderrChunks.push(chunk);
        }
      };

      const onError = (err: Error) => {
        cleanup();
        reject(new Error(`Failed to start ${command}: ${err.message}`));
      };

      const onClose = (code: number | null) => {
        const stdoutData = Buffer.concat(stdoutChunks).toString('utf8');
        const stderrData = Buffer.concat(stderrChunks).toString('utf8').trim();
        cleanup();

        if (code === 0) {
          resolve(stdoutData);
        } else if (code === 1) {
          resolve(''); // No matches found
        } else {
          if (stderrData) {
            reject(new Error(`${command} exited with code ${code}: ${stderrData}`));
          } else {
            resolve(''); // Exit code > 1 but no stderr, likely just suppressed errors
          }
        }
      };

      const onAbort = () => {
        cleanup();
        child.kill('SIGTERM');
        reject(new Error(`${command} search was aborted`));
      };

      const cleanup = () => {
        child.stdout.removeListener('data', onData);
        child.stderr.removeListener('data', onStderr);
        child.removeListener('error', onError);
        child.removeListener('close', onClose);
        signal.removeEventListener('abort', onAbort);
        if (child.connected) {
          child.disconnect();
        }
      };

      // Set up signal handling for cancellation
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort);

      child.stdout.on('data', onData);
      child.stderr.on('data', onStderr);
      child.on('error', onError);
      child.on('close', onClose);
    });
  }

  /**
   * Processes files in parallel with proper resource management and streaming for large files.
   * @param filesIterator Iterator of file paths to process
   * @param regex Regular expression to search for
   * @param basePath Base path for relative path calculation
   * @param signal Abort signal for cancellation
   * @returns Promise resolving to search results with statistics
   */
  private async processFilesInParallel(
    filesIterator: AsyncIterable<string>,
    regex: RegExp,
    basePath: string,
    signal: AbortSignal,
  ): Promise<SearchResults> {
  // Default concurrency: 2 * number of CPU cores, min 2. Can be overridden via SII_GREP_CONCURRENT_FILES.
  const envConcurrent = process.env.SII_GREP_CONCURRENT_FILES;
  const DEFAULT_CONCURRENT = Math.max(2, Math.floor(cpus().length * 2));
  const parsedConcurrent = envConcurrent ? Number(envConcurrent) : NaN;
  const CONCURRENT_FILES = !isNaN(parsedConcurrent) && parsedConcurrent > 0
    ? Math.min(parsedConcurrent, 50) // Cap at 50 to prevent resource exhaustion
    : DEFAULT_CONCURRENT;

  // Allow overriding max file size via environment variable (bytes). If not set,
  // we don't skip large files by default and will stream them instead.
  const envMaxFileSize = process.env.SII_GREP_MAX_FILE_SIZE_BYTES;
  const parsedMaxFileSize = envMaxFileSize ? Number(envMaxFileSize) : NaN;
  const MAX_FILE_SIZE = !isNaN(parsedMaxFileSize) && parsedMaxFileSize > 0
    ? parsedMaxFileSize
    : Number.POSITIVE_INFINITY;
  const STREAM_THRESHOLD = 5 * 1024 * 1024; // Use streaming for files > 5MB

    let processedFiles = 0;
    let skippedFiles = 0;
    const allMatches: GrepMatch[] = [];
    const processingPromises: Promise<void>[] = [];
    let activeProcesses = 0;
    const waiters: (() => void)[] = [];
    const startTime = Date.now();

    const acquireSemaphore = async (): Promise<void> => {
      if (activeProcesses < CONCURRENT_FILES) {
        activeProcesses++;
        return;
      }

      await new Promise<void>((resolve) => {
        waiters.push(() => {
          activeProcesses++;
          resolve();
        });
      });
    };

    const releaseSemaphore = (): void => {
      activeProcesses--;
      const next = waiters.shift();
      if (next) next();
    };

    for await (const filePath of filesIterator) {
      const fileAbsolutePath = filePath as string;

      // Check for abort signal
      if (signal.aborted) {
        throw new Error('Search operation was aborted');
      }

      await acquireSemaphore();

      const processPromise = this.processFileWithStreaming(
        fileAbsolutePath,
        regex,
        basePath,
        MAX_FILE_SIZE,
        STREAM_THRESHOLD,
        signal
      ).then((result) => {
        if (result.matches.length > 0) {
          allMatches.push(...result.matches);
        }
        if (result.processed) {
          processedFiles++;
        } else {
          skippedFiles++;
        }
        releaseSemaphore();
      }).catch((error) => {
        console.debug(`GrepLogic: Error processing ${fileAbsolutePath}: ${getErrorMessage(error)}`);
        skippedFiles++;
        releaseSemaphore();
      });

      processingPromises.push(processPromise);

      // Log progress every 100 files
      if ((processedFiles + skippedFiles) % 100 === 0) {
        console.debug(`GrepLogic: Queued ${processedFiles + skippedFiles} files, found ${allMatches.length} matches so far...`);
      }
    }

    // Wait for all processing to complete
    await Promise.all(processingPromises);

    const duration = Date.now() - startTime;
    console.debug(`GrepLogic: JavaScript fallback completed in ${duration}ms. Processed: ${processedFiles}, Skipped: ${skippedFiles}, Matches: ${allMatches.length}, Concurrency: ${CONCURRENT_FILES}`);

    return {
      matches: allMatches,
      processedFiles,
      skippedFiles,
    };
  }

  /**
   * Processes a single file with streaming support for large files.
   * @param filePath Absolute path to the file
   * @param regex Regular expression to search for
   * @param basePath Base path for relative path calculation
   * @param maxFileSize Maximum file size to process
   * @param streamThreshold File size threshold for using streaming
   * @param signal Abort signal for cancellation
   * @returns Promise resolving to file processing result
   */
  private async processFileWithStreaming(
    filePath: string,
    regex: RegExp,
    basePath: string,
    maxFileSize: number,
    streamThreshold: number,
    signal: AbortSignal,
  ): Promise<{ matches: GrepMatch[]; processed: boolean }> {
    try {
      // Pre-check file size and type
      const stats = await fsPromises.stat(filePath);

      if (stats.size > maxFileSize) {
        console.debug(`GrepLogic: Skipping large file (${(stats.size / (1024 * 1024)).toFixed(2)}MB): ${filePath}`);
        return { matches: [], processed: false };
      }

      // Quick binary file detection based on extension
      const ext = path.extname(filePath).toLowerCase();
      const binaryExtensions = [
        '.exe', '.dll', '.so', '.dylib', '.bin', '.obj', '.o', '.a', '.lib',
        '.zip', '.tar', '.gz', '.bz2', '.xz', '.7z', '.rar',
        '.jpg', '.jpeg', '.png', '.gif', '.bmp', '.ico', '.tiff', '.webp',
        '.mp3', '.mp4', '.avi', '.mov', '.wmv', '.flv', '.wav', '.ogg',
        '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
        '.wasm', '.pyc', '.pyo', '.class', '.jar', '.war'
      ];

      if (binaryExtensions.includes(ext)) {
        return { matches: [], processed: false };
      }

      // Use streaming for large files, direct read for small files
      const matches = stats.size > streamThreshold
        ? await this.searchFileStream(filePath, regex, basePath, signal)
        : await this.searchFileMemory(filePath, regex, basePath, signal);

      return { matches, processed: true };
    } catch (error: unknown) {
      if (isNodeError(error) && error.code === 'ENOENT') {
        // File disappeared during processing, not an error
        return { matches: [], processed: false };
      }
      throw error;
    }
  }

  /**
   * Searches a file using streaming (for large files).
   * @param filePath Absolute path to the file
   * @param regex Regular expression to search for
   * @param basePath Base path for relative path calculation
   * @param signal Abort signal for cancellation
   * @returns Promise resolving to array of matches
   */
  private async searchFileStream(
    filePath: string,
    regex: RegExp,
    basePath: string,
    signal: AbortSignal,
  ): Promise<GrepMatch[]> {
    const matches: GrepMatch[] = [];
    const stream = createReadStream(filePath, { encoding: 'utf8' });
    const relativePath = path.relative(basePath, filePath) || path.basename(filePath);

    let leftover = '';
    let lineNumber = 0;

    const onData = (chunk: string | Buffer) => {
      const chunkStr = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      leftover += chunkStr;
      let idx: number;
      while ((idx = leftover.indexOf('\n')) !== -1) {
        let line = leftover.substring(0, idx);
        // Remove optional CR
        if (line.endsWith('\r')) line = line.substring(0, line.length - 1);
        leftover = leftover.substring(idx + 1);
        lineNumber++;
        try {
          if (regex.test(line)) {
            matches.push({ filePath: relativePath, lineNumber, line });
          }
        } catch (e) {
          // ignore regex errors per-line
        }
      }
    };

    const onEnd = () => {
      if (leftover.length > 0) {
        lineNumber++;
        const line = leftover;
        if (regex.test(line)) {
          matches.push({ filePath: relativePath, lineNumber, line });
        }
      }
    };

    const abortHandler = () => {
      stream.destroy(new Error('Search operation was aborted'));
    };

    return await new Promise<GrepMatch[]>((resolve, reject) => {
      const onEndHandler = () => {
        try {
          onEnd();
          cleanup();
          resolve(matches);
        } catch (e) {
          cleanup();
          reject(e);
        }
      };

      const onErrorHandler = (err: Error) => {
        cleanup();
        reject(err);
      };

      const cleanup = () => {
        signal.removeEventListener('abort', abortHandler);
        stream.removeListener('data', onData);
        stream.removeListener('end', onEndHandler);
        stream.removeListener('error', onErrorHandler);
        try { stream.destroy(); } catch {}
      };

      signal.addEventListener('abort', abortHandler);
      stream.on('data', onData);
      stream.on('end', onEndHandler);
      stream.on('close', () => {
        // close is handled by end or destroy
      });
      stream.on('error', onErrorHandler);
    });
  }

  /**
   * Searches a file by loading it into memory (for small files).
   * @param filePath Absolute path to the file
   * @param regex Regular expression to search for
   * @param basePath Base path for relative path calculation
   * @param signal Abort signal for cancellation
   * @returns Promise resolving to array of matches
   */
  private async searchFileMemory(
    filePath: string,
    regex: RegExp,
    basePath: string,
    signal: AbortSignal,
  ): Promise<GrepMatch[]> {
    if (signal.aborted) {
      throw new Error('Search operation was aborted');
    }

    const content = await fsPromises.readFile(filePath, 'utf8');
    const lines = content.split(/\r?\n/);
    const matches: GrepMatch[] = [];
    const relativePath = path.relative(basePath, filePath) || path.basename(filePath);

    lines.forEach((line, index) => {
      if (regex.test(line)) {
        matches.push({
          filePath: relativePath,
          lineNumber: index + 1,
          line,
        });
      }
    });

    return matches;
  }

  /**
   * Parses the standard output of grep-like commands (git grep, system grep).
   * Expects format: filePath:lineNumber:lineContent
   * Handles colons within file paths and line content correctly.
   * @param {string} output The raw stdout string.
   * @param {string} basePath The absolute directory the search was run from, for relative paths.
   * @returns {GrepMatch[]} Array of match objects.
   */
  private parseGrepOutput(output: string, basePath: string): GrepMatch[] {
    const results: GrepMatch[] = [];
    if (!output) return results;

    const lines = output.split(EOL); // Use OS-specific end-of-line

    for (const line of lines) {
      if (!line.trim()) continue;

      // Find the index of the first colon.
      const firstColonIndex = line.indexOf(':');
      if (firstColonIndex === -1) continue; // Malformed

      // Find the index of the second colon, searching *after* the first one.
      const secondColonIndex = line.indexOf(':', firstColonIndex + 1);
      if (secondColonIndex === -1) continue; // Malformed

      // Extract parts based on the found colon indices
      const filePathRaw = line.substring(0, firstColonIndex);
      const lineNumberStr = line.substring(
        firstColonIndex + 1,
        secondColonIndex,
      );
      const lineContent = line.substring(secondColonIndex + 1);

      const lineNumber = parseInt(lineNumberStr, 10);

      if (!isNaN(lineNumber)) {
        const absoluteFilePath = path.resolve(basePath, filePathRaw);
        const relativeFilePath = path.relative(basePath, absoluteFilePath);

        results.push({
          filePath: relativeFilePath || path.basename(absoluteFilePath),
          lineNumber,
          line: lineContent,
        });
      }
    }
    return results;
  }

  /**
   * 执行增强的搜索，支持多模式、分页和结果限制
   */
  private async performEnhancedSearch(params: GrepToolParams & { path: string }): Promise<GrepResult> {
    const {
      pattern,
      path: searchDirAbs,
      include = [],
      limit = 20,
      totalLimit = 100,
      offset = 0
    } = params;

    // 执行搜索（按模式分别执行以便做每模式限制）
    const patternsToUse = include.length > 0 ? include : ['**/*'];
    const controller = new AbortController();
    const signal = controller.signal;

    const perPatternMatches: GrepMatch[][] = [];
    for (const pat of patternsToUse) {
      const matches = await this.performSinglePatternSearch({
        pattern,
        path: searchDirAbs,
        include: pat === '**/*' ? undefined : pat,
        signal,
      });
      // 每个模式内做稳定排序：按 filePath、lineNumber，保证分页稳定
      matches.sort((a, b) =>
        a.filePath === b.filePath
          ? a.lineNumber - b.lineNumber
          : a.filePath.localeCompare(b.filePath),
      );
      perPatternMatches.push(matches);
    }

    // 计算总匹配数（合并去重）
    const seen = new Set<string>();
    let totalMatches = 0;
    for (const list of perPatternMatches) {
      for (const m of list) {
        const key = `${m.filePath}:${m.lineNumber}:${m.line}`;
        if (!seen.has(key)) {
          seen.add(key);
          totalMatches++;
        }
      }
    }

    // 依据 offset 做跳过，并用“轮询合并”保证各模式公平，同时执行每模式 limit 与 totalLimit
    const results: GrepMatch[] = [];
    const perPatternIndex = new Array(perPatternMatches.length).fill(0);
    const perPatternCount = new Array(perPatternMatches.length).fill(0);
    const maxPerPattern = limit > 0 ? limit : Number.POSITIVE_INFINITY;
    const maxTotal = totalLimit > 0 ? totalLimit : Number.POSITIVE_INFINITY;

    // 为了高效跳过 offset，先顺序遍历并丢弃 offset 条（按照轮询顺序）
    let skipped = 0;
    const used = new Set<string>();
    while (skipped < offset) {
      let progressed = false;
      for (let i = 0; i < perPatternMatches.length && skipped < offset; i++) {
        // 若已达到每模式上限，只用于跳过阶段仍需推进索引
        const idx = perPatternIndex[i];
        const list = perPatternMatches[i];
        if (idx >= list.length) continue;
        perPatternIndex[i] = idx + 1;
        skipped++;
        progressed = true;
      }
      if (!progressed) break; // 所有用尽
    }

    // 重复去重集合与返回阶段的公平轮询
    const emittedKeys = new Set<string>();
    while (results.length < maxTotal) {
      let anyAdded = false;
      for (let i = 0; i < perPatternMatches.length; i++) {
        if (results.length >= maxTotal) break;
        if (perPatternCount[i] >= maxPerPattern) continue; // 达到该模式的上限
        const idx = perPatternIndex[i];
        const list = perPatternMatches[i];
        if (idx >= list.length) continue;
        const candidate = list[idx];
        const key = `${candidate.filePath}:${candidate.lineNumber}:${candidate.line}`;
        perPatternIndex[i] = idx + 1;
        if (!emittedKeys.has(key)) {
          emittedKeys.add(key);
          results.push(candidate);
          perPatternCount[i]++;
          anyAdded = true;
        }
      }
      if (!anyAdded) break; // 所有列表都耗尽或达上限
    }

    const hasMore = perPatternMatches.some((list, i) => perPatternIndex[i] < list.length);
    const returned = results.length;

    return {
      matches: results,
      metadata: {
        totalMatches,
        returnedMatches: returned,
        hasMore,
        currentOffset: offset,
        patternsSearched: patternsToUse,
        searchSummary: this.generateSearchSummary(pattern, patternsToUse, totalMatches, returned, offset),
      },
    };
  }

  /**
   * 生成搜索摘要信息
   */
  private generateSearchSummary(
    pattern: string,
    patterns: string[],
    total: number,
    returned: number,
    offset: number
  ): string {
    const patternDesc = patterns.length > 0
      ? `in files matching [${patterns.join(', ')}]`
      : 'in all files';

    const paginationDesc = offset > 0
      ? ` (showing results ${offset + 1}-${offset + returned} of ${total})`
      : returned < total
        ? ` (showing first ${returned} of ${total} results)`
        : '';

  const matchWord = total === 1 ? 'match' : 'matches';
  return `Found ${total} ${matchWord} for pattern "${pattern}" ${patternDesc}${paginationDesc}`;
  }

  /**
   * Gets a description of the grep operation
   * @param params Parameters for the grep operation
   * @returns A string describing the grep
   */
  getDescription(params: GrepToolParams): string {
    let description = `'${params.pattern}'`;
    if (params.include) {
      description += ` in [${params.include.join(', ')}]`;
    }
    if (params.path) {
      const resolvedPath = path.resolve(
        this.config.getTargetDir(),
        params.path,
      );
      if (resolvedPath === this.config.getTargetDir() || params.path === '.') {
        description += ` within ./`;
      } else {
        const relativePath = makeRelative(
          resolvedPath,
          this.config.getTargetDir(),
        );
        description += ` within ${shortenPath(relativePath)}`;
      }
    }
    return description;
  }



  /**
   * Performs search for a single include pattern using prioritized strategies.
   * @param options Search options including pattern, absolute path, and single include pattern.
   * @returns A promise resolving to an array of match objects.
   */
  private async performSinglePatternSearch(options: {
    pattern: string;
    path: string; // Expects absolute path
    include?: string;
    signal: AbortSignal;
  }): Promise<GrepMatch[]> {
    const { pattern, path: absolutePath, include } = options;
    let strategyUsed = 'none';

    try {
      // --- Strategy 1: git grep ---
      const isGit = isGitRepository(absolutePath);
      const gitAvailable = isGit && (await this.isCommandAvailable('git'));

      if (gitAvailable) {
        strategyUsed = 'git grep';
        const gitArgs = [
          'grep',
          '--untracked',
          '-n',
          '-E',
          '--ignore-case',
          pattern,
        ];
        if (include) {
          gitArgs.push('--', include);
        }

        try {
          const output = await new Promise<string>((resolve, reject) => {
            const child = spawn('git', gitArgs, {
              cwd: absolutePath,
              windowsHide: true,
            });
            const stdoutChunks: Buffer[] = [];
            const stderrChunks: Buffer[] = [];

            child.stdout.on('data', (chunk) => stdoutChunks.push(chunk));
            child.stderr.on('data', (chunk) => stderrChunks.push(chunk));
            child.on('error', (err) =>
              reject(new Error(`Failed to start git grep: ${err.message}`)),
            );
            child.on('close', (code) => {
              const stdoutData = Buffer.concat(stdoutChunks).toString('utf8');
              const stderrData = Buffer.concat(stderrChunks).toString('utf8');
              if (code === 0) resolve(stdoutData);
              else if (code === 1)
                resolve(''); // No matches
              else
                reject(
                  new Error(`git grep exited with code ${code}: ${stderrData}`),
                );
            });
          });
          return this.parseGrepOutput(output, absolutePath);
        } catch (gitError: unknown) {
          console.debug(
            `GrepLogic: git grep failed: ${getErrorMessage(gitError)}. Falling back...`,
          );
        }
      }

      // --- Strategy 2: High-performance search tools (ripgrep, ag, grep) ---
      // Try ripgrep first (fastest)
      const ripgrepAvailable = await this.isCommandAvailable('rg');
      if (ripgrepAvailable) {
        strategyUsed = 'ripgrep';
        const rgArgs = [
          '--line-number',
          '--with-filename',
          '--no-heading',
          '--color=never',
          '--case-insensitive',
          '--type-not=binary',
        ];

        // Allow controlling ripgrep's --max-filesize via env var SII_GREP_RIPGREP_MAX_FILESIZE
        // Example: export SII_GREP_RIPGREP_MAX_FILESIZE=50M
        const rgMaxFilesize = process.env.SII_GREP_RIPGREP_MAX_FILESIZE;
        if (rgMaxFilesize) {
          rgArgs.push(`--max-filesize=${rgMaxFilesize}`);
        }

        // Add common excludes for large-scale searches
        const commonExcludes = ['.git', 'node_modules', 'bower_components', '.svn', '.hg',
                               'target', 'build', 'dist', '.cache', '.tmp', 'tmp'];
        commonExcludes.forEach((dir) => rgArgs.push('--glob', `!${dir}/`));

        if (include) {
          rgArgs.push('--glob', include);
        }
        rgArgs.push(pattern);
        rgArgs.push('.');

        try {
          const output = await this.executeSearchCommand('rg', rgArgs, absolutePath, options.signal);
          return this.parseGrepOutput(output, absolutePath);
        } catch (rgError: unknown) {
          console.debug(`GrepLogic: ripgrep failed: ${getErrorMessage(rgError)}. Falling back...`);
        }
      }

      // Try ag (the silver searcher) as second choice
      const agAvailable = await this.isCommandAvailable('ag');
      if (agAvailable) {
        strategyUsed = 'ag (silver searcher)';
        const agArgs = [
          '--line-numbers',
          '--filename',
          '--nocolor',
          '--case-insensitive',
          '--skip-vcs-ignores',
          '--ignore=node_modules',
          '--ignore=.git',
          '--ignore=bower_components',
          '--ignore=target',
          '--ignore=build',
          '--ignore=dist',
        ];

        if (include) {
          agArgs.push('--file-search-regex', include);
        }
        agArgs.push(pattern);
        agArgs.push('.');

        try {
          const output = await this.executeSearchCommand('ag', agArgs, absolutePath, options.signal);
          return this.parseGrepOutput(output, absolutePath);
        } catch (agError: unknown) {
          console.debug(`GrepLogic: ag failed: ${getErrorMessage(agError)}. Falling back...`);
        }
      }

      // Fall back to system grep
      const grepAvailable = await this.isCommandAvailable('grep');
      if (grepAvailable) {
        strategyUsed = 'system grep';
        const grepArgs = ['-r', '-n', '-H', '-E', '-I']; // -I to skip binary files
        const commonExcludes = ['.git', 'node_modules', 'bower_components', '.svn', '.hg',
                               'target', 'build', 'dist', '.cache', '.tmp', 'tmp'];
        commonExcludes.forEach((dir) => grepArgs.push(`--exclude-dir=${dir}`));
        if (include) {
          grepArgs.push(`--include=${include}`);
        }
        grepArgs.push(pattern);
        grepArgs.push('.');

        try {
          const output = await this.executeSearchCommand('grep', grepArgs, absolutePath, options.signal);
          return this.parseGrepOutput(output, absolutePath);
        } catch (grepError: unknown) {
          console.debug(
            `GrepLogic: System grep failed: ${getErrorMessage(grepError)}. Falling back...`,
          );
        }
      }

      // --- Strategy 3: Pure JavaScript Fallback ---
      console.debug(
        'GrepLogic: Falling back to JavaScript grep implementation.',
      );
      strategyUsed = 'javascript fallback';
      // 构建正确的 glob 模式
      let globPattern: string;
      if (include) {
        // 如果有 include 模式，构建递归搜索模式
        globPattern = `**/${include}`;
      } else {
        // 默认搜索所有文件
        globPattern = '**/*';
      }
      const ignorePatterns = [
        '.git/**',
        'node_modules/**',
        'bower_components/**',
        '.svn/**',
        '.hg/**',
        '**/*.{exe,dll,so,dylib,bin,obj,o,a,lib}', // Binary executables and libraries
        '**/*.{zip,tar,gz,bz2,xz,7z,rar}', // Archives
        '**/*.{jpg,jpeg,png,gif,bmp,ico,tiff,webp}', // Images
        '**/*.{mp3,mp4,avi,mov,wmv,flv,wav,ogg}', // Media files
        '**/*.{pdf,doc,docx,xls,xlsx,ppt,pptx}', // Documents
        '**/*.{wasm,pyc,pyo,class,jar,war}', // Compiled files
      ]; // Use glob patterns for ignores here

      const filesIterator = globIterate(globPattern, {
        cwd: absolutePath,
        dot: true,
        ignore: ignorePatterns,
        absolute: true,
        nodir: true,
        signal: options.signal,
      });

      const regex = new RegExp(pattern, 'i');

      // Use parallel processing for better performance
      const searchResults = await this.processFilesInParallel(
        filesIterator,
        regex,
        absolutePath,
        options.signal
      );

      console.debug(`GrepLogic: JavaScript fallback completed. Processed: ${searchResults.processedFiles}, Skipped: ${searchResults.skippedFiles}, Matches: ${searchResults.matches.length}`);
      return searchResults.matches;
    } catch (error: unknown) {
      console.error(
        `GrepLogic: Error in performGrepSearch (Strategy: ${strategyUsed}): ${getErrorMessage(error)}`,
      );
      throw error; // Re-throw
    }
  }
}
