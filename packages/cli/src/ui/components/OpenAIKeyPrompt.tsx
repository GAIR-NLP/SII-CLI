/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Box, Text } from 'ink';
import React, { useCallback, useState } from 'react';
import { Colors } from '../colors.js';
import { Key, useKeypress } from '../hooks/useKeypress.js';

interface OpenAIKeyPromptProps {
  onSubmit: (
    apiKey: string,
    baseUrl: string,
    model: string,
  ) => void | Promise<void>;
  onCancel: () => void;
  errorMessage?: string;
}

export function OpenAIKeyPrompt({
  onSubmit,
  onCancel,
  errorMessage,
}: OpenAIKeyPromptProps): React.JSX.Element {
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [model, setModel] = useState('');
  const [currentField, setCurrentField] = useState<
    'apiKey' | 'baseUrl' | 'model'
  >('apiKey');

  // 🔧 修复焦点切换导致的"OI"插入bug，并添加粘贴支持
  const handleKeypress = useCallback(
    async (key: Key) => {
      // 🛡️ 精确的焦点切换事件过滤 - 只过滤非用户输入的事件序列
      if (!key.sequence || key.sequence.length === 0) return;

      // � 过滤掉 escape 序列开头的非标准输入（这些通常是焦点切换产生的）
      // 但保留标准的功能键和用户真实输入
      if (key.sequence.startsWith('\x1b')) {
        // 允许标准的功能键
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
            `[DEBUG] OpenAIKeyPrompt 过滤掉非标准escape序列: ${JSON.stringify(key.sequence)}, name: ${key.name}`,
          );
          return;
        }
      }

      // � 过滤掉明显的焦点切换控制序列（但不过滤用户真实输入的字符）
      const focusChangeSequences = [
        '\x1b[O', // 焦点切换产生的序列
        '\x1b[I', // 焦点切换产生的序列
        '\x1bO', // 简化形式
        '\x1bI', // 简化形式
      ];

      // 只过滤明确的控制序列，不过滤单个字符
      if (focusChangeSequences.some((seq) => key.sequence.startsWith(seq))) {
        console.log(
          `[DEBUG] OpenAIKeyPrompt 过滤掉焦点切换序列: ${JSON.stringify(key.sequence)}`,
        );
        return;
      }

      // 📋 处理真正的粘贴操作 - 这是关键的粘贴功能实现
      if (key.paste) {
        // 处理终端粘贴：清理粘贴内容，过滤控制字符
        let cleanInput = (key.sequence || '')
          // 过滤 ESC 开头的控制序列（如 \u001b[200~、\u001b[201~ 等）
          .replace(/\u001b\[[0-9;]*[a-zA-Z]/g, '') // eslint-disable-line no-control-regex
          // 过滤粘贴开始标记 [200~
          .replace(/\[200~/g, '')
          // 过滤粘贴结束标记 [201~
          .replace(/\[201~/g, '')
          // 过滤单独的 [ 和 ~ 字符（可能是粘贴标记的残留）
          .replace(/^\[|~$/g, '');

        // 再过滤所有不可见字符（ASCII < 32，除了回车换行）
        cleanInput = cleanInput
          .split('')
          .filter((ch) => ch.charCodeAt(0) >= 32)
          .join('');

        if (cleanInput.length > 0) {
          console.log(
            `[DEBUG] OpenAIKeyPrompt 处理粘贴内容: ${cleanInput.length} 个字符`,
          );
          if (currentField === 'apiKey') {
            setApiKey((prev) => prev + cleanInput);
          } else if (currentField === 'baseUrl') {
            setBaseUrl((prev) => prev + cleanInput);
          } else if (currentField === 'model') {
            setModel((prev) => prev + cleanInput);
          }
        }
        return;
      }

      // [PASTE] 处理粘贴快捷键检测 (Ctrl+V 或 Cmd+V) - 提供用户指导
      if (
        (key.ctrl && key.sequence === 'v') ||
        (key.meta && key.sequence === 'v')
      ) {
        console.log(
          '[INFO] 检测到粘贴快捷键。在终端环境中，请使用右键菜单或终端的粘贴功能。',
        );
        return;
      }

      // [KEY] 处理特殊键
      if (key.name === 'return') {
        if (currentField === 'apiKey') {
          setCurrentField('baseUrl');
          return;
        } else if (currentField === 'baseUrl') {
          setCurrentField('model');
          return;
        } else if (currentField === 'model') {
          if (apiKey.trim()) {
            const result = onSubmit(
              apiKey.trim(),
              baseUrl.trim(),
              model.trim(),
            );
            // 如果返回 Promise，等待完成
            if (result instanceof Promise) {
              result.catch((error) => {
                console.error('OpenAI key submission failed:', error);
              });
            }
          } else {
            setCurrentField('apiKey');
          }
        }
        return;
      }

      if (key.name === 'escape') {
        onCancel();
        return;
      }

      if (key.name === 'backspace') {
        if (currentField === 'apiKey') {
          setApiKey((prev) => prev.slice(0, -1));
        } else if (currentField === 'baseUrl') {
          setBaseUrl((prev) => prev.slice(0, -1));
        } else if (currentField === 'model') {
          setModel((prev) => prev.slice(0, -1));
        }
        return;
      }

      if (key.name === 'tab' || key.name === 'down') {
        if (currentField === 'apiKey') {
          setCurrentField('baseUrl');
        } else if (currentField === 'baseUrl') {
          setCurrentField('model');
        } else if (currentField === 'model') {
          setCurrentField('apiKey');
        }
        return;
      }

      if (key.name === 'up') {
        if (currentField === 'apiKey') {
          setCurrentField('model');
        } else if (currentField === 'baseUrl') {
          setCurrentField('apiKey');
        } else if (currentField === 'model') {
          setCurrentField('baseUrl');
        }
        return;
      }

      // [VALID] 严格的字符输入验证 - 只接受可打印的ASCII字符
      if (!key.ctrl && !key.meta && key.sequence && key.sequence.length === 1) {
        const char = key.sequence;
        const charCode = char.charCodeAt(0);
        if (charCode >= 32 && charCode <= 126) {
          // 可打印ASCII范围
          if (currentField === 'apiKey') {
            setApiKey((prev) => prev + char);
          } else if (currentField === 'baseUrl') {
            setBaseUrl((prev) => prev + char);
          } else if (currentField === 'model') {
            setModel((prev) => prev + char);
          }
        } else {
          console.log(
            `[DEBUG] OpenAIKeyPrompt 过滤掉非可打印字符: charCode=${charCode}, char=${JSON.stringify(char)}`,
          );
        }
      }
    },
    [currentField, apiKey, baseUrl, model, onSubmit, onCancel],
  );

  useKeypress(handleKeypress, { isActive: true });

  return (
    <Box
      borderStyle="round"
      borderColor={Colors.AccentBlue}
      flexDirection="column"
      padding={1}
      width="100%"
    >
      <Text bold color={Colors.AccentBlue}>
        OpenAI Configuration Required
      </Text>
      <Box marginTop={1}>
        <Text>
          Please enter your OpenAI-Compatible configuration. 
        </Text>
      </Box>
      <Box marginTop={1} flexDirection="row">
        <Box width={12}>
          <Text
            color={currentField === 'apiKey' ? Colors.AccentBlue : Colors.Gray}
          >
            API Key:
          </Text>
        </Box>
        <Box flexGrow={1}>
          <Text>
            {currentField === 'apiKey' ? '> ' : '  '}
            {apiKey || ' '}
          </Text>
        </Box>
      </Box>
      <Box marginTop={1} flexDirection="row">
        <Box width={12}>
          <Text
            color={currentField === 'baseUrl' ? Colors.AccentBlue : Colors.Gray}
          >
            Base URL:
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
          Press Enter to continue, Tab/↑↓ to navigate, Esc to cancel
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
