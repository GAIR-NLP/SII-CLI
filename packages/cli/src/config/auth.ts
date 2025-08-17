/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { AuthType } from '@gair/sii-cli-core';
import { loadEnvironment } from './settings.js';

export const validateAuthMethod = (authMethod: string): string | null => {
  loadEnvironment();

  console.log(`[DEBUG] validateAuthMethod called with: ${authMethod}`);

  if (
    authMethod === AuthType.LOGIN_WITH_GOOGLE ||
    authMethod === AuthType.CLOUD_SHELL
  ) {
    return null;
  }

  if (authMethod === AuthType.USE_GEMINI) {
    if (!process.env.GEMINI_API_KEY) {
      return 'GEMINI_API_KEY environment variable not found. Add that to your environment and try again (no reload needed if using .env)!';
    }
    return null;
  }

  if (authMethod === AuthType.USE_VERTEX_AI) {
    const hasVertexProjectLocationConfig =
      !!process.env.GOOGLE_CLOUD_PROJECT && !!process.env.GOOGLE_CLOUD_LOCATION;
    const hasGoogleApiKey = !!process.env.GOOGLE_API_KEY;
    if (!hasVertexProjectLocationConfig && !hasGoogleApiKey) {
      return (
        'When using Vertex AI, you must specify either:\n' +
        '• GOOGLE_CLOUD_PROJECT and GOOGLE_CLOUD_LOCATION environment variables.\n' +
        '• GOOGLE_API_KEY environment variable (if using express mode).\n' +
        'Update your environment and try again (no reload needed if using .env)!'
      );
    }
    return null;
  }

  if (authMethod === AuthType.USE_OPENAI) {
    if (!process.env.SII_OPENAI_API_KEY) {
      return 'SII_OPENAI_API_KEY environment variable not found. You can enter it interactively or add it to your .env file.';
    }
    return null;
  }

  if (authMethod === AuthType.USE_DAIR) {
    console.log(`[DEBUG] Checking DAIR environment variables:`);
    console.log(
      `[DEBUG] SII_DAIR_USERNAME: ${process.env.SII_DAIR_USERNAME ? 'SET' : 'NOT SET'}`,
    );
    console.log(
      `[DEBUG] SII_DAIR_PASSWORD: ${process.env.SII_DAIR_PASSWORD ? 'SET' : 'NOT SET'}`,
    );
    console.log(
      `[DEBUG] SII_DAIR_BASE_URL: ${process.env.SII_DAIR_BASE_URL || 'NOT SET'}`,
    );

    // Check for username/password as primary auth method
    if (!process.env.SII_DAIR_USERNAME || !process.env.SII_DAIR_PASSWORD) {
      return 'DAIR credentials not found. You can enter them interactively or add SII_DAIR_USERNAME/SII_DAIR_PASSWORD to your .env file.';
    }
    return null;
  }

  return 'Invalid auth method selected.';
};

export const setOpenAIApiKey = (apiKey: string): void => {
  process.env.SII_OPENAI_API_KEY = apiKey;
};

export const setOpenAIBaseUrl = (baseUrl: string): void => {
  process.env.SII_OPENAI_BASE_URL = baseUrl;
};

export const setOpenAIModel = (model: string): void => {
  process.env.SII_OPENAI_MODEL = model;
};

export const setDAIRCredentials = (
  username: string,
  password: string,
  baseUrl?: string,
): void => {
  process.env.SII_DAIR_USERNAME = username;
  process.env.SII_DAIR_PASSWORD = password;
  if (baseUrl) {
    process.env.SII_DAIR_BASE_URL = baseUrl;
  }
};
