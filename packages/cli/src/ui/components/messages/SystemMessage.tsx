/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Box, Text } from 'ink';
import { Colors } from '../../colors.js';
import { TerminalMessage, getMessageColor, getMessageIcon } from '../../utils/terminalMessages.js';

interface SystemMessageProps {
  message: TerminalMessage;
}

/**
 * 系统消息组件
 * 在聊天界面中显示系统状态变化和重要通知
 */
export const SystemMessage: React.FC<SystemMessageProps> = ({ message }) => {
  const color = getMessageColor(message.level);
  const icon = getMessageIcon(message.type, message.level);
  
  return (
    <Box
      flexDirection="column"
      marginY={1}
      paddingX={2}
      paddingY={1}
      borderStyle="round"
      borderColor={color}
      width="100%"
    >
      <Box alignItems="center" justifyContent="space-between">
        <Box alignItems="center">
          <Text color={color} bold>
            {icon} 系统消息
          </Text>
          <Box marginLeft={2}>
            <Text color={Colors.Gray}>
              [{message.type.toUpperCase()}]
            </Text>
          </Box>
        </Box>
        <Text color={Colors.Gray} dimColor>
          {message.timestamp.toLocaleTimeString()}
        </Text>
      </Box>
      
      <Box marginTop={1}>
        <Text color={Colors.Foreground}>
          {message.content}
        </Text>
      </Box>
      
      {message.persistent && (
        <Box marginTop={1}>
          <Text color={Colors.Gray} dimColor italic>
            此消息将保留在聊天历史中
          </Text>
        </Box>
      )}
    </Box>
  );
};

/**
 * 简化的系统消息组件（用于内联显示）
 */
export const InlineSystemMessage: React.FC<SystemMessageProps> = ({ message }) => {
  const color = getMessageColor(message.level);
  const icon = getMessageIcon(message.type, message.level);
  
  return (
    <Box alignItems="center" marginY={1}>
      <Text color={color}>
        {icon}
      </Text>
      <Box marginLeft={1}>
        <Text color={Colors.Gray}>
          [{message.timestamp.toLocaleTimeString()}]
        </Text>
      </Box>
      <Box marginLeft={2}>
        <Text color={Colors.Foreground}>
          {message.content}
        </Text>
      </Box>
    </Box>
  );
};
