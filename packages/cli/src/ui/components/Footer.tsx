/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { shortenPath, tildeifyPath, tokenLimit } from '@gair/sii-cli-core';
import { Box, Text } from 'ink';
import Gradient from 'ink-gradient';
import process from 'node:process';
import React from 'react';
import { Colors } from '../colors.js';
import { SessionStatsState } from '../contexts/SessionContext.js';
import { ConsoleSummaryDisplay } from './ConsoleSummaryDisplay.js';
import { MemoryUsageDisplay } from './MemoryUsageDisplay.js';
import { FooterNotificationIndicator } from './NotificationDisplay.js';
import { SystemStatusIndicator } from './SystemStatusIndicator.js';

interface FooterProps {
  model: string;
  targetDir: string;
  branchName?: string;
  debugMode: boolean;
  debugMessage: string;
  corgiMode: boolean;
  errorCount: number;
  showErrorDetails: boolean;
  showMemoryUsage?: boolean;
  promptTokenCount: number;
  nightly: boolean;
  vimMode?: string;
  sessionStats?: SessionStatsState;
  authStatus?: any;
}

export const Footer: React.FC<FooterProps> = ({
  model,
  targetDir,
  branchName,
  debugMode,
  debugMessage,
  corgiMode,
  errorCount,
  showErrorDetails,
  showMemoryUsage,
  promptTokenCount,
  nightly,
  vimMode,
  sessionStats,
  authStatus,
}) => {
  const limit = tokenLimit(model);
  const percentage = promptTokenCount / limit;

  // Calculate cumulative input and output tokens
  const totalInputTokens = sessionStats
    ? Object.values(sessionStats.metrics.models).reduce(
        (acc, model) => acc + model.tokens.prompt,
        0,
      )
    : 0;
  const totalOutputTokens = sessionStats
    ? Object.values(sessionStats.metrics.models).reduce(
        (acc, model) => acc + model.tokens.candidates,
        0,
      )
    : 0;

  return (
    <Box justifyContent="space-between" width="100%">
      <Box>
        {vimMode && <Text color={Colors.Gray}>[{vimMode}] </Text>}
        {nightly ? (
          <Gradient colors={Colors.GradientColors}>
            <Text>
              {shortenPath(tildeifyPath(targetDir), 70)}
              {branchName && <Text> ({branchName}*)</Text>}
            </Text>
          </Gradient>
        ) : (
          <Text color={Colors.LightBlue}>
            {shortenPath(tildeifyPath(targetDir), 70)}
            {branchName && <Text color={Colors.Gray}> ({branchName}*)</Text>}
          </Text>
        )}
        {debugMode && (
          <Text color={Colors.AccentRed}>
            {' ' + (debugMessage || '--debug')}
          </Text>
        )}
      </Box>

      {/* Middle Section: Centered Sandbox Info */}
      <Box
        flexGrow={1}
        alignItems="center"
        justifyContent="center"
        display="flex"
      >
        {process.env.SANDBOX && process.env.SANDBOX !== 'sandbox-exec' ? (
          <Text color="green">
            {process.env.SANDBOX.replace(/^gemini-(?:cli-)?/, '')}
          </Text>
        ) : process.env.SANDBOX === 'sandbox-exec' ? (
          <Text color={Colors.AccentYellow}>
            macOS Seatbelt{' '}
            <Text color={Colors.Gray}>({process.env.SEATBELT_PROFILE})</Text>
          </Text>
        ) : (
          <Text color={Colors.AccentRed}>
            no sandbox <Text color={Colors.Gray}>(see /docs)</Text>
          </Text>
        )}
      </Box>

      {/* Right Section: System Status, Auth Status, Model Label and Console Summary */}
      <Box alignItems="center">
        <SystemStatusIndicator />
        <FooterNotificationIndicator />
        {authStatus && (
          <Text
            color={
              authStatus.connectionStatus === 'checking'
                ? Colors.AccentYellow
                : authStatus.isAuthenticated &&
                    authStatus.connectionStatus === 'connected'
                  ? Colors.AccentGreen
                  : Colors.AccentRed
            }
          >
            {authStatus.connectionStatus === 'checking'
              ? `[CHECKING] Status: 正在检查${authStatus.method ? ` ${authStatus.method}` : ''}...`
              : authStatus.isAuthenticated
                ? `[OK] Status: ${authStatus.method}${authStatus.username ? ` (${authStatus.username})` : ''}`
                : `[FAIL] Status: ${authStatus.method || 'Unknown'}${authStatus.error ? ` - ${authStatus.error}` : ''}`}
            <Text color={Colors.Gray}> | </Text>
          </Text>
        )}
        <Text color={Colors.AccentBlue}>
          {' '}
          {model}{' '}
          <Text color={Colors.Gray}>
            ({((1 - percentage) * 100).toFixed(0)}% context left | In:{' '}
            {totalInputTokens.toLocaleString()} | Out:{' '}
            {totalOutputTokens.toLocaleString()})
          </Text>
        </Text>
        {corgiMode && (
          <Text>
            <Text color={Colors.Gray}>| </Text>
            <Text color={Colors.AccentRed}>▼</Text>
            <Text color={Colors.Foreground}>(´</Text>
            <Text color={Colors.AccentRed}>ᴥ</Text>
            <Text color={Colors.Foreground}>`)</Text>
            <Text color={Colors.AccentRed}>▼ </Text>
          </Text>
        )}
        {!showErrorDetails && errorCount > 0 && (
          <Box>
            <Text color={Colors.Gray}>| </Text>
            <ConsoleSummaryDisplay errorCount={errorCount} />
          </Box>
        )}
        {showMemoryUsage && <MemoryUsageDisplay />}
      </Box>
    </Box>
  );
};
