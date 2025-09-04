/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ApprovalMode,
  AuthType,
  Config,
  EditTool,
  executeToolCall,
  getOauthClient,
  initializeTelemetry,
  logUserPrompt,
  sessionId,
  ShellTool,
  ToolCallRequestInfo,
  WriteFileTool
} from '@gair/sii-cli-core';
import {
  FunctionCall,
  Part
} from '@google/genai';
import { render } from 'ink';
import { spawn } from 'node:child_process';
import os from 'node:os';
import { basename } from 'node:path';
import v8 from 'node:v8';
import React from 'react';
import { runAcpPeer } from './acp/acpPeer.js';
import { validateAuthMethod } from './config/auth.js';
import { CliArgs, loadCliConfig, parseArguments } from './config/config.js';
import { Extension, loadExtensions } from './config/extension.js';
import {
  LoadedSettings,
  loadSettings,
  SettingScope,
} from './config/settings.js';
import { runNonInteractive } from './nonInteractiveCli.js';
import { AppWrapper } from './ui/App.js';
import { setMaxSizedBoxDebugging } from './ui/components/shared/MaxSizedBox.js';
import { themeManager } from './ui/themes/theme-manager.js';
import { cleanupCheckpoints, registerCleanup } from './utils/cleanup.js';
import { AppEvent, appEvents } from './utils/events.js';
import { notifySessionEnd, notifySessionStart } from './utils/ideNotification.js';
import { readStdin } from './utils/readStdin.js';
import { start_sandbox } from './utils/sandbox.js';
import { getStartupWarnings } from './utils/startupWarnings.js';
import { getUserStartupWarnings } from './utils/userStartupWarnings.js';
import { getCliVersion } from './utils/version.js';
import { validateNonInteractiveAuth } from './validateNonInterActiveAuth.js';

// 🔧 新增：集中式 WebSocket 调试日志器
class WebSocketDebugLogger {
  private config: Config;

  constructor(config: Config) {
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
// 本地实现getResponseText函数
function getResponseText(response: any): string | undefined {
  const parts = response.candidates?.[0]?.content?.parts;
  if (!parts) {
    return undefined;
  }
  const textSegments = parts
    .map((part: any) => part.text)
    .filter((text: any): text is string => typeof text === 'string');

  if (textSegments.length === 0) {
    return undefined;
  }
  return textSegments.join('');
}

function getNodeMemoryArgs(config: Config): string[] {
  const totalMemoryMB = os.totalmem() / (1024 * 1024);
  const heapStats = v8.getHeapStatistics();
  const currentMaxOldSpaceSizeMb = Math.floor(
    heapStats.heap_size_limit / 1024 / 1024,
  );

  // Set target to 50% of total memory
  const targetMaxOldSpaceSizeInMB = Math.floor(totalMemoryMB * 0.5);
  if (config.getDebugMode()) {
    console.debug(
      `Current heap size ${currentMaxOldSpaceSizeMb.toFixed(2)} MB`,
    );
  }

  if (process.env.GEMINI_CLI_NO_RELAUNCH) {
    return [];
  }

  if (targetMaxOldSpaceSizeInMB > currentMaxOldSpaceSizeMb) {
    if (config.getDebugMode()) {
      console.debug(
        `Need to relaunch with more memory: ${targetMaxOldSpaceSizeInMB.toFixed(2)} MB`,
      );
    }
    return [`--max-old-space-size=${targetMaxOldSpaceSizeInMB}`];
  }

  return [];
}

async function relaunchWithAdditionalArgs(additionalArgs: string[]) {
  const nodeArgs = [...additionalArgs, ...process.argv.slice(1)];
  const newEnv = { ...process.env, GEMINI_CLI_NO_RELAUNCH: 'true' };

  const child = spawn(process.execPath, nodeArgs, {
    stdio: 'inherit',
    env: newEnv,
  });

  await new Promise((resolve) => child.on('close', resolve));
  process.exit(0);
}

export function setupUnhandledRejectionHandler() {
  let unhandledRejectionOccurred = false;
  process.on('unhandledRejection', (reason, _promise) => {
    const errorMessage = `=========================================
This is an unexpected error. Please file a bug report using the /bug tool.
CRITICAL: Unhandled Promise Rejection!
=========================================
Reason: ${reason}${
      reason instanceof Error && reason.stack
        ? `
Stack trace:
${reason.stack}`
        : ''
    }`;
    appEvents.emit(AppEvent.LogError, errorMessage);
    if (!unhandledRejectionOccurred) {
      unhandledRejectionOccurred = true;
      appEvents.emit(AppEvent.OpenDebugConsole);
    }
  });
}

export async function main() {
  setupUnhandledRejectionHandler();
  const workspaceRoot = process.cwd();
  const settings = loadSettings(workspaceRoot);

  // 执行 SII 环境变量检查
  const { SIIEnvironmentManager } = await import('@gair/sii-cli-core');

  // 检查环境变量状态
  const envStatus = SIIEnvironmentManager.getEnvironmentStatus();

  // 检查是否有任何认证配置（包括非 SII 的认证方式）
  const hasAnyAuthConfig = !!(
    // SII OpenAI 配置
    (
      process.env.SII_OPENAI_API_KEY ||
      // 传统 OpenAI 配置
      process.env.OPENAI_API_KEY ||
      // SII 配置
      process.env.SII_USERNAME ||
      // Gemini 配置
      process.env.GEMINI_API_KEY ||
      // 已选择的认证方式
      settings.merged.selectedAuthType
    )
  );

  // 设置全局配置状态，供 UI 组件使用
  // 只有在没有任何认证配置的情况下，才考虑显示 SII 配置对话框
  (global as any).siiConfigStatus = {
    isComplete: envStatus.isComplete,
    canMigrate: SIIEnvironmentManager.canAutoMigrate(),
    shouldShowMigrationPrompt:
      SIIEnvironmentManager.shouldShowMigrationPrompt(),
    hasLegacyVars: envStatus.legacyDetection.hasLegacyVars,
    hasAnyAuthConfig: hasAnyAuthConfig, // 新增：是否有任何认证配置
  };

  await cleanupCheckpoints();
  if (settings.errors.length > 0) {
    for (const error of settings.errors) {
      let errorMessage = `Error in ${error.path}: ${error.message}`;
      if (!process.env.NO_COLOR) {
        errorMessage = `\x1b[31m${errorMessage}\x1b[0m`;
      }
      console.error(errorMessage);
      console.error(`Please fix ${error.path} and try again.`);
    }
    process.exit(1);
  }

  const argv = await parseArguments();
  const extensions = loadExtensions(workspaceRoot);
  const config = await loadCliConfig(
    settings.merged,
    extensions,
    sessionId,
    argv,
  );

  // 使用新的配置管理系统获取遥测设置
  let originalApprovalMode: ApprovalMode | undefined;
  try {
    const { getGlobalConfigAdapter } = await import('@gair/sii-cli-core');
    const configAdapter = getGlobalConfigAdapter(workspaceRoot);
    const configManager = configAdapter.getConfigManager();
    const telemetrySettings = configManager.get('telemetry');

    // 如果新配置系统中启用了遥测，记录日志
    if (telemetrySettings && telemetrySettings.enabled) {
      console.log('Enhanced telemetry configuration detected:', {
        enabled: telemetrySettings.enabled,
        centralizedLogging: telemetrySettings.centralizedLogging,
        logFilePrefix: telemetrySettings.logFilePrefix,
      });
    }
  } catch (error) {
    console.warn('Failed to load enhanced telemetry configuration:', error);
  }

  // 初始化遥测系统
  await initializeTelemetry(config);

  if (argv.promptInteractive && !process.stdin.isTTY) {
    console.error(
      'Error: The --prompt-interactive flag is not supported when piping input from stdin.',
    );
    process.exit(1);
  }

  if (config.getListExtensions()) {
    console.log('Installed extensions:');
    for (const extension of extensions) {
      console.log(`- ${extension.config.name}`);
    }
    process.exit(0);
  }

  // Set a default auth type if one isn't set.
  if (!settings.merged.selectedAuthType) {
    if (process.env.CLOUD_SHELL === 'true') {
      settings.setValue(
        SettingScope.User,
        'selectedAuthType',
        AuthType.CLOUD_SHELL,
      );
    }
  }

  setMaxSizedBoxDebugging(config.getDebugMode());

  await config.initialize();

  // Load custom themes from settings
  themeManager.loadCustomThemes(settings.merged.customThemes);

  if (settings.merged.theme) {
    if (!themeManager.setActiveTheme(settings.merged.theme)) {
      // If the theme is not found during initial load, log a warning and continue.
      // The useThemeCommand hook in App.tsx will handle opening the dialog.
      console.warn(`Warning: Theme "${settings.merged.theme}" not found.`);
    }
  }

  // hop into sandbox if we are outside and sandboxing is enabled
  if (!process.env.SANDBOX) {
    const memoryArgs = settings.merged.autoConfigureMaxOldSpaceSize
      ? getNodeMemoryArgs(config)
      : [];
    const sandboxConfig = config.getSandbox();
    if (sandboxConfig) {
      if (settings.merged.selectedAuthType) {
        // Validate authentication here because the sandbox will interfere with the Oauth2 web redirect.
        try {
          const err = validateAuthMethod(settings.merged.selectedAuthType);
          if (err) {
            throw new Error(err);
          }
          await config.refreshAuth(settings.merged.selectedAuthType);
        } catch (err) {
          console.error('Error authenticating:', err);
          process.exit(1);
        }
      }
      await start_sandbox(sandboxConfig, memoryArgs);
      process.exit(0);
    } else {
      // Not in a sandbox and not entering one, so relaunch with additional
      // arguments to control memory usage if needed.
      if (memoryArgs.length > 0) {
        await relaunchWithAdditionalArgs(memoryArgs);
        process.exit(0);
      }
    }
  }

  if (
    settings.merged.selectedAuthType === AuthType.LOGIN_WITH_GOOGLE &&
    config.isBrowserLaunchSuppressed()
  ) {
    // Do oauth before app renders to make copying the link possible.
    await getOauthClient(settings.merged.selectedAuthType, config);
  }

  if (config.getExperimentalAcp()) {
    return runAcpPeer(config, settings);
  }

  let input = config.getQuestion();
  const startupWarnings = [
    ...(await getStartupWarnings()),
    ...(await getUserStartupWarnings(workspaceRoot)),
  ];

  const shouldBeInteractive =
    !!argv.promptInteractive || (process.stdin.isTTY && input?.length === 0);

  // Support non-interactive SII WS connect mode - takes priority over interactive mode
  if ((!input || input.trim() === '') && argv.connectSessionId) {
    // CRITICAL: Initialize config before using geminiClient
    await config.initialize();
    // Ensure auth is set to SII so GeminiClient is created
    try {
      // console.log('[DEBUG] Refreshing auth to USE_SII...');
      await config.refreshAuth(AuthType.USE_SII);
      // console.log('[DEBUG] Auth refreshed to USE_SII');
    } catch (e) {
      console.error('[DEBUG] Failed to refresh auth to USE_SII:', e);
    }
    
    // Test config immediately after initialization
    const testGeminiClient = config.getGeminiClient();
    const testToolRegistry = await config.getToolRegistry();
    // console.log(`[DEBUG] After init - GeminiClient exists: ${!!testGeminiClient}`);
    // console.log(`[DEBUG] After init - ToolRegistry exists: ${!!testToolRegistry}`);
    
    const { SiiWebSocketClient } = await import('./services/siiWebSocketClient.js');
    const clientId = argv.connectClientId || `cli-${Math.random().toString(16).slice(2)}`;
    const sessionId = argv.connectSessionId;
    
    if (config.getDebugMode()) {
      console.log(`[CLI-WS] Connecting to session: ${sessionId}`);
      console.log(`[CLI-WS] Client ID: ${clientId}`);
      console.log(`[CLI-WS] Commands: /send <message> | /ping | /exit`);
      console.log('----------------------------------------');
    }
    
    // Simple readline interface for commands
    const readline = await import('readline');
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      prompt: '[CLI] > ',
    });
    
    const ws = new SiiWebSocketClient(config, {
      clientId,
      sessionIds: [sessionId],
      baseUrl: process.env.SII_BASE_URL,
      onOpen: () => {
        console.log(`✅ [WS] Connected as ${clientId}`);
        rl.prompt();
      },
              onMessage: async (m) => {
        if (m.type === 'heartbeat') return;
        
        // 美化显示不同类型的消息
        if (m.content) {
          if (m.content.echo) {
            console.log(`\n🔄 [ECHO] ${m.content.original?.content || 'Echo message'}`);
            console.log(`\n[DEBUG] Full echo message:`, JSON.stringify(m, null, 2));
            
            // 检查echo消息中的原始命令 - 支持简化格式
            const original = m.content.original || {};
            console.log(`\n[DEBUG] Original:`, JSON.stringify(original, null, 2));
            if (original.type === 'command' && original.command) {
              const command = original.command.trim();
              console.log(`\n🎯 [EXECUTING] ${command}`);
              
              // 发送开始执行状态
              ws.send({
                agent: 'cli_agent',
                payload: { 
                  type: 'execution_start', 
                  command: command,
                  message: 'Starting execution...',
                  from: 'cli' 
                },
              }, sessionId);
              
              // 执行CLI命令
              try {
                await executeCommandAndStreamSimple(config, command, ws, sessionId);
              } catch (error) {
                const errorMessage = error instanceof Error ? error.message : String(error);
                console.log(`\n❌ [ERROR] ${errorMessage}`);
                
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
          } else if (m.content.from === 'web_frontend') {
            console.log(`\n🌐 [WEB→CLI] ${m.content.content || m.content.command || JSON.stringify(m.content)}`);
          } else {
            console.log(`\n📨 [RECEIVED] ${JSON.stringify(m)}`);
          }
        } else {
          console.log(`\n📨 [RECEIVED] ${JSON.stringify(m)}`);
        }
        rl.prompt();
      },
      onClose: (code, reason) => {
        console.log(`❌ [WS] Closed ${code} ${reason}`);
        rl.close();
      },
      onError: (e) => {
        console.error('❌ [WS] Error:', e);
        rl.prompt();
      },
    });
    
    await ws.connect();
    
    rl.on('line', async (input) => {
      const line = input.trim();
      if (!line) {
        rl.prompt();
        return;
      }
      
      if (line === '/exit') {
        console.log('Closing connection...');
        await ws.ensureDisconnected();
        rl.close();
        process.exit(0);
        return;
      }
      
      if (line === '/ping') {
        ws.send({
          agent: 'cli_test',
          payload: { type: 'ping', content: 'ping from CLI', timestamp: new Date().toISOString() },
        }, sessionId);
        console.log('📤 [SENT] Ping message');
        rl.prompt();
        return;
      }
      
      if (line.startsWith('/send ')) {
        const message = line.slice(6);
        ws.send({
          agent: 'cli_test',
          payload: { type: 'test_message', content: message, from: 'cli', timestamp: new Date().toISOString() },
        }, sessionId);
        console.log(`📤 [SENT] ${message}`);
        rl.prompt();
        return;
      }
      
      console.log('Unknown command. Use: /send <message> | /ping | /exit');
      rl.prompt();
    });
    
    rl.on('close', () => {
      console.log('\nBye!');
      process.exit(0);
    });
    
    await new Promise(() => {}); // Keep running
  }

  // 通知插件CLI会话启动
  try {
    // console.log(`📤 Sending session start notification for ${sessionId}`);
    await notifySessionStart({
      sessionId,
      workingDirectory: workspaceRoot,
      sessionType: shouldBeInteractive ? 'terminal' : 'chat'
    });
    // console.log(`✅ Session start notification sent for ${sessionId}`);
  } catch (error) {
    console.log(`⚠️  Failed to send session start notification: ${error}`);
  }

  // 注册会话结束通知 - 支持异步清理
  registerCleanup(async () => {
    try {
      console.log(`📤 Sending session end notification for ${sessionId}`);
      await notifySessionEnd({
        sessionId,
        workingDirectory: workspaceRoot,
        exitCode: (typeof process.exitCode === 'number' ? process.exitCode : 0)
      });
      console.log(`✅ Session end notification sent for ${sessionId}`);
    } catch (error) {
      console.log(`⚠️  Failed to send session end notification: ${error}`);
    }
  });

  // Render UI, passing necessary config values. Check that there is no command line question.
  if (shouldBeInteractive) {
    const version = await getCliVersion();
    setWindowTitle(basename(workspaceRoot), settings);
    const instance = render(
      <React.StrictMode>
        <AppWrapper
          config={config}
          settings={settings}
          startupWarnings={startupWarnings}
          version={version}
        />
      </React.StrictMode>,
      { exitOnCtrlC: false },
    );

    registerCleanup(() => instance.unmount());
    return;
  }
  // If not a TTY, read from stdin
  // This is for cases where the user pipes input directly into the command
  if (!process.stdin.isTTY && !input) {
    input += await readStdin();
  }

  // Removed deprecated quick-connect path; use /connect slash command instead.
  if (!input) {
    console.error('No input provided via stdin.');
    process.exit(1);
  }

  const prompt_id = Math.random().toString(16).slice(2);
  logUserPrompt(config, {
    'event.name': 'user_prompt',
    'event.timestamp': new Date().toISOString(),
    prompt: input,
    prompt_id,
    auth_type: config.getContentGeneratorConfig()?.authType,
    prompt_length: input.length,
  });

  // Non-interactive mode handled by runNonInteractive
  const nonInteractiveConfig = await loadNonInteractiveConfig(
    config,
    extensions,
    settings,
    argv,
  );

  await runNonInteractive(nonInteractiveConfig, input, prompt_id);

  // 确保在非交互模式退出时也发送会话结束通知
  try {
    await notifySessionEnd({
      sessionId,
      workingDirectory: workspaceRoot,
      exitCode: 0
    });
  } catch (error) {
    // 静默失败
  }

  process.exit(0);
}

function setWindowTitle(title: string, settings: LoadedSettings) {
  if (!settings.merged.hideWindowTitle) {
    const windowTitle = (process.env.CLI_TITLE || `SII - ${title}`).replace(
      // eslint-disable-next-line no-control-regex
      /[\x00-\x1F\x7F]/g,
      '',
    );
    process.stdout.write(`\x1b]2;${windowTitle}\x07`);

    process.on('exit', () => {
      process.stdout.write(`\x1b]2;\x07`);
    });
  }
}

// 🔧 修复：使用与nonInteractive模式相同的工具执行逻辑
async function executeToolCallsNonInteractive(
  functionCalls: FunctionCall[],
  config: Config,
  toolRegistry: any,
  signal: AbortSignal,
  ws: any,
  sessionId: string,
  prompt_id: string
): Promise<Part[]> {
  const toolResponseParts: Part[] = [];

  for (const fc of functionCalls) {
    if (signal.aborted) {
      break;
    }

    const callId = fc.id ?? `${fc.name}-${Date.now()}`;
    const toolName = fc.name || 'unknown';

    console.log(`\n[DEBUG] Executing tool: ${toolName}(${JSON.stringify(fc.args)})`);
    
    // 通知前端工具调用开始
    ws.send({
      agent: 'cli_agent',
      payload: { 
        type: 'tool_call_start', 
        tool: toolName,
        args: fc.args,
        call_id: callId,
        from: 'cli' 
      },
    }, sessionId);

    try {
      const requestInfo: ToolCallRequestInfo = {
        callId,
        name: toolName,
        args: (fc.args ?? {}) as Record<string, unknown>,
        isClientInitiated: false,
        prompt_id,
      };

      const toolResponse = await executeToolCall(
        config,
        requestInfo,
        toolRegistry,
        signal,
      );

      if (toolResponse.error) {
        const isToolNotFound = toolResponse.error.message.includes('not found in registry');
        const errorMsg = `Error executing tool ${toolName}: ${toolResponse.resultDisplay || toolResponse.error.message}`;
        console.error(`[DEBUG] ${errorMsg}`);

        ws.send({
          agent: 'cli_agent',
          payload: {
            type: 'tool_call_error',
            tool: toolName,
            call_id: callId,
            error: errorMsg,
            from: 'cli',
          },
        }, sessionId);

        if (!isToolNotFound) {
          throw toolResponse.error; // 严重错误时退出
        }
      } else {
        console.log(`[DEBUG] Tool "${toolName}" completed successfully: ${toolResponse.resultDisplay || 'Success'}`);

        ws.send({
          agent: 'cli_agent',
          payload: {
            type: 'tool_call_complete',
            tool: toolName,
            call_id: callId,
            result: toolResponse.resultDisplay || 'Success',
            from: 'cli',
          },
        }, sessionId);
      }

      // 🔧 关键修复：使用与nonInteractive相同的响应处理逻辑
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

    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.error(`[DEBUG] Tool execution exception:`, error);

      ws.send({
        agent: 'cli_agent',
        payload: {
          type: 'tool_call_error',
          tool: toolName,
          call_id: callId,
          error: errorMessage,
          from: 'cli',
        },
      }, sessionId);

      throw error; // 重新抛出异常
    }
  }

  return toolResponseParts;
}

// 🔧 完全重构：使用与交互式模式完全一致的架构
async function executeCommandAndStreamSimple(config: Config, command: string, ws: any, sessionId: string) {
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
      logger
    );


    
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    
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
      } catch {}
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
  logger: WebSocketDebugLogger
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
    logger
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
  logger: WebSocketDebugLogger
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
      logger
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
        logger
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
          logger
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
  logger: WebSocketDebugLogger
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
          process.stdout.write(textContent);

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
  logger: WebSocketDebugLogger
) {
  logger.debug(`Processing ${toolCallRequests.length} tool calls...`);

  const toolRegistry = await config.getToolRegistry();
  const toolResponses: any[] = [];

  for (const toolRequest of toolCallRequests) {
    // 通知前端工具调用开始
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
      const toolResponse = await executeToolCall(
        config,
        toolRequest,
        toolRegistry,
        abortSignal,
      );

      logger.debug(`Tool execution completed: ${toolRequest.name}`);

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
      logger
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
    const { checkNextSpeaker } = await import('../../core/src/utils/nextSpeakerChecker.js');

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

async function loadNonInteractiveConfig(
  config: Config,
  extensions: Extension[],
  settings: LoadedSettings,
  argv: CliArgs,
) {
  let finalConfig = config;
  if (config.getApprovalMode() !== ApprovalMode.YOLO) {
    // Everything is not allowed, ensure that only read-only tools are configured.
    const existingExcludeTools = settings.merged.excludeTools || [];
    const interactiveTools = [
      ShellTool.Name,
      EditTool.Name,
      WriteFileTool.Name,
    ];

    const newExcludeTools = [
      ...new Set([...existingExcludeTools, ...interactiveTools]),
    ];

    const nonInteractiveSettings = {
      ...settings.merged,
      excludeTools: newExcludeTools,
    };
    finalConfig = await loadCliConfig(
      nonInteractiveSettings,
      extensions,
      config.getSessionId(),
      argv,
    );
    await finalConfig.initialize();
  }

  return await validateNonInteractiveAuth(
    settings.merged.selectedAuthType,
    finalConfig,
  );
}
