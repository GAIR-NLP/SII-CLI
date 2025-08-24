/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import * as path from 'path';
import { SubAgentConfig } from '../types.js';

/**
 * Parser for Markdown-format agent configuration files
 */
export class MarkdownConfigParser {
  /**
   * Parse a Markdown configuration file into a SubAgentConfig
   */
  parseConfig(content: string, filePath: string): SubAgentConfig {
    const config: Partial<SubAgentConfig> = {};

    // Extract title as display name
    const titleMatch = content.match(/^#\s+(.+)$/m);
    config.displayName = titleMatch?.[1]?.trim() || path.parse(filePath).name;

    // Set type from filename
    config.type = path.parse(filePath).name;

    // Extract description from the first paragraph after title
    config.description = this.extractDescription(content);

    // Parse configuration section
    const configSection = this.extractSection(content, '## Configuration');
    if (configSection) {
      config.contextSharing = this.extractConfigValue(configSection, 'Context Sharing') as any || 'partial';
      config.maxTurns = parseInt(this.extractConfigValue(configSection, 'Max Turns') || '15');
      config.timeoutMs = this.parseTimeout(this.extractConfigValue(configSection, 'Timeout'));
    }

    // Extract allowed tools
    config.allowedTools = this.extractAllowedTools(content);

    // Extract system prompt
    config.systemPrompt = this.extractSystemPrompt(content);

    // Parse resource limits
    const resourceSection = this.extractSection(content, '## Resource Limits');
    if (resourceSection) {
      config.resourceLimits = this.parseResourceLimits(resourceSection);
    }

    return this.validateAndComplete(config, filePath);
  }

  /**
   * Extract description from content
   */
  private extractDescription(content: string): string {
    // Look for description in bold format: **Description:** text
    const descMatch = content.match(/\*\*Description:\*\*\s*(.+?)(?:\n|$)/);
    if (descMatch) {
      return descMatch[1].trim();
    }

    // Fallback: extract first paragraph after title
    const lines = content.split('\n');
    let foundTitle = false;
    for (const line of lines) {
      if (line.startsWith('#') && !foundTitle) {
        foundTitle = true;
        continue;
      }
      if (foundTitle && line.trim() && !line.startsWith('#') && !line.startsWith('**')) {
        return line.trim();
      }
    }

    return '';
  }

  /**
   * Extract a section by header name
   */
  private extractSection(content: string, headerName: string): string | null {
    const headerRegex = new RegExp(`^${headerName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'm');
    const match = content.match(headerRegex);
    
    if (!match) {
      return null;
    }

    const startIndex = match.index! + match[0].length;
    const nextHeaderMatch = content.slice(startIndex).match(/^##?\s+/m);
    const endIndex = nextHeaderMatch ? startIndex + nextHeaderMatch.index! : content.length;

    return content.slice(startIndex, endIndex).trim();
  }

  /**
   * Extract configuration value from a section
   */
  private extractConfigValue(section: string, key: string): string | null {
    const patterns = [
      new RegExp(`^-\\s*\\*\\*${key}:\\*\\*\\s*(.+)$`, 'm'),
      new RegExp(`^\\*\\*${key}:\\*\\*\\s*(.+)$`, 'm'),
      new RegExp(`^-\\s*${key}:\\s*(.+)$`, 'm'),
      new RegExp(`^${key}:\\s*(.+)$`, 'm'),
    ];

    for (const pattern of patterns) {
      const match = section.match(pattern);
      if (match) {
        return match[1].trim();
      }
    }

    return null;
  }

  /**
   * Parse timeout value from string
   */
  private parseTimeout(timeoutStr: string | null): number {
    if (!timeoutStr) {
      return 300000; // 5 minutes default
    }

    const lowerStr = timeoutStr.toLowerCase();
    
    // Parse "X minutes" format
    const minutesMatch = lowerStr.match(/(\d+)\s*minutes?/);
    if (minutesMatch) {
      return parseInt(minutesMatch[1]) * 60 * 1000;
    }

    // Parse "X seconds" format
    const secondsMatch = lowerStr.match(/(\d+)\s*seconds?/);
    if (secondsMatch) {
      return parseInt(secondsMatch[1]) * 1000;
    }

    // Parse raw number (assume milliseconds)
    const numberMatch = lowerStr.match(/(\d+)/);
    if (numberMatch) {
      return parseInt(numberMatch[1]);
    }

    return 300000; // Default 5 minutes
  }

  /**
   * Extract allowed tools from the content
   */
  private extractAllowedTools(content: string): string[] {
    const toolsSection = this.extractSection(content, '## Allowed Tools');
    if (!toolsSection) {
      return [];
    }

    const tools: string[] = [];
    const lines = toolsSection.split('\n');

    for (const line of lines) {
      // Match patterns like: - `tool_name` - Description
      const match = line.match(/^-\s*`([^`]+)`/);
      if (match) {
        tools.push(match[1]);
      }
    }

    return tools;
  }

  /**
   * Extract system prompt from the content
   */
  private extractSystemPrompt(content: string): string {
    const promptSection = this.extractSection(content, '## System Prompt');
    if (!promptSection) {
      return '';
    }

    return promptSection
      .replace(/^#+\s+.+$/gm, '')  // Remove headers
      .replace(/^\s*-\s+/gm, '• ') // Convert lists
      .replace(/\*\*(.+?)\*\*/g, '$1') // Remove bold
      .trim();
  }

  /**
   * Parse resource limits from a section
   */
  private parseResourceLimits(section: string): {
    maxConcurrent: number;
    maxMemoryMb: number;
    maxTokens: number;
  } {
    const defaults = {
      maxConcurrent: 2,
      maxMemoryMb: 512,
      maxTokens: 50000,
    };

    const maxConcurrentStr = this.extractConfigValue(section, 'Max Concurrent');
    const maxMemoryStr = this.extractConfigValue(section, 'Max Memory');
    const maxTokensStr = this.extractConfigValue(section, 'Max Tokens');

    return {
      maxConcurrent: maxConcurrentStr ? parseInt(maxConcurrentStr) : defaults.maxConcurrent,
      maxMemoryMb: maxMemoryStr ? this.parseMemoryValue(maxMemoryStr) : defaults.maxMemoryMb,
      maxTokens: maxTokensStr ? parseInt(maxTokensStr) : defaults.maxTokens,
    };
  }

  /**
   * Parse memory value (handles MB, GB suffixes)
   */
  private parseMemoryValue(memoryStr: string): number {
    const lowerStr = memoryStr.toLowerCase();
    
    const gbMatch = lowerStr.match(/(\d+)\s*gb/);
    if (gbMatch) {
      return parseInt(gbMatch[1]) * 1024;
    }

    const mbMatch = lowerStr.match(/(\d+)\s*mb/);
    if (mbMatch) {
      return parseInt(mbMatch[1]);
    }

    // Assume MB if no unit specified
    const numberMatch = lowerStr.match(/(\d+)/);
    if (numberMatch) {
      return parseInt(numberMatch[1]);
    }

    return 512; // Default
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
