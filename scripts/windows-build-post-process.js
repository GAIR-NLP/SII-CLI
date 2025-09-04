#!/usr/bin/env node

/**
 * Windows-specific build configurations and fixes
 */

import fs from 'fs';
import path from 'path';

console.log('🪟 Windows-specific build processing...');

/**
 * 关于 Windows 终端问题的说明：
 * 
 * 1. PowerShell vs CMD 的问题：
 *    - 编译的 .exe 文件本身不会强制使用特定的 shell
 *    - 用户双击 .exe 时，它直接运行，不通过 shell
 *    - 如果通过命令行调用，则使用当前的 shell (cmd/powershell/bash等)
 * 
 * 2. 解决方案：
 *    - 选项1：创建一个 .bat 批处理文件来强制使用 CMD
 *    - 选项2：修改可执行文件的子系统类型
 *    - 选项3：创建包装器脚本
 */

const distDir = 'dist';
const exePath = path.join(distDir, 'sii-windows.exe');

// 创建 CMD 批处理文件包装器
function createCmdWrapper() {
  console.log('📝 Creating CMD wrapper...');
  
  const batContent = `@echo off
REM SII CLI - CMD Wrapper
REM This ensures the program runs in Command Prompt environment

setlocal EnableDelayedExpansion

REM Get the directory where this batch file is located
set "SCRIPT_DIR=%~dp0"

REM Run the executable with all passed arguments
"%SCRIPT_DIR%sii-windows.exe" %*

REM Preserve exit code
exit /b %ERRORLEVEL%
`;

  const batPath = path.join(distDir, 'sii-cmd.bat');
  fs.writeFileSync(batPath, batContent);
  console.log(`✅ Created CMD wrapper: ${batPath}`);
  
  // 创建使用说明
  const readmeContent = `# Windows 使用说明

## 方法 1：直接使用可执行文件
\`\`\`cmd
.\\sii-windows.exe --help
\`\`\`

## 方法 2：使用 CMD 包装器（推荐）
\`\`\`cmd
.\\sii-cmd.bat --help
\`\`\`

## 方法 3：在 CMD 中运行
1. 打开命令提示符 (Win+R, 输入 cmd)
2. 导航到程序目录
3. 运行程序

## 注意事项
- sii-windows.exe：直接可执行文件
- sii-cmd.bat：确保在 CMD 环境中运行的包装器
- 如果你希望程序始终在 CMD 环境中运行，使用 .bat 文件
`;

  fs.writeFileSync(path.join(distDir, 'WINDOWS_USAGE.md'), readmeContent);
  console.log('📝 Created usage instructions');
}

// 创建 PowerShell 脚本（如果用户更喜欢 PowerShell）
function createPowerShellWrapper() {
  console.log('📝 Creating PowerShell wrapper...');
  
  const ps1Content = `# SII CLI - PowerShell Wrapper
param(
    [Parameter(ValueFromRemainingArguments=$true)]
    [string[]]$Arguments
)

# Get script directory
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path

# Build executable path
$ExePath = Join-Path $ScriptDir "sii-windows.exe"

# Run with all arguments
& $ExePath @Arguments

# Preserve exit code
exit $LASTEXITCODE
`;

  const ps1Path = path.join(distDir, 'sii-ps.ps1');
  fs.writeFileSync(ps1Path, ps1Content);
  console.log(`✅ Created PowerShell wrapper: ${ps1Path}`);
}

// 主处理函数
function processWindowsSpecific() {
  if (!fs.existsSync(exePath)) {
    console.log('Windows executable not found, skipping Windows-specific processing...');
    return;
  }

  createCmdWrapper();
  createPowerShellWrapper();
  
  console.log('\n💡 Windows 使用建议：');
  console.log('   - 直接运行：sii-windows.exe');
  console.log('   - CMD 环境：sii-cmd.bat');
  console.log('   - PowerShell：sii-ps.ps1');
  console.log('   - 查看详细说明：cat WINDOWS_USAGE.md');
}

// 检查是否需要管理员权限提示
function checkAdminRequirements() {
  console.log('\n🔐 管理员权限检查...');
  
  const manifestContent = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
  <assemblyIdentity
    version="1.0.0.0"
    processorArchitecture="X86"
    name="SII.CLI"
    type="win32"/>
  
  <description>SII Command Line Interface</description>
  
  <!-- 如果需要管理员权限，取消下面的注释 -->
  <!--
  <trustInfo xmlns="urn:schemas-microsoft-com:asm.v2">
    <security>
      <requestedPrivileges>
        <requestedExecutionLevel level="requireAdministrator" uiAccess="false"/>
      </requestedPrivileges>
    </security>
  </trustInfo>
  -->
  
  <!-- Windows 10/11 兼容性 -->
  <compatibility xmlns="urn:schemas-microsoft-com:compatibility.v1">
    <application>
      <supportedOS Id="{8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a}"/>
      <supportedOS Id="{1f676c76-80e1-4239-95bb-83d0f6d0da78}"/>
      <supportedOS Id="{4a2f28e3-53b9-4441-ba9c-d69d4a4a6e38}"/>
    </application>
  </compatibility>
  
</assembly>`;

  fs.writeFileSync(path.join(distDir, 'sii-windows.exe.manifest'), manifestContent);
  console.log('✅ Created application manifest');
}

// 执行所有 Windows 特定处理
import { fileURLToPath } from 'url';
const __filename = fileURLToPath(import.meta.url);
const isMainModule = import.meta.url === `file://${process.argv[1]}`;

if (isMainModule) {
  processWindowsSpecific();
  checkAdminRequirements();
  console.log('\n🎉 Windows-specific processing completed!');
}

export { checkAdminRequirements, processWindowsSpecific };

