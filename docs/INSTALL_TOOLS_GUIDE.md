# 🎯 完整操作指南：在有 sudo 权限的机器上执行

## 📋 需要在另一台机器上执行的命令

### 1. 安装必要工具

```bash
# Ubuntu/Debian 系统执行：
sudo apt update && sudo apt install -y imagemagick zip unzip p7zip-full

# CentOS/RHEL/Rocky Linux 系统执行：
sudo yum install -y ImageMagick zip unzip p7zip
# 或者新版本系统：
sudo dnf install -y ImageMagick zip unzip p7zip

# 如果需要 Wine (可选，用于 Windows 图标处理)：
sudo apt install -y wine64 winbind  # Ubuntu/Debian
sudo yum install -y wine            # CentOS/RHEL
```

### 2. 验证安装成功

```bash
# 检查 ImageMagick
convert --version
magick --version  # 如果是 ImageMagick 7.x

# 检查压缩工具
zip --version
7z

# 检查 Wine (如果安装了)
wine --version
```

### 3. 配置 ImageMagick (重要!)

ImageMagick 可能默认禁用了 ICO 格式，需要修改配置：

```bash
# 检查配置文件位置
find /etc -name "*policy.xml" 2>/dev/null | grep -i imagemagick

# 编辑配置文件 (通常是其中之一)
sudo vim /etc/ImageMagick-6/policy.xml
# 或
sudo vim /etc/ImageMagick-7/policy.xml

# 找到类似这样的行并注释掉或删除：
# <policy domain="coder" rights="none" pattern="ICO" />
# 改为：
# <!-- <policy domain="coder" rights="none" pattern="ICO" /> -->

# 或者添加允许规则：
# <policy domain="coder" rights="read|write" pattern="ICO" />
```

### 4. 测试图标转换

```bash
# 创建测试用的 ICO 文件
convert your_image.png -define icon:auto-resize=256,128,64,48,32,16 test.ico

# 或者用 magick 命令 (ImageMagick 7.x)
magick your_image.png -define icon:auto-resize=256,128,64,48,32,16 test.ico
```

## 🔄 在原机器上的操作流程

安装完工具后，回到你的开发机器：

### 1. 同步代码（如果需要）

```bash
# 如果代码在不同机器间，确保同步最新的脚本
git pull origin extension
```

### 2. 准备图标文件

```bash
cd /data2/jflin/sii-cli
node scripts/prepare-icons.js
```

预期输出（成功时）：
```
🎨 Preparing icons for different platforms...
Available tools:
   magick: ✅
   convert: ✅  
   zip: ✅
   7z: ✅

📋 Copying original PNG...
   ✅ Copied: assets/icons/icon.png

🪟 Converting PNG to ICO for Windows compatibility...
   ✅ Successfully created: assets/icons/icon.ico

🍎 Converting PNG to ICNS for macOS...
   ✅ Successfully created: assets/icons/icon.icns
```

### 3. 构建可执行文件

```bash
# 完整构建
npm run build:executables
```

### 4. 添加图标到可执行文件

```bash
# 后处理图标
node scripts/post-build-icon-processing.js
```

预期输出（成功时）：
```
🎨 Post-processing executables for custom icons...
📋 Available icon formats:
   PNG: packages/vscode-ide-companion/assets/icon.png
   ICO: assets/icons/icon.ico
   ICNS: assets/icons/icon.icns

   Processing Windows executable icon...
   Using icon: assets/icons/icon.ico
   ✅ Windows icon set using wine + rcedit
```

### 5. 创建最终分发包

```bash
# 创建用户友好的分发包
npm run build:release
```

## 🎉 最终结果

成功后你会得到：

```
dist/
├── sii-cli-windows-v0.0.18.zip     # ✅ 带图标的 Windows 包
├── sii-cli-linux-v0.0.18.tar.gz    # ✅ Linux 包
├── sii-cli-macos-v0.0.18.dmg       # ✅ macOS 包 (如果支持)
└── ...其他文件

assets/icons/
├── icon.ico                        # ✅ Windows 图标
├── icon.icns                       # ✅ macOS 图标  
└── icon.png                        # ✅ 通用图标
```

## 🚨 常见问题解决

### 问题：ImageMagick 仍然不能转换 ICO

```bash
# 检查具体错误
convert your.png test.ico 2>&1

# 如果提示 "not authorized"
sudo vim /etc/ImageMagick-*/policy.xml
# 修改或添加：
<policy domain="coder" rights="read|write" pattern="ICO" />
```

### 问题：Wine 初次使用报错

```bash
# 初始化 Wine 环境
winecfg
# 在弹出窗口选择 Windows 10，点击确定
```

### 问题：zip 命令仍然找不到

```bash
# 使用 7z 替代
# 脚本会自动尝试 7z 作为备选方案
```

## 📞 确认安装成功的命令

运行这些命令确认一切就绪：

```bash
# 应该都有输出，无错误
convert --version
zip --version  
7z
wine --version  # 如果安装了 Wine

# 测试转换功能
echo "Testing ICO conversion..."
convert /path/to/any/image.png -resize 32x32 test.ico && echo "✅ ICO conversion works"
```

把这些命令在有 sudo 权限的机器上执行完，然后回来继续构建流程即可！
