/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Content, Schema, Type } from '@google/genai';
import { ToolResult } from '../tools.js';

/**
 * Parameters for AgentTool execution
 */
export interface AgentToolParams {
  /** Type of sub-agent to create (e.g., 'file-analyst', 'research-agent') */
  agentType: string;
  /** Specific task for the sub-agent to complete */
  task: string;
  /** Execution mode for the sub-agent */
  mode?: 'yolo' | 'interactive';
  /** Level of context sharing with sub-agent */
  context?: 'full' | 'partial' | 'minimal';
  /** Maximum conversation turns for the sub-agent */
  maxTurns?: number;
  /** Timeout in milliseconds for sub-agent execution */
  timeoutMs?: number;
  /** Priority level for resource allocation */
  priority?: 'high' | 'normal' | 'low';
}

/**
 * Configuration for a sub-agent type
 */
export interface SubAgentConfig {
  /** Unique identifier for the agent type */
  type: string;
  /** User-friendly display name */
  displayName: string;
  /** Description of the agent's purpose and capabilities */
  description: string;
  /** List of tool names this agent is allowed to use */
  allowedTools: string[];
  /** Default context sharing level */
  contextSharing: 'full' | 'partial' | 'minimal';
  /** Maximum number of conversation turns */
  maxTurns: number;
  /** Timeout in milliseconds */
  timeoutMs: number;
  /** System prompt for the sub-agent */
  systemPrompt: string;
  /** Resource limits for the sub-agent */
  resourceLimits: {
    /** Maximum concurrent instances of this agent type */
    maxConcurrent: number;
    /** Maximum memory usage in MB */
    maxMemoryMb: number;
    /** Maximum tokens per conversation */
    maxTokens: number;
  };
}

/**
 * Result returned by a sub-agent after task completion
 */
export interface SubAgentResult {
  /** Unique identifier for the sub-agent instance */
  subAgentId: string;
  /** Type of agent that executed the task */
  agentType: string;
  /** The task that was executed */
  task: string;
  /** Final status of the execution */
  status: 'completed' | 'failed' | 'timeout' | 'aborted';
  /** Summary of the results for main agent consumption */
  summary: string;
  /** Detailed execution results */
  detailedResults: {
    /** Complete conversation history */
    conversationHistory: Content[];
    /** All tool executions performed */
    toolExecutions: ToolExecution[];
    /** Performance metrics */
    performance: {
      /** Number of conversation turns used */
      turnsUsed: number;
      /** Total execution time in milliseconds */
      timeElapsed: number;
      /** Total tokens consumed */
      tokensUsed: number;
      /** Memory used in MB */
      memoryUsed: number;
    };
  };
  /** Optional artifacts created during execution */
  artifacts?: {
    /** Files created by the sub-agent */
    filesCreated: string[];
    /** Files modified by the sub-agent */
    filesModified: string[];
    /** Shell commands executed */
    commandsExecuted: string[];
    /** Data gathered from external sources */
    dataGathered: any[];
  };
  /** Error information if execution failed */
  error?: {
    /** Error type/category */
    type: string;
    /** Error message */
    message: string;
    /** Stack trace if available */
    stack?: string;
  };
}

/**
 * Record of a tool execution by a sub-agent
 */
export interface ToolExecution {
  /** Name of the tool that was executed */
  toolName: string;
  /** Parameters passed to the tool */
  parameters: Record<string, any>;
  /** Result returned by the tool */
  result: ToolResult;
  /** When the tool was executed */
  timestamp: Date;
  /** How long the execution took in milliseconds */
  duration: number;
}

/**
 * Context for sub-agent execution
 */
export interface SubAgentContext {
  /** Shared context from main conversation */
  sharedContext: Content[];
  /** Agent-specific configuration */
  config: SubAgentConfig;
  /** Execution metadata */
  metadata: {
    /** When the sub-agent was created */
    createdAt: Date;
    /** Parent conversation ID */
    parentConversationId?: string;
    /** User who initiated the sub-agent */
    userId?: string;
  };
}

/**
 * Resource usage tracking for sub-agents
 */
export interface ResourceUsage {
  /** Current memory usage in MB */
  memoryUsage: number;
  /** Tokens used so far */
  tokensUsed: number;
  /** When the sub-agent started */
  startTime: number;
  /** Last activity timestamp */
  lastActivity: number;
  /** Maximum memory allowed for this agent in MB */
  maxMemoryMb: number;
  /** Maximum tokens allowed for this agent */
  maxTokens: number;
}

/**
 * Resource limits for the agent system
 */
export interface ResourceLimits {
  /** Maximum concurrent sub-agents */
  maxConcurrent: number;
  /** Maximum memory per sub-agent in MB */
  maxMemoryPerAgent: number;
  /** Maximum total memory for all sub-agents in MB */
  maxTotalMemory: number;
  /** Maximum tokens per sub-agent */
  maxTokensPerAgent: number;
}

/**
 * Configuration validation result
 */
export interface ValidationResult {
  /** Whether the configuration is valid */
  isValid: boolean;
  /** List of validation errors */
  errors: string[];
  /** List of validation warnings */
  warnings: string[];
  /** Path to the configuration file */
  filePath: string;
}

/**
 * Security rule for tool access control
 */
export interface SecurityRule {
  /** Name of the security rule */
  name: string;
  /** Description of what the rule enforces */
  description: string;
  /** Validation function */
  validate(tool: any): boolean;
}

/**
 * Security rule that prevents recursive agent creation
 */
export class RecursionPreventionRule implements SecurityRule {
  name = 'RecursionPrevention';
  description = 'Prevents sub-agents from creating other sub-agents';

  validate(tool: any): boolean {
    // Block any tool that could create agents
    const blockedToolNames = ['agent_tool', 'agent-tool', 'create_agent', 'spawn_agent'];
    return !blockedToolNames.includes(tool.name?.toLowerCase() || '');
  }
}

/**
 * Security rule for file system access control
 */
export class FileSystemAccessRule implements SecurityRule {
  name = 'FileSystemAccess';
  description = 'Controls file system access for sub-agents';

  validate(tool: any): boolean {
    // For now, allow all file system tools
    // This could be enhanced to check specific paths or operations
    return true;
  }
}

/**
 * Security rule for network access control
 */
export class NetworkAccessRule implements SecurityRule {
  name = 'NetworkAccess';
  description = 'Controls network access for sub-agents';

  validate(tool: any): boolean {
    // For now, allow all network tools
    // This could be enhanced to check specific domains or protocols
    return true;
  }
}

/**
 * Security rule for shell command execution
 */
export class ShellCommandRule implements SecurityRule {
  name = 'ShellCommand';
  description = 'Controls shell command execution for sub-agents';

  validate(tool: any): boolean {
    // For now, allow shell tools
    // This could be enhanced to check specific commands or patterns
    return true;
  }
}

/**
 * Error thrown when sub-agent execution fails
 */
export class SubAgentExecutionError extends Error {
  constructor(
    public readonly subAgentId: string,
    public readonly originalError: Error,
    message?: string
  ) {
    super(message || `Sub-agent ${subAgentId} execution failed: ${originalError.message}`);
    this.name = 'SubAgentExecutionError';
  }
}

/**
 * Error thrown when tool access is denied
 */
export class ToolAccessDeniedError extends Error {
  constructor(
    public readonly toolName: string,
    public readonly subAgentId: string,
    message?: string
  ) {
    super(message || `Tool '${toolName}' access denied for sub-agent ${subAgentId}`);
    this.name = 'ToolAccessDeniedError';
  }
}

/**
 * Error thrown when agent configuration is invalid
 */
export class AgentConfigurationError extends Error {
  constructor(
    public readonly configPath: string,
    public readonly validationErrors: string[],
    message?: string
  ) {
    super(message || `Invalid agent configuration in ${configPath}: ${validationErrors.join(', ')}`);
    this.name = 'AgentConfigurationError';
  }
}

/**
 * Error thrown when resource limits are exceeded
 */
export class ResourceLimitExceededError extends Error {
  constructor(
    public readonly limitType: string,
    public readonly currentValue: number,
    public readonly maxValue: number,
    message?: string
  ) {
    super(message || `Resource limit exceeded: ${limitType} (${currentValue}/${maxValue})`);
    this.name = 'ResourceLimitExceededError';
  }
}

/**
 * Schema for AgentTool parameters following Google Gemini schema format
 */
export const AgentToolSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    agentType: {
      type: Type.STRING,
      description: 'Type of sub-agent to create (e.g., "file-analyst", "research-agent", "code-writer", "shell-executor")',
      enum: ['file-analyst', 'research-agent', 'code-writer', 'shell-executor']
    },
    task: {
      type: Type.STRING,
      description: 'Specific task for the sub-agent to complete. Be clear and detailed about what you want the sub-agent to accomplish.'
    },
    context: {
      type: Type.STRING,
      description: 'Level of context sharing with sub-agent. "partial" shares relevant context, "full" shares complete conversation, "minimal" shares only the task.',
      enum: ['full', 'partial', 'minimal'],
      default: 'partial'
    },
    maxTurns: {
      type: Type.INTEGER,
      description: 'Maximum conversation turns for the sub-agent. Higher values allow more complex tasks but use more resources.',
      minimum: 1,
      maximum: 50,
      default: 15
    },
    timeoutMs: {
      type: Type.INTEGER,
      description: 'Timeout in milliseconds for sub-agent execution. Longer timeouts allow more complex tasks.',
      minimum: 30000,  // 30 seconds
      maximum: 1800000, // 30 minutes
      default: 300000   // 5 minutes
    },
    priority: {
      type: Type.STRING,
      description: 'Priority level for resource allocation. Higher priority agents get more resources.',
      enum: ['high', 'normal', 'low'],
      default: 'normal'
    }
  },
  required: ['agentType', 'task']
};
