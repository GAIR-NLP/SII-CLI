/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { randomUUID } from 'crypto';
import { Config } from '../../config/config.js';
import { GeminiClient } from '../../core/client.js';
import { ToolRegistry } from '../tool-registry.js';
import { FlexibleConfigManager } from './config/flexible-config-manager.js';
import { SubAgent } from './sub-agent.js';
import { ToolAccessController } from './tool-access-controller.js';
import {
    AgentToolParams,
    ResourceLimitExceededError,
    ResourceLimits,
    ResourceUsage,
    SecurityRule,
    SubAgentConfig,
} from './types.js';

/**
 * Manages sub-agent lifecycle, configuration, and resource allocation
 */
export class SubAgentManager {
  private activeSubAgents = new Map<string, SubAgent>();
  private resourceTracker: ResourceTracker;
  private configManager: FlexibleConfigManager;
  private toolAccessController: ToolAccessController;
  private configCache = new Map<string, SubAgentConfig>(); // FIXED: Add missing configCache property

  constructor(
    private readonly config: Config,
    private readonly geminiClient: GeminiClient
  ) {
    this.resourceTracker = new ResourceTracker(config);
    this.configManager = new FlexibleConfigManager(config);
    this.toolAccessController = new ToolAccessController();
  }

  /**
   * Initialize the SubAgentManager (must be called after construction)
   */
  async initialize(): Promise<void> {
    await this.initializeConfigurations();
  }

  /**
   * Create a new sub-agent instance
   */
  async createSubAgent(params: AgentToolParams): Promise<SubAgent> {
    // Get agent configuration first
    const agentConfig = this.getAgentConfig(params.agentType);
    if (!agentConfig) {
      throw new Error(`Unknown agent type: ${params.agentType}`);
    }

    // Check agent-specific concurrent limit
    const currentAgentCount = this.getActiveAgentCountByType(params.agentType);
    if (currentAgentCount >= agentConfig.resourceLimits.maxConcurrent) {
      throw new ResourceLimitExceededError(
        'concurrent_agents',
        currentAgentCount,
        agentConfig.resourceLimits.maxConcurrent
      );
    }

    // Check global resource limits including memory requirements
    const memoryRequired = agentConfig.resourceLimits.maxMemoryMb;
    if (!this.resourceTracker.canCreateSubAgentWithRequirements(memoryRequired)) {
      const limits = this.resourceTracker.getLimits();
      throw new ResourceLimitExceededError(
        'global_resource_limits',
        this.activeSubAgents.size,
        limits.maxConcurrent
      );
    }

    // Create sub-agent instance
    const subAgentId = this.generateSubAgentId();
    const subAgent = new SubAgent(
      subAgentId,
      agentConfig,
      await this.createRestrictedToolRegistry(agentConfig.allowedTools, subAgentId),
      await this.createSubAgentClient(agentConfig)
    );

    // Register and track
    this.activeSubAgents.set(subAgentId, subAgent);
    this.resourceTracker.trackSubAgent(subAgentId, agentConfig.resourceLimits);

    return subAgent;
  }

  /**
   * Get agent configuration by type
   * FIXED: Check cache first, then config manager
   */
  getAgentConfig(agentType: string): SubAgentConfig | undefined {
    return this.configCache.get(agentType) || this.configManager.getAgentConfig(agentType);
  }

  /**
   * Get all available agent types
   */
  getAvailableAgentTypes(): string[] {
    return this.configManager.getAvailableAgentTypes();
  }

  /**
   * Get count of active agents by type
   */
  private getActiveAgentCountByType(agentType: string): number {
    let count = 0;
    for (const subAgent of this.activeSubAgents.values()) {
      // Check if the sub-agent has a config and the type matches
      const config = (subAgent as any).config;
      if (config && config.type === agentType) {
        count++;
      }
    }
    return count;
  }

  /**
   * Clean up a completed sub-agent
   */
  async cleanupSubAgent(subAgentId: string): Promise<void> {
    const subAgent = this.activeSubAgents.get(subAgentId);
    if (subAgent) {
      this.activeSubAgents.delete(subAgentId);
      this.resourceTracker.untrackSubAgent(subAgentId);
    }
  }

  /**
   * Get current resource usage statistics
   */
  getResourceUsage(): {
    activeAgents: number;
    maxConcurrent: number;
    totalMemoryUsage: number;
    maxTotalMemory: number;
  } {
    const limits = this.resourceTracker.getLimits();
    return {
      activeAgents: this.activeSubAgents.size,
      maxConcurrent: limits.maxConcurrent,
      totalMemoryUsage: this.resourceTracker.getTotalMemoryUsage(),
      maxTotalMemory: limits.maxTotalMemory,
    };
  }

  /**
   * Generate unique ID for sub-agents
   */
  private generateSubAgentId(): string {
    return `sub-agent-${randomUUID()}`;
  }

  /**
   * Create restricted tool registry with only allowed tools
   */
  private async createRestrictedToolRegistry(allowedTools: string[], subAgentId: string): Promise<ToolRegistry> {
    const mainRegistry = await this.config.getToolRegistry();
    
    // Use the new ToolAccessController for enhanced security
    return await this.toolAccessController.createRestrictedRegistry(
      allowedTools,
      mainRegistry,
      subAgentId
    );
  }

  /**
   * Add a custom security rule to the tool access controller
   */
  addSecurityRule(rule: SecurityRule): void {
    this.toolAccessController.addSecurityRule(rule);
  }

  /**
   * Get current security configuration
   */
  getSecurityInfo(): {
    rules: { name: string; description: string }[];
    whitelist: string[];
    blacklist: string[];
  } {
    return this.toolAccessController.getSecurityInfo();
  }

  /**
   * Validate agent configuration for security issues
   */
  validateAgentConfigSecurity(config: SubAgentConfig): { valid: boolean; issues: string[] } {
    return this.toolAccessController.validateAgentConfig(config);
  }

  /**
   * Update resource usage for a specific sub-agent
   */
  updateAgentResourceUsage(agentId: string, usage: Partial<ResourceUsage>): void {
    this.resourceTracker.updateResourceUsage(agentId, usage);
  }

  /**
   * Update resource usage from all active sub-agents
   */
  updateAllAgentResourceUsage(): void {
    for (const [agentId, subAgent] of this.activeSubAgents) {
      try {
        const tokenUsage = subAgent.getTokenUsage?.() || { used: 0 };
        const status = subAgent.getExecutionStatus();
        
        this.resourceTracker.updateResourceUsage(agentId, {
          tokensUsed: tokenUsage.used,
          lastActivity: Date.now()
        });
      } catch (error) {
        console.warn(`Failed to update resource usage for sub-agent ${agentId}:`, error);
      }
    }
  }

  /**
   * Get resource usage for a specific sub-agent
   */
  getAgentResourceUsage(agentId: string): ResourceUsage | undefined {
    return this.resourceTracker.getAgentResourceUsage(agentId);
  }

  /**
   * Get all sub-agents that are exceeding resource limits
   */
  getAgentsExceedingLimits(): { agentId: string; issues: string[] }[] {
    return this.resourceTracker.getAgentsExceedingLimits();
  }

  /**
   * Force cleanup of sub-agents that are exceeding resource limits
   */
  async forceCleanupExceedingLimits(): Promise<string[]> {
    const cleanedUpIds = this.resourceTracker.forceCleanupExceedingLimits();
    
    // Also clean up from active sub-agents map
    for (const agentId of cleanedUpIds) {
      this.activeSubAgents.delete(agentId);
    }
    
    return cleanedUpIds;
  }

  /**
   * Cancel a specific sub-agent
   */
  async cancelSubAgent(subAgentId: string, reason: string = 'Manager cancellation'): Promise<boolean> {
    const subAgent = this.activeSubAgents.get(subAgentId);
    if (subAgent) {
      subAgent.cancel(reason);
      console.log(`Sub-agent ${subAgentId} cancelled: ${reason}`);
      return true;
    }
    return false;
  }

  /**
   * Force stop a specific sub-agent
   */
  async forceStopSubAgent(subAgentId: string, reason: string = 'Manager force stop'): Promise<boolean> {
    const subAgent = this.activeSubAgents.get(subAgentId);
    if (subAgent) {
      subAgent.forceStop(reason);
      await this.cleanupSubAgent(subAgentId);
      console.log(`Sub-agent ${subAgentId} force stopped: ${reason}`);
      return true;
    }
    return false;
  }

  /**
   * Cancel all active sub-agents
   */
  async cancelAllSubAgents(reason: string = 'System shutdown'): Promise<string[]> {
    const cancelledIds: string[] = [];
    for (const [subAgentId, subAgent] of this.activeSubAgents) {
      subAgent.cancel(reason);
      cancelledIds.push(subAgentId);
    }
    console.log(`Cancelled ${cancelledIds.length} sub-agents: ${reason}`);
    return cancelledIds;
  }

  /**
   * Get status of all active sub-agents
   */
  getAllSubAgentStatuses(): Array<{
    id: string;
    turnsUsed: number;
    maxTurns: number;
    runningTime: number;
    isCancelled: boolean;
    cancellationReason: string;
  }> {
    const statuses: Array<{
      id: string;
      turnsUsed: number;
      maxTurns: number;
      runningTime: number;
      isCancelled: boolean;
      cancellationReason: string;
    }> = [];

    for (const subAgent of this.activeSubAgents.values()) {
      statuses.push(subAgent.getExecutionStatus());
    }

    return statuses;
  }

  /**
   * Get comprehensive resource monitoring report
   */
  getResourceMonitoringReport(): {
    summary: {
      activeAgents: number;
      maxConcurrent: number;
      totalMemoryUsage: number;
      maxTotalMemory: number;
    };
    agentDetails: Array<{
      agentId: string;
      agentType: string;
      memoryUsage: number;
      tokensUsed: number;
      runningTime: number;
      exceeding: boolean;
      issues: string[];
    }>;
  } {
    const summary = this.getResourceUsage();
    const agentDetails: Array<{
      agentId: string;
      agentType: string;
      memoryUsage: number;
      tokensUsed: number;
      runningTime: number;
      exceeding: boolean;
      issues: string[];
    }> = [];

    for (const [agentId, subAgent] of this.activeSubAgents) {
      const usage = this.resourceTracker.getAgentResourceUsage(agentId);
      const { exceeded, issues } = this.resourceTracker.isAgentExceedingLimits(agentId);
      
      // Get agent type from sub-agent config
      const config = (subAgent as any).config;
      const agentType = config?.type || 'unknown';
      
      agentDetails.push({
        agentId,
        agentType,
        memoryUsage: usage?.memoryUsage || 0,
        tokensUsed: usage?.tokensUsed || 0,
        runningTime: usage ? Date.now() - usage.startTime : 0,
        exceeding: exceeded,
        issues,
      });
    }

    return {
      summary,
      agentDetails,
    };
  }

  /**
   * Create isolated client instance for sub-agent with shared configuration
   */
  private async createSubAgentClient(agentConfig: SubAgentConfig): Promise<GeminiClient> {
    // Create new client instance that shares the same configuration as the main client
    // This ensures proper token limit management and authentication handling
    const subAgentClient = new GeminiClient(this.config);
    
    try {
      // Get the main client's content generator configuration
      let mainContentGeneratorConfig;
      
      if (this.geminiClient && this.geminiClient.getContentGenerator) {
        try {
          const contentGenerator = this.geminiClient.getContentGenerator();
          mainContentGeneratorConfig = this.config.getContentGeneratorConfig();
        } catch (error) {
          console.warn('Could not get content generator from main client, using config default');
          mainContentGeneratorConfig = this.config.getContentGeneratorConfig();
        }
      } else {
        mainContentGeneratorConfig = this.config.getContentGeneratorConfig();
      }
      
      await subAgentClient.initialize(mainContentGeneratorConfig);
      console.log(`Created isolated GeminiClient for sub-agent with type: ${agentConfig.type}`);
    } catch (error) {
      console.error(`Failed to initialize sub-agent client for type ${agentConfig.type}:`, error);
      // Fallback to shared client instance with warning
      console.warn('Falling back to shared GeminiClient instance');
      return this.geminiClient;
    }
    
    return subAgentClient;
  }

  /**
   * Initialize agent configurations
   */
  private async initializeConfigurations(): Promise<void> {
    try {
      // Ensure configuration directories exist
      await this.configManager.ensureConfigDirectories();

      // Load configurations from files
      await this.configManager.loadAllConfigs();

      // If no configurations were loaded, add defaults
      if (this.configManager.getAvailableAgentTypes().length === 0) {
        await this.addDefaultConfigurations();
      }
    } catch (error) {
      console.warn('Failed to initialize agent configurations:', error);
      // Fallback to default configurations
      await this.addDefaultConfigurations();
    }
  }

  /**
   * Add default agent configurations (fallback when no config files exist)
   * FIXED: Add actual default configurations instead of empty implementation
   */
  private async addDefaultConfigurations(): Promise<void> {
    console.log('No agent configurations found, using built-in defaults');
    
    // File Analyst Agent
    this.configCache.set('file-analyst', {
      type: 'file-analyst',
      displayName: 'File Analyst',
      description: 'Specialized agent for analyzing files and code structures',
      allowedTools: ['view', 'grep', 'glob', 'ls'],
      contextSharing: 'partial',
      maxTurns: 10,
      timeoutMs: 300000,
      systemPrompt: 'You are a file analysis specialist. Focus on understanding file structure, content, and relationships.',
      resourceLimits: {
        maxConcurrent: 2,
        maxMemoryMb: 256,
        maxTokens: 25000
      }
    });

    // Research Agent
    this.configCache.set('research-agent', {
      type: 'research-agent', 
      displayName: 'Research Agent',
      description: 'Specialized agent for web research and information gathering',
      allowedTools: ['web-search', 'web-fetch', 'view'],
      contextSharing: 'partial',
      maxTurns: 15,
      timeoutMs: 600000,
      systemPrompt: 'You are a research specialist. Focus on gathering, analyzing, and synthesizing information from various sources.',
      resourceLimits: {
        maxConcurrent: 2,
        maxMemoryMb: 512,
        maxTokens: 40000
      }
    });

    // Code Writer Agent  
    this.configCache.set('code-writer', {
      type: 'code-writer',
      displayName: 'Code Writer',
      description: 'Specialized agent for writing and modifying code',
      allowedTools: ['view', 'edit', 'write', 'bash', 'grep'],
      contextSharing: 'full',
      maxTurns: 20,
      timeoutMs: 900000,
      systemPrompt: 'You are a code writing specialist. Focus on writing clean, efficient, and well-documented code.',
      resourceLimits: {
        maxConcurrent: 1,
        maxMemoryMb: 512,
        maxTokens: 50000
      }
    });

    // Shell Executor Agent
    this.configCache.set('shell-executor', {
      type: 'shell-executor',
      displayName: 'Shell Executor', 
      description: 'Specialized agent for executing shell commands and system operations',
      allowedTools: ['bash', 'ls', 'view'],
      contextSharing: 'minimal',
      maxTurns: 8,
      timeoutMs: 300000,
      systemPrompt: 'You are a shell command specialist. Focus on safe and effective system operations.',
      resourceLimits: {
        maxConcurrent: 1,
        maxMemoryMb: 128,
        maxTokens: 15000
      }
    });

    console.log(`Added ${this.configCache.size} default agent configurations`);
  }
}

/**
 * Resource tracking for sub-agent system
 */
class ResourceTracker {
  private activeAgents = new Map<string, ResourceUsage>();
  private limits: ResourceLimits;

  constructor(_config: Config) {
    // Use default values since these config methods don't exist yet
    // In production, these would be loaded from configuration
    this.limits = {
      maxConcurrent: 5,           // Maximum 5 concurrent sub-agents globally
      maxMemoryPerAgent: 512,     // 512MB per sub-agent
      maxTotalMemory: 2048,       // 2GB total memory limit
      maxTokensPerAgent: 50000,   // 50k tokens per sub-agent
    };
  }

  /**
   * Check if a new sub-agent can be created
   */
  canCreateSubAgent(): boolean {
    const currentCount = this.activeAgents.size;
    const currentMemory = this.getTotalMemoryUsage();
    
    if (currentCount >= this.limits.maxConcurrent) {
      console.warn(`Cannot create sub-agent: concurrent limit reached (${currentCount}/${this.limits.maxConcurrent})`);
      return false;
    }
    
    if (currentMemory >= this.limits.maxTotalMemory) {
      console.warn(`Cannot create sub-agent: memory limit reached (${currentMemory}MB/${this.limits.maxTotalMemory}MB)`);
      return false;
    }
    
    return true;
  }

  /**
   * Check if a specific sub-agent can be created with resource requirements
   */
  canCreateSubAgentWithRequirements(memoryRequiredMb: number): boolean {
    if (!this.canCreateSubAgent()) {
      return false;
    }
    
    const currentMemory = this.getTotalMemoryUsage();
    const totalMemoryAfterCreation = currentMemory + memoryRequiredMb;
    
    if (totalMemoryAfterCreation > this.limits.maxTotalMemory) {
      console.warn(`Cannot create sub-agent: would exceed memory limit (${totalMemoryAfterCreation}MB/${this.limits.maxTotalMemory}MB)`);
      return false;
    }
    
    return true;
  }

  /**
   * Start tracking a sub-agent
   */
  trackSubAgent(agentId: string, resourceLimits?: { maxMemoryMb: number; maxTokens: number }): void {
    this.activeAgents.set(agentId, {
      memoryUsage: 0,
      tokensUsed: 0,
      startTime: Date.now(),
      lastActivity: Date.now(),
      maxMemoryMb: resourceLimits?.maxMemoryMb || 512,
      maxTokens: resourceLimits?.maxTokens || 50000,
    });
  }

  /**
   * Stop tracking a sub-agent
   */
  untrackSubAgent(agentId: string): void {
    this.activeAgents.delete(agentId);
  }

  /**
   * Get total memory usage across all sub-agents
   */
  getTotalMemoryUsage(): number {
    let total = 0;
    for (const usage of this.activeAgents.values()) {
      total += usage.memoryUsage;
    }
    return total;
  }

  /**
   * Get resource limits
   */
  getLimits(): ResourceLimits {
    return { ...this.limits };
  }

  /**
   * Update resource usage for a sub-agent
   */
  updateResourceUsage(agentId: string, usage: Partial<ResourceUsage>): void {
    const current = this.activeAgents.get(agentId);
    if (current) {
      const updated = {
        ...current,
        ...usage,
        lastActivity: Date.now(),
      };
      
      // Check memory limits
      if (updated.memoryUsage > updated.maxMemoryMb) {
        console.warn(`Sub-agent ${agentId} exceeded memory limit: ${updated.memoryUsage}MB / ${updated.maxMemoryMb}MB`);
      }
      
      // Check token limits
      if (updated.tokensUsed > updated.maxTokens) {
        console.warn(`Sub-agent ${agentId} exceeded token limit: ${updated.tokensUsed} / ${updated.maxTokens}`);
      }
      
      this.activeAgents.set(agentId, updated);
    }
  }

  /**
   * Get resource usage for a specific sub-agent
   */
  getAgentResourceUsage(agentId: string): ResourceUsage | undefined {
    return this.activeAgents.get(agentId);
  }

  /**
   * Check if a sub-agent is exceeding its resource limits
   */
  isAgentExceedingLimits(agentId: string): { exceeded: boolean; issues: string[] } {
    const usage = this.activeAgents.get(agentId);
    if (!usage) {
      return { exceeded: false, issues: [] };
    }

    const issues: string[] = [];
    let exceeded = false;

    if (usage.memoryUsage > usage.maxMemoryMb) {
      issues.push(`Memory: ${usage.memoryUsage}MB / ${usage.maxMemoryMb}MB`);
      exceeded = true;
    }

    if (usage.tokensUsed > usage.maxTokens) {
      issues.push(`Tokens: ${usage.tokensUsed} / ${usage.maxTokens}`);
      exceeded = true;
    }

    // Check for inactivity timeout (30 minutes)
    const inactiveTime = Date.now() - usage.lastActivity;
    if (inactiveTime > 1800000) { // 30 minutes
      issues.push(`Inactive for ${Math.round(inactiveTime / 60000)} minutes`);
      exceeded = true;
    }

    return { exceeded, issues };
  }

  /**
   * Get all sub-agents that are exceeding limits
   */
  getAgentsExceedingLimits(): { agentId: string; issues: string[] }[] {
    const exceedingAgents: { agentId: string; issues: string[] }[] = [];
    
    for (const [agentId] of this.activeAgents) {
      const { exceeded, issues } = this.isAgentExceedingLimits(agentId);
      if (exceeded) {
        exceedingAgents.push({ agentId, issues });
      }
    }
    
    return exceedingAgents;
  }

  /**
   * Force cleanup of sub-agents exceeding limits
   */
  forceCleanupExceedingLimits(): string[] {
    const exceedingAgents = this.getAgentsExceedingLimits();
    const cleanedUp: string[] = [];
    
    for (const { agentId, issues } of exceedingAgents) {
      console.warn(`Force cleaning up sub-agent ${agentId} due to: ${issues.join(', ')}`);
      this.untrackSubAgent(agentId);
      cleanedUp.push(agentId);
    }
    
    return cleanedUp;
  }
}
