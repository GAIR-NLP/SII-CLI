/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Box, Text } from 'ink';
import React from 'react';
import { Colors } from '../colors.js';
import {
  SystemStatus,
  useSystemStatus,
} from '../contexts/SystemStatusContext.js';

/**
 * Footer中的系统状态指示器
 * 显示持久的系统状态信息，如流式模式状态、网络状态等
 */
export const SystemStatusIndicator: React.FC = () => {
  const { statuses } = useSystemStatus();

  // 只显示持久状态
  const persistentStatuses = statuses.filter((status) => status.persistent);

  if (persistentStatuses.length === 0) {
    return null;
  }

  const getStatusColor = (level: SystemStatus['level']) => {
    switch (level) {
      case 'success':
        return Colors.AccentGreen;
      case 'warning':
        return Colors.AccentYellow;
      case 'error':
        return Colors.AccentRed;
      case 'info':
      default:
        return Colors.AccentBlue;
    }
  };

  const getStatusIcon = (
    type: SystemStatus['type'],
    level: SystemStatus['level'],
  ) => {
    switch (type) {
      case 'streaming':
        return level === 'success'
          ? '[STREAM]'
          : level === 'warning'
            ? '[RETRY]'
            : '[FAIL]';
      case 'auth':
        return level === 'success'
          ? '[AUTH]'
          : level === 'error'
            ? '[LOCKED]'
            : '[KEY]';
      case 'network':
        return level === 'success'
          ? '[NET]'
          : level === 'error'
            ? '[CONN]'
            : '[WARN]';
      case 'config':
        return '[CONFIG]';
      default:
        return '[INFO]';
    }
  };

  // 按优先级排序：error > warning > info > success
  const sortedStatuses = persistentStatuses.sort((a, b) => {
    const priority = { error: 4, warning: 3, info: 2, success: 1 };
    return priority[b.level] - priority[a.level];
  });

  // 只显示最重要的状态（最多2个）
  const displayStatuses = sortedStatuses.slice(0, 2);

  return (
    <Box alignItems="center">
      {displayStatuses.map((status, index) => (
        <React.Fragment key={status.id}>
          <Text color={getStatusColor(status.level)}>
            {getStatusIcon(status.type, status.level)} {status.title}
          </Text>
          {index < displayStatuses.length - 1 && (
            <Text color={Colors.Gray}> | </Text>
          )}
        </React.Fragment>
      ))}
      <Text color={Colors.Gray}> | </Text>
    </Box>
  );
};

/**
 * 详细的系统状态显示组件
 * 可以在需要时显示所有状态的详细信息
 */
export const DetailedSystemStatus: React.FC = () => {
  const { statuses } = useSystemStatus();

  if (statuses.length === 0) {
    return null;
  }

  const getStatusColor = (level: SystemStatus['level']) => {
    switch (level) {
      case 'success':
        return Colors.AccentGreen;
      case 'warning':
        return Colors.AccentYellow;
      case 'error':
        return Colors.AccentRed;
      case 'info':
      default:
        return Colors.AccentBlue;
    }
  };

  const getStatusIcon = (
    type: SystemStatus['type'],
    level: SystemStatus['level'],
  ) => {
    switch (type) {
      case 'streaming':
        return level === 'success'
          ? '[STREAM]'
          : level === 'warning'
            ? '[RETRY]'
            : '[FAIL]';
      case 'auth':
        return level === 'success'
          ? '[AUTH]'
          : level === 'error'
            ? '[LOCKED]'
            : '[KEY]';
      case 'network':
        return level === 'success'
          ? '[NET]'
          : level === 'error'
            ? '[CONN]'
            : '[WARN]';
      case 'config':
        return '[CONFIG]';
      default:
        return '[INFO]';
    }
  };

  // 按时间倒序排列，最新的在前
  const sortedStatuses = [...statuses].sort(
    (a, b) => b.timestamp.getTime() - a.timestamp.getTime(),
  );

  return (
    <Box flexDirection="column" width="100%">
      <Text color={Colors.AccentBlue} bold>
        📊 系统状态
      </Text>
      {sortedStatuses.map((status) => (
        <Box key={status.id} marginTop={1}>
          <Text color={getStatusColor(status.level)}>
            {getStatusIcon(status.type, status.level)} {status.title}
            {status.persistent && <Text color={Colors.Gray}> (持久)</Text>}
          </Text>
          {status.message && (
            <Box marginLeft={2}>
              <Text color={Colors.Gray}>{status.message}</Text>
            </Box>
          )}
          <Box marginLeft={2}>
            <Text color={Colors.Gray} dimColor>
              {status.timestamp.toLocaleTimeString()}
            </Text>
          </Box>
        </Box>
      ))}
    </Box>
  );
};
