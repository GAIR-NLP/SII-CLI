/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Box, Text } from 'ink';
import React, { useCallback, useEffect, useState } from 'react';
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

  // Per-field cursor positions for richer editing (left/right/home/end/delete)
  const [usernameCursor, setUsernameCursor] = useState(0);
  const [passwordCursor, setPasswordCursor] = useState(0);
  const [baseUrlCursor, setBaseUrlCursor] = useState(0);
  const [modelCursor, setModelCursor] = useState(0);

  type Field = 'username' | 'password' | 'baseUrl' | 'model';

  // Initialize baseUrl cursor to end on mount (since baseUrl has a default)
  useEffect(() => {
    setBaseUrlCursor(baseUrl.length);
  }, []);

  const getValueForField = (field: Field): string => {
    switch (field) {
      case 'username':
        return username;
      case 'password':
        return password;
      case 'baseUrl':
        return baseUrl;
      case 'model':
        return model;
    }
  };

  const setValueForField = (field: Field, value: string) => {
    switch (field) {
      case 'username':
        setUsername(value);
        break;
      case 'password':
        setPassword(value);
        break;
      case 'baseUrl':
        setBaseUrl(value);
        break;
      case 'model':
        setModel(value);
        break;
    }
  };

  const getCursorForField = (field: Field): number => {
    switch (field) {
      case 'username':
        return usernameCursor;
      case 'password':
        return passwordCursor;
      case 'baseUrl':
        return baseUrlCursor;
      case 'model':
        return modelCursor;
    }
  };

  const setCursorForField = (field: Field, pos: number) => {
    const len = getValueForField(field).length;
    const clamped = Math.max(0, Math.min(pos, len));
    switch (field) {
      case 'username':
        setUsernameCursor(clamped);
        break;
      case 'password':
        setPasswordCursor(clamped);
        break;
      case 'baseUrl':
        setBaseUrlCursor(clamped);
        break;
      case 'model':
        setModelCursor(clamped);
        break;
    }
  };

  const moveFocusTo = (field: Field) => {
    setCurrentField(field);
    // Place cursor at the end of the target field for convenience
    const len = getValueForField(field).length;
    setCursorForField(field, len);
  };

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
          'delete',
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
          const field = currentField;
          const value = getValueForField(field);
          const cursor = getCursorForField(field);
          const next = value.slice(0, cursor) + cleanInput + value.slice(cursor);
          setValueForField(field, next);
          setCursorForField(field, cursor + cleanInput.length);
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
          moveFocusTo('password');
          return;
        } else if (currentField === 'password') {
          moveFocusTo('baseUrl');
          return;
        } else if (currentField === 'baseUrl') {
          moveFocusTo('model');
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
            moveFocusTo('username');
          }
        }
        return;
      }

      if (key.name === 'escape') {
        onCancel();
        return;
      }

      if (key.name === 'backspace') {
        const field = currentField;
        const value = getValueForField(field);
        const cursor = getCursorForField(field);
        if (cursor > 0) {
          const next = value.slice(0, cursor - 1) + value.slice(cursor);
          setValueForField(field, next);
          setCursorForField(field, cursor - 1);
        }
        return;
      }

      if (key.name === 'delete') {
        const field = currentField;
        const value = getValueForField(field);
        const cursor = getCursorForField(field);
        if (cursor < value.length) {
          const next = value.slice(0, cursor) + value.slice(cursor + 1);
          setValueForField(field, next);
        }
        return;
      }

      if (key.name === 'tab' || key.name === 'down') {
        if (currentField === 'username') {
          moveFocusTo('password');
        } else if (currentField === 'password') {
          moveFocusTo('baseUrl');
        } else if (currentField === 'baseUrl') {
          moveFocusTo('model');
        } else if (currentField === 'model') {
          moveFocusTo('username');
        }
        return;
      }

      if (key.name === 'up') {
        if (currentField === 'username') {
          moveFocusTo('model');
        } else if (currentField === 'password') {
          moveFocusTo('username');
        } else if (currentField === 'baseUrl') {
          moveFocusTo('password');
        } else if (currentField === 'model') {
          moveFocusTo('baseUrl');
        }
        return;
      }

      if (key.name === 'left') {
        const field = currentField;
        const cursor = getCursorForField(field);
        setCursorForField(field, cursor - 1);
        return;
      }

      if (key.name === 'right') {
        const field = currentField;
        const cursor = getCursorForField(field);
        setCursorForField(field, cursor + 1);
        return;
      }

      if (key.name === 'home') {
        const field = currentField;
        setCursorForField(field, 0);
        return;
      }

      if (key.name === 'end') {
        const field = currentField;
        const len = getValueForField(field).length;
        setCursorForField(field, len);
        return;
      }

      // Handle character input - only accept printable ASCII characters
    if (!key.ctrl && !key.meta && key.sequence && key.sequence.length === 1) {
        const char = key.sequence;
        const charCode = char.charCodeAt(0);
        if (charCode >= 32 && charCode <= 126) {
      const field = currentField;
      const value = getValueForField(field);
      const cursor = getCursorForField(field);
      const next = value.slice(0, cursor) + char + value.slice(cursor);
      setValueForField(field, next);
      setCursorForField(field, cursor + 1);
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
    usernameCursor,
    passwordCursor,
    baseUrlCursor,
    modelCursor,
    ],
  );

  useKeypress(handleKeypress, { isActive: true });

  // Helper to render a field with a visible caret when active
  const renderField = (field: Field, value: string, opts?: { mask?: boolean }) => {
    const isActive = currentField === field;
    const prefix = isActive ? '> ' : '  ';
    const plain = opts?.mask ? '*'.repeat(value.length) : value;
    if (!isActive) {
      return (
        <Text>
          {prefix}
          {plain || ' '}
        </Text>
      );
    }
    const cursor = getCursorForField(field);
    const clamped = Math.max(0, Math.min(cursor, plain.length));
    const before = plain.slice(0, clamped);
    const at = clamped < plain.length ? plain[clamped] : ' ';
    const after = clamped < plain.length ? plain.slice(clamped + 1) : '';
    return (
      <Text>
        {prefix}
        {before}
        <Text inverse>{at}</Text>
        {after}
      </Text>
    );
  };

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
  <Box flexGrow={1}>{renderField('username', username)}</Box>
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
  <Box flexGrow={1}>{renderField('password', password, { mask: true })}</Box>
      </Box>
      <Box marginTop={1} flexDirection="row">
        <Box width={12}>
          <Text
            color={currentField === 'baseUrl' ? Colors.AccentBlue : Colors.Gray}
          >
            Server URL:
          </Text>
        </Box>
  <Box flexGrow={1}>{renderField('baseUrl', baseUrl)}</Box>
      </Box>
      <Box marginTop={1} flexDirection="row">
        <Box width={12}>
          <Text
            color={currentField === 'model' ? Colors.AccentBlue : Colors.Gray}
          >
            Model:
          </Text>
        </Box>
  <Box flexGrow={1}>{renderField('model', model)}</Box>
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
