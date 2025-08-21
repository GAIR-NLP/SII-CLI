/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Utility functions for parsing JSON responses from AI models that may contain
 * markdown code blocks or other formatting.
 */

export interface JsonParseResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  originalText?: string;
}

/**
 * Attempts to extract and parse JSON from various response formats including:
 * - Pure JSON
 * - Markdown code blocks (```json ... ``` or ``` ... ```)
 * - Inline code blocks (`{...}`)
 * - Raw JSON objects or arrays
 * 
 * @param responseText The raw response text from the AI model
 * @returns Parsed JSON object or throws an error if parsing fails
 */
export function parseJsonResponse<T = unknown>(responseText: string): T {
  if (!responseText || typeof responseText !== 'string') {
    throw new Error('Response text is empty or not a string');
  }

  const trimmedText = responseText.trim();
  
  // Try to extract JSON from various formats
  const extractors = [
    // Match ```json ... ``` or ``` ... ``` blocks
    /```(?:json)?\s*\n?([\s\S]*?)\n?```/,
    // Match inline code blocks `{...}`
    /`(\{[\s\S]*?\})`/,
    // Match raw JSON objects or arrays
    /(\{[\s\S]*\}|\[[\s\S]*\])/,
  ];

  for (const regex of extractors) {
    const match = trimmedText.match(regex);
    if (match && match[1]) {
      try {
        const extractedJson = match[1].trim();
        return JSON.parse(extractedJson);
      } catch {
        // Continue to next pattern if parsing fails
        continue;
      }
    }
  }

  // If no patterns matched, try parsing the entire text
  try {
    return JSON.parse(trimmedText);
  } catch (parseError) {
    throw new Error(
      `Failed to parse response as JSON. Tried multiple extraction patterns. Original error: ${
        parseError instanceof Error ? parseError.message : String(parseError)
      }. Response text: ${trimmedText.substring(0, 200)}...`
    );
  }
}

/**
 * Safe version of parseJsonResponse that returns a result object instead of throwing
 * 
 * @param responseText The raw response text from the AI model
 * @returns JsonParseResult with success status and data or error information
 */
export function safeParseJsonResponse<T = unknown>(responseText: string): JsonParseResult<T> {
  try {
    const data = parseJsonResponse<T>(responseText);
    return {
      success: true,
      data,
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
      originalText: responseText,
    };
  }
}

/**
 * Validates that a parsed JSON object has the expected structure
 * 
 * @param data The parsed JSON data
 * @param requiredFields Array of field names that must be present
 * @returns true if validation passes, throws error otherwise
 */
export function validateJsonStructure(
  data: unknown,
  requiredFields: string[]
): boolean {
  if (!data || typeof data !== 'object') {
    throw new Error('Parsed data is not an object');
  }

  const obj = data as Record<string, unknown>;
  
  for (const field of requiredFields) {
    if (!(field in obj)) {
      throw new Error(`Required field '${field}' is missing from response`);
    }
  }

  return true;
}
