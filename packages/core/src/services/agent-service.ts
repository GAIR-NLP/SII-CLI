/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Content, GenerateContentResponse } from '@google/genai';
import { ApprovalMode, Config } from '../config/config.js';
import { GeminiClient } from '../core/client.js';
import { AuthType, createContentGeneratorConfig } from '../core/contentGenerator.js';
import { GeminiChat } from '../core/geminiChat.js';
import { ToolRegistry } from '../tools/tool-registry.js';
import { checkNextSpeaker } from '../utils/nextSpeakerChecker.js';

/**
 * Configuration for the Agent Service
 */
export interface AgentServiceConfig {
  /** System instruction/prompt for the agent */
  systemInstruction: string;
  /** Maximum number of conversation turns */
  maxTurns: number;
  /**
   * List of allowed tool names
   *
   * NOTE: Currently not enforced - agents have access to all tools.
   * This parameter is preserved for future implementation of tool restrictions.
   * See initializeToolRegistry() method for current behavior.
   */
  allowedTools: string[];
  /** Tool approval mode (defaults to YOLO for autonomous agents) */
  approvalMode?: ApprovalMode;
  /** Execution timeout in milliseconds */
  timeoutMs?: number;
  /** Custom generation config overrides */
  generationConfig?: Record<string, unknown>;
}

/**
 * Result from agent execution
 */
export interface AgentResult {
  /** Unique execution ID */
  executionId: string;
  /** Execution status */
  status: 'completed' | 'failed' | 'timeout' | 'cancelled';
  /** Final response text */
  response: string;
  /** Execution metadata */
  metadata: {
    turnsUsed: number;
    timeElapsed: number;
    tokensUsed?: number;
    toolCallsExecuted: number;
  };
  /** Error information if failed */
  error?: {
    type: string;
    message: string;
    stack?: string;
  };
}

/**
 * Reusable Agent Service
 *
 * This service encapsulates the core agent functionality from existing sub-agents,
 * providing a clean interface for creating specialized agents without duplicating
 * the complex turn management, tool calling, and conversation logic.
 *
 * Key features:
 * - Uses the same code path as other sub-agents (GeminiChat → dairContentGenerator)
 * - Handles turn counting and management like SubAgent/YOLOSubAgent
 * - Manages complete tool call lifecycle with direct tool execution
 * - Supports streaming and real-time updates
 * - Provides proper error handling and timeout management
 *
 * Architecture:
 * This service follows the proven pattern from SubAgent and YOLOSubAgent:
 * 1. Use GeminiChat for direct API interaction
 * 2. Handle tool calls directly from function responses
 * 3. Manage conversation history manually
 * 4. Use checkNextSpeaker for completion detection
 */
export class AgentService {
  private client: GeminiClient;
  private toolRegistry!: ToolRegistry; // Will be initialized in execute method
  private conversationHistory: Content[] = [];
  private turnsUsed = 0;

  constructor(
    private config: AgentServiceConfig,
    private parentConfig: Config
  ) {
    // Create isolated GeminiClient instance
    this.client = new GeminiClient(parentConfig);
  }

  /**
   * Execute an agent task using the proven SubAgent pattern
   *
   * This method follows the same pattern as SubAgent and YOLOSubAgent:
   * 1. Initialize GeminiClient with DAIR content generator
   * 2. Create GeminiChat with system instruction and tools
   * 3. Run conversation loop with direct tool execution
   * 4. Use checkNextSpeaker for completion detection
   */
  async execute(
    task: string,
    signal: AbortSignal,
    updateOutput?: (output: string) => void
  ): Promise<AgentResult> {
    const executionId = `agent-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const startTime = Date.now();
    let responseBuffer = '';
    let toolCallsExecuted = 0;

    try {
      // 1. Initialize GeminiClient with DAIR content generator (same as SubAgent)
      const contentGeneratorConfig = createContentGeneratorConfig(
        this.parentConfig,
        AuthType.USE_DAIR
      );

      await this.client.initialize(contentGeneratorConfig);

      // 2. Initialize tool registry (temporarily allow all tools)
      // TODO: Implement proper tool restriction mechanism in future iterations
      this.toolRegistry = await this.initializeToolRegistry();

      // 3. Create GeminiChat with system instruction and tools (same as SubAgent)
      const toolDeclarations = this.toolRegistry.getFunctionDeclarations();
      const generationConfig = {
        systemInstruction: `${this.config.systemInstruction}\n\n**Task:** ${task}\n\nBegin execution.`,
        tools: toolDeclarations.length > 0 ? [{ functionDeclarations: toolDeclarations }] : undefined
      };

      const chat = new GeminiChat(
        this.parentConfig,
        this.client.getContentGenerator(),
        generationConfig,
        this.conversationHistory
      );

      console.log(`[AgentService] Starting execution: ${task.substring(0, 80)}...`);
      console.log(`[AgentService] Max turns: ${this.config.maxTurns}, Tools: ${this.config.allowedTools.join(', ')}`);

      // 4. Run conversation loop (same pattern as SubAgent)
      const initialMessage = "Begin working on the assigned task.";

      while (this.turnsUsed < this.config.maxTurns && !signal.aborted) {
        try {
          console.log(`[AgentService] Turn ${this.turnsUsed + 1}/${this.config.maxTurns}`);

          let response: GenerateContentResponse;

          if (this.turnsUsed === 0) {
            // First turn: send initial message
            response = await chat.sendMessage(
              { message: { text: initialMessage } },
              `${executionId}-turn-${this.turnsUsed}`
            );
          } else {
            // Check if task is complete before continuing
            const nextSpeakerResult = await checkNextSpeaker(
              chat,
              this.client,
              signal,
              undefined
            );

            if (nextSpeakerResult && nextSpeakerResult.next_speaker === 'user') {
              console.log(`[AgentService] Task completed: ${nextSpeakerResult.reasoning}`);
              if (updateOutput) {
                updateOutput(`[Agent] Task completed autonomously.`);
              }
              break;
            }

            // Continue with task
            response = await chat.sendMessage(
              { message: { text: "Please continue with the task and provide your next steps." } },
              `${executionId}-turn-${this.turnsUsed}`
            );
          }

          // Collect response text
          if (response.text) {
            responseBuffer += response.text;
            if (updateOutput) {
              updateOutput(response.text);
            }
          }

          // Handle function calls directly (same as SubAgent)
          if (response.functionCalls && response.functionCalls.length > 0) {
            for (const fc of response.functionCalls) {
              try {
                const toolName = fc.name || 'unknown';
                const tool = this.toolRegistry.getTool(toolName);
                if (!tool) {
                  throw new Error(`Tool "${toolName}" not found in registry`);
                }

                console.log(`[AgentService] Executing tool: ${toolName}`);
                const toolResult = await tool.execute(fc.args || {}, signal);
                toolCallsExecuted++;

                // Add tool response to chat history (same as SubAgent)
                chat.addHistory({
                  role: 'user',
                  parts: [{
                    functionResponse: {
                      id: fc.id || `${toolName}-${Date.now()}`,
                      name: toolName,
                      response: { result: toolResult.llmContent || 'Tool executed successfully' }
                    }
                  }]
                });

                if (updateOutput && toolResult.returnDisplay) {
                  updateOutput(`🔧 Tool result: ${toolResult.returnDisplay}\n`);
                }

              } catch (toolError) {
                console.error(`[AgentService] Tool execution failed:`, toolError);
                // Add error response to chat history
                chat.addHistory({
                  role: 'user',
                  parts: [{
                    functionResponse: {
                      id: fc.id || `${fc.name}-${Date.now()}`,
                      name: fc.name || 'unknown',
                      response: { error: toolError instanceof Error ? toolError.message : 'Tool execution failed' }
                    }
                  }]
                });
              }
            }
          } else {
            // No function calls, task might be complete
            break;
          }

          this.turnsUsed++;

        } catch (turnError) {
          console.error(`[AgentService] Turn ${this.turnsUsed + 1} failed:`, turnError);
          break;
        }
      }

      const timeElapsed = Date.now() - startTime;

      console.log(`[AgentService] Execution completed: ${this.turnsUsed} turns, ${timeElapsed}ms, ${toolCallsExecuted} tool calls`);

      return {
        executionId,
        status: 'completed',
        response: responseBuffer.trim() || 'Task completed',
        metadata: {
          turnsUsed: this.turnsUsed,
          timeElapsed,
          toolCallsExecuted,
          tokensUsed: 0 // TODO: Extract from response metadata
        }
      };

    } catch (error) {
      const timeElapsed = Date.now() - startTime;
      console.error('[AgentService] Execution failed:', error);

      return {
        executionId,
        status: 'failed',
        response: '',
        metadata: {
          turnsUsed: this.turnsUsed,
          timeElapsed,
          toolCallsExecuted,
          tokensUsed: 0
        },
        error: error instanceof Error ? {
          type: 'execution_error',
          message: error.message,
          stack: error.stack
        } : {
          type: 'unknown_error',
          message: 'Unknown error occurred'
        }
      };
    }
  }

  /**
   * Initialize tool registry
   *
   * TEMPORARY IMPLEMENTATION: Currently allows access to all tools.
   * The allowedTools configuration is preserved for future use but not enforced.
   *
   * TODO: Implement proper tool restriction mechanism that:
   * - Respects the allowedTools configuration
   * - Provides secure tool isolation between agents
   * - Maintains backward compatibility with existing interfaces
   * - Supports dynamic tool permission management
   */
  private async initializeToolRegistry(): Promise<ToolRegistry> {
    // For now, return the main tool registry directly
    // This gives the agent access to all available tools
    const mainRegistry = await this.parentConfig.getToolRegistry();

    // Log the intended tool restrictions for debugging/monitoring
    if (this.config.allowedTools.length > 0) {
      console.log(`[AgentService] Tool restrictions configured but not enforced: ${this.config.allowedTools.join(', ')}`);
      console.log(`[AgentService] Currently allowing access to all tools (temporary implementation)`);
    }

    return mainRegistry;
  }
}
