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
  const macosExecutables = [
    { execPath: path.join(distDir, 'sii-cli-macos'), arch: 'x64', appName: 'sii-cli-macos.app' },
    { execPath: path.join(distDir, 'sii-cli-macos-arm64'), arch: 'arm64', appName: 'sii-cli-macos-arm64.app' }
  ];
  
  for (const { execPath, arch, appName } of macosExecutables) {
    if (!fs.existsSync(execPath)) {
      console.log(`   ${execPath} not found, skipping...`);
      continue;
    }
    
    console.log(`   Creating macOS ${arch} distribution package...`);
    
    try {
      // Create .app bundle structure
      const appPath = path.join(distDir, appName);
      const contentsDir = path.join(appPath, 'Contents');
      const macosDir = path.join(contentsDir, 'MacOS');
      const resourcesDir = path.join(contentsDir, 'Resources');
      
      // Clean up existing app
      if (fs.existsSync(appPath)) {
        fs.rmSync(appPath, { recursive: true });
      }
      
      // Create directories
      fs.mkdirSync(macosDir, { recursive: true });
      fs.mkdirSync(resourcesDir, { recursive: true });
      
  // Copy executable (actual CLI binary)
  const executableName = 'sii-cli';
  const executablePath = path.join(macosDir, executableName);
  fs.copyFileSync(execPath, executablePath);
  fs.chmodSync(executablePath, '755');

  // Create a Terminal launcher so double-clicking the .app opens Terminal and runs the CLI
  // 1) MacOS/run.command — invoked inside Terminal
  const runCommandPath = path.join(macosDir, 'run.command');
  const runCommand = `#!/bin/bash
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
"$DIR/${executableName}" "$@"
`;
  fs.writeFileSync(runCommandPath, runCommand);
  fs.chmodSync(runCommandPath, '755');

  // 2) MacOS/launcher — CFBundleExecutable, opens Terminal to execute run.command
  const launcherPath = path.join(macosDir, 'launcher');
  const launcherScript = `#!/bin/bash
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
# Open a new Terminal window and run the command script
open -a Terminal "$DIR/run.command"
`;
  fs.writeFileSync(launcherPath, launcherScript);
  fs.chmodSync(launcherPath, '755');
      
      // Create Info.plist
  // Prepare icon paths
  const icnsName = 'app.icns';
  const icnsPath = path.join(resourcesDir, icnsName);
  const iconPngPath = 'packages/vscode-ide-companion/assets/icon.png';
  const iconIcnsPath = 'assets/icons/icon.icns';
  const hasIcnsSource = fs.existsSync(iconIcnsPath);

  const infoPlistContent = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleExecutable</key>
    <string>launcher</string>
    <key>CFBundleIdentifier</key>
    <string>ai.gair.sii-cli</string>
    <key>CFBundleName</key>
    <string>SII CLI</string>
    <key>CFBundleVersion</key>
    <string>${version}</string>
    <key>CFBundleShortVersionString</key>
    <string>${version}</string>
    <key>CFBundlePackageType</key>
    <string>APPL</string>
    <key>CFBundleSignature</key>
    <string>????</string>
    <key>LSMinimumSystemVersion</key>
    <string>10.15</string>
    <key>LSApplicationCategoryType</key>
    <string>public.app-category.developer-tools</string>
    <key>NSHighResolutionCapable</key>
    <true/>
  ${hasIcnsSource ? `<key>CFBundleIconFile</key>
    <string>${path.parse(icnsName).name}</string>
    <key>CFBundleIconFiles</key>
    <array>
      <string>${path.parse(icnsName).name}</string>
    </array>` : ''}
</dict>
</plist>`;
      
      fs.writeFileSync(path.join(contentsDir, 'Info.plist'), infoPlistContent);
      
  // Copy icon assets if exist
  // Preferred for macOS app bundle is ICNS; if only PNG exists, include as resource
  if (hasIcnsSource) {
        fs.copyFileSync(iconIcnsPath, path.join(resourcesDir, icnsName));
        // Try to refresh LaunchServices icon cache so Finder picks up the new icon (macOS only)
        if (process.platform === 'darwin') {
          try {
            // touch the app and register it with LaunchServices
            execSync(`touch "${appPath}"`);
            const lsregister = '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';
            execSync(`${lsregister} -f "${appPath}"`, { stdio: 'ignore' });
            console.log(`   ✅ Refreshed LaunchServices cache for ${appName}`);
          } catch (e) {
            console.log(`   ⚠️ Could not refresh LaunchServices cache: ${e.message}`);
          }
        }
      } else if (fs.existsSync(iconPngPath)) {
        // Fallback: include PNG so at least resources have an icon asset; Info.plist will not reference PNG
        fs.copyFileSync(iconPngPath, path.join(resourcesDir, 'icon.png'));
      }
      
      // Create README
      const readmeContent = `# SII CLI for macOS (${arch})

## ⚠️ Important Security Notice

This executable was cross-compiled on a non-macOS system and lacks the required Apple code signature. macOS Gatekeeper may block it with a "file is damaged" error.

## Quick Solutions

### Option 1: Remove Quarantine (Recommended for Testing)
\`\`\`bash
xattr -d com.apple.quarantine "SII CLI.app"
\`\`\`

### Option 2: Use System Preferences
1. Try to open the app
2. Go to System Preferences/Settings → Privacy & Security
3. Click "Open Anyway" next to the SII CLI warning

### Option 3: Sign the Executable (Best for Distribution)
If you have an Apple Developer ID:
\`\`\`bash
codesign --deep --force --sign "Developer ID Application: Your Name" --timestamp --options runtime "SII CLI.app"
\`\`\`

## Command Line Usage
\`\`\`bash
./SII\\ CLI.app/Contents/MacOS/sii-cli --help
\`\`\`

Version: ${version}
Architecture: ${arch}
`;
      
      fs.writeFileSync(path.join(appPath, 'README.txt'), readmeContent);
      
      // Try to sign if we're on macOS
      if (process.platform === 'darwin') {
        try {
          const identities = execSync('security find-identity -v -p codesigning', { encoding: 'utf8' });
          const developerIdMatch = identities.match(/Developer ID Application: ([^"]+)/);
          if (developerIdMatch) {
            console.log(`   🔒 Attempting to sign ${appName}...`);
            execSync(`codesign --deep --force --sign "${developerIdMatch[0]}" --timestamp --options runtime "${appPath}"`, {
              stdio: 'inherit'
            });
            console.log(`   ✅ ${appName} signed successfully`);
          }
        } catch (e) {
          console.log(`   ⚠️  Could not sign ${appName}: ${e.message}`);
        }
      }
      
      // Create zip package (more reliable than DMG for cross-platform builds)
      const zipName = `sii-cli-macos-${arch}-v${version}.zip`;
      const packageDir = path.join(distDir, `sii-cli-macos-${arch}`);
      
      // Create package directory
      if (fs.existsSync(packageDir)) {
        fs.rmSync(packageDir, { recursive: true });
      }
      fs.mkdirSync(packageDir);
      
      // Copy .app bundle to package directory
      const targetAppPath = path.join(packageDir, 'SII CLI.app');
      execSync(`cp -R "${appPath}" "${targetAppPath}"`, { stdio: 'inherit' });
      
      // Create installer script for the package
      const installScript = `#!/bin/bash
# SII CLI macOS Installer

set -e

APP_NAME="SII CLI.app"
INSTALL_DIR="/Applications"
LOCAL_INSTALL_DIR="$HOME/Applications"

echo "🚀 Installing SII CLI for macOS..."

# Create local Applications directory if it doesn't exist
mkdir -p "$LOCAL_INSTALL_DIR"

# Remove quarantine attribute that may cause "damaged app" errors
echo "🔓 Removing quarantine attributes..."
xattr -d com.apple.quarantine "$APP_NAME" 2>/dev/null || true

# Copy to Applications (try system first, fallback to user)
if [ -w "$INSTALL_DIR" ]; then
    echo "📦 Installing to $INSTALL_DIR..."
    cp -R "$APP_NAME" "$INSTALL_DIR/"
    FINAL_PATH="$INSTALL_DIR/$APP_NAME"
else
    echo "📦 Installing to $LOCAL_INSTALL_DIR..."
    cp -R "$APP_NAME" "$LOCAL_INSTALL_DIR/"
    FINAL_PATH="$LOCAL_INSTALL_DIR/$APP_NAME"
fi

# Create command line symlink
SYMLINK_PATH="/usr/local/bin/sii"
if [ -w "/usr/local/bin" ]; then
    echo "🔗 Creating command line symlink at $SYMLINK_PATH..."
    ln -sf "$FINAL_PATH/Contents/MacOS/sii-cli" "$SYMLINK_PATH" || true
fi

echo "✅ SII CLI installed successfully!"
echo ""
echo "Usage:"
echo "  GUI: Open '$APP_NAME' from Applications"
echo "  CLI: Run 'sii' from terminal (if symlink created successfully)"
echo "  Direct: '$FINAL_PATH/Contents/MacOS/sii-cli'"
`;
      
      fs.writeFileSync(path.join(packageDir, 'install.sh'), installScript);
      fs.chmodSync(path.join(packageDir, 'install.sh'), '755');
      
      // Create uninstaller
      const uninstallScript = `#!/bin/bash
# SII CLI macOS Uninstaller

echo "🗑️  Uninstalling SII CLI..."

# Remove from Applications directories
rm -rf "/Applications/SII CLI.app" 2>/dev/null || true
rm -rf "$HOME/Applications/SII CLI.app" 2>/dev/null || true

# Remove symlink
rm -f "/usr/local/bin/sii" 2>/dev/null || true

echo "✅ SII CLI uninstalled successfully!"
`;
      
      fs.writeFileSync(path.join(packageDir, 'uninstall.sh'), uninstallScript);
      fs.chmodSync(path.join(packageDir, 'uninstall.sh'), '755');
      
      // Create zip package
      try {
        execSync(`cd "${distDir}" && zip -r "${zipName}" "${path.basename(packageDir)}"`, { stdio: 'inherit' });
        console.log(`   ✅ Created: ${zipName}`);
      } catch (e) {
        try {
          execSync(`cd "${distDir}" && 7z a "${zipName}" "${path.basename(packageDir)}"`, { stdio: 'inherit' });
          console.log(`   ✅ Created: ${zipName} (using 7z)`);
        } catch (e2) {
          console.log(`   ⚠️  Could not create zip file. Manual packaging required.`);
          console.log(`   📁 Package directory: ${packageDir}`);
        }
      }
      
      // Clean up temporary directories
      fs.rmSync(packageDir, { recursive: true });
      // Keep .app bundle for potential DMG creation
      
    } catch (error) {
      console.log(`   ❌ Failed to create macOS ${arch} package: ${error.message}`);
    }
  }
}

// Create Linux distribution package
async function createLinuxPackage() {
  const exePath = path.join(distDir, 'sii-cli-linux');
  const desktopPath = path.join(distDir, 'sii-cli.desktop');
  
  if (!fs.existsSync(exePath)) {
    console.log('   Linux executable not found, skipping...');
    return;
  }
  
  console.log('   Creating Linux distribution package...');
  
  try {
  // Use a temporary package directory name to avoid colliding with existing exePath
  const packageDir = path.join(distDir, 'sii-cli-linux-package');
  const tarName = `sii-cli-linux-v${version}.tar.gz`;
    
    // Create package directory
    if (fs.existsSync(packageDir)) {
      fs.rmSync(packageDir, { recursive: true });
    }
    fs.mkdirSync(packageDir);
    
    // Resolve source executable: exePath may be a file or a directory (when build output used a directory)
    let sourceExecutable = exePath;
    try {
      const st = fs.statSync(exePath);
      if (st.isDirectory()) {
        // Look for common executable names first
        const candidates = ['sii-cli', 'sii-cli-linux', 'sii-linux', 'sii'];
        const files = fs.readdirSync(exePath);
        let found = null;
        for (const c of candidates) {
          if (files.includes(c)) {
            const candidatePath = path.join(exePath, c);
            if (fs.statSync(candidatePath).isFile()) {
              found = candidatePath;
              break;
            }
          }
        }
        if (!found) {
          // Fallback: pick first regular file with any execute bit set
          for (const f of files) {
            const p = path.join(exePath, f);
            try {
              const s = fs.statSync(p);
              if (s.isFile() && (s.mode & 0o111)) {
                found = p;
                break;
              }
            } catch (e) {
              // ignore
            }
          }
        }

        if (!found) {
          throw new Error(`No executable file found inside directory: ${exePath}`);
        }

        sourceExecutable = found;
      }
    } catch (e) {
      // leave sourceExecutable as exePath; fs.statSync may throw if path missing
    }

    // Copy resolved executable into package dir as 'sii-cli'
    const targetExe = path.join(packageDir, 'sii-cli');
    fs.copyFileSync(sourceExecutable, targetExe);
    fs.chmodSync(targetExe, '755');
    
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
