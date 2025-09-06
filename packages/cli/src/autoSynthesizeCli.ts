/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { AuthType, Config } from '@gair/sii-cli-core';
import * as fs from 'fs';
import * as path from 'path';
import { CliArgs } from './config/config.js';
import { AutoSynthesizeService, SynthesisResult } from './services/autoSynthesizeService.js';

/**
 * 自动合成模式CLI入口函数
 * 根据输入路径类型自动判断单文件或批量模式
 */
export async function runAutoSynthesize(config: Config, argv: CliArgs): Promise<void> {
  if (!argv.autoSynthesize) {
    console.error('❌ Error: --auto-synthesize parameter is required');
    process.exit(1);
  }

  console.log('🚀 Starting Auto-Synthesis Mode');
  console.log(`📁 Input: ${argv.autoSynthesize}`);
  console.log(`🏠 Workspace: ${argv.synthesizeWorkspace || './synthesis-workspace'}`);
  console.log(`🔄 Max turns: ${argv.synthesizeMaxTurns || 3}`);
  const gitTimeoutMinutes = (argv.synthesizeGitTimeoutMinutes ?? 30);
  const execTimeoutMinutes = (argv.synthesizeExecutionTimeoutMinutes ?? 30);
  console.log(`⏰ Git timeout: ${gitTimeoutMinutes === -1 ? 'disabled' : gitTimeoutMinutes + ' minutes'}`);
  console.log(`⏰ Execution timeout: ${execTimeoutMinutes === -1 ? 'disabled' : execTimeoutMinutes + ' minutes'}`);
  
  try {
    // 应用认证覆盖参数（如果提供）
    await applyAuthOverrides(config, argv);

    // 确保GeminiClient正确初始化
    await ensureGeminiClientInitialized(config);

    // 准备Judge配置选项
    const judgeOptions = {
      model: argv.synthesizeJudgeModel,
      temperature: argv.synthesizeJudgeTemperature,
      systemPromptPath: argv.synthesizeJudgeSystemPrompt
    };

    console.log(`🏛️  Judge configuration: model=${judgeOptions.model || 'default'}, temp=${judgeOptions.temperature}`);

    // 保存用户启动目录（轨迹记录基础目录）
    const userStartupDir = process.cwd();
    console.log(`📍 Trajectory base directory: ${userStartupDir}/.sii`);

    // 创建自动合成服务
    const synthesizeService = new AutoSynthesizeService(
      config,
      argv.synthesizeWorkspace || './synthesis-workspace',
      (argv.synthesizeMaxTurns ?? 3),
      gitTimeoutMinutes,
      execTimeoutMinutes,
      userStartupDir, // 传递用户启动目录
      undefined, // judgeApiClient (使用默认)
      judgeOptions
    );

    let results: SynthesisResult[];

    // 自动判断输入类型：文件 vs 目录
    const inputPath = path.resolve(argv.autoSynthesize);
    const stats = fs.statSync(inputPath);

    if (stats.isDirectory()) {
      // 批量模式：目录
      console.log('📁 Detected directory input - Running in batch mode');
      results = await synthesizeService.processBatch(inputPath);
    } else if (stats.isFile()) {
      // 单文件模式
      console.log('📄 Detected file input - Running in single file mode');
      const result = await synthesizeService.processPRData(inputPath);
      results = [result];
    } else {
      throw new Error(`Invalid input path: ${inputPath} (not a file or directory)`);
    }

    // 输出结果摘要
    printResultsSummary(results);

    // 根据成功率决定退出码
    const successCount = results.filter(r => r.success).length;
    if (successCount === 0) {
      console.log('❌ All synthesis attempts failed');
      process.exit(1);
    } else if (successCount < results.length) {
      console.log('⚠️ Some synthesis attempts failed');
      process.exit(2); // 部分失败
    } else {
      console.log('✅ All synthesis attempts succeeded');
      process.exit(0);
    }

  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    console.error('❌ Auto-synthesis failed:', errorMessage);
    
    if (config.getDebugMode()) {
      console.error('Stack trace:', error);
    }
    
    process.exit(1);
  }
}

/**
 * 应用认证覆盖参数
 */
async function applyAuthOverrides(config: Config, argv: CliArgs): Promise<void> {
  // 应用SII认证覆盖参数（如果提供）
  if (argv.synthesizeUsername) {
    process.env.SII_USERNAME = argv.synthesizeUsername;
    console.log('🔑 Applied SII username override');
  }

  if (argv.synthesizePassword) {
    process.env.SII_PASSWORD = argv.synthesizePassword;
    console.log('🔑 Applied SII password override');
  }

  if (argv.synthesizeApiUrl) {
    process.env.SII_BASE_URL = argv.synthesizeApiUrl;
    console.log('🔗 Applied SII API URL override');
  }

  // 应用Judge模型覆盖（如果提供）
  if (argv.synthesizeJudgeModel) {
    // 这里将在Judge集成时实现模型覆盖逻辑
    console.log(`🤖 Judge model override: ${argv.synthesizeJudgeModel}`);
  }

  // 确保配置重新初始化以应用覆盖参数
  try {
    await config.initialize();
    console.log('✅ Configuration reinitialized with overrides');
  } catch (error) {
    console.warn('⚠️ Failed to reinitialize config with overrides:', error);
  }
}

/**
 * 打印结果摘要
 */
function printResultsSummary(results: SynthesisResult[]): void {
  console.log('\n📊 SYNTHESIS RESULTS SUMMARY');
  console.log('═══════════════════════════════');

  const successCount = results.filter(r => r.success).length;
  const executionTimeoutCount = results.filter(r => r.timeout).length;
  const gitTimeoutCount = results.filter(r => r.gitTimeout).length;
  const totalTimeoutCount = executionTimeoutCount + gitTimeoutCount;
  const failureCount = results.length - successCount;
  
  console.log(`📈 Total processed: ${results.length}`);
  console.log(`✅ Successful: ${successCount}`);
  console.log(`❌ Failed: ${failureCount}`);
  if (totalTimeoutCount > 0) {
    console.log(`⏰ Total timeouts: ${totalTimeoutCount}`);
    if (gitTimeoutCount > 0) {
      console.log(`  📥 Git timeouts: ${gitTimeoutCount}`);
    }
    if (executionTimeoutCount > 0) {
      console.log(`  🤖 Execution timeouts: ${executionTimeoutCount}`);
    }
  }
  console.log(`📊 Success rate: ${((successCount / results.length) * 100).toFixed(1)}%`);

  if (results.length > 1) {
    console.log('\n📋 DETAILED RESULTS:');
    results.forEach((result, index) => {
      let status: string;
      let statusText: string;
      
      if (result.success) {
        status = '✅';
        statusText = 'SUCCESS';
      } else if (result.gitTimeout) {
        status = '📥';
        statusText = 'GIT_TIMEOUT';
      } else if (result.timeout) {
        status = '🤖';
        statusText = 'EXECUTION_TIMEOUT';
      } else {
        status = '❌';
        statusText = 'FAILED';
      }
      
      const prId = result.prData.pr_id || `item-${index + 1}`;
      const turns = result.turns;
      const errorInfo = result.errorMessage ? ` (${result.errorMessage})` : '';
      
      console.log(`  ${status} ${prId}: ${turns} turns - ${statusText}${errorInfo}`);
    });
  }

  if (failureCount > 0) {
    console.log('\n⚠️ FAILED ITEMS:');
    results
      .filter(r => !r.success)
      .forEach((result, index) => {
        const prId = result.prData.pr_id || `item-${index + 1}`;
        const error = result.errorMessage || 'Unknown error';
        console.log(`  ❌ ${prId}: ${error}`);
      });
  }

  if (successCount > 0) {
    const avgTurns = results
      .filter(r => r.success)
      .reduce((sum, r) => sum + r.turns, 0) / successCount;
    
    console.log(`\n📈 Average turns for successful cases: ${avgTurns.toFixed(1)}`);
  }

  console.log('═══════════════════════════════\n');
}

/**
 * 确保GeminiClient正确初始化
 */
async function ensureGeminiClientInitialized(config: Config): Promise<void> {
  try {
    // 检查GeminiClient是否已经初始化
    const existingClient = config.getGeminiClient();
    if (existingClient && existingClient.isInitialized()) {
      console.log('✅ GeminiClient already initialized');
      return;
    }
  } catch (error) {
    // GeminiClient不存在或未初始化，需要初始化
  }

  console.log('🔧 Initializing GeminiClient...');

  // 尝试使用SII认证
  try {
    await config.refreshAuth(AuthType.USE_SII);
    console.log('✅ GeminiClient initialized with SII auth');
    return;
  } catch (error) {
    console.log('⚠️ SII auth failed, trying Gemini API...');
  }

  // 如果SII失败，尝试Gemini API
  try {
    await config.refreshAuth(AuthType.USE_GEMINI);
    console.log('✅ GeminiClient initialized with Gemini API');
    return;
  } catch (error) {
    console.log('⚠️ Gemini API auth failed, trying OpenAI...');
  }

  // 如果Gemini失败，尝试OpenAI
  try {
    await config.refreshAuth(AuthType.USE_OPENAI);
    console.log('✅ GeminiClient initialized with OpenAI');
    return;
  } catch (error) {
    throw new Error(`Failed to initialize GeminiClient with any auth method. Please check your authentication configuration. Last error: ${error instanceof Error ? error.message : String(error)}`);
  }
}