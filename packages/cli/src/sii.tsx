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
  Content,
  FunctionCall,
  Part,
} from '@google/genai';
import { render } from 'ink';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path, { basename } from 'node:path';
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
import { readStdin } from './utils/readStdin.js';
import { start_sandbox } from './utils/sandbox.js';
import { getStartupWarnings } from './utils/startupWarnings.js';
import { getUserStartupWarnings } from './utils/userStartupWarnings.js';
import { getCliVersion } from './utils/version.js';
import { validateNonInteractiveAuth } from './validateNonInterActiveAuth.js';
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
      // DAIR 配置
      process.env.SII_DAIR_USERNAME ||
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

  // Support non-interactive DAIR WS connect mode - takes priority over interactive mode
  console.log('DEBUG: input=', JSON.stringify(input), 'argv.connectSessionId=', argv.connectSessionId);
  if (!input && argv.connectSessionId) {
    // CRITICAL: Initialize config before using geminiClient
    console.log('[DEBUG] About to initialize config...');
    await config.initialize();
    console.log('[DEBUG] Config initialized successfully');
    // Ensure auth is set to DAIR so GeminiClient is created
    try {
      console.log('[DEBUG] Refreshing auth to USE_DAIR...');
      await config.refreshAuth(AuthType.USE_DAIR);
      console.log('[DEBUG] Auth refreshed to USE_DAIR');
    } catch (e) {
      console.error('[DEBUG] Failed to refresh auth to USE_DAIR:', e);
    }
    
    // Test config immediately after initialization
    const testGeminiClient = config.getGeminiClient();
    const testToolRegistry = await config.getToolRegistry();
    console.log(`[DEBUG] After init - GeminiClient exists: ${!!testGeminiClient}`);
    console.log(`[DEBUG] After init - ToolRegistry exists: ${!!testToolRegistry}`);
    
    const { DairWebSocketClient } = await import('./services/dairWebSocketClient.js');
    const clientId = argv.connectClientId || `cli-${Math.random().toString(16).slice(2)}`;
    const sessionId = argv.connectSessionId;
    
    console.log(`[CLI-WS] Connecting to session: ${sessionId}`);
    console.log(`[CLI-WS] Client ID: ${clientId}`);
    console.log(`[CLI-WS] Commands: /send <message> | /ping | /exit`);
    console.log('----------------------------------------');
    
    // Simple readline interface for commands
    const readline = await import('readline');
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      prompt: '[CLI] > ',
    });
    
    const ws = new DairWebSocketClient(config, {
      clientId,
      sessionIds: [sessionId],
      baseUrl: process.env.SII_DAIR_BASE_URL,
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

// 完整的命令执行函数，包含真正的工具执行
async function executeCommandAndStreamSimple(config: Config, command: string, ws: any, sessionId: string) {
  try {
    console.log(`\n[DEBUG] executeCommandAndStreamSimple called with command: ${command}`);
    
    // 调试配置信息
    const contentGeneratorConfig = config.getContentGeneratorConfig();
    console.log(`[DEBUG] Auth type: ${contentGeneratorConfig?.authType}`);
    console.log(`[DEBUG] Model: ${config.getModel()}`);
    
    // 临时设置为YOLO模式以验证工具执行
    const originalApprovalMode = config.getApprovalMode();
    config.setApprovalMode(ApprovalMode.YOLO);
    console.log(`[DEBUG] Set approval mode to YOLO for testing (was: ${originalApprovalMode})`);
    
    // 获取Gemini客户端和工具注册表
    const geminiClient = config.getGeminiClient();
    const toolRegistry = await config.getToolRegistry();
    
    console.log(`[DEBUG] GeminiClient type: ${geminiClient?.constructor?.name}`);
    console.log(`[DEBUG] GeminiClient methods: ${geminiClient ? Object.getOwnPropertyNames(Object.getPrototypeOf(geminiClient)) : 'N/A'}`);
    
    if (!geminiClient) {
      // 在DAIR模式下，可能需要使用不同的方法
      console.log('[DEBUG] Gemini client is null, checking if this is DAIR mode...');
      if (contentGeneratorConfig?.authType === 'dair') {
        throw new Error('DAIR mode detected but tool execution not yet implemented for DAIR');
      }
      throw new Error('Gemini client not configured');
    }

    const chat = await geminiClient.getChat();
    const abortController = new AbortController();
    const prompt_id = `web-cmd-${Date.now()}`;
    
    // 初始消息
    let currentMessages: Content[] = [{ role: 'user', parts: [{ text: command }] }];
    let turnCount = 0;
    let accumulatedContent = '';

  while (turnCount < 10) { // 防止无限循环
      turnCount++;
      const functionCalls: FunctionCall[] = [];
      
      // 发送消息流
      const responseStream = await chat.sendMessageStream(
        {
          message: currentMessages[0]?.parts || [],
          config: {
            abortSignal: abortController.signal,
            tools: toolRegistry ? [
              { functionDeclarations: toolRegistry.getFunctionDeclarations() }
            ] : []
          },
        },
        prompt_id,
      );

      // 收集响应和工具调用
      for await (const resp of responseStream) {
        if (abortController.signal.aborted) {
          console.error('Operation cancelled.');
          return;
        }
        
        const textPart = getResponseText(resp);
        if (textPart) {
          accumulatedContent += textPart;
          
          // 显示增量文本到CLI
          process.stdout.write(textPart);
          
          // 发送增量文本到web
          ws.send({
            agent: 'cli_agent',
            payload: { 
              type: 'execution_stream', 
              content: textPart,
              accumulated: accumulatedContent,
              from: 'cli' 
            },
          }, sessionId);
        }
        
        if (resp.functionCalls) {
          functionCalls.push(...resp.functionCalls);
        }
      }

      // 如果有工具调用，执行它们
  if (functionCalls.length > 0) {
        const toolResponseParts: Part[] = [];

        for (const fc of functionCalls) {
          const callId = fc.id ?? `${fc.name}-${Date.now()}`;
          console.log(`\n🔧 [TOOL START] ${fc.name}(${JSON.stringify(fc.args)})`);
          
          // 通知前端工具调用开始
          ws.send({
            agent: 'cli_agent',
            payload: { 
              type: 'tool_call_start', 
              tool: fc.name,
              args: fc.args,
              call_id: callId,
              from: 'cli' 
            },
          }, sessionId);

          const requestInfo: ToolCallRequestInfo = {
            callId,
            name: fc.name as string,
            args: (fc.args ?? {}) as Record<string, unknown>,
            isClientInitiated: false,
            prompt_id,
          };

          // 真正执行工具
          const toolResponse = await executeToolCall(
            config,
            requestInfo,
            toolRegistry,
            abortController.signal,
          );

          // 详细调试工具执行结果
          console.log(`\n[DEBUG] Tool execution result for ${fc.name}:`);
          console.log(`[DEBUG] - toolResponse.error:`, toolResponse.error);
          console.log(`[DEBUG] - toolResponse.resultDisplay:`, toolResponse.resultDisplay);
          console.log(`[DEBUG] - toolResponse.responseParts:`, JSON.stringify(toolResponse.responseParts, null, 2));
          console.log(`[DEBUG] - Tool args:`, JSON.stringify(fc.args, null, 2));
          console.log(`[DEBUG] - Current working directory:`, process.cwd());
          console.log(`[DEBUG] - Config target dir:`, config.getTargetDir());

          // 统一的错误检测：
          // 1) 核心层仅在抛异常或找不到工具时设置 error 字段；
          // 2) 诸如 write_file 等工具在参数校验失败时不会抛错，而是返回 "Error: ..." 的文本，需额外检测。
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

          // 针对 write_file 的额外真实落盘校验（避免假成功）
          let writeFileVerifiedError: string | null = null;
          try {
            if (fc.name === WriteFileTool.Name) {
              const fp = (fc.args as any)?.file_path;
              if (typeof fp === 'string') {
                // 规范化并限定在目标目录内
                const abs = path.isAbsolute(fp) ? fp : path.resolve(config.getTargetDir(), fp);
                console.log(`[DEBUG] write_file verification:`);
                console.log(`[DEBUG] - Original file_path:`, fp);
                console.log(`[DEBUG] - Absolute path:`, abs);
                console.log(`[DEBUG] - Target dir:`, config.getTargetDir());
                console.log(`[DEBUG] - Path within target:`, abs.startsWith(config.getTargetDir()));
                console.log(`[DEBUG] - File exists:`, fs.existsSync(abs));
                
                if (!abs.startsWith(config.getTargetDir())) {
                  writeFileVerifiedError = `write_file target path is outside project root: ${abs}`;
                } else if (!fs.existsSync(abs)) {
                  // 若未找到文件，则视为失败（工具成功文本可能是误判）
                  writeFileVerifiedError = `write_file reported success but file not found: ${abs}`;
                }
              } else {
                writeFileVerifiedError = 'write_file missing file_path string argument';
              }
            }
          } catch (vfErr) {
            // 校验本身不应影响后续逻辑，仅记录
            console.warn('[DEBUG] write_file verification error:', vfErr);
          }

          const detectedErrorMsg = hasCoreError
            ? toolResponse.error?.message || String(toolResponse.error)
            : hasFunctionError
              ? 'Tool functionResponse reports error.'
              : displayIsError
                ? String(toolResponse.resultDisplay)
                : writeFileVerifiedError;

          console.log(`[DEBUG] Error detection results:`);
          console.log(`[DEBUG] - hasCoreError:`, hasCoreError);
          console.log(`[DEBUG] - hasFunctionError:`, hasFunctionError);
          console.log(`[DEBUG] - displayIsError:`, displayIsError);
          console.log(`[DEBUG] - writeFileVerifiedError:`, writeFileVerifiedError);
          console.log(`[DEBUG] - detectedErrorMsg:`, detectedErrorMsg);

          if (detectedErrorMsg) {
            const errorMsg = `Error executing tool ${fc.name}: ${detectedErrorMsg}`;
            console.error(`\n❌ [TOOL ERROR] ${errorMsg}`);

            ws.send({
              agent: 'cli_agent',
              payload: {
                type: 'tool_call_error',
                tool: fc.name,
                call_id: callId,
                error: errorMsg,
                from: 'cli',
              },
            }, sessionId);
          } else {
            console.log(`\n✅ [TOOL COMPLETE] ${fc.name} - ${toolResponse.resultDisplay || 'Success'}`);

            ws.send({
              agent: 'cli_agent',
              payload: {
                type: 'tool_call_complete',
                tool: fc.name,
                call_id: callId,
                result: toolResponse.resultDisplay || 'Success',
                from: 'cli',
              },
            }, sessionId);
          }

          // 收集工具响应用于下一轮对话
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
        
        // 继续对话链：将工具响应作为下一轮输入
  // 将函数响应作为下一轮输入（仅传 parts，底层会正确处理）
  currentMessages = [{ role: 'user', parts: toolResponseParts }];
      } else {
        // 没有工具调用，对话结束
        break;
      }
    }
    
    // 发送完成状态
    console.log(`\n✅ [COMPLETED] Command execution finished`);
    
    ws.send({
      agent: 'cli_agent',
      payload: { 
        type: 'execution_complete', 
        final_content: accumulatedContent,
        message: 'Command execution completed successfully',
        turns: turnCount,
        from: 'cli' 
      },
    }, sessionId);
    
    // 恢复原始审批模式
    config.setApprovalMode(originalApprovalMode);
    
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
    throw error;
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
