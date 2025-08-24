/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { Config } from '../../../config/config.js';
import { SubAgentConfig, ValidationResult } from '../types.js';
import { MarkdownConfigParser } from './markdown-parser.js';
import { YamlConfigParser } from './yaml-parser.js';
import { JsonConfigParser } from './json-parser.js';
import { ConfigValidator } from './config-validator.js';

/**
 * Multi-format, directory-based configuration manager for sub-agent types
 */
export class FlexibleConfigManager {
  private configCache = new Map<string, SubAgentConfig>();
  private configPaths: string[];
  private fileWatcher?: any; // Will be chokidar.FSWatcher when implemented
  private markdownParser: MarkdownConfigParser;
  private yamlParser: YamlConfigParser;
  private jsonParser: JsonConfigParser;
  private validator: ConfigValidator;

  constructor(private readonly config: Config) {
    this.configPaths = [
      path.join(os.homedir(), '.sii', 'agents'),     // Global configs
      path.join(process.cwd(), '.sii', 'agents')     // Project configs
    ];
    
    this.markdownParser = new MarkdownConfigParser();
    this.yamlParser = new YamlConfigParser();
    this.jsonParser = new JsonConfigParser();
    this.validator = new ConfigValidator();
    
    // TODO: Setup file watcher in task 3.2.4
    // this.setupConfigWatcher();
  }

  /**
   * Load all configurations from both global and project directories
   */
  async loadAllConfigs(): Promise<Map<string, SubAgentConfig>> {
    const configs = new Map<string, SubAgentConfig>();

    // Load global configurations first
    await this.loadConfigsFromDirectory(this.configPaths[0], configs);

    // Load project configurations (can override global)
    await this.loadConfigsFromDirectory(this.configPaths[1], configs);

    this.configCache = configs;
    return configs;
  }

  /**
   * Get a specific agent configuration by type
   */
  getAgentConfig(agentType: string): SubAgentConfig | undefined {
    return this.configCache.get(agentType);
  }

  /**
   * Get all available agent types
   */
  getAvailableAgentTypes(): string[] {
    return Array.from(this.configCache.keys());
  }

  /**
   * Reload configurations from disk
   */
  async reloadConfigs(): Promise<void> {
    await this.loadAllConfigs();
  }

  /**
   * Load configurations from a specific directory
   */
  private async loadConfigsFromDirectory(
    dirPath: string,
    configs: Map<string, SubAgentConfig>
  ): Promise<void> {
    if (!fs.existsSync(dirPath)) {
      return;
    }

    try {
      const files = await fs.promises.readdir(dirPath, { withFileTypes: true });

      for (const file of files) {
        if (this.shouldProcessFile(file, dirPath)) {
          const filePath = path.join(dirPath, file.name);
          const config = await this.loadConfigFile(filePath);

          if (config) {
            const agentType = path.parse(file.name).name;
            configs.set(agentType, config);
          }
        }
      }
    } catch (error) {
      console.warn(`Failed to read configuration directory ${dirPath}:`, error);
    }
  }

  /**
   * Check if a file should be processed as a configuration file
   */
  private shouldProcessFile(file: fs.Dirent, dirPath: string): boolean {
    if (!file.isFile()) {
      return false;
    }

    // Skip hidden files
    if (file.name.startsWith('.')) {
      return false;
    }

    // Skip files in disabled directory
    if (path.basename(dirPath) === 'disabled') {
      return false;
    }

    // Only process supported file extensions
    const ext = path.extname(file.name).toLowerCase();
    return ['.md', '.markdown', '.yaml', '.yml', '.json'].includes(ext);
  }

  /**
   * Load and parse a single configuration file
   */
  private async loadConfigFile(filePath: string): Promise<SubAgentConfig | null> {
    try {
      const ext = path.extname(filePath).toLowerCase();
      const content = await fs.promises.readFile(filePath, 'utf-8');

      let config: SubAgentConfig;

      switch (ext) {
        case '.md':
        case '.markdown':
          config = this.markdownParser.parseConfig(content, filePath);
          break;
        case '.yaml':
        case '.yml':
          config = this.yamlParser.parseConfig(content, filePath);
          break;
        case '.json':
          config = this.jsonParser.parseConfig(content, filePath);
          break;
        default:
          console.warn(`Unsupported config file format: ${filePath}`);
          return null;
      }

      // Validate the configuration
      const validationResult = this.validator.validateConfig(config, filePath);
      
      if (!validationResult.isValid) {
        console.error(`Invalid configuration in ${filePath}:`, validationResult.errors);
        return null;
      }

      if (validationResult.warnings.length > 0) {
        console.warn(`Configuration warnings in ${filePath}:`, validationResult.warnings);
      }

      return config;

    } catch (error) {
      console.error(`Failed to parse config file ${filePath}:`, error);
      return null;
    }
  }

  /**
   * Reload a specific configuration file
   */
  async reloadConfig(filePath: string): Promise<void> {
    const config = await this.loadConfigFile(filePath);
    if (config) {
      const agentType = path.parse(filePath).name;
      this.configCache.set(agentType, config);
    }
  }

  /**
   * Get configuration file paths for debugging
   */
  getConfigPaths(): string[] {
    return [...this.configPaths];
  }

  /**
   * Check if configuration directories exist
   */
  getDirectoryStatus(): { path: string; exists: boolean }[] {
    return this.configPaths.map(configPath => ({
      path: configPath,
      exists: fs.existsSync(configPath)
    }));
  }

  /**
   * Create configuration directories if they don't exist
   */
  async ensureConfigDirectories(): Promise<void> {
    for (const configPath of this.configPaths) {
      if (!fs.existsSync(configPath)) {
        try {
          await fs.promises.mkdir(configPath, { recursive: true });
        } catch (error) {
          console.warn(`Failed to create config directory ${configPath}:`, error);
        }
      }
    }
  }

  /**
   * Get cached configurations (for testing)
   */
  getCachedConfigs(): Map<string, SubAgentConfig> {
    return new Map(this.configCache);
  }
}
