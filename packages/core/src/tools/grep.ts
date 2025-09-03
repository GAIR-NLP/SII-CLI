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
import { ShellExecutionService, ShellOutputEvent } from '../services/shellExecutionService.js';
import { getErrorMessage, isNodeError } from '../utils/errors.js';
import { isGitRepository } from '../utils/gitUtils.js';
import { makeRelative, shortenPath } from '../utils/paths.js';
import { SchemaValidator } from '../utils/schemaValidator.js';
import { OUTPUT_UPDATE_INTERVAL_MS } from './shell.js';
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
   * @throws {Error} If path is outside root, doesn't exist, or isn't accessible.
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

    // Check existence after resolving - allow both files and directories
    try {
      const stats = fs.statSync(targetPath);
      if (stats.isFile() || stats.isDirectory()) {
        return targetPath; // Return the path as-is, let the search logic handle it
      }
      throw new Error(`Path is neither a file nor a directory: ${targetPath}`);
    } catch (error: unknown) {
      if (isNodeError(error) && error.code === 'ENOENT') {
        throw new Error(`Path does not exist: ${targetPath}`);
      }
      throw new Error(`Failed to access path stats for ${targetPath}: ${getErrorMessage(error)}`);
    }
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
      // Clean the pattern and try to create a valid JavaScript RegExp
      let cleanPattern = params.pattern;
      
      // Handle common PCRE patterns that aren't supported in JavaScript
      if (cleanPattern.startsWith('(?i)')) {
        cleanPattern = cleanPattern.substring(4); // Remove (?i) prefix
        // Note: We'll handle case insensitive search in the implementation
      }
      
      new RegExp(cleanPattern);
    } catch (error) {
      return `Invalid regular expression pattern provided: ${params.pattern}. JavaScript RegExp doesn't support some PCRE features like (?i). Try using a plain pattern instead. Error: ${getErrorMessage(error)}`;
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
    console.debug(`GrepLogic: execute called with updateOutput: ${updateOutput ? 'available' : 'null'}`);
    
    // Provide default updateOutput if none provided (for streaming feedback)
    const effectiveUpdateOutput = updateOutput || ((output: string) => {
      console.debug(`GrepLogic: Default updateOutput: ${output.trim()}`);
      // You could also write to stderr or use another output mechanism
      process.stderr.write(output);
    });
    
    const validationError = this.validateToolParams(params);
    if (validationError) {
      return {
        llmContent: `Error: Invalid parameters provided. Reason: ${validationError}`,
        returnDisplay: `Model provided invalid parameters. Error: ${validationError}`,
      };
    }

    let searchPath: string;
    try {
      searchPath = this.resolveAndValidatePath(params.path);
      const searchDirDisplay = params.path || '.';

      // 使用增强搜索功能，支持多模式和分页，带流式输出
      const searchResult: GrepResult = await this.executeWithTimeout(
        async () => {
          return await this.performEnhancedSearch({
            ...params,
            path: searchPath
          }, effectiveUpdateOutput);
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
          updateOutput: effectiveUpdateOutput,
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
              searchPath,
              path.resolve(searchPath, match.filePath),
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
      
      // Handle graceful interruption
      if (errorMessage.includes('aborted') || errorMessage.includes('interrupted') || 
          errorMessage.includes('SIGINT') || errorMessage.includes('SIGTERM')) {
        const interruptMsg = `Search interrupted by user. ` +
          `You can resume searching with different parameters or try a smaller search scope.`;
        
        if (updateOutput) {
          updateOutput('\n--- Search Interrupted ---\n' + 
                      'Tip: You can try:\n' +
                      '• Narrowing the search scope with specific file patterns\n' +
                      '• Using environment variables to exclude more directories\n' +
                      '• Searching in a smaller subdirectory first\n');
        }
        
        return {
          llmContent: interruptMsg,
          returnDisplay: `Search interrupted by user`,
        };
      }
      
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
      const checkCommand = process.platform === 'win32' ? 'where' : 'which';
      const checkArgs = [command];
      try {
        console.debug(`GrepLogic: Checking availability of '${command}' using '${checkCommand} ${command}'`);
        const child = spawn(checkCommand, checkArgs, {
          stdio: 'ignore',
          shell: process.platform === 'win32',
        });
        child.on('close', (code) => {
          console.debug(`GrepLogic: Command availability check for '${command}': exit code ${code}`);
          resolve(code === 0);
        });
        child.on('error', (error) => {
          console.debug(`GrepLogic: Command availability check for '${command}' failed with error: ${getErrorMessage(error)}`);
          resolve(false);
        });
      } catch (error) {
        console.debug(`GrepLogic: Command availability check for '${command}' threw exception: ${getErrorMessage(error)}`);
        resolve(false);
      }
    });
  }

  /**
   * Executes a search command with streaming output for progress feedback.
   * @param command The command to execute (e.g., 'git', 'rg', 'ag', 'grep')
   * @param args Command arguments
   * @param cwd Working directory
   * @param signal Abort signal for cancellation
   * @param updateOutput Optional callback for streaming results
   * @returns Promise resolving to command output
   */
  private async executeSearchCommandWithStreaming(
    command: string,
    args: string[],
    cwd: string,
    signal: AbortSignal,
    updateOutput?: (output: string) => void,
  ): Promise<string> {
    // Construct full command string for ShellExecutionService
    const quotedArgs = args.map(arg => {
      // Quote arguments that contain spaces or shell special characters
      if (arg.includes(' ') || arg.includes('\t') || arg.includes('\n') || arg.includes('"') || arg.includes("'") || 
          arg.includes('|') || arg.includes('&') || arg.includes(';') || arg.includes('(') || arg.includes(')') ||
          arg.includes('<') || arg.includes('>') || arg.includes('*') || arg.includes('?') || arg.includes('[') || arg.includes(']')) {
        return `"${arg.replace(/"/g, '\\"')}"`;
      }
      return arg;
    });
    const commandString = `${command} ${quotedArgs.join(' ')}`;

    // Debug the constructed command
    console.debug(`GrepLogic: Constructed command: ${commandString}`);
    
    // Always report search start
    if (updateOutput) {
      updateOutput(`🚀 Starting ${command} search...\n`);
    }

    // Use shell.ts style streaming implementation
    let cumulativeStdout = '';
    let cumulativeStderr = '';
    let lastUpdateTime = Date.now();
    let isBinaryStream = false;
    let matchCount = 0;

    console.debug(`GrepLogic: Calling ShellExecutionService.execute with command: ${commandString}`);
    const { result: resultPromise } = ShellExecutionService.execute(
      commandString,
      cwd,
      (event: ShellOutputEvent) => {
        if (!updateOutput) {
          return;
        }

        let currentDisplayOutput = '';
        let shouldUpdate = false;

        switch (event.type) {
          case 'data':
            if (isBinaryStream) break; // Don't process text if we are in binary mode
            if (event.stream === 'stdout') {
              cumulativeStdout += event.chunk;
              // Count matches in real-time for progress reporting
              const newLines = event.chunk.split('\n');
              for (const line of newLines) {
                if (line.trim() && line.includes(':')) {
                  matchCount++;
                }
              }
            } else {
              // Filter out common harmless stderr messages
              const stderrChunk = event.chunk;
              if (
                !stderrChunk.includes('Permission denied') &&
                !stderrChunk.includes('Is a directory') &&
                !stderrChunk.includes('No such file or directory')
              ) {
                cumulativeStderr += stderrChunk;
              }
            }
            
            // Construct display output with match count
            const matchInfo = matchCount > 0 ? ` (${matchCount} matches found)` : '';
            currentDisplayOutput = `🔍 ${command} search in progress${matchInfo}...\n\n` +
              cumulativeStdout +
              (cumulativeStderr ? `\n--- Errors ---\n${cumulativeStderr}` : '');
            
            if (Date.now() - lastUpdateTime > OUTPUT_UPDATE_INTERVAL_MS) {
              shouldUpdate = true;
            }
            break;
            
          case 'binary_detected':
            isBinaryStream = true;
            currentDisplayOutput = '[Binary output detected. Halting stream...]';
            shouldUpdate = true;
            break;
            
          case 'binary_progress':
            isBinaryStream = true;
            currentDisplayOutput = `[Receiving binary output... ${event.bytesReceived} bytes received]`;
            if (Date.now() - lastUpdateTime > OUTPUT_UPDATE_INTERVAL_MS) {
              shouldUpdate = true;
            }
            break;
            
          default: {
            throw new Error('An unhandled ShellOutputEvent was found.');
          }
        }

        if (shouldUpdate) {
          updateOutput(currentDisplayOutput);
          lastUpdateTime = Date.now();
        }
      },
      signal,
    );

    try {
      const result = await resultPromise;
      
      // Report completion
      if (updateOutput) {
        const finalMatchCount = (result.stdout.match(/\n/g) || []).length;
        updateOutput(`✅ ${command} search completed. Found ${finalMatchCount} matches.\n`);
      }
      
      if (result.exitCode === 0) {
        return result.stdout;
      } else if (result.exitCode === 1) {
        return ''; // No matches found
      } else {
        if (result.stderr) {
          throw new Error(`${command} exited with code ${result.exitCode}: ${result.stderr}`);
        } else {
          return ''; // Exit code > 1 but no stderr, likely just suppressed errors
        }
      }
    } catch (error) {
      if (signal.aborted) {
        throw new Error(`${command} search was aborted by user`);
      }
      throw error;
    }
  }


  /**
   * Processes files in parallel with proper resource management and streaming for large files.
   * @param filesIterator Iterator of file paths to process
   * @param regex Regular expression to search for
   * @param basePath Base path for relative path calculation
   * @param signal Abort signal for cancellation
   * @param updateOutput Optional callback for streaming results
   * @returns Promise resolving to search results with statistics
   */
  private async processFilesInParallel(
    filesIterator: AsyncIterable<string>,
    regex: RegExp,
    basePath: string,
    signal: AbortSignal,
    updateOutput?: (output: string) => void,
  ): Promise<SearchResults> {
    console.debug(`GrepLogic: processFilesInParallel started with updateOutput: ${updateOutput ? 'available' : 'null/undefined'}`);
  // Default concurrency: 4 * number of CPU cores, min 4. Can be overridden via SII_GREP_CONCURRENT_FILES.
  const envConcurrent = process.env.SII_GREP_CONCURRENT_FILES;
  const DEFAULT_CONCURRENT = Math.max(4, Math.floor(cpus().length * 4));
  const parsedConcurrent = envConcurrent ? Number(envConcurrent) : NaN;
  const CONCURRENT_FILES = !isNaN(parsedConcurrent) && parsedConcurrent > 0
    ? Math.min(parsedConcurrent, 100) // Increase cap to 100 for better performance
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
    
    // Progress reporting variables - use same interval as shell tool
    let lastProgressReport = startTime;
    const progressIntervalMs = OUTPUT_UPDATE_INTERVAL_MS; // Use 1000ms like shell.ts
    let filesQueued = 0;
    
    // Force initial progress report
    if (updateOutput) {
      console.debug('GrepLogic: Sending initial progress report');
      updateOutput(`🔍 JavaScript search starting - initializing file discovery...\n`);
    }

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
      filesQueued++;

      // Check for abort signal
      if (signal.aborted) {
        if (updateOutput) {
          const totalProcessed = processedFiles + skippedFiles;
          updateOutput(`\n--- Search Interrupted ---\n` +
                      `Processed ${totalProcessed} files before interruption.\n` +
                      `Found ${allMatches.length} matches so far.\n`);
        }
        throw new Error('Search operation was aborted by user');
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
          
          // Stream results immediately in shell-style format if callback provided
          if (updateOutput && (Date.now() - lastProgressReport >= progressIntervalMs)) {
            const relativePath = path.relative(basePath, fileAbsolutePath) || path.basename(fileAbsolutePath);
            // Don't show individual file matches immediately - use cumulative progress instead
            console.debug(`JavaScript fallback: Found ${result.matches.length} matches in ${relativePath}`);
          }
        }
        if (result.processed) {
          processedFiles++;
        } else {
          skippedFiles++;
        }
        
        // Progress reporting - shell.ts style cumulative display
        const now = Date.now();
        const totalProcessed = processedFiles + skippedFiles;
        console.debug(`GrepLogic: Progress check - totalProcessed: ${totalProcessed}, timeSinceLastUpdate: ${now - lastProgressReport}ms, threshold: ${progressIntervalMs}ms, updateOutput: ${updateOutput ? 'available' : 'null'}`);
        // Report progress more frequently: every 10 files OR every 1000ms
        if (updateOutput && ((now - lastProgressReport) >= progressIntervalMs || totalProcessed % 10 === 0)) {
          const elapsed = now - startTime;
          const filesPerMs = totalProcessed / elapsed;
          const estimatedTotal = Math.max(filesQueued, totalProcessed * 1.2); // Rough estimate
          const remaining = estimatedTotal - totalProcessed;
          const estimatedTimeLeft = remaining > 0 ? Math.round(remaining / filesPerMs / 1000) : 0;
          
          // Shell.ts style cumulative display - show everything found so far
          let currentDisplayOutput = `🔍 JavaScript search in progress (${allMatches.length} matches found)...\n\n`;
          
          // Show recent matches (last 10-20 to give user sense of progress)
          const recentMatches = allMatches.slice(-20);
          for (const match of recentMatches) {
            currentDisplayOutput += `${match.filePath}:${match.lineNumber}: ${match.line.trim()}\n`;
          }
          
          if (allMatches.length > 20) {
            currentDisplayOutput += `\n... and ${allMatches.length - 20} more matches\n`;
          }
          
          currentDisplayOutput += `\nProgress: ${totalProcessed}/${Math.round(estimatedTotal)} files (${Math.round(totalProcessed/estimatedTotal*100)}%)` +
            (estimatedTimeLeft > 0 ? `, ~${estimatedTimeLeft}s remaining` : '');
          
          updateOutput(currentDisplayOutput);
          lastProgressReport = now;
        }
        
        releaseSemaphore();
      }).catch((error) => {
        console.debug(`GrepLogic: Error processing ${fileAbsolutePath}: ${getErrorMessage(error)}`);
        skippedFiles++;
        releaseSemaphore();
      });

      processingPromises.push(processPromise);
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
   * Checks if a file is binary by examining its first 512 bytes for null bytes and non-text content.
   * @param filePath Absolute path to the file
   * @returns Promise resolving to true if file appears to be binary
   */
  private async isBinaryFileByContent(filePath: string): Promise<boolean> {
    try {
      const fileHandle = await fsPromises.open(filePath, 'r');
      try {
        const buffer = Buffer.alloc(512);
        const { bytesRead } = await fileHandle.read(buffer, 0, 512, 0);
        
        if (bytesRead === 0) return false; // Empty file, treat as text
        
        // Check for null bytes (common in binary files)
        for (let i = 0; i < bytesRead; i++) {
          if (buffer[i] === 0) return true;
        }
        
        // Check for high percentage of non-printable characters
        let nonPrintableCount = 0;
        for (let i = 0; i < bytesRead; i++) {
          const byte = buffer[i];
          // Consider printable: 9 (tab), 10 (LF), 13 (CR), 32-126 (printable ASCII), 128-255 (extended)
          if (byte < 32 && byte !== 9 && byte !== 10 && byte !== 13) {
            nonPrintableCount++;
          }
        }
        
        // If more than 30% non-printable characters, likely binary
        return (nonPrintableCount / bytesRead) > 0.3;
      } finally {
        await fileHandle.close();
      }
    } catch (error) {
      // If we can't read the file, assume it's text and let normal error handling deal with it
      return false;
    }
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

      // Enhanced binary file detection: first check extension, then content if unsure
      const ext = path.extname(filePath).toLowerCase();
      const knownBinaryExtensions = [
        '.exe', '.dll', '.so', '.dylib', '.bin', '.obj', '.o', '.a', '.lib',
        '.zip', '.tar', '.gz', '.bz2', '.xz', '.7z', '.rar',
        '.jpg', '.jpeg', '.png', '.gif', '.bmp', '.ico', '.tiff', '.webp',
        '.mp3', '.mp4', '.avi', '.mov', '.wmv', '.flv', '.wav', '.ogg',
        '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
        '.wasm', '.pyc', '.pyo', '.class', '.jar', '.war'
      ];

      const knownTextExtensions = [
        '.txt', '.js', '.ts', '.json', '.xml', '.html', '.css', '.md', '.yml', '.yaml',
        '.py', '.java', '.cpp', '.c', '.h', '.go', '.rs', '.php', '.rb', '.sh', '.sql'
      ];

      // Fast path: if definitely binary by extension, skip
      if (knownBinaryExtensions.includes(ext)) {
        return { matches: [], processed: false };
      }

      // Medium path: if definitely text by extension, proceed
      // Slow path: if unknown extension, check content (but only for smaller files to avoid performance hit)
      if (!knownTextExtensions.includes(ext) && stats.size < 1024 * 1024) { // Only check content for files < 1MB
        const isBinary = await this.isBinaryFileByContent(filePath);
        if (isBinary) {
          return { matches: [], processed: false };
        }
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
    
    // Use larger buffer for better I/O performance - configurable via env var
    const bufferSize = parseInt(process.env.SII_GREP_BUFFER_SIZE || '262144'); // Default 256KB (4x larger than default 64KB)
    const stream = createReadStream(filePath, { 
      encoding: 'utf8',
      highWaterMark: bufferSize 
    });
    const relativePath = path.relative(basePath, filePath) || path.basename(filePath);

    let leftover = '';
    let lineNumber = 0;
    
    // Buffer for more efficient string processing
    const chunkBuffer: string[] = [];
    let bufferLength = 0;

    const onData = (chunk: string | Buffer) => {
      const chunkStr = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      
      // Add to buffer for batched processing
      chunkBuffer.push(chunkStr);
      bufferLength += chunkStr.length;
      
      // Process when buffer gets large enough or we have many chunks
      if (bufferLength > 32768 || chunkBuffer.length > 10) { // Process every 32KB or 10 chunks
        processBuffer();
      }
    };
    
    const processBuffer = () => {
      if (chunkBuffer.length === 0) return;
      
      // Join all chunks with leftover
      const combined = leftover + chunkBuffer.join('');
      chunkBuffer.length = 0; // Clear buffer
      bufferLength = 0;
      
      let idx: number;
      let start = 0;
      while ((idx = combined.indexOf('\n', start)) !== -1) {
        let line = combined.substring(start, idx);
        // Remove optional CR
        if (line.endsWith('\r')) line = line.substring(0, line.length - 1);
        start = idx + 1;
        lineNumber++;
        try {
          if (regex.test(line)) {
            matches.push({ filePath: relativePath, lineNumber, line });
          }
        } catch (e) {
          // ignore regex errors per-line
        }
      }
      // Keep remaining data as leftover
      leftover = combined.substring(start);
    };

    const onEnd = () => {
      // Process any remaining buffered data
      processBuffer();
      
      if (leftover.length > 0) {
        lineNumber++;
        const line = leftover;
        try {
          if (regex.test(line)) {
            matches.push({ filePath: relativePath, lineNumber, line });
          }
        } catch (e) {
          // ignore regex errors per-line
        }
      }
    };

    const abortHandler = () => {
      // Graceful cleanup on interruption
      processBuffer(); // Process any remaining buffered data before cleanup
      stream.destroy(new Error('File search operation was aborted by user'));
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

    // Use traditional for loop for better performance than forEach
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      try {
        if (regex.test(line)) {
          matches.push({
            filePath: relativePath,
            lineNumber: i + 1,
            line,
          });
        }
      } catch (e) {
        // ignore regex errors per-line
      }
      
      // Check abort signal periodically for very large files
      if (signal.aborted) {
        throw new Error('Search operation was aborted');
      }
    }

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
   * 执行增强的搜索，支持多模式、分页和结果限制，带流式输出
   */
  private async performEnhancedSearch(
    params: GrepToolParams & { path: string }, 
    updateOutput?: (output: string) => void
  ): Promise<GrepResult> {
    console.debug(`GrepLogic: performEnhancedSearch called with updateOutput: ${updateOutput ? 'available' : 'null'}`);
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
      }, updateOutput);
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
   * Processes a pattern for different search tools, handling PCRE flags and providing fallbacks.
   * @param originalPattern The original pattern from user input
   * @returns Pattern information for different tool strategies
   */
  private processPatternForTools(originalPattern: string): {
    gitGrepPattern: string;
    systemGrepPattern: string;
    systemGrepFlags: string[];
    ripgrepPattern: string;
    agPattern: string;
    jsFallbackPattern: string;
    hasComplexFeatures: boolean;
    detectedFlags: string[];
  } {
    let gitGrepPattern = originalPattern;
    let systemGrepPattern = originalPattern;
    let systemGrepFlags = ['-E']; // Extended regex by default
    let ripgrepPattern = originalPattern;
    let agPattern = originalPattern;
    let jsFallbackPattern = originalPattern;
    const detectedFlags: string[] = [];
    let hasComplexFeatures = false;

    // Handle case-insensitive flag (?i)
    if (originalPattern.startsWith('(?i)')) {
      const basePattern = originalPattern.substring(4);
      detectedFlags.push('case-insensitive');
      
      // Git grep: remove (?i) and use --ignore-case
      gitGrepPattern = basePattern;
      
      // System grep: try -P for full PCRE support, fallback to -i + -E
      systemGrepPattern = basePattern;
      systemGrepFlags = ['-i', '-E']; // Use case-insensitive + extended regex
      
      // Ripgrep and ag: keep original pattern (they support (?i))
      ripgrepPattern = originalPattern;
      agPattern = originalPattern;
      
      // JS fallback: remove (?i) and handle with RegExp 'i' flag
      jsFallbackPattern = basePattern;
    }
    
    // Handle multiline flag (?s) - indicates complex regex
    if (originalPattern.includes('(?s)')) {
      detectedFlags.push('multiline');
      hasComplexFeatures = true;
    }
    
    // Handle other PCRE features that might not work in POSIX
    const pcreFeatures = ['(?:', '(?=', '(?!', '(?<=', '(?<!', '\\b', '\\d', '\\s', '\\w'];
    for (const feature of pcreFeatures) {
      if (originalPattern.includes(feature)) {
        hasComplexFeatures = true;
        break;
      }
    }
    
    return {
      gitGrepPattern,
      systemGrepPattern,
      systemGrepFlags,
      ripgrepPattern,
      agPattern,  
      jsFallbackPattern,
      hasComplexFeatures,
      detectedFlags,
    };
  }

  /**
   * Performs search for a single include pattern using prioritized strategies.
   * @param options Search options including pattern, absolute path, and single include pattern.
   * @param updateOutput Optional callback for streaming results
   * @returns A promise resolving to an array of match objects.
   */
  private async performSinglePatternSearch(options: {
    pattern: string;
    path: string; // Expects absolute path
    include?: string;
    signal: AbortSignal;
  }, updateOutput?: (output: string) => void): Promise<GrepMatch[]> {
    const { pattern: originalPattern, path: absolutePath, include } = options;
    console.debug(`GrepLogic: performSinglePatternSearch called with pattern='${originalPattern}', path='${absolutePath}', include='${include}', updateOutput=${updateOutput ? 'available' : 'null'}`);
    
    // Clean pattern for different tools with fallback support
    const patternInfo = this.processPatternForTools(originalPattern);
    console.debug(`GrepLogic: Pattern processing result:`, patternInfo);
    
    let strategyUsed = 'none';

    try {
      // --- Strategy 1: git grep ---
      const isGit = isGitRepository(absolutePath);
      const gitAvailable = isGit && (await this.isCommandAvailable('git'));

      if (gitAvailable) {
        strategyUsed = 'git grep';
        console.debug(`GrepLogic: Using git grep strategy for pattern: ${patternInfo.gitGrepPattern} (original: ${originalPattern})`);
        if (updateOutput) {
          updateOutput(`📋 Strategy: Using git grep (fastest for git repositories)\n`);
        }
        
        const gitArgs = [
          'grep',
          '--untracked',
          '-n',
          '-E',
          '--ignore-case',
          patternInfo.gitGrepPattern,
        ];
        if (include) {
          console.debug(`GrepLogic: Adding include parameter: ${include}`);
          gitArgs.push('--', include);
        }
        console.debug(`GrepLogic: Git args constructed: ${JSON.stringify(gitArgs)}`);

        try {
          console.debug(`GrepLogic: About to execute git grep with updateOutput: ${updateOutput ? 'available' : 'null'}`);
          const output = await this.executeSearchCommandWithStreaming('git', gitArgs, absolutePath, options.signal, updateOutput);
          console.debug(`GrepLogic: git grep succeeded, output length: ${output.length}`);
          const results = this.parseGrepOutput(output, absolutePath);
          console.debug(`GrepLogic: git grep parsed ${results.length} matches, returning results`);
          return results;
        } catch (gitError: unknown) {
          const errorMsg = getErrorMessage(gitError);
          console.debug(`GrepLogic: git grep failed: ${errorMsg}. Falling back...`);
          if (updateOutput) {
            updateOutput(`⚠️ git grep failed (${errorMsg}), trying alternative tools...\n`);
          }
        }
      } else {
        console.debug(`GrepLogic: git grep not available - isGit: ${isGit}, gitAvailable: ${gitAvailable}`);
        if (updateOutput) {
          updateOutput(`📋 Strategy: Skipping git grep (not in git repository or git unavailable)\n`);
        }
      }

      // --- Strategy 2: High-performance search tools (ripgrep, ag, grep) ---
      // Try ripgrep first (fastest)
      const ripgrepAvailable = await this.isCommandAvailable('rg');
      if (ripgrepAvailable) {
        strategyUsed = 'ripgrep';
        console.debug(`GrepLogic: Using ripgrep strategy for pattern: ${patternInfo.ripgrepPattern} (original: ${originalPattern})`);
        if (updateOutput) {
          updateOutput(`📋 Strategy: Using ripgrep (high performance)\n`);
        }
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

        // Get configurable exclude directories (conservative defaults)
        const envExcludeDirs = process.env.SII_GREP_EXCLUDE_DIRS;
        const defaultExcludes = ['.git', 'node_modules', 'bower_components', '.svn', '.hg'];
        const userExcludes = envExcludeDirs ? envExcludeDirs.split(',').map(d => d.trim()) : [];
        const excludeDirs = userExcludes.length > 0 ? userExcludes : defaultExcludes;
        
        // Check if user wants to disable excludes entirely  
        const noExcludes = process.env.SII_GREP_NO_EXCLUDES === 'true';
        
        if (!noExcludes) {
          excludeDirs.forEach((dir) => {
            if (dir) { // Skip empty strings
              rgArgs.push('--glob', `!${dir}/`);
            }
          });
          
          // Also exclude common patterns
          rgArgs.push('--glob', '!*.{log,tmp,bak}', '--glob', '!*~');
        }

        if (include) {
          rgArgs.push('--glob', include);
        }
        rgArgs.push(patternInfo.ripgrepPattern);
        rgArgs.push('.');

        try {
          const output = await this.executeSearchCommandWithStreaming('rg', rgArgs, absolutePath, options.signal, updateOutput);
          return this.parseGrepOutput(output, absolutePath);
        } catch (rgError: unknown) {
          const errorMsg = getErrorMessage(rgError);
          console.debug(`GrepLogic: ripgrep failed: ${errorMsg}. Falling back...`);
          if (updateOutput) {
            updateOutput(`⚠️ ripgrep failed (${errorMsg}), trying alternative tools...\n`);
          }
        }
      } else {
        console.debug('GrepLogic: ripgrep not available');
      }

      // Try ag (the silver searcher) as second choice
      const agAvailable = await this.isCommandAvailable('ag');
      if (agAvailable) {
        strategyUsed = 'ag (silver searcher)';
        console.debug(`GrepLogic: Using ag (silver searcher) strategy for pattern: ${patternInfo.agPattern} (original: ${originalPattern})`);
        if (updateOutput) {
          updateOutput(`📋 Strategy: Using ag (silver searcher)\n`);
        }
        // Get configurable exclude directories (conservative defaults)
        const envExcludeDirs = process.env.SII_GREP_EXCLUDE_DIRS;
        const defaultExcludes = ['.git', 'node_modules', 'bower_components', '.svn', '.hg'];
        const userExcludes = envExcludeDirs ? envExcludeDirs.split(',').map(d => d.trim()) : [];
        const excludeDirs = userExcludes.length > 0 ? userExcludes : defaultExcludes;
        
        // Check if user wants to disable excludes entirely
        const noExcludes = process.env.SII_GREP_NO_EXCLUDES === 'true';
        
        const agArgs = [
          '--line-numbers',
          '--filename',
          '--nocolor',
          '--case-insensitive',
          '--skip-vcs-ignores',
        ];
        
        // Add configurable excludes
        if (!noExcludes) {
          excludeDirs.forEach((dir) => {
            if (dir) { // Skip empty strings
              agArgs.push(`--ignore=${dir}`);
            }
          });
        }

        if (include) {
          agArgs.push('--file-search-regex', include);
        }
        agArgs.push(patternInfo.agPattern);
        agArgs.push('.');

        try {
          const output = await this.executeSearchCommandWithStreaming('ag', agArgs, absolutePath, options.signal, updateOutput);
          return this.parseGrepOutput(output, absolutePath);
        } catch (agError: unknown) {
          const errorMsg = getErrorMessage(agError);
          console.debug(`GrepLogic: ag failed: ${errorMsg}. Falling back...`);
          if (updateOutput) {
            updateOutput(`⚠️ ag failed (${errorMsg}), trying alternative tools...\n`);
          }
        }
      } else {
        console.debug('GrepLogic: ag not available');
      }

      // Fall back to system grep
      const grepAvailable = await this.isCommandAvailable('grep');
      if (grepAvailable) {
        strategyUsed = 'system grep';
        console.debug(`GrepLogic: Using system grep strategy for pattern: ${patternInfo.systemGrepPattern} (original: ${originalPattern})`);
        if (updateOutput) {
          updateOutput(`📋 Strategy: Using system grep (fallback)\n`);
        }
        
        // Get configurable exclude directories (conservative defaults based on best practices)
        const envExcludeDirs = process.env.SII_GREP_EXCLUDE_DIRS;
        const defaultExcludes = ['.git', 'node_modules', 'bower_components', '.svn', '.hg'];
        const userExcludes = envExcludeDirs ? envExcludeDirs.split(',').map(d => d.trim()) : [];
        const excludeDirs = userExcludes.length > 0 ? userExcludes : defaultExcludes;
        
        // Check if user wants to disable excludes entirely
        const noExcludes = process.env.SII_GREP_NO_EXCLUDES === 'true';
        
        const baseArgs = ['-r', '-n', '-H', '-I']; // -I to skip binary files
        
        // Add regex flags based on pattern analysis
        baseArgs.push(...patternInfo.systemGrepFlags);
        
        // Add excludes only if not disabled
        if (!noExcludes) {
          excludeDirs.forEach((dir) => {
            if (dir) { // Skip empty strings
              baseArgs.push(`--exclude-dir=${dir}`);
            }
          });
          
          // Also exclude common temporary and backup file patterns
          baseArgs.push('--exclude=*.log', '--exclude=*.tmp', '--exclude=*.bak', '--exclude=*~');
        }
        
        if (include) {
          baseArgs.push(`--include=${include}`);
        }
        baseArgs.push(patternInfo.systemGrepPattern);
        baseArgs.push('.');

        try {
          const output = await this.executeSearchCommandWithStreaming('grep', baseArgs, absolutePath, options.signal, updateOutput);
          return this.parseGrepOutput(output, absolutePath);
        } catch (grepError: unknown) {
          const errorMsg = getErrorMessage(grepError);
          console.debug(`GrepLogic: System grep failed: ${errorMsg}. Falling back...`);
          if (updateOutput) {
            updateOutput(`⚠️ system grep failed (${errorMsg}), falling back to JavaScript...\n`);
          }
        }
      } else {
        console.debug('GrepLogic: system grep not available');
      }

      // --- Strategy 3: Pure JavaScript Fallback ---
      console.debug('GrepLogic: Falling back to JavaScript grep implementation.');
      if (updateOutput) {
        console.debug('GrepLogic: updateOutput callback is available, sending initial message');
        updateOutput(`📋 Strategy: Using JavaScript fallback (all external tools failed)\n🔍 Starting JavaScript file search...\n`);
      } else {
        console.debug('GrepLogic: WARNING - updateOutput callback is null/undefined!');
      }
      strategyUsed = 'javascript fallback';
      
      // Check if the path is a specific file
      let isSpecificFile = false;
      let searchPath = absolutePath;
      let filePattern = include;
      
      try {
        const stats = fs.statSync(absolutePath);
        if (stats.isFile()) {
          isSpecificFile = true;
          searchPath = path.dirname(absolutePath);
          filePattern = path.basename(absolutePath); // Override include to search only this file
        }
      } catch (error) {
        // Path doesn't exist, proceed with directory search
      }
      
      // 构建正确的 glob 模式
      let globPattern: string;
      if (filePattern) {
        // 如果有 include 模式，构建递归搜索模式
        globPattern = isSpecificFile ? filePattern : `**/${filePattern}`;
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
        cwd: searchPath,
        dot: true,
        ignore: ignorePatterns,
        absolute: true,
        nodir: true,
        signal: options.signal,
      });

      // Use pre-processed pattern for JavaScript fallback
      let regexFlags = 'i'; // Always case insensitive for better UX
      if (patternInfo.detectedFlags.includes('case-insensitive')) {
        // Case insensitive already handled in pattern processing
        regexFlags = 'i';
      }
      
      const regex = new RegExp(patternInfo.jsFallbackPattern, regexFlags);
      console.debug(`GrepLogic: JavaScript fallback using pattern: ${patternInfo.jsFallbackPattern} with flags: ${regexFlags}`);

      // Use parallel processing for better performance with streaming output
      console.debug(`GrepLogic: Starting processFilesInParallel with updateOutput: ${updateOutput ? 'available' : 'null/undefined'}`);
      if (updateOutput) {
        updateOutput(`🚀 Starting JavaScript file processing...\n`);
      }
      const searchResults = await this.processFilesInParallel(
        filesIterator,
        regex,
        searchPath,
        options.signal,
        updateOutput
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
