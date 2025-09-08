#!/usr/bin/env node

/**
 * Create simple macOS app packages - just zip the .app bundles
 * This is much simpler than DMG and users can directly use the apps after extraction
 */

import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const distDir = 'dist';
const packageJson = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const version = packageJson.version;

console.log('🍎 Creating simple macOS app packages...');

function createSimpleMacOSPackage(appPath, arch) {
  if (!fs.existsSync(appPath)) {
    console.log(`   ${path.basename(appPath)} not found, skipping...`);
    return;
  }

  console.log(`   Processing ${path.basename(appPath)} (${arch})...`);

  try {
    // Create a simple zip file with just the app
    const zipName = `sii-cli-macos-${arch}-v${version}.zip`;
    const zipPath = path.join(distDir, zipName);
    
    // Remove existing zip if present
    if (fs.existsSync(zipPath)) {
      fs.unlinkSync(zipPath);
    }

    // Create a staging directory to have clean structure in zip
    const stagingDir = path.join(distDir, `staging-${arch}`);
    
    if (fs.existsSync(stagingDir)) {
      fs.rmSync(stagingDir, { recursive: true });
    }
    fs.mkdirSync(stagingDir, { recursive: true });

    // Copy the app bundle
    const finalAppName = 'SII CLI.app';
    const stagingAppPath = path.join(stagingDir, finalAppName);
    execSync(`cp -R "${appPath}" "${stagingAppPath}"`, { stdio: 'inherit' });
    
    // Create a simple README
    const readmeContent = `# SII CLI for macOS ${arch.toUpperCase()}

## Quick Install
1. Extract this zip file
2. Drag "SII CLI.app" to your Applications folder
3. Open Terminal and run: \`/Applications/SII\\ CLI.app/Contents/MacOS/sii-cli --help\`

## Optional: Add to PATH
To use \`sii\` from anywhere in Terminal:
\`\`\`bash
sudo ln -sf "/Applications/SII CLI.app/Contents/MacOS/sii-cli" /usr/local/bin/sii
\`\`\`

## System Requirements
- macOS 10.15 or later
- ${arch === 'x64' ? 'Intel' : 'Apple Silicon'} processor

## Version: ${version}

Double-click the app in Applications folder to run, or use from Terminal.
`;
    
    fs.writeFileSync(path.join(stagingDir, 'README.txt'), readmeContent);
    
    // Create zip package
    try {
      // Use zip command
      execSync(`cd "${stagingDir}" && zip -r "../${zipName}" .`, { stdio: 'inherit' });
      console.log(`   ✅ Created: ${zipName}`);
    } catch (e) {
      // Fallback to tar if zip not available
      try {
        execSync(`cd "${distDir}" && tar -czf "${zipName.replace('.zip', '.tar.gz')}" -C "${path.basename(stagingDir)}" .`, { stdio: 'inherit' });
        console.log(`   ✅ Created: ${zipName.replace('.zip', '.tar.gz')} (fallback format)`);
      } catch (e2) {
        console.log(`   ❌ Failed to create package: ${e2.message}`);
      }
    }
    
    // Clean up staging
    fs.rmSync(stagingDir, { recursive: true });
    
    // Display size info
    const finalPath = fs.existsSync(zipPath) ? zipPath : path.join(distDir, zipName.replace('.zip', '.tar.gz'));
    if (fs.existsSync(finalPath)) {
      const stats = fs.statSync(finalPath);
      const sizeMB = (stats.size / (1024 * 1024)).toFixed(1);
      console.log(`   📊 Package size: ${sizeMB} MB`);
    }

  } catch (error) {
    console.log(`   ❌ Failed to create package: ${error.message}`);
  }
}

// Process both architectures
const appPaths = [
  { path: path.join(distDir, 'sii-cli-macos.app'), arch: 'x64' },
  { path: path.join(distDir, 'sii-cli-macos-arm64.app'), arch: 'arm64' }
];

for (const { path: appPath, arch } of appPaths) {
  createSimpleMacOSPackage(appPath, arch);
}

console.log('\n🎉 Simple macOS package creation completed!');
console.log('\n💡 Users can:');
console.log('   1. Download and extract the zip file');
console.log('   2. Drag "SII CLI.app" to Applications folder');
console.log('   3. Double-click to run or use from Terminal');
console.log('\n📦 No installer needed - just extract and use!');
