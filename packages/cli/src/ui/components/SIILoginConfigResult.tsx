/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Box, Text } from 'ink';
import React from 'react';
import { Colors } from '../colors.js';
import { Key, useKeypress } from '../hooks/useKeypress.js';

interface SIILoginConfigResultProps {
  /** 配置结果消息 */
  resultMessage: string;
  /** 关闭对话框回调 */
  onClose: () => void;
}

/**
 * SII 登录配置结果显示组件
 * 显示配置保存的详细结果信息
 */
export const SIILoginConfigResult: React.FC<SIILoginConfigResultProps> = ({
  resultMessage,
  onClose,
}) => {
  const handleKeypress = (key: Key) => {
    if (key.name === 'return' || key.name === 'escape') {
      onClose();
    }
  };

  useKeypress(handleKeypress, { isActive: true });

  return (
    <Box
      flexDirection="column"
      padding={1}
      borderStyle="round"
      borderColor={Colors.AccentBlue}
      width="100%"
    >
      <Box marginBottom={1}>
        <Text color={Colors.AccentBlue} bold>
          SII Account Configuration
        </Text>
      </Box>

      <Box flexDirection="column" marginBottom={1}>
        {resultMessage.split('\n').map((line, index) => (
          <Box key={index}>
            <Text>{line}</Text>
          </Box>
        ))}
      </Box>

      <Box marginTop={1}>
        <Text color={Colors.Gray}>Press Enter to continue...</Text>
      </Box>
    </Box>
  );
};
