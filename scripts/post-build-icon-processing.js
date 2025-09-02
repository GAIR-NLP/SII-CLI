#!/usr/bin/env node

/**
 * Post-build script to add icons to executables on different platforms
 */

import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const distDir = 'dist';
const iconPath = 'packages/vscode-ide-companion/assets/icon.png';

console.log('🎨 Post-processing executables for custom icons...');

// Check if icon exists
if (!fs.existsSync(iconPath)) {
  console.log(`❌ Icon file not found: ${iconPath}`);
  process.exit(1);
}

// For Windows: Use rcedit with automatic installation and cross-platform support
async function processWindowsIcon() {
  const exePath = path.join(distDir, 'sii-windows.exe');

  if (!fs.existsSync(exePath)) {
    console.log('   Windows executable not found, skipping...');
    return;
  }

  console.log('   Processing Windows executable icon...');

  // Try different methods to add icon
  try {
    // Method 1: Try to install and use rcedit npm package
    try {
      // Check if rcedit is installed, if not install it
      let rcedit;
      try {
        rcedit = await import('rcedit');
      } catch (e) {
        console.log('   Installing rcedit package...');
        execSync('npm install rcedit', { stdio: 'inherit' });
        rcedit = await import('rcedit');
      }

      await rcedit.default(exePath, { icon: iconPath });
      console.log('   ✅ Windows icon set using rcedit npm package');
      return;
    } catch (e) {
      console.log(`   rcedit npm package failed: ${e.message}`);
    }

    // Method 2: Use wine + rcedit if available (for Linux/macOS)
    if (process.platform !== 'win32') {
      try {
        // Check if wine is available
        execSync('which wine', { stdio: 'ignore' });

        // Try to find rcedit executable
        const possiblePaths = [
          './node_modules/rcedit/bin/rcedit-x64.exe',
          '/usr/local/lib/node_modules/rcedit/bin/rcedit-x64.exe',
          process.env.HOME + '/.nvm/versions/node/*/lib/node_modules/rcedit/bin/rcedit-x64.exe'
        ];

        let rceditPath = null;
        for (const testPath of possiblePaths) {
          if (fs.existsSync(testPath)) {
            rceditPath = testPath;
            break;
          }
        }

        if (rceditPath) {
          execSync(`wine "${rceditPath}" "${exePath}" --set-icon "${iconPath}"`, { stdio: 'inherit' });
          console.log('   ✅ Windows icon set using wine + rcedit');
          return;
        }
      } catch (e) {
        console.log('   wine + rcedit method failed');
      }
    }

    // Method 3: Use rcedit command line tool if available
    try {
      execSync('rcedit --version', { stdio: 'ignore' });
      execSync(`rcedit "${exePath}" --set-icon "${iconPath}"`, { stdio: 'inherit' });
      console.log('   ✅ Windows icon set using rcedit CLI');
      return;
    } catch (e) {
      console.log('   rcedit CLI not available');
    }

    console.log('   ⚠️  Windows icon processing skipped - no suitable tool found');
    console.log('   💡 To enable Windows icon processing:');
    console.log('   - Install wine (Linux/macOS): sudo apt install wine or brew install wine');
    console.log('   - Or run this script on Windows system');

  } catch (error) {
    console.log(`   ❌ Failed to process Windows icon: ${error.message}`);
  }
}

// For macOS: Create app bundle or use other tools
async function processMacIcon() {
  const executablePaths = [
    path.join(distDir, 'sii-macos'),
    path.join(distDir, 'sii-macos-arm64')
  ];
  
  for (const exePath of executablePaths) {
    if (!fs.existsSync(exePath)) {
      console.log(`   ${path.basename(exePath)} not found, skipping...`);
      continue;
    }
    
    console.log(`   Processing ${path.basename(exePath)} icon...`);
    
    try {
      // Create a simple .app bundle structure
      const appName = 'SII-CLI.app';
      const appPath = path.join(distDir, `${path.basename(exePath, '')}.app`);
      const contentsPath = path.join(appPath, 'Contents');
      const macOSPath = path.join(contentsPath, 'MacOS');
      const resourcesPath = path.join(contentsPath, 'Resources');
      
      // Create directories
      fs.mkdirSync(contentsPath, { recursive: true });
      fs.mkdirSync(macOSPath, { recursive: true });
      fs.mkdirSync(resourcesPath, { recursive: true });
      
      // Copy executable
      fs.copyFileSync(exePath, path.join(macOSPath, 'sii-cli'));
      fs.chmodSync(path.join(macOSPath, 'sii-cli'), '755');
      
      // Convert PNG to ICNS if possible
      try {
        execSync(`sips -s format icns "${iconPath}" --out "${path.join(resourcesPath, 'app.icns')}"`, { stdio: 'ignore' });
        console.log(`   ✅ Created app bundle with icon: ${appPath}`);
      } catch (e) {
        // Fallback: just copy the PNG
        fs.copyFileSync(iconPath, path.join(resourcesPath, 'app.png'));
        console.log(`   ⚠️  Created app bundle with PNG icon (install sips for proper ICNS)`);
      }
      
      // Create Info.plist
      const infoPlist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleExecutable</key>
    <string>sii-cli</string>
    <key>CFBundleIdentifier</key>
    <string>com.sii.cli</string>
    <key>CFBundleName</key>
    <string>SII CLI</string>
    <key>CFBundleVersion</key>
    <string>1.0</string>
    <key>CFBundleIconFile</key>
    <string>app</string>
    <key>CFBundlePackageType</key>
    <string>APPL</string>
</dict>
</plist>`;
      
      fs.writeFileSync(path.join(contentsPath, 'Info.plist'), infoPlist);
      
    } catch (error) {
      console.log(`   ❌ Failed to create app bundle: ${error.message}`);
    }
  }
}

// For Linux: Limited options, but we can provide some guidance
async function processLinuxIcon() {
  const exePath = path.join(distDir, 'sii-linux');
  
  if (!fs.existsSync(exePath)) {
    console.log('   Linux executable not found, skipping...');
    return;
  }
  
  console.log('   Processing Linux executable...');
  console.log('   💡 Linux executables don\'t have embedded icons like Windows');
  console.log('   💡 Consider creating a .desktop file for desktop integration:');
  
  // Create a sample .desktop file
  const desktopFile = `[Desktop Entry]
Version=1.0
Type=Application
Name=SII CLI
Comment=SII Command Line Interface Tool
Exec=${path.resolve(exePath)}
Icon=${path.resolve(iconPath)}
Terminal=true
Categories=Development;Utility;
`;
  
  fs.writeFileSync(path.join(distDir, 'sii-cli.desktop'), desktopFile);
  console.log('   ✅ Created .desktop file for Linux desktop integration');
}

// Main execution
async function main() {
  if (process.platform === 'win32') {
    console.log('🪟 Running on Windows - all icon features available');
  } else if (process.platform === 'darwin') {
    console.log('🍎 Running on macOS - creating app bundles');
  } else {
    console.log('🐧 Running on Linux - limited icon options');
  }
  
  await processWindowsIcon();
  await processMacIcon();
  await processLinuxIcon();
  
  console.log('\n🎉 Icon processing completed!');
  console.log('\n📦 Generated files:');
  execSync('ls -lah dist/', { stdio: 'inherit' });
}

main().catch(console.error);
