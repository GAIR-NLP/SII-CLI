/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { type Config } from '@gair/sii-cli-core';
import { Box, Text } from 'ink';
import React from 'react';
import { Colors } from '../colors.js';

interface TipsProps {
  config: Config;
}

export const Tips: React.FC<TipsProps> = ({ config }) => {
  const geminiMdFileCount = config.getGeminiMdFileCount();
  return (
    <Box flexDirection="column">
      <Text color={Colors.AccentPurple} bold>🚀 SII: Your Agentic Partner in Creation</Text>
      <Text color={Colors.Foreground}>Cognitive Intelligence that brings ambitious ideas to life.</Text>
      <Text> </Text>

      <Text color={Colors.AccentBlue} bold>💡 Core Powers:</Text>
      <Text color={Colors.Foreground}>
        • <Text bold color={Colors.AccentGreen}>Vibe Coding</Text> - Feels your intent, creates project-aware code effortlessly
      </Text>
      <Text color={Colors.Foreground}>
        • <Text bold color={Colors.AccentGreen}>Autonomous Research</Text> - Explores complex topics, delivers deep insights
      </Text>
      <Text color={Colors.Foreground}>
        • <Text bold color={Colors.AccentGreen}>Agentic Mind</Text> - Reasons, plans, and executes multi-step tasks
      </Text>
      <Text> </Text>

      <Text color={Colors.AccentBlue} bold>🎯 Quick Start:</Text>
      <Text color={Colors.Foreground}>
        1. <Text bold>Code</Text> - "Refactor this with our design system"
      </Text>
      <Text color={Colors.Foreground}>
        2. <Text bold>Research</Text> - "Compare WebAssembly vs RPC for real-time apps"
      </Text>
      <Text color={Colors.Foreground}>
        3. <Text bold>Create</Text> - Share your wildest idea and watch it happen
      </Text>
      {geminiMdFileCount === 0 && (
        <Text color={Colors.Foreground}>
          4. <Text bold>Customize</Text> - Create{' '}
          <Text bold color={Colors.AccentPurple}>
            SII.md
          </Text>{' '}
          to shape your partner
        </Text>
      )}
      <Text> </Text>

      <Text color={Colors.AccentBlue} bold>🔧 Commands:</Text>
      <Text color={Colors.Foreground}>
        • <Text bold color={Colors.AccentPurple}>/help</Text> - Full capabilities • <Text bold color={Colors.AccentPurple}>/status</Text> - Current state
      </Text>
      <Text> </Text>

      <Text color={Colors.AccentBlue} bold>🌐 Ecosystem:</Text>
      <Text color={Colors.Foreground}>
        Visit <Text bold color={Colors.AccentPurple}>opensii.ai</Text> for research, knowledge, and collaboration tools.
      </Text>
      <Text> </Text>

      <Text color={Colors.AccentYellow}>💫 Together, let's create the unimaginable!</Text>
    </Box>
  );
};
