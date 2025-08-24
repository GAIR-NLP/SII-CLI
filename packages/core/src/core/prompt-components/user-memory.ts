/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { PromptComponent, PromptContext } from '../prompt-manager.js';

export const userMemoryComponent: PromptComponent = {
  name: 'user-memory',
  description: 'User-specific memory and preferences integration',
  category: 'core',
  content: (context: PromptContext) => {
    if (!context.userMemory || context.userMemory.trim().length === 0) {
      return '';
    }
    
    return `---

${context.userMemory.trim()}`;
  }
};