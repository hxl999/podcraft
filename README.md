# PodCraft 🎙️

Turn any text into a podcast in 60 seconds.

## What is PodCraft?

PodCraft is an AI-powered tool that converts text, URLs, and PDFs into natural-sounding podcast conversations. Think of it as a better NotebookLM — with customizable voices, editable scripts, and downloadable audio.

## Features (MVP)

- 📝 **Text/URL Input** — Paste text or enter a URL
- 🤖 **AI Script Generation** — GPT-4o creates natural two-person dialogue
- ✏️ **Script Editor** — Edit the AI-generated script before synthesis
- 🎤 **Multi-Voice TTS** — OpenAI TTS with 6 voice options
- 🎧 **Audio Preview & Download** — Listen online or download MP3
- 📊 **Usage Dashboard** — Track your credits and history

## Tech Stack

- **Frontend**: HTML + TailwindCSS + Alpine.js (static site)
- **Backend**: Cloudflare Workers
- **Database**: Cloudflare D1 (SQLite)
- **Storage**: Cloudflare R2 (audio files)
- **Queue**: Cloudflare Queues (async TTS processing)
- **Cache**: Cloudflare KV (sessions)
- **AI**: OpenAI GPT-4o + TTS API
- **Auth**: Google OAuth + JWT
- **Payments**: Stripe (V2)

## Project Structure

```
podcraft/
├── static-site/           # Frontend (CF Pages)
│   ├── index.html         # Landing page
│   ├── create.html        # Create podcast page
│   ├── edit.html          # Script editor
│   ├── podcast.html       # Audio player & download
│   ├── dashboard.html     # User dashboard
│   ├── pricing.html       # Pricing page
│   ├── css/
│   │   └── style.css
│   ├── js/
│   │   ├── app.js         # Shared utilities
│   │   ├── auth.js        # Google OAuth
│   │   ├── create.js      # Create page logic
│   │   ├── editor.js      # Script editor logic
│   │   ├── player.js      # Audio player logic
│   │   └── dashboard.js   # Dashboard logic
│   └── _worker.js         # CF Workers backend
│       └── index.js
├── schema.sql             # D1 database schema
├── wrangler.toml          # CF deployment config
├── PRD.md                 # Product requirements
├── MVP_PLAN.md            # Development plan
└── README.md
```

## Development

### Prerequisites
- Cloudflare account
- OpenAI API key
- Google OAuth credentials
- Node.js 18+ (for wrangler CLI)

### Deploy
```bash
npx wrangler pages deploy static-site --project-name=podcraft
```

## License

MIT
