/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { MessageType } from '../types.js';
import {
  type CommandContext,
  type SlashCommand,
  CommandKind,
} from './types.js';

export const modelCommand: SlashCommand = {
  name: 'model',
  description: 'show or switch the current model. Usage: /model [model_name]. Examples: openai/gpt-4o, anthropic/claude-3.5-sonnet, gemini-2.0-flash',
  kind: CommandKind.BUILT_IN,
  action: (context: CommandContext, args: string) => {
    const trimmedArgs = args.trim();
    
    if (!trimmedArgs) {
      // Show current model
      const currentModel = context.services.config?.getModel();
      context.ui.addItem(
        {
          type: MessageType.INFO,
          text: `Current model: ${currentModel || 'unknown'}`,
        },
        Date.now(),
      );
      return;
    }

    // Switch to specified model
    if (!context.services.config) {
      context.ui.addItem(
        {
          type: MessageType.ERROR,
          text: 'Config not available',
        },
        Date.now(),
      );
      return;
    }

    const previousModel = context.services.config.getModel();
    context.services.config.setModel(trimmedArgs);
    
    context.ui.addItem(
      {
        type: MessageType.INFO,
        text: `Model switched from '${previousModel}' to '${trimmedArgs}'`,
      },
      Date.now(),
    );
  },
};