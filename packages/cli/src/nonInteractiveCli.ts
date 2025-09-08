/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  Config,
  ToolCallRequestInfo,
  ToolRegistry,
  executeToolCall,
  isTelemetrySdkInitialized,
  shutdownTelemetry,
} from '@gair/sii-cli-core';
import {
  Content,
  FunctionCall,
  GenerateContentResponse,
  Part,
} from '@google/genai';

import { parseAndFormatApiError } from './ui/utils/errorParsing.js';

function getResponseText(response: GenerateContentResponse): string | null {
  if (response.candidates && response.candidates.length > 0) {
    const candidate = response.candidates[0];
    if (
      candidate.content &&
      candidate.content.parts &&
      candidate.content.parts.length > 0
    ) {
      // We are running in headless mode so we don't need to return thoughts to STDOUT.
      const thoughtPart = candidate.content.parts[0];
      if (thoughtPart?.thought) {
        return null;
      }
      return candidate.content.parts
        .filter((part) => part.text)
        .map((part) => part.text)
        .join('');
    }
  }
  return null;
}

export async function runNonInteractive(
  config: Config,
  input: string,
  prompt_id: string,
  externalLogger?: any
): Promise<void> {
  await config.initialize();
  // Handle EPIPE errors when the output is piped to a command that closes early.
  process.stdout.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EPIPE') {
      // Exit gracefully if the pipe is closed.
      process.exit(0);
    }
  });

  const geminiClient = config.getGeminiClient();
  const toolRegistry: ToolRegistry = await config.getToolRegistry();

  const chat = geminiClient.getChat();
  const abortController = new AbortController();
  let currentMessages: Content[] = [{ role: 'user', parts: [{ text: input }] }];
  let turnCount = 0;
  let lastLoggedAssistantContent = ''; // 防止重复记录相同内容
  
  // 为非交互式执行添加独特的session标识符和来源标记
  const noninteractiveSessionId = `noninteractive-${Date.now()}-${Math.random().toString(36).substring(2)}`;

  // 注意：用户输入已经在更高层记录，这里不重复记录以避免轨迹污染
  try {
    while (true) {
      turnCount++;
      if (
        config.getMaxSessionTurns() > 0 &&
        turnCount > config.getMaxSessionTurns()
      ) {
        console.error(
          '\n Reached max session turns for this session. Increase the number of turns by specifying maxSessionTurns in settings.json.',
        );
        return;
      }
      const functionCalls: FunctionCall[] = [];



      const responseStream = await chat.sendMessageStream(
        {
          message: currentMessages[0]?.parts || [], // Ensure parts are always provided
          config: {
            abortSignal: abortController.signal,
            tools: [
              { functionDeclarations: toolRegistry.getFunctionDeclarations() },
            ],
          },
        },
        prompt_id,
      );

      let assistantResponseText = '';
      for await (const resp of responseStream) {
        if (abortController.signal.aborted) {
          console.error('Operation cancelled.');
          return;
        }
        const textPart = getResponseText(resp);
        if (textPart) {
          assistantResponseText += textPart;
          process.stdout.write(textPart);
        }
        if (resp.functionCalls) {
          functionCalls.push(...resp.functionCalls);
        }
      }

      // 记录助手响应（智能重复检测但保持数据完整性）
      if (externalLogger && (assistantResponseText.trim() || functionCalls.length > 0)) {
        // 生成内容hash用于重复检测
        const contentHash = require('crypto')
          .createHash('sha256')
          .update(`${assistantResponseText.trim()}|${functionCalls.map(fc => `${fc.name}:${JSON.stringify(fc.args || {})}`).join('|')}`)
          .digest('hex')
          .substring(0, 12);
        
        // 检查是否是连续重复
        const isConsecutiveDuplicate = lastLoggedAssistantContent === contentHash;
        
        const toolCalls = functionCalls.length > 0 ? functionCalls.map(fc => ({
          id: fc.id ?? `${fc.name}-${Date.now()}`,
          type: 'function' as const,
          function: {
            name: fc.name,
            arguments: JSON.stringify(fc.args || {})
          }
        })) : undefined;

        // 记录助手响应（即使重复也记录，但添加标记）
        externalLogger.addMessage('assistant', assistantResponseText.trim() || null, {
          tool_calls: toolCalls,
          is_internal: false,
          metadata: {
            prompt_id,
            turn: turnCount,
            type: 'noninteractive_response',
            source: 'runNonInteractive',
            session_id: noninteractiveSessionId,
            content_hash: contentHash,
            is_consecutive_duplicate: isConsecutiveDuplicate,
            has_text: !!assistantResponseText.trim(),
            has_tool_calls: functionCalls.length > 0,
            timestamp: new Date().toISOString()
          }
        });

        // 如果是重复内容，记录警告
        if (isConsecutiveDuplicate) {
          console.warn(`⚠️  [runNonInteractive] Consecutive duplicate assistant message detected (hash: ${contentHash})`);
        }

        // 更新最后记录的内容hash
        lastLoggedAssistantContent = contentHash;


      }

      if (functionCalls.length > 0) {
        const toolResponseParts: Part[] = [];

        for (const fc of functionCalls) {
          const callId = fc.id ?? `${fc.name}-${Date.now()}`;
          const requestInfo: ToolCallRequestInfo = {
            callId,
            name: fc.name as string,
            args: (fc.args ?? {}) as Record<string, unknown>,
            isClientInitiated: false,
            prompt_id,
          };

          const toolResponse = await executeToolCall(
            config,
            requestInfo,
            toolRegistry,
            abortController.signal,
          );

          // 记录工具响应（含来源标记）
          if (externalLogger) {
            const responseContent = toolResponse.error 
              ? JSON.stringify({ error: toolResponse.error.message, resultDisplay: toolResponse.resultDisplay })
              : (toolResponse.resultDisplay || JSON.stringify(toolResponse.responseParts));
              
            externalLogger.addMessage('tool', responseContent, {
              tool_call_id: callId,
              is_internal: false,
              metadata: {
                tool_name: fc.name,
                prompt_id,
                turn: turnCount,
                type: 'noninteractive_tool_response',
                source: 'runNonInteractive',
                session_id: noninteractiveSessionId,
                has_error: !!toolResponse.error,
                timestamp: new Date().toISOString()
              }
            });
          }

          if (toolResponse.error) {
            const isToolNotFound = toolResponse.error.message.includes(
              'not found in registry',
            );
            console.error(
              `Error executing tool ${fc.name}: ${toolResponse.resultDisplay || toolResponse.error.message}`,
            );

            // 先记录错误事件，再抛出异常让上层捕获并记录turn_error
            if (!isToolNotFound) {
              if (externalLogger) {
                try {
                  externalLogger.logError(
                    'tool_error',
                    toolResponse.resultDisplay || toolResponse.error.message,
                    {
                      tool_name: fc.name,
                      prompt_id,
                      turn: turnCount,
                      source: 'runNonInteractive'
                    }
                  );
                } catch {}
              }
              throw new Error(`Tool ${fc.name} failed: ${toolResponse.error.message}`);
            }
          }

          if (toolResponse.responseParts) {
            const parts = Array.isArray(toolResponse.responseParts)
              ? toolResponse.responseParts
              : [toolResponse.responseParts];
            for (const part of parts) {
              if (typeof part === 'string') {
                toolResponseParts.push({ text: part });
              } else if (part) {
                toolResponseParts.push(part);
              }
            }
          }
        }
        currentMessages = [{ role: 'user', parts: toolResponseParts }];
      } else {
        process.stdout.write('\n'); // Ensure a final newline
        return;
      }
    }
  } catch (error) {
    console.error(
      parseAndFormatApiError(
        error,
        config.getContentGeneratorConfig()?.authType,
      ),
    );
    process.exit(1);
  } finally {
    if (isTelemetrySdkInitialized()) {
      await shutdownTelemetry();
    }
  }
}
