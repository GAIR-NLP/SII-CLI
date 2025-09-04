#!/usr/bin/env node

/**
 * Prepare icons for different platforms
 * Convert PNG to ICO for Windows compatibility
 */

import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const iconDir = 'assets/icons';
const sourcePNG = 'packages/vscode-ide-companion/assets/icon.png';

console.log('🎨 Preparing icons for different platforms...');

// Ensure assets/icons directory exists
if (!fs.existsSync(iconDir)) {
  fs.mkdirSync(iconDir, { recursive: true });
}

// Check if source PNG exists
if (!fs.existsSync(sourcePNG)) {
  console.error(`❌ Source PNG not found: ${sourcePNG}`);
  process.exit(1);
}

console.log(`📁 Source PNG: ${sourcePNG}`);

// Function to check if a command exists
function commandExists(command) {
  try {
    execSync(`which ${command}`, { stdio: 'ignore' });
    return true;
  } catch (e) {
    return false;
  }
}

// Convert PNG to ICO for Windows
function convertToICO() {
  const icoPath = path.join(iconDir, 'icon.ico');
  
  console.log('\n🪟 Converting PNG to ICO for Windows compatibility...');
  
  // Try different ImageMagick commands
  const commands = [
    // ImageMagick 7.x command
    `magick "${sourcePNG}" -define icon:auto-resize=256,128,64,48,32,16 "${icoPath}"`,
    // ImageMagick 6.x command  
    `convert "${sourcePNG}" -define icon:auto-resize=256,128,64,48,32,16 "${icoPath}"`,
    // Alternative approach
    `magick convert "${sourcePNG}" -resize 256x256 -colors 256 "${icoPath}"`,
    `convert "${sourcePNG}" -resize 256x256 -colors 256 "${icoPath}"`
  ];
  
  for (const cmd of commands) {
    try {
      console.log(`   Trying: ${cmd.split(' ')[0]}`);
      execSync(cmd, { stdio: 'inherit' });
      console.log(`   ✅ Successfully created: ${icoPath}`);
      return icoPath;
    } catch (e) {
      console.log(`   ❌ Failed with ${cmd.split(' ')[0]}`);
      continue;
    }
  }
  
  console.log('   ⚠️  Could not convert PNG to ICO');
  console.log('   💡 Please install ImageMagick:');
  console.log('      Ubuntu/Debian: sudo apt install imagemagick');
  console.log('      CentOS/RHEL: sudo yum install ImageMagick'); 
  console.log('      macOS: brew install imagemagick');
  
  return null;
}

// Convert PNG to ICNS for macOS (if tools available)
function convertToICNS() {
  const icnsPath = path.join(iconDir, 'icon.icns');
  
  console.log('\n🍎 Converting PNG to ICNS for macOS...');
  
  // Check if we're on macOS and have sips
  if (process.platform === 'darwin' && commandExists('sips')) {
    try {
      execSync(`sips -s format icns "${sourcePNG}" --out "${icnsPath}"`, { stdio: 'inherit' });
      console.log(`   ✅ Successfully created: ${icnsPath}`);
      return icnsPath;
    } catch (e) {
      console.log('   ❌ Failed to create ICNS with sips');
    }
  }
  
  // Try with ImageMagick
  if (commandExists('magick') || commandExists('convert')) {
    try {
      const cmd = commandExists('magick') ? 
        `magick "${sourcePNG}" "${icnsPath}"` :
        `convert "${sourcePNG}" "${icnsPath}"`;
      
      execSync(cmd, { stdio: 'inherit' });
      console.log(`   ✅ Successfully created: ${icnsPath}`);
      return icnsPath;
    } catch (e) {
      console.log('   ❌ Failed to create ICNS with ImageMagick');
    }
  }
  
  console.log('   ⚠️  Could not convert PNG to ICNS');
  console.log('   💡 On macOS: sips command should be available');
  console.log('   💡 On Linux: install ImageMagick');
  
  return null;
}

// Copy original PNG
function copyPNG() {
  const pngPath = path.join(iconDir, 'icon.png');
  console.log('\n📋 Copying original PNG...');
  
  try {
    fs.copyFileSync(sourcePNG, pngPath);
    console.log(`   ✅ Copied: ${pngPath}`);
    return pngPath;
  } catch (e) {
    console.log(`   ❌ Failed to copy PNG: ${e.message}`);
    return null;
  }
}

// Main execution
function main() {
  console.log('🔍 Checking available tools...');
  
  const tools = {
    magick: commandExists('magick'),
    convert: commandExists('convert'), 
    sips: commandExists('sips'),
    zip: commandExists('zip'),
    '7z': commandExists('7z')
  };
  
  console.log('Available tools:');
  Object.entries(tools).forEach(([tool, available]) => {
    console.log(`   ${tool}: ${available ? '✅' : '❌'}`);
  });
  
  const results = {
    png: copyPNG(),
    ico: convertToICO(),
    icns: convertToICNS()
  };
  
  console.log('\n📊 Summary:');
  Object.entries(results).forEach(([format, path]) => {
    console.log(`   ${format.toUpperCase()}: ${path || 'Not created'}`);
  });
  
  // Create usage info file
  const infoContent = `# Icon Files Information

Generated on: ${new Date().toISOString()}
Source: ${sourcePNG}

## Files:
- icon.png: Original PNG format (universal)
- icon.ico: Windows ICO format (for Windows executables)
- icon.icns: macOS ICNS format (for macOS app bundles)

## Usage in build scripts:
- Windows: Use icon.ico with --windows-icon parameter
- macOS: Use icon.icns for app bundles  
- Linux: Use icon.png for .desktop files

## Tools used:
${Object.entries(tools).map(([tool, available]) => 
  `- ${tool}: ${available ? 'Available' : 'Not available'}`
).join('\n')}
`;
  
  fs.writeFileSync(path.join(iconDir, 'README.md'), infoContent);
  console.log('\n📝 Created: assets/icons/README.md');
  
  console.log('\n🎉 Icon preparation completed!');
  console.log(`📁 Check the ${iconDir}/ directory for generated files`);
}

main();
