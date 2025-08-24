/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Safety guards for YOLO mode Sub Agent
 * Prevents dangerous operations and ensures safe autonomous execution
 */

export interface SafetyConfig {
  /** Maximum execution time in milliseconds */
  maxExecutionTime: number;
  /** Maximum number of turns allowed */
  maxTurns: number;
  /** Maximum number of tool calls per turn */
  maxToolCallsPerTurn: number;
  /** List of prohibited tool names */
  prohibitedTools: string[];
  /** List of dangerous file patterns to avoid */
  dangerousFilePatterns: string[];
  /** Whether to enable strict mode (more restrictive) */
  strictMode: boolean;
  /** Maximum memory usage in MB */
  maxMemoryUsageMB: number;
}

export interface SafetyViolation {
  type: 'tool_prohibited' | 'file_dangerous' | 'time_limit' | 'turn_limit' | 'memory_limit' | 'rate_limit';
  message: string;
  severity: 'warning' | 'error' | 'critical';
  details?: any;
}

export class YOLOSafetyGuards {
  private startTime: number = 0;
  private turnCount: number = 0;
  private toolCallsThisTurn: number = 0;
  private violations: SafetyViolation[] = [];

  constructor(private readonly config: SafetyConfig) {
    this.startTime = Date.now();
  }

  /**
   * Check if a tool execution is safe
   */
  checkToolSafety(toolName: string, parameters: any): SafetyViolation | null {
    // Check if tool is prohibited
    if (this.config.prohibitedTools.includes(toolName)) {
      return {
        type: 'tool_prohibited',
        message: `Tool "${toolName}" is prohibited in YOLO mode`,
        severity: 'error',
        details: { toolName, parameters }
      };
    }

    // Check for dangerous file operations
    if (this.isDangerousFileOperation(toolName, parameters)) {
      return {
        type: 'file_dangerous',
        message: `Dangerous file operation detected: ${toolName}`,
        severity: 'error',
        details: { toolName, parameters }
      };
    }

    // Check tool call rate limiting
    this.toolCallsThisTurn++;
    if (this.toolCallsThisTurn > this.config.maxToolCallsPerTurn) {
      return {
        type: 'rate_limit',
        message: `Too many tool calls in this turn: ${this.toolCallsThisTurn}/${this.config.maxToolCallsPerTurn}`,
        severity: 'warning',
        details: { toolCallsThisTurn: this.toolCallsThisTurn, limit: this.config.maxToolCallsPerTurn }
      };
    }

    return null;
  }

  /**
   * Check if execution should continue
   */
  checkExecutionLimits(): SafetyViolation | null {
    // Check time limit
    const elapsed = Date.now() - this.startTime;
    if (elapsed > this.config.maxExecutionTime) {
      return {
        type: 'time_limit',
        message: `Execution time limit exceeded: ${elapsed}ms > ${this.config.maxExecutionTime}ms`,
        severity: 'critical',
        details: { elapsed, limit: this.config.maxExecutionTime }
      };
    }

    // Check turn limit
    if (this.turnCount >= this.config.maxTurns) {
      return {
        type: 'turn_limit',
        message: `Turn limit exceeded: ${this.turnCount} >= ${this.config.maxTurns}`,
        severity: 'critical',
        details: { turnCount: this.turnCount, limit: this.config.maxTurns }
      };
    }

    // Check memory usage (simplified check)
    const memoryUsage = this.getMemoryUsageMB();
    if (memoryUsage > this.config.maxMemoryUsageMB) {
      return {
        type: 'memory_limit',
        message: `Memory usage limit exceeded: ${memoryUsage}MB > ${this.config.maxMemoryUsageMB}MB`,
        severity: 'warning',
        details: { memoryUsage, limit: this.config.maxMemoryUsageMB }
      };
    }

    return null;
  }

  /**
   * Start a new turn
   */
  startTurn(): void {
    this.turnCount++;
    this.toolCallsThisTurn = 0;
  }

  /**
   * Record a safety violation
   */
  recordViolation(violation: SafetyViolation): void {
    this.violations.push(violation);
    console.warn(`[YOLOSafetyGuards] ${violation.severity.toUpperCase()}: ${violation.message}`);
  }

  /**
   * Get all recorded violations
   */
  getViolations(): SafetyViolation[] {
    return [...this.violations];
  }

  /**
   * Check if there are any critical violations
   */
  hasCriticalViolations(): boolean {
    return this.violations.some(v => v.severity === 'critical');
  }

  /**
   * Get execution statistics
   */
  getExecutionStats(): any {
    return {
      turnCount: this.turnCount,
      elapsedTime: Date.now() - this.startTime,
      toolCallsThisTurn: this.toolCallsThisTurn,
      totalViolations: this.violations.length,
      criticalViolations: this.violations.filter(v => v.severity === 'critical').length,
      memoryUsage: this.getMemoryUsageMB()
    };
  }

  /**
   * Check if a file operation is dangerous
   */
  private isDangerousFileOperation(toolName: string, parameters: any): boolean {
    // File operation tools that could be dangerous
    const dangerousFileTools = [
      'remove-files',
      'delete-file',
      'rm-file',
      'system-command'
    ];

    if (!dangerousFileTools.includes(toolName)) {
      return false;
    }

    // Check for dangerous file patterns
    const filePaths = this.extractFilePaths(parameters);
    for (const path of filePaths) {
      for (const pattern of this.config.dangerousFilePatterns) {
        if (this.matchesPattern(path, pattern)) {
          return true;
        }
      }
    }

    return false;
  }

  /**
   * Extract file paths from tool parameters
   */
  private extractFilePaths(parameters: any): string[] {
    const paths: string[] = [];
    
    if (typeof parameters === 'string') {
      paths.push(parameters);
    } else if (typeof parameters === 'object' && parameters !== null) {
      // Common parameter names for file paths
      const pathKeys = ['path', 'file_path', 'file_paths', 'filename', 'filepath', 'files'];
      
      for (const key of pathKeys) {
        if (parameters[key]) {
          if (Array.isArray(parameters[key])) {
            paths.push(...parameters[key]);
          } else if (typeof parameters[key] === 'string') {
            paths.push(parameters[key]);
          }
        }
      }
    }

    return paths;
  }

  /**
   * Check if a path matches a dangerous pattern
   */
  private matchesPattern(path: string, pattern: string): boolean {
    // Simple pattern matching - could be enhanced with regex
    if (pattern.includes('*')) {
      // Wildcard pattern
      const regexPattern = pattern.replace(/\*/g, '.*');
      return new RegExp(regexPattern).test(path);
    } else {
      // Exact match or substring
      return path.includes(pattern);
    }
  }

  /**
   * Get current memory usage in MB (simplified)
   */
  private getMemoryUsageMB(): number {
    if (typeof process !== 'undefined' && process.memoryUsage) {
      const usage = process.memoryUsage();
      return Math.round(usage.heapUsed / 1024 / 1024);
    }
    return 0; // Fallback for non-Node environments
  }
}

/**
 * Default safety configuration for YOLO mode
 */
export const DEFAULT_YOLO_SAFETY_CONFIG: SafetyConfig = {
  maxExecutionTime: 5 * 60 * 1000, // 5 minutes
  maxTurns: 20,
  maxToolCallsPerTurn: 10,
  prohibitedTools: [
    'system-command',
    'shell-execute',
    'network-request',
    'external-api',
    'database-write',
    'file-delete-recursive'
  ],
  dangerousFilePatterns: [
    '/etc/*',
    '/sys/*',
    '/proc/*',
    '~/.ssh/*',
    '*.key',
    '*.pem',
    '*.p12',
    '/usr/bin/*',
    '/bin/*',
    'node_modules/*',
    '.git/*'
  ],
  strictMode: true,
  maxMemoryUsageMB: 512
};

/**
 * Relaxed safety configuration for development/testing
 */
export const RELAXED_YOLO_SAFETY_CONFIG: SafetyConfig = {
  maxExecutionTime: 10 * 60 * 1000, // 10 minutes
  maxTurns: 50,
  maxToolCallsPerTurn: 20,
  prohibitedTools: [
    'system-command',
    'shell-execute'
  ],
  dangerousFilePatterns: [
    '/etc/*',
    '/sys/*',
    '/proc/*',
    '~/.ssh/*',
    '*.key',
    '*.pem'
  ],
  strictMode: false,
  maxMemoryUsageMB: 1024
};
