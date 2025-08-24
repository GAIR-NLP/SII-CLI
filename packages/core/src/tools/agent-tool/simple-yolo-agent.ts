/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Config } from '../../config/config.js';
import { YOLO_CORE_PRINCIPLES } from '../../core/prompt-components/yolo-mode.js';
import { AgentService, AgentServiceConfig } from '../../services/agent-service.js';
import { ToolRegistry } from '../tool-registry.js';
import { SubAgentConfig, SubAgentResult } from './types.js';

/**
 * Simple YOLO Agent - Now using AgentService for proper abstraction
 *
 * This agent demonstrates how to use the AgentService to create specialized agents
 * without duplicating complex turn management, tool calling, and conversation logic.
 *
 * Key benefits:
 * - Uses the same proven code path as other sub-agents
 * - Eliminates turn counting and tool call management complexity
 * - Provides clean interface for YOLO-style autonomous execution
 * - Automatically handles all the underlying infrastructure
 */
export class SimpleYoloAgent {
  private agentService: AgentService;

  constructor(
    private config: SubAgentConfig,
    private parentConfig: Config,
    private toolRegistry: ToolRegistry
  ) {
    // Create AgentService with YOLO configuration
    const serviceConfig: AgentServiceConfig = {
      systemInstruction: YOLO_CORE_PRINCIPLES,
      maxTurns: config.maxTurns || 15,
      allowedTools: config.allowedTools,
      approvalMode: 'YOLO' as any, // Auto-approve all tools for YOLO mode
      timeoutMs: 120000 // 2 minute timeout
    };

    this.agentService = new AgentService(serviceConfig, parentConfig);
  }

  /**
   * Execute YOLO task using AgentService
   * FIXED: Delegate to AgentService for proper abstraction and code reuse
   */
  async execute(
    task: string,
    signal: AbortSignal,
    updateOutput?: (output: string) => void
  ): Promise<SubAgentResult> {
    const startTime = Date.now();

    try {
      console.log(`[SimpleYoloAgent] Starting YOLO execution for: ${task.substring(0, 80)}...`);

      // Delegate to AgentService - it handles all the complex logic
      const result = await this.agentService.execute(task, signal, updateOutput);

      // Convert AgentResult to SubAgentResult format
      const subAgentResult: SubAgentResult = {
        subAgentId: `simple-yolo-${Date.now()}`,
        agentType: 'yolo-agent',
        task: task,
        status: result.status === 'completed' ? 'completed' : 'failed',
        summary: result.response || 'Task completed',
        detailedResults: {
          conversationHistory: [], // TODO: Get from AgentService if needed
          toolExecutions: [], // TODO: Get from AgentService if needed
          performance: {
            turnsUsed: result.metadata.turnsUsed,
            timeElapsed: result.metadata.timeElapsed,
            tokensUsed: result.metadata.tokensUsed || 0,
            memoryUsed: 0
          }
        },
        error: result.error ? {
          type: result.error.type,
          message: result.error.message,
          stack: result.error.stack
        } : undefined
      };

      console.log(`[SimpleYoloAgent] YOLO execution completed: ${result.status} in ${result.metadata.timeElapsed}ms`);

      return subAgentResult;

    } catch (error) {
      const timeElapsed = Date.now() - startTime;
      console.error('[SimpleYoloAgent] Execution failed:', error);

      return {
        subAgentId: `simple-yolo-${Date.now()}`,
        agentType: 'yolo-agent',
        task: task,
        status: 'failed',
        summary: `YOLO agent failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
        detailedResults: {
          conversationHistory: [],
          toolExecutions: [],
          performance: {
            turnsUsed: 0,
            timeElapsed,
            tokensUsed: 0,
            memoryUsed: 0
          }
        },
        error: error instanceof Error ? {
          type: 'execution_error',
          message: error.message,
          stack: error.stack
        } : {
          type: 'unknown_error',
          message: 'Unknown error occurred',
          stack: undefined
        }
      };
    }
  }
}