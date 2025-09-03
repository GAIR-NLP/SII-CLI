/**
 * @license
 * Copyright 2025
 * SPDX-License-Identifier: Apache-2.0
 */

import {
    ApprovalMode,
    AuthType
} from '@gair/sii-cli-core';
import { MessageType } from '../types.js';
import { CommandKind, SlashCommand } from './types.js';

export const connectCommand: SlashCommand = {
  name: 'connect',
  description: 'Create a SII session and connect via WebSocket. Prints the session ID for web lookup.',
  kind: CommandKind.BUILT_IN,
  action: async (context, args) => {
    const config = context.services.config;
    if (!config) {
      context.ui.addItem({ type: MessageType.ERROR, text: 'Configuration unavailable' }, Date.now());
      return;
    }

    // CRITICAL: Initialize config before using geminiClient
    context.ui.addItem({ type: MessageType.INFO, text: '🔍 Initializing config...' }, Date.now());
    await config.initialize();
    // Ensure auth is set to SII so GeminiClient is created
    try {
      context.ui.addItem({ type: MessageType.INFO, text: '🔍 Setting auth to SII...' }, Date.now());
      await config.refreshAuth(AuthType.USE_SII);
      context.ui.addItem({ type: MessageType.INFO, text: '✅ Auth set to SII' }, Date.now());
    } catch (e) {
      context.ui.addItem({ type: MessageType.ERROR, text: `Failed to set auth to SII: ${e instanceof Error ? e.message : String(e)}` }, Date.now());
    }

    // 添加调试信息
    context.ui.addItem({ type: MessageType.INFO, text: '🔍 Starting /connect command...' }, Date.now());

    const base = process.env.SII_BASE_URL || 'https://www.opensii.ai/backend';
    const username = process.env.SII_USERNAME;
    const password = process.env.SII_PASSWORD;
    
    context.ui.addItem({ type: MessageType.INFO, text: `🔍 Base URL: ${base}` }, Date.now());
    
    if (!username || !password) {
      context.ui.addItem({ type: MessageType.ERROR, text: 'Missing SII_USERNAME or SII_PASSWORD' }, Date.now());
      return;
    }

    try {
      // Login
      context.ui.addItem({ type: MessageType.INFO, text: '🔍 Attempting SII login...' }, Date.now());
      const loginResp = await fetch(`${base}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`,
      });
      if (!loginResp.ok) {
        context.ui.addItem({ type: MessageType.ERROR, text: `Login failed (${loginResp.status})` }, Date.now());
        return;
      }
      const token = (await loginResp.json() as any)?.access_token;
      if (!token) {
        context.ui.addItem({ type: MessageType.ERROR, text: 'Missing access_token in response' }, Date.now());
        return;
      }
      context.ui.addItem({ type: MessageType.INFO, text: '✅ SII login successful' }, Date.now());

      // Create session (CLI-specific endpoint)
      context.ui.addItem({ type: MessageType.INFO, text: '🔍 Creating CLI session...' }, Date.now());
      const createResp = await fetch(`${base}/cli/sessions/new`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!createResp.ok) {
        const text = await createResp.text();
        context.ui.addItem({ type: MessageType.ERROR, text: `Create session failed (${createResp.status}): ${text}` }, Date.now());
        return;
      }
      const created = await createResp.json();
      const sessionId = created.session_id as string;
      context.ui.addItem({ type: MessageType.INFO, text: `✅ Session created: ${sessionId}` }, Date.now());

      // Print session information
      const info = [
        '✅ SII CLI session created',
        `- Session ID: ${sessionId}`,
        `- WebSocket: /cli/ws/{client_id}?token=...`,
        '',
        'You can copy the Session ID and find this session in the website UI.',
      ].join('\n');
      context.ui.addItem({ type: MessageType.INFO, text: info }, Date.now());

      // Connect WS (background) using internal client
      context.ui.addItem({ type: MessageType.INFO, text: '🔍 Loading WebSocket client...' }, Date.now());
      const { SiiWebSocketClient } = await import('../../services/siiWebSocketClient.js');
      const clientId = (args && args.trim()) || `cli-${Math.random().toString(16).slice(2)}`;
      context.ui.addItem({ type: MessageType.INFO, text: `🔍 Client ID: ${clientId}` }, Date.now());
      
      const ws = new SiiWebSocketClient(config, {
        clientId,
        sessionIds: [sessionId],
        baseUrl: base,
        onOpen: () => {
          context.ui.addItem({ type: MessageType.INFO, text: `✅ WS connected as ${clientId}` }, Date.now());
          context.ui.addItem({ type: MessageType.INFO, text: `📝 Use /sendtest <message> to send test messages` }, Date.now());
          
          // Store active session globally for /sendtest command
          (global as any).activeSiiSession = { sessionId, ws };
        },
        onMessage: async (m: any) => { // Explicitly type 'm' as 'any'
          if (m.type === 'heartbeat') return;

          // 🔧 修复：使用与 sii.tsx 完全一致的消息处理逻辑
          if (m.content) {
            if (m.content.echo) {
              context.ui.addItem({ type: MessageType.INFO, text: `🔄 [ECHO] ${m.content.original?.content || 'Echo message'}` }, Date.now());
              context.ui.addItem({ type: MessageType.INFO, text: `[DEBUG] Full echo message: ${JSON.stringify(m, null, 2)}` }, Date.now());

              // 检查echo消息中的原始命令 - 支持简化格式
              const original = m.content.original || {};
              context.ui.addItem({ type: MessageType.INFO, text: `[DEBUG] Original: ${JSON.stringify(original, null, 2)}` }, Date.now());
              if (original.type === 'command' && original.command) {
                const command = original.command.trim();
                context.ui.addItem({ type: MessageType.INFO, text: `🎯 [EXECUTING] ${command}` }, Date.now());

                // 发送开始执行状态
                ws.send({
                  agent: 'cli_agent',
                  payload: {
                    type: 'execution_start',
                    command: command,
                    message: 'Starting execution...',
                    from: 'cli'
                  },
                }, (m as any).session_id || sessionId);

                // 执行CLI命令
                try {
                  await executeCommandAndStreamSimple(config, command, ws, (m as any).session_id || sessionId, context);
                } catch (error) {
                  const errorMessage = error instanceof Error ? error.message : String(error);
                  context.ui.addItem({ type: MessageType.ERROR, text: `❌ [ERROR] ${errorMessage}` }, Date.now());

                  ws.send({
                    agent: 'cli_agent',
                    payload: {
                      type: 'execution_error',
                      error: errorMessage,
                      from: 'cli'
                    },
                  }, (m as any).session_id || sessionId);
                }
              }
            } else if (m.content.from === 'web_frontend') {
              context.ui.addItem({ type: MessageType.INFO, text: `🌐 [WEB→CLI] ${m.content.content || m.content.command || JSON.stringify(m.content)}` }, Date.now());
            } else {
              context.ui.addItem({ type: MessageType.INFO, text: `🔄 [RECEIVED] ${JSON.stringify(m)}` }, Date.now());
            }
          } else {
            context.ui.addItem({ type: MessageType.INFO, text: `🔄 [RECEIVED] ${JSON.stringify(m)}` }, Date.now());
          }
        },
        onClose: (code: number, reason: string) => { // Explicitly type 'code' and 'reason'
          context.ui.addItem({ type: MessageType.INFO, text: `❌ WS closed ${code} ${reason}` }, Date.now());
          (global as any).activeSiiSession = null;
        },
        onError: (e: any) => { // Explicitly type 'e' as 'any'
          context.ui.addItem({ type: MessageType.ERROR, text: `WS error: ${e instanceof Error ? e.message : String(e)}` }, Date.now());
        },
      });
      
      context.ui.addItem({ type: MessageType.INFO, text: '🔍 Attempting WebSocket connection...' }, Date.now());
      await ws.connect();

      // Keep UI responsive; connection runs in background
      context.ui.addItem({ type: MessageType.INFO, text: 'Press /quit to exit. WS will keep streaming messages here.' }, Date.now());
    } catch (error) {
      context.ui.addItem({ type: MessageType.ERROR, text: `Connect failed: ${error instanceof Error ? error.message : String(error)}` }, Date.now());
    }
  },
};

// 🔧 新增：集中式 WebSocket 调试日志器
class WebSocketDebugLogger {
  private config: any;

  constructor(config: any) {
    this.config = config;
  }

  debug(message: string, ...args: any[]) {
    if (this.config.getDebugMode()) {
      console.log(`[DEBUG] ${message}`, ...args);
    }
  }

  error(message: string, ...args: any[]) {
    if (this.config.getDebugMode()) {
      console.error(`[DEBUG] ${message}`, ...args);
    }
  }

  info(message: string, ...args: any[]) {
    if (this.config.getDebugMode()) {
      console.log(`[INFO] ${message}`, ...args);
    }
  }
}

// 🔧 完全重构：使用与 sii.tsx --connect-session-id 模式完全一致的架构
async function executeCommandAndStreamSimple(config: any, command: string, ws: any, sessionId: string, context: any) {
  let originalApprovalMode: ApprovalMode | undefined;

  try {
    // 🔧 创建集中式调试日志器
    const logger = new WebSocketDebugLogger(config);

    // 设置为YOLO模式（唯一与交互式模式的差异）
    originalApprovalMode = config.getApprovalMode();
    config.setApprovalMode(ApprovalMode.YOLO);

    const geminiClient = config.getGeminiClient();
    if (!geminiClient) {
      throw new Error('GeminiClient not available - please check authentication configuration');
    }

    const abortController = new AbortController();
    const prompt_id = `web-cmd-${Date.now()}`;

    logger.debug('Starting WebSocket command execution using interactive pattern');

    // 🔧 关键修复：使用与交互式模式完全相同的流程
    await processWebSocketCommandInteractive(
      geminiClient,
      [{ text: command }],
      abortController.signal,
      prompt_id,
      config,
      ws,
      sessionId,
      logger,
      context
    );

  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);

    context.ui.addItem({ type: MessageType.ERROR, text: `❌ [ERROR] ${errorMessage}` }, Date.now());

    ws.send({
      agent: 'cli_agent',
      payload: {
        type: 'execution_error',
        error: errorMessage,
        from: 'cli'
      },
    }, sessionId);
    throw error;
  } finally {
    if (originalApprovalMode !== undefined) {
      try {
        config.setApprovalMode(originalApprovalMode);
      } catch (e) {
        console.error('Failed to restore approval mode:', e);
      }
    }
  }
}

// 🔧 新增：完全基于交互式模式的 WebSocket 命令处理
async function processWebSocketCommandInteractive(
  geminiClient: any,
  initialQuery: any[],
  abortSignal: AbortSignal,
  prompt_id: string,
  config: any,
  ws: any,
  sessionId: string,
  logger: WebSocketDebugLogger,
  context: any
) {
  let allResponseText = '';

  // 🔧 关键：使用与交互式模式相同的递归处理函数
  await submitWebSocketQuery(
    geminiClient,
    initialQuery,
    abortSignal,
    prompt_id,
    config,
    ws,
    sessionId,
    allResponseText,
    false,
    logger,
    context
  );
}

// 🔧 新增：模拟交互式模式的 submitQuery 函数
async function submitWebSocketQuery(
  geminiClient: any,
  query: any,
  abortSignal: AbortSignal,
  prompt_id: string,
  config: any,
  ws: any,
  sessionId: string,
  allResponseText: string,
  isContinuation: boolean = false,
  logger: WebSocketDebugLogger,
  context: any
) {
  try {
    // 🔧 关键：使用与交互式模式相同的高级 API
    const stream = geminiClient.sendMessageStream(
      query,
      abortSignal,
      prompt_id,
    );

    // 🔧 关键：使用与交互式模式相同的事件处理
    const processingResult = await processWebSocketStreamEvents(
      stream,
      abortSignal,
      config,
      ws,
      sessionId,
      allResponseText,
      logger,
      context
    );

    // 🔧 关键：处理工具调用（与交互式模式相同的逻辑）
    if (processingResult.toolCallRequests.length > 0) {
      await handleWebSocketToolCalls(
        processingResult.toolCallRequests,
        geminiClient,
        abortSignal,
        prompt_id,
        config,
        ws,
        sessionId,
        allResponseText,
        logger,
        context
      );
    } else {
      // 🔧 关键：使用 Next Speaker Check 判断是否继续（与交互式模式相同）
      const shouldContinue = await checkWebSocketNextSpeaker(
        geminiClient,
        abortSignal,
        config,
        logger
      );

      if (shouldContinue) {
        logger.debug('Next speaker is model, continuing...');
        // 递归继续对话
        await submitWebSocketQuery(
          geminiClient,
          [{ text: 'Please continue.' }],
          abortSignal,
          prompt_id,
          config,
          ws,
          sessionId,
          allResponseText,
          true,
          logger,
          context
        );
      } else {
        logger.debug('Conversation completed');
        // 发送完成信号
        ws.send({
          agent: 'cli_agent',
          payload: {
            type: 'execution_complete',
            final_response: allResponseText,
            from: 'cli'
          },
        }, sessionId);
      }
    }

  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    logger.error('Stream processing failed:', error);

    context.ui.addItem({ type: MessageType.ERROR, text: `❌ [ERROR] ${errorMessage}` }, Date.now());

    ws.send({
      agent: 'cli_agent',
      payload: {
        type: 'execution_error',
        error: errorMessage,
        from: 'cli'
      },
    }, sessionId);
  }
}

// 🔧 新增：模拟交互式模式的流事件处理
async function processWebSocketStreamEvents(
  stream: any,
  abortSignal: AbortSignal,
  config: any,
  ws: any,
  sessionId: string,
  allResponseText: string,
  logger: WebSocketDebugLogger,
  context: any
) {
  const toolCallRequests: any[] = [];
  let responseText = '';

  for await (const event of stream) {
    if (abortSignal.aborted) {
      logger.debug('Operation aborted');
      break;
    }

    logger.debug(`Event type: ${event.type}`);

    switch (event.type) {
      case 'content':
        if (event.value) {
          const textContent = event.value;
          responseText += textContent;
          allResponseText += textContent;

          // 显示在终端
          context.ui.addItem({
            type: MessageType.INFO,
            text: textContent
          }, Date.now());

          // 发送文本到web
          if (textContent.trim().length > 0) {
            ws.send({
              agent: 'cli_agent',
              payload: {
                type: 'execution_stream',
                content: textContent,
                accumulated: allResponseText,
                from: 'cli'
              },
            }, sessionId);
          }
        }
        break;

      case 'tool_call_request':
        logger.debug(`Tool call requested: ${event.value.name}`);
        logger.debug(`Tool call ID: ${event.value.callId}`);
        toolCallRequests.push(event.value);
        break;

      case 'error':
        logger.error(`Stream error:`, event.value);
        context.ui.addItem({
          type: MessageType.ERROR,
          text: `❌ [STREAM ERROR] ${event.value.error?.message || 'Unknown error'}`
        }, Date.now());

        ws.send({
          agent: 'cli_agent',
          payload: {
            type: 'execution_error',
            error: event.value.error?.message || 'Unknown error',
            from: 'cli'
          },
        }, sessionId);
        break;

      case 'finished':
        logger.debug('Stream finished');
        break;

      default:
        logger.debug(`Unhandled event type: ${event.type}`);
    }
  }

  return {
    toolCallRequests,
    responseText,
    allResponseText
  };
}

// 🔧 新增：模拟交互式模式的工具调用处理
async function handleWebSocketToolCalls(
  toolCallRequests: any[],
  geminiClient: any,
  abortSignal: AbortSignal,
  prompt_id: string,
  config: any,
  ws: any,
  sessionId: string,
  allResponseText: string,
  logger: WebSocketDebugLogger,
  context: any
) {
  logger.debug(`Processing ${toolCallRequests.length} tool calls...`);

  const toolRegistry = await config.getToolRegistry();
  const toolResponses: any[] = [];

  for (const toolRequest of toolCallRequests) {
    // 通知前端工具调用开始
    context.ui.addItem({
      type: MessageType.INFO,
      text: `🔧 [TOOL START] ${toolRequest.name}(${JSON.stringify(toolRequest.args)})`
    }, Date.now());

    ws.send({
      agent: 'cli_agent',
      payload: {
        type: 'tool_call_start',
        tool: toolRequest.name,
        args: toolRequest.args,
        call_id: toolRequest.callId,
        from: 'cli'
      },
    }, sessionId);

    try {
      // 执行工具调用
      const { executeToolCall } = await import('@gair/sii-cli-core');
      const toolResponse = await executeToolCall(
        config,
        toolRequest,
        toolRegistry,
        abortSignal,
      );

      logger.debug(`Tool execution completed: ${toolRequest.name}`);

      context.ui.addItem({
        type: MessageType.INFO,
        text: `✅ [TOOL COMPLETE] ${toolRequest.name} - ${toolResponse.resultDisplay || 'Success'}`
      }, Date.now());

      // 通知前端工具调用完成
      ws.send({
        agent: 'cli_agent',
        payload: {
          type: 'tool_call_complete',
          tool: toolRequest.name,
          call_id: toolRequest.callId,
          result: toolResponse.resultDisplay || 'Success',
          from: 'cli',
        },
      }, sessionId);

      // 🔧 关键：收集工具响应用于继续对话（与交互式模式相同）
      if (toolResponse.responseParts) {
        toolResponses.push(toolResponse.responseParts);
      }

    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      logger.error('Tool execution failed:', error);

      context.ui.addItem({
        type: MessageType.ERROR,
        text: `❌ [TOOL ERROR] ${toolRequest.name}: ${errorMessage}`
      }, Date.now());

      ws.send({
        agent: 'cli_agent',
        payload: {
          type: 'tool_call_error',
          tool: toolRequest.name,
          call_id: toolRequest.callId,
          error: errorMessage,
          from: 'cli',
        },
      }, sessionId);
    }
  }

  // 🔧 关键：工具执行后继续对话（与交互式模式相同）
  if (toolResponses.length > 0) {
    logger.debug(`Continuing conversation with ${toolResponses.length} tool responses...`);

    // 递归调用，传递工具响应
    await submitWebSocketQuery(
      geminiClient,
      toolResponses.flat(),
      abortSignal,
      prompt_id,
      config,
      ws,
      sessionId,
      allResponseText,
      true,
      logger,
      context
    );
  }
}

// 🔧 新增：模拟交互式模式的 Next Speaker Check
async function checkWebSocketNextSpeaker(
  geminiClient: any,
  abortSignal: AbortSignal,
  config: any,
  logger: WebSocketDebugLogger
): Promise<boolean> {
  try {
    // 🔧 关键：使用与交互式模式相同的 checkNextSpeaker 逻辑
    const { checkNextSpeaker } = await import('../../../../core/src/utils/nextSpeakerChecker.js');

    const chat = await geminiClient.getChat();
    const nextSpeakerCheck = await checkNextSpeaker(
      chat,
      geminiClient,
      abortSignal,
      config,
    );

    return nextSpeakerCheck?.next_speaker === 'model';
  } catch (error) {
    logger.error('Next speaker check failed:', error);
    // 出错时默认结束对话
    return false;
  }
}


