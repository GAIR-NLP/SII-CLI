#!/usr/bin/env python3
"""
Create DMG files for macOS distribution using dmgbuild
"""

import os
import sys
import json
import subprocess
from pathlib import Path

def create_dmg_config(app_name, app_path, volume_name):
    """Create dmgbuild configuration"""
    config = f'''
import os.path

# Application
application = r"{app_path}"

# Volume format (see hdiutil create -help)
format = "UDBZ"

# Volume size
size = "100M"

# Files to include
files = [
    (application, os.path.basename(application))
]

# Symlinks to create
symlinks = {{
    "Applications": "/Applications"
}}

# Volume icon
# icon = "path/to/volume/icon.icns"

# Background
# background = "path/to/background.png"

# Window properties
window_rect = ((100, 100), (640, 480))

# Icon properties
icon_size = 80
text_size = 12

# Icon locations
icon_locations = {{
    os.path.basename(application): (160, 205),
    "Applications": (480, 205)
}}
'''
    return config

def create_dmg(app_path, output_path, volume_name):
    """Create DMG file using dmgbuild"""
    try:
        # Create temporary config file
        config_path = "/tmp/dmg_config.py"
        with open(config_path, "w") as f:
            f.write(create_dmg_config(os.path.basename(app_path), app_path, volume_name))
        
        # Use Python module execution instead of command
        cmd = [
            sys.executable, "-m", "dmgbuild",
            "-s", config_path,
            volume_name,
            output_path
        ]
        
        print(f"Creating DMG: {output_path}")
        result = subprocess.run(cmd, capture_output=True, text=True)
        
        if result.returncode == 0:
            print(f"✅ Successfully created: {os.path.basename(output_path)}")
            return True
        else:
            print(f"❌ Error creating DMG: {result.stderr}")
            return False
            
    except Exception as e:
        print(f"❌ Exception creating DMG: {e}")
        return False
    finally:
        # Clean up config file
        if os.path.exists(config_path):
            os.remove(config_path)

def main():
    if len(sys.argv) != 2:
        print("Usage: python3 create-dmg.py <dist_directory>")
        sys.exit(1)
    
    dist_dir = Path(sys.argv[1])
    
    if not dist_dir.exists():
        print(f"❌ Directory not found: {dist_dir}")
        sys.exit(1)
    
    # Load version from package.json
    package_json_path = dist_dir.parent / "package.json"
    try:
        with open(package_json_path, "r") as f:
            package_data = json.load(f)
            version = package_data["version"]
    except:
        version = "1.0.0"
    
    print("🍎 Creating macOS DMG files...")
    
    # Process macOS apps
    app_paths = [
        (dist_dir / "sii-cli-macos.app", "x64"),
        (dist_dir / "sii-cli-macos-arm64.app", "arm64")
    ]
    
    success_count = 0
    for app_path, arch in app_paths:
        if app_path.exists():
            volume_name = f"SII CLI {arch}"
            dmg_name = f"sii-cli-macos-{arch}-v{version}.dmg"
            dmg_path = dist_dir / dmg_name
            
            # Remove existing DMG
            if dmg_path.exists():
                dmg_path.unlink()
            
            if create_dmg(str(app_path), str(dmg_path), volume_name):
                success_count += 1
        else:
            print(f"   {app_path.name} not found, skipping...")
    
    print(f"\n🎉 Created {success_count} DMG files successfully!")

if __name__ == "__main__":
    main()
