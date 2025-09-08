#!/usr/bin/env node

/**
 * Post-build script to add icons to executables on different platforms
 */

import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const distDir = 'dist';
const iconPNG = 'packages/vscode-ide-companion/assets/icon.png';
const iconICO = 'assets/icons/icon.ico'; // ICO format for Windows
const iconICNS = 'assets/icons/icon.icns'; // ICNS format for macOS

console.log('🎨 Post-processing executables for custom icons...');

// Check available icon formats
function checkAvailableIcons() {
  const icons = {
    png: fs.existsSync(iconPNG) ? iconPNG : null,
    ico: fs.existsSync(iconICO) ? iconICO : null,
    icns: fs.existsSync(iconICNS) ? iconICNS : null
  };
  
  console.log('📋 Available icon formats:');
  Object.entries(icons).forEach(([format, path]) => {
    console.log(`   ${format.toUpperCase()}: ${path || 'Not available'}`);
  });
  
  return icons;
}

// For Windows: Use rcedit with ICO format support
async function processWindowsIcon(availableIcons) {
  const exePath = path.join(distDir, 'sii-windows.exe');

  if (!fs.existsSync(exePath)) {
    console.log('   Windows executable not found, skipping...');
    return;
  }

  console.log('   Processing Windows executable icon...');
  
  // Determine which icon to use (prefer ICO format)
  const iconToUse = availableIcons.ico || availableIcons.png;
  if (!iconToUse) {
    console.log('   ❌ No suitable icon format found');
    return;
  }
  
  console.log(`   Using icon: ${iconToUse}`);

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

      await rcedit.default(exePath, { icon: iconToUse });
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
          execSync(`wine "${rceditPath}" "${exePath}" --set-icon "${iconToUse}"`, { stdio: 'inherit' });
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
async function processMacIcon(availableIcons) {
  const executablePaths = [
    path.join(distDir, 'sii-cli-macos'),
    path.join(distDir, 'sii-cli-macos-arm64')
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
      
      // Determine which icon to use
      const iconToUse = availableIcons.icns || availableIcons.png || availableIcons.ico;
      
      // Convert PNG to ICNS if possible and copy icon
      if (iconToUse) {
        try {
          if (iconToUse.endsWith('.png')) {
            // Try to convert PNG to ICNS using sips (macOS only)
            execSync(`sips -s format icns "${iconToUse}" --out "${path.join(resourcesPath, 'app.icns')}"`, { stdio: 'ignore' });
            console.log(`   ✅ Created ICNS icon from PNG`);
          } else if (iconToUse.endsWith('.icns')) {
            // Copy existing ICNS file
            fs.copyFileSync(iconToUse, path.join(resourcesPath, 'app.icns'));
            console.log(`   ✅ Copied existing ICNS icon`);
          }
        } catch (e) {
          // Fallback: just copy the original icon
          const iconExt = path.extname(iconToUse);
          fs.copyFileSync(iconToUse, path.join(resourcesPath, `app${iconExt}`));
          console.log(`   ⚠️  Created app bundle with ${iconExt} icon (install sips for proper ICNS conversion)`);
        }
      }
      
      console.log(`   ✅ Created app bundle: ${appPath}`);
      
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
async function processLinuxIcon(availableIcons) {
  const exePath = path.join(distDir, 'sii-cli-linux');
  
  if (!fs.existsSync(exePath)) {
    console.log('   Linux executable not found, skipping...');
    return;
  }
  
  console.log('   Processing Linux executable...');
  console.log('   💡 Linux executables don\'t have embedded icons like Windows');
  console.log('   💡 Consider creating a .desktop file for desktop integration:');
  
  // Create a sample .desktop file
  const iconForDesktop = availableIcons.png || availableIcons.ico;
  const desktopFile = `[Desktop Entry]
Version=1.0
Type=Application
Name=SII CLI
Comment=SII Command Line Interface Tool
Exec=${path.resolve(exePath)}
Icon=${iconForDesktop ? path.resolve(iconForDesktop) : ''}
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
  
  // Check available icon formats
  const availableIcons = checkAvailableIcons();
  
  if (!availableIcons.png && !availableIcons.ico && !availableIcons.icns) {
    console.log('\n❌ No icon files found!');
    console.log('💡 Run "node scripts/prepare-icons.js" first to generate icon files');
    process.exit(1);
  }
  
  await processWindowsIcon(availableIcons);
  await processMacIcon(availableIcons);
  await processLinuxIcon(availableIcons);
  
  console.log('\n🎉 Icon processing completed!');
  console.log('\n📦 Generated files:');
  execSync('ls -lah dist/', { stdio: 'inherit' });
}

main().catch(console.error);
