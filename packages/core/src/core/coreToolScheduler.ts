/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Part, PartListUnion } from '@google/genai';
import * as Diff from 'diff';
import {
    ApprovalMode,
    Config,
    conversationLogger,
    EditorType,
    logToolCall,
    Tool,
    ToolCallConfirmationDetails,
    ToolCallEvent,
    ToolCallRequestInfo,
    ToolCallResponseInfo,
    ToolConfirmationOutcome,
    ToolConfirmationPayload,
    ToolRegistry,
    ToolResult,
    ToolResultDisplay,
} from '../index.js';
import {
    isModifiableTool,
    ModifyContext,
    modifyWithEditor,
} from '../tools/modifiable-tool.js';
import { getResponseTextFromParts } from '../utils/generateContentResponseUtilities.js';
import { toolCallNotifier } from '../ide/tool-call-notifier.js';
import { vscodeDiffClient } from '../ide/vscode-diff-client.js';

export type ValidatingToolCall = {
  status: 'validating';
  request: ToolCallRequestInfo;
  tool: Tool;
  startTime?: number;
  outcome?: ToolConfirmationOutcome;
};

export type ScheduledToolCall = {
  status: 'scheduled';
  request: ToolCallRequestInfo;
  tool: Tool;
  startTime?: number;
  outcome?: ToolConfirmationOutcome;
};

export type ErroredToolCall = {
  status: 'error';
  request: ToolCallRequestInfo;
  response: ToolCallResponseInfo;
  durationMs?: number;
  outcome?: ToolConfirmationOutcome;
};

export type SuccessfulToolCall = {
  status: 'success';
  request: ToolCallRequestInfo;
  tool: Tool;
  response: ToolCallResponseInfo;
  durationMs?: number;
  outcome?: ToolConfirmationOutcome;
};

export type ExecutingToolCall = {
  status: 'executing';
  request: ToolCallRequestInfo;
  tool: Tool;
  liveOutput?: string;
  startTime?: number;
  outcome?: ToolConfirmationOutcome;
};

export type CancelledToolCall = {
  status: 'cancelled';
  request: ToolCallRequestInfo;
  response: ToolCallResponseInfo;
  tool: Tool;
  durationMs?: number;
  outcome?: ToolConfirmationOutcome;
};

export type WaitingToolCall = {
  status: 'awaiting_approval';
  request: ToolCallRequestInfo;
  tool: Tool;
  confirmationDetails: ToolCallConfirmationDetails;
  startTime?: number;
  outcome?: ToolConfirmationOutcome;
};

export type Status = ToolCall['status'];

export type ToolCall =
  | ValidatingToolCall
  | ScheduledToolCall
  | ErroredToolCall
  | SuccessfulToolCall
  | ExecutingToolCall
  | CancelledToolCall
  | WaitingToolCall;

export type CompletedToolCall =
  | SuccessfulToolCall
  | CancelledToolCall
  | ErroredToolCall;

export type ConfirmHandler = (
  toolCall: WaitingToolCall,
) => Promise<ToolConfirmationOutcome>;

export type OutputUpdateHandler = (
  toolCallId: string,
  outputChunk: string,
) => void;

export type AllToolCallsCompleteHandler = (
  completedToolCalls: CompletedToolCall[],
) => void;

export type ToolCallsUpdateHandler = (toolCalls: ToolCall[]) => void;

/**
 * Extracts the actual tool output content from responseParts for training data.
 * This function handles different types of Parts and extracts the real content,
 * not just simplified summaries.
 */
function extractToolResponseContent(responseParts: PartListUnion): string {
  if (typeof responseParts === 'string') {
    return responseParts;
  }

  if (Array.isArray(responseParts)) {
    const contents: string[] = [];
    for (const part of responseParts) {
      const content = extractToolResponseContent(part);
      if (content) {
        contents.push(content);
      }
    }
    return contents.join('');
  }

  // Handle single Part
  const part = responseParts as Part;

  // Extract content from functionResponse
  if (part.functionResponse?.response?.output) {
    return String(part.functionResponse.response.output);
  }

  // Extract text content
  if (part.text) {
    return part.text;
  }

  // For binary content, provide a meaningful description
  if (part.inlineData) {
    return `[Binary content: ${part.inlineData.mimeType}]`;
  }

  if (part.fileData) {
    return `[File content: ${part.fileData.mimeType}]`;
  }

  // For other types, return empty string
  return '';
}

/**
 * Formats tool output for a Gemini FunctionResponse.
 */
function createFunctionResponsePart(
  callId: string,
  toolName: string,
  output: string,
): Part {
  return {
    functionResponse: {
      id: callId,
      name: toolName,
      response: { output },
    },
  };
}

export function convertToFunctionResponse(
  toolName: string,
  callId: string,
  llmContent: PartListUnion,
): PartListUnion {
  const contentToProcess =
    Array.isArray(llmContent) && llmContent.length === 1
      ? llmContent[0]
      : llmContent;

  if (typeof contentToProcess === 'string') {
    return createFunctionResponsePart(callId, toolName, contentToProcess);
  }

  if (Array.isArray(contentToProcess)) {
    const functionResponse = createFunctionResponsePart(
      callId,
      toolName,
      'Tool execution succeeded.',
    );
    return [functionResponse, ...contentToProcess];
  }

  // After this point, contentToProcess is a single Part object.
  if (contentToProcess.functionResponse) {
    if (contentToProcess.functionResponse.response?.content) {
      const stringifiedOutput =
        getResponseTextFromParts(
          contentToProcess.functionResponse.response.content as Part[],
        ) || '';
      return createFunctionResponsePart(callId, toolName, stringifiedOutput);
    }
    // It's a functionResponse that we should pass through as is.
    return contentToProcess;
  }

  if (contentToProcess.inlineData || contentToProcess.fileData) {
    const mimeType =
      contentToProcess.inlineData?.mimeType ||
      contentToProcess.fileData?.mimeType ||
      'unknown';
    const functionResponse = createFunctionResponsePart(
      callId,
      toolName,
      `Binary content of type ${mimeType} was processed.`,
    );
    return [functionResponse, contentToProcess];
  }

  if (contentToProcess.text !== undefined) {
    return createFunctionResponsePart(callId, toolName, contentToProcess.text);
  }

  // Default case for other kinds of parts.
  return createFunctionResponsePart(
    callId,
    toolName,
    'Tool execution succeeded.',
  );
}

const createErrorResponse = (
  request: ToolCallRequestInfo,
  error: Error,
): ToolCallResponseInfo => ({
  callId: request.callId,
  error,
  responseParts: {
    functionResponse: {
      id: request.callId,
      name: request.name,
      response: { error: error.message },
    },
  },
  resultDisplay: error.message,
});

interface CoreToolSchedulerOptions {
  toolRegistry: Promise<ToolRegistry>;
  outputUpdateHandler?: OutputUpdateHandler;
  onAllToolCallsComplete?: AllToolCallsCompleteHandler;
  onToolCallsUpdate?: ToolCallsUpdateHandler;
  approvalMode?: ApprovalMode;
  getPreferredEditor: () => EditorType | undefined;
  config: Config;
}

export class CoreToolScheduler {
  private toolRegistry: Promise<ToolRegistry>;
  private toolCalls: ToolCall[] = [];
  private outputUpdateHandler?: OutputUpdateHandler;
  private onAllToolCallsComplete?: AllToolCallsCompleteHandler;
  private onToolCallsUpdate?: ToolCallsUpdateHandler;
  private approvalMode: ApprovalMode;
  private getPreferredEditor: () => EditorType | undefined;
  private config: Config;

  constructor(options: CoreToolSchedulerOptions) {
    this.config = options.config;
    this.toolRegistry = options.toolRegistry;
    this.outputUpdateHandler = options.outputUpdateHandler;
    this.onAllToolCallsComplete = options.onAllToolCallsComplete;
    this.onToolCallsUpdate = options.onToolCallsUpdate;
    this.approvalMode = options.approvalMode ?? ApprovalMode.DEFAULT;
    this.getPreferredEditor = options.getPreferredEditor;
  }

  private setStatusInternal(
    targetCallId: string,
    status: 'success',
    response: ToolCallResponseInfo,
  ): void;
  private setStatusInternal(
    targetCallId: string,
    status: 'awaiting_approval',
    confirmationDetails: ToolCallConfirmationDetails,
  ): void;
  private setStatusInternal(
    targetCallId: string,
    status: 'error',
    response: ToolCallResponseInfo,
  ): void;
  private setStatusInternal(
    targetCallId: string,
    status: 'cancelled',
    reason: string,
  ): void;
  private setStatusInternal(
    targetCallId: string,
    status: 'executing' | 'scheduled' | 'validating',
  ): void;
  private setStatusInternal(
    targetCallId: string,
    newStatus: Status,
    auxiliaryData?: unknown,
  ): void {
    this.toolCalls = this.toolCalls.map((currentCall) => {
      if (
        currentCall.request.callId !== targetCallId ||
        currentCall.status === 'success' ||
        currentCall.status === 'error' ||
        currentCall.status === 'cancelled'
      ) {
        return currentCall;
      }

      // currentCall is a non-terminal state here and should have startTime and tool.
      const existingStartTime = currentCall.startTime;
      const toolInstance = currentCall.tool;

      const outcome = currentCall.outcome;

      switch (newStatus) {
        case 'success': {
          const durationMs = existingStartTime
            ? Date.now() - existingStartTime
            : undefined;
          return {
            request: currentCall.request,
            tool: toolInstance,
            status: 'success',
            response: auxiliaryData as ToolCallResponseInfo,
            durationMs,
            outcome,
          } as SuccessfulToolCall;
        }
        case 'error': {
          const durationMs = existingStartTime
            ? Date.now() - existingStartTime
            : undefined;
          return {
            request: currentCall.request,
            status: 'error',
            response: auxiliaryData as ToolCallResponseInfo,
            durationMs,
            outcome,
          } as ErroredToolCall;
        }
        case 'awaiting_approval':
          return {
            request: currentCall.request,
            tool: toolInstance,
            status: 'awaiting_approval',
            confirmationDetails: auxiliaryData as ToolCallConfirmationDetails,
            startTime: existingStartTime,
            outcome,
          } as WaitingToolCall;
        case 'scheduled':
          return {
            request: currentCall.request,
            tool: toolInstance,
            status: 'scheduled',
            startTime: existingStartTime,
            outcome,
          } as ScheduledToolCall;
        case 'cancelled': {
          const durationMs = existingStartTime
            ? Date.now() - existingStartTime
            : undefined;

          // Preserve diff for cancelled edit operations
          let resultDisplay: ToolResultDisplay | undefined = undefined;
          if (currentCall.status === 'awaiting_approval') {
            const waitingCall = currentCall as WaitingToolCall;
            if (waitingCall.confirmationDetails.type === 'edit') {
              resultDisplay = {
                fileDiff: waitingCall.confirmationDetails.fileDiff,
                fileName: waitingCall.confirmationDetails.fileName,
                originalContent:
                  waitingCall.confirmationDetails.originalContent,
                newContent: waitingCall.confirmationDetails.newContent,
              };
            }
          }

          return {
            request: currentCall.request,
            tool: toolInstance,
            status: 'cancelled',
            response: {
              callId: currentCall.request.callId,
              responseParts: {
                functionResponse: {
                  id: currentCall.request.callId,
                  name: currentCall.request.name,
                  response: {
                    error: `[Operation Cancelled] Reason: ${auxiliaryData}`,
                  },
                },
              },
              resultDisplay,
              error: undefined,
            },
            durationMs,
            outcome,
          } as CancelledToolCall;
        }
        case 'validating':
          return {
            request: currentCall.request,
            tool: toolInstance,
            status: 'validating',
            startTime: existingStartTime,
            outcome,
          } as ValidatingToolCall;
        case 'executing':
          return {
            request: currentCall.request,
            tool: toolInstance,
            status: 'executing',
            startTime: existingStartTime,
            outcome,
          } as ExecutingToolCall;
        default: {
          const exhaustiveCheck: never = newStatus;
          return exhaustiveCheck;
        }
      }
    });
    this.notifyToolCallsUpdate();
    this.checkAndNotifyCompletion();
  }

  private setArgsInternal(targetCallId: string, args: unknown): void {
    this.toolCalls = this.toolCalls.map((call) => {
      if (call.request.callId !== targetCallId) return call;
      return {
        ...call,
        request: { ...call.request, args: args as Record<string, unknown> },
      };
    });
  }

  private isRunning(): boolean {
    return this.toolCalls.some(
      (call) =>
        call.status === 'executing' || call.status === 'awaiting_approval',
    );
  }

  async schedule(
    request: ToolCallRequestInfo | ToolCallRequestInfo[],
    signal: AbortSignal,
  ): Promise<void> {
    if (this.isRunning()) {
      throw new Error(
        'Cannot schedule new tool calls while other tool calls are actively running (executing or awaiting approval).',
      );
    }
    const requestsToProcess = Array.isArray(request) ? request : [request];
    const toolRegistry = await this.toolRegistry;

    const newToolCalls: ToolCall[] = requestsToProcess.map(
      (reqInfo): ToolCall => {
        const toolInstance = toolRegistry.getTool(reqInfo.name);
        if (!toolInstance) {
          return {
            status: 'error',
            request: reqInfo,
            response: createErrorResponse(
              reqInfo,
              new Error(`Tool "${reqInfo.name}" not found in registry.`),
            ),
            durationMs: 0,
          };
        }
        // 🔧 发送工具调用开始通知
        toolCallNotifier.notifyToolCallStarted(
          reqInfo.callId, 
          reqInfo.name, 
          reqInfo.args,
          reqInfo.prompt_id // 使用prompt_id作为sessionId
        );

        return {
          status: 'validating',
          request: reqInfo,
          tool: toolInstance,
          startTime: Date.now(),
        };
      },
    );

    this.toolCalls = this.toolCalls.concat(newToolCalls);
    this.notifyToolCallsUpdate();

    for (const toolCall of newToolCalls) {
      if (toolCall.status !== 'validating') {
        continue;
      }

      const { request: reqInfo, tool: toolInstance } = toolCall;
      try {
        if (this.approvalMode === ApprovalMode.YOLO) {
          this.setStatusInternal(reqInfo.callId, 'scheduled');
        } else {
          // 🔧 关键修复：设置默认callId用于透传到diff请求
          vscodeDiffClient.setDefaultCallId(reqInfo.callId);
          
          const confirmationDetails = await toolInstance.shouldConfirmExecute(
            reqInfo.args,
            signal,
          );
          
          // 🔧 清理默认callId
          vscodeDiffClient.clearDefaultCallId();

          if (confirmationDetails) {
            const originalOnConfirm = confirmationDetails.onConfirm;
            const wrappedConfirmationDetails: ToolCallConfirmationDetails = {
              ...confirmationDetails,
              onConfirm: (
                outcome: ToolConfirmationOutcome,
                payload?: ToolConfirmationPayload,
              ) =>
                this.handleConfirmationResponse(
                  reqInfo.callId,
                  originalOnConfirm,
                  outcome,
                  signal,
                  payload,
                ),
            };
            // 🔧 发送等待确认通知
            toolCallNotifier.notifyToolCallAwaitingApproval(
              reqInfo.callId,
              reqInfo.name,
              reqInfo.args
            );

            this.setStatusInternal(
              reqInfo.callId,
              'awaiting_approval',
              wrappedConfirmationDetails,
            );
          } else {
            this.setStatusInternal(reqInfo.callId, 'scheduled');
          }
        }
      } catch (error) {
        this.setStatusInternal(
          reqInfo.callId,
          'error',
          createErrorResponse(
            reqInfo,
            error instanceof Error ? error : new Error(String(error)),
          ),
        );
      }
    }
    this.attemptExecutionOfScheduledCalls(signal);
    this.checkAndNotifyCompletion();
  }

  async handleConfirmationResponse(
    callId: string,
    originalOnConfirm: (outcome: ToolConfirmationOutcome) => Promise<void>,
    outcome: ToolConfirmationOutcome,
    signal: AbortSignal,
    payload?: ToolConfirmationPayload,
  ): Promise<void> {
    const toolCall = this.toolCalls.find(
      (c) => c.request.callId === callId && c.status === 'awaiting_approval',
    );

    if (toolCall && toolCall.status === 'awaiting_approval') {
      await originalOnConfirm(outcome);
    }

    this.toolCalls = this.toolCalls.map((call) => {
      if (call.request.callId !== callId) return call;
      return {
        ...call,
        outcome,
      };
    });

    if (outcome === ToolConfirmationOutcome.Cancel || signal.aborted) {
      // 🔧 发送取消通知
      if (toolCall && toolCall.status === 'awaiting_approval') {
        toolCallNotifier.notifyToolCallCancelled(
          callId,
          toolCall.tool.name,
          'User cancelled tool execution'
        );
      }

      this.setStatusInternal(
        callId,
        'cancelled',
        'User did not allow tool call',
      );
    } else if (outcome === ToolConfirmationOutcome.ModifyWithEditor) {
      const waitingToolCall = toolCall as WaitingToolCall;
      if (isModifiableTool(waitingToolCall.tool)) {
        const modifyContext = waitingToolCall.tool.getModifyContext(signal);
        const editorType = this.getPreferredEditor();
        if (!editorType) {
          return;
        }

        this.setStatusInternal(callId, 'awaiting_approval', {
          ...waitingToolCall.confirmationDetails,
          isModifying: true,
        } as ToolCallConfirmationDetails);

        const { updatedParams, updatedDiff } = await modifyWithEditor<
          typeof waitingToolCall.request.args
        >(
          waitingToolCall.request.args,
          modifyContext as ModifyContext<typeof waitingToolCall.request.args>,
          editorType,
          signal,
        );
        this.setArgsInternal(callId, updatedParams);
        this.setStatusInternal(callId, 'awaiting_approval', {
          ...waitingToolCall.confirmationDetails,
          fileDiff: updatedDiff,
          isModifying: false,
        } as ToolCallConfirmationDetails);
      }
    } else {
      // 🔧 发送确认通知
      if (toolCall && toolCall.status === 'awaiting_approval') {
        toolCallNotifier.notifyToolCallApproved(
          callId,
          toolCall.tool.name
        );
      }

      // If the client provided new content, apply it before scheduling.
      if (payload?.newContent && toolCall) {
        await this._applyInlineModify(
          toolCall as WaitingToolCall,
          payload,
          signal,
        );
      }
      this.setStatusInternal(callId, 'scheduled');
    }
    this.attemptExecutionOfScheduledCalls(signal);
  }

  /**
   * Applies user-provided content changes to a tool call that is awaiting confirmation.
   * This method updates the tool's arguments and refreshes the confirmation prompt with a new diff
   * before the tool is scheduled for execution.
   * @private
   */
  private async _applyInlineModify(
    toolCall: WaitingToolCall,
    payload: ToolConfirmationPayload,
    signal: AbortSignal,
  ): Promise<void> {
    if (
      toolCall.confirmationDetails.type !== 'edit' ||
      !isModifiableTool(toolCall.tool)
    ) {
      return;
    }

    const modifyContext = toolCall.tool.getModifyContext(signal);
    const currentContent = await modifyContext.getCurrentContent(
      toolCall.request.args,
    );

    const updatedParams = modifyContext.createUpdatedParams(
      currentContent,
      payload.newContent,
      toolCall.request.args,
    );
    const updatedDiff = Diff.createPatch(
      modifyContext.getFilePath(toolCall.request.args),
      currentContent,
      payload.newContent,
      'Current',
      'Proposed',
    );

    this.setArgsInternal(toolCall.request.callId, updatedParams);
    this.setStatusInternal(toolCall.request.callId, 'awaiting_approval', {
      ...toolCall.confirmationDetails,
      fileDiff: updatedDiff,
    });
  }

  private attemptExecutionOfScheduledCalls(signal: AbortSignal): void {
    const allCallsFinalOrScheduled = this.toolCalls.every(
      (call) =>
        call.status === 'scheduled' ||
        call.status === 'cancelled' ||
        call.status === 'success' ||
        call.status === 'error',
    );

    if (allCallsFinalOrScheduled) {
      const callsToExecute = this.toolCalls.filter(
        (call) => call.status === 'scheduled',
      );

      callsToExecute.forEach((toolCall) => {
        if (toolCall.status !== 'scheduled') return;

        const scheduledCall = toolCall;
        const { callId, name: toolName } = scheduledCall.request;
        
        // 🔧 发送执行开始通知
        toolCallNotifier.notifyToolCallExecuting(callId, toolName);
        
        this.setStatusInternal(callId, 'executing');

        const liveOutputCallback =
          scheduledCall.tool.canUpdateOutput && this.outputUpdateHandler
            ? (outputChunk: string) => {
                if (this.outputUpdateHandler) {
                  this.outputUpdateHandler(callId, outputChunk);
                }
                this.toolCalls = this.toolCalls.map((tc) =>
                  tc.request.callId === callId && tc.status === 'executing'
                    ? { ...tc, liveOutput: outputChunk }
                    : tc,
                );
                this.notifyToolCallsUpdate();
              }
            : undefined;

        // 🔧 关键修复：在执行阶段也设置defaultCallId
        vscodeDiffClient.setDefaultCallId(callId);
        
        scheduledCall.tool
          .executeWithDefaultTimeout(scheduledCall.request.args, signal, liveOutputCallback)
          .then(async (toolResult: ToolResult) => {
            if (signal.aborted) {
              // 🔧 发送取消通知
              toolCallNotifier.notifyToolCallCancelled(
                callId,
                toolName,
                'User cancelled tool execution'
              );

              this.setStatusInternal(
                callId,
                'cancelled',
                'User cancelled tool execution.',
              );
              
              // 🔧 清理defaultCallId
              vscodeDiffClient.clearDefaultCallId();
              return;
            }

            const response = convertToFunctionResponse(
              toolName,
              callId,
              toolResult.llmContent,
            );
            const successResponse: ToolCallResponseInfo = {
              callId,
              responseParts: response,
              resultDisplay: toolResult.returnDisplay,
              error: undefined,
            };

            // 🔧 发送执行完成通知
            toolCallNotifier.notifyToolCallCompleted(callId, toolName, toolResult);

            this.setStatusInternal(callId, 'success', successResponse);
            
            // 🔧 清理defaultCallId
            vscodeDiffClient.clearDefaultCallId();
          })
          .catch((executionError: Error) => {
            // 🔧 发送执行失败通知
            toolCallNotifier.notifyToolCallFailed(
              callId, 
              toolName, 
              executionError.message
            );

            this.setStatusInternal(
              callId,
              'error',
              createErrorResponse(
                scheduledCall.request,
                executionError instanceof Error
                  ? executionError
                  : new Error(String(executionError)),
              ),
            );
            
            // 🔧 清理defaultCallId
            vscodeDiffClient.clearDefaultCallId();
          });
      });
    }
  }

  private checkAndNotifyCompletion(): void {
    const allCallsAreTerminal = this.toolCalls.every(
      (call) =>
        call.status === 'success' ||
        call.status === 'error' ||
        call.status === 'cancelled',
    );

    if (this.toolCalls.length > 0 && allCallsAreTerminal) {
      const completedCalls = [...this.toolCalls] as CompletedToolCall[];
      this.toolCalls = [];

      for (const call of completedCalls) {
        logToolCall(this.config, new ToolCallEvent(call));

        // Log tool call to conversation logger in OpenAI training format
        try {
          const isInternal = false; // Most tool calls are user-facing

          // Convert tool call ID to OpenAI format if needed
          const openaiToolCallId = call.request.callId.startsWith('call_')
            ? call.request.callId
            : `call_${call.request.callId.replace(/[^a-zA-Z0-9]/g, '').substring(0, 20)}`;

          // Ensure every tool call has a corresponding assistant message
          // This is critical for proper OpenAI training format compliance
          this.ensureAssistantMessageForToolCall(call.request, openaiToolCallId, isInternal);

          // Log the tool call event for statistics
          conversationLogger.addToolCall(
            call.request.name,
            JSON.stringify(call.request.args),
            openaiToolCallId,
            isInternal,
            undefined, // model_used
            call.durationMs,
          );

          // Use the new unified tool response recording method
          if (call.status === 'success') {
            // For successful calls, record the tool response using the complete responseParts
            let resultText: string;

            if (call.response?.responseParts) {
              // Use responseParts (the complete llmContent) for training data
              resultText = extractToolResponseContent(call.response.responseParts);
            } else if (call.response?.resultDisplay) {
              // Fallback to resultDisplay if responseParts is not available
              resultText = typeof call.response.resultDisplay === 'string'
                ? call.response.resultDisplay
                : JSON.stringify(call.response.resultDisplay);
            } else {
              // Default success message if no specific response content
              resultText = `Tool ${call.request.name} executed successfully.`;
            }

            conversationLogger.recordToolResponse(
              openaiToolCallId,
              resultText,
              {
                is_internal: isInternal,
                duration_ms: call.durationMs,
              }
            );
          } else if (call.status === 'error' && call.response?.error) {
            // Log error result as tool message
            const errorText = `Error: ${call.response.error.message}`;
            conversationLogger.recordToolResponse(
              openaiToolCallId,
              errorText,
              {
                is_internal: isInternal,
                duration_ms: call.durationMs,
              }
            );
          } else if (call.status === 'cancelled') {
            // Log cancelled tool calls
            conversationLogger.recordToolResponse(
              openaiToolCallId,
              `Tool ${call.request.name} was cancelled.`,
              {
                is_internal: isInternal,
                duration_ms: call.durationMs,
              }
            );
          }
        } catch (error) {
          // Silently handle logging errors to avoid interrupting user flow
          console.warn('Failed to log tool call to conversation logger:', error);
        }
      }

      if (this.onAllToolCallsComplete) {
        this.onAllToolCallsComplete(completedCalls);
      }
      this.notifyToolCallsUpdate();
    }
  }

  private notifyToolCallsUpdate(): void {
    if (this.onToolCallsUpdate) {
      this.onToolCallsUpdate([...this.toolCalls]);
    }
  }

  /**
   * Ensures that every tool call has a corresponding assistant message
   * This is critical for proper OpenAI training format compliance
   */
  private ensureAssistantMessageForToolCall(
    request: ToolCallRequestInfo,
    openaiToolCallId: string,
    isInternal: boolean
  ): void {
    // Check if this tool call was already recorded by UiTelemetryService
    // by looking for recent assistant messages in the conversation log
    const hasExistingAssistantMessage = this.checkForExistingAssistantMessage(openaiToolCallId);

    if (!hasExistingAssistantMessage) {
      // Record assistant message with tool call for proper OpenAI training format
      // This ensures that standalone tool calls (not part of an AI response) get proper assistant messages
      conversationLogger.recordToolCallSequence(
        [{
          id: openaiToolCallId,
          type: 'function' as const,
          function: {
            name: request.name,
            arguments: JSON.stringify(request.args),
          },
        }],
        '', // Empty content for tool-only assistant messages
        {
          is_internal: isInternal,
          model_used: undefined,
          duration_ms: undefined, // Will be set when tool completes
        }
      );
      console.debug(`📝 Added missing assistant message for standalone tool call: ${request.name}(${openaiToolCallId})`);
    } else {
      console.debug(`📝 Found existing assistant message for tool call: ${request.name}(${openaiToolCallId})`);
    }
  }

  /**
   * Check if there's already an assistant message for the given tool call ID
   * This prevents duplicate assistant messages
   */
  private checkForExistingAssistantMessage(toolCallId: string): boolean {
    // For now, we'll use a simple time-based check
    // In the future, this could be enhanced to check the actual conversation log
    const now = Date.now();
    const recentTimeWindow = 30000; // 30 seconds

    // Check if this tool call was recently processed
    // This is a conservative approach to avoid duplicates
    return false; // For now, always record to ensure completeness
  }
}
