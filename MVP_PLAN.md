# AI播客工具 — MVP开发方案
**产品名**：PodCraft（暂定）
**日期**：2026-04-07
**目标**：3周内上线MVP，开始获取用户

---

## 一、市场分析

### 为什么现在是最好的时机
1. **NotebookLM引爆品类**：Google NotebookLM的"Audio Overview"功能让"文字→播客"概念破圈
2. **搜索需求暴涨**：`text to podcast ai`、`NotebookLM alternative`搜索量持续增长
3. **NotebookLM的痛点**：
   - 必须用Google账号
   - 不能自定义声音
   - 不能编辑生成的脚本
   - 不支持批量生成
   - 没有RSS分发
   - 免费但功能受限

### 竞品格局
| 竞品 | 定价 | 定位 | 弱点（我们的机会） |
|------|------|------|-------------------|
| NotebookLM | 免费 | 学习/研究工具 | 不能自定义、不能分发、不能编辑 |
| Wondercraft | $25/月起 | 专业播客制作 | 太贵、太复杂、面向专业用户 |
| Podcastle/Async | $12/月起 | 播客录制+编辑 | 重点是录制不是AI生成 |
| ElevenLabs | $5/月起 | TTS平台 | 不是播客工具，需要自己写脚本 |
| Listnr | $9/月起 | TTS+播客 | 播客功能弱，主要是TTS |

### 我们的定位
**"NotebookLM的升级版"** — 同样简单，但更强大：
- ✅ 自定义声音和角色
- ✅ 可编辑AI生成的脚本
- ✅ 支持多种输入（URL/PDF/文字/YouTube）
- ✅ 一键分发到播客平台
- ✅ 多语言支持

---

## 二、核心功能（MVP）

### MVP必须有（第一版，3周）
1. **内容输入**
   - 粘贴文字（最简单）
   - URL抓取（自动提取文章内容）
   - PDF上传（解析文字）

2. **AI脚本生成**
   - 2人对话模式（主持人A + 嘉宾B）
   - 自然口语化（不是念稿，是聊天）
   - 可编辑脚本（生成后可修改）

3. **语音合成**
   - 6-8个预设声音角色
   - 自然语调（有停顿、语气词）
   - 支持英文+中文

4. **音频输出**
   - MP3下载
   - 在线播放预览
   - 基础音频信息（时长、大小）

### V2 增强（上线后1-2月）
- YouTube URL输入（提取字幕→播客）
- 自定义声音克隆
- 背景音乐/片头片尾
- RSS Feed生成
- 一键分发（Apple Podcasts/Spotify）
- 批量生成
- API接口

---

## 三、技术架构

### 整体架构图
```
┌─────────────────────────────────────────────────────┐
│                    前端 (Next.js 14)                  │
│                    部署: Vercel                       │
│                                                      │
│  ┌──────────┐  ┌──────────┐  ┌──────────────────┐   │
│  │ 首页/SEO  │  │ 创建页面  │  │ Dashboard        │   │
│  │ Landing   │  │ 输入内容  │  │ 历史记录/账户    │   │
│  │ Page      │  │ 编辑脚本  │  │ 用量统计         │   │
│  │           │  │ 预览播放  │  │                  │   │
│  └──────────┘  └──────────┘  └──────────────────┘   │
│                                                      │
│  技术: React + TailwindCSS + Shadcn/UI               │
└──────────────────┬──────────────────────────────────┘
                   │ REST API
                   │
┌──────────────────▼──────────────────────────────────┐
│              后端 API (Next.js API Routes)            │
│              部署: Vercel Serverless                  │
│                                                      │
│  ┌──────────────────────────────────────────────┐   │
│  │ /api/auth/*        — Google OAuth + JWT       │   │
│  │ /api/podcast/create — 创建播客任务            │   │
│  │ /api/podcast/status — 查询生成状态            │   │
│  │ /api/podcast/list   — 历史记录                │   │
│  │ /api/script/generate — AI生成对话脚本         │   │
│  │ /api/script/edit    — 保存编辑后的脚本        │   │
│  │ /api/audio/generate — 触发TTS合成             │   │
│  │ /api/user/*         — 用户信息/用量           │   │
│  │ /api/webhook/stripe — Stripe支付回调          │   │
│  └──────────────────────────────────────────────┘   │
└──────────────────┬──────────────────────────────────┘
                   │
┌──────────────────▼──────────────────────────────────┐
│              异步任务处理层                           │
│              部署: Railway (Python Worker)            │
│                                                      │
│  ┌─────────────────────────────────────────────┐    │
│  │              任务队列 (BullMQ + Redis)        │    │
│  │                                              │    │
│  │  Job 1: 内容提取                             │    │
│  │  ├─ URL → Readability提取正文                │    │
│  │  ├─ PDF → pdf-parse解析文字                  │    │
│  │  └─ 文字 → 直接使用                          │    │
│  │                                              │    │
│  │  Job 2: AI脚本生成                           │    │
│  │  ├─ 输入: 提取的内容                         │    │
│  │  ├─ 处理: GPT-4o / Claude 生成对话           │    │
│  │  └─ 输出: JSON格式的对话脚本                 │    │
│  │         [{role:"host", text:"..."}, ...]     │    │
│  │                                              │    │
│  │  Job 3: TTS语音合成                          │    │
│  │  ├─ 输入: 对话脚本                           │    │
│  │  ├─ 处理: 逐句调用TTS API                    │    │
│  │  │  ├─ 方案A: OpenAI TTS ($0.015/1K字符)     │    │
│  │  │  ├─ 方案B: ElevenLabs ($0.30/1K字符)      │    │
│  │  │  └─ 方案C: Fish Audio (开源，自部署)       │    │
│  │  └─ 输出: 多段音频片段                       │    │
│  │                                              │    │
│  │  Job 4: 音频合成                             │    │
│  │  ├─ FFmpeg拼接所有片段                       │    │
│  │  ├─ 添加自然停顿/过渡                        │    │
│  │  ├─ 标准化音量                               │    │
│  │  └─ 输出: 最终MP3文件                        │    │
│  └─────────────────────────────────────────────┘    │
└──────────────────┬──────────────────────────────────┘
                   │
┌──────────────────▼──────────────────────────────────┐
│              外部服务 & 基础设施                      │
│                                                      │
│  ┌──────────┐  ┌──────────┐  ┌──────────────────┐   │
│  │ Supabase  │  │ Cloudflare│  │ Stripe           │   │
│  │ • Auth    │  │ R2       │  │ • 订阅管理       │   │
│  │ • DB      │  │ • 音频存储│  │ • 支付处理       │   │
│  │ • Realtime│  │ • CDN加速 │  │ • Webhook        │   │
│  └──────────┘  └──────────┘  └──────────────────┘   │
│                                                      │
│  ┌──────────┐  ┌──────────┐  ┌──────────────────┐   │
│  │ OpenAI    │  │ Upstash   │  │ Vercel           │   │
│  │ • GPT-4o  │  │ • Redis   │  │ • 前端托管       │   │
│  │ • TTS API │  │ • 任务队列│  │ • Serverless     │   │
│  └──────────┘  └──────────┘  └──────────────────┘   │
└──────────────────────────────────────────────────────┘
```

### 数据库设计 (Supabase PostgreSQL)
```sql
-- 用户表
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  name TEXT,
  avatar_url TEXT,
  plan TEXT DEFAULT 'free',        -- free/creator/pro
  credits_used INT DEFAULT 0,      -- 本月已用额度(分钟)
  credits_limit INT DEFAULT 15,    -- 月度额度上限(分钟)
  stripe_customer_id TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 播客表
CREATE TABLE podcasts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id),
  title TEXT NOT NULL,
  source_type TEXT NOT NULL,       -- text/url/pdf
  source_content TEXT,             -- 原始输入内容
  script JSONB,                    -- AI生成的对话脚本
  audio_url TEXT,                  -- R2音频文件URL
  duration_seconds INT,            -- 音频时长
  status TEXT DEFAULT 'pending',   -- pending/scripting/synthesizing/done/failed
  language TEXT DEFAULT 'en',
  host_voice TEXT DEFAULT 'alloy', -- 主持人声音
  guest_voice TEXT DEFAULT 'nova', -- 嘉宾声音
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 用量记录
CREATE TABLE usage_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id),
  podcast_id UUID REFERENCES podcasts(id),
  action TEXT NOT NULL,            -- script_generate/tts_synthesize
  credits_used NUMERIC,            -- 消耗的额度(分钟)
  cost_usd NUMERIC,                -- 实际API成本
  created_at TIMESTAMPTZ DEFAULT NOW()
);
```

### 关键技术决策

| 决策点 | 选择 | 理由 |
|--------|------|------|
| **TTS引擎** | OpenAI TTS (MVP) | 最便宜($0.015/1K字符)，质量够用，6种声音 |
| **AI脚本** | GPT-4o | 对话生成质量最好，支持长文本 |
| **任务队列** | Upstash Redis + BullMQ | Serverless友好，免费额度够MVP |
| **音频存储** | Cloudflare R2 | 无出流量费，便宜 |
| **前端框架** | Next.js 14 + Shadcn/UI | 快速开发，SEO友好 |
| **认证** | Supabase Auth (Google OAuth) | 一键登录，零开发成本 |
| **支付** | Stripe | 海外标准，订阅制支持好 |
| **部署** | Vercel (前端) + Railway (Worker) | 前端免费，Worker按量 |

---

## 四、成本估算

### 每集播客成本（10分钟，约3000字对话）
| 项目 | 成本 |
|------|------|
| GPT-4o 脚本生成（输入2K token + 输出3K token） | ~$0.04 |
| OpenAI TTS（约15000字符，含两个角色） | ~$0.23 |
| R2存储（10MB音频） | ~$0.0002 |
| **单集总成本** | **~$0.27** |

### 月度固定成本
| 项目 | 月成本 |
|------|--------|
| Vercel Pro | $20 |
| Supabase Free Tier | $0 |
| Upstash Redis Free Tier | $0 |
| Railway (Worker) | ~$5-10 |
| 域名 | ~$1 |
| **固定成本合计** | **~$26-31/月** |

### 盈亏平衡
- 每个$9/月用户平均生成10集 → 成本$2.7 → 利润$6.3
- **5个付费用户即可覆盖固定成本**
- **50个付费用户 = $315/月利润**

---

## 五、定价策略

| 套餐 | 价格 | 内容 | 目标用户 |
|------|------|------|---------|
| **Free** | $0 | 3集/月，每集5分钟，标准声音，带水印 | 试用体验 |
| **Creator** | $9/月 | 20集/月，每集15分钟，所有声音，无水印 | 个人创作者 |
| **Pro** | $19/月 | 无限集数，每集30分钟，自定义声音，RSS分发 | 专业播客主 |
| **Lifetime** | $99一次性 | 等同Creator永久 | 早期支持者(限量100) |

---

## 六、SEO获客策略

### 核心关键词
| 关键词 | 预估搜索量 | 竞争 | 页面 |
|--------|-----------|------|------|
| text to podcast ai | 高 | 中 | 首页 |
| ai podcast generator | 高 | 中 | 首页 |
| notebooklm alternative | 高 | 低 | 对比页 |
| article to podcast | 中 | 低 | 功能页 |
| ai podcast maker free | 中 | 低 | 首页 |
| turn article into podcast | 中 | 低 | 博客 |
| pdf to podcast | 中 | 低 | 功能页 |

### 内容策略
1. **对比页**：PodCraft vs NotebookLM（截流搜索量最大的词）
2. **教程博客**：How to Turn Any Article into a Podcast in 60 Seconds
3. **用例页**：For Students / For Creators / For Business
4. **工具页**：Free AI Podcast Generator（SEO着陆页）

---

## 七、开发排期（3周）

### Week 1：基础框架 + 核心流程
| 天 | 任务 |
|----|------|
| Day 1 | 项目初始化：Next.js + Supabase + TailwindCSS + Shadcn/UI |
| Day 2 | 认证系统：Google OAuth + 用户表 |
| Day 3 | 内容输入页：文字输入 + URL抓取 |
| Day 4 | AI脚本生成：GPT-4o对话生成 + 脚本编辑器 |
| Day 5 | 脚本编辑器UI完善 + 预览功能 |

### Week 2：TTS + 音频 + 支付
| 天 | 任务 |
|----|------|
| Day 1 | TTS集成：OpenAI TTS API + 多角色合成 |
| Day 2 | 音频处理：FFmpeg拼接 + R2存储 |
| Day 3 | 任务队列：异步处理 + 状态轮询 + 进度条 |
| Day 4 | 用户Dashboard：历史记录 + 用量统计 |
| Day 5 | Stripe集成：订阅 + Webhook + 额度控制 |

### Week 3：Landing Page + 部署 + 上线
| 天 | 任务 |
|----|------|
| Day 1 | Landing Page：首页设计 + SEO优化 |
| Day 2 | PDF上传支持 + 错误处理完善 |
| Day 3 | 全流程测试 + Bug修复 |
| Day 4 | 部署上线：Vercel + Railway + 域名配置 |
| Day 5 | Product Hunt准备 + 社交媒体宣传素材 |

---

## 八、上线后推广计划

### 第一周：冷启动
1. **Product Hunt发布**（周二/周三最佳）
2. **Reddit发帖**：r/podcasting, r/SideProject, r/artificial
3. **Hacker News Show HN**
4. **Twitter/X**：录一个30秒demo视频

### 第一月：SEO + 内容
1. 发布3-5篇博客（对比文、教程文）
2. 提交到AI工具目录（There's An AI For That, Futurepedia等）
3. YouTube教程视频

### 持续：口碑增长
1. 免费版足够好用 → 自然传播
2. 用户生成的播客带品牌水印 → 免费曝光
3. Affiliate计划（推荐返佣20%）
