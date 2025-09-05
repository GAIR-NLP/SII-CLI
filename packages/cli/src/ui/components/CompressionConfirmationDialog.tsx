/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Box, Text, useInput } from 'ink';
import React from 'react';
import { Colors } from '../colors.js';
import {
  RadioButtonSelect,
  RadioSelectItem,
} from './shared/RadioButtonSelect.js';

/**
 * Compression confirmation outcome
 */
export enum CompressionConfirmationOutcome {
  Compress = 'compress',
  Cancel = 'cancel',
  CompressAlways = 'compress_always',
}

/**
 * Compression confirmation dialog props
 */
export interface CompressionConfirmationDialogProps {
  /** Current token usage */
  currentTokens: number;
  /** Token limit for the model */
  tokenLimit: number;
  /** Estimated tokens that will be saved */
  estimatedSavings: number;
  /** Whether this is an urgent compression (80% threshold) */
  isUrgent: boolean;
  /** Callback when user makes a choice */
  onConfirm: (outcome: CompressionConfirmationOutcome) => void;
  /** Whether this dialog is focused */
  isFocused?: boolean;
  /** Terminal width for layout */
  terminalWidth: number;
}

/**
 * Compression confirmation dialog component
 * Provides user-friendly interface for context compression decisions
 */
export const CompressionConfirmationDialog: React.FC<
  CompressionConfirmationDialogProps
> = ({
  currentTokens,
  tokenLimit,
  estimatedSavings,
  isUrgent,
  onConfirm,
  isFocused = true,
  terminalWidth,
}) => {
  const childWidth = terminalWidth - 2; // 2 for padding
  const usage = (currentTokens / tokenLimit * 100).toFixed(1);

  useInput((_, key) => {
    if (!isFocused) return;
    if (key.escape) {
      onConfirm(CompressionConfirmationOutcome.Cancel);
    }
  });

  const handleSelect = (outcome: CompressionConfirmationOutcome) => {
    onConfirm(outcome);
  };

  // Determine dialog style and content based on urgency
  const borderColor = isUrgent ? Colors.AccentRed : Colors.AccentYellow;
  const iconAndTitle = isUrgent 
    ? { icon: '⚠️', title: 'Context Nearly Full' }
    : { icon: '💡', title: 'Context Compression Suggested' };

  // Build options based on urgency
  const options: Array<RadioSelectItem<CompressionConfirmationOutcome>> = [];
  
  if (isUrgent) {
    // For urgent compression (80%+), emphasize immediate action
    options.push(
      {
        label: 'Yes, compress now',
        value: CompressionConfirmationOutcome.Compress,
      },
      {
        label: 'Always compress automatically at 80%',
        value: CompressionConfirmationOutcome.CompressAlways,
      },
      {
        label: 'Not now (may cause errors)',
        value: CompressionConfirmationOutcome.Cancel,
      }
    );
  } else {
    // For warning compression (50%+), provide more options
    options.push(
      {
        label: 'Yes, compress now',
        value: CompressionConfirmationOutcome.Compress,
      },
      {
        label: 'Not now',
        value: CompressionConfirmationOutcome.Cancel,
      }
    );
  }

  return (
    <Box
      borderStyle="round"
      borderColor={borderColor}
      flexDirection="column"
      padding={1}
      width={childWidth}
    >
      {/* Header with icon and title */}
      <Box marginBottom={1}>
        <Text bold color={borderColor}>
          {iconAndTitle.icon}  {iconAndTitle.title}
        </Text>
      </Box>

      {/* Usage information */}
      <Box flexDirection="column" marginBottom={1}>
        <Text>
          Current usage: <Text bold color={borderColor}>{usage}%</Text> ({formatTokenCount(currentTokens)} / {formatTokenCount(tokenLimit)} tokens)
        </Text>
        <Text>
          Estimated savings: <Text bold color={Colors.AccentGreen}>~{formatTokenCount(estimatedSavings)} tokens</Text>
        </Text>
      </Box>

      {/* Context explanation */}
      <Box marginBottom={1}>
        {isUrgent ? (
          <Text color={Colors.AccentRed}>
            Automatic compression will be triggered to prevent context overflow.
            This may affect conversation quality if not compressed soon.
          </Text>
        ) : (
          <Text>
            Compressing the conversation history can improve performance and
            prevent token limit issues. Recent messages will be preserved.
          </Text>
        )}
      </Box>

      {/* Compression details */}
      <Box marginBottom={1}>
        <Text color={Colors.Gray}>
          💡 Compression preserves the most recent 30% of your conversation
          and summarizes the rest to maintain context while reducing token usage.
        </Text>
      </Box>

      {/* Question */}
      <Box marginBottom={1}>
        <Text bold>
          {isUrgent 
            ? 'How would you like to proceed?' 
            : 'Would you like to compress the conversation history now?'
          }
        </Text>
      </Box>

      {/* Options */}
      <Box>
        <RadioButtonSelect
          items={options}
          onSelect={handleSelect}
          isFocused={isFocused}
        />
      </Box>
    </Box>
  );
};

/**
 * Helper function to format token numbers with commas
 */
export const formatTokenCount = (tokens: number): string => {
  return tokens.toLocaleString();
};

/**
 * Helper function to calculate usage percentage
 */
export const calculateUsagePercentage = (current: number, limit: number): string => {
  return (current / limit * 100).toFixed(1);
};
