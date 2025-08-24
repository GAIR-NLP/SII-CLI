# 工具迁移指南

## YouTube分析工具迁移

### 📢 重要通知

`SII Youtube Analyse` 工具已被标记为**废弃**，将在未来版本中移除。请迁移到 `SII Enhanced Cognition Extract & Upload` 工具。

### 🔄 迁移原因

1. **功能整合**：新工具统一了YouTube和网页内容的认知抽取功能
2. **认知库支持**：新工具可以将认知保存到数据库，而旧工具无法实现
3. **API升级**：基于最新的认知抽取API，支持更多内容类型
4. **功能增强**：支持自定义提示、语言偏好等高级功能

### 📊 功能对比

| 功能 | 旧工具 (YouTube Analyse) | 新工具 (Enhanced Cognition Extract) |
|------|-------------------------|-------------------------------------|
| YouTube支持 | ✅ | ✅ |
| 字幕提取 | ✅ | ✅ |
| 本地文件保存 | ✅ 自动 | ✅ 可选 |
| 认知库保存 | ❌ | ✅ |
| 普通网页支持 | ❌ | ✅ |
| 自定义提示 | ❌ | ✅ |
| 语言偏好 | ❌ | ✅ |

### 🛠️ 迁移步骤

#### 1. 基本YouTube分析

**旧方式：**
```json
{
  "tool": "youtube_analyse",
  "params": {
    "video_url": "https://www.youtube.com/watch?v=VIDEO_ID"
  }
}
```

**新方式：**
```json
{
  "tool": "dair_cognition_extract_upload",
  "params": {
    "url": "https://www.youtube.com/watch?v=VIDEO_ID",
    "save_raw_content": true
  }
}
```

#### 2. 带文件保存的分析

**旧方式：**
- 自动保存到 `.sii/youtube-transcripts/`

**新方式：**
```json
{
  "tool": "dair_cognition_extract_upload",
  "params": {
    "url": "https://www.youtube.com/watch?v=VIDEO_ID",
    "save_raw_content": true,
    "source": "YouTube视频",
    "language_preference": "zh"
  }
}
```

#### 3. 高级功能（新工具独有）

```json
{
  "tool": "dair_cognition_extract_upload",
  "params": {
    "url": "https://www.youtube.com/watch?v=VIDEO_ID",
    "save_raw_content": true,
    "source": "教育视频",
    "custom_prompt": "重点关注技术要点和实践建议",
    "language_preference": "zh"
  }
}
```

### 📁 文件保存变化

#### 旧工具文件结构：
```
.sii/
└── youtube-transcripts/
    └── YouTube_Analysis_{videoId}_{timestamp}.md
```

#### 新工具文件结构：
```
.sii/
└── cognition-extract/
    ├── youtube/
    │   └── YouTube_Extract_{videoId}_{timestamp}.md
    └── webpages/
        └── Webpage_Extract_{domain}_{timestamp}.md
```

### ✨ 新工具优势

1. **认知库集成**：认知自动保存到数据库，可以被其他工具查询和使用
2. **统一接口**：一个工具处理所有类型的URL
3. **更好的错误处理**：详细的错误信息和降级处理
4. **内容类型识别**：自动识别YouTube、网页等不同内容类型
5. **灵活配置**：支持自定义提示和语言偏好

### 📅 迁移时间表

- **当前阶段**：两个工具并行可用，推荐使用新工具
- **2周后**：旧工具显示废弃警告
- **4-6周后**：完全移除旧工具

### 🆘 需要帮助？

如果在迁移过程中遇到问题，请：

1. 查看新工具的详细文档
2. 对比功能差异表
3. 测试新工具的功能是否满足需求
4. 如有疑问，请联系开发团队

### 📝 注意事项

1. **文件路径变化**：新工具的文件保存路径有所调整
2. **可选保存**：新工具中文件保存是可选的，需要设置 `save_raw_content: true`
3. **认知库**：新工具会自动将认知保存到数据库，这是一个重要的新功能
4. **API差异**：新工具使用不同的后端API，但功能更强大

---

*最后更新：2025-01-23*
