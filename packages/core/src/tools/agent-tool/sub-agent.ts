/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Content, GenerateContentResponse } from '@google/genai';
import { GeminiClient } from '../../core/client.js';
import { GeminiChat } from '../../core/geminiChat.js'; // FIXED: Import GeminiChat for proper chat creation
import { promptManager } from '../../core/prompt-manager.js'; // NEW: Import PromptManager
import { checkNextSpeaker } from '../../utils/nextSpeakerChecker.js'; // IMPROVED: Import next speaker checker
import { ToolRegistry } from '../tool-registry.js';
import {
  SubAgentConfig,
  SubAgentContext,
  SubAgentExecutionError,
  SubAgentResult,
  ToolExecution,
} from './types.js';

/**
 * Individual sub-agent instance with restricted capabilities and isolated context
 */
export class SubAgent {
  private conversationHistory: Content[] = [];
  private systemInstruction: string = ''; // FIXED: Store system instruction separately
  private executionContext: SubAgentContext;
  private toolExecutions: ToolExecution[] = [];
  private startTime: number = 0;
  private turnsUsed: number = 0;
  private tokensUsed: number = 0;
  private isCancelled: boolean = false;
  private cancellationReason: string = '';
  private currentTask: string = ''; // IMPROVED: Store task directly from params

  constructor(
    private readonly id: string,
    private readonly config: SubAgentConfig,
    private readonly toolRegistry: ToolRegistry,
    private readonly geminiClient: GeminiClient
  ) {
    this.executionContext = {
      sharedContext: [],
      config: this.config,
      metadata: {
        createdAt: new Date(),
        parentConversationId: undefined,
        userId: undefined,
      },
    };
  }

  /**
   * Execute a task using the sub-agent
   */
  async executeTask(
    task: string,
    signal: AbortSignal,
    updateOutput?: (output: string) => void
  ): Promise<SubAgentResult> {
    this.startTime = Date.now();
    this.currentTask = task; // IMPROVED: Store task directly for reliable access
    
    console.log(`[SubAgent ${this.id.substring(0, 8)}] Starting task: "${task}"`);
    console.log(`[SubAgent ${this.id.substring(0, 8)}] Config: maxTurns=${this.config.maxTurns}, type=${this.config.type}`);

    try {
      // Check if already aborted
      if (signal.aborted) {
        console.log(`[SubAgent ${this.id.substring(0, 8)}] Task aborted before start`);
        return await this.generateSummary(null, 'aborted');
      }

      // Initialize conversation with system prompt and context
      await this.initializeConversation(task);

      // Execute conversation with tool access
      const result = await this.runConversation(signal, updateOutput);

      // Generate summary for main agent
      console.log(`[SubAgent ${this.id.substring(0, 8)}] Task completed in ${this.turnsUsed} turns`);
      return await this.generateSummary(result, 'completed');

    } catch (error) {
      if (signal.aborted || (error instanceof Error && error.name === 'AbortError')) {
        return await this.generateSummary(null, 'aborted');
      }

      const subAgentError = new SubAgentExecutionError(this.id, error as Error);
      return await this.generateSummary(null, 'failed', subAgentError);
    } finally {
      await this.cleanup();
    }
  }

  /**
   * Initialize conversation with task and sub-agent role
   * FIXED: Use system prompt approach like YOLO mode to avoid confirmation responses
   */
  private async initializeConversation(task: string): Promise<void> {
    console.log(`[DEBUG] Sub-agent ${this.id}: Initializing conversation`);
    console.log(`[DEBUG] Shared context length: ${this.executionContext.sharedContext.length}`);

    // Store task for later reference
    this.currentTask = task;

    // FIXED: Generate system prompt with embedded task (like YOLO mode)
    let systemPrompt: string;
    try {
      const agentPrompt = await promptManager.getSubAgentPrompt(
        this.config.type,
        task,
        this.config.allowedTools,
        this.config.maxTurns
      );

      systemPrompt = `You are a specialized sub-agent: ${this.config.displayName || this.config.type}

${agentPrompt}

## Current Task
${task}

## Operating Mode
Work autonomously to complete the assigned task. Use your available tools as needed. When you have completed the task, provide a clear summary of what you accomplished.

Begin working on the task immediately.`;

      console.log(`[DEBUG] Sub-agent ${this.id}: Generated modular system prompt for ${this.config.type} agent`);
    } catch (error) {
      console.error(`[SubAgent ${this.id.substring(0, 8)}] Failed to generate modular prompt, falling back to config prompt:`, error);

      // Fallback to original system prompt
      systemPrompt = `You are a specialized sub-agent: ${this.config.displayName || this.config.type}

${this.config.systemPrompt}

## Current Task
${task}

## Operating Mode
Work autonomously to complete the assigned task. Use your available tools as needed. When you have completed the task, provide a clear summary of what you accomplished.

Begin working on the task immediately.`;
    }

    // FIXED: Use system prompt approach to avoid confirmation responses
    // Get main agent's conversation history for context sharing
    const mainHistory = this.geminiClient.getHistory();
    let baseHistory: Content[] = [];
    const contextSharing = this.config.contextSharing || 'partial';

    switch (contextSharing) {
      case 'full':
        baseHistory = [...mainHistory]; // Complete copy
        break;
      case 'partial':
        baseHistory = [...mainHistory.slice(-10)]; // Last 10 messages
        break;
      case 'minimal':
        baseHistory = mainHistory.length > 0 ? [mainHistory[0]] : []; // Only environment info
        break;
    }

    // FIXED: Store system prompt separately and use baseHistory for conversation
    this.systemInstruction = systemPrompt;
    this.conversationHistory = [...baseHistory];

    console.log(`[DEBUG] Sub-agent ${this.id}: Using system instruction + ${baseHistory.length} context messages (${contextSharing} mode)`);
  }

  /**
   * Run the conversation loop with tool access
   * OPTIMIZED: Use GeminiChat's automatic function calling like main agent
   */
  private async runConversation(
    signal: AbortSignal,
    updateOutput?: (output: string) => void
  ): Promise<GenerateContentResponse | null> {
    let lastResponse: GenerateContentResponse | null = null;

    // FIXED: Create GeminiChat instance using proper architecture pattern
    const toolDeclarations = this.toolRegistry.getFunctionDeclarations();

    // Create generation config with system instruction and tools
    const generationConfig = {
      systemInstruction: this.systemInstruction,
      tools: [{ functionDeclarations: toolDeclarations }]
    };

    // Create chat instance using same pattern as main agent
    const chat = new GeminiChat(
      (this.geminiClient as any).config, // Access private config property
      this.geminiClient.getContentGenerator(),
      generationConfig,
      this.conversationHistory
    );

    console.log(`[DEBUG] Sub-agent ${this.id}: Chat initialized with ${toolDeclarations.length} available tools and system instruction`);

    // IMPROVED: Start with initial message to trigger task execution
    const initialMessage = "Begin working on the assigned task.";

    while (this.turnsUsed < this.config.maxTurns && !signal.aborted && !this.isCancelled) {
      try {
        // Check for abort signal before each turn
        if (signal.aborted) {
          break;
        }

        console.log(`[SubAgent ${this.id.substring(0, 8)}] Turn ${this.turnsUsed + 1}/${this.config.maxTurns}`);

        let response: GenerateContentResponse;

        if (this.turnsUsed === 0) {
          // First turn: send initial message to start the task
          const responseStream = await chat.sendMessageStream(
            { message: { text: initialMessage } },
            `sub-agent-${this.id}-turn-${this.turnsUsed}`
          );

          // Collect all chunks into a single response
          response = await this.collectStreamResponse(responseStream);
        } else {
          // CRITICAL FIX: Check completion BEFORE sending message to avoid empty message hang
          const nextSpeakerResult = await checkNextSpeaker(
            chat,
            this.geminiClient,
            signal,
            undefined
          );

          if (nextSpeakerResult && nextSpeakerResult.next_speaker === 'user') {
            console.log(`[SubAgent ${this.id.substring(0, 8)}] Task completed: ${nextSpeakerResult.reasoning}`);
            if (updateOutput) {
              updateOutput(`[Sub-agent ${this.id.substring(0, 8)}...] Task completed autonomously.`);
            }
            break; // Exit the loop - task complete
          } else if (nextSpeakerResult) {
            console.log(`[SubAgent ${this.id.substring(0, 8)}] Continuing: ${nextSpeakerResult.reasoning}`);
          }

          // Task should continue - send meaningful continuation message
          const responseStream = await chat.sendMessageStream(
            { message: { text: "Please continue with the task and provide your next steps." } },
            `sub-agent-${this.id}-turn-${this.turnsUsed}`
          );

          // Collect all chunks into a single response
          response = await this.collectStreamResponse(responseStream);
        }

        lastResponse = response;
        this.turnsUsed++;

        // Enhanced logging for debugging
        console.log(`[SubAgent ${this.id.substring(0, 8)}] Turn ${this.turnsUsed} completed`);
        if (lastResponse?.text) {
          console.log(`[SubAgent ${this.id.substring(0, 8)}] Response length: ${lastResponse.text.length} chars`);
        }
        if (lastResponse?.functionCalls?.length) {
          console.log(`[SubAgent ${this.id.substring(0, 8)}] Function calls: ${lastResponse.functionCalls.map(fc => fc.name).join(', ')}`);
        }

        // Track local token usage for resource limits only
        // Note: Global token tracking is handled centrally by uiTelemetry.ts
        if (lastResponse && lastResponse.usageMetadata) {
          const totalTokens = lastResponse.usageMetadata.totalTokenCount || 0;
          this.tokensUsed += totalTokens;
          console.log(`[SubAgent ${this.id.substring(0, 8)}] Tokens used this turn: ${totalTokens}, total: ${this.tokensUsed}`);

          // Check resource limits
          if (this.config.resourceLimits.maxTokens && this.tokensUsed > this.config.resourceLimits.maxTokens) {
            if (updateOutput) {
              updateOutput(`[Sub-agent ${this.id.substring(0, 8)}...] Token limit exceeded. Stopping.`);
            }
            break;
          }
        }

        // CRITICAL: Track tool executions from automatic function calling history
        // GeminiChat handles tool calls automatically, we just need to record them for monitoring
        if (lastResponse && lastResponse.automaticFunctionCallingHistory) {
          for (const historyItem of lastResponse.automaticFunctionCallingHistory) {
            if (historyItem.role === 'function' && historyItem.parts) {
              for (const part of historyItem.parts) {
                if (part.functionResponse) {
                  const execution: ToolExecution = {
                    toolName: part.functionResponse.name || 'unknown',
                    parameters: {}, // Tool parameters are in earlier history
                    result: {
                      summary: `Tool ${part.functionResponse.name || 'unknown'} executed`,
                      llmContent: part.functionResponse.response || 'No response data',
                      returnDisplay: `Tool execution result for ${part.functionResponse.name || 'unknown'}`
                    },
                    timestamp: new Date(),
                    duration: 0 // We don't have exact timing from automatic calls
                  };
                  this.toolExecutions.push(execution);
                  console.log(`[SubAgent ${this.id.substring(0, 8)}] Recorded tool execution: ${part.functionResponse.name}`);
                }
              }
            }
          }
        }

        // Update output for streaming with sub-agent prefix
        if (updateOutput && lastResponse && lastResponse.text) {
          updateOutput(`[Sub-agent ${this.id.substring(0, 8)}...] ${lastResponse.text}`);
        }

        // NOTE: Next Speaker Check is now done BEFORE sending messages to avoid empty message hangs
        // No additional check needed here - completion is handled in the message sending logic

        // IMPROVED: Log progress and state for debugging
        console.log(`[SubAgent ${this.id.substring(0, 8)}] Turn ${this.turnsUsed} status: continuing (${this.config.maxTurns - this.turnsUsed} turns remaining)`);
        if (this.turnsUsed >= this.config.maxTurns - 2) {
          console.log(`[SubAgent ${this.id.substring(0, 8)}] WARNING: Approaching max turns limit!`);
        }

      } catch (error) {
        if (signal.aborted || (error instanceof Error && (error.name === 'AbortError' || error.message.includes('aborted')))) {
          if (updateOutput) {
            updateOutput(`[Sub-agent ${this.id.substring(0, 8)}...] Task aborted.`);
          }
          throw error;
        }
        
        // Handle API failures with proper error handling and potential retry
        console.error(`Sub-agent ${this.id} error on turn ${this.turnsUsed}:`, error);
        
        if (updateOutput) {
          updateOutput(`[Sub-agent ${this.id.substring(0, 8)}...] Error: ${error instanceof Error ? error.message : String(error)}`);
        }
        
        // Decide whether to retry or fail based on error type
        if (this.shouldRetryAfterError(error) && this.turnsUsed < this.config.maxTurns - 1) {
          console.log(`Sub-agent ${this.id} will retry after error`);
          continue;
        }
        
        throw new SubAgentExecutionError(this.id, error as Error);
      }
    }

    if (this.turnsUsed >= this.config.maxTurns && updateOutput) {
      updateOutput(`[Sub-agent ${this.id.substring(0, 8)}...] Reached maximum turn limit (${this.config.maxTurns}).`);
    }

    return lastResponse;
  }

  /**
   * Determine if we should retry after an error
   */
  private shouldRetryAfterError(error: unknown): boolean {
    if (error instanceof Error) {
      // Retry on transient API errors
      const retryableErrors = ['RATE_LIMIT_EXCEEDED', 'TIMEOUT', 'NETWORK_ERROR', 'TEMPORARY_FAILURE', 'quota exceeded'];
      return retryableErrors.some(errorType => error.message.toLowerCase().includes(errorType.toLowerCase()));
    }
    return false;
  }

  /**
   * REMOVED: Manual tool call handling - now using GeminiChat's automatic function calling
   * This method is no longer needed as GeminiChat handles tool calls automatically via automaticFunctionCallingHistory
   */


  /**
   * Generate summary result for the main agent
   */
  private async generateSummary(
    lastResponse: GenerateContentResponse | null,
    status: 'completed' | 'failed' | 'timeout' | 'aborted',
    error?: Error
  ): Promise<SubAgentResult> {
    const timeElapsed = Date.now() - this.startTime;
    
    // Calculate approximate token usage (simplified)
    const tokensUsed = this.conversationHistory.reduce((total, content) => {
      const textLength = content.parts?.reduce((sum, part) => {
        return sum + (part.text?.length || 0);
      }, 0) || 0;
      return total + Math.ceil(textLength / 4); // Rough token estimation
    }, 0);

    const result: SubAgentResult = {
      subAgentId: this.id,
      agentType: this.config.type,
      task: this.getTaskFromHistory(),
      status,
      summary: this.createSummary(lastResponse, status),
      detailedResults: {
        conversationHistory: this.conversationHistory,
        toolExecutions: this.toolExecutions,
        performance: {
          turnsUsed: this.turnsUsed,
          timeElapsed,
          tokensUsed,
          memoryUsed: 0, // TODO: Implement actual memory tracking
        },
      },
    };

    if (error) {
      result.error = {
        type: error.constructor.name,
        message: error.message,
        stack: error.stack,
      };
    }

    return result;
  }

  /**
   * Get the current task (now using stored task instead of parsing history)
   * IMPROVED: Use directly stored task for reliability
   */
  private getTaskFromHistory(): string {
    return this.currentTask || 'Unknown task';
  }



  /**
   * Create a summary of the sub-agent's work
   */
  private createSummary(
    lastResponse: GenerateContentResponse | null,
    status: string
  ): string {
    if (status === 'completed' && lastResponse?.text) {
      return `Sub-agent completed successfully: ${lastResponse.text.substring(0, 200)}${lastResponse.text.length > 200 ? '...' : ''}`;
    } else if (status === 'failed') {
      return `Sub-agent failed to complete the task after ${this.turnsUsed} turns`;
    } else if (status === 'aborted') {
      return `Sub-agent execution was cancelled after ${this.turnsUsed} turns`;
    } else if (status === 'timeout') {
      return `Sub-agent execution timed out after ${this.turnsUsed} turns`;
    }
    return `Sub-agent execution ended with status: ${status}`;
  }

  /**
   * Collect all chunks from a stream response into a single response
   * This prevents counting each chunk as a separate turn
   */
  private async collectStreamResponse(
    responseStream: AsyncGenerator<GenerateContentResponse>
  ): Promise<GenerateContentResponse> {
    const chunks: GenerateContentResponse[] = [];
    let finalResponse: GenerateContentResponse | null = null;

    for await (const chunk of responseStream) {
      chunks.push(chunk);
      // Keep the last chunk as it usually has the final metadata
      finalResponse = chunk;
    }

    if (!finalResponse) {
      throw new Error('No response received from stream');
    }

    // Combine all text parts from all chunks
    const allTextParts: string[] = [];
    const allFunctionCalls: any[] = [];

    for (const chunk of chunks) {
      if (chunk.candidates?.[0]?.content?.parts) {
        for (const part of chunk.candidates[0].content.parts) {
          if ('text' in part && part.text) {
            allTextParts.push(part.text);
          }
        }
      }

      if (chunk.functionCalls) {
        allFunctionCalls.push(...chunk.functionCalls);
      }
    }

    // Create a combined response with all text and the final metadata
    const combinedResponse: GenerateContentResponse = {
      ...finalResponse,
      text: allTextParts.join(''),
      functionCalls: allFunctionCalls.length > 0 ? allFunctionCalls : finalResponse.functionCalls,
      data: finalResponse.data,
      executableCode: finalResponse.executableCode,
      codeExecutionResult: finalResponse.codeExecutionResult,
      candidates: finalResponse.candidates ? [{
        ...finalResponse.candidates[0],
        content: {
          ...finalResponse.candidates[0].content,
          parts: allTextParts.length > 0 ? [{ text: allTextParts.join('') }] : finalResponse.candidates[0].content?.parts || []
        }
      }] : undefined
    };

    return combinedResponse;
  }

  /**
   * Check if a tool is allowed for this sub-agent
   */
  private isToolAllowed(toolName: string): boolean {
    return this.config.allowedTools.includes(toolName);
  }

  /**
   * Get the sub-agent ID
   */
  getId(): string {
    return this.id;
  }

  /**
   * Set shared context for the sub-agent
   */
  setSharedContext(context: Content[]): void {
    this.executionContext.sharedContext = context;
  }

  /**
   * Cancel the sub-agent execution
   */
  cancel(reason: string = 'User cancellation'): void {
    this.isCancelled = true;
    this.cancellationReason = reason;
  }

  /**
   * Check if the sub-agent has been cancelled
   */
  isCancelledExecution(): boolean {
    return this.isCancelled;
  }

  /**
   * Get cancellation reason
   */
  getCancellationReason(): string {
    return this.cancellationReason;
  }

  /**
   * Get current execution status
   */
  getExecutionStatus(): {
    id: string;
    turnsUsed: number;
    maxTurns: number;
    runningTime: number;
    isCancelled: boolean;
    cancellationReason: string;
  } {
    return {
      id: this.id,
      turnsUsed: this.turnsUsed,
      maxTurns: this.config.maxTurns,
      runningTime: this.startTime > 0 ? Date.now() - this.startTime : 0,
      isCancelled: this.isCancelled,
      cancellationReason: this.cancellationReason,
    };
  }

  /**
   * Get token usage statistics
   */
  getTokenUsage(): { used: number; limit: number; percentage: number } {
    const limit = this.config.resourceLimits.maxTokens || 32000;
    const percentage = limit > 0 ? (this.tokensUsed / limit) * 100 : 0;
    return {
      used: this.tokensUsed,
      limit,
      percentage: Math.round(percentage * 100) / 100
    };
  }

  /**
   * Force stop execution (more aggressive than cancel)
   */
  forceStop(reason: string = 'Force stopped'): void {
    this.cancel(reason);
    // Additional force stop logic could be added here
    // such as interrupting ongoing tool calls
  }


  /**
   * Clean up resources
   */
  private async cleanup(): Promise<void> {
    // Clean up any resources if needed
    // For now, just clear conversation history to free memory if cancelled
    if (this.isCancelled) {
      // More aggressive cleanup for cancelled agents
      this.conversationHistory = [];
      this.toolExecutions = [];
    }
  }
}
