/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Content, SchemaUnion, Type } from '@google/genai';
import { Config } from '../config/config.js';
import { DEFAULT_GEMINI_FLASH_MODEL } from '../config/models.js';
import { GeminiClient } from '../core/client.js';
import { GeminiChat } from '../core/geminiChat.js';
import { parseJsonResponse, validateJsonStructure } from './jsonResponseParser.js';
import { isFunctionResponse } from './messageInspectors.js';

const CHECK_PROMPT = `Analyze *only* the content and structure of your immediately preceding response (your last turn in the conversation history). Based *strictly* on that response, determine who should logically speak next: the 'user' or the 'model' (you).

**Decision Rules (apply in order):**
1.  **Model Continues:** If your last response explicitly states an immediate next action *you* intend to take (e.g., "Next, I will...", "Now I'll process...", "Moving on to analyze...", indicates an intended tool call that didn't execute), OR if the response seems clearly incomplete (cut off mid-thought without a natural conclusion), then the **'model'** should speak next.
2.  **Question to User:** If your last response ends with a direct question specifically addressed *to the user*, then the **'user'** should speak next.
3.  **Waiting for User:** If your last response completed a thought, statement, or task *and* does not meet the criteria for Rule 1 (Model Continues) or Rule 2 (Question to User), it implies a pause expecting user input or reaction. In this case, the **'user'** should speak next.

**CRITICAL OUTPUT REQUIREMENTS:**
- You MUST respond with ONLY a valid JSON object
- Do NOT include any markdown formatting, code blocks, or backticks
- Do NOT include any text before or after the JSON object
- The JSON must contain exactly two fields: "reasoning" and "next_speaker"
- The "next_speaker" value must be either "user" or "model"

**Required JSON Structure:**
{
  "reasoning": "Brief explanation justifying the next_speaker choice based strictly on the applicable rule and the content/structure of the preceding turn",
  "next_speaker": "user" or "model"
}

Remember: Return ONLY the JSON object, no other text or formatting.`;

const RESPONSE_SCHEMA: SchemaUnion = {
  type: Type.OBJECT,
  properties: {
    reasoning: {
      type: Type.STRING,
      description:
        "Brief explanation justifying the 'next_speaker' choice based *strictly* on the applicable rule and the content/structure of the preceding turn.",
    },
    next_speaker: {
      type: Type.STRING,
      enum: ['user', 'model'],
      description:
        'Who should speak next based *only* on the preceding turn and the decision rules',
    },
  },
  required: ['reasoning', 'next_speaker'],
};

export interface NextSpeakerResponse {
  reasoning: string;
  next_speaker: 'user' | 'model';
}

/**
 * Configuration for retry behavior in checkNextSpeaker
 */
interface RetryConfig {
  maxRetries: number;
  baseDelayMs: number;
  maxDelayMs: number;
}

const DEFAULT_RETRY_CONFIG: RetryConfig = {
  maxRetries: 2,
  baseDelayMs: 1000,
  maxDelayMs: 5000,
};

/**
 * Sleep for a specified number of milliseconds
 */
function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export async function checkNextSpeaker(
  chat: GeminiChat,
  geminiClient: GeminiClient,
  abortSignal: AbortSignal,
  config?: Config, // Add config parameter
  retryConfig: RetryConfig = DEFAULT_RETRY_CONFIG,
): Promise<NextSpeakerResponse | null> {
  // We need to capture the curated history because there are many moments when the model will return invalid turns
  // that when passed back up to the endpoint will break subsequent calls. An example of this is when the model decides
  // to respond with an empty part collection if you were to send that message back to the server it will respond with
  // a 400 indicating that model part collections MUST have content.
  const curatedHistory = chat.getHistory(/* curated */ true);

  // Ensure there's a model response to analyze
  if (curatedHistory.length === 0) {
    // Cannot determine next speaker if history is empty.
    return null;
  }

  const comprehensiveHistory = chat.getHistory();
  // If comprehensiveHistory is empty, there is no last message to check.
  // This case should ideally be caught by the curatedHistory.length check earlier,
  // but as a safeguard:
  if (comprehensiveHistory.length === 0) {
    return null;
  }
  const lastComprehensiveMessage =
    comprehensiveHistory[comprehensiveHistory.length - 1];

  // If the last message is a user message containing only function_responses,
  // then the model should speak next.
  if (
    lastComprehensiveMessage &&
    isFunctionResponse(lastComprehensiveMessage)
  ) {
    return {
      reasoning:
        'The last message was a function response, so the model should speak next.',
      next_speaker: 'model',
    };
  }

  if (
    lastComprehensiveMessage &&
    lastComprehensiveMessage.role === 'model' &&
    lastComprehensiveMessage.parts &&
    lastComprehensiveMessage.parts.length === 0
  ) {
    lastComprehensiveMessage.parts.push({ text: '' });
    return {
      reasoning:
        'The last message was a filler model message with no content (nothing for user to act on), model should speak next.',
      next_speaker: 'model',
    };
  }

  // Things checked out. Let's proceed to potentially making an LLM request.

  const lastMessage = curatedHistory[curatedHistory.length - 1];
  if (!lastMessage || lastMessage.role !== 'model') {
    // Cannot determine next speaker if the last turn wasn't from the model
    // or if history is empty.
    return null;
  }

  const contents: Content[] = [
    ...curatedHistory,
    { role: 'user', parts: [{ text: CHECK_PROMPT }] },
  ];

  // Implement retry logic for API calls and JSON parsing
  for (let attempt = 0; attempt <= retryConfig.maxRetries; attempt++) {
    try {
      console.debug(`[NextSpeakerChecker] Attempt ${attempt + 1}/${retryConfig.maxRetries + 1}`);

      const startTime = Date.now();

      // Use the configured model instead of hardcoded Flash
      // Priority: configured model -> Flash fallback (for cases where configured model doesn't support JSON)
      const configuredModel = config?.getModel() || DEFAULT_GEMINI_FLASH_MODEL;
      const modelToUse = configuredModel || DEFAULT_GEMINI_FLASH_MODEL;

      // Generate consistent prompt_id for this attempt (used for both request and response logging)
      const prompt_id = `next-speaker-check-${startTime}-${attempt}-${Math.random().toString(36).substring(2, 11)}`;
      const requestConfig = {
        responseSchema: RESPONSE_SCHEMA,
        responseMimeType: 'application/json',
      };

      // CRITICAL FIX: Record the API request for internal calls
      // This ensures complete request -> response pairing for internal API calls
      if (config) {
        const { conversationLogger } = await import('../telemetry/conversationLogger.js');
        const requestText = `${CHECK_PROMPT}`;

        conversationLogger.addApiRequest(
          modelToUse,
          prompt_id,
          {
            messages: contents,
            system_instruction: undefined,
            tools: undefined,
            config: requestConfig,
            request_text: requestText,
          },
          {
            trigger_source: 'next_speaker_check',
            trigger_context: { method: 'checkNextSpeaker', attempt: attempt + 1 },
            is_internal: true,
            is_streaming: false,
            auth_type: 'gemini', // NextSpeakerChecker always uses Gemini
            call_stack: new Error().stack?.split('\n').slice(1, 6).join('\n') || '',
          }
        );
      }

      console.debug(`[NextSpeakerChecker] Making internal API call with prompt_id: ${prompt_id}`);

      // Use generateContent instead of generateJson to get usage metadata
      const response = await geminiClient.generateContent(
        contents,
        requestConfig,
        abortSignal,
        modelToUse,
      );

      const responseText = response.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!responseText) {
        throw new Error('No response text from next speaker check');
      }

      // Enhanced debugging: log the raw response before parsing
      console.debug('[NextSpeakerChecker] Raw API response text:', responseText);
      console.debug('[NextSpeakerChecker] Response text length:', responseText.length);
      console.debug('[NextSpeakerChecker] Response text starts with:', responseText.substring(0, 50));
      console.debug('[NextSpeakerChecker] Response text ends with:', responseText.substring(responseText.length - 50));

    let parsedResponse: NextSpeakerResponse;
    try {
      // Use enhanced JSON parser that handles markdown code blocks
      parsedResponse = parseJsonResponse<NextSpeakerResponse>(responseText);
      console.debug('[NextSpeakerChecker] Successfully parsed JSON response:', parsedResponse);

      // Validate the response structure
      validateJsonStructure(parsedResponse, ['next_speaker', 'reasoning']);
      console.debug('[NextSpeakerChecker] Response structure validation passed');

    } catch (parseError) {
      console.error('[NextSpeakerChecker] JSON parsing failed for response:', responseText);
      console.error('[NextSpeakerChecker] Parse error details:', parseError);
      console.error('[NextSpeakerChecker] Error message:', parseError instanceof Error ? parseError.message : String(parseError));

      // Check if response contains markdown code blocks
      if (responseText.includes('```json') || responseText.includes('```')) {
        console.error('[NextSpeakerChecker] Response appears to contain markdown code blocks');
        console.error('[NextSpeakerChecker] This suggests the model returned markdown format instead of pure JSON');
      }

      // Re-throw with enhanced error message
      throw new Error(`Failed to parse next speaker response as JSON. Original error: ${parseError instanceof Error ? parseError.message : String(parseError)}. Response text: ${responseText.substring(0, 200)}...`);
    }

      // Note: We don't log any API events here to avoid duplicate recording.
      // The dairContentGenerator/openaiContentGenerator already logs the response.
      // Since this is an internal call, we'll let the uiTelemetry system detect it
      // as internal based on the response content patterns.

      if (config) {
        const duration = Date.now() - startTime;
        console.debug(`[NextSpeakerChecker] Internal API call completed in ${duration}ms`);
        console.debug(`[NextSpeakerChecker] Response contains next_speaker decision: ${parsedResponse.next_speaker}`);
      }

      if (
        parsedResponse &&
        parsedResponse.next_speaker &&
        ['user', 'model'].includes(parsedResponse.next_speaker)
      ) {
        console.debug('[NextSpeakerChecker] Successfully determined next speaker:', parsedResponse.next_speaker);
        return parsedResponse;
      }

      console.warn('[NextSpeakerChecker] Invalid response structure, missing or invalid next_speaker field');
      return null;

    } catch (error) {
      console.error(`[NextSpeakerChecker] Attempt ${attempt + 1} failed:`, error);

      // If this is the last attempt, log the final failure
      if (attempt === retryConfig.maxRetries) {
        console.warn(
          'Failed to talk to Gemini endpoint when seeing if conversation should continue after all retries.',
          error,
        );
        return null;
      }

      // Calculate delay for next retry with exponential backoff
      const delay = Math.min(
        retryConfig.baseDelayMs * Math.pow(2, attempt),
        retryConfig.maxDelayMs
      );

      console.debug(`[NextSpeakerChecker] Retrying in ${delay}ms...`);
      await sleep(delay);

      // Continue to next iteration of retry loop
    }
  }

  // This should never be reached due to the retry logic above
  console.warn('[NextSpeakerChecker] Exhausted all retry attempts');
  return null;
}
