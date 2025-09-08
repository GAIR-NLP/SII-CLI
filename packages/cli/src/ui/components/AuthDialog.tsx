/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { AuthType, ConfigPersistenceManager, SII_DEFAULTS } from '@gair/sii-cli-core';
import { Box, Text, useInput } from 'ink';
import React, { useState } from 'react';
import {
  setOpenAIApiKey,
  setOpenAIBaseUrl,
  setOpenAIModel,
  setSIICredentials,
  validateAuthMethod,
} from '../../config/auth.js';
import { LoadedSettings, SettingScope } from '../../config/settings.js';
import { Colors } from '../colors.js';
import { OpenAIConfigResult } from './OpenAIConfigResult.js';
import { OpenAIKeyPrompt } from './OpenAIKeyPrompt.js';
import { RadioButtonSelect } from './shared/RadioButtonSelect.js';
import { SIILoginConfigResult } from './SIILoginConfigResult.js';
import { SIILoginPrompt } from './SIILoginPrompt.js';

interface AuthDialogProps {
  onSelect: (authMethod: AuthType | undefined, scope: SettingScope) => void;
  settings: LoadedSettings;
  initialErrorMessage?: string | null;
}

function parseDefaultAuthType(
  defaultAuthType: string | undefined,
): AuthType | null {
  if (
    defaultAuthType &&
    Object.values(AuthType).includes(defaultAuthType as AuthType)
  ) {
    return defaultAuthType as AuthType;
  }
  return null;
}

export function AuthDialog({
  onSelect,
  settings,
  initialErrorMessage,
}: AuthDialogProps): React.JSX.Element {
  const [errorMessage, setErrorMessage] = useState<string | null>(
    initialErrorMessage || null,
  );
  const [showOpenAIKeyPrompt, setShowOpenAIKeyPrompt] = useState(false);
  const [showSIILoginPrompt, setShowSIILoginPrompt] = useState(false);
  const [siiLoginError, setSIILoginError] = useState<string | null>(null);
  const [openaiLoginError, setOpenAILoginError] = useState<string | null>(null);
  const [showSIIConfigResult, setShowSIIConfigResult] = useState(false);
  const [siiConfigResultMessage, setSIIConfigResultMessage] = useState('');
  const [showOpenAIConfigResult, setShowOpenAIConfigResult] = useState(false);
  const [openaiConfigResultMessage, setOpenAIConfigResultMessage] = useState('');
  const items = [
    { label: 'OpenAI', value: AuthType.USE_OPENAI },
    { label: 'SII Account', value: AuthType.USE_SII },
  ];

  const initialAuthIndex = Math.max(
    0,
    items.findIndex((item) => {
      if (settings.merged.selectedAuthType) {
        return item.value === settings.merged.selectedAuthType;
      }

      const defaultAuthType = parseDefaultAuthType(
        process.env.GEMINI_DEFAULT_AUTH_TYPE,
      );
      if (defaultAuthType) {
        return item.value === defaultAuthType;
      }

      if (process.env.GEMINI_API_KEY) {
        return item.value === AuthType.USE_GEMINI;
      }

      return item.value === AuthType.LOGIN_WITH_GOOGLE;
    }),
  );

  const handleAuthSelect = (authMethod: AuthType) => {
    const error = validateAuthMethod(authMethod);
    if (error) {
      if (
        authMethod === AuthType.USE_OPENAI &&
        (!process.env.SII_OPENAI_API_KEY || !process.env.SII_OPENAI_MODEL)
      ) {
        // 显示 OpenAI 配置输入界面，在保存前验证 API 密钥
        setShowOpenAIKeyPrompt(true);
        setErrorMessage(null);
        setOpenAILoginError(null); // 清除之前的 OpenAI 登录错误
      } else if (
        authMethod === AuthType.USE_SII &&
        (!process.env.SII_USERNAME || !process.env.SII_PASSWORD)
      ) {
        setShowSIILoginPrompt(true);
        setErrorMessage(null);
        setSIILoginError(null); // 清除之前的 SII 登录错误
      } else {
        setErrorMessage(error);
      }
    } else {
      // 如果没有错误，说明环境变量已经配置好了，直接选择认证方式
      setErrorMessage(null);
      onSelect(authMethod, SettingScope.User);
    }
  };

  const handleOpenAIKeySubmit = async (
    apiKey: string,
    baseUrl: string,
    model: string,
  ) => {
    try {
      // 首先验证 API 密钥
      console.log('[DEBUG] Validating OpenAI API key before saving...');

      // 创建临时的 OpenAI 客户端进行验证
      const { default: OpenAI } = await import('openai');
      const testClient = new OpenAI({
        apiKey,
        baseURL: baseUrl || undefined,
        timeout: 30000, // 30秒超时
        maxRetries: 1,
      });

      try {
        // 尝试调用 models.list() 来验证 API 密钥
        const response = await testClient.models.list();
        if (!response || !response.data) {
          throw new Error('Invalid API response');
        }
        console.log('[DEBUG] OpenAI API key validation successful');

        // 清除错误消息
        setOpenAILoginError(null);
      } catch (validationError: any) {
        console.log(
          '[DEBUG] OpenAI API key validation failed:',
          validationError,
        );
        let errorMessage = 'API key validation failed';

        if (validationError?.status === 401) {
          errorMessage = 'Invalid API key. Please check your OpenAI API key.';
        } else if (validationError?.status === 403) {
          errorMessage =
            'API access forbidden. Please check your API key permissions.';
        } else if (validationError?.status === 429) {
          errorMessage = 'Rate limit exceeded. Please try again later.';
        } else if (validationError?.message?.includes('timeout')) {
          errorMessage =
            'Connection timeout. Please check your internet connection.';
        } else if (validationError?.message) {
          errorMessage = `Validation failed: ${validationError.message}`;
        }

        // 显示错误并保持在输入界面
        setOpenAILoginError(errorMessage);
        return;
      }

      // 验证成功，准备环境变量进行持久化
      const envVars: Record<string, string> = {
        SII_OPENAI_API_KEY: apiKey,
        SII_OPENAI_MODEL: model,
      };

      if (baseUrl) {
        envVars.SII_OPENAI_BASE_URL = baseUrl;
      }

      // 设置当前会话的环境变量（确保立即生效）
      Object.entries(envVars).forEach(([key, value]) => {
        process.env[key] = value;
      });

      // 也调用原有的设置函数以保持兼容性
      setOpenAIApiKey(apiKey);
      setOpenAIBaseUrl(baseUrl);
      setOpenAIModel(model);

      // 持久化配置到配置文件
      const persistResult =
        await ConfigPersistenceManager.persistSIIEnvironmentVariables(envVars);

      // 立即同步所有 SII 环境变量到 process.env（确保全局一致性）
      try {
        const { EnvFileManager } = await import('@gair/sii-cli-core');
        const syncResult = EnvFileManager.syncAllSIIVariablesToProcessEnv();
        if (syncResult.success && syncResult.syncedVars.length > 0) {
          console.log(`[INFO] Synced ${syncResult.syncedVars.length} SII variables to process.env`);
        }
      } catch (syncError) {
        console.warn('[WARN] Failed to sync SII variables to process.env:', syncError);
      }

      let resultMessage = '[OK] Configuration completed!\n\n';

      if (persistResult.success) {
        console.log(`[INFO] OpenAI configuration persisted to: ${persistResult.filePath}`);
        resultMessage += `[OK] Configuration saved to: ${persistResult.filePath}\n\n`;

        // 验证配置文件并提供重启提示
        try {
          const refreshResult =
            await ConfigPersistenceManager.autoRefreshEnvironment(
              persistResult.filePath!,
            );
          if (refreshResult.success) {
            console.log(
              `[INFO] Configuration validated: ${refreshResult.method}`,
            );
            resultMessage += `[OK] ${refreshResult.method}\n\n`;
            resultMessage += `[IMPORTANT] Please restart your terminal or run the following command to apply the configuration:\n`;
            resultMessage += `${persistResult.manualCommand}\n\n`;
            resultMessage += `[NOTE] Environment variables are active in current session but need terminal restart for persistence.\n\n`;
          } else {
            console.log(
              `[WARN] Configuration validation failed: ${refreshResult.error}`,
            );
            resultMessage += `[WARN] Configuration validation failed: ${refreshResult.error}\n\n`;
            resultMessage += `Please manually reload configuration: ${persistResult.manualCommand}\n\n`;
            resultMessage += `Or restart your terminal to apply the configuration.\n\n`;
          }
        } catch (error) {
          console.log(`[WARN] Error during configuration validation: ${error}`);
          resultMessage += `[WARN] Error during configuration validation: ${error}\n\n`;
          resultMessage += `Please manually reload configuration: ${persistResult.manualCommand}\n\n`;
        }
      } else {
        console.log(`[WARN] Configuration persistence failed: ${persistResult.error}`);
        resultMessage += `[WARN] Auto-save failed, please set manually:\n\n`;
        resultMessage += `${persistResult.manualCommand}\n\n`;
      }

      // 显示配置结果界面
      setOpenAIConfigResultMessage(resultMessage);
      setShowOpenAIKeyPrompt(false);
      setShowOpenAIConfigResult(true);
    } catch (error) {
      console.error('[ERROR] Error during OpenAI configuration save:', error);
      // 即使持久化失败，也显示错误信息
      setOpenAIConfigResultMessage(`[ERROR] Configuration save failed: ${error}\n\nPlease set environment variables manually.`);
      setShowOpenAIKeyPrompt(false);
      setShowOpenAIConfigResult(true);
    }
  };

  const handleOpenAIKeyCancel = () => {
    setShowOpenAIKeyPrompt(false);
    setErrorMessage('OpenAI API key is required to use OpenAI authentication.');
  };

  const handleSIILoginSubmit = async (
    username: string,
    password: string,
  ) => {
    try {
      // 使用默认的 baseUrl 和 model
      const baseUrl = SII_DEFAULTS.BASE_URL;
      const model = SII_DEFAULTS.MODEL;

      console.log(`[DEBUG] SII login attempt - URL: ${baseUrl}/auth/login`);
      console.log(`[DEBUG] SII login attempt - Username: ${username}`);
      console.log(
        `[DEBUG] SII login attempt - Password length: ${password.length}`,
      );

      // Test login to validate credentials
      const requestBody = `username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`;
      console.log(`[DEBUG] SII login request body: ${requestBody}`);

      const response = await fetch(`${baseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: requestBody,
      });

      console.log(`[DEBUG] SII login response status: ${response.status}`);
      console.log(
        `[DEBUG] SII login response headers:`,
        Object.fromEntries(response.headers.entries()),
      );

      if (response.ok) {
        const data = await response.json();
        console.log(`[DEBUG] SII login response data:`, data);

        // Verify we got a valid access_token
        if (data.access_token) {
          console.log(`[DEBUG] SII login successful, saving credentials`);

          // 清除错误消息
          setSIILoginError(null);

          // 准备环境变量进行持久化
          const envVars: Record<string, string> = {
            SII_USERNAME: username,
            SII_PASSWORD: password,
            SII_OPENAI_MODEL: model, // 使用相同的模型环境变量
          };

          if (baseUrl) {
            envVars.SII_BASE_URL = baseUrl;
          }

          // 设置当前会话的环境变量（确保立即生效）
          Object.entries(envVars).forEach(([key, value]) => {
            process.env[key] = value;
          });

          // Save credentials for later token acquisition (这个函数也会设置环境变量，但为了确保一致性，我们先手动设置)
          setSIICredentials(username, password, baseUrl);

          // 也设置模型环境变量
          setOpenAIModel(model);

          // 持久化配置到全局配置文件
          try {
            // 优先使用 .env 文件（全局配置）
            const { EnvFileManager } = await import('@gair/sii-cli-core');
            const envResult = await EnvFileManager.writeEnvFile(envVars, undefined, {
              merge: true,
              backup: true,
              comment: 'SII CLI Global Configuration',
              useGlobal: true // 使用全局配置路径
            });

            let persistResult;
            if (envResult.success) {
              persistResult = {
                success: true,
                filePath: envResult.filePath,
                content: envResult.content,
                manualCommand: `# Global configuration saved to ${envResult.filePath}`
              };
            } else {
              // 如果 .env 文件写入失败，fallback 到传统方式
              persistResult = await ConfigPersistenceManager.persistSIIEnvironmentVariables(
                envVars,
                false // 不优先使用 .env 文件
              );
            }

            // 立即同步所有 SII 环境变量到 process.env（确保全局一致性）
            try {
              const syncResult = EnvFileManager.syncAllSIIVariablesToProcessEnv();
              if (syncResult.success && syncResult.syncedVars.length > 0) {
                console.log(`[INFO] Synced ${syncResult.syncedVars.length} SII variables to process.env`);
              }
            } catch (syncError) {
              console.warn('[WARN] Failed to sync SII variables to process.env:', syncError);
            }

            let resultMessage = '[OK] Configuration completed!\n\n';

            if (persistResult.success) {
              console.log(
                `[INFO] SII configuration persisted to: ${persistResult.filePath}`,
              );
              resultMessage += `[OK] Configuration saved to: ${persistResult.filePath}\n\n`;

              // 验证配置文件并提供重启提示
              try {
                const refreshResult =
                  await ConfigPersistenceManager.autoRefreshEnvironment(
                    persistResult.filePath!,
                  );
                if (refreshResult.success) {
                  console.log(
                    `[INFO] Configuration validated: ${refreshResult.method}`,
                  );
                  resultMessage += `[OK] ${refreshResult.method}\n\n`;
                  resultMessage += `[IMPORTANT] Please restart your terminal or run the following command to apply the configuration:\n`;
                  resultMessage += `${persistResult.manualCommand}\n\n`;
                  resultMessage += `[NOTE] Environment variables are active in current session but need terminal restart for persistence.\n\n`;
                } else {
                  console.log(
                    `[WARN] Configuration validation failed: ${refreshResult.error}`,
                  );
                  resultMessage += `[WARN] Configuration validation failed: ${refreshResult.error}\n\n`;
                  resultMessage += `Please manually reload configuration: ${persistResult.manualCommand}\n\n`;
                  resultMessage += `Or restart your terminal to apply the configuration.\n\n`;
                }
              } catch (error) {
                console.log(
                  `[WARN] Error during configuration validation: ${error}`,
                );
                resultMessage += `[WARN] Error during configuration validation: ${error}\n\n`;
                resultMessage += `Please manually reload configuration: ${persistResult.manualCommand}\n\n`;
              }
            } else {
              console.log(
                `[WARN] Configuration persistence failed: ${persistResult.error}`,
              );
              resultMessage += `[WARN] Auto-save failed, please set manually:\n\n`;
              resultMessage += `${persistResult.manualCommand}\n\n`;
            }

            // 显示配置结果界面
            setSIIConfigResultMessage(resultMessage);
            setShowSIILoginPrompt(false);
            setShowSIIConfigResult(true);
          } catch (error) {
            console.error(
              '[ERROR] Error during SII configuration save:',
              error,
            );
            // 即使持久化失败，也显示错误信息
            setSIIConfigResultMessage(
              `[ERROR] Configuration save failed: ${error}\n\nPlease set environment variables manually.`,
            );
            setShowSIILoginPrompt(false);
            setShowSIIConfigResult(true);
          }
        } else {
          console.log(`[DEBUG] SII login failed: No access_token in response`);
          setSIILoginError(
            'Invalid response format. Please check your credentials and try again.',
          );
          // 保持在登录界面，不关闭提示框
          return;
        }
      } else {
        const errorText = await response.text();
        console.log(
          `[DEBUG] SII login failed with status ${response.status}: ${errorText}`,
        );
        setSIILoginError(
          `Login failed (${response.status}): ${errorText || 'Please check your credentials and try again.'}`,
        );
        // 保持在登录界面，不关闭提示框
        return;
      }
    } catch (error) {
      console.log(`[DEBUG] SII login error:`, error);
      setSIILoginError(
        'Login failed. Please check your connection and credentials.',
      );
      // 保持在登录界面，不关闭提示框
      return;
    }
  };

  const handleSIILoginCancel = () => {
    setShowSIILoginPrompt(false);
    setErrorMessage('SII credentials are required to use SII authentication.');
  };

  const handleOpenAIConfigResultClose = () => {
    setShowOpenAIConfigResult(false);
    // 配置已完成，直接完成认证流程而不触发旧的配置对话框
    onSelect(AuthType.USE_OPENAI, SettingScope.User);
  };

  const handleSIIConfigResultClose = () => {
    setShowSIIConfigResult(false);
    onSelect(AuthType.USE_SII, SettingScope.User);
  };

  useInput((_input, key) => {
    if (showOpenAIKeyPrompt || showSIILoginPrompt) {
      return;
    }

    if (key.escape) {
      // Prevent exit if there is an error message.
      // This means they user is not authenticated yet.
      if (errorMessage) {
        return;
      }
      if (settings.merged.selectedAuthType === undefined) {
        // Prevent exiting if no auth method is set
        setErrorMessage(
          'You must select an auth method to proceed. Press Ctrl+C twice to exit.',
        );
        return;
      }
      onSelect(undefined, SettingScope.User);
    }
  });

  if (showOpenAIKeyPrompt) {
    return (
      <OpenAIKeyPrompt
        onSubmit={handleOpenAIKeySubmit}
        onCancel={handleOpenAIKeyCancel}
        errorMessage={openaiLoginError || undefined}
      />
    );
  }

  if (showOpenAIConfigResult) {
    return (
      <OpenAIConfigResult
        resultMessage={openaiConfigResultMessage}
        onClose={handleOpenAIConfigResultClose}
      />
    );
  }

  if (showSIILoginPrompt) {
    return (
      <SIILoginPrompt
        onSubmit={handleSIILoginSubmit}
        onCancel={handleSIILoginCancel}
        errorMessage={siiLoginError || undefined}
      />
    );
  }

  if (showSIIConfigResult) {
    return (
      <SIILoginConfigResult
        resultMessage={siiConfigResultMessage}
        onClose={handleSIIConfigResultClose}
      />
    );
  }

  return (
    <Box
      borderStyle="round"
      borderColor={Colors.Gray}
      flexDirection="column"
      padding={1}
      width="100%"
    >
      <Text bold>Get started</Text>
      <Box marginTop={1}>
        <Text>How would you like to authenticate for this project?</Text>
      </Box>
      <Box marginTop={1}>
        <RadioButtonSelect
          items={items}
          initialIndex={initialAuthIndex}
          onSelect={handleAuthSelect}
          isFocused={true}
        />
      </Box>
      {errorMessage && (
        <Box marginTop={1}>
          <Text color={Colors.AccentRed}>{errorMessage}</Text>
        </Box>
      )}
      <Box marginTop={1}>
        <Text color={Colors.AccentPurple}>(Use Enter to Set Auth)</Text>
      </Box>
      {/* <Box marginTop={1}>
        <Text>Terms of Services and Privacy Notice for SII Cli / SII Cli 服务条款与隐私声明</Text>
      </Box> */}
      <Box marginTop={1}>
        <Text>If you don't have an SII Account, you can register at: / 如果您还没有 SII Account（SII 账户），可以在下面的网址注册：</Text>
      </Box>
      <Box marginTop={1}>
        <Text color={Colors.AccentBlue}>{'https://opensii.ai'}</Text>
      </Box>
    </Box>
  );
}
