# PodCraft MVP 需求文档
**版本**：v1.0
**日期**：2026-04-07
**作者**：亭哥 + 小白

---

## 一、产品概述

### 1.1 产品名称
PodCraft（暂定，域名待确认）

### 1.2 一句话定位
**文字变播客，60秒搞定** — 输入任何文字/URL/PDF，AI自动生成自然对话播客音频。

### 1.3 目标用户
| 用户群 | 场景 | 痛点 |
|--------|------|------|
| 内容创作者 | 博客文章→播客，多平台分发 | 没时间录音，不会剪辑 |
| 学生/学习者 | 论文/教材→播客，通勤听 | 阅读效率低，想听着学 |
| 独立开发者 | 产品文档→播客，用户教育 | 没预算请播客团队 |
| 营销人员 | 营销内容→播客，触达新渠道 | 播客制作门槛高 |

### 1.4 核心价值主张
- **比NotebookLM更强**：可编辑脚本、自定义声音、支持下载
- **比Wondercraft更简单**：不需要学习复杂编辑器，输入→生成→下载
- **比自己录更快**：60秒生成，不需要设备、场地、后期

---

## 二、技术架构

### 2.1 全Cloudflare架构
```
用户浏览器
    ↓
Cloudflare Pages (静态前端)
    ↓ /api/*
Cloudflare Workers (后端API)
    ↓
Cloudflare Queues (异步任务)
    ↓
┌─────────┬──────────┬──────────┐
│ D1      │ R2       │ KV       │
│ 数据库   │ 音频存储  │ 会话缓存  │
└─────────┴──────────┴──────────┘
```

### 2.2 技术栈
| 层 | 技术 | 说明 |
|----|------|------|
| 前端 | HTML + TailwindCSS + Alpine.js | 纯静态，CF Pages部署 |
| 后端 | Cloudflare Workers (JS) | _worker.js，处理API请求 |
| 数据库 | Cloudflare D1 (SQLite) | 用户、播客、用量数据 |
| 文件存储 | Cloudflare R2 | 音频MP3、上传的PDF |
| 缓存 | Cloudflare KV | JWT会话、临时状态 |
| 任务队列 | Cloudflare Queues | 异步处理TTS合成 |
| AI脚本 | OpenAI GPT-4o API | 生成自然对话脚本 |
| 语音合成 | OpenAI TTS API | 文字转语音，6种声音 |
| 音频处理 | FFmpeg (WASM) 或 Web Audio API | 音频片段拼接 |
| 支付 | Stripe | 订阅制付费（V2接入） |

### 2.3 外部依赖
| 服务 | 用途 | API Key需求 |
|------|------|------------|
| OpenAI | GPT-4o(脚本) + TTS(语音) | ✅ 必须 |
| Google OAuth | 用户登录 | ✅ 必须 |
| Stripe | 支付（V2） | ⏳ 后续 |

---

## 三、数据库设计

### 3.1 D1 Schema

```sql
-- 用户表
CREATE TABLE users (
  id TEXT PRIMARY KEY,              -- UUID
  email TEXT UNIQUE NOT NULL,
  name TEXT,
  avatar_url TEXT,
  plan TEXT DEFAULT 'free',         -- free / creator / pro
  credits_used INTEGER DEFAULT 0,   -- 本月已用(分钟)
  credits_limit INTEGER DEFAULT 15, -- 月度上限(分钟)
  credits_reset_at TEXT,            -- 额度重置时间
  google_id TEXT UNIQUE,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

-- 播客表
CREATE TABLE podcasts (
  id TEXT PRIMARY KEY,              -- UUID
  user_id TEXT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  
  -- 输入
  source_type TEXT NOT NULL,        -- text / url / pdf
  source_url TEXT,                  -- URL来源(如有)
  source_content TEXT,              -- 提取的文字内容
  
  -- AI脚本
  script TEXT,                      -- JSON: [{role,text},...]
  script_edited INTEGER DEFAULT 0,  -- 用户是否编辑过脚本
  
  -- 音频
  audio_key TEXT,                   -- R2对象key
  audio_url TEXT,                   -- 公开访问URL
  audio_size INTEGER,               -- 文件大小(bytes)
  duration_seconds INTEGER,         -- 音频时长
  
  -- 配置
  language TEXT DEFAULT 'en',
  host_voice TEXT DEFAULT 'alloy',  -- 主持人声音
  guest_voice TEXT DEFAULT 'nova',  -- 嘉宾声音
  style TEXT DEFAULT 'casual',      -- casual / professional / educational
  
  -- 状态
  status TEXT DEFAULT 'draft',      -- draft/scripting/synthesizing/merging/done/failed
  error_message TEXT,
  progress INTEGER DEFAULT 0,       -- 0-100进度
  
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

-- 用量记录
CREATE TABLE usage_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  podcast_id TEXT REFERENCES podcasts(id),
  action TEXT NOT NULL,             -- script_generate / tts_synthesize
  credits_used REAL,                -- 消耗额度(分钟)
  api_cost REAL,                    -- 实际API成本($)
  created_at TEXT DEFAULT (datetime('now'))
);

-- 索引
CREATE INDEX idx_podcasts_user ON podcasts(user_id);
CREATE INDEX idx_podcasts_status ON podcasts(status);
CREATE INDEX idx_usage_user ON usage_logs(user_id);
CREATE INDEX idx_usage_created ON usage_logs(created_at);
```

---

## 四、API设计

### 4.1 认证相关
```
GET  /api/auth/google          → 跳转Google OAuth
GET  /api/auth/callback        → OAuth回调，创建/登录用户，设置JWT
GET  /api/auth/me              → 获取当前用户信息
POST /api/auth/logout          → 清除会话
```

### 4.2 播客相关
```
POST /api/podcast/create       → 创建播客（输入内容+配置）
GET  /api/podcast/list         → 获取用户的播客列表
GET  /api/podcast/:id          → 获取单个播客详情
GET  /api/podcast/:id/status   → 查询生成进度
DELETE /api/podcast/:id        → 删除播客
```

### 4.3 脚本相关
```
POST /api/script/generate      → AI生成对话脚本
PUT  /api/script/:podcastId    → 保存编辑后的脚本
POST /api/script/regenerate    → 重新生成脚本
```

### 4.4 音频相关
```
POST /api/audio/generate       → 触发TTS合成（进入队列）
GET  /api/audio/:podcastId     → 获取音频URL
```

### 4.5 用户相关
```
GET  /api/user/usage           → 获取用量统计
GET  /api/user/plan            → 获取当前套餐信息
```

### 4.6 API请求/响应示例

#### 创建播客
```json
// POST /api/podcast/create
// Request:
{
  "title": "My First Podcast",
  "source_type": "url",
  "source_url": "https://example.com/article",
  "language": "en",
  "host_voice": "alloy",
  "guest_voice": "nova",
  "style": "casual"
}

// Response:
{
  "id": "pod_abc123",
  "status": "scripting",
  "message": "Generating script..."
}
```

#### 脚本格式
```json
{
  "script": [
    {"role": "host", "text": "Hey, welcome back to the show! Today we're diving into something really interesting."},
    {"role": "guest", "text": "Yeah, I've been looking forward to this one. So the article talks about..."},
    {"role": "host", "text": "Right, and what really caught my eye was..."},
    {"role": "guest", "text": "Exactly! And here's the thing most people miss..."}
  ]
}
```

---

## 五、页面设计

### 5.1 页面清单
| 页面 | 路径 | 说明 | 登录要求 |
|------|------|------|---------|
| 首页/Landing | / | 产品介绍+SEO+试用入口 | 否 |
| 创建页 | /create | 输入内容+选择配置 | 是 |
| 脚本编辑 | /edit/:id | 查看/编辑AI生成的脚本 | 是 |
| 播放/下载 | /podcast/:id | 预览播放+下载MP3 | 是 |
| Dashboard | /dashboard | 历史记录+用量统计 | 是 |
| 定价页 | /pricing | 套餐对比 | 否 |

### 5.2 核心用户流程
```
首页 → [登录] → 创建页(输入内容)
                    ↓
              选择声音/风格
                    ↓
              AI生成脚本(等待10-20秒)
                    ↓
              脚本编辑页(可修改)
                    ↓
              点击"生成音频"
                    ↓
              合成中(进度条，1-3分钟)
                    ↓
              播放/下载页
```

### 5.3 首页结构（Landing Page）
```
┌─────────────────────────────────────┐
│ Logo          [Login] [Get Started] │  导航栏
├─────────────────────────────────────┤
│                                     │
│   Turn Any Text Into a Podcast      │  Hero区
│   in 60 Seconds                     │
│                                     │
│   [Paste text or URL here...]       │  输入框(可直接试用)
│   [Generate Podcast →]              │
│                                     │
├─────────────────────────────────────┤
│   How It Works                      │
│   1. Paste  2. Generate  3. Listen  │  三步流程
├─────────────────────────────────────┤
│   Audio Demo                        │
│   [▶ Play Sample Podcast]           │  示例音频播放
├─────────────────────────────────────┤
│   Features                          │
│   • AI对话脚本  • 多种声音          │  功能列表
│   • 可编辑脚本  • 多语言支持        │
├─────────────────────────────────────┤
│   Pricing                           │  定价区
│   Free / Creator $9 / Pro $19       │
├─────────────────────────────────────┤
│   FAQ                               │  常见问题
├─────────────────────────────────────┤
│   Footer: Links / Legal / Social    │  页脚
└─────────────────────────────────────┘
```

### 5.4 创建页
```
┌─────────────────────────────────────┐
│ ← Back to Dashboard                │
├─────────────────────────────────────┤
│                                     │
│  Create New Podcast                 │
│                                     │
│  Title: [My Podcast Episode]        │
│                                     │
│  Source: [Text] [URL] [PDF]         │  三个Tab切换
│  ┌─────────────────────────────┐    │
│  │                             │    │
│  │  Paste your text here...    │    │  文字输入区
│  │  (or enter URL / upload PDF)│    │
│  │                             │    │
│  └─────────────────────────────┘    │
│                                     │
│  Settings:                          │
│  Language: [English ▼]              │
│  Style:    [Casual ▼]              │
│  Host:     [Alloy ▼] [▶ Preview]   │  声音预览
│  Guest:    [Nova ▼]  [▶ Preview]   │
│                                     │
│  [Generate Script →]                │
│                                     │
│  Credits: 12/15 min used this month │
└─────────────────────────────────────┘
```

---

## 六、AI Prompt设计

### 6.1 脚本生成Prompt
```
You are a podcast script writer. Convert the following content into a natural, 
engaging two-person podcast conversation.

ROLES:
- Host: Curious, asks good questions, guides the conversation
- Guest: Knowledgeable, explains concepts clearly, shares insights

RULES:
1. Make it sound like a REAL conversation, not a script being read
2. Include natural elements: "hmm", "right", "exactly", "you know what"
3. Host should ask follow-up questions that the audience would want to know
4. Guest should use analogies and examples to explain complex ideas
5. Keep each speaking turn to 2-4 sentences (natural conversation length)
6. Total conversation should be {duration} minutes when spoken aloud
7. Start with a brief, engaging intro. End with a clear takeaway.
8. Language: {language}
9. Style: {style} (casual=like friends chatting, professional=like NPR, educational=like a lecture)

OUTPUT FORMAT (JSON array):
[
  {"role": "host", "text": "..."},
  {"role": "guest", "text": "..."},
  ...
]

CONTENT TO CONVERT:
{content}
```

### 6.2 URL内容提取
```
Worker中使用fetch获取URL内容 → 
用正则/DOM解析提取正文 → 
去除HTML标签/广告/导航 → 
截取前8000字符（GPT-4o上下文限制考虑）
```

---

## 七、声音配置

### 7.1 OpenAI TTS可用声音
| 声音ID | 特点 | 推荐角色 |
|--------|------|---------|
| alloy | 中性，平衡 | 主持人 |
| echo | 低沉，沉稳 | 男性嘉宾 |
| fable | 温暖，英式 | 叙述者 |
| onyx | 深沉，权威 | 专业主持 |
| nova | 活泼，年轻 | 女性嘉宾 |
| shimmer | 柔和，亲切 | 女性主持 |

### 7.2 默认搭配
| 风格 | 主持人 | 嘉宾 |
|------|--------|------|
| Casual | alloy | nova |
| Professional | onyx | shimmer |
| Educational | fable | echo |

---

## 八、异步任务流程

### 8.1 Cloudflare Queues任务设计
```
用户点击"Generate Script"
    ↓
Worker收到请求 → 创建podcast记录(status=scripting) → 返回podcast_id
    ↓
Queue Job: GENERATE_SCRIPT
    ├─ 提取内容(URL fetch / PDF parse / 直接用text)
    ├─ 调用GPT-4o生成对话脚本
    ├─ 保存脚本到D1
    └─ 更新status=script_ready
    ↓
用户编辑脚本(可选) → 点击"Generate Audio"
    ↓
Worker收到请求 → 更新status=synthesizing
    ↓
Queue Job: SYNTHESIZE_AUDIO
    ├─ 遍历脚本每句话
    ├─ 调用OpenAI TTS API(根据role选voice)
    ├─ 每句生成一个音频片段，存入R2临时目录
    ├─ 更新progress(当前句/总句数)
    └─ 完成后触发下一个Job
    ↓
Queue Job: MERGE_AUDIO
    ├─ 从R2读取所有片段
    ├─ 按顺序拼接(句间加0.3-0.8秒停顿)
    ├─ 输出最终MP3，存入R2
    ├─ 清理临时片段
    ├─ 更新podcast记录(audio_url, duration, status=done)
    └─ 更新用户credits_used
```

### 8.2 音频拼接方案
由于Workers环境无法运行FFmpeg，采用以下方案：

**方案A（推荐）：Web Audio API拼接**
- 在Worker中用AudioBuffer拼接PCM数据
- 用lamejs编码为MP3
- 纯JS实现，无外部依赖

**方案B：简单拼接**
- OpenAI TTS返回的是MP3
- 直接二进制拼接MP3片段（在片段间插入静音MP3）
- 最简单，但音质可能有微小瑕疵

**方案C：外部服务**
- 调用第三方音频处理API
- 成本增加，但质量最好

**MVP选择方案B**，快速上线，后续优化到方案A。

---

## 九、额度与计费

### 9.1 额度计算
- 1分钟播客音频 = 1 credit
- 脚本生成不消耗额度（鼓励用户多试）
- 音频合成消耗额度

### 9.2 套餐设计
| 套餐 | 月费 | 额度 | 单集上限 | 功能 |
|------|------|------|---------|------|
| Free | $0 | 15分钟/月 | 5分钟/集 | 标准声音，带水印音频 |
| Creator | $9/月 | 120分钟/月 | 15分钟/集 | 所有声音，无水印 |
| Pro | $19/月 | 无限 | 30分钟/集 | 所有声音+RSS+批量(V2) |

### 9.3 超额处理
- 达到80%额度：提示升级
- 达到100%：禁止生成新音频，可继续生成/编辑脚本
- 每月1号自动重置

---

## 十、MVP范围界定

### 10.1 MVP必须有 ✅
| 功能 | 优先级 | 说明 |
|------|--------|------|
| Google登录 | P0 | 一键登录，零门槛 |
| 文字输入→脚本 | P0 | 核心功能 |
| URL输入→脚本 | P0 | 核心功能 |
| AI对话脚本生成 | P0 | GPT-4o |
| 脚本在线编辑 | P0 | 生成后可修改 |
| TTS语音合成 | P0 | OpenAI TTS，2角色 |
| 音频拼接 | P0 | 片段→完整MP3 |
| 音频播放+下载 | P0 | 在线预览+MP3下载 |
| 生成进度显示 | P0 | 实时进度条 |
| 用量统计 | P1 | 已用/剩余额度 |
| 历史记录 | P1 | 查看过去生成的播客 |
| Landing Page | P1 | SEO+产品介绍 |
| 定价页 | P1 | 套餐展示 |

### 10.2 MVP不做 ❌（V2再做）
| 功能 | 原因 |
|------|------|
| PDF上传 | 增加复杂度，文字+URL够用 |
| Stripe支付 | 先跑免费版验证需求 |
| 自定义声音克隆 | 技术复杂，成本高 |
| RSS Feed生成 | V2功能 |
| 播客平台分发 | V2功能 |
| 背景音乐/片头 | V2功能 |
| 批量生成 | V2功能 |
| API接口 | V2功能 |
| 多语言UI | MVP只做英文UI |
| 移动端适配 | MVP桌面优先 |

---

## 十一、开发排期

### Week 1：核心流程打通
| 天 | 任务 | 产出 |
|----|------|------|
| D1 | 项目初始化：CF Pages + Workers + D1建表 | 项目骨架 |
| D2 | Google OAuth登录 + JWT会话 | 用户可登录 |
| D3 | 创建页UI + 文字/URL输入 | 前端页面 |
| D4 | AI脚本生成API + GPT-4o集成 | 能生成脚本 |
| D5 | 脚本编辑器UI | 能查看/编辑脚本 |

### Week 2：音频生成 + 完整流程
| 天 | 任务 | 产出 |
|----|------|------|
| D1 | OpenAI TTS集成 + 多角色合成 | 能生成语音 |
| D2 | Queues异步任务 + 音频拼接 | 完整音频 |
| D3 | 进度条 + 状态轮询 | 用户体验 |
| D4 | 播放器 + MP3下载 | 能听能下载 |
| D5 | Dashboard + 历史记录 + 用量 | 用户管理 |

### Week 3：Landing Page + 上线
| 天 | 任务 | 产出 |
|----|------|------|
| D1 | Landing Page设计开发 | 首页 |
| D2 | 定价页 + SEO优化 | 获客准备 |
| D3 | 全流程测试 + Bug修复 | 质量保证 |
| D4 | 部署上线 + 域名配置 | 正式上线 |
| D5 | 推广素材准备 | Product Hunt等 |

---

## 十二、成功指标

### 上线第一月
| 指标 | 目标 |
|------|------|
| 注册用户 | 100+ |
| 生成播客数 | 500+ |
| 日活用户 | 10+ |
| 自然搜索流量 | 50+/天 |

### 上线第三月
| 指标 | 目标 |
|------|------|
| 注册用户 | 1000+ |
| 付费用户 | 50+ |
| MRR | $450+ |
| 自然搜索流量 | 200+/天 |

---

## 十三、风险与应对

| 风险 | 影响 | 应对方案 |
|------|------|---------|
| Workers 30秒CPU限制 | TTS合成超时 | 拆分为多个Queue Job |
| OpenAI TTS质量不够自然 | 用户体验差 | 预留ElevenLabs作为备选 |
| 音频拼接质量差 | 听感不好 | 方案B→方案A渐进优化 |
| SEO竞争激烈 | 获客困难 | 主打"NotebookLM alternative"长尾词 |
| 免费用户不转化 | 无收入 | 优化免费版限制，增加付费动力 |
| API成本超预期 | 利润低 | 监控成本，必要时调整额度 |
