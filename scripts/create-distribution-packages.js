#!/usr/bin/env node

/**
 * Create distribution packages for all platforms
 * - Windows: Create a zip with exe and batch file
 * - macOS: Create DMG files from .app bundles
 * - Linux: Create tar.gz with executable and desktop file
 */

import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const distDir = 'dist';
const packageJson = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const version = packageJson.version;

console.log('📦 Creating distribution packages...');

// Ensure dist directory exists
if (!fs.existsSync(distDir)) {
  console.log('❌ Dist directory not found. Run build:executables first.');
  process.exit(1);
}

// Create Windows distribution package
async function createWindowsPackage() {
  const exePath = path.join(distDir, 'sii-windows.exe');
  
  if (!fs.existsSync(exePath)) {
    console.log('   Windows executable not found, skipping...');
    return;
  }
  
  console.log('   Creating Windows distribution package...');
  
  try {
    const packageDir = path.join(distDir, 'sii-cli-windows');
    const zipName = `sii-cli-windows-v${version}.zip`;
    
    // Create package directory
    if (fs.existsSync(packageDir)) {
      fs.rmSync(packageDir, { recursive: true });
    }
    fs.mkdirSync(packageDir);
    
    // Copy executable
    fs.copyFileSync(exePath, path.join(packageDir, 'sii-cli.exe'));
    
    // Create improved batch file for better cmd compatibility
    const batchContent = `@echo off
REM SII CLI Launcher - Ensures compatibility with cmd.exe
REM This batch file forces the program to run in cmd.exe environment

setlocal enabledelayedexpansion

REM Get the directory where this batch file is located
set "SCRIPT_DIR=%~dp0"

REM Change to the script directory
cd /d "%SCRIPT_DIR%"

REM Run the executable with all passed arguments
"%SCRIPT_DIR%sii-cli.exe" %*

REM Preserve exit code
set "EXIT_CODE=%ERRORLEVEL%"

REM Pause only if double-clicked (not run from command line)
echo %cmdcmdline% | find /i "%~0" >nul
if not errorlevel 1 (
    echo.
    echo Press any key to exit...
    pause >nul
)

exit /b %EXIT_CODE%
`;
    
    fs.writeFileSync(path.join(packageDir, 'sii-cli.bat'), batchContent);
    
    // Create PowerShell warning file instead of script
    const psWarningContent = `⚠️  POWERSHELL COMPATIBILITY WARNING / PowerShell 兼容性警告

This application does not work properly in PowerShell environment.
该应用程序在 PowerShell 环境中无法正常工作。

Please use one of these alternatives instead:
请改用以下方式之一：

1. Double-click "sii-cli.bat" (Recommended / 推荐)
2. Run in Command Prompt (cmd.exe):
   在命令提示符 (cmd.exe) 中运行：
   > sii-cli.bat [options]

3. Direct execution (may inherit shell environment):
   直接执行（可能继承当前 shell 环境）：
   > sii-cli.exe [options]

For technical support, please refer to README files.
如需技术支持，请参阅说明文件。
`;
    
    fs.writeFileSync(path.join(packageDir, 'PowerShell-Warning.txt'), psWarningContent);
    
    // Create README (English)
    const readmeContent = `# SII CLI for Windows

## Quick Start (Recommended)
1. Double-click "sii-cli.bat" to run (recommended for beginners)
2. Or double-click "sii-cli.exe" to run directly

## Command Line Usage
Open Command Prompt (cmd.exe) and run:
\`\`\`cmd
sii-cli.bat [options]
\`\`\`

## ⚠️ Important Notes
- This application does NOT work in PowerShell
- Please use Command Prompt (cmd.exe) instead
- The .bat file ensures proper cmd.exe compatibility

## Files
- \`sii-cli.exe\`: Main executable
- \`sii-cli.bat\`: Command Prompt launcher (recommended)
- \`PowerShell-Warning.txt\`: Important PowerShell compatibility notice
- \`README.txt\`: This file (English)
- \`说明文档.txt\`: Chinese instructions

Version: ${version}
`;
    
    fs.writeFileSync(path.join(packageDir, 'README.txt'), readmeContent);
    
    // Create Chinese README
    const readmeChineseContent = `# SII CLI Windows 版本使用说明

## 快速开始（推荐新手）
0. 请将 "sii-cli.bat" 文件和 "sii-cli.exe" 文件放在同一个文件夹下！！！
1. 双击 "sii-cli.bat" 文件运行（推荐新手使用）
2. 或者双击 "sii-cli.exe" 直接运行

## 命令行使用方法
打开命令提示符（cmd.exe）并运行：
\`\`\`cmd
sii-cli.bat [选项]
\`\`\`

## ⚠️ 重要提醒
- 本程序无法在 PowerShell 中正常运行
- 请使用命令提示符（cmd.exe）
- .bat 文件确保在正确的环境中运行

## 文件说明
- \`sii-cli.exe\`：主程序
- \`sii-cli.bat\`：命令提示符启动器（推荐使用）
- \`PowerShell-Warning.txt\`：PowerShell 兼容性重要提醒
- \`README.txt\`：英文说明文档
- \`说明文档.txt\`：中文说明文档（本文件）

## 如何打开命令提示符
1. 按 Win + R 键
2. 输入 "cmd" 并按回车
3. 使用 cd 命令导航到程序所在文件夹
4. 运行 sii-cli.bat

## 常见问题
Q: 双击 .exe 程序后窗口闪烁就关闭了？
A: 可能是因为系统使用了 powershell 来运行，请优先尝试 .bat 来运行。使用 sii-cli.bat --help 查看使用方法。

Q: 在 PowerShell 中运行报错？
A: 请改用命令提示符（cmd.exe），本程序不支持 PowerShell。

版本：${version}
`;
    
    fs.writeFileSync(path.join(packageDir, '说明文档.txt'), readmeChineseContent);
    
    // Ensure dist exe matches the packaged exe (addresses Windows icon/display quirks)
    try {
      const packagedExe = path.join(packageDir, 'sii-cli.exe');
      const distExe = path.join(distDir, 'sii-cli-windows.exe');
      if (fs.existsSync(packagedExe)) {
        fs.copyFileSync(packagedExe, distExe);
        console.log('   🔁 Replaced dist/sii-windows.exe with packaged sii-cli.exe');
      }
    } catch (e) {
      console.log(`   ⚠️  Could not replace dist exe: ${e.message}`);
    }
    
    // Create zip package
    try {
      execSync(`cd "${distDir}" && zip -r "${zipName}" "${path.basename(packageDir)}"`, { stdio: 'inherit' });
      console.log(`   ✅ Created: ${zipName}`);
    } catch (e) {
      // Fallback to 7z or other tools
      try {
        execSync(`cd "${distDir}" && 7z a "${zipName}" "${path.basename(packageDir)}"`, { stdio: 'inherit' });
        console.log(`   ✅ Created: ${zipName} (using 7z)`);
      } catch (e2) {
        console.log(`   ⚠️  Could not create zip file. Manual packaging required.`);
        console.log(`   📁 Package directory: ${packageDir}`);
      }
    }
    
    // Clean up temporary directory
    fs.rmSync(packageDir, { recursive: true });
    
  } catch (error) {
    console.log(`   ❌ Failed to create Windows package: ${error.message}`);
  }
}

// Create macOS distribution packages
async function createMacOSPackages() {
  const appPaths = [
    path.join(distDir, 'sii-macos.app'),
    path.join(distDir, 'sii-macos-arm64.app')
  ];
  
  for (const appPath of appPaths) {
    if (!fs.existsSync(appPath)) {
      console.log(`   ${path.basename(appPath)} not found, skipping...`);
      continue;
    }
    
    const arch = appPath.includes('arm64') ? 'arm64' : 'x64';
    console.log(`   Creating macOS ${arch} distribution package...`);
    
    try {
      const dmgName = `sii-cli-macos-${arch}-v${version}.dmg`;
      const dmgPath = path.join(distDir, dmgName);
      
      // Remove existing DMG
      if (fs.existsSync(dmgPath)) {
        fs.unlinkSync(dmgPath);
      }
      
      // Try different methods to create DMG
      let dmgCreated = false;
      
      // Method 1: Use simple zip packaging (recommended for cross-platform builds)
      try {
        console.log('   Using simple zip packaging...');
        execSync(`node scripts/create-simple-macos-packages.js`, { stdio: 'inherit' });
        
        // Check if zip was created
        const zipName = `sii-cli-macos-${arch}-v${version}.zip`;
        const zipPath = path.join(distDir, zipName);
        if (fs.existsSync(zipPath)) {
          dmgCreated = true;
          console.log(`   ✅ Created: ${zipName} (simple zip format)`);
        }
      } catch (e) {
        console.log(`   Simple zip packaging failed: ${e.message}`);
      }
      
      // Method 2: Use our Python dmgbuild script (if on macOS or compatible)
      if (!dmgCreated && process.platform === 'darwin') {
        try {
          // Check if we have Python venv with dmgbuild
          const pythonPath = path.join(process.cwd(), '.venv', 'bin', 'python');
          if (fs.existsSync(pythonPath)) {
            execSync(`${pythonPath} scripts/create-dmg.py "${distDir}"`, { stdio: 'inherit' });
            
            // Check if DMG was created
            if (fs.existsSync(dmgPath)) {
              dmgCreated = true;
              console.log(`   ✅ Created: ${dmgName} (using dmgbuild)`);
            }
          }
        } catch (e) {
          console.log(`   dmgbuild failed: ${e.message}`);
        }
      }
      
      // Method 3: Use create-dmg if available (macOS)
      if (!dmgCreated && process.platform === 'darwin') {
        try {
          execSync('which create-dmg', { stdio: 'ignore' });
          execSync(`create-dmg --volname "SII CLI ${arch}" --window-pos 200 120 --window-size 600 300 --icon-size 100 --icon "SII CLI.app" 175 120 --hide-extension "SII CLI.app" --app-drop-link 425 120 "${dmgPath}" "${appPath}"`, { stdio: 'inherit' });
          dmgCreated = true;
          console.log(`   ✅ Created: ${dmgName} (using create-dmg)`);
        } catch (e) {
          console.log('   create-dmg not available, trying hdiutil...');
        }
      }
      
      // Method 4: Use hdiutil (built-in macOS tool)
      if (!dmgCreated && process.platform === 'darwin') {
        try {
          const tempDmg = path.join(distDir, `temp-${arch}.dmg`);
          
          // Create temporary DMG
          execSync(`hdiutil create -size 100m -fs HFS+ -volname "SII CLI ${arch}" "${tempDmg}"`, { stdio: 'inherit' });
          
          // Mount it
          const mountResult = execSync(`hdiutil attach "${tempDmg}" -readwrite -noverify -noautoopen`, { encoding: 'utf8' });
          const mountPoint = mountResult.split('\t').pop().trim();
          
          // Copy app
          execSync(`cp -R "${appPath}" "${mountPoint}/"`, { stdio: 'inherit' });
          
          // Unmount
          execSync(`hdiutil detach "${mountPoint}"`, { stdio: 'inherit' });
          
          // Convert to compressed DMG
          execSync(`hdiutil convert "${tempDmg}" -format UDZO -o "${dmgPath}"`, { stdio: 'inherit' });
          
          // Clean up
          fs.unlinkSync(tempDmg);
          
          dmgCreated = true;
          console.log(`   ✅ Created: ${dmgName} (using hdiutil)`);
        } catch (e) {
          console.log(`   hdiutil failed: ${e.message}`);
        }
      }
      
      // Show platform-specific notes
      if (!dmgCreated) {
        if (process.platform === 'darwin') {
          console.log(`   ⚠️  DMG creation failed on macOS - using zip format`);
        } else {
          console.log(`   ℹ️  Running on ${process.platform} - zip format provided`);
          console.log(`   💡 For native DMG files, run this build on macOS`);
        }
      }
      
    } catch (error) {
      console.log(`   ❌ Failed to create macOS ${arch} package: ${error.message}`);
    }
  }
}

// Create Linux distribution package
async function createLinuxPackage() {
  const exePath = path.join(distDir, 'sii-linux');
  const desktopPath = path.join(distDir, 'sii-cli.desktop');
  
  if (!fs.existsSync(exePath)) {
    console.log('   Linux executable not found, skipping...');
    return;
  }
  
  console.log('   Creating Linux distribution package...');
  
  try {
    const packageDir = path.join(distDir, 'sii-cli-linux');
    const tarName = `sii-cli-linux-v${version}.tar.gz`;
    
    // Create package directory
    if (fs.existsSync(packageDir)) {
      fs.rmSync(packageDir, { recursive: true });
    }
    fs.mkdirSync(packageDir);
    
    // Copy executable
    fs.copyFileSync(exePath, path.join(packageDir, 'sii-cli'));
    fs.chmodSync(path.join(packageDir, 'sii-cli'), '755');
    
    // Copy desktop file if exists
    if (fs.existsSync(desktopPath)) {
      fs.copyFileSync(desktopPath, path.join(packageDir, 'sii-cli.desktop'));
    }
    
    // Copy icon if exists
    const iconPath = 'packages/vscode-ide-companion/assets/icon.png';
    if (fs.existsSync(iconPath)) {
      fs.copyFileSync(iconPath, path.join(packageDir, 'sii-cli-icon.png'));
    }
    
    // Create install script
    const installScript = `#!/bin/bash
# SII CLI Installation Script

set -e

INSTALL_DIR="$HOME/.local/bin"
DESKTOP_DIR="$HOME/.local/share/applications"
ICON_DIR="$HOME/.local/share/icons"

echo "Installing SII CLI..."

# Create directories
mkdir -p "$INSTALL_DIR"
mkdir -p "$DESKTOP_DIR"
mkdir -p "$ICON_DIR"

# Copy executable
cp sii-cli "$INSTALL_DIR/"
chmod +x "$INSTALL_DIR/sii-cli"

# Copy icon
if [ -f "sii-cli-icon.png" ]; then
    cp sii-cli-icon.png "$ICON_DIR/"
fi

# Install desktop file
if [ -f "sii-cli.desktop" ]; then
    # Update paths in desktop file
    sed "s|Exec=.*|Exec=$INSTALL_DIR/sii-cli|g" sii-cli.desktop > "$DESKTOP_DIR/sii-cli.desktop"
    sed -i "s|Icon=.*|Icon=$ICON_DIR/sii-cli-icon.png|g" "$DESKTOP_DIR/sii-cli.desktop"
    chmod +x "$DESKTOP_DIR/sii-cli.desktop"
fi

echo "✅ SII CLI installed successfully!"
echo "You can now run: sii-cli"
echo "Make sure $INSTALL_DIR is in your PATH"
`;
    
    fs.writeFileSync(path.join(packageDir, 'install.sh'), installScript);
    fs.chmodSync(path.join(packageDir, 'install.sh'), '755');
    
    // Create README
    const readmeContent = `# SII CLI for Linux

## Quick Install
\`\`\`bash
./install.sh
\`\`\`

## Manual Usage
\`\`\`bash
./sii-cli [options]
\`\`\`

## Files
- \`sii-cli\`: Main executable
- \`install.sh\`: Installation script
- \`sii-cli.desktop\`: Desktop integration file
- \`sii-cli-icon.png\`: Application icon

Version: ${version}
`;
    
    fs.writeFileSync(path.join(packageDir, 'README.md'), readmeContent);
    
    // Create tar.gz package
    execSync(`cd "${distDir}" && tar -czf "${tarName}" "${path.basename(packageDir)}"`, { stdio: 'inherit' });
    console.log(`   ✅ Created: ${tarName}`);
    
    // Clean up temporary directory
    fs.rmSync(packageDir, { recursive: true });
    
  } catch (error) {
    console.log(`   ❌ Failed to create Linux package: ${error.message}`);
  }
}

// Main execution
async function main() {
  console.log(`🚀 Creating distribution packages for version ${version}...`);
  
  await createWindowsPackage();
  await createMacOSPackages();
  await createLinuxPackage();
  
  console.log('\n🎉 Distribution package creation completed!');
  console.log('\n📦 Generated packages:');
  try {
    execSync('ls -lah dist/*.zip dist/*.dmg dist/*.tar.gz 2>/dev/null || echo "No packages found"', { stdio: 'inherit' });
  } catch (e) {
    // Ignore error, just show what we can
  }
  
  console.log('\n💡 Distribution packages provide:');
  console.log('  Windows: One-click .zip with .bat launcher (cmd.exe only, no PowerShell)');
  console.log('  macOS:   .zip files with ready-to-use .app bundles');
  console.log('  Linux:   .tar.gz with install script and desktop integration');
}

main().catch(console.error);
