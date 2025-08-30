#!/usr/bin/env node
/**
 * 工具参数分析脚本 (JavaScript 版本)
 * 扫描所有工具文件，提取参数定义，检测类型冲突
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

class ToolParameterAnalyzer {
  constructor(toolsDirectory) {
    this.toolsDirectory = toolsDirectory;
    this.tools = [];
  }

  /**
   * 分析所有工具文件
   */
  async analyze() {
    console.log(`🔍 扫描工具目录: ${this.toolsDirectory}`);
    
    // 扫描所有 TypeScript 文件
    const tsFiles = this.scanTsFiles(this.toolsDirectory);
    console.log(`📁 找到 ${tsFiles.length} 个 TypeScript 文件`);

    // 解析每个文件
    for (const filePath of tsFiles) {
      try {
        await this.analyzeFile(filePath);
      } catch (error) {
        console.warn(`⚠️  解析文件失败: ${filePath}`, error.message);
      }
    }

    // 检测冲突
    const conflicts = this.detectConflicts();
    
    // 生成统计信息
    const statistics = this.generateStatistics(conflicts);

    return {
      tools: this.tools,
      conflicts,
      statistics
    };
  }

  /**
   * 扫描目录下的所有 TypeScript 文件
   */
  scanTsFiles(directory) {
    const files = [];
    
    const scanDir = (dir) => {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      
      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        
        if (entry.isDirectory()) {
          // 递归扫描子目录
          scanDir(fullPath);
        } else if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) {
          files.push(fullPath);
        }
      }
    };

    scanDir(directory);
    return files;
  }

  /**
   * 分析单个文件
   */
  async analyzeFile(filePath) {
    const content = fs.readFileSync(filePath, 'utf-8');
    const fileName = path.basename(filePath);

    // 使用正则表达式提取接口定义
    const interfaces = this.extractParameterInterfaces(content);
    
    for (const interfaceInfo of interfaces) {
      const toolInfo = this.extractToolInfo(interfaceInfo, fileName);
      if (toolInfo) {
        this.tools.push(toolInfo);
      }
    }
  }

  /**
   * 提取参数接口定义
   */
  extractParameterInterfaces(content) {
    const interfaces = [];

    // 更强大的接口匹配正则表达式，能处理嵌套的大括号
    const interfaceRegex = /export\s+interface\s+(\w*(?:Params|Parameters|ToolParams))\s*\{/g;

    let match;
    while ((match = interfaceRegex.exec(content)) !== null) {
      const interfaceName = match[1];
      const startPos = match.index + match[0].length;

      // 手动匹配大括号，处理嵌套情况
      let braceCount = 1;
      let pos = startPos;
      let interfaceBody = '';

      while (pos < content.length && braceCount > 0) {
        const char = content[pos];
        if (char === '{') {
          braceCount++;
        } else if (char === '}') {
          braceCount--;
        }

        if (braceCount > 0) {
          interfaceBody += char;
        }
        pos++;
      }

      if (braceCount === 0) {
        interfaces.push({
          name: interfaceName,
          body: interfaceBody
        });
      }
    }

    return interfaces;
  }

  /**
   * 提取工具信息
   */
  extractToolInfo(interfaceInfo, fileName) {
    const interfaceName = interfaceInfo.name;
    
    // 推断工具名称
    const toolName = this.inferToolName(fileName, interfaceName);
    
    // 提取参数
    const parameters = this.extractParameters(interfaceInfo.body);

    return {
      fileName,
      toolName,
      interfaceName,
      parameters
    };
  }

  /**
   * 推断工具名称
   */
  inferToolName(fileName, interfaceName) {
    // 从文件名推断
    const baseName = fileName.replace('.ts', '').replace(/[-_]/g, ' ');
    
    // 从接口名推断
    const toolFromInterface = interfaceName
      .replace(/Params$|Parameters$|ToolParams$/, '')
      .replace(/([A-Z])/g, ' $1')
      .trim()
      .toLowerCase();

    return toolFromInterface || baseName;
  }

  /**
   * 提取参数信息
   */
  extractParameters(interfaceBody) {
    const parameters = [];

    // 首先尝试匹配带 JSDoc 注释的参数
    const paramWithDocRegex = /\/\*\*\s*\n\s*\*\s*([^*]*(?:\*(?!\/)[^*]*)*)\s*\*\/\s*\n\s*(\w+)(\?)?:\s*([^;]+);/gs;

    let match;
    while ((match = paramWithDocRegex.exec(interfaceBody)) !== null) {
      const [, description, paramName, optional, typeStr] = match;

      parameters.push({
        name: paramName,
        type: this.simplifyType(typeStr.trim()),
        rawType: typeStr.trim(),
        isOptional: !!optional,
        description: description ? description.trim() : undefined
      });
    }

    // 然后匹配所有参数（包括没有注释的），但排除注释中的内容
    // 先移除所有注释内容
    const cleanBody = interfaceBody.replace(/\/\*\*[\s\S]*?\*\//g, '');

    const allParamRegex = /(\w+)(\?)?:\s*([^;]+);/g;
    const foundParams = new Set(parameters.map(p => p.name));

    let simpleMatch;
    while ((simpleMatch = allParamRegex.exec(cleanBody)) !== null) {
      const [, paramName, optional, typeStr] = simpleMatch;

      // 跳过已经找到的参数
      if (!foundParams.has(paramName)) {
        parameters.push({
          name: paramName,
          type: this.simplifyType(typeStr.trim()),
          rawType: typeStr.trim(),
          isOptional: !!optional,
          description: undefined
        });
      }
    }

    return parameters;
  }

  /**
   * 简化类型表示
   */
  simplifyType(typeStr) {
    // 移除空格和换行
    const cleaned = typeStr.replace(/\s+/g, ' ').trim();
    
    // 标准化常见类型
    const typeMap = {
      'string | string[]': 'string|string[]',
      'string[]': 'string[]',
      'number[]': 'number[]',
      'boolean': 'boolean',
      'string': 'string',
      'number': 'number',
    };

    return typeMap[cleaned] || cleaned;
  }

  /**
   * 检测参数类型冲突
   */
  detectConflicts() {
    const parameterMap = new Map();

    // 收集所有参数
    for (const tool of this.tools) {
      for (const param of tool.parameters) {
        if (!parameterMap.has(param.name)) {
          parameterMap.set(param.name, []);
        }
        parameterMap.get(param.name).push({
          toolName: tool.toolName,
          type: param.type,
          fileName: tool.fileName
        });
      }
    }

    // 检测冲突
    const conflicts = [];
    
    for (const [paramName, usages] of parameterMap) {
      const uniqueTypes = new Set(usages.map(u => u.type));
      
      if (uniqueTypes.size > 1) {
        conflicts.push({
          parameterName: paramName,
          conflicts: usages
        });
      }
    }

    return conflicts.sort((a, b) => a.parameterName.localeCompare(b.parameterName));
  }

  /**
   * 生成统计信息
   */
  generateStatistics(conflicts) {
    const allParameters = this.tools.flatMap(t => t.parameters);
    const uniqueParameterNames = new Set(allParameters.map(p => p.name));

    return {
      totalTools: this.tools.length,
      totalParameters: allParameters.length,
      conflictCount: conflicts.length,
      uniqueParameterNames: uniqueParameterNames.size
    };
  }
}

/**
 * 报告生成器
 */
class ReportGenerator {
  /**
   * 生成 Markdown 报告
   */
  static generateMarkdownReport(result) {
    let report = '# 工具参数分析报告\n\n';
    
    // 统计信息
    report += '## 📊 统计信息\n\n';
    report += `- **总工具数**: ${result.statistics.totalTools}\n`;
    report += `- **总参数数**: ${result.statistics.totalParameters}\n`;
    report += `- **唯一参数名**: ${result.statistics.uniqueParameterNames}\n`;
    report += `- **类型冲突数**: ${result.statistics.conflictCount}\n\n`;

    // 类型冲突详情
    if (result.conflicts.length > 0) {
      report += '## ⚠️ 类型冲突检测\n\n';
      
      for (const conflict of result.conflicts) {
        report += `### 参数: \`${conflict.parameterName}\`\n\n`;
        report += '| 工具名 | 类型 | 文件 |\n';
        report += '|--------|------|------|\n';
        
        for (const c of conflict.conflicts) {
          report += `| ${c.toolName} | \`${c.type}\` | ${c.fileName} |\n`;
        }
        report += '\n';
      }
    } else {
      report += '## ✅ 无类型冲突\n\n所有参数类型一致！\n\n';
    }

    // 完整参数列表
    report += '## 📋 完整参数列表\n\n';
    
    for (const tool of result.tools.sort((a, b) => a.toolName.localeCompare(b.toolName))) {
      report += `### ${tool.toolName} (${tool.fileName})\n\n`;
      
      if (tool.parameters.length > 0) {
        report += '| 参数名 | 类型 | 可选 | 描述 |\n';
        report += '|--------|------|------|------|\n';
        
        for (const param of tool.parameters) {
          const optional = param.isOptional ? '✓' : '';
          const description = param.description || '';
          report += `| \`${param.name}\` | \`${param.type}\` | ${optional} | ${description} |\n`;
        }
      } else {
        report += '*无参数*\n';
      }
      report += '\n';
    }

    return report;
  }

  /**
   * 生成 JSON 报告
   */
  static generateJsonReport(result) {
    return JSON.stringify(result, null, 2);
  }

  /**
   * 生成控制台友好的报告
   */
  static generateConsoleReport(result) {
    let report = '\n🔍 工具参数分析报告\n';
    report += '='.repeat(50) + '\n\n';

    // 统计信息
    report += '📊 统计信息:\n';
    report += `   总工具数: ${result.statistics.totalTools}\n`;
    report += `   总参数数: ${result.statistics.totalParameters}\n`;
    report += `   唯一参数名: ${result.statistics.uniqueParameterNames}\n`;
    report += `   类型冲突数: ${result.statistics.conflictCount}\n\n`;

    // 类型冲突
    if (result.conflicts.length > 0) {
      report += '⚠️  类型冲突检测:\n';
      report += '-'.repeat(30) + '\n';
      
      for (const conflict of result.conflicts) {
        report += `\n参数: ${conflict.parameterName}\n`;
        for (const c of conflict.conflicts) {
          report += `  - ${c.toolName}: ${c.type} (${c.fileName})\n`;
        }
      }
    } else {
      report += '✅ 无类型冲突发现\n';
    }

    return report;
  }
}

// 主函数
async function main() {
  const toolsDir = path.join(process.cwd(), 'packages/core/src/tools');
  
  if (!fs.existsSync(toolsDir)) {
    console.error(`❌ 工具目录不存在: ${toolsDir}`);
    process.exit(1);
  }

  const analyzer = new ToolParameterAnalyzer(toolsDir);
  
  try {
    console.log('🚀 开始分析工具参数...\n');
    const result = await analyzer.analyze();
    
    // 输出格式选择
    const format = process.argv[2] || 'console';
    
    switch (format) {
      case 'json':
        console.log(ReportGenerator.generateJsonReport(result));
        break;
      case 'markdown':
        console.log(ReportGenerator.generateMarkdownReport(result));
        break;
      default:
        console.log(ReportGenerator.generateConsoleReport(result));
    }

    // 保存报告文件
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const reportDir = path.join(process.cwd(), 'reports');
    
    if (!fs.existsSync(reportDir)) {
      fs.mkdirSync(reportDir, { recursive: true });
    }

    // 保存 Markdown 报告
    const markdownPath = path.join(reportDir, `tool-parameters-${timestamp}.md`);
    fs.writeFileSync(markdownPath, ReportGenerator.generateMarkdownReport(result));
    
    // 保存 JSON 报告
    const jsonPath = path.join(reportDir, `tool-parameters-${timestamp}.json`);
    fs.writeFileSync(jsonPath, ReportGenerator.generateJsonReport(result));

    console.log(`\n📄 报告已保存:`);
    console.log(`   Markdown: ${markdownPath}`);
    console.log(`   JSON: ${jsonPath}`);

    // 如果有冲突，以非零状态码退出
    if (result.conflicts.length > 0) {
      console.log(`\n⚠️  发现 ${result.conflicts.length} 个参数类型冲突`);
      process.exit(1);
    } else {
      console.log('\n✅ 所有参数类型一致');
    }

  } catch (error) {
    console.error('❌ 分析失败:', error);
    process.exit(1);
  }
}

// 运行主函数
if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}

export { ReportGenerator, ToolParameterAnalyzer };

