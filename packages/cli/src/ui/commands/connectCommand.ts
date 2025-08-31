/**
 * @license
 * Copyright 2025
 * SPDX-License-Identifier: Apache-2.0
 */

import { 
  ApprovalMode,
  AuthType,
  executeToolCall,
  ToolCallRequestInfo,
} from '@gair/sii-cli-core';
import { Content, FunctionCall, Part } from '@google/genai';
import { MessageType } from '../types.js';
import { CommandKind, SlashCommand } from './types.js';

export const connectCommand: SlashCommand = {
  name: 'connect',
  description: 'Create a DAIR session and connect via WebSocket. Prints the session ID for web lookup.',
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
    // Ensure auth is set to DAIR so GeminiClient is created
    try {
      context.ui.addItem({ type: MessageType.INFO, text: '🔍 Setting auth to DAIR...' }, Date.now());
      await config.refreshAuth(AuthType.USE_DAIR);
      context.ui.addItem({ type: MessageType.INFO, text: '✅ Auth set to DAIR' }, Date.now());
    } catch (e) {
      context.ui.addItem({ type: MessageType.ERROR, text: `Failed to set auth to DAIR: ${e instanceof Error ? e.message : String(e)}` }, Date.now());
    }

    // 添加调试信息
    context.ui.addItem({ type: MessageType.INFO, text: '🔍 Starting /connect command...' }, Date.now());

    const base = process.env.SII_DAIR_BASE_URL || 'https://hk.opensii.ai/backend';
    const username = process.env.SII_DAIR_USERNAME;
    const password = process.env.SII_DAIR_PASSWORD;
    
    context.ui.addItem({ type: MessageType.INFO, text: `🔍 Base URL: ${base}` }, Date.now());
    
    if (!username || !password) {
      context.ui.addItem({ type: MessageType.ERROR, text: 'Missing SII_DAIR_USERNAME or SII_DAIR_PASSWORD' }, Date.now());
      return;
    }

    try {
      // Login
      context.ui.addItem({ type: MessageType.INFO, text: '🔍 Attempting DAIR login...' }, Date.now());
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
      context.ui.addItem({ type: MessageType.INFO, text: '✅ DAIR login successful' }, Date.now());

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
        '✅ DAIR CLI session created',
        `- Session ID: ${sessionId}`,
        `- WebSocket: /cli/ws/{client_id}?token=...`,
        '',
        'You can copy the Session ID and find this session in the website UI.',
      ].join('\n');
      context.ui.addItem({ type: MessageType.INFO, text: info }, Date.now());

      // Connect WS (background) using internal client
      context.ui.addItem({ type: MessageType.INFO, text: '🔍 Loading WebSocket client...' }, Date.now());
      const { DairWebSocketClient } = await import('../../services/dairWebSocketClient.js');
      const clientId = (args && args.trim()) || `cli-${Math.random().toString(16).slice(2)}`;
      context.ui.addItem({ type: MessageType.INFO, text: `🔍 Client ID: ${clientId}` }, Date.now());
      
      const ws = new DairWebSocketClient(config, {
        clientId,
        sessionIds: [sessionId],
        baseUrl: base,
        onOpen: () => {
          context.ui.addItem({ type: MessageType.INFO, text: `✅ WS connected as ${clientId}` }, Date.now());
          context.ui.addItem({ type: MessageType.INFO, text: `📝 Use /sendtest <message> to send test messages` }, Date.now());
          
          // Store active session globally for /sendtest command
          (global as any).activeDairSession = { sessionId, ws };
        },
        onMessage: (m: any) => { // Explicitly type 'm' as 'any'
          if (m.type === 'heartbeat') return;

          // 简化：直接打印收到的消息到终端
          context.ui.addItem({ type: MessageType.INFO, text: `📨 [RECEIVED] ${JSON.stringify(m, null, 2)}` }, Date.now());

          // 检查是否是用户指令 - 处理来自web的命令
          try {
            // 支持多种消息结构
            const content = (m && (m as any).content) || {};
            const original = content.original || {};
            
            // 检查是否是命令指令 - 从content.original中查找命令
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
              (async () => {
                try {
                  await executeCommandAndStream(config, command, ws, (m as any).session_id || sessionId, context);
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
              })();
            }
            // 兼容旧的文本消息格式
            else {
              const maybeText =
                (typeof content === 'string' && content) ||
                content.text ||
                content.content ||
                content.message ||
                original.content ||
                '';
              const isInstruction = typeof maybeText === 'string' && maybeText.trim().length > 0;

              if (isInstruction && !content.echo) { // 忽略echo消息
                context.ui.addItem({ type: MessageType.INFO, text: `💬 [MESSAGE] ${maybeText}` }, Date.now());
                
                ws.send({
                  agent: 'cli_agent',
                  payload: { 
                    type: 'message_received', 
                    content: `CLI received: "${maybeText}"`,
                    from: 'cli' 
                  },
                }, (m as any).session_id || sessionId);
              }
            }
          } catch (_e) {
            // ignore parsing errors
          }
        },
        onClose: (code: number, reason: string) => { // Explicitly type 'code' and 'reason'
          context.ui.addItem({ type: MessageType.INFO, text: `❌ WS closed ${code} ${reason}` }, Date.now());
          (global as any).activeDairSession = null;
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

// 执行CLI命令并流式传输结果
async function executeCommandAndStream(
  config: any, 
  command: string, 
  ws: any, 
  sessionId: string, 
  context: any
) {
  // 在对话期间启用 YOLO，确保工具不会被过滤，模型能看到 functionDeclarations
  const approvalModeBefore = config.getApprovalMode();
  config.setApprovalMode(ApprovalMode.YOLO);
  try {
    // 获取Gemini客户端和工具注册表
    const geminiClient = config.getGeminiClient();
    const toolRegistry = await config.getToolRegistry();
    
    if (!geminiClient) {
      throw new Error('Gemini client not configured');
    }

    const chat = await geminiClient.getChat();
    const abortController = new AbortController();
    const prompt_id = `interactive-cmd-${Date.now()}`;
    
    // 初始消息和对话状态 - GeminiChat会自动管理历史
    let turnCount = 0;

    // 多轮对话循环 - 支持工具调用链
    while (turnCount < 10) { // 防止无限循环
      turnCount++;
      const functionCalls: FunctionCall[] = [];
      let currentTurnContent = ''; // 当前轮的文本累积
      
      context.ui.addItem({ 
        type: MessageType.INFO, 
        text: `🔄 [TURN ${turnCount}] Processing...` 
      }, Date.now());

      // 发送消息流：让GeminiChat处理历史和上下文
      let responseStream;
      if (turnCount === 1) {
        // 第一轮：发送初始命令
        responseStream = await chat.sendMessageStream(
          {
            message: [{ text: command }],
            config: {
              abortSignal: abortController.signal,
              tools: toolRegistry ? [
                { functionDeclarations: toolRegistry.getFunctionDeclarations() }
              ] : []
            },
          },
          prompt_id,
        );
      } else {
        // 后续轮次：发送继续消息
        responseStream = await chat.sendMessageStream(
          {
            message: [{ text: "Continue with the task. If you need to use tools, please proceed." }],
            config: {
              abortSignal: abortController.signal,
              tools: toolRegistry ? [
                { functionDeclarations: toolRegistry.getFunctionDeclarations() }
              ] : []
            },
          },
          prompt_id,
        );
      }

      // 收集响应和工具调用
      for await (const resp of responseStream) {
        if (abortController.signal.aborted) {
          context.ui.addItem({ 
            type: MessageType.ERROR, 
            text: 'Operation cancelled.' 
          }, Date.now());
          return;
        }
        
        // 处理文本响应
        if (resp.functionCalls) {
          functionCalls.push(...resp.functionCalls);
        }
        
        const textParts = resp?.candidates?.[0]?.content?.parts || [];
        for (const part of textParts) {
          if ((part as any).text) {
            const textChunk = (part as any).text;
            currentTurnContent += textChunk; // 只累积当前轮
            
            // 发送增量文本到web
            ws.send({
              agent: 'cli_agent',
              payload: { 
                type: 'execution_stream', 
                content: textChunk,
                accumulated: currentTurnContent, // 发送当前轮的累积内容
                from: 'cli' 
              },
            }, sessionId);
          }
        }
      }

  // 可选：如需调试，可在本地保留摘要日志（默认关闭）

      // 如果有工具调用，执行它们
  if (functionCalls.length > 0) {

        for (const functionCall of functionCalls) {
          const callId = functionCall.id ?? `${functionCall.name}-${Date.now()}`;
          
          context.ui.addItem({ 
            type: MessageType.INFO, 
            text: `🔧 [TOOL START] ${functionCall.name}(${JSON.stringify(functionCall.args)})` 
          }, Date.now());
          
          ws.send({
            agent: 'cli_agent',
            payload: { 
              type: 'tool_call_start', 
              tool: functionCall.name,
              args: functionCall.args,
              call_id: callId,
              from: 'cli' 
            },
          }, sessionId);

          // 真正执行工具
          try {
            const requestInfo: ToolCallRequestInfo = {
              callId,
              name: functionCall.name as string,
              args: (functionCall.args ?? {}) as Record<string, unknown>,
              isClientInitiated: false,
              prompt_id,
            };

            // 临时设置为YOLO模式以允许工具执行
            const originalApprovalMode = config.getApprovalMode();
            config.setApprovalMode(ApprovalMode.YOLO);

            let toolResponse;
            try {
              toolResponse = await executeToolCall(
                config,
                requestInfo,
                toolRegistry,
                abortController.signal,
              );
            } finally {
              // 恢复原始审批模式（异常时也能恢复）
              config.setApprovalMode(originalApprovalMode);
            }

            // 精简日志，避免干扰

            // 错误检测逻辑（复制自非交互式版本）
            const hasCoreError = !!toolResponse.error;
            const hasFunctionError = (() => {
              const parts = toolResponse.responseParts as any;
              const arr = Array.isArray(parts) ? parts : [parts];
              for (const p of arr) {
                const fr = p?.functionResponse;
                if (fr && fr.response && typeof fr.response === 'object' && 'error' in fr.response) {
                  return true;
                }
              }
              return false;
            })();
            const displayIsError = typeof toolResponse.resultDisplay === 'string' && /^\s*error[:\s]/i.test(toolResponse.resultDisplay);

            const detectedErrorMsg = hasCoreError
              ? toolResponse.error?.message || String(toolResponse.error)
              : hasFunctionError
                ? 'Tool functionResponse reports error.'
                : displayIsError
                  ? String(toolResponse.resultDisplay)
                  : null;

            if (detectedErrorMsg) {
              const errorMsg = `Error executing tool ${functionCall.name}: ${detectedErrorMsg}`;
              context.ui.addItem({ 
                type: MessageType.ERROR, 
                text: `❌ [TOOL ERROR] ${errorMsg}` 
              }, Date.now());

              ws.send({
                agent: 'cli_agent',
                payload: {
                  type: 'tool_call_error',
                  tool: functionCall.name,
                  call_id: callId,
                  error: errorMsg,
                  from: 'cli',
                },
              }, sessionId);
            } else {
              context.ui.addItem({ 
                type: MessageType.INFO, 
                text: `✅ [TOOL COMPLETE] ${functionCall.name} - ${toolResponse.resultDisplay || 'Success'}` 
              }, Date.now());

              ws.send({
                agent: 'cli_agent',
                payload: {
                  type: 'tool_call_complete',
                  tool: functionCall.name,
                  call_id: callId,
                  result: toolResponse.resultDisplay || 'Success',
                  from: 'cli',
                },
              }, sessionId);
            }

            // 🔧 修复：使用正确的functionResponse格式添加到GeminiChat历史
            const responseData = { result: String(toolResponse.resultDisplay || 'Tool executed successfully') };

            const toolResponseContent: Content = {
              role: 'user',
              parts: [
                {
                  functionResponse: {
                    id: callId,
                    name: functionCall.name,
                    response: responseData,
                  },
                },
              ],
            };

            // 直接添加到GeminiChat历史中
            chat.addHistory(toolResponseContent);
            console.log(`[ConnectCommand] Added tool response to GeminiChat history: ${functionCall.name}`)
          } catch (toolError) {
            const errorMsg = `Exception executing tool ${functionCall.name}: ${toolError instanceof Error ? toolError.message : String(toolError)}`;
            context.ui.addItem({ 
              type: MessageType.ERROR, 
              text: `❌ [TOOL ERROR] ${errorMsg}` 
            }, Date.now());

            ws.send({
              agent: 'cli_agent',
              payload: {
                type: 'tool_call_error',
                tool: functionCall.name,
                call_id: callId,
                error: errorMsg,
                from: 'cli',
              },
            }, sessionId);

            // 🔧 修复：也要为错误添加正确的functionResponse到历史
            const errorResponseContent: Content = {
              role: 'user',
              parts: [
                {
                  functionResponse: {
                    id: callId,
                    name: functionCall.name,
                    response: { error: errorMsg },
                  },
                },
              ],
            };

            chat.addHistory(errorResponseContent);
            console.log(`[ConnectCommand] Added error response to GeminiChat history: ${functionCall.name}`);
          }
        }
        
        // 🔧 修复：工具响应已经通过chat.addHistory()正确添加到GeminiChat历史
        // 无需手动管理conversationHistory，GeminiChat会自动处理
      }
    }
    
    // 发送完成状态
    context.ui.addItem({ 
      type: MessageType.INFO, 
      text: `✅ [COMPLETED] Command execution finished (${turnCount} turns)` 
    }, Date.now());
    
    // 构建最终内容用于发送 - 使用GeminiChat的历史
    const chatHistory = chat.getHistory();
    const finalContent = chatHistory
      .filter((msg: any) => msg.role === 'model')
      .map((msg: any) => (msg.parts || []).map((p: any) => p.text || '').filter(Boolean).join(''))
      .filter(Boolean)
      .join('');
    
    ws.send({
      agent: 'cli_agent',
      payload: { 
        type: 'execution_complete', 
        final_content: finalContent,
        message: 'Command execution completed successfully',
        turns: turnCount,
        conversation_length: chatHistory.length,
        from: 'cli' 
      },
    }, sessionId);
    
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
  }
}


