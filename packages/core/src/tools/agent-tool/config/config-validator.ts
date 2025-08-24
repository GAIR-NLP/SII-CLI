/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { SubAgentConfig, ValidationResult } from '../types.js';

/**
 * Validator for sub-agent configurations
 */
export class ConfigValidator {
  private readonly availableTools = new Set([
    // File operations
    'read_file',
    'read_many_files',
    'write_file',
    'edit',
    'ls',
    'glob',
    'grep',
    
    // Web operations
    'web_search',
    'web_fetch',
    'dair_web_search',
    'dair_web_fetch',
    
    // Shell operations
    'shell',
    
    // Memory operations
    'memoryTool',
    
    // Analysis tools
    'youtube_analyse',
    'dair_deep_research',
    'dair_hybrid_search',
  ]);

  /**
   * Validate a sub-agent configuration
   */
  validateConfig(config: SubAgentConfig, filePath: string): ValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];

    // Required field validation
    this.validateRequiredFields(config, errors);
    
    // Tool validation
    this.validateTools(config, errors, warnings);
    
    // Configuration value validation
    this.validateConfigValues(config, errors, warnings);
    
    // Resource limits validation
    this.validateResourceLimits(config, errors, warnings);
    
    // Security validation
    this.validateSecurity(config, errors);

    return {
      isValid: errors.length === 0,
      errors,
      warnings,
      filePath,
    };
  }

  /**
   * Validate required fields
   */
  private validateRequiredFields(config: SubAgentConfig, errors: string[]): void {
    if (!config.type || typeof config.type !== 'string') {
      errors.push('Missing or invalid "type" field');
    }

    if (!config.displayName || typeof config.displayName !== 'string') {
      errors.push('Missing or invalid "displayName" field');
    }

    if (!config.description || typeof config.description !== 'string') {
      errors.push('Missing or invalid "description" field');
    }

    if (!Array.isArray(config.allowedTools)) {
      errors.push('Missing or invalid "allowedTools" field - must be an array');
    } else if (config.allowedTools.length === 0) {
      errors.push('No allowed tools specified - agent would be unable to perform any actions');
    }

    if (!config.systemPrompt || typeof config.systemPrompt !== 'string') {
      errors.push('Missing or invalid "systemPrompt" field');
    }
  }

  /**
   * Validate tool configuration
   */
  private validateTools(config: SubAgentConfig, errors: string[], warnings: string[]): void {
    if (!Array.isArray(config.allowedTools)) {
      return; // Already handled in required fields validation
    }

    const invalidTools = config.allowedTools.filter(tool => !this.availableTools.has(tool));
    if (invalidTools.length > 0) {
      errors.push(`Invalid tools: ${invalidTools.join(', ')}`);
    }

    // Security validation: prevent AgentTool inclusion
    if (config.allowedTools.includes('agent_tool')) {
      errors.push('Sub-agents cannot have access to AgentTool (recursion prevention)');
    }

    // Check for potentially dangerous tool combinations
    const hasShell = config.allowedTools.includes('shell');
    const hasFileWrite = config.allowedTools.includes('write_file') || config.allowedTools.includes('edit');
    
    if (hasShell && hasFileWrite) {
      warnings.push('Agent has both shell and file write access - ensure proper security measures');
    }

    // Check for web access tools
    const webTools = config.allowedTools.filter(tool => 
      tool.includes('web') || tool.includes('fetch') || tool.includes('search')
    );
    if (webTools.length > 0) {
      warnings.push('Agent has web access - ensure network security policies are in place');
    }
  }

  /**
   * Validate configuration values
   */
  private validateConfigValues(config: SubAgentConfig, errors: string[], warnings: string[]): void {
    // Context sharing validation
    const validContextModes = ['full', 'partial', 'minimal'];
    if (!validContextModes.includes(config.contextSharing)) {
      errors.push(`Invalid contextSharing value: ${config.contextSharing}. Must be one of: ${validContextModes.join(', ')}`);
    }

    // Max turns validation
    if (typeof config.maxTurns !== 'number' || config.maxTurns < 1 || config.maxTurns > 100) {
      errors.push('maxTurns must be a number between 1 and 100');
    } else if (config.maxTurns > 50) {
      warnings.push('High maxTurns value may impact performance and cost');
    }

    // Timeout validation
    if (typeof config.timeoutMs !== 'number' || config.timeoutMs < 1000) {
      errors.push('timeoutMs must be a number >= 1000 (1 second)');
    } else if (config.timeoutMs > 1800000) { // 30 minutes
      warnings.push('Very high timeout value may impact system responsiveness');
    }

    // System prompt validation
    if (config.systemPrompt.length < 10) {
      warnings.push('System prompt is very short - consider providing more detailed instructions');
    } else if (config.systemPrompt.length > 5000) {
      warnings.push('System prompt is very long - may impact token usage');
    }
  }

  /**
   * Validate resource limits
   */
  private validateResourceLimits(config: SubAgentConfig, errors: string[], warnings: string[]): void {
    if (!config.resourceLimits || typeof config.resourceLimits !== 'object') {
      errors.push('Missing or invalid resourceLimits configuration');
      return;
    }

    const { maxConcurrent, maxMemoryMb, maxTokens } = config.resourceLimits;

    // Max concurrent validation
    if (typeof maxConcurrent !== 'number' || maxConcurrent < 1 || maxConcurrent > 10) {
      errors.push('resourceLimits.maxConcurrent must be a number between 1 and 10');
    } else if (maxConcurrent > 5) {
      warnings.push('High maxConcurrent value may impact system performance');
    }

    // Memory validation
    if (typeof maxMemoryMb !== 'number' || maxMemoryMb < 64) {
      errors.push('resourceLimits.maxMemoryMb must be a number >= 64');
    } else if (maxMemoryMb > 2048) {
      warnings.push('High memory limit may impact system stability');
    }

    // Token validation
    if (typeof maxTokens !== 'number' || maxTokens < 1000) {
      errors.push('resourceLimits.maxTokens must be a number >= 1000');
    } else if (maxTokens > 100000) {
      warnings.push('High token limit may impact performance and cost');
    }
  }

  /**
   * Validate security requirements
   */
  private validateSecurity(config: SubAgentConfig, errors: string[]): void {
    // Ensure type doesn't contain dangerous characters
    if (!/^[a-zA-Z0-9_-]+$/.test(config.type)) {
      errors.push('Agent type must contain only alphanumeric characters, hyphens, and underscores');
    }

    // Check for potential injection in system prompt
    const dangerousPatterns = [
      /eval\s*\(/i,
      /exec\s*\(/i,
      /system\s*\(/i,
      /import\s+os/i,
      /import\s+subprocess/i,
      /__import__/i,
    ];

    for (const pattern of dangerousPatterns) {
      if (pattern.test(config.systemPrompt)) {
        errors.push('System prompt contains potentially dangerous code patterns');
        break;
      }
    }

    // Validate tool names for injection
    for (const tool of config.allowedTools) {
      if (!/^[a-zA-Z0-9_]+$/.test(tool)) {
        errors.push(`Invalid tool name "${tool}" - must contain only alphanumeric characters and underscores`);
      }
    }
  }

  /**
   * Get list of available tools (for external use)
   */
  getAvailableTools(): string[] {
    return Array.from(this.availableTools).sort();
  }

  /**
   * Add a tool to the available tools list (for extensibility)
   */
  addAvailableTool(toolName: string): void {
    this.availableTools.add(toolName);
  }

  /**
   * Remove a tool from the available tools list
   */
  removeAvailableTool(toolName: string): void {
    this.availableTools.delete(toolName);
  }
}
