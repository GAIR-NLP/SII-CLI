/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Box, Text } from 'ink';
import React, { useCallback, useState } from 'react';
import { Colors } from '../colors.js';
import { Key, useKeypress } from '../hooks/useKeypress.js';

interface DAIRLoginPromptProps {
  onSubmit: (
    username: string,
    password: string,
    baseUrl: string,
    model: string,
  ) => void | Promise<void>;
  onCancel: () => void;
  errorMessage?: string;
}

export function DAIRLoginPrompt({
  onSubmit,
  onCancel,
  errorMessage,
}: DAIRLoginPromptProps): React.JSX.Element {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [baseUrl, setBaseUrl] = useState('https://hk.opensii.ai/backend');
  const [model, setModel] = useState('');
  const [currentField, setCurrentField] = useState<
    'username' | 'password' | 'baseUrl' | 'model'
  >('username');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleKeypress = useCallback(
    async (key: Key) => {
      // Filter out focus change sequences
      if (!key.sequence || key.sequence.length === 0) return;

      // Filter escape sequences that are not standard function keys
      if (key.sequence.startsWith('\x1b')) {
        const allowedEscapeKeys = [
          'escape',
          'up',
          'down',
          'left',
          'right',
          'tab',
          'home',
          'end',
          'pageup',
          'pagedown',
        ];
        if (!allowedEscapeKeys.includes(key.name)) {
          console.log(
            `[DEBUG] DAIRLoginPrompt filtered non-standard escape sequence: ${JSON.stringify(key.sequence)}, name: ${key.name}`,
          );
          return;
        }
      }

      // Filter focus change control sequences
      const focusChangeSequences = ['\x1b[O', '\x1b[I', '\x1bO', '\x1bI'];

      if (focusChangeSequences.some((seq) => key.sequence.startsWith(seq))) {
        console.log(
          `[DEBUG] DAIRLoginPrompt filtered focus change sequence: ${JSON.stringify(key.sequence)}`,
        );
        return;
      }

      // Handle paste operations
      if (key.paste) {
        let cleanInput = (key.sequence || '')
          .replace(/\u001b\[[0-9;]*[a-zA-Z]/g, '') // eslint-disable-line no-control-regex
          .replace(/\[200~/g, '')
          .replace(/\[201~/g, '')
          .replace(/^\[|~$/g, '');

        cleanInput = cleanInput
          .split('')
          .filter((ch) => ch.charCodeAt(0) >= 32)
          .join('');

        if (cleanInput.length > 0) {
          console.log(
            `[DEBUG] DAIRLoginPrompt handling paste: ${cleanInput.length} characters`,
          );
          if (currentField === 'username') {
            setUsername((prev) => prev + cleanInput);
          } else if (currentField === 'password') {
            setPassword((prev) => prev + cleanInput);
          } else if (currentField === 'baseUrl') {
            setBaseUrl((prev) => prev + cleanInput);
          }
        }
        return;
      }

      // Handle paste shortcuts
      if (
        (key.ctrl && key.sequence === 'v') ||
        (key.meta && key.sequence === 'v')
      ) {
        console.log(
          '[INFO] Paste shortcut detected. Use right-click menu or terminal paste function.',
        );
        return;
      }

      // Handle special keys
      if (key.name === 'return') {
        // 防止在提交过程中重复处理Enter键
        if (isSubmitting) {
          return;
        }

        if (currentField === 'username') {
          setCurrentField('password');
          return;
        } else if (currentField === 'password') {
          setCurrentField('baseUrl');
          return;
        } else if (currentField === 'baseUrl') {
          setCurrentField('model');
          return;
        } else if (currentField === 'model') {
          if (username.trim() && password.trim()) {
            setIsSubmitting(true);
            try {
              const result = onSubmit(
                username.trim(),
                password.trim(),
                baseUrl.trim(),
                model.trim(),
              );
              // 如果返回 Promise，等待完成
              if (result instanceof Promise) {
                await result;
              }
            } catch (error) {
              console.error('DAIR login submission failed:', error);
            } finally {
              setIsSubmitting(false);
            }
          } else {
            setCurrentField('username');
          }
        }
        return;
      }

      if (key.name === 'escape') {
        onCancel();
        return;
      }

      if (key.name === 'backspace') {
        if (currentField === 'username') {
          setUsername((prev) => prev.slice(0, -1));
        } else if (currentField === 'password') {
          setPassword((prev) => prev.slice(0, -1));
        } else if (currentField === 'baseUrl') {
          setBaseUrl((prev) => prev.slice(0, -1));
        } else if (currentField === 'model') {
          setModel((prev) => prev.slice(0, -1));
        }
        return;
      }

      if (key.name === 'tab' || key.name === 'down') {
        if (currentField === 'username') {
          setCurrentField('password');
        } else if (currentField === 'password') {
          setCurrentField('baseUrl');
        } else if (currentField === 'baseUrl') {
          setCurrentField('model');
        } else if (currentField === 'model') {
          setCurrentField('username');
        }
        return;
      }

      if (key.name === 'up') {
        if (currentField === 'username') {
          setCurrentField('model');
        } else if (currentField === 'password') {
          setCurrentField('username');
        } else if (currentField === 'baseUrl') {
          setCurrentField('password');
        } else if (currentField === 'model') {
          setCurrentField('baseUrl');
        }
        return;
      }

      // Handle character input - only accept printable ASCII characters
      if (!key.ctrl && !key.meta && key.sequence && key.sequence.length === 1) {
        const char = key.sequence;
        const charCode = char.charCodeAt(0);
        if (charCode >= 32 && charCode <= 126) {
          if (currentField === 'username') {
            setUsername((prev) => prev + char);
          } else if (currentField === 'password') {
            setPassword((prev) => prev + char);
          } else if (currentField === 'baseUrl') {
            setBaseUrl((prev) => prev + char);
          } else if (currentField === 'model') {
            setModel((prev) => prev + char);
          }
        } else {
          console.log(
            `[DEBUG] DAIRLoginPrompt filtered non-printable character: charCode=${charCode}, char=${JSON.stringify(char)}`,
          );
        }
      }
    },
    [
      currentField,
      username,
      password,
      baseUrl,
      model,
      onSubmit,
      onCancel,
      isSubmitting,
    ],
  );

  useKeypress(handleKeypress, { isActive: true });

  // Display password as asterisks for security
  const displayPassword = '*'.repeat(password.length);

  return (
    <Box
      borderStyle="round"
      borderColor={Colors.AccentBlue}
      flexDirection="column"
      padding={1}
      width="100%"
    >
      <Text bold color={Colors.AccentBlue}>
        SII Account Login
      </Text>
      <Box marginTop={1}>
        <Text>Please enter your SII account credentials to continue.</Text>
      </Box>
      <Box marginTop={1} flexDirection="row">
        <Box width={12}>
          <Text
            color={
              currentField === 'username' ? Colors.AccentBlue : Colors.Gray
            }
          >
            Username:
          </Text>
        </Box>
        <Box flexGrow={1}>
          <Text>
            {currentField === 'username' ? '> ' : '  '}
            {username || ' '}
          </Text>
        </Box>
      </Box>
      <Box marginTop={1} flexDirection="row">
        <Box width={12}>
          <Text
            color={
              currentField === 'password' ? Colors.AccentBlue : Colors.Gray
            }
          >
            Password:
          </Text>
        </Box>
        <Box flexGrow={1}>
          <Text>
            {currentField === 'password' ? '> ' : '  '}
            {displayPassword}
          </Text>
        </Box>
      </Box>
      <Box marginTop={1} flexDirection="row">
        <Box width={12}>
          <Text
            color={currentField === 'baseUrl' ? Colors.AccentBlue : Colors.Gray}
          >
            Server URL:
          </Text>
        </Box>
        <Box flexGrow={1}>
          <Text>
            {currentField === 'baseUrl' ? '> ' : '  '}
            {baseUrl}
          </Text>
        </Box>
      </Box>
      <Box marginTop={1} flexDirection="row">
        <Box width={12}>
          <Text
            color={currentField === 'model' ? Colors.AccentBlue : Colors.Gray}
          >
            Model:
          </Text>
        </Box>
        <Box flexGrow={1}>
          <Text>
            {currentField === 'model' ? '> ' : '  '}
            {model}
          </Text>
        </Box>
      </Box>
      {errorMessage && (
        <Box marginTop={1}>
          <Text color={Colors.AccentRed}>Error: {errorMessage}</Text>
        </Box>
      )}
      <Box marginTop={1}>
        <Text color={Colors.Gray}>
          {isSubmitting
            ? '[LOADING] Authenticating...'
            : 'Press Enter to continue, Tab/↑↓ to navigate, Esc to cancel'}
        </Text>
      </Box>
      <Box marginTop={1}>
        <Text color={Colors.Gray}>
          [TIP] Paste support: Right-click menu | Shift+Insert | Terminal native
          paste
        </Text>
      </Box>
    </Box>
  );
}
