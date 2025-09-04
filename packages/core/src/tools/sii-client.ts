/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Config } from '../config/config.js';
import { getErrorMessage } from '../utils/errors.js';

/**
 * Lightweight helper to centralize SII auth and request retry logic.
 * Intended to be reused by SII-specific tools to avoid duplicate code.
 */
export class SIIClient {
  private siiBaseUrl: string;
  private siiToken: string | null = null;

  constructor(private readonly config: Config, baseUrl?: string) {
    this.siiBaseUrl = baseUrl || process.env.SII_BASE_URL || 'https://www.opensii.ai/backend';
    this.siiToken = null;
  }

  getBaseUrl(): string {
    return this.siiBaseUrl;
  }

  /**
   * Ensure a valid SII token is available (uses cache, env, or username/password login).
   */
  async ensureValidToken(forceRefresh: boolean = false): Promise<string> {
    if (forceRefresh) {
      this.siiToken = null;
      delete process.env.SII_TOKEN;
    }

    if (this.siiToken && !forceRefresh) return this.siiToken;

    const envToken = process.env.SII_TOKEN;
    if (envToken && !forceRefresh) {
      this.siiToken = envToken;
      return envToken;
    }

    const username = process.env.SII_USERNAME;
    const password = process.env.SII_PASSWORD;

    if (!username || !password) {
      throw new Error('SII credentials not found. Please set SII_USERNAME and SII_PASSWORD environment variables.');
    }

    console.log('🔐 Authenticating with SII service...');
    console.log(`[DEBUG] SII base URL: ${this.siiBaseUrl}`);
    console.log(`[DEBUG] SII username: ${username}`);

    const response = await fetch(`${this.siiBaseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`,
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => 'No response body');
      console.error(`[DEBUG] SII auth error response:`, errorText);
      throw new Error(`Failed to authenticate with SII (${response.status}): ${errorText}. Please check your credentials.`);
    }

    const data = await response.json().catch(() => ({} as any));
    const token = data?.access_token;

    if (!token) {
      throw new Error('Failed to get access token from SII authentication response.');
    }

    console.log('[OK] SII authentication successful');
    this.siiToken = token;
    process.env.SII_TOKEN = token;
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
      console.error('SII request failed:', error);
      throw new Error(`SII request failed: ${getErrorMessage(error)}`);
    }

    if (response.status === 401) {
      console.log('🔄 SII token expired, refreshing...');
      try {
        await this.ensureValidToken(true);
        response = await requestFn();
        if (response.status === 401) {
          throw new Error('SII authentication failed even after token refresh. Please check your credentials.');
        }
      } catch (retryError: any) {
        console.error('SII token refresh failed:', retryError);
        throw new Error(`SII authentication failed after token refresh: ${getErrorMessage(retryError)}`);
      }
    }

    return response;
  }
}
