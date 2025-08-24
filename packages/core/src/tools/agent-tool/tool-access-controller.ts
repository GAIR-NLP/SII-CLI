/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { ToolRegistry } from '../tool-registry.js';
import { 
  SecurityRule, 
  SubAgentConfig, 
  ToolAccessDeniedError,
  RecursionPreventionRule,
  FileSystemAccessRule,
  NetworkAccessRule,
  ShellCommandRule
} from './types.js';

/**
 * Security rule that prevents privilege escalation attempts
 */
export class PrivilegeEscalationRule implements SecurityRule {
  name = 'PrivilegeEscalation';
  description = 'Prevents privilege escalation and unauthorized system access';

  private readonly dangerousPatterns = [
    'sudo', 'su ', 'passwd', 'chroot', 'setuid', 'setgid',
    'chmod 777', 'chmod +s', 'visudo', '/etc/sudoers',
  ];

  validate(tool: any): boolean {
    const toolName = tool.name?.toLowerCase() || '';
    const toolDescription = tool.description?.toLowerCase() || '';
    
    for (const pattern of this.dangerousPatterns) {
      if (toolName.includes(pattern.toLowerCase()) || 
          toolDescription.includes(pattern.toLowerCase())) {
        return false;
      }
    }
    
    return true;
  }
}

/**
 * Security rule that controls resource-intensive operations
 */
export class ResourceIntensiveRule implements SecurityRule {
  name = 'ResourceIntensive';
  description = 'Controls resource-intensive operations that could cause system overload';

  private readonly intensivePatterns = [
    'while true', 'for(;;)', 'infinite loop', 'fork bomb',
    'dd if=', 'mkfs', 'format', 'defrag',
    'stress test', 'benchmark', 'load test',
  ];

  validate(tool: any): boolean {
    const toolName = tool.name?.toLowerCase() || '';
    const toolDescription = tool.description?.toLowerCase() || '';
    
    for (const pattern of this.intensivePatterns) {
      if (toolName.includes(pattern.toLowerCase()) || 
          toolDescription.includes(pattern.toLowerCase())) {
        return false;
      }
    }
    
    return true;
  }
}

/**
 * Advanced security rule that prevents dangerous commands and patterns
 */
export class DangerousCommandRule implements SecurityRule {
  name = 'DangerousCommand';
  description = 'Prevents execution of dangerous system commands and patterns';

  private readonly dangerousPatterns = [
    // System modification commands
    'rm -rf', 'format', 'mkfs', 'fdisk',
    // Network attacks
    'wget', 'curl.*--data', 'nc -l', 'nmap',
    // Process manipulation
    'kill -9', 'killall', 'pkill',
    // File system attacks
    '/../', '/etc/passwd', '/etc/shadow',
    // Code execution
    'eval(', 'exec(', '`', '$()',
    // Privilege escalation
    'sudo', 'su -', 'chmod 777',
  ];

  validate(tool: any): boolean {
    const toolName = tool.name?.toLowerCase() || '';
    const toolDescription = tool.description?.toLowerCase() || '';
    
    // Check for dangerous patterns in tool name or description
    for (const pattern of this.dangerousPatterns) {
      if (toolName.includes(pattern.toLowerCase()) || 
          toolDescription.includes(pattern.toLowerCase())) {
        return false;
      }
    }
    
    return true;
  }
}

/**
 * Security rule that limits file system access to safe directories
 */
export class FileSystemBoundaryRule implements SecurityRule {
  name = 'FileSystemBoundary';
  description = 'Restricts file system access to safe directories';

  private readonly allowedPaths = [
    '/tmp',
    '/var/tmp',
    process.cwd(), // Current working directory
  ];

  private readonly blockedPaths = [
    '/etc',
    '/sys',
    '/proc',
    '/dev',
    '/root',
    '/boot',
    '/usr/bin',
    '/usr/sbin',
    '/sbin',
    '/bin',
  ];

  validate(_tool: any): boolean {
    // This is a placeholder implementation
    // In a full implementation, this would inspect tool parameters
    // and validate file paths during execution
    // The allowedPaths and blockedPaths would be used here
    console.debug(`FileSystemBoundaryRule: allowed paths: ${this.allowedPaths.length}, blocked paths: ${this.blockedPaths.length}`);
    return true;
  }
}

/**
 * Security rule that restricts network access
 */
export class NetworkBoundaryRule implements SecurityRule {
  name = 'NetworkBoundary';
  description = 'Restricts network access to approved domains and ports';

  private readonly allowedDomains = [
    'api.openai.com',
    'googleapis.com',
    'github.com',
    'npmjs.org',
  ];

  private readonly blockedPorts = [
    22, // SSH
    23, // Telnet
    3389, // RDP
    5432, // PostgreSQL
    3306, // MySQL
  ];

  validate(_tool: any): boolean {
    // This is a placeholder implementation
    // In a full implementation, this would inspect network requests
    // and validate domains/ports during execution
    // The allowedDomains and blockedPorts would be used here
    console.debug(`NetworkBoundaryRule: allowed domains: ${this.allowedDomains.length}, blocked ports: ${this.blockedPorts.length}`);
    return true;
  }
}

/**
 * Centralized tool access control system
 */
export class ToolAccessController {
  private readonly securityRules: SecurityRule[];
  private readonly toolWhitelist: Set<string>;
  private readonly toolBlacklist: Set<string>;

  constructor() {
    this.securityRules = [
      new RecursionPreventionRule(),
      new PrivilegeEscalationRule(),
      new ResourceIntensiveRule(),
      new DangerousCommandRule(),
      new FileSystemAccessRule(),
      new FileSystemBoundaryRule(),
      new NetworkAccessRule(),
      new NetworkBoundaryRule(),
      new ShellCommandRule(),
    ];

    // Initialize whitelists and blacklists
    this.toolWhitelist = new Set([
      'read_file',
      'write_file',
      'list_directory',
      'search_files',
      'git_status',
      'git_diff',
      'git_log',
      'npm_info',
      'python_exec',
      'node_exec',
      'bash_exec',
    ]);

    this.toolBlacklist = new Set([
      'agent_tool',     // Prevent recursion - main AgentTool
      'agent-tool',     // Prevent recursion - alternative naming
      'create_agent',   // Prevent recursion - alternative agent creation
      'spawn_agent',    // Prevent recursion - alternative agent spawning
      'sub_agent',      // Prevent recursion - sub-agent creation
      'delegate_task',  // Prevent recursion - task delegation
      'system_admin',   // System administration
      'root_access',    // Root access
      'sudo_exec',      // Sudo execution
      'network_scan',   // Network scanning
      'port_scan',      // Port scanning
    ]);
  }

  /**
   * Validate tool access for a sub-agent
   */
  validateToolAccess(toolName: string, subAgentId: string, tool: any): boolean {
    // Check blacklist first (explicit deny)
    if (this.toolBlacklist.has(toolName)) {
      throw new ToolAccessDeniedError(
        toolName, 
        subAgentId, 
        `Tool '${toolName}' is explicitly blacklisted for sub-agents`
      );
    }

    // Apply all security rules
    for (const rule of this.securityRules) {
      if (!rule.validate(tool)) {
        throw new ToolAccessDeniedError(
          toolName,
          subAgentId,
          `Tool '${toolName}' blocked by security rule: ${rule.name} - ${rule.description}`
        );
      }
    }

    return true;
  }

  /**
   * Create a restricted tool registry with validated tools
   */
  async createRestrictedRegistry(
    allowedTools: string[], 
    mainRegistry: ToolRegistry,
    subAgentId: string
  ): Promise<ToolRegistry> {
    const restrictedRegistry = new ToolRegistry((mainRegistry as any).config);
    const validatedTools: string[] = [];

    for (const toolName of allowedTools) {
      const tool = mainRegistry.getTool(toolName);
      if (!tool) {
        console.warn(`Tool '${toolName}' not found in main registry`);
        continue;
      }

      try {
        // Validate tool access
        if (this.validateToolAccess(toolName, subAgentId, tool)) {
          validatedTools.push(toolName);
          restrictedRegistry.registerTool(tool);
        }
      } catch (error) {
        if (error instanceof ToolAccessDeniedError) {
          console.warn(error.message);
        } else {
          console.error(`Error validating tool '${toolName}':`, error);
        }
      }
    }

    console.log(`Created restricted registry for sub-agent ${subAgentId} with ${validatedTools.length} tools: ${validatedTools.join(', ')}`);
    return restrictedRegistry;
  }

  /**
   * Add a custom security rule
   */
  addSecurityRule(rule: SecurityRule): void {
    this.securityRules.push(rule);
  }

  /**
   * Remove a security rule by name
   */
  removeSecurityRule(ruleName: string): boolean {
    const index = this.securityRules.findIndex(rule => rule.name === ruleName);
    if (index >= 0) {
      this.securityRules.splice(index, 1);
      return true;
    }
    return false;
  }

  /**
   * Add tool to whitelist
   */
  addToWhitelist(toolName: string): void {
    this.toolWhitelist.add(toolName);
  }

  /**
   * Add tool to blacklist
   */
  addToBlacklist(toolName: string): void {
    this.toolBlacklist.add(toolName);
  }

  /**
   * Get current security configuration
   */
  getSecurityInfo(): {
    rules: { name: string; description: string }[];
    whitelist: string[];
    blacklist: string[];
  } {
    return {
      rules: this.securityRules.map(rule => ({
        name: rule.name,
        description: rule.description,
      })),
      whitelist: Array.from(this.toolWhitelist),
      blacklist: Array.from(this.toolBlacklist),
    };
  }

  /**
   * Validate a complete sub-agent configuration for security
   */
  validateAgentConfig(config: SubAgentConfig): { valid: boolean; issues: string[] } {
    const issues: string[] = [];

    // Check for dangerous tool combinations
    const dangerousTools = config.allowedTools.filter(tool => 
      this.toolBlacklist.has(tool)
    );
    if (dangerousTools.length > 0) {
      issues.push(`Configuration includes blacklisted tools: ${dangerousTools.join(', ')}`);
    }

    // Check resource limits
    if (config.resourceLimits.maxConcurrent > 10) {
      issues.push(`Maximum concurrent instances too high: ${config.resourceLimits.maxConcurrent} (max: 10)`);
    }

    if (config.resourceLimits.maxMemoryMb > 2048) {
      issues.push(`Maximum memory too high: ${config.resourceLimits.maxMemoryMb}MB (max: 2048MB)`);
    }

    if (config.maxTurns > 100) {
      issues.push(`Maximum turns too high: ${config.maxTurns} (max: 100)`);
    }

    if (config.timeoutMs > 1800000) { // 30 minutes
      issues.push(`Timeout too long: ${config.timeoutMs}ms (max: 30 minutes)`);
    }

    return {
      valid: issues.length === 0,
      issues,
    };
  }
}