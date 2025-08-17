/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ConfigPersistenceManager,
  SIIEnvironmentManager,
} from '@gair/sii-cli-core';
import { Box, Text } from 'ink';
import React, { useCallback, useState } from 'react';
import { Colors } from '../colors.js';
import { Key, useKeypress } from '../hooks/useKeypress.js';

/**
 * 配置选项
 */
interface ConfigOption {
  key: string;
  title: string;
  description: string;
}

/**
 * SII 配置对话框属性
 */
interface SIIConfigDialogProps {
  /** 关闭对话框回调 */
  onClose: () => void;
  /** 配置完成回调 */
  onConfigured: () => void;
  /** 初始错误消息 */
  initialErrorMessage?: string;
}

/**
 * 配置步骤
 */
enum ConfigStep {
  OPTION_SELECTION = 'option_selection',
  MANUAL_INPUT = 'manual_input',
  MIGRATION_CONFIRM = 'migration_confirm',
  PERSISTENCE_RESULT = 'persistence_result',
}

/**
 * 稳定的 SII 配置对话框组件 - 修复焦点切换导致的"OI"插入bug
 */
export const StableSIIConfigDialog: React.FC<SIIConfigDialogProps> = ({
  onClose,
  onConfigured,
  initialErrorMessage,
}) => {
  const [currentStep, setCurrentStep] = useState<ConfigStep>(
    ConfigStep.OPTION_SELECTION,
  );
  const [selectedOption, setSelectedOption] = useState(0);
  const [errorMessage, setErrorMessage] = useState(initialErrorMessage || '');
  const [isProcessing, setIsProcessing] = useState(false);
  const [persistenceResult, setPersistenceResult] = useState<string>('');

  // 手动输入状态
  const [manualConfig, setManualConfig] = useState({
    apiKey: '',
    model: '',
    baseUrl: '',
  });
  const [currentField, setCurrentField] = useState(0);
  const [inputValue, setInputValue] = useState('');

  // 检查是否可以进行迁移
  const canMigrate = SIIEnvironmentManager.canAutoMigrate();

  // 配置选项
  const configOptions: ConfigOption[] = [
    ...(canMigrate
      ? [
          {
            key: 'migrate',
            title: '使用现有 OpenAI 配置',
            description: '自动将现有的 OPENAI_* 环境变量迁移为 SII_ 前缀变量',
          },
        ]
      : []),
    {
      key: 'manual',
      title: '手动输入新配置',
      description: '手动输入 SII OpenAI API 密钥和模型配置',
    },
    {
      key: 'skip',
      title: '跳过配置',
      description: '稍后手动配置环境变量',
    },
  ];

  // 手动输入字段
  const manualFields = [
    {
      key: 'apiKey',
      label: 'OpenAI API 密钥',
      required: true,
      sensitive: true,
    },
    {
      key: 'model',
      label: '模型名称 (如: gpt-4)',
      required: true,
      sensitive: false,
    },
    {
      key: 'baseUrl',
      label: 'API 端点 (可选)',
      required: false,
      sensitive: false,
    },
  ];

  // 获取字段值
  const getFieldValue = (fieldKey: string): string => {
    return manualConfig[fieldKey as keyof typeof manualConfig] || '';
  };

  // 处理选项选择
  const handleOptionSelect = useCallback(
    async (optionKey: string) => {
      setErrorMessage('');

      switch (optionKey) {
        case 'migrate':
          setCurrentStep(ConfigStep.MIGRATION_CONFIRM);
          break;
        case 'manual':
          setCurrentStep(ConfigStep.MANUAL_INPUT);
          setInputValue(manualConfig.apiKey);
          break;
        case 'skip':
          onClose();
          break;
      }
    },
    [manualConfig.apiKey, onClose],
  );

  // 处理迁移确认
  const handleMigrationConfirm = useCallback(async () => {
    setIsProcessing(true);

    try {
      // 执行自动迁移
      const migrationResult = SIIEnvironmentManager.performAutoMigration();

      if (migrationResult.success) {
        // 持久化配置
        const envVars: Record<string, string> = {};
        migrationResult.migratedVars.forEach((varName: string) => {
          const value = process.env[varName];
          if (value) {
            envVars[varName] = value;
          }
        });

        const persistResult =
          await ConfigPersistenceManager.persistSIIEnvironmentVariables(
            envVars,
          );

        let resultMessage = '[OK] 迁移成功完成！\n\n';
        resultMessage += `已迁移 ${migrationResult.migratedCount} 个环境变量。\n\n`;

        if (persistResult.success) {
          resultMessage += `[OK] 配置已写入：${persistResult.filePath}\n\n`;

          // 尝试自动刷新环境变量
          try {
            const refreshResult =
              await ConfigPersistenceManager.autoRefreshEnvironment(
                persistResult.filePath!,
              );
            if (refreshResult.success) {
              resultMessage += `[OK] 环境变量已自动刷新（${refreshResult.method}）\n\n`;
              resultMessage += `🎉 配置已生效！您可以立即使用 SII CLI。\n\n`;
            } else {
              resultMessage += `⚠️ 自动刷新失败：${refreshResult.error}\n\n`;
              resultMessage += `请手动重新加载配置：${persistResult.manualCommand}\n\n`;
              resultMessage += `或重启终端以使配置生效。\n\n`;
            }
          } catch (error) {
            resultMessage += `⚠️ 自动刷新过程中出错：${error}\n\n`;
            resultMessage += `请手动重新加载配置：${persistResult.manualCommand}\n\n`;
          }
        } else {
          resultMessage += `⚠️ 自动写入失败，请手动设置：\n\n`;
          resultMessage += `${persistResult.manualCommand}\n\n`;
        }

        resultMessage += '按 Enter 键继续...';
        setPersistenceResult(resultMessage);
        setCurrentStep(ConfigStep.PERSISTENCE_RESULT);
      } else {
        setErrorMessage(`迁移失败: ${migrationResult.error}`);
        setCurrentStep(ConfigStep.OPTION_SELECTION);
      }
    } catch (error) {
      setErrorMessage(`迁移过程中出错: ${error}`);
      setCurrentStep(ConfigStep.OPTION_SELECTION);
    } finally {
      setIsProcessing(false);
    }
  }, []);

  // 处理手动字段提交
  const handleManualFieldSubmit = useCallback(async () => {
    const field = manualFields[currentField];

    // 验证必填字段
    if (field.required && !inputValue.trim()) {
      setErrorMessage(`${field.label} 是必填项`);
      return;
    }

    // 更新配置
    const newConfig = {
      ...manualConfig,
      [field.key]: inputValue.trim(),
    };
    setManualConfig(newConfig);

    // 移动到下一个字段或完成配置
    if (currentField < manualFields.length - 1) {
      setCurrentField(currentField + 1);
      setInputValue(getFieldValue(manualFields[currentField + 1].key));
    } else {
      // 完成手动配置
      await handleManualConfigComplete(newConfig);
    }
  }, [currentField, inputValue, manualConfig]);

  // 完成手动配置
  const handleManualConfigComplete = useCallback(
    async (config: typeof manualConfig) => {
      setIsProcessing(true);

      try {
        const envVars: Record<string, string> = {
          SII_OPENAI_API_KEY: config.apiKey,
          SII_OPENAI_MODEL: config.model,
        };

        if (config.baseUrl) {
          envVars.SII_OPENAI_BASE_URL = config.baseUrl;
        }

        // 设置当前会话的环境变量
        Object.entries(envVars).forEach(([key, value]) => {
          process.env[key] = value;
        });

        // 持久化配置
        const persistResult =
          await ConfigPersistenceManager.persistSIIEnvironmentVariables(
            envVars,
          );

        let resultMessage = '[OK] 配置完成！\n\n';

        if (persistResult.success) {
          resultMessage += `[OK] 配置已写入：${persistResult.filePath}\n\n`;

          // 尝试自动刷新环境变量
          try {
            const refreshResult =
              await ConfigPersistenceManager.autoRefreshEnvironment(
                persistResult.filePath!,
              );
            if (refreshResult.success) {
              resultMessage += `[OK] 环境变量已自动刷新（${refreshResult.method}）\n\n`;
              resultMessage += `🎉 配置已生效！您可以立即使用 SII CLI。\n\n`;
            } else {
              resultMessage += `⚠️ 自动刷新失败：${refreshResult.error}\n\n`;
              resultMessage += `请手动重新加载配置：${persistResult.manualCommand}\n\n`;
              resultMessage += `或重启终端以使配置生效。\n\n`;
            }
          } catch (error) {
            resultMessage += `⚠️ 自动刷新过程中出错：${error}\n\n`;
            resultMessage += `请手动重新加载配置：${persistResult.manualCommand}\n\n`;
          }
        } else {
          resultMessage += `⚠️ 自动写入失败，请手动设置：\n\n`;
          resultMessage += `${persistResult.manualCommand}\n\n`;
        }

        resultMessage += '按 Enter 键继续...';
        setPersistenceResult(resultMessage);
        setCurrentStep(ConfigStep.PERSISTENCE_RESULT);
      } catch (error) {
        setErrorMessage(`配置过程中出错: ${error}`);
        setCurrentStep(ConfigStep.OPTION_SELECTION);
      } finally {
        setIsProcessing(false);
      }
    },
    [],
  );

  // 🔧 关键修复：处理键盘输入，防止焦点切换导致的"OI"插入bug，并支持真正的粘贴功能
  const handleKeypress = useCallback(
    async (key: Key) => {
      if (isProcessing) return;

      // 🛡️ 精确的焦点切换事件过滤 - 只过滤非用户输入的事件序列
      if (!key.sequence || key.sequence.length === 0) return;

      // 📋 处理真正的粘贴操作 - 这是关键的粘贴功能实现
      if (key.paste && currentStep === ConfigStep.MANUAL_INPUT) {
        // 处理终端粘贴：清理粘贴内容，过滤控制字符
        let cleanInput = (key.sequence || '')
          // 过滤 ESC 开头的控制序列（如 \u001b[200~、\u001b[201~ 等）
          .replace(/\u001b\[[0-9;]*[a-zA-Z]/g, '') // eslint-disable-line no-control-regex
          // 过滤粘贴开始标记 [200~
          .replace(/\[200~/g, '')
          // 过滤粘贴结束标记 [201~
          .replace(/\[201~/g, '')
          // 过滤单独的 [ 和 ~ 字符（可能是粘贴标记的残留）
          .replace(/^\[|~$/g, '');

        // 再过滤所有不可见字符（ASCII < 32，除了回车换行）
        cleanInput = cleanInput
          .split('')
          .filter((ch) => ch.charCodeAt(0) >= 32)
          .join('');

        if (cleanInput.length > 0) {
          console.log(
            `[DEBUG] StableSIIConfigDialog 处理粘贴内容: ${cleanInput.length} 个字符`,
          );
          setInputValue(inputValue + cleanInput);
        }
        return;
      }

      // 📋 处理粘贴快捷键检测 (Ctrl+V 或 Cmd+V) - 提供用户指导
      if (
        (key.ctrl && key.sequence === 'v') ||
        (key.meta && key.sequence === 'v')
      ) {
        if (currentStep === ConfigStep.MANUAL_INPUT) {
          console.log(
            '[INFO] 检测到粘贴快捷键。在终端环境中，请使用右键菜单或终端的粘贴功能。',
          );
        }
        return;
      }

      // 🔍 过滤掉 escape 序列开头的非标准输入（这些通常是焦点切换产生的）
      // 但保留标准的功能键和用户真实输入
      if (key.sequence.startsWith('\x1b')) {
        // 允许标准的功能键
        const allowedEscapeKeys = [
          'escape',
          'up',
          'down',
          'left',
          'right',
          'tab',
          'home',
          'end',
          'pageup',
          'pagedown',
        ];
        if (!allowedEscapeKeys.includes(key.name)) {
          console.log(
            `[DEBUG] StableSIIConfigDialog 过滤掉非标准escape序列: ${JSON.stringify(key.sequence)}, name: ${key.name}`,
          );
          return;
        }
      }

      // 🚫 过滤掉明显的焦点切换控制序列（但不过滤用户真实输入的字符）
      const focusChangeSequences = [
        '\x1b[O', // 焦点切换产生的序列
        '\x1b[I', // 焦点切换产生的序列
        '\x1bO', // 简化形式
        '\x1bI', // 简化形式
      ];

      // 只过滤明确的控制序列，不过滤单个字符
      if (focusChangeSequences.some((seq) => key.sequence.startsWith(seq))) {
        console.log(
          `[DEBUG] StableSIIConfigDialog 过滤掉焦点切换序列: ${JSON.stringify(key.sequence)}`,
        );
        return;
      }

      if (currentStep === ConfigStep.OPTION_SELECTION) {
        if (key.name === 'up' && selectedOption > 0) {
          setSelectedOption(selectedOption - 1);
        } else if (
          key.name === 'down' &&
          selectedOption < configOptions.length - 1
        ) {
          setSelectedOption(selectedOption + 1);
        } else if (key.name === 'return') {
          handleOptionSelect(configOptions[selectedOption].key);
        } else if (key.name === 'escape') {
          onClose();
        }
      } else if (currentStep === ConfigStep.MANUAL_INPUT) {
        if (key.name === 'return') {
          handleManualFieldSubmit();
        } else if (key.name === 'escape') {
          setCurrentStep(ConfigStep.OPTION_SELECTION);
          setInputValue('');
          setCurrentField(0);
        } else if (key.name === 'tab') {
          // 跳到下一个字段
          if (currentField < manualFields.length - 1) {
            setCurrentField(currentField + 1);
            setInputValue(getFieldValue(manualFields[currentField + 1].key));
          }
        } else if (key.name === 'backspace') {
          setInputValue(inputValue.slice(0, -1));
        } else if (
          !key.ctrl &&
          !key.meta &&
          key.sequence &&
          key.sequence.length === 1
        ) {
          // [OK] 严格的字符输入验证 - 只接受可打印的ASCII字符
          const char = key.sequence;
          const charCode = char.charCodeAt(0);
          if (charCode >= 32 && charCode <= 126) {
            // 可打印ASCII范围
            setInputValue(inputValue + char);
          } else {
            console.log(
              `[DEBUG] 过滤掉非可打印字符: charCode=${charCode}, char=${JSON.stringify(char)}`,
            );
          }
        }
      } else if (currentStep === ConfigStep.MIGRATION_CONFIRM) {
        if (
          key.name === 'return' ||
          key.sequence === 'y' ||
          key.sequence === 'Y'
        ) {
          handleMigrationConfirm();
        } else if (
          key.name === 'escape' ||
          key.sequence === 'n' ||
          key.sequence === 'N'
        ) {
          setCurrentStep(ConfigStep.OPTION_SELECTION);
        }
      } else if (currentStep === ConfigStep.PERSISTENCE_RESULT) {
        if (key.name === 'return' || key.name === 'escape') {
          onConfigured();
          onClose();
        }
      }
    },
    [
      isProcessing,
      currentStep,
      selectedOption,
      configOptions,
      currentField,
      inputValue,
      handleOptionSelect,
      handleManualFieldSubmit,
      handleMigrationConfirm,
      getFieldValue,
      onClose,
      onConfigured,
    ],
  );

  useKeypress(handleKeypress, { isActive: true });

  // 渲染选项选择界面
  const renderOptionSelection = () => (
    <Box flexDirection="column">
      <Box marginBottom={1}>
        <Text color={Colors.AccentBlue} bold>
          🔧 SII CLI 配置设置
        </Text>
      </Box>

      {errorMessage && (
        <Box marginBottom={1}>
          <Text color={Colors.AccentRed}>{errorMessage}</Text>
        </Box>
      )}

      <Box marginBottom={1}>
        <Text>请选择配置方式：</Text>
      </Box>

      {configOptions.map((option, index) => (
        <Box key={option.key} marginBottom={1}>
          <Text
            color={index === selectedOption ? Colors.AccentBlue : undefined}
          >
            {index === selectedOption ? '● ' : '  '}
            {option.title}
          </Text>
        </Box>
      ))}

      <Box marginTop={1}>
        <Text dimColor>使用 ↑↓ 选择，Enter 确认，Esc 取消</Text>
      </Box>
    </Box>
  );

  // 渲染手动输入界面
  const renderManualInput = () => {
    const field = manualFields[currentField];
    const displayValue =
      field.sensitive && inputValue
        ? '*'.repeat(inputValue.length)
        : inputValue;

    return (
      <Box flexDirection="column">
        <Box marginBottom={1}>
          <Text color={Colors.AccentBlue} bold>
            🔧 手动配置 SII CLI
          </Text>
        </Box>

        {errorMessage && (
          <Box marginBottom={1}>
            <Text color={Colors.AccentRed}>{errorMessage}</Text>
          </Box>
        )}

        <Box marginBottom={1}>
          <Text>
            {field.label}{' '}
            {field.required && <Text color={Colors.AccentRed}>*</Text>}:
          </Text>
        </Box>

        <Box marginBottom={1}>
          <Text color={Colors.AccentBlue}>{displayValue}</Text>
          <Text color={Colors.AccentBlue}>█</Text>
        </Box>

        <Box marginTop={1}>
          <Text dimColor>输入完成后按 Enter，Tab 跳到下一项，Esc 返回</Text>
        </Box>

        <Box marginTop={1}>
          <Text dimColor>
            💡 粘贴支持：右键菜单粘贴 | Shift+Insert | 终端原生粘贴功能
          </Text>
        </Box>
      </Box>
    );
  };

  // 渲染迁移确认界面
  const renderMigrationConfirm = () => (
    <Box flexDirection="column">
      <Box marginBottom={1}>
        <Text color={Colors.AccentBlue} bold>
          🔄 确认自动迁移
        </Text>
      </Box>

      <Box marginBottom={1}>
        <Text>检测到现有的 OpenAI 环境变量配置。</Text>
      </Box>

      <Box marginBottom={1}>
        <Text>是否要将这些配置自动迁移为 SII_ 前缀变量？</Text>
      </Box>

      <Box marginTop={1}>
        <Text dimColor>按 Y 确认，N 取消</Text>
      </Box>
    </Box>
  );

  // 渲染持久化结果界面
  const renderPersistenceResult = () => (
    <Box flexDirection="column">
      <Text>{persistenceResult}</Text>
    </Box>
  );

  // 根据当前步骤渲染对应界面
  const renderCurrentStep = () => {
    if (isProcessing) {
      return (
        <Box>
          <Text color={Colors.AccentBlue}>⏳ 正在处理配置...</Text>
        </Box>
      );
    }

    switch (currentStep) {
      case ConfigStep.OPTION_SELECTION:
        return renderOptionSelection();
      case ConfigStep.MANUAL_INPUT:
        return renderManualInput();
      case ConfigStep.MIGRATION_CONFIRM:
        return renderMigrationConfirm();
      case ConfigStep.PERSISTENCE_RESULT:
        return renderPersistenceResult();
      default:
        return renderOptionSelection();
    }
  };

  return (
    <Box
      flexDirection="column"
      padding={1}
      borderStyle="round"
      borderColor={Colors.AccentBlue}
    >
      {renderCurrentStep()}
    </Box>
  );
};
