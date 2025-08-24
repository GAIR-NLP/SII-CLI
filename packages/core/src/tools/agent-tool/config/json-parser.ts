/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import * as path from 'path';
import { SubAgentConfig } from '../types.js';

/**
 * Parser for JSON-format agent configuration files (legacy support)
 */
export class JsonConfigParser {
  /**
   * Parse a JSON configuration file into a SubAgentConfig
   */
  parseConfig(content: string, filePath: string): SubAgentConfig {
    let data: any;
    
    try {
      data = JSON.parse(content);
    } catch (error) {
      throw new Error(`Invalid JSON configuration format: ${error instanceof Error ? error.message : String(error)}`);
    }

    if (!data || typeof data !== 'object') {
      throw new Error('Invalid JSON configuration: root must be an object');
    }

    // Handle both flat and nested configuration formats
    const config = this.normalizeJsonConfig(data, filePath);
    
    return this.validateAndComplete(config, filePath);
  }

  /**
   * Normalize JSON configuration to standard format
   */
  private normalizeJsonConfig(data: any, filePath: string): Partial<SubAgentConfig> {
    const config: Partial<SubAgentConfig> = {};

    // Basic properties
    config.type = data.type || data.name || path.parse(filePath).name;
    config.displayName = data.displayName || data.display_name || data.name || config.type;
    config.description = data.description || '';

    // Tools
    config.allowedTools = this.normalizeArray(data.allowedTools || data.allowed_tools || data.tools || []);

    // Configuration settings
    if (data.config) {
      // Nested format
      config.contextSharing = data.config.contextSharing || data.config.context_sharing || 'partial';
      config.maxTurns = this.normalizeNumber(data.config.maxTurns || data.config.max_turns, 15);
      config.timeoutMs = this.normalizeNumber(data.config.timeoutMs || data.config.timeout_ms || data.config.timeout, 300000);
    } else {
      // Flat format
      config.contextSharing = data.contextSharing || data.context_sharing || 'partial';
      config.maxTurns = this.normalizeNumber(data.maxTurns || data.max_turns, 15);
      config.timeoutMs = this.normalizeNumber(data.timeoutMs || data.timeout_ms || data.timeout, 300000);
    }

    // System prompt
    config.systemPrompt = data.systemPrompt || data.system_prompt || data.prompt || '';

    // Resource limits
    const resourceLimits = data.resourceLimits || data.resource_limits || data.limits || {};
    config.resourceLimits = {
      maxConcurrent: this.normalizeNumber(resourceLimits.maxConcurrent || resourceLimits.max_concurrent, 2),
      maxMemoryMb: this.normalizeNumber(resourceLimits.maxMemoryMb || resourceLimits.max_memory_mb || resourceLimits.maxMemory, 512),
      maxTokens: this.normalizeNumber(resourceLimits.maxTokens || resourceLimits.max_tokens, 50000),
    };

    return config;
  }

  /**
   * Normalize array values
   */
  private normalizeArray(value: any): string[] {
    if (Array.isArray(value)) {
      return value.map(item => String(item));
    }
    if (typeof value === 'string') {
      // Handle comma-separated strings
      return value.split(',').map(item => item.trim()).filter(item => item.length > 0);
    }
    return [];
  }

  /**
   * Normalize number values
   */
  private normalizeNumber(value: any, defaultValue: number): number {
    if (typeof value === 'number' && !isNaN(value)) {
      return value;
    }
    if (typeof value === 'string') {
      const parsed = parseInt(value, 10);
      if (!isNaN(parsed)) {
        return parsed;
      }
    }
    return defaultValue;
  }

  /**
   * Validate and complete the configuration
   */
  private validateAndComplete(config: Partial<SubAgentConfig>, filePath: string): SubAgentConfig {
    const defaults = {
      type: path.parse(filePath).name,
      displayName: path.parse(filePath).name,
      description: '',
      allowedTools: [],
      contextSharing: 'partial' as const,
      maxTurns: 15,
      timeoutMs: 300000,
      systemPrompt: '',
      resourceLimits: {
        maxConcurrent: 2,
        maxMemoryMb: 512,
        maxTokens: 50000,
      },
    };

    return {
      ...defaults,
      ...config,
      resourceLimits: {
        ...defaults.resourceLimits,
        ...config.resourceLimits,
      },
    } as SubAgentConfig;
  }
}
