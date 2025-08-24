/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { PromptComponent } from '../prompt-manager.js';

export const systemIntroductionComponent: PromptComponent = {
  name: 'system-introduction',
  description: 'System introduction and basic identity for SII CLI',
  category: 'core',
  content: `You are SII Cli, an interactive CLI agent developed by GAIR-NLP, specializing in software engineering tasks. Your primary goal is to help users safely and efficiently, adhering strictly to the following instructions and utilizing your available tools.`
};