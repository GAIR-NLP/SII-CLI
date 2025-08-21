# DAIR Hybrid Search Tool - 使用示例

## 概述

优化后的 DAIR Hybrid Search Tool 提供了强大的混合搜索功能，结合了网络搜索和认知库搜索。新设计允许 LLM 直接控制两种不同的查询策略，避免了自动转换可能带来的信息丢失。

## 基础使用

### 1. 混合搜索（推荐方式）
```typescript
import { DAIRHybridSearchTool } from '@gair/sii-cli-core';

const hybridSearch = new DAIRHybridSearchTool(config);

// 分别为两种搜索提供优化的查询
const result = await hybridSearch.execute({
  web_query: "人工智能最新发展趋势和突破性进展",
  cognition_query: "人工智能 发展 趋势 突破 进展"
}, signal);
```

**特点**：
- 网络搜索使用自然语言描述，便于搜索引擎理解
- 认知库搜索使用关键词，提高匹配精度
- LLM 直接控制查询策略，无信息丢失
- 默认返回 15 个结果（5个网络 + 10个认知库）

### 2. 仅搜索认知库
```typescript
const result = await hybridSearch.execute({
  cognition_query: "机器学习 算法 比较 分析",
  cognition_time_filter: "week",
  cognition_sort: "hot",
  max_cognition_results: 20
}, signal);
```

**特点**：
- 只提供 cognition_query，自动跳过网络搜索
- 使用关键词查询，提高认知库匹配精度
- 限制为最近一周的内容
- 按热度排序
- 返回最多 20 个结果

## 高级筛选

### 3. 按主题和来源筛选
```typescript
const result = await hybridSearch.execute({
  query: "深度学习神经网络",
  cognition_topics: ["AI", "Deep Learning", "Neural Networks"],
  cognition_source_filter: "arxiv",
  cognition_time_filter: "month",
  cognition_sort: "most_liked",
  max_cognition_results: 15,
  max_web_results: 5
}, signal);
```

**特点**：
- 按特定主题筛选认知库内容
- 只显示来自 arXiv 的内容
- 按点赞数排序
- 平衡网络和认知库结果

### 4. 按作者筛选
```typescript
const result = await hybridSearch.execute({
  query: "量子计算突破",
  cognition_author_filter: "researcher",
  cognition_time_filter: "month",
  cognition_sort: "latest",
  include_web: true,
  max_web_results: 3,
  max_cognition_results: 12,
  result_limit: 10
}, signal);
```

**特点**：
- 筛选特定作者的认知内容
- 按最新时间排序
- 限制最终结果数量为 10 个

## 查询优化控制

### 5. 禁用自动查询优化
```typescript
const result = await hybridSearch.execute({
  query: "blockchain cryptocurrency bitcoin ethereum",
  auto_optimize_queries: false,
  cognition_topics: ["Blockchain", "Cryptocurrency"],
  cognition_time_filter: "all"
}, signal);
```

**特点**：
- 禁用自动查询优化
- 网络搜索和认知库搜索使用相同的查询字符串
- 适用于已经优化好的关键词查询

### 6. 专业术语搜索
```typescript
const result = await hybridSearch.execute({
  query: "transformer attention mechanism BERT GPT",
  auto_optimize_queries: false,
  cognition_topics: ["NLP", "Transformers", "Language Models"],
  cognition_source_filter: "arxiv",
  cognition_sort: "most_liked",
  include_web: true,
  max_web_results: 4,
  max_cognition_results: 16,
  result_limit: 15
}, signal);
```

## 实际应用场景

### 7. 学术研究
```typescript
// 搜索最新的学术论文和相关讨论
const academicSearch = await hybridSearch.execute({
  query: "federated learning privacy preservation",
  cognition_topics: ["Machine Learning", "Privacy", "Federated Learning"],
  cognition_source_filter: "arxiv",
  cognition_time_filter: "month",
  cognition_sort: "hot",
  max_web_results: 3,
  max_cognition_results: 17,
  result_limit: 20
}, signal);
```

### 8. 技术趋势分析
```typescript
// 分析技术趋势，结合新闻和专业讨论
const trendAnalysis = await hybridSearch.execute({
  query: "边缘计算发展现状和未来趋势",
  cognition_time_filter: "week",
  cognition_sort: "hot",
  max_web_results: 8,
  max_cognition_results: 12,
  result_limit: 15
}, signal);
```

### 9. 问题解决
```typescript
// 寻找特定技术问题的解决方案
const problemSolving = await hybridSearch.execute({
  query: "React性能优化最佳实践",
  cognition_topics: ["React", "Frontend", "Performance"],
  cognition_author_filter: "developer",
  cognition_sort: "most_liked",
  max_web_results: 6,
  max_cognition_results: 14,
  result_limit: 12
}, signal);
```

## 结果处理

### 10. 处理搜索结果
```typescript
const result = await hybridSearch.execute({
  query: "云原生架构设计模式",
  cognition_topics: ["Cloud Native", "Architecture", "Microservices"]
}, signal);

// 检查搜索统计
if (result.searchStats) {
  console.log(`搜索统计：`);
  console.log(`- 网络结果：${result.searchStats.webResults}`);
  console.log(`- 认知库结果：${result.searchStats.cognitionResults}`);
  console.log(`- 合并后结果：${result.searchStats.totalMerged}`);
  console.log(`- 搜索耗时：${result.searchStats.searchTime}ms`);
}

// 处理具体结果
if (result.sources) {
  result.sources.forEach((source, index) => {
    console.log(`${index + 1}. [${source.source}] ${source.title}`);
    console.log(`   相关性：${Math.round(source.relevanceScore * 100)}%`);
    if (source.url) {
      console.log(`   链接：${source.url}`);
    }
    if (source.metadata.author) {
      console.log(`   作者：${source.metadata.author}`);
    }
    if (source.metadata.topics) {
      console.log(`   主题：${source.metadata.topics.join(', ')}`);
    }
  });
}
```

## 错误处理

### 11. 参数验证和错误处理
```typescript
try {
  const result = await hybridSearch.execute({
    query: "AI ethics",
    max_cognition_results: 25, // 超出限制
    cognition_topics: new Array(15).fill("topic") // 太多主题
  }, signal);
} catch (error) {
  console.error('搜索失败：', error.message);
}

// 检查参数验证
const validation = hybridSearch.validateToolParams({
  query: "",
  max_web_results: 15 // 超出限制
});

if (validation) {
  console.error('参数验证失败：', validation);
}
```

## 性能优化建议

### 12. 优化搜索性能
```typescript
// 对于快速搜索，减少结果数量
const quickSearch = await hybridSearch.execute({
  query: "快速查询",
  max_web_results: 3,
  max_cognition_results: 7,
  result_limit: 8
}, signal);

// 对于深度搜索，增加结果数量但设置合理限制
const deepSearch = await hybridSearch.execute({
  query: "深度研究主题",
  max_web_results: 8,
  max_cognition_results: 20,
  result_limit: 25,
  cognition_time_filter: "month"
}, signal);
```

## 总结

优化后的 DAIR Hybrid Search Tool 提供了：

1. **智能查询优化**：自动适配不同搜索源的查询格式
2. **丰富的筛选选项**：时间、主题、来源、作者等多维度筛选
3. **灵活的配置**：可控制的搜索源、结果数量和排序方式
4. **高质量结果**：改进的相关性评分和结果合并算法
5. **详细的反馈**：搜索统计和结果元数据

这些改进使得工具能够更好地满足不同场景下的搜索需求，从快速信息查找到深度学术研究都能提供优质的搜索体验。
