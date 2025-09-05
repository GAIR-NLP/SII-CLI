/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

// DISCLAIMER: This is a copied version of https://github.com/googleapis/js-genai/blob/main/src/chats.ts with the intention of working around a key bug
// where function responses are not treated as "valid" responses: https://b.corp.google.com/issues/420354090

import {
  Content,
  createUserContent,
  GenerateContentConfig,
  GenerateContentResponse,
  GenerateContentResponseUsageMetadata,
  Part,
  SendMessageParameters,
  Tool,
} from '@google/genai';
import { Config } from '../config/config.js';
import { DEFAULT_GEMINI_FLASH_MODEL } from '../config/models.js';

import { conversationLogger } from '../telemetry/conversationLogger.js';
import { logApiError } from '../telemetry/loggers.js';
import { ApiErrorEvent } from '../telemetry/types.js';
import { isFunctionResponse } from '../utils/messageInspectors.js';
import { retryWithBackoff } from '../utils/retry.js';
import { AuthType, ContentGenerator } from './contentGenerator.js';

/**
 * Returns true if the response is valid, false otherwise.
 */
function isValidResponse(response: GenerateContentResponse): boolean {
  if (response.candidates === undefined || response.candidates.length === 0) {
    return false;
  }
  const content = response.candidates[0]?.content;
  if (content === undefined) {
    return false;
  }
  return isValidContent(content);
}

function isValidContent(content: Content): boolean {
  if (content.parts === undefined || content.parts.length === 0) {
    return false;
  }
  for (const part of content.parts) {
    if (part === undefined || Object.keys(part).length === 0) {
      return false;
    }
    if (!part.thought && part.text !== undefined && part.text === '') {
      return false;
    }
  }
  return true;
}

/**
 * Validates the history contains the correct roles.
 *
 * @throws Error if the history does not start with a user turn.
 * @throws Error if the history contains an invalid role.
 */
function validateHistory(history: Content[]) {
  for (const content of history) {
    if (content.role !== 'user' && content.role !== 'model') {
      throw new Error(`Role must be user or model, but got ${content.role}.`);
    }
  }
}

/**
 * Extracts the curated (valid) history from a comprehensive history.
 *
 * @remarks
 * The model may sometimes generate invalid or empty contents(e.g., due to safety
 * filters or recitation). Extracting valid turns from the history
 * ensures that subsequent requests could be accepted by the model.
 */
function extractCuratedHistory(comprehensiveHistory: Content[]): Content[] {
  if (comprehensiveHistory === undefined || comprehensiveHistory.length === 0) {
    return [];
  }
  const curatedHistory: Content[] = [];
  const length = comprehensiveHistory.length;
  let i = 0;
  while (i < length) {
    if (comprehensiveHistory[i].role === 'user') {
      curatedHistory.push(comprehensiveHistory[i]);
      i++;
    } else {
      const modelOutput: Content[] = [];
      let isValid = true;
      while (i < length && comprehensiveHistory[i].role === 'model') {
        modelOutput.push(comprehensiveHistory[i]);
        if (isValid && !isValidContent(comprehensiveHistory[i])) {
          isValid = false;
        }
        i++;
      }
      if (isValid) {
        curatedHistory.push(...modelOutput);
      } else {
        // Remove the last user input when model content is invalid.
        curatedHistory.pop();
      }
    }
  }
  return curatedHistory;
}

/**
 * Chat session that enables sending messages to the model with previous
 * conversation context.
 *
 * @remarks
 * The session maintains all the turns between user and model.
 */
export class GeminiChat {
  // A promise to represent the current state of the message being sent to the
  // model.
  private sendPromise: Promise<void> = Promise.resolve();

  constructor(
    private readonly config: Config,
    private readonly contentGenerator: ContentGenerator,
    private readonly generationConfig: GenerateContentConfig = {},
    private history: Content[] = [],
  ) {
    validateHistory(history);
  }

  private _getRequestTextFromContents(contents: Content[]): string {
    return JSON.stringify(contents);
  }

  private getProviderInfo(): {
    provider: string;
    actualModel: string;
    authType: string;
  } {
    const contentGeneratorName = this.contentGenerator.constructor.name;
    const configAuthType =
      this.config.getContentGeneratorConfig()?.authType || 'unknown';

    if (contentGeneratorName === 'OpenAIContentGenerator') {
      return {
        provider: 'openai',
        actualModel: this.config.getModel() || 'unknown',
        authType: 'openai',
      };
    } else if (contentGeneratorName === 'SIIContentGenerator') {
      return {
        provider: 'sii',
        actualModel: this.config.getModel() || 'unknown',
        authType: 'sii',
      };
    } else {
      return {
        provider: 'gemini',
        actualModel: this.config.getModel() || 'unknown',
        authType: configAuthType,
      };
    }
  }

  private async _logApiRequest(
    contents: Content[],
    model: string,
    prompt_id: string,
    config?: GenerateContentConfig,
    isStreaming: boolean = false,
    triggerSource: string = 'user_input',
    triggerContext?: any,
    isInternal: boolean = false,
  ): Promise<void> {
    const requestText = this._getRequestTextFromContents(contents);

    // 自动检测内部调用（如果没有明确指定）
    if (!isInternal && triggerSource !== 'user_input') {
      // 检测常见的内部调用模式
      const isNextSpeakerCheck = triggerSource === 'next_speaker_check' ||
                                 requestText.includes('Who should speak next in this conversation?');
      const isInternalTrigger = ['next_speaker_check', 'internal_validation', 'system_check'].includes(triggerSource);

      if (isNextSpeakerCheck || isInternalTrigger) {
        isInternal = true;
        console.debug(`🔍 Auto-detected internal call: ${triggerSource}, prompt_id: ${prompt_id}`);
      }
    }

    // CRITICAL FIX: Remove duplicate API request logging
    // The comprehensive logging below via conversationLogger.addApiRequest()
    // already handles all necessary request recording
    // console.debug(`📊 GeminiChat: API request will be logged via conversationLogger only (avoiding duplicates)`);

    // 新的完整请求记录
    try {
      // 获取调用栈信息（用于调试）
      const callStack =
        new Error().stack?.split('\n').slice(1, 6).join('\n') || '';

      // Determine the actual provider based on the content generator
      const providerInfo = this.getProviderInfo();

      conversationLogger.addApiRequest(
        model,
        prompt_id,
        {
          messages: contents,
          system_instruction: config?.systemInstruction as string,
          tools: config?.tools,
          config: {
            temperature: config?.temperature,
            maxOutputTokens: config?.maxOutputTokens,
            topP: config?.topP,
            topK: config?.topK,
            candidateCount: config?.candidateCount,
            stopSequences: config?.stopSequences,
            responseMimeType: config?.responseMimeType,
            responseSchema: config?.responseSchema,
          },
          request_text: requestText,
        },
        {
          trigger_source: triggerSource,
          trigger_context: {
            ...triggerContext,
            provider: providerInfo.provider,
            actualModel: providerInfo.actualModel,
          },
          is_internal: isInternal, // 使用传入的参数来正确标识内部调用
          is_streaming: isStreaming,
          auth_type: providerInfo.authType,
          call_stack: callStack,
        },
      );
    } catch (error) {
      console.warn('Failed to log complete API request:', error);
    }
  }

  // _logApiResponse 方法已移除，因为现在由底层的 contentGenerator 负责记录，避免重复

  private _logApiError(
    durationMs: number,
    error: unknown,
    prompt_id: string,
  ): void {
    const errorMessage = error instanceof Error ? error.message : String(error);
    const errorType = error instanceof Error ? error.name : 'unknown';

    logApiError(
      this.config,
      new ApiErrorEvent(
        this.config.getModel(),
        errorMessage,
        durationMs,
        prompt_id,
        this.config.getContentGeneratorConfig()?.authType,
        errorType,
      ),
    );
  }

  /**
   * Handles falling back to Flash model when persistent 429 errors occur for OAuth users.
   * Uses a fallback handler if provided by the config; otherwise, returns null.
   */
  private async handleFlashFallback(
    authType?: string,
    error?: unknown,
  ): Promise<string | null> {
    // Only handle fallback for OAuth users
    if (authType !== AuthType.LOGIN_WITH_GOOGLE) {
      return null;
    }

    const currentModel = this.config.getModel();
    const fallbackModel = DEFAULT_GEMINI_FLASH_MODEL;

    // Don't fallback if already using Flash model
    if (currentModel === fallbackModel) {
      return null;
    }

    // Check if config has a fallback handler (set by CLI package)
    const fallbackHandler = this.config.flashFallbackHandler;
    if (typeof fallbackHandler === 'function') {
      try {
        const accepted = await fallbackHandler(
          currentModel,
          fallbackModel,
          error,
        );
        if (accepted !== false && accepted !== null) {
          this.config.setModel(fallbackModel);
          return fallbackModel;
        }
        // Check if the model was switched manually in the handler
        if (this.config.getModel() === fallbackModel) {
          return null; // Model was switched but don't continue with current prompt
        }
      } catch (error) {
        console.warn('Flash fallback handler failed:', error);
      }
    }

    return null;
  }

  /**
   * Sends a message to the model and returns the response.
   *
   * @remarks
   * This method will wait for the previous message to be processed before
   * sending the next message.
   *
   * @see {@link Chat#sendMessageStream} for streaming method.
   * @param params - parameters for sending messages within a chat session.
   * @returns The model's response.
   *
   * @example
   * ```ts
   * const chat = ai.chats.create({model: 'gemini-2.0-flash'});
   * const response = await chat.sendMessage({
   *   message: 'Why is the sky blue?'
   * });
   * console.log(response.text);
   * ```
   */
  async sendMessage(
    params: SendMessageParameters,
    prompt_id: string,
  ): Promise<GenerateContentResponse> {
    await this.sendPromise;
    const userContent = createUserContent(params.message);
    const requestContents = this.getHistory(true).concat(userContent);

    const startTime = Date.now();
    let response: GenerateContentResponse;

    try {
      const apiCall = () => {
        const modelToUse = this.config.getModel() || DEFAULT_GEMINI_FLASH_MODEL;

        // Prevent Flash model calls immediately after quota error
        if (
          this.config.getQuotaErrorOccurred() &&
          modelToUse === DEFAULT_GEMINI_FLASH_MODEL
        ) {
          throw new Error(
            'Please submit a new query to continue with the Flash model.',
          );
        }

        // Enhanced config merging with systemInstruction protection
        const mergedConfig = { ...this.generationConfig, ...params.config };

        // Log API request with complete information
        this._logApiRequest(
          requestContents,
          modelToUse,
          prompt_id,
          mergedConfig,
          false, // 非流式
          'user_input',
          { userMessage: params.message },
        );

        // Ensure systemInstruction is preserved if it exists in generationConfig
        // but not in params.config (prevent accidental override)
        if (
          this.generationConfig.systemInstruction &&
          params.config &&
          !params.config.systemInstruction
        ) {
          mergedConfig.systemInstruction =
            this.generationConfig.systemInstruction;
        }

        // Debug: Log config merging for SII
        if (this.contentGenerator.constructor.name === 'SIIContentGenerator') {
          // console.log('🔧 GeminiChat: Config merging for SII (sendMessage)');
          // console.log(
          //   `  - generationConfig.systemInstruction exists: ${!!this.generationConfig.systemInstruction}`,
          // );
          // console.log(`  - params.config exists: ${!!params.config}`);
          // console.log(
          //   `  - params.config.systemInstruction exists: ${!!params.config?.systemInstruction}`,
          // );
          // console.log(
          //   `  - merged.systemInstruction exists: ${!!mergedConfig.systemInstruction}`,
          // );
          // console.log(
          //   `  - systemInstruction protected: ${!!this.generationConfig.systemInstruction && !!params.config && !params.config.systemInstruction}`,
          // );

          if (
            this.generationConfig.systemInstruction &&
            typeof this.generationConfig.systemInstruction === 'string'
          ) {
            console.log(
              `  - generationConfig.systemInstruction preview: "${this.generationConfig.systemInstruction.substring(0, 100)}..."`,
            );
          }
          if (
            mergedConfig.systemInstruction &&
            typeof mergedConfig.systemInstruction === 'string'
          ) {
            console.log(
              `  - merged.systemInstruction preview: "${mergedConfig.systemInstruction.substring(0, 100)}..."`,
            );
          }
        }

        return this.contentGenerator.generateContent({
          model: modelToUse,
          contents: requestContents,
          config: mergedConfig,
        });
      };

      response = await retryWithBackoff(apiCall, {
        shouldRetry: (error: Error) => {
          if (error && error.message) {
            if (error.message.includes('429')) return true;
            if (error.message.match(/5\d{2}/)) return true;
          }
          return false;
        },
        onPersistent429: async (authType?: string, error?: unknown) =>
          await this.handleFlashFallback(authType, error),
        authType: this.config.getContentGeneratorConfig()?.authType,
      });
      // 注意：不再在 geminiChat 中记录 API 响应，因为底层的 contentGenerator
      // (siiContentGenerator/openaiContentGenerator) 已经记录了，避免重复记录

      // Token tracking is now handled centrally in uiTelemetry.ts

      this.sendPromise = (async () => {
        const outputContent = response.candidates?.[0]?.content;
        // Because the AFC input contains the entire curated chat history in
        // addition to the new user input, we need to truncate the AFC history
        // to deduplicate the existing chat history.
        const fullAutomaticFunctionCallingHistory =
          response.automaticFunctionCallingHistory;
        const index = this.getHistory(true).length;
        let automaticFunctionCallingHistory: Content[] = [];
        if (fullAutomaticFunctionCallingHistory != null) {
          automaticFunctionCallingHistory =
            fullAutomaticFunctionCallingHistory.slice(index) ?? [];
        }
        const modelOutput = outputContent ? [outputContent] : [];
        this.recordHistory(
          userContent,
          modelOutput,
          automaticFunctionCallingHistory,
        );
      })();
      await this.sendPromise.catch(() => {
        // Resets sendPromise to avoid subsequent calls failing
        this.sendPromise = Promise.resolve();
      });
      return response;
    } catch (error) {
      const durationMs = Date.now() - startTime;
      this._logApiError(durationMs, error, prompt_id);
      this.sendPromise = Promise.resolve();
      throw error;
    }
  }

  /**
   * Sends a message to the model and returns the response in chunks.
   *
   * @remarks
   * This method will wait for the previous message to be processed before
   * sending the next message.
   *
   * @see {@link Chat#sendMessage} for non-streaming method.
   * @param params - parameters for sending the message.
   * @return The model's response.
   *
   * @example
   * ```ts
   * const chat = ai.chats.create({model: 'gemini-2.0-flash'});
   * const response = await chat.sendMessageStream({
   *   message: 'Why is the sky blue?'
   * });
   * for await (const chunk of response) {
   *   console.log(chunk.text);
   * }
   * ```
   */
  async sendMessageStream(
    params: SendMessageParameters,
    prompt_id: string,
  ): Promise<AsyncGenerator<GenerateContentResponse>> {
    await this.sendPromise;
    const userContent = createUserContent(params.message);
    const requestContents = this.getHistory(true).concat(userContent);

    const startTime = Date.now();

    try {
      const apiCall = () => {
        const modelToUse = this.config.getModel();

        // Prevent Flash model calls immediately after quota error
        if (
          this.config.getQuotaErrorOccurred() &&
          modelToUse === DEFAULT_GEMINI_FLASH_MODEL
        ) {
          throw new Error(
            'Please submit a new query to continue with the Flash model.',
          );
        }

        // Enhanced config merging with systemInstruction protection
        const mergedConfig = { ...this.generationConfig, ...params.config };

        // Log API request with complete information for streaming
        this._logApiRequest(
          requestContents,
          modelToUse,
          prompt_id,
          mergedConfig,
          true, // 流式
          'user_input',
          { userMessage: params.message },
        );

        // Ensure systemInstruction is preserved if it exists in generationConfig
        // but not in params.config (prevent accidental override)
        if (
          this.generationConfig.systemInstruction &&
          params.config &&
          !params.config.systemInstruction
        ) {
          mergedConfig.systemInstruction =
            this.generationConfig.systemInstruction;
        }

        // Debug: Log config merging for SII
        if (this.contentGenerator.constructor.name === 'SIIContentGenerator') {
          // console.log(
          //   '🔧 GeminiChat: Config merging for SII (sendMessageStream)',
          // );
          // console.log(
          //   `  - generationConfig.systemInstruction exists: ${!!this.generationConfig.systemInstruction}`,
          // );
          // console.log(`  - params.config exists: ${!!params.config}`);
          // console.log(
          //   `  - params.config.systemInstruction exists: ${!!params.config?.systemInstruction}`,
          // );
          // console.log(
          //   `  - merged.systemInstruction exists: ${!!mergedConfig.systemInstruction}`,
          // );
          // console.log(
          //   `  - systemInstruction protected: ${!!this.generationConfig.systemInstruction && !!params.config && !params.config.systemInstruction}`,
          // );

          if (
            this.generationConfig.systemInstruction &&
            typeof this.generationConfig.systemInstruction === 'string'
          ) {
            console.log(
              `  - generationConfig.systemInstruction preview: "${this.generationConfig.systemInstruction.substring(0, 100)}..."`,
            );
          }
          if (
            mergedConfig.systemInstruction &&
            typeof mergedConfig.systemInstruction === 'string'
          ) {
            console.log(
              `  - merged.systemInstruction preview: "${mergedConfig.systemInstruction.substring(0, 100)}..."`,
            );
          }
        }

        return this.contentGenerator.generateContentStream({
          model: modelToUse,
          contents: requestContents,
          config: mergedConfig,
        });
      };

      // Note: Retrying streams can be complex. If generateContentStream itself doesn't handle retries
      // for transient issues internally before yielding the async generator, this retry will re-initiate
      // the stream. For simple 429/500 errors on initial call, this is fine.
      // If errors occur mid-stream, this setup won't resume the stream; it will restart it.
      const streamResponse = await retryWithBackoff(apiCall, {
        shouldRetry: (error: Error) => {
          // Check error messages for status codes, or specific error names if known
          if (error && error.message) {
            if (error.message.includes('429')) return true;
            if (error.message.match(/5\d{2}/)) return true;
          }
          return false; // Don't retry other errors by default
        },
        onPersistent429: async (authType?: string, error?: unknown) =>
          await this.handleFlashFallback(authType, error),
        authType: this.config.getContentGeneratorConfig()?.authType,
      });

      // Resolve the internal tracking of send completion promise - `sendPromise`
      // for both success and failure response. The actual failure is still
      // propagated by the `await streamResponse`.
      this.sendPromise = Promise.resolve(streamResponse)
        .then(() => undefined)
        .catch(() => undefined);

      const result = this.processStreamResponse(
        streamResponse,
        userContent,
        startTime,
        prompt_id,
      );
      return result;
    } catch (error) {
      const durationMs = Date.now() - startTime;
      this._logApiError(durationMs, error, prompt_id);
      this.sendPromise = Promise.resolve();
      throw error;
    }
  }

  /**
   * Returns the chat history.
   *
   * @remarks
   * The history is a list of contents alternating between user and model.
   *
   * There are two types of history:
   * - The `curated history` contains only the valid turns between user and
   * model, which will be included in the subsequent requests sent to the model.
   * - The `comprehensive history` contains all turns, including invalid or
   *   empty model outputs, providing a complete record of the history.
   *
   * The history is updated after receiving the response from the model,
   * for streaming response, it means receiving the last chunk of the response.
   *
   * The `comprehensive history` is returned by default. To get the `curated
   * history`, set the `curated` parameter to `true`.
   *
   * @param curated - whether to return the curated history or the comprehensive
   *     history.
   * @return History contents alternating between user and model for the entire
   *     chat session.
   */
  getHistory(curated: boolean = false): Content[] {
    const history = curated
      ? extractCuratedHistory(this.history)
      : this.history;
    // Deep copy the history to avoid mutating the history outside of the
    // chat session.
    return structuredClone(history);
  }

  /**
   * Clears the chat history.
   */
  clearHistory(): void {
    this.history = [];
  }

  /**
   * Adds a new entry to the chat history.
   *
   * @param content - The content to add to the history.
   */
  addHistory(content: Content): void {
    this.history.push(content);
  }
  setHistory(history: Content[]): void {
    this.history = history;
  }

  setTools(tools: Tool[]): void {
    this.generationConfig.tools = tools;
  }

  getFinalUsageMetadata(
    chunks: GenerateContentResponse[],
  ): GenerateContentResponseUsageMetadata | undefined {
    const lastChunkWithMetadata = chunks
      .slice()
      .reverse()
      .find((chunk) => chunk.usageMetadata);

    return lastChunkWithMetadata?.usageMetadata;
  }

  private async *processStreamResponse(
    streamResponse: AsyncGenerator<GenerateContentResponse>,
    inputContent: Content,
    startTime: number,
    prompt_id: string,
  ) {
    const outputContent: Content[] = [];
    const chunks: GenerateContentResponse[] = [];
    let errorOccurred = false;

    try {
      for await (const chunk of streamResponse) {
        if (isValidResponse(chunk)) {
          chunks.push(chunk);
          const content = chunk.candidates?.[0]?.content;
          if (content !== undefined) {
            if (this.isThoughtContent(content)) {
              yield chunk;
              continue;
            }
            outputContent.push(content);
          }
        }
        yield chunk;
      }
    } catch (error) {
      errorOccurred = true;
      const durationMs = Date.now() - startTime;
      this._logApiError(durationMs, error, prompt_id);
      throw error;
    }

    if (!errorOccurred) {
      // 注意：不再在 geminiChat 中记录 API 响应，因为底层的 contentGenerator
      // (siiContentGenerator/openaiContentGenerator) 已经记录了，避免重复记录

      const allParts: Part[] = [];
      for (const content of outputContent) {
        if (content.parts) {
          allParts.push(...content.parts);
        }
      }
    }
    this.recordHistory(inputContent, outputContent);
  }

  private recordHistory(
    userInput: Content,
    modelOutput: Content[],
    automaticFunctionCallingHistory?: Content[],
  ) {
    const nonThoughtModelOutput = modelOutput.filter(
      (content) => !this.isThoughtContent(content),
    );

    let outputContents: Content[] = [];
    if (
      nonThoughtModelOutput.length > 0 &&
      nonThoughtModelOutput.every((content) => content.role !== undefined)
    ) {
      outputContents = nonThoughtModelOutput;
    } else if (nonThoughtModelOutput.length === 0 && modelOutput.length > 0) {
      // This case handles when the model returns only a thought.
      // We don't want to add an empty model response in this case.
    } else {
      // When not a function response appends an empty content when model returns empty response, so that the
      // history is always alternating between user and model.
      // Workaround for: https://b.corp.google.com/issues/420354090
      if (!isFunctionResponse(userInput)) {
        outputContents.push({
          role: 'model',
          parts: [],
        } as Content);
      }
    }
    if (
      automaticFunctionCallingHistory &&
      automaticFunctionCallingHistory.length > 0
    ) {
      this.history.push(
        ...extractCuratedHistory(automaticFunctionCallingHistory),
      );
    } else {
      this.history.push(userInput);
    }

    // Consolidate adjacent model roles in outputContents
    const consolidatedOutputContents: Content[] = [];
    for (const content of outputContents) {
      if (this.isThoughtContent(content)) {
        continue;
      }
      const lastContent =
        consolidatedOutputContents[consolidatedOutputContents.length - 1];
      if (this.isTextContent(lastContent) && this.isTextContent(content)) {
        // If both current and last are text, combine their text into the lastContent's first part
        // and append any other parts from the current content.
        lastContent.parts[0].text += content.parts[0].text || '';
        if (content.parts.length > 1) {
          lastContent.parts.push(...content.parts.slice(1));
        }
      } else {
        consolidatedOutputContents.push(content);
      }
    }

    if (consolidatedOutputContents.length > 0) {
      const lastHistoryEntry = this.history[this.history.length - 1];
      const canMergeWithLastHistory =
        !automaticFunctionCallingHistory ||
        automaticFunctionCallingHistory.length === 0;

      if (
        canMergeWithLastHistory &&
        this.isTextContent(lastHistoryEntry) &&
        this.isTextContent(consolidatedOutputContents[0])
      ) {
        // If both current and last are text, combine their text into the lastHistoryEntry's first part
        // and append any other parts from the current content.
        lastHistoryEntry.parts[0].text +=
          consolidatedOutputContents[0].parts[0].text || '';
        if (consolidatedOutputContents[0].parts.length > 1) {
          lastHistoryEntry.parts.push(
            ...consolidatedOutputContents[0].parts.slice(1),
          );
        }
        consolidatedOutputContents.shift(); // Remove the first element as it's merged
      }
      this.history.push(...consolidatedOutputContents);
    }
  }

  private isTextContent(
    content: Content | undefined,
  ): content is Content & { parts: [{ text: string }, ...Part[]] } {
    return !!(
      content &&
      content.role === 'model' &&
      content.parts &&
      content.parts.length > 0 &&
      typeof content.parts[0].text === 'string' &&
      content.parts[0].text !== ''
    );
  }

  private isThoughtContent(
    content: Content | undefined,
  ): content is Content & { parts: [{ thought: boolean }, ...Part[]] } {
    return !!(
      content &&
      content.role === 'model' &&
      content.parts &&
      content.parts.length > 0 &&
      typeof content.parts[0].thought === 'boolean' &&
      content.parts[0].thought === true
    );
  }
}
