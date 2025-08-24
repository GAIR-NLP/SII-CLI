/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { Config } from '../../../config/config.js';
import { FlexibleConfigManager } from '../config/flexible-config-manager.js';
import { MarkdownConfigParser } from '../config/markdown-parser.js';
import { YamlConfigParser } from '../config/yaml-parser.js';
import { JsonConfigParser } from '../config/json-parser.js';

/**
 * Integration tests for configuration system using real files
 * This tests the actual parsing logic without mocks
 */
describe('Configuration Integration Tests', () => {
  let tempDir: string;
  let configManager: FlexibleConfigManager;
  let mockConfig: Config;

  beforeEach(async () => {
    // Create a temporary directory for test configs
    tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'sii-config-test-'));
    
    mockConfig = {} as Config;
    configManager = new FlexibleConfigManager(mockConfig);
    
    // Override config paths to use temp directory
    (configManager as any).configPaths = [tempDir];
  });

  afterEach(async () => {
    // Clean up temp directory
    if (fs.existsSync(tempDir)) {
      await fs.promises.rm(tempDir, { recursive: true, force: true });
    }
  });

  describe('Real File Parsing', () => {
    it('should correctly parse actual fixture files', async () => {
      const fixturesDir = path.join(__dirname, 'fixtures');
      
      // Copy fixture files to temp directory
      const files = await fs.promises.readdir(fixturesDir);
      for (const file of files) {
        const srcPath = path.join(fixturesDir, file);
        const destPath = path.join(tempDir, file);
        await fs.promises.copyFile(srcPath, destPath);
      }

      // Load configurations
      const configs = await configManager.loadAllConfigs();
      
      // Verify all three configs were loaded
      expect(configs.size).toBe(3);
      expect(configs.has('file-analyst')).toBe(true);
      expect(configs.has('research-agent')).toBe(true);
      expect(configs.has('code-reviewer')).toBe(true);

      // Test file-analyst (Markdown) - should extract displayName from title
      const fileAnalyst = configs.get('file-analyst');
      expect(fileAnalyst).toBeDefined();
      expect(fileAnalyst?.type).toBe('file-analyst');
      expect(fileAnalyst?.displayName).toBe('File Analyst'); // Should extract from "# File Analyst"
      expect(fileAnalyst?.description).toBe('Specialized in analyzing and understanding file structures and content');
      expect(fileAnalyst?.allowedTools).toContain('read_file');
      expect(fileAnalyst?.allowedTools).toContain('grep');
      expect(fileAnalyst?.contextSharing).toBe('partial');
      expect(fileAnalyst?.maxTurns).toBe(15);
      expect(fileAnalyst?.timeoutMs).toBe(480000); // 8 minutes
      expect(fileAnalyst?.resourceLimits.maxConcurrent).toBe(2);
      expect(fileAnalyst?.resourceLimits.maxMemoryMb).toBe(512);

      // Test research-agent (YAML)
      const researchAgent = configs.get('research-agent');
      expect(researchAgent).toBeDefined();
      expect(researchAgent?.type).toBe('research-agent');
      expect(researchAgent?.displayName).toBe('Research Agent');
      expect(researchAgent?.description).toBe('Specialized in comprehensive web research and information synthesis');
      expect(researchAgent?.allowedTools).toContain('web_search');
      expect(researchAgent?.allowedTools).toContain('web_fetch');
      expect(researchAgent?.contextSharing).toBe('minimal');
      expect(researchAgent?.maxTurns).toBe(20);
      expect(researchAgent?.timeoutMs).toBe(900000);
      expect(researchAgent?.resourceLimits.maxConcurrent).toBe(3);

      // Test code-reviewer (JSON)
      const codeReviewer = configs.get('code-reviewer');
      expect(codeReviewer).toBeDefined();
      expect(codeReviewer?.type).toBe('code-reviewer');
      expect(codeReviewer?.displayName).toBe('Code Reviewer');
      expect(codeReviewer?.description).toBe('Specialized in code review and quality analysis');
      expect(codeReviewer?.allowedTools).toContain('read_file');
      expect(codeReviewer?.allowedTools).toContain('grep');
      expect(codeReviewer?.contextSharing).toBe('partial');
      expect(codeReviewer?.maxTurns).toBe(10);
      expect(codeReviewer?.timeoutMs).toBe(600000);
      expect(codeReviewer?.resourceLimits.maxTokens).toBe(40000);
    });

    it('should handle invalid configuration files gracefully', async () => {
      // Create invalid files
      await fs.promises.writeFile(
        path.join(tempDir, 'invalid.md'),
        '# Invalid Config\n\nThis is missing required fields'
      );
      
      await fs.promises.writeFile(
        path.join(tempDir, 'broken.json'),
        '{ invalid json'
      );

      await fs.promises.writeFile(
        path.join(tempDir, 'empty.yaml'),
        ''
      );

      const configs = await configManager.loadAllConfigs();
      
      // Should not load any configs due to validation failures
      expect(configs.size).toBe(0);
    });
  });

  describe('Individual Parser Tests', () => {
    it('should correctly parse Markdown with title extraction', () => {
      const parser = new MarkdownConfigParser();
      const content = fs.readFileSync(path.join(__dirname, 'fixtures', 'file-analyst.md'), 'utf-8');
      
      const config = parser.parseConfig(content, 'file-analyst.md');
      
      expect(config.displayName).toBe('File Analyst');
      expect(config.type).toBe('file-analyst');
      expect(config.description).toBe('Specialized in analyzing and understanding file structures and content');
      expect(config.allowedTools).toEqual(['read_file', 'read_many_files', 'ls', 'grep', 'glob']);
      expect(config.systemPrompt).toContain('You are a specialized file analysis agent');
      expect(config.resourceLimits.maxMemoryMb).toBe(512);
    });

    it('should correctly parse YAML configuration', () => {
      const parser = new YamlConfigParser();
      const content = fs.readFileSync(path.join(__dirname, 'fixtures', 'research-agent.yaml'), 'utf-8');
      
      const config = parser.parseConfig(content, 'research-agent.yaml');
      
      expect(config.displayName).toBe('Research Agent');
      expect(config.type).toBe('research-agent');
      expect(config.allowedTools).toEqual(['web_search', 'web_fetch']);
      expect(config.systemPrompt).toContain('You are an advanced research agent');
      expect(config.resourceLimits.maxConcurrent).toBe(3);
    });

    it('should correctly parse JSON configuration', () => {
      const parser = new JsonConfigParser();
      const content = fs.readFileSync(path.join(__dirname, 'fixtures', 'code-reviewer.json'), 'utf-8');
      
      const config = parser.parseConfig(content, 'code-reviewer.json');
      
      expect(config.displayName).toBe('Code Reviewer');
      expect(config.type).toBe('code-reviewer');
      expect(config.allowedTools).toEqual(['read_file', 'read_many_files', 'grep', 'glob']);
      expect(config.systemPrompt).toContain('You are a code review specialist');
      expect(config.resourceLimits.maxTokens).toBe(40000);
    });
  });

  describe('Configuration Consistency', () => {
    it('should produce consistent output structure across all parsers', () => {
      const markdownParser = new MarkdownConfigParser();
      const yamlParser = new YamlConfigParser();
      const jsonParser = new JsonConfigParser();

      const mdContent = fs.readFileSync(path.join(__dirname, 'fixtures', 'file-analyst.md'), 'utf-8');
      const yamlContent = fs.readFileSync(path.join(__dirname, 'fixtures', 'research-agent.yaml'), 'utf-8');
      const jsonContent = fs.readFileSync(path.join(__dirname, 'fixtures', 'code-reviewer.json'), 'utf-8');

      const mdConfig = markdownParser.parseConfig(mdContent, 'file-analyst.md');
      const yamlConfig = yamlParser.parseConfig(yamlContent, 'research-agent.yaml');
      const jsonConfig = jsonParser.parseConfig(jsonContent, 'code-reviewer.json');

      // All configs should have the same structure
      const requiredFields = ['type', 'displayName', 'description', 'allowedTools', 'contextSharing', 'maxTurns', 'timeoutMs', 'systemPrompt', 'resourceLimits'];
      
      for (const field of requiredFields) {
        expect(mdConfig).toHaveProperty(field);
        expect(yamlConfig).toHaveProperty(field);
        expect(jsonConfig).toHaveProperty(field);
      }

      // Resource limits should have consistent structure
      const resourceFields = ['maxConcurrent', 'maxMemoryMb', 'maxTokens'];
      for (const field of resourceFields) {
        expect(mdConfig.resourceLimits).toHaveProperty(field);
        expect(yamlConfig.resourceLimits).toHaveProperty(field);
        expect(jsonConfig.resourceLimits).toHaveProperty(field);
      }

      // All displayNames should be properly set
      expect(mdConfig.displayName).toBeTruthy();
      expect(yamlConfig.displayName).toBeTruthy();
      expect(jsonConfig.displayName).toBeTruthy();
      
      // Types should match filenames
      expect(mdConfig.type).toBe('file-analyst');
      expect(yamlConfig.type).toBe('research-agent');
      expect(jsonConfig.type).toBe('code-reviewer');
    });
  });
});
