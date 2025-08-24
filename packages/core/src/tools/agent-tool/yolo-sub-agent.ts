/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Content, GenerateContentResponse } from '@google/genai';
import { GeminiClient } from '../../core/client.js';
import { GeminiChat } from '../../core/geminiChat.js'; // FIXED: Import GeminiChat for proper chat creation
import { YOLO_CONTINUATION_MESSAGE } from '../../core/prompt-components/yolo-mode.js';
import { promptManager } from '../../core/prompt-manager.js'; // NEW: Import PromptManager
import { checkNextSpeaker } from '../../utils/nextSpeakerChecker.js';
import { ToolRegistry } from '../tool-registry.js';
import { SubAgentConfig, SubAgentResult, ToolExecution } from './types.js';

/**
 * YOLO (You Only Live Once) mode Sub Agent
 * Executes tasks autonomously without requiring step-by-step confirmation
 */
export class YOLOSubAgent {
  private conversationHistory: Content[] = [];
  private systemInstruction: string = ''; // FIXED: Store system instruction separately
  private toolExecutions: ToolExecution[] = [];
  private startTime: number = 0;
  private turnsUsed: number = 0;
  private tokensUsed: number = 0;
  private isCancelled: boolean = false;

  constructor(
    private readonly id: string,
    private readonly config: SubAgentConfig,
    private readonly toolRegistry: ToolRegistry,
    private readonly geminiClient: GeminiClient
  ) {}

  /**
   * Execute a task in YOLO mode - autonomous execution until completion
   */
  async executeTask(
    task: string,
    signal: AbortSignal,
    updateOutput?: (output: string) => void
  ): Promise<SubAgentResult> {
    this.startTime = Date.now();
    
    console.log(`[YOLOSubAgent ${this.id.substring(0, 8)}] Starting YOLO execution: "${task}"`);
    console.log(`[YOLOSubAgent ${this.id.substring(0, 8)}] Config: maxTurns=${this.config.maxTurns}, type=${this.config.type}`);

    try {
      // Check if already aborted
      if (signal.aborted) {
        console.log(`[YOLOSubAgent ${this.id.substring(0, 8)}] Task aborted before start`);
        return await this.generateSummary(null, 'aborted');
      }

      // Initialize conversation with YOLO system prompt
      await this.initializeYOLOConversation(task);

      // Execute YOLO autonomous loop
      const result = await this.runYOLOLoop(signal, updateOutput);

      // Generate summary for main agent
      console.log(`[YOLOSubAgent ${this.id.substring(0, 8)}] YOLO execution completed in ${this.turnsUsed} turns`);
      return await this.generateSummary(result, 'completed');

    } catch (error) {
      console.error(`[YOLOSubAgent ${this.id.substring(0, 8)}] YOLO execution failed:`, error);
      return await this.generateSummary(null, 'failed', error as Error);
    }
  }

  /**
   * Initialize conversation with YOLO-specific system prompt
   */
  private async initializeYOLOConversation(task: string): Promise<void> {
    const yoloSystemPrompt = await this.generateYOLOSystemPrompt(task);

    // FIXED: Store system instruction separately, not in conversation history
    this.systemInstruction = yoloSystemPrompt;
    this.conversationHistory = []; // Start with empty history

    console.log(`[YOLOSubAgent ${this.id.substring(0, 8)}] Initialized with modular YOLO system prompt`);
  }

  /**
   * Generate YOLO-specific system prompt using modular PromptManager
   */
  private async generateYOLOSystemPrompt(task: string): Promise<string> {
    try {
      // NEW: Use modular PromptManager for YOLO prompt generation
      const yoloPrompt = await promptManager.getYOLOPrompt(
        this.config.type,
        task,
        this.config.allowedTools,
        this.config.maxTurns
      );
      
      console.log(`[YOLOSubAgent ${this.id.substring(0, 8)}] Generated modular YOLO prompt for ${this.config.type} agent`);
      return yoloPrompt;
    } catch (error) {
      console.error(`[YOLOSubAgent ${this.id.substring(0, 8)}] Failed to generate modular YOLO prompt, using fallback:`, error);
      
      // Fallback to original hardcoded prompt
      return `# YOLO Sub-Agent System Instructions

You are a specialized sub-agent operating in **YOLO (You Only Live Once) mode**. This means you work autonomously to complete tasks without requiring step-by-step confirmation.

## Your Operating Mode

**AUTONOMOUS EXECUTION**: You receive a task and work independently until completion. No one will interrupt you or ask "please continue" - you decide when you're done.

**SELF-DIRECTED DECISION MAKING**: Use available tools, make reasonable assumptions, and take initiative to solve problems. You are trusted to make good decisions.

**CLEAR COMPLETION SIGNAL**: When you have truly completed the task, your response should naturally conclude the work. Avoid statements like "let me know if you need anything else" or "what would you like me to do next" - these suggest the conversation should continue.

## Task Completion Guidelines

### When to CONTINUE working:
- The task is not fully completed
- You need to use tools to gather more information
- You're in the middle of a multi-step process
- You've identified additional work that's clearly part of the task

### When to STOP (task completed):
- The assigned task has been fully accomplished
- All deliverables have been created/provided
- The problem has been solved completely
- No further action is logically required

### How to signal completion:
- Provide a clear summary of what was accomplished
- Present final results or deliverables
- Use conclusive language like "Task completed", "Analysis finished", "Implementation done"
- Avoid open-ended questions or offers for additional help

## Your Current Task
${task}

## Available Tools
${this.toolRegistry.getFunctionDeclarations().map(tool => `- ${tool.name}: ${tool.description}`).join('\n')}

Execute this task autonomously and completely. When finished, provide a clear summary and stop.`;
    }
  }

  /**
   * Run the YOLO autonomous execution loop
   */
  private async runYOLOLoop(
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

    console.log(`[YOLOSubAgent ${this.id}] YOLO loop initialized with ${toolDeclarations.length} available tools and system instruction`);

    // Initial message to start autonomous execution
    const initialMessage = "Begin working on the assigned task autonomously.";

    while (this.turnsUsed < this.config.maxTurns && !signal.aborted && !this.isCancelled) {
      try {
        // Check for abort signal before each turn
        if (signal.aborted) {
          console.log(`[YOLOSubAgent ${this.id.substring(0, 8)}] Aborted during YOLO loop`);
          break;
        }

        console.log(`[YOLOSubAgent ${this.id.substring(0, 8)}] YOLO turn ${this.turnsUsed + 1}/${this.config.maxTurns}`);

        let response: GenerateContentResponse;

        if (this.turnsUsed === 0) {
          // First turn: Send initial message to start YOLO execution
          console.log(`[YOLOSubAgent ${this.id.substring(0, 8)}] Sending initial task message`);
          const responseStream = await Promise.race([
            chat.sendMessageStream(
              { message: { text: initialMessage } },
              `yolo-sub-agent-${this.id}-turn-${this.turnsUsed}`
            ),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error('YOLO turn timeout')), 120000)
            )
          ]);

          // Collect all chunks into a single response
          response = await this.collectStreamResponse(responseStream);
        } else {
          // CORE FIX: Send continuation message directly (like main agent does)
          // Don't check next speaker before sending - let the model respond first
          console.log(`[YOLOSubAgent ${this.id.substring(0, 8)}] Sending YOLO continuation message`);

          const responseStream = await Promise.race([
            chat.sendMessageStream(
              { message: { text: YOLO_CONTINUATION_MESSAGE } },
              `yolo-sub-agent-${this.id}-turn-${this.turnsUsed}`
            ),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error('YOLO turn timeout')), 120000)
            )
          ]);

          // Collect all chunks into a single response
          response = await this.collectStreamResponse(responseStream);
        }

        lastResponse = response;
        this.turnsUsed++;
        
        // Enhanced logging for YOLO mode
        console.log(`[YOLOSubAgent ${this.id.substring(0, 8)}] Turn ${this.turnsUsed} completed`);
        
        // 🔍 DEBUG: Print complete model response for analysis
        console.log(`[YOLOSubAgent ${this.id.substring(0, 8)}] === COMPLETE MODEL RESPONSE ===`);
        if (lastResponse?.text) {
          console.log(`[YOLOSubAgent ${this.id.substring(0, 8)}] Response text (${lastResponse.text.length} chars):`);
          console.log(`[YOLOSubAgent ${this.id.substring(0, 8)}] "${lastResponse.text}"`);
        } else {
          console.log(`[YOLOSubAgent ${this.id.substring(0, 8)}] No text response`);
        }
        
        if (lastResponse?.functionCalls?.length) {
          console.log(`[YOLOSubAgent ${this.id.substring(0, 8)}] Function calls (${lastResponse.functionCalls.length}):`);
          lastResponse.functionCalls.forEach((fc, i) => {
            console.log(`[YOLOSubAgent ${this.id.substring(0, 8)}]   ${i+1}. ${fc.name}(${JSON.stringify(fc.args, null, 2)})`);
          });
        } else {
          console.log(`[YOLOSubAgent ${this.id.substring(0, 8)}] No function calls`);
        }
        
        console.log(`[YOLOSubAgent ${this.id.substring(0, 8)}] Response candidates: ${lastResponse?.candidates?.length || 0}`);
        console.log(`[YOLOSubAgent ${this.id.substring(0, 8)}] === END MODEL RESPONSE ===`);

        // Track token usage
        if (lastResponse && lastResponse.usageMetadata) {
          const totalTokens = lastResponse.usageMetadata.totalTokenCount || 0;
          this.tokensUsed += totalTokens;
          console.log(`[YOLOSubAgent ${this.id.substring(0, 8)}] Tokens used this turn: ${totalTokens}, total: ${this.tokensUsed}`);
        }

        // Handle tool calls if present
        if (lastResponse && lastResponse.functionCalls?.length) {
          console.log(`[YOLOSubAgent ${this.id.substring(0, 8)}] Processing ${lastResponse.functionCalls.length} tool calls...`);
          await this.handleToolCalls(lastResponse.functionCalls, signal);
        }

        // Update output for streaming
        if (updateOutput && lastResponse && lastResponse.text) {
          updateOutput(`[YOLO-Agent ${this.id.substring(0, 8)}] ${lastResponse.text}`);
        }

        // CORE FIX: Only check next speaker when there are NO pending tool calls (like main agent)
        // This prevents the checkNextSpeaker hang that occurs after tool execution
        if (!lastResponse?.functionCalls?.length && signal && !signal.aborted) {
          console.log(`[YOLOSubAgent ${this.id.substring(0, 8)}] Checking if task should continue (no tool calls pending)...`);
          
          const nextSpeakerResult = await checkNextSpeaker(
            chat,
            this.geminiClient,
            signal,
            undefined
          );

          if (nextSpeakerResult && nextSpeakerResult.next_speaker === 'user') {
            console.log(`[YOLOSubAgent ${this.id.substring(0, 8)}] Task completed: ${nextSpeakerResult.reasoning}`);
            if (updateOutput) {
              updateOutput(`[YOLO-Agent ${this.id.substring(0, 8)}] Task completed autonomously.`);
            }
            break; // Exit the loop - task complete
          } else if (nextSpeakerResult) {
            console.log(`[YOLOSubAgent ${this.id.substring(0, 8)}] Continuing: ${nextSpeakerResult.reasoning}`);
          }
        }

        // Safety check: warn if approaching max turns
        if (this.turnsUsed >= this.config.maxTurns - 2) {
          console.log(`[YOLOSubAgent ${this.id.substring(0, 8)}] WARNING: Approaching max turns limit in YOLO mode!`);
        }

      } catch (error) {
        console.error(`[YOLOSubAgent ${this.id.substring(0, 8)}] Error in YOLO turn ${this.turnsUsed}:`, error);
        
        if (signal.aborted || (error instanceof Error && (error.name === 'AbortError' || error.message.includes('aborted')))) {
          if (updateOutput) {
            updateOutput(`[YOLO-Agent ${this.id.substring(0, 8)}] Task aborted.`);
          }
          break;
        }

        // For other errors, log and continue (or break if too many errors)
        if (updateOutput) {
          updateOutput(`[YOLO-Agent ${this.id.substring(0, 8)}] Error encountered: ${error instanceof Error ? error.message : 'Unknown error'}`);
        }
        
        // Could implement error recovery logic here
        break;
      }
    }

    // Check why we exited the loop
    if (this.turnsUsed >= this.config.maxTurns) {
      console.log(`[YOLOSubAgent ${this.id.substring(0, 8)}] YOLO execution reached max turns limit`);
      if (updateOutput) {
        updateOutput(`[YOLO-Agent ${this.id.substring(0, 8)}] Reached maximum turns limit.`);
      }
    }

    return lastResponse;
  }

  /**
   * Handle tool calls during YOLO execution
   * FIXED: Properly handle tool responses and add them to conversation history
   */
  private async handleToolCalls(
    functionCalls: any[],
    signal: AbortSignal
  ): Promise<void> {
    const toolResponses: any[] = [];

    for (const fc of functionCalls) {
      if (signal.aborted) {
        break;
      }

      const startTime = Date.now();

      try {
        // Get the tool from registry
        const toolName = fc.name || 'unknown';

        // Validate tool access before execution
        if (!this.isToolAllowed(toolName)) {
          throw new Error(`Tool "${toolName}" is not allowed for this YOLO sub-agent type`);
        }

        const tool = this.toolRegistry.getTool(toolName);
        if (!tool) {
          throw new Error(`Tool "${toolName}" not found in YOLO sub-agent registry`);
        }

        // Execute the tool
        const toolResult = await tool.execute(fc.args || {}, signal);
        const duration = Date.now() - startTime;

        // Record tool execution
        const execution: ToolExecution = {
          toolName: toolName,
          parameters: fc.args || {},
          result: toolResult,
          timestamp: new Date(),
          duration,
        };

        this.toolExecutions.push(execution);
        console.log(`[YOLOSubAgent ${this.id.substring(0, 8)}] Tool "${toolName}" executed in ${duration}ms`);

        // FIXED: Create proper function response for conversation history
        const responseData = typeof toolResult.llmContent === 'string'
          ? { result: toolResult.llmContent }
          : toolResult.llmContent || { result: toolResult.summary };

        const functionResponse = {
          role: 'function',
          parts: [
            {
              functionResponse: {
                name: toolName,
                response: responseData,
              },
            },
          ],
        };
        toolResponses.push(functionResponse);

      } catch (error) {
        const duration = Date.now() - startTime;
        console.error(`[YOLOSubAgent ${this.id.substring(0, 8)}] Tool execution failed:`, error);

        // Record failed execution
        const execution: ToolExecution = {
          toolName: fc.name || 'unknown',
          parameters: fc.args || {},
          result: {
            summary: `Tool execution failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
            llmContent: `Error: ${error instanceof Error ? error.message : 'Unknown error'}`,
            returnDisplay: `Tool execution failed: ${error instanceof Error ? error.message : 'Unknown error'}`
          },
          timestamp: new Date(),
          duration,
        };

        this.toolExecutions.push(execution);

        // FIXED: Create error response for conversation history  
        const errorResponse = {
          role: 'function',
          parts: [
            {
              functionResponse: {
                name: fc.name || 'unknown',
                response: {
                  error: error instanceof Error ? error.message : 'Unknown error'
                },
              },
            },
          ],
        };
        toolResponses.push(errorResponse);
      }
    }

    // CRITICAL FIX: Add all tool responses to conversation history
    if (toolResponses.length > 0) {
      this.conversationHistory.push(...toolResponses);
      console.log(`[YOLOSubAgent ${this.id.substring(0, 8)}] Added ${toolResponses.length} tool responses to conversation history`);
    }
  }

  /**
   * Check if a tool is allowed for this YOLO sub-agent
   */
  private isToolAllowed(toolName: string): boolean {
    return this.config.allowedTools.includes(toolName);
  }

  /**
   * Generate summary result for the main agent
   */
  private async generateSummary(
    lastResponse: GenerateContentResponse | null,
    status: 'completed' | 'aborted' | 'failed',
    error?: Error
  ): Promise<SubAgentResult> {
    const timeElapsed = Date.now() - this.startTime;
    const tokensUsed = this.tokensUsed;

    const result: SubAgentResult = {
      subAgentId: this.id,
      agentType: this.config.type,
      task: 'YOLO Task', // In YOLO mode, task is stored in system prompt
      status,
      summary: this.createYOLOSummary(lastResponse, status),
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
   * Create summary text for YOLO execution
   */
  private createYOLOSummary(
    lastResponse: GenerateContentResponse | null,
    status: 'completed' | 'aborted' | 'failed'
  ): string {
    const baseInfo = `YOLO Sub-Agent (${this.config.type}) executed for ${this.turnsUsed} turns`;

    if (status === 'completed' && lastResponse?.text) {
      return `${baseInfo}. Task completed autonomously.\n\nFinal Result:\n${lastResponse.text}`;
    } else if (status === 'aborted') {
      return `${baseInfo}. Execution was aborted.`;
    } else if (status === 'failed') {
      return `${baseInfo}. Execution failed due to an error.`;
    } else {
      return `${baseInfo}. Status: ${status}`;
    }
  }

  /**
   * Get current execution status
   */
  getExecutionStatus(): any {
    return {
      turnsUsed: this.turnsUsed,
      maxTurns: this.config.maxTurns,
      tokensUsed: this.tokensUsed,
      isRunning: this.turnsUsed > 0 && this.turnsUsed < this.config.maxTurns && !this.isCancelled,
      toolExecutions: this.toolExecutions.length
    };
  }

  /**
   * Get token usage information
   */
  getTokenUsage(): { used: number } {
    return { used: this.tokensUsed };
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
   * Get sub-agent ID
   */
  getId(): string {
    return this.id;
  }

  /**
   * Cancel the YOLO execution
   */
  cancel(reason: string): void {
    this.isCancelled = true;
    console.log(`[YOLOSubAgent ${this.id.substring(0, 8)}] Cancelled: ${reason}`);
  }
}
