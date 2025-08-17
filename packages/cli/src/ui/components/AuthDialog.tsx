/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { AuthType } from '@gair/sii-cli-core';
import { Box, Text, useInput } from 'ink';
import React, { useState } from 'react';
import {
  setDAIRCredentials,
  setOpenAIApiKey,
  setOpenAIBaseUrl,
  setOpenAIModel,
  validateAuthMethod,
} from '../../config/auth.js';
import { LoadedSettings, SettingScope } from '../../config/settings.js';
import { Colors } from '../colors.js';
import { DAIRLoginPrompt } from './DAIRLoginPrompt.js';
import { OpenAIKeyPrompt } from './OpenAIKeyPrompt.js';
import { RadioButtonSelect } from './shared/RadioButtonSelect.js';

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
  const [showDAIRLoginPrompt, setShowDAIRLoginPrompt] = useState(false);
  const items = [
    { label: 'OpenAI', value: AuthType.USE_OPENAI },
    { label: 'SII Account', value: AuthType.USE_DAIR },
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
        !process.env.SII_OPENAI_API_KEY
      ) {
        // 对于 OpenAI 认证，直接选择该认证方式并让 SII 配置对话框处理配置
        // 这确保与 SII CLI 环境变量命名规范及配置系统保持一致
        setErrorMessage(null);
        onSelect(authMethod, SettingScope.User);
      } else if (
        authMethod === AuthType.USE_DAIR &&
        (!process.env.SII_DAIR_USERNAME || !process.env.SII_DAIR_PASSWORD)
      ) {
        setShowDAIRLoginPrompt(true);
        setErrorMessage(null);
      } else {
        setErrorMessage(error);
      }
    } else {
      // 如果没有错误，说明环境变量已经配置好了，直接选择认证方式
      setErrorMessage(null);
      onSelect(authMethod, SettingScope.User);
    }
  };

  const handleOpenAIKeySubmit = (
    apiKey: string,
    baseUrl: string,
    model: string,
  ) => {
    setOpenAIApiKey(apiKey);
    setOpenAIBaseUrl(baseUrl);
    setOpenAIModel(model);
    setShowOpenAIKeyPrompt(false);
    onSelect(AuthType.USE_OPENAI, SettingScope.User);
  };

  const handleOpenAIKeyCancel = () => {
    setShowOpenAIKeyPrompt(false);
    setErrorMessage('OpenAI API key is required to use OpenAI authentication.');
  };

  const handleDAIRLoginSubmit = async (
    username: string,
    password: string,
    baseUrl: string,
  ) => {
    try {
      console.log(`[DEBUG] DAIR login attempt - URL: ${baseUrl}/auth/login`);
      console.log(`[DEBUG] DAIR login attempt - Username: ${username}`);
      console.log(
        `[DEBUG] DAIR login attempt - Password length: ${password.length}`,
      );

      // Test login to validate credentials
      const requestBody = `username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`;
      console.log(`[DEBUG] DAIR login request body: ${requestBody}`);

      const response = await fetch(`${baseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: requestBody,
      });

      console.log(`[DEBUG] DAIR login response status: ${response.status}`);
      console.log(
        `[DEBUG] DAIR login response headers:`,
        Object.fromEntries(response.headers.entries()),
      );

      if (response.ok) {
        const data = await response.json();
        console.log(`[DEBUG] DAIR login response data:`, data);

        // Verify we got a valid access_token
        if (data.access_token) {
          console.log(`[DEBUG] DAIR login successful, saving credentials`);
          // Save credentials for later token acquisition
          setDAIRCredentials(username, password, baseUrl);
          setShowDAIRLoginPrompt(false);
          onSelect(AuthType.USE_DAIR, SettingScope.User);
        } else {
          console.log(`[DEBUG] DAIR login failed: No access_token in response`);
          setErrorMessage('DAIR login failed: Invalid response format.');
        }
      } else {
        const errorText = await response.text();
        console.log(
          `[DEBUG] DAIR login failed with status ${response.status}: ${errorText}`,
        );
        setErrorMessage(
          `DAIR login failed (${response.status}): ${errorText || 'Please check your credentials.'}`,
        );
      }
    } catch (error) {
      console.log(`[DEBUG] DAIR login error:`, error);
      setErrorMessage(
        'DAIR login failed. Please check your connection and credentials.',
      );
    }
  };

  const handleDAIRLoginCancel = () => {
    setShowDAIRLoginPrompt(false);
    setErrorMessage(
      'DAIR credentials are required to use DAIR authentication.',
    );
  };

  useInput((_input, key) => {
    if (showOpenAIKeyPrompt || showDAIRLoginPrompt) {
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
      />
    );
  }

  if (showDAIRLoginPrompt) {
    return (
      <DAIRLoginPrompt
        onSubmit={handleDAIRLoginSubmit}
        onCancel={handleDAIRLoginCancel}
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
      <Box marginTop={1}>
        <Text>Terms of Services and Privacy Notice for SII Cli</Text>
      </Box>
      <Box marginTop={1}>
        <Text color={Colors.AccentBlue}>
          {'https://github.com/GAIR-NLP/sii-cli/blob/main/README.md'}
        </Text>
      </Box>
    </Box>
  );
}
