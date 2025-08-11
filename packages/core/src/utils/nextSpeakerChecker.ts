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
import { conversationLogger } from '../telemetry/conversationLogger.js';
import { logApiResponse } from '../telemetry/loggers.js';
import { ApiResponseEvent } from '../telemetry/types.js';
import { isFunctionResponse } from './messageInspectors.js';

const CHECK_PROMPT = `Analyze *only* the content and structure of your immediately preceding response (your last turn in the conversation history). Based *strictly* on that response, determine who should logically speak next: the 'user' or the 'model' (you).
**Decision Rules (apply in order):**
1.  **Model Continues:** If your last response explicitly states an immediate next action *you* intend to take (e.g., "Next, I will...", "Now I'll process...", "Moving on to analyze...", indicates an intended tool call that didn't execute), OR if the response seems clearly incomplete (cut off mid-thought without a natural conclusion), then the **'model'** should speak next.
2.  **Question to User:** If your last response ends with a direct question specifically addressed *to the user*, then the **'user'** should speak next.
3.  **Waiting for User:** If your last response completed a thought, statement, or task *and* does not meet the criteria for Rule 1 (Model Continues) or Rule 2 (Question to User), it implies a pause expecting user input or reaction. In this case, the **'user'** should speak next.
**Output Format:**
Respond *only* in JSON format according to the following schema. Do not include any text outside the JSON structure.
\`\`\`json
{
  "type": "object",
  "properties": {
    "reasoning": {
        "type": "string",
        "description": "Brief explanation justifying the 'next_speaker' choice based *strictly* on the applicable rule and the content/structure of the preceding turn."
    },
    "next_speaker": {
      "type": "string",
      "enum": ["user", "model"],
      "description": "Who should speak next based *only* on the preceding turn and the decision rules."
    }
  },
  "required": ["next_speaker", "reasoning"]
}
\`\`\`
`;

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

export async function checkNextSpeaker(
  chat: GeminiChat,
  geminiClient: GeminiClient,
  abortSignal: AbortSignal,
  config?: Config, // Add config parameter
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

  try {
    const startTime = Date.now();

    // Use the configured model instead of hardcoded Flash
    // Priority: configured model -> Flash fallback (for cases where configured model doesn't support JSON)
    const configuredModel = config?.getModel() || DEFAULT_GEMINI_FLASH_MODEL;
    const modelToUse = configuredModel || DEFAULT_GEMINI_FLASH_MODEL;

    // Log complete API request for next-speaker-check (internal call)
    const prompt_id = `next-speaker-check-${Date.now()}-${Math.random().toString(36).substring(2, 11)}`;
    const requestConfig = {
      responseSchema: RESPONSE_SCHEMA,
      responseMimeType: 'application/json',
    };

    try {
      conversationLogger.addApiRequest(
        modelToUse,
        prompt_id,
        {
          messages: contents,
          system_instruction: undefined, // next-speaker-check doesn't use system instruction
          tools: undefined,
          config: requestConfig,
          request_text: JSON.stringify(contents),
        },
        {
          trigger_source: 'next_speaker_check',
          trigger_context: {
            method: 'checkNextSpeaker',
            lastMessageRole: lastMessage.role,
            historyLength: curatedHistory.length,
          },
          is_internal: true,
          is_streaming: false,
          auth_type: config?.getContentGeneratorConfig()?.authType,
          call_stack:
            new Error().stack?.split('\n').slice(1, 6).join('\n') || '',
        },
      );
    } catch (error) {
      console.warn('Failed to log next-speaker-check API request:', error);
    }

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

    const parsedResponse = JSON.parse(responseText) as NextSpeakerResponse;

    // Log this as an internal call for telemetry if config is provided
    if (config) {
      const duration = Date.now() - startTime;
      const responseEvent = new ApiResponseEvent(
        modelToUse,
        duration,
        `next-speaker-check-${Date.now()}`,
        config.getContentGeneratorConfig()?.authType?.toString() || 'gemini',
        response.usageMetadata, // Now we have actual usage data
        JSON.stringify(parsedResponse),
        undefined,
        true, // Mark as internal call
      );

      logApiResponse(config, responseEvent);

      // 注意：不再单独调用 conversationLogger.addApiCall，因为 uiTelemetry.ts 中的
      // processApiResponse 已经会自动处理这个记录，避免重复记录
    }

    if (
      parsedResponse &&
      parsedResponse.next_speaker &&
      ['user', 'model'].includes(parsedResponse.next_speaker)
    ) {
      return parsedResponse;
    }
    return null;
  } catch (error) {
    console.warn(
      'Failed to talk to Gemini endpoint when seeing if conversation should continue.',
      error,
    );

    // 不再记录错误的API响应事件，因为这会导致重复记录
    // 错误信息已经通过 console.warn 记录了

    return null;
  }
}
