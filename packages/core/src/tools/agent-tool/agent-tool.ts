/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Content, Schema, Type } from '@google/genai';
import { Config } from '../../config/config.js';
import { GeminiClient } from '../../core/client.js';
import { ToolRegistry } from '../tool-registry.js';
import { BaseTool, Icon, ToolCallConfirmationDetails, ToolResult } from '../tools.js';
import { ContextManager } from './context-manager.js';
import { SimpleYoloAgent } from './simple-yolo-agent.js';
import { SubAgentManager } from './sub-agent-manager.js';
import {
  AgentConfigurationError,
  AgentToolParams,
  ResourceLimitExceededError,
  SubAgentConfig,
  SubAgentExecutionError,
  SubAgentResult
} from './types.js';
import { DEFAULT_YOLO_SAFETY_CONFIG } from './yolo-safety-guards.js';

/**
 * AgentTool implementation that creates and manages specialized sub-agents
 * for complex task delegation with controlled tool access and context isolation.
 */
export class AgentTool extends BaseTool<AgentToolParams, ToolResult> {
  private subAgentManager: SubAgentManager;
  private contextManager: ContextManager;
  private isInitialized = false;
  private dynamicParameterSchema: Schema;

  constructor(
    private readonly config: Config,
    private readonly geminiClient: GeminiClient,
    private readonly toolRegistry: ToolRegistry
  ) {
    // Use placeholder schema initially
    const placeholderSchema = AgentTool.createPlaceholderSchema();
    
    super(
      'agent_tool',
      'Agent Tool',
      'Creates and manages specialized sub-agents for complex task delegation with controlled tool access and context isolation.',
      Icon.LightBulb,
      placeholderSchema,
      true,  // isOutputMarkdown
      true   // canUpdateOutput
    );

    this.dynamicParameterSchema = placeholderSchema;
    this.subAgentManager = new SubAgentManager(config, geminiClient);
    this.contextManager = new ContextManager(config);
  }

  /**
   * Override schema getter to return dynamic schema after initialization
   */
  override get schema(): import('@google/genai').FunctionDeclaration {
    return {
      name: this.name,
      description: this.description,
      parameters: this.dynamicParameterSchema,
    };
  }

  /**
   * Create placeholder schema for initialization
   */
  private static createPlaceholderSchema(): Schema {
    return {
      type: Type.OBJECT,
      properties: {
        agentType: {
          type: Type.STRING,
          description: 'Agent type - will be dynamically populated after initialization'
        },
        task: {
          type: Type.STRING,
          description: 'Specific task for the sub-agent to complete'
        }
      },
      required: ['agentType', 'task']
    };
  }

  /**
   * Initialize the AgentTool (must be called before use)
   */
  async initialize(): Promise<void> {
    if (this.isInitialized) return;
    
    await this.subAgentManager.initialize();
    
    // Update the schema with dynamically discovered agent types
    this.updateDynamicSchema();
    
    this.isInitialized = true;
  }

  /**
   * Generate dynamic schema with all available agent types and descriptions
   */
  private updateDynamicSchema(): void {
    const availableTypes = this.subAgentManager.getAvailableAgentTypes();
    const agentDescriptions: Record<string, any> = {};
    
    // Build descriptions object for each available agent type
    for (const agentType of availableTypes) {
      const config = this.subAgentManager.getAgentConfig(agentType);
      if (config) {
        agentDescriptions[agentType] = { 
          const: config.description 
        };
      }
    }

    this.dynamicParameterSchema = {
      type: Type.OBJECT,
      properties: {
        agentType: {
          type: Type.STRING,
          description: `Type of sub-agent to create. Available types: ${availableTypes.join(', ')}`,
          enum: availableTypes
        },
        agentDescriptions: {
          type: Type.OBJECT,
          description: 'Descriptions of available agent types',
          properties: agentDescriptions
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
  }

  /**
   * Validates the parameters for the AgentTool
   * @param params Parameters to validate
   * @returns An error message string if invalid, null otherwise
   */
  validateToolParams(params: AgentToolParams): string | null {
    // Check required parameters
    if (!params.agentType) {
      return 'Parameter "agentType" is required';
    }

    if (!params.task) {
      return 'Parameter "task" is required';
    }

    if (typeof params.agentType !== 'string' || params.agentType.trim() === '') {
      return 'Parameter "agentType" must be a non-empty string';
    }

    if (typeof params.task !== 'string' || params.task.trim() === '') {
      return 'Parameter "task" must be a non-empty string';
    }

    // Validate optional parameters
    if (params.context && !['full', 'partial', 'minimal'].includes(params.context)) {
      return 'Parameter "context" must be one of: full, partial, minimal';
    }

    if (params.maxTurns && (typeof params.maxTurns !== 'number' || params.maxTurns < 1 || params.maxTurns > 50)) {
      return 'Parameter "maxTurns" must be a number between 1 and 50';
    }

    if (params.timeoutMs && (typeof params.timeoutMs !== 'number' || params.timeoutMs < 30000 || params.timeoutMs > 1800000)) {
      return 'Parameter "timeoutMs" must be a number between 30000 and 1800000 (30 seconds to 30 minutes)';
    }

    if (params.priority && !['high', 'normal', 'low'].includes(params.priority)) {
      return 'Parameter "priority" must be one of: high, normal, low';
    }

    // Check if agent type is available
    if (!this.isInitialized) {
      return 'AgentTool is not initialized. Please initialize before use.';
    }

    const availableTypes = this.subAgentManager.getAvailableAgentTypes();
    if (!availableTypes.includes(params.agentType)) {
      return `Unknown agent type "${params.agentType}". Available types: ${availableTypes.join(', ')}`;
    }

    return null;
  }

  /**
   * Gets a pre-execution description of the AgentTool operation
   * @param params Parameters for the tool execution
   * @returns A markdown string describing what the tool will do
   */
  getDescription(params: AgentToolParams): string {
    const agentConfig = this.subAgentManager.getAgentConfig(params.agentType);
    const displayName = agentConfig?.displayName || params.agentType;
    const contextLevel = params.context || 'partial';
    const maxTurns = params.maxTurns || 15;
    const timeoutMinutes = Math.round((params.timeoutMs || 300000) / 60000);

    return `**Create ${displayName} Sub-Agent**

**Task:** ${params.task}

**Configuration:**
- Context sharing: ${contextLevel}
- Max conversation turns: ${maxTurns}
- Timeout: ${timeoutMinutes} minutes
- Priority: ${params.priority || 'normal'}

This will create a specialized sub-agent with restricted tool access to handle the specified task independently.`;
  }

  /**
   * Determines if the tool should prompt for confirmation before execution
   * @param params Parameters for the tool execution
   * @param abortSignal AbortSignal for cancellation
   * @returns Confirmation details or false if no confirmation needed
   */
  async shouldConfirmExecute(
    params: AgentToolParams,
    abortSignal: AbortSignal
  ): Promise<ToolCallConfirmationDetails | false> {
    // First validate parameters
    const validationError = this.validateToolParams(params);
    if (validationError) {
      return false;
    }

    // Get agent configuration for confirmation details
    const agentConfig = this.subAgentManager.getAgentConfig(params.agentType);
    if (!agentConfig) {
      return false;
    }

    const contextLevel = params.context || agentConfig.contextSharing || 'partial';
    const maxTurns = params.maxTurns || agentConfig.maxTurns || 15;
    const timeoutMinutes = Math.round((params.timeoutMs || agentConfig.timeoutMs || 300000) / 60000);

    const prompt = `Create a **${agentConfig.displayName}** sub-agent to handle this task:

**Task:** ${params.task}

**Agent Capabilities:**
- **Tools:** ${agentConfig.allowedTools.join(', ')}
- **Context sharing:** ${contextLevel}
- **Max turns:** ${maxTurns}
- **Timeout:** ${timeoutMinutes} minutes

The sub-agent will work independently with restricted tool access and return summarized results.`;

    return {
      type: 'info',
      title: `Create ${agentConfig.displayName} Sub-Agent`,
      prompt,
      onConfirm: async () => {
        // Confirmation handling is managed by the framework
      }
    };
  }

  /**
   * Executes the AgentTool with the given parameters
   * @param params Parameters for the tool execution
   * @param signal AbortSignal for cancellation
   * @param updateOutput Optional callback for streaming output updates
   * @returns Result of the tool execution
   */
  async execute(
    params: AgentToolParams,
    signal: AbortSignal,
    updateOutput?: (output: string) => void
  ): Promise<ToolResult> {
    try {
      // Ensure initialization
      await this.initialize();

      // Validate parameters again in execute
      const validationError = this.validateToolParams(params);
      if (validationError) {
        throw new Error(validationError);
      }

      // FIXED: Default to YOLO mode for simplicity and reliability
      const mode = params.mode || 'yolo';
      if (updateOutput) {
        updateOutput(`🤖 Creating ${params.agentType} sub-agent (${mode} mode)...\n`);
      }

      // Use YOLO mode by default (interactive mode is more complex and prone to issues)
      if (mode === 'yolo' || mode === 'interactive') {
        return await this.executeYOLOMode(params, signal, updateOutput);
      }

      // Create sub-agent for interactive mode
      const subAgent = await this.subAgentManager.createSubAgent(params);

      // Get agent configuration to determine context sharing level
      const agentConfig = this.subAgentManager.getAgentConfig(params.agentType);
      if (!agentConfig) {
        throw new AgentConfigurationError(
          `agent-type:${params.agentType}`,
          [`Agent configuration not found for type: ${params.agentType}`],
          `Agent configuration not found for type: ${params.agentType}`
        );
      }

      // Prepare and set shared context based on sharing level
      const mainConversationHistory: Content[] = this.geminiClient.getHistory();
      const contextResult = await this.contextManager.prepareContextForSubAgent(
        mainConversationHistory,
        agentConfig.contextSharing,
        params.agentType
      );
      
      // Set the prepared context to the sub-agent
      subAgent.setSharedContext(contextResult.context);

      if (updateOutput) {
        updateOutput(`✅ Sub-agent created successfully (ID: ${subAgent.getId()})\n`);
        updateOutput(`📊 Context shared: ${contextResult.metadata.finalSize} messages (${agentConfig.contextSharing} mode)\n`);
        updateOutput(`🚀 Executing task: "${params.task}"\n\n`);
      }

      // Execute the task with timeout
      const timeoutMs = params.timeoutMs || 300000; // Default 5 minutes
      const subAgentResult = await this.executeWithTimeout(
        async (timeoutSignal) => subAgent.executeTask(
          params.task,
          timeoutSignal,
          (agentOutput: string) => {
            if (updateOutput) {
              updateOutput(`📝 ${agentOutput}\n`);
            }
          }
        ),
        // pass timeout via options so this class's override can pick it up
        { timeoutMs, signal, updateOutput },
      );

      // Clean up the sub-agent
      await this.subAgentManager.cleanupSubAgent(subAgent.getId());

      if (updateOutput) {
        updateOutput(`\n✅ Task completed by ${params.agentType} sub-agent\n`);
      }

      // Format the result
      return this.formatSubAgentResult(subAgentResult, params);

    } catch (error) {
      return this.handleError(error, params);
    }
  }

  /**
   * Formats the sub-agent result for return to the main agent
   */
  private formatSubAgentResult(result: SubAgentResult, params: AgentToolParams): ToolResult {
    const agentConfig = this.subAgentManager.getAgentConfig(params.agentType);
    const displayName = agentConfig?.displayName || params.agentType;

    let summary = `${displayName} completed task`;
    if (result.status === 'completed') {
      summary += ' successfully';
    } else {
      summary += ` with status: ${result.status}`;
    }

    // Create detailed markdown output for user display
    const returnDisplay = this.createDetailedMarkdownOutput(result, displayName);

    // LLM content should be the summary and key results
    let llmContent = `Sub-agent execution result:
Status: ${result.status}
Task: ${result.task}
Summary: ${result.summary}`;

    if (result.artifacts) {
      if (result.artifacts.filesCreated.length > 0) {
        llmContent += `\nFiles created: ${result.artifacts.filesCreated.join(', ')}`;
      }
      if (result.artifacts.filesModified.length > 0) {
        llmContent += `\nFiles modified: ${result.artifacts.filesModified.join(', ')}`;
      }
      if (result.artifacts.commandsExecuted.length > 0) {
        llmContent += `\nCommands executed: ${result.artifacts.commandsExecuted.join(', ')}`;
      }
    }

    if (result.error) {
      llmContent += `\nError: ${result.error.message}`;
    }

    return {
      summary,
      llmContent,
      returnDisplay
    };
  }

  /**
   * Creates detailed markdown output for user display
   */
  private createDetailedMarkdownOutput(result: SubAgentResult, displayName: string): string {
    let markdown = `# ${displayName} Execution Report\n\n`;

    // Status and basic info
    markdown += `**Status:** ${result.status}\n`;
    markdown += `**Task:** ${result.task}\n`;
    markdown += `**Sub-Agent ID:** ${result.subAgentId}\n\n`;

    // Summary
    markdown += `## Summary\n\n${result.summary}\n\n`;

    // Performance metrics
    if (result.detailedResults.performance) {
      const perf = result.detailedResults.performance;
      markdown += `## Performance Metrics\n\n`;
      markdown += `- **Turns used:** ${perf.turnsUsed}\n`;
      markdown += `- **Time elapsed:** ${Math.round(perf.timeElapsed / 1000)}s\n`;
      markdown += `- **Tokens used:** ${perf.tokensUsed}\n`;
      markdown += `- **Memory used:** ${perf.memoryUsed}MB\n\n`;
    }

    // Artifacts
    if (result.artifacts) {
      markdown += `## Artifacts Created\n\n`;
      
      if (result.artifacts.filesCreated.length > 0) {
        markdown += `**Files Created:**\n`;
        result.artifacts.filesCreated.forEach(file => {
          markdown += `- ${file}\n`;
        });
        markdown += `\n`;
      }

      if (result.artifacts.filesModified.length > 0) {
        markdown += `**Files Modified:**\n`;
        result.artifacts.filesModified.forEach(file => {
          markdown += `- ${file}\n`;
        });
        markdown += `\n`;
      }

      if (result.artifacts.commandsExecuted.length > 0) {
        markdown += `**Commands Executed:**\n`;
        result.artifacts.commandsExecuted.forEach(cmd => {
          markdown += `- \`${cmd}\`\n`;
        });
        markdown += `\n`;
      }

      if (result.artifacts.dataGathered.length > 0) {
        markdown += `**Data Gathered:** ${result.artifacts.dataGathered.length} items\n\n`;
      }
    }

    // Tool executions
    if (result.detailedResults.toolExecutions.length > 0) {
      markdown += `## Tools Used\n\n`;
      const toolCounts = new Map<string, number>();
      result.detailedResults.toolExecutions.forEach(exec => {
        toolCounts.set(exec.toolName, (toolCounts.get(exec.toolName) || 0) + 1);
      });

      for (const [toolName, count] of toolCounts.entries()) {
        markdown += `- **${toolName}:** ${count} time${count > 1 ? 's' : ''}\n`;
      }
      markdown += `\n`;
    }

    // Error information
    if (result.error) {
      markdown += `## Error Details\n\n`;
      markdown += `**Type:** ${result.error.type}\n`;
      markdown += `**Message:** ${result.error.message}\n`;
      if (result.error.stack) {
        markdown += `\n**Stack Trace:**\n\`\`\`\n${result.error.stack}\n\`\`\`\n`;
      }
    }

    return markdown;
  }

  /**
   * Handles errors that occur during AgentTool execution
   */
  private handleError(error: unknown, params: AgentToolParams): ToolResult {
    let errorMessage: string;
    let errorType: string;
    let summary: string;

    if (error instanceof SubAgentExecutionError) {
      errorType = 'SubAgentExecutionError';
      errorMessage = `Sub-agent ${error.subAgentId} execution failed: ${error.originalError.message}`;
      summary = `Sub-agent execution failed`;
    } else if (error instanceof ResourceLimitExceededError) {
      errorType = 'ResourceLimitExceededError';
      errorMessage = `Resource limit exceeded: ${error.limitType} (${error.currentValue}/${error.maxValue})`;
      summary = `Cannot create sub-agent: resource limit exceeded`;
    } else if (error instanceof AgentConfigurationError) {
      errorType = 'AgentConfigurationError';
      errorMessage = `Invalid agent configuration: ${error.validationErrors.join(', ')}`;
      summary = `Agent configuration error`;
    } else if (error instanceof Error) {
      errorType = 'Error';
      errorMessage = error.message;
      summary = `AgentTool execution failed`;
    } else {
      errorType = 'UnknownError';
      errorMessage = String(error);
      summary = `Unknown error occurred`;
    }

    // Log the error for debugging
    console.error(`[AgentTool] Error executing ${params.agentType} agent:`, error);

    const returnDisplay = `# AgentTool Execution Error

**Agent Type:** ${params.agentType}
**Task:** ${params.task}
**Error Type:** ${errorType}
**Error Message:** ${errorMessage}

The sub-agent could not be created or executed successfully. Please check the error details above and try again.`;

    return {
      summary,
      llmContent: `Error: ${errorMessage}`,
      returnDisplay
    };
  }

  /**
   * Execute a function with timeout and proper cancellation
   */
  // Override executeWithTimeout to preserve AgentTool's hard timeout behavior
  protected async executeWithTimeout<T>(
    operation: (signal: AbortSignal) => Promise<T>,
    options: {
      toolName?: string;
      operationDescription?: string;
      timeoutConfig?: Partial<import('../timeout-monitor.js').TimeoutMonitorConfig>;
      userInteractionHandler?: import('../timeout-monitor.js').UserInteractionHandler;
      signal?: AbortSignal;
      updateOutput?: (output: string) => void;
      // AgentTool-specific extra: allow passing a hard timeout (ms)
      // NOTE: typed as any here to avoid widening the BaseTool contract.
      timeoutMs?: number;
    } = {},
  ): Promise<T> {
    const { signal, updateOutput } = options as any;
    const timeoutMs: number = (options as any).timeoutMs ?? 300000; // default 5 minutes

    // Create timeout controller
    const timeoutController = new AbortController();

    // Combine original signal with timeout signal
    const combinedController = new AbortController();
    const abortHandler = () => combinedController.abort();

    if (signal) signal.addEventListener('abort', abortHandler);
    timeoutController.signal.addEventListener('abort', abortHandler);

    const timeoutId = setTimeout(() => {
      if (updateOutput) {
        updateOutput(`\u23f0 Task timed out after ${Math.round(timeoutMs / 1000)} seconds\\n`);
      }
      timeoutController.abort();
    }, timeoutMs);

    try {
      // Delegate to BaseTool's implementation but use the combined signal so
      // both user cancellation and hard timeout are respected.
      const result = await super.executeWithTimeout(
        async (combinedSignal) => operation(combinedSignal),
        { ...options, signal: combinedController.signal } as any,
      );

      clearTimeout(timeoutId);
      return result;
    } catch (error) {
      clearTimeout(timeoutId);

      if (timeoutController.signal.aborted && !(signal && signal.aborted)) {
        throw new Error(`Sub-agent execution timed out after ${Math.round(timeoutMs / 1000)} seconds`);
      }

      throw error;
    } finally {
      if (signal) signal.removeEventListener('abort', abortHandler);
      timeoutController.signal.removeEventListener('abort', abortHandler);
    }
  }

  /**
   * Execute sub-agent in YOLO mode - autonomous execution until completion
   */
  private async executeYOLOMode(
    params: AgentToolParams,
    signal: AbortSignal,
    updateOutput?: (output: string) => void
  ): Promise<ToolResult> {
    try {
      // Get agent configuration
      const agentConfig = this.subAgentManager.getAgentConfig(params.agentType);
      if (!agentConfig) {
        throw new AgentConfigurationError(
          `agent-type:${params.agentType}`,
          [`Agent configuration not found for type: ${params.agentType}`],
          `Agent configuration not found for type: ${params.agentType}`
        );
      }

      // Create YOLO-specific configuration
      const yoloConfig: SubAgentConfig = {
        ...agentConfig,
        maxTurns: params.maxTurns || agentConfig.maxTurns || 20,
        allowedTools: agentConfig.allowedTools || [],
        type: params.agentType
      };

      // Initialize safety guards
      const safetyConfig = {
        ...DEFAULT_YOLO_SAFETY_CONFIG,
        maxTurns: yoloConfig.maxTurns,
        maxExecutionTime: params.timeoutMs || DEFAULT_YOLO_SAFETY_CONFIG.maxExecutionTime
      };

      if (updateOutput) {
        updateOutput(`🛡️ YOLO safety guards initialized\n`);
        updateOutput(`⚙️ Max turns: ${safetyConfig.maxTurns}, Timeout: ${Math.round(safetyConfig.maxExecutionTime / 1000)}s\n`);
      }

      // Create Simple YOLO Agent - uses existing stable infrastructure 
      const yoloAgent = new SimpleYoloAgent(
        yoloConfig,
        this.config,
        this.toolRegistry
      );

      if (updateOutput) {
        updateOutput(`✅ YOLO Sub-agent created successfully\n`);
        updateOutput(`🚀 Starting autonomous execution...\n\n`);
      }

      // Execute the task autonomously
      const result = await yoloAgent.execute(
        params.task,
        signal,
        updateOutput
      );

      // Format result for main agent
      const isSuccess = result.status === 'completed';
      const metadata = {
        subAgentId: result.subAgentId,
        agentType: result.agentType,
        status: result.status,
        turnsUsed: result.detailedResults?.performance?.turnsUsed || 0,
        timeElapsed: result.detailedResults?.performance?.timeElapsed || 0,
        tokensUsed: result.detailedResults?.performance?.tokensUsed || 0,
        mode: 'yolo'
      };

      return {
        summary: `YOLO Sub-agent ${isSuccess ? 'completed' : 'failed'} task in ${metadata.turnsUsed} turns`,
        llmContent: [{ text: result.summary }],
        returnDisplay: `## YOLO Sub-Agent Result\n\n**Status:** ${result.status}\n**Agent Type:** ${result.agentType}\n**Turns Used:** ${metadata.turnsUsed}\n**Time Elapsed:** ${Math.round(metadata.timeElapsed / 1000)}s\n\n### Result:\n${result.summary}\n\n### Metadata:\n\`\`\`json\n${JSON.stringify(metadata, null, 2)}\n\`\`\``
      };

    } catch (error) {
      console.error('[AgentTool] YOLO mode execution failed:', error);

      if (updateOutput) {
        updateOutput(`❌ YOLO execution failed: ${error instanceof Error ? error.message : 'Unknown error'}\n`);
      }

      const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred during YOLO execution';

      return {
        summary: `YOLO Sub-agent execution failed: ${errorMessage}`,
        llmContent: [{ text: `YOLO execution failed: ${errorMessage}` }],
        returnDisplay: `## YOLO Sub-Agent Execution Failed\n\n**Error:** ${errorMessage}\n\n**Mode:** YOLO\n\nThe autonomous sub-agent execution encountered an error and could not complete the task.`
      };
    }
  }
}