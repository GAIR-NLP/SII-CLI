#!/usr/bin/env ts-node
/**
 * 工具参数分析脚本
 * 扫描所有工具文件，提取参数定义，检测类型冲突
 */

import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';

interface ParameterInfo {
  name: string;
  type: string;
  isOptional: boolean;
  description?: string;
  rawType: string; // 原始类型字符串，用于精确比较
}

interface ToolInfo {
  fileName: string;
  toolName: string;
  interfaceName: string;
  parameters: ParameterInfo[];
}

interface ConflictInfo {
  parameterName: string;
  conflicts: Array<{
    toolName: string;
    type: string;
    fileName: string;
  }>;
}

interface AnalysisResult {
  tools: ToolInfo[];
  conflicts: ConflictInfo[];
  statistics: {
    totalTools: number;
    totalParameters: number;
    conflictCount: number;
    uniqueParameterNames: number;
  };
}

class ToolParameterAnalyzer {
  private sourceFiles: ts.SourceFile[] = [];
  private tools: ToolInfo[] = [];

  constructor(private toolsDirectory: string) {}

  /**
   * 分析所有工具文件
   */
  async analyze(): Promise<AnalysisResult> {
    console.log(`🔍 扫描工具目录: ${this.toolsDirectory}`);
    
    // 扫描所有 TypeScript 文件
    const tsFiles = this.scanTsFiles(this.toolsDirectory);
    console.log(`📁 找到 ${tsFiles.length} 个 TypeScript 文件`);

    // 解析每个文件
    for (const filePath of tsFiles) {
      try {
        await this.analyzeFile(filePath);
      } catch (error) {
        console.warn(`⚠️  解析文件失败: ${filePath}`, error);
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
  private scanTsFiles(directory: string): string[] {
    const files: string[] = [];
    
    const scanDir = (dir: string) => {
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
  private async analyzeFile(filePath: string): Promise<void> {
    const content = fs.readFileSync(filePath, 'utf-8');
    const sourceFile = ts.createSourceFile(
      filePath,
      content,
      ts.ScriptTarget.Latest,
      true
    );

    this.sourceFiles.push(sourceFile);

    // 查找参数接口定义
    const interfaces = this.findParameterInterfaces(sourceFile);
    
    for (const interfaceDecl of interfaces) {
      const toolInfo = this.extractToolInfo(sourceFile, interfaceDecl, filePath);
      if (toolInfo) {
        this.tools.push(toolInfo);
      }
    }
  }

  /**
   * 查找参数接口定义
   */
  private findParameterInterfaces(sourceFile: ts.SourceFile): ts.InterfaceDeclaration[] {
    const interfaces: ts.InterfaceDeclaration[] = [];

    const visit = (node: ts.Node) => {
      if (ts.isInterfaceDeclaration(node)) {
        const name = node.name.text;
        // 查找以 Params 或 Parameters 结尾的接口
        if (name.endsWith('Params') || name.endsWith('Parameters') || name.endsWith('ToolParams')) {
          interfaces.push(node);
        }
      }
      ts.forEachChild(node, visit);
    };

    visit(sourceFile);
    return interfaces;
  }

  /**
   * 提取工具信息
   */
  private extractToolInfo(
    sourceFile: ts.SourceFile, 
    interfaceDecl: ts.InterfaceDeclaration, 
    filePath: string
  ): ToolInfo | null {
    const interfaceName = interfaceDecl.name.text;
    const fileName = path.basename(filePath);
    
    // 推断工具名称
    const toolName = this.inferToolName(fileName, interfaceName);
    
    // 提取参数
    const parameters = this.extractParameters(sourceFile, interfaceDecl);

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
  private inferToolName(fileName: string, interfaceName: string): string {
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
  private extractParameters(sourceFile: ts.SourceFile, interfaceDecl: ts.InterfaceDeclaration): ParameterInfo[] {
    const parameters: ParameterInfo[] = [];

    for (const member of interfaceDecl.members) {
      if (ts.isPropertySignature(member) && member.name && ts.isIdentifier(member.name)) {
        const paramName = member.name.text;
        const isOptional = !!member.questionToken;
        
        // 提取类型信息
        const typeInfo = this.extractTypeInfo(member.type);
        
        // 提取 JSDoc 描述
        const description = this.extractJSDocDescription(member);

        parameters.push({
          name: paramName,
          type: typeInfo.simplified,
          rawType: typeInfo.raw,
          isOptional,
          description
        });
      }
    }

    return parameters;
  }

  /**
   * 提取类型信息
   */
  private extractTypeInfo(typeNode: ts.TypeNode | undefined): { simplified: string; raw: string } {
    if (!typeNode) {
      return { simplified: 'unknown', raw: 'unknown' };
    }

    const raw = typeNode.getText();
    const simplified = this.simplifyType(raw);

    return { simplified, raw };
  }

  /**
   * 简化类型表示
   */
  private simplifyType(typeStr: string): string {
    // 移除空格和换行
    const cleaned = typeStr.replace(/\s+/g, ' ').trim();
    
    // 标准化常见类型
    const typeMap: Record<string, string> = {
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
   * 提取 JSDoc 描述
   */
  private extractJSDocDescription(node: ts.Node): string | undefined {
    const jsDocTags = ts.getJSDocTags(node);
    const jsDocComments = ts.getJSDocCommentsAndTags(node);
    
    for (const comment of jsDocComments) {
      if (ts.isJSDoc(comment) && comment.comment) {
        return typeof comment.comment === 'string' ? comment.comment : comment.comment.map(c => c.text).join('');
      }
    }

    return undefined;
  }

  /**
   * 检测参数类型冲突
   */
  private detectConflicts(): ConflictInfo[] {
    const parameterMap = new Map<string, Array<{ toolName: string; type: string; fileName: string }>>();

    // 收集所有参数
    for (const tool of this.tools) {
      for (const param of tool.parameters) {
        if (!parameterMap.has(param.name)) {
          parameterMap.set(param.name, []);
        }
        parameterMap.get(param.name)!.push({
          toolName: tool.toolName,
          type: param.type,
          fileName: tool.fileName
        });
      }
    }

    // 检测冲突
    const conflicts: ConflictInfo[] = [];
    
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
  private generateStatistics(conflicts: ConflictInfo[]) {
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
  static generateMarkdownReport(result: AnalysisResult): string {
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
  static generateJsonReport(result: AnalysisResult): string {
    return JSON.stringify(result, null, 2);
  }

  /**
   * 生成控制台友好的报告
   */
  static generateConsoleReport(result: AnalysisResult): string {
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
if (require.main === module) {
  main();
}

export { ToolParameterAnalyzer, ReportGenerator };
