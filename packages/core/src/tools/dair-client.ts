/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Config } from '../config/config.js';
import { getErrorMessage } from '../utils/errors.js';

/**
 * Lightweight helper to centralize DAIR auth and request retry logic.
 * Intended to be reused by DAIR-specific tools to avoid duplicate code.
 */
export class DAIRClient {
  private dairBaseUrl: string;
  private dairToken: string | null = null;

  constructor(private readonly config: Config, baseUrl?: string) {
    this.dairBaseUrl = baseUrl || process.env.SII_DAIR_BASE_URL || 'https://hk.opensii.ai/backend';
    this.dairToken = null;
  }

  getBaseUrl(): string {
    return this.dairBaseUrl;
  }

  /**
   * Ensure a valid DAIR token is available (uses cache, env, or username/password login).
   */
  async ensureValidToken(forceRefresh: boolean = false): Promise<string> {
    if (forceRefresh) {
      this.dairToken = null;
      delete process.env.SII_DAIR_TOKEN;
    }

    if (this.dairToken && !forceRefresh) return this.dairToken;

    const envToken = process.env.SII_DAIR_TOKEN;
    if (envToken && !forceRefresh) {
      this.dairToken = envToken;
      return envToken;
    }

    const username = process.env.SII_DAIR_USERNAME;
    const password = process.env.SII_DAIR_PASSWORD;

    if (!username || !password) {
      throw new Error('DAIR credentials not found. Please set SII_DAIR_USERNAME and SII_DAIR_PASSWORD environment variables.');
    }

    console.log('🔐 Authenticating with DAIR service...');
    console.log(`[DEBUG] DAIR base URL: ${this.dairBaseUrl}`);
    console.log(`[DEBUG] DAIR username: ${username}`);

    const response = await fetch(`${this.dairBaseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`,
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => 'No response body');
      console.error(`[DEBUG] DAIR auth error response:`, errorText);
      throw new Error(`Failed to authenticate with DAIR (${response.status}): ${errorText}. Please check your credentials.`);
    }

    const data = await response.json().catch(() => ({} as any));
    const token = data?.access_token;

    if (!token) {
      throw new Error('Failed to get access token from DAIR authentication response.');
    }

    console.log('[OK] DAIR authentication successful');
    this.dairToken = token;
    process.env.SII_DAIR_TOKEN = token;
    return token;
  }

  /**
   * Wraps a request function and retries once after refreshing token on 401.
   */
  async makeRequestWithRetry(requestFn: () => Promise<Response>): Promise<Response> {
    let response: Response;

    try {
      response = await requestFn();
    } catch (error: any) {
      console.error('DAIR request failed:', error);
      throw new Error(`DAIR request failed: ${getErrorMessage(error)}`);
    }

    if (response.status === 401) {
      console.log('🔄 DAIR token expired, refreshing...');
      try {
        await this.ensureValidToken(true);
        response = await requestFn();
        if (response.status === 401) {
          throw new Error('DAIR authentication failed even after token refresh. Please check your credentials.');
        }
      } catch (retryError: any) {
        console.error('DAIR token refresh failed:', retryError);
        throw new Error(`DAIR authentication failed after token refresh: ${getErrorMessage(retryError)}`);
      }
    }

    return response;
  }
}
