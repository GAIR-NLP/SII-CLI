/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import * as fs from 'fs';
import * as os from 'os';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Config } from '../../../config/config.js';
import { FlexibleConfigManager } from '../config/flexible-config-manager.js';

// Mock dependencies
vi.mock('../../../config/config.js');
vi.mock('fs');
vi.mock('os');

describe('FlexibleConfigManager', () => {
  let configManager: FlexibleConfigManager;
  let mockConfig: Config;
  let mockTempDir: string;

  beforeEach(() => {
    mockTempDir = '/tmp/test-sii-configs';
    
    // Mock os.homedir
    vi.mocked(os.homedir).mockReturnValue('/home/testuser');
    
    // Mock process.cwd
    vi.spyOn(process, 'cwd').mockReturnValue('/project');

    // Mock fs methods
    vi.mocked(fs.existsSync).mockReturnValue(false);
    vi.mocked(fs.promises.readdir).mockResolvedValue([]);
    vi.mocked(fs.promises.readFile).mockResolvedValue('');
    vi.mocked(fs.promises.mkdir).mockResolvedValue(undefined);

    mockConfig = {} as Config;
    configManager = new FlexibleConfigManager(mockConfig);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('constructor', () => {
    it('should initialize with correct config paths', () => {
      const paths = configManager.getConfigPaths();
      expect(paths).toEqual([
        '/home/testuser/.sii/agents',
        '/project/.sii/agents'
      ]);
    });
  });

  describe('loadAllConfigs', () => {
    it('should return empty map when no config directories exist', async () => {
      vi.mocked(fs.existsSync).mockReturnValue(false);
      
      const configs = await configManager.loadAllConfigs();
      expect(configs.size).toBe(0);
    });

    it('should load configurations from existing directories', async () => {
      // Mock directory exists
      vi.mocked(fs.existsSync).mockReturnValue(true);
      
      // Mock file listing
      vi.mocked(fs.promises.readdir).mockResolvedValue([
        { name: 'file-analyst.md', isFile: () => true } as any,
        { name: 'research-agent.yaml', isFile: () => true } as any,
        { name: '.hidden', isFile: () => true } as any, // Should be ignored
        { name: 'subdir', isFile: () => false } as any, // Should be ignored
      ]);

      // Mock file content
      const markdownContent = `# File Analyst

**Description:** Analyzes files and code structure

## Configuration
- **Context Sharing:** partial
- **Max Turns:** 15
- **Timeout:** 5 minutes

## Allowed Tools
- \`read_file\` - Read file contents
- \`ls\` - List directory contents

## System Prompt
You are a file analysis specialist.

## Resource Limits
- **Max Concurrent:** 2
- **Max Memory:** 512 MB
- **Max Tokens:** 50000`;

      const yamlContent = `name: research-agent
displayName: Research Agent
description: Web research specialist
allowedTools:
  - web_search
  - web_fetch
config:
  contextSharing: minimal
  maxTurns: 20
  timeoutMs: 900000
systemPrompt: |
  You are a research specialist.
resourceLimits:
  maxConcurrent: 3
  maxMemoryMb: 256
  maxTokens: 50000`;

      vi.mocked(fs.promises.readFile)
        .mockResolvedValueOnce(markdownContent)
        .mockResolvedValueOnce(yamlContent);

      const configs = await configManager.loadAllConfigs();
      
      expect(configs.size).toBe(2);
      expect(configs.has('file-analyst')).toBe(true);
      expect(configs.has('research-agent')).toBe(true);
      
      const fileAnalyst = configs.get('file-analyst');
      expect(fileAnalyst?.displayName).toBe('File Analyst');
      expect(fileAnalyst?.allowedTools).toContain('read_file');
      
      const researchAgent = configs.get('research-agent');
      expect(researchAgent?.displayName).toBe('Research Agent');
      expect(researchAgent?.allowedTools).toContain('web_search');
    });
  });

  describe('getAgentConfig', () => {
    it('should return undefined for non-existent agent type', () => {
      const config = configManager.getAgentConfig('non-existent');
      expect(config).toBeUndefined();
    });

    it('should return config after loading', async () => {
      // Setup mock for loading
      vi.mocked(fs.existsSync).mockReturnValue(true);
      vi.mocked(fs.promises.readdir).mockResolvedValue([
        { name: 'test-agent.json', isFile: () => true } as any,
      ]);

      const jsonContent = JSON.stringify({
        name: 'test-agent',
        displayName: 'Test Agent',
        description: 'Test description',
        allowedTools: ['read_file'],
        systemPrompt: 'Test prompt',
        resourceLimits: {
          maxConcurrent: 1,
          maxMemoryMb: 256,
          maxTokens: 10000
        }
      });

      vi.mocked(fs.promises.readFile).mockResolvedValue(jsonContent);

      await configManager.loadAllConfigs();
      const config = configManager.getAgentConfig('test-agent');
      
      expect(config).toBeDefined();
      expect(config?.displayName).toBe('Test Agent');
    });
  });

  describe('getAvailableAgentTypes', () => {
    it('should return empty array when no configs loaded', () => {
      const types = configManager.getAvailableAgentTypes();
      expect(types).toEqual([]);
    });

    it('should return loaded agent types', async () => {
      // Setup mock for loading
      vi.mocked(fs.existsSync).mockReturnValue(true);
      vi.mocked(fs.promises.readdir).mockResolvedValue([
        { name: 'agent1.md', isFile: () => true } as any,
        { name: 'agent2.yaml', isFile: () => true } as any,
      ]);

      const markdownContent = `# Test Agent

**Description:** Test agent description

## Configuration
- **Context Sharing:** partial
- **Max Turns:** 15
- **Timeout:** 5 minutes

## Allowed Tools
- \`read_file\` - Read files

## System Prompt
Test system prompt for the agent.

## Resource Limits
- **Max Concurrent:** 2
- **Max Memory:** 512 MB
- **Max Tokens:** 50000`;

      const yamlContent = `name: agent2
displayName: Agent 2
description: Test agent 2 description
allowedTools:
  - read_file
config:
  contextSharing: partial
  maxTurns: 15
  timeoutMs: 300000
systemPrompt: Test system prompt for agent 2.
resourceLimits:
  maxConcurrent: 2
  maxMemoryMb: 512
  maxTokens: 50000`;

      vi.mocked(fs.promises.readFile)
        .mockResolvedValueOnce(markdownContent)
        .mockResolvedValueOnce(yamlContent);

      await configManager.loadAllConfigs();
      const types = configManager.getAvailableAgentTypes();

      expect(types).toContain('agent1');
      expect(types).toContain('agent2');
    });
  });

  describe('ensureConfigDirectories', () => {
    it('should create directories that do not exist', async () => {
      vi.mocked(fs.existsSync).mockReturnValue(false);
      
      await configManager.ensureConfigDirectories();
      
      expect(fs.promises.mkdir).toHaveBeenCalledWith('/home/testuser/.sii/agents', { recursive: true });
      expect(fs.promises.mkdir).toHaveBeenCalledWith('/project/.sii/agents', { recursive: true });
    });

    it('should not create directories that already exist', async () => {
      vi.mocked(fs.existsSync).mockReturnValue(true);
      
      await configManager.ensureConfigDirectories();
      
      expect(fs.promises.mkdir).not.toHaveBeenCalled();
    });
  });

  describe('getDirectoryStatus', () => {
    it('should return status for all config directories', () => {
      vi.mocked(fs.existsSync)
        .mockReturnValueOnce(true)  // Global directory exists
        .mockReturnValueOnce(false); // Project directory doesn't exist

      const status = configManager.getDirectoryStatus();
      
      expect(status).toEqual([
        { path: '/home/testuser/.sii/agents', exists: true },
        { path: '/project/.sii/agents', exists: false }
      ]);
    });
  });

  describe('reloadConfigs', () => {
    it('should reload all configurations', async () => {
      const loadAllConfigsSpy = vi.spyOn(configManager, 'loadAllConfigs');
      
      await configManager.reloadConfigs();
      
      expect(loadAllConfigsSpy).toHaveBeenCalled();
    });
  });

  describe('file processing', () => {
    it('should skip hidden files', async () => {
      vi.mocked(fs.existsSync).mockReturnValue(true);
      vi.mocked(fs.promises.readdir).mockResolvedValue([
        { name: '.hidden.md', isFile: () => true } as any,
        { name: 'visible.md', isFile: () => true } as any,
      ]);

      const testContent = `# Test Agent

**Description:** Test agent description

## Configuration
- **Context Sharing:** partial
- **Max Turns:** 15
- **Timeout:** 5 minutes

## Allowed Tools
- \`read_file\` - Read files

## System Prompt
Test system prompt for the agent.

## Resource Limits
- **Max Concurrent:** 2
- **Max Memory:** 512 MB
- **Max Tokens:** 50000`;

      vi.mocked(fs.promises.readFile).mockResolvedValue(testContent);

      const configs = await configManager.loadAllConfigs();

      expect(configs.size).toBe(1);
      expect(configs.has('visible')).toBe(true);
      expect(configs.has('.hidden')).toBe(false);
    });

    it('should skip unsupported file extensions', async () => {
      vi.mocked(fs.existsSync).mockReturnValue(true);
      vi.mocked(fs.promises.readdir).mockResolvedValue([
        { name: 'config.txt', isFile: () => true } as any,
        { name: 'config.md', isFile: () => true } as any,
      ]);

      const testContent = `# Test Agent

**Description:** Test agent description

## Configuration
- **Context Sharing:** partial
- **Max Turns:** 15
- **Timeout:** 5 minutes

## Allowed Tools
- \`read_file\` - Read files

## System Prompt
Test system prompt for the agent.

## Resource Limits
- **Max Concurrent:** 2
- **Max Memory:** 512 MB
- **Max Tokens:** 50000`;

      vi.mocked(fs.promises.readFile).mockResolvedValue(testContent);

      const configs = await configManager.loadAllConfigs();

      expect(configs.size).toBe(1);
      expect(configs.has('config')).toBe(true);
    });
  });
});
