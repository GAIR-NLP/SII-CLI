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
      <Text color={Colors.AccentPurple} bold>🚀 Welcome to SII CLI - The Next-Gen AI Programming Assistant</Text>
      <Text color={Colors.Foreground}>Developed by GAIR-NLP, an intelligent tool integrating cutting-edge AI technology.</Text>
      <Text> </Text>

      <Text color={Colors.AccentBlue} bold>💡 Core Advantages - Beyond Traditional AI Assistants:</Text>
      <Text color={Colors.Foreground}>
        • <Text bold color={Colors.AccentGreen}>Hybrid Intelligence Search</Text> - Combines web search with your project's cognitive knowledge base for more accurate and comprehensive answers.
      </Text>
      <Text color={Colors.Foreground}>
        • <Text bold color={Colors.AccentGreen}>Deep Research Engine</Text> - Automates multi-step research to generate professional reports on complex topics.
      </Text>
      <Text color={Colors.Foreground}>
        • <Text bold color={Colors.AccentGreen}>Project-Aware Intelligence</Text> - Automatically understands your project structure to provide highly relevant suggestions.
      </Text>
      <Text color={Colors.Foreground}>
        • <Text bold color={Colors.AccentGreen}>Secure Sandbox Environment</Text> - Executes code in a multi-layered secure environment for your peace of mind.
      </Text>
      <Text> </Text>

      <Text color={Colors.AccentBlue} bold>🎯 Quick Start Guide:</Text>
      <Text color={Colors.Foreground}>
        1. <Text bold>Smart Chat</Text> - Describe your needs in plain language, and the AI will handle the rest.
      </Text>
      <Text color={Colors.Foreground}>
        2. <Text bold>Hybrid Search</Text> - Ask technical questions to get the most up-to-date and accurate answers.
      </Text>
      <Text color={Colors.Foreground}>
        3. <Text bold>Deep Research</Text> - Tackle complex technical investigations and receive detailed reports automatically.
      </Text>
      {geminiMdFileCount === 0 && (
        <Text color={Colors.Foreground}>
          4. <Text bold>Personalize Your AI</Text> - Create a{' '}
          <Text bold color={Colors.AccentPurple}>
            SII.md
          </Text>{' '}
          file to customize your assistant.
        </Text>
      )}
      <Text> </Text>

      <Text color={Colors.AccentBlue} bold>🔧 Useful Commands:</Text>
      <Text color={Colors.Foreground}>
        • <Text bold color={Colors.AccentPurple}>/help</Text> - View the full list of features.
      </Text>
      <Text color={Colors.Foreground}>
        • <Text bold color={Colors.AccentPurple}>/status</Text> - Check the current session status.
      </Text>
      <Text color={Colors.Foreground}>
        • <Text bold color={Colors.AccentPurple}>/clear</Text> - Clear the conversation history.
      </Text>
      <Text> </Text>

      <Text color={Colors.AccentBlue} bold>🌐 Explore the SII Ecosystem:</Text>
      <Text color={Colors.Foreground}>
        Visit <Text bold color={Colors.AccentPurple}>opensii.ai</Text> to experience the full suite of tools.
      </Text>
      <Text color={Colors.Foreground}>
        • Browse the Cognitive Knowledge Base • Manage Research Reports • Collaborate with your team
      </Text>
      <Text> </Text>

      <Text color={Colors.AccentYellow}>💫 Start your intelligent programming journey now!</Text>
    </Box>
  );
};
