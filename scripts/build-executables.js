#!/usr/bin/env node

/**
 * Build script to create standalone executables for all platforms
 */

import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const distDir = 'dist';
const bundlePath = 'bundle/sii.js';

console.log('🔧 Building standalone executables...');

// Ensure dist directory exists
if (!fs.existsSync(distDir)) {
  fs.mkdirSync(distDir);
}

// Step 1: Fix the bundle file
console.log('📝 Fixing bundle file...');
let content = fs.readFileSync(bundlePath, 'utf8');

// Remove the shebang line
content = content.replace(/^#!.*\n/, '');

// Find and replace duplicate createRequire imports
let createRequireFound = false;
const lines = content.split('\n');
const fixedLines = [];

for (let i = 0; i < lines.length; i++) {
  const line = lines[i];
  
  if (line.includes('import { createRequire } from "module"') || 
      line.includes("import { createRequire } from 'module'")) {
    if (createRequireFound) {
      // Skip this duplicate import
      continue;
    } else {
      createRequireFound = true;
    }
  }
  
  fixedLines.push(line);
}

// Write the fixed content
const fixedBundle = path.join(distDir, 'sii-fixed.js');
fs.writeFileSync(fixedBundle, fixedLines.join('\n'));
console.log(`✅ Fixed bundle created: ${fixedBundle}`);

// Step 2: Compile for all platforms using Bun
const platforms = [
  { target: 'bun-linux-x64', output: 'sii-linux', name: 'Linux (x64)' },
  { target: 'bun-darwin-x64', output: 'sii-macos', name: 'macOS (x64)' },
  { target: 'bun-darwin-arm64', output: 'sii-macos-arm64', name: 'macOS (ARM64)' },
  { target: 'bun-windows-x64', output: 'sii-windows.exe', name: 'Windows (x64)' }
];

console.log('\n🚀 Compiling executables...');

for (const platform of platforms) {
  try {
    console.log(`   Building ${platform.name}...`);
    execSync(`bun build ${fixedBundle} --compile --target=${platform.target} --outfile=dist/${platform.output}`, {
      stdio: 'inherit'
    });
    console.log(`   ✅ ${platform.name} built successfully`);
  } catch (error) {
    console.error(`   ❌ Failed to build ${platform.name}:`, error.message);
  }
}

// Step 3: Create release info
const packageJson = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const releaseInfo = {
  version: packageJson.version,
  buildDate: new Date().toISOString(),
  platforms: platforms.map(p => p.name),
  description: 'Standalone executables - no Node.js installation required!'
};

fs.writeFileSync(path.join(distDir, 'release-info.json'), JSON.stringify(releaseInfo, null, 2));

// Step 4: Apply Windows manifest if available
const manifestPath = path.join(distDir, 'sii-windows.exe.manifest');
const windowsExePath = path.join(distDir, 'sii-windows.exe');

if (fs.existsSync(manifestPath) && fs.existsSync(windowsExePath)) {
  console.log('\n📋 Applying Windows manifest...');
  try {
    // Try to apply manifest using mt.exe if available (Windows SDK tool)
    try {
      execSync(`mt.exe -manifest "${manifestPath}" -outputresource:"${windowsExePath}";1`, { stdio: 'inherit' });
      console.log('✅ Windows manifest applied successfully');
    } catch (e) {
      console.log('⚠️  mt.exe not available - manifest will be used as external file');
    }
  } catch (error) {
    console.log(`⚠️  Manifest application failed: ${error.message}`);
  }
}

console.log('\n🎉 Build completed!');
console.log('\n📦 Generated files:');
execSync('ls -lh dist/', { stdio: 'inherit' });

console.log('\n✨ Usage:');
console.log('  Linux:   ./dist/sii-linux');
console.log('  macOS:   ./dist/sii-macos');
console.log('  Windows: ./dist/sii-windows.exe');
console.log('\n💡 These executables include the Bun runtime and work without Node.js!');
console.log('\n🚀 Next step: Run "npm run build:release" for complete distribution packages');
