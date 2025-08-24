/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import * as path from 'path';
import { SubAgentConfig } from '../types.js';

/**
 * Parser for YAML-format agent configuration files
 */
export class YamlConfigParser {
  /**
   * Parse a YAML configuration file into a SubAgentConfig
   */
  parseConfig(content: string, filePath: string): SubAgentConfig {
    let data: any;
    
    try {
      // Try to import js-yaml dynamically
      const yaml = require('js-yaml');
      data = yaml.load(content);
    } catch (error) {
      // If js-yaml is not available, try a simple YAML parser
      data = this.parseSimpleYaml(content);
    }

    if (!data || typeof data !== 'object') {
      throw new Error('Invalid YAML configuration format');
    }

    return {
      type: data.name || path.parse(filePath).name,
      displayName: data.displayName || data.name || path.parse(filePath).name,
      description: data.description || '',
      allowedTools: Array.isArray(data.allowedTools) ? data.allowedTools : [],
      contextSharing: data.config?.contextSharing || 'partial',
      maxTurns: data.config?.maxTurns || 15,
      timeoutMs: data.config?.timeoutMs || 300000,
      systemPrompt: data.systemPrompt || '',
      resourceLimits: {
        maxConcurrent: data.resourceLimits?.maxConcurrent || 2,
        maxMemoryMb: data.resourceLimits?.maxMemoryMb || 512,
        maxTokens: data.resourceLimits?.maxTokens || 50000,
      },
    };
  }

  /**
   * Simple YAML parser for basic configurations (fallback when js-yaml is not available)
   */
  private parseSimpleYaml(content: string): any {
    const result: any = {};
    const lines = content.split('\n');
    let currentSection: any = result;
    let currentKey = '';
    let indentLevel = 0;
    let inMultilineString = false;
    let multilineContent: string[] = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmedLine = line.trim();

      // Skip comments and empty lines
      if (trimmedLine.startsWith('#') || trimmedLine === '') {
        if (inMultilineString) {
          multilineContent.push('');
        }
        continue;
      }

      const currentIndent = line.length - line.trimStart().length;

      // Handle multiline strings
      if (inMultilineString) {
        if (currentIndent > indentLevel || trimmedLine === '') {
          multilineContent.push(line.slice(indentLevel + 2)); // Remove base indent
          continue;
        } else {
          // End of multiline string
          currentSection[currentKey] = multilineContent.join('\n').trim();
          inMultilineString = false;
          multilineContent = [];
          // Continue processing this line
        }
      }

      // Parse key-value pairs
      const colonIndex = line.indexOf(':');
      if (colonIndex > 0) {
        const key = line.slice(0, colonIndex).trim();
        const value = line.slice(colonIndex + 1).trim();

        if (currentIndent === 0) {
          // Top-level key
          if (value === '') {
            // Section header
            result[key] = {};
            currentSection = result[key];
          } else if (value === '|') {
            // Multiline string
            currentKey = key;
            indentLevel = currentIndent;
            inMultilineString = true;
            multilineContent = [];
          } else {
            // Simple value
            result[key] = this.parseValue(value);
          }
        } else {
          // Nested key
          if (value === '|') {
            // Multiline string in section
            currentKey = key;
            indentLevel = currentIndent;
            inMultilineString = true;
            multilineContent = [];
          } else {
            currentSection[key] = this.parseValue(value);
          }
        }
      } else if (trimmedLine.startsWith('-')) {
        // Array item
        const value = trimmedLine.slice(1).trim();
        if (!Array.isArray(currentSection)) {
          // Find the parent array key
          const parentKey = this.findParentArrayKey(lines, i);
          if (parentKey && !result[parentKey]) {
            result[parentKey] = [];
          }
          if (parentKey) {
            result[parentKey].push(this.parseValue(value));
          }
        }
      }
    }

    // Handle final multiline string
    if (inMultilineString) {
      currentSection[currentKey] = multilineContent.join('\n').trim();
    }

    return result;
  }

  /**
   * Find the parent key for an array item
   */
  private findParentArrayKey(lines: string[], currentIndex: number): string | null {
    for (let i = currentIndex - 1; i >= 0; i--) {
      const line = lines[i].trim();
      if (line && !line.startsWith('-') && !line.startsWith('#')) {
        const colonIndex = line.indexOf(':');
        if (colonIndex > 0) {
          return line.slice(0, colonIndex).trim();
        }
      }
    }
    return null;
  }

  /**
   * Parse a value string into appropriate type
   */
  private parseValue(value: string): any {
    const trimmed = value.trim();

    // Remove quotes
    if ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
        (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
      return trimmed.slice(1, -1);
    }

    // Boolean values
    if (trimmed === 'true') return true;
    if (trimmed === 'false') return false;

    // Null values
    if (trimmed === 'null' || trimmed === '~') return null;

    // Numbers
    if (/^\d+$/.test(trimmed)) {
      return parseInt(trimmed, 10);
    }
    if (/^\d+\.\d+$/.test(trimmed)) {
      return parseFloat(trimmed);
    }

    // String
    return trimmed;
  }
}
