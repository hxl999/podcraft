// PodCraft Worker - API Backend
// Cloudflare Workers entry point

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;

    // CORS headers
    const corsHeaders = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    };

    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders });
    }

    try {
      // API routing
      if (path === '/api/test') {
        return jsonResponse({ status: 'ok', message: 'PodCraft API is running' }, corsHeaders);
      }

      if (path === '/api/auth/google') {
        return handleGoogleAuth(env, url);
      }

      if (path === '/api/auth/callback') {
        return handleGoogleCallback(request, env, url);
      }

      if (path === '/api/auth/me') {
        return handleAuthMe(request, env, corsHeaders);
      }

      if (path === '/api/podcast/create' && request.method === 'POST') {
        return handlePodcastCreate(request, env, corsHeaders);
      }

      if (path === '/api/podcast/list') {
        return handlePodcastList(request, env, corsHeaders);
      }

      if (path.match(/^\/api\/podcast\/[\w-]+$/)) {
        const id = path.split('/').pop();
        return handlePodcastGet(request, env, id, corsHeaders);
      }

      if (path.match(/^\/api\/podcast\/[\w-]+\/status$/)) {
        const id = path.split('/')[3];
        return handlePodcastStatus(request, env, id, corsHeaders);
      }

      if (path === '/api/script/generate' && request.method === 'POST') {
        return handleScriptGenerate(request, env, corsHeaders);
      }

      if (path.match(/^\/api\/script\/[\w-]+$/) && request.method === 'PUT') {
        const podcastId = path.split('/').pop();
        return handleScriptUpdate(request, env, podcastId, corsHeaders);
      }

      if (path === '/api/audio/generate' && request.method === 'POST') {
        return handleAudioGenerate(request, env, corsHeaders);
      }

      if (path === '/api/user/usage') {
        return handleUserUsage(request, env, corsHeaders);
      }

      // Not found
      return jsonResponse({ error: 'Not found' }, corsHeaders, 404);

    } catch (err) {
      console.error('Worker error:', err);
      return jsonResponse({ error: 'Internal server error', detail: err.message }, corsHeaders, 500);
    }
  }
};

// --- Helpers ---

function jsonResponse(data, corsHeaders = {}, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders },
  });
}

function generateUUID() {
  return crypto.randomUUID();
}

// --- Auth ---

function handleGoogleAuth(env, url) {
  const clientId = env.GOOGLE_CLIENT_ID;
  const redirectUri = `${env.SITE_URL || url.origin}/api/auth/callback`;
  const scope = 'openid email profile';
  const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${clientId}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=${encodeURIComponent(scope)}&access_type=offline`;
  return Response.redirect(authUrl, 302);
}

async function handleGoogleCallback(request, env, url) {
  const code = url.searchParams.get('code');
  if (!code) return jsonResponse({ error: 'Missing code' }, {}, 400);

  const redirectUri = `${env.SITE_URL || url.origin}/api/auth/callback`;

  // Exchange code for tokens
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
  });
  const tokens = await tokenRes.json();

  if (!tokens.access_token) {
    return jsonResponse({ error: 'Failed to get token', detail: tokens }, {}, 400);
  }

  // Get user info
  const userRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  const googleUser = await userRes.json();

  // Upsert user in D1
  const userId = generateUUID();
  const existing = await env.DB.prepare('SELECT * FROM users WHERE google_id = ?').bind(googleUser.id).first();

  let user;
  if (existing) {
    user = existing;
    await env.DB.prepare('UPDATE users SET name = ?, avatar_url = ?, updated_at = datetime("now") WHERE id = ?')
      .bind(googleUser.name, googleUser.picture, existing.id).run();
  } else {
    user = { id: userId, email: googleUser.email, name: googleUser.name, avatar_url: googleUser.picture, google_id: googleUser.id, plan: 'free', credits_used: 0, credits_limit: 15 };
    await env.DB.prepare('INSERT INTO users (id, email, name, avatar_url, google_id) VALUES (?, ?, ?, ?, ?)')
      .bind(userId, googleUser.email, googleUser.name, googleUser.picture, googleUser.id).run();
  }

  // Create JWT
  const jwt = await createJWT({ sub: user.id, email: user.email, name: user.name }, env.JWT_SECRET);

  // Redirect to frontend with token
  const redirectUrl = `${env.SITE_URL || url.origin}/dashboard.html?token=${jwt}&user=${encodeURIComponent(JSON.stringify({ id: user.id, email: user.email, name: user.name, avatar_url: user.avatar_url || googleUser.picture, plan: user.plan }))}`;
  return Response.redirect(redirectUrl, 302);
}

async function handleAuthMe(request, env, corsHeaders) {
  const user = await authenticateRequest(request, env);
  if (!user) return jsonResponse({ error: 'Unauthorized' }, corsHeaders, 401);
  return jsonResponse({ user }, corsHeaders);
}

// --- Podcast CRUD ---

async function handlePodcastCreate(request, env, corsHeaders) {
  const user = await authenticateRequest(request, env);
  if (!user) return jsonResponse({ error: 'Unauthorized' }, corsHeaders, 401);

  const body = await request.json();
  const id = generateUUID();

  await env.DB.prepare(
    'INSERT INTO podcasts (id, user_id, title, source_type, source_url, source_content, language, host_voice, guest_voice, style, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(id, user.id, body.title || 'Untitled Podcast', body.source_type, body.source_url || null, body.source_content || null, body.language || 'en', body.host_voice || 'alloy', body.guest_voice || 'nova', body.style || 'casual', 'draft').run();

  return jsonResponse({ id, status: 'draft' }, corsHeaders);
}

async function handlePodcastList(request, env, corsHeaders) {
  const user = await authenticateRequest(request, env);
  if (!user) return jsonResponse({ error: 'Unauthorized' }, corsHeaders, 401);

  const result = await env.DB.prepare(
    'SELECT id, title, status, duration_seconds, audio_url, created_at FROM podcasts WHERE user_id = ? ORDER BY created_at DESC LIMIT 50'
  ).bind(user.id).all();

  return jsonResponse({ podcasts: result.results }, corsHeaders);
}

async function handlePodcastGet(request, env, id, corsHeaders) {
  const user = await authenticateRequest(request, env);
  if (!user) return jsonResponse({ error: 'Unauthorized' }, corsHeaders, 401);

  const podcast = await env.DB.prepare('SELECT * FROM podcasts WHERE id = ? AND user_id = ?').bind(id, user.id).first();
  if (!podcast) return jsonResponse({ error: 'Not found' }, corsHeaders, 404);

  return jsonResponse({ podcast }, corsHeaders);
}

async function handlePodcastStatus(request, env, id, corsHeaders) {
  const user = await authenticateRequest(request, env);
  if (!user) return jsonResponse({ error: 'Unauthorized' }, corsHeaders, 401);

  const podcast = await env.DB.prepare('SELECT id, status, progress, error_message, audio_url, duration_seconds FROM podcasts WHERE id = ? AND user_id = ?').bind(id, user.id).first();
  if (!podcast) return jsonResponse({ error: 'Not found' }, corsHeaders, 404);

  return jsonResponse(podcast, corsHeaders);
}

// --- Script ---

async function handleScriptGenerate(request, env, corsHeaders) {
  const user = await authenticateRequest(request, env);
  if (!user) return jsonResponse({ error: 'Unauthorized' }, corsHeaders, 401);

  const body = await request.json();
  const podcastId = body.podcast_id;

  const podcast = await env.DB.prepare('SELECT * FROM podcasts WHERE id = ? AND user_id = ?').bind(podcastId, user.id).first();
  if (!podcast) return jsonResponse({ error: 'Podcast not found' }, corsHeaders, 404);

  // Update status
  await env.DB.prepare('UPDATE podcasts SET status = "scripting", progress = 10 WHERE id = ?').bind(podcastId).run();

  // Extract content
  let content = podcast.source_content || '';
  if (podcast.source_type === 'url' && podcast.source_url) {
    try {
      const res = await fetch(podcast.source_url);
      const html = await res.text();
      content = extractTextFromHTML(html);
    } catch (e) {
      content = `Failed to fetch URL: ${e.message}`;
    }
  }

  // Truncate to ~6000 chars for GPT context
  if (content.length > 6000) content = content.substring(0, 6000) + '...';

  // Generate script with GPT-4o
  const prompt = buildScriptPrompt(content, podcast.language, podcast.style);

  const aiRes = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${env.OPENAI_API_KEY}`,
    },
    body: JSON.stringify({
      model: 'gpt-4o',
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.8,
      max_tokens: 4000,
    }),
  });

  const aiData = await aiRes.json();
  const scriptText = aiData.choices?.[0]?.message?.content || '[]';

  // Parse script JSON
  let script;
  try {
    const jsonMatch = scriptText.match(/\[[\s\S]*\]/);
    script = jsonMatch ? JSON.parse(jsonMatch[0]) : [];
  } catch (e) {
    script = [{ role: 'host', text: scriptText }];
  }

  // Save script
  await env.DB.prepare('UPDATE podcasts SET script = ?, source_content = ?, status = "script_ready", progress = 30 WHERE id = ?')
    .bind(JSON.stringify(script), content, podcastId).run();

  return jsonResponse({ podcast_id: podcastId, script, status: 'script_ready' }, corsHeaders);
}

async function handleScriptUpdate(request, env, podcastId, corsHeaders) {
  const user = await authenticateRequest(request, env);
  if (!user) return jsonResponse({ error: 'Unauthorized' }, corsHeaders, 401);

  const body = await request.json();
  await env.DB.prepare('UPDATE podcasts SET script = ?, script_edited = 1, updated_at = datetime("now") WHERE id = ? AND user_id = ?')
    .bind(JSON.stringify(body.script), podcastId, user.id).run();

  return jsonResponse({ ok: true }, corsHeaders);
}

// --- Audio ---

async function handleAudioGenerate(request, env, corsHeaders) {
  const user = await authenticateRequest(request, env);
  if (!user) return jsonResponse({ error: 'Unauthorized' }, corsHeaders, 401);

  const body = await request.json();
  const podcastId = body.podcast_id;

  const podcast = await env.DB.prepare('SELECT * FROM podcasts WHERE id = ? AND user_id = ?').bind(podcastId, user.id).first();
  if (!podcast) return jsonResponse({ error: 'Podcast not found' }, corsHeaders, 404);
  if (!podcast.script) return jsonResponse({ error: 'No script generated yet' }, corsHeaders, 400);

  // Check credits
  const userRecord = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(user.id).first();
  if (userRecord.credits_used >= userRecord.credits_limit) {
    return jsonResponse({ error: 'Credit limit reached. Upgrade your plan.' }, corsHeaders, 403);
  }

  // Update status
  await env.DB.prepare('UPDATE podcasts SET status = "synthesizing", progress = 40 WHERE id = ?').bind(podcastId).run();

  const script = JSON.parse(podcast.script);
  const audioChunks = [];
  let totalChars = 0;

  // Generate TTS for each line
  for (let i = 0; i < script.length; i++) {
    const line = script[i];
    const voice = line.role === 'host' ? podcast.host_voice : podcast.guest_voice;

    const ttsRes = await fetch('https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify({
        model: 'tts-1',
        input: line.text,
        voice: voice,
        response_format: 'mp3',
      }),
    });

    const audioBuffer = await ttsRes.arrayBuffer();
    audioChunks.push(new Uint8Array(audioBuffer));
    totalChars += line.text.length;

    // Update progress
    const progress = 40 + Math.floor((i / script.length) * 50);
    await env.DB.prepare('UPDATE podcasts SET progress = ? WHERE id = ?').bind(progress, podcastId).run();
  }

  // Simple concatenation of MP3 chunks
  const totalSize = audioChunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const merged = new Uint8Array(totalSize);
  let offset = 0;
  for (const chunk of audioChunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }

  // Upload to R2
  const audioKey = `podcasts/${user.id}/${podcastId}.mp3`;
  await env.AUDIO_BUCKET.put(audioKey, merged, {
    httpMetadata: { contentType: 'audio/mpeg' },
  });

  // Estimate duration (~150 chars per minute of speech)
  const estimatedDuration = Math.ceil(totalChars / 150) * 60;

  // Calculate credits used (in minutes)
  const creditsUsed = Math.ceil(estimatedDuration / 60);

  // Update podcast record
  const audioUrl = `/audio/${audioKey}`;
  await env.DB.prepare('UPDATE podcasts SET audio_key = ?, audio_url = ?, audio_size = ?, duration_seconds = ?, status = "done", progress = 100 WHERE id = ?')
    .bind(audioKey, audioUrl, totalSize, estimatedDuration, podcastId).run();

  // Update user credits
  await env.DB.prepare('UPDATE users SET credits_used = credits_used + ? WHERE id = ?')
    .bind(creditsUsed, user.id).run();

  // Log usage
  await env.DB.prepare('INSERT INTO usage_logs (id, user_id, podcast_id, action, credits_used, api_cost) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(generateUUID(), user.id, podcastId, 'tts_synthesize', creditsUsed, totalChars * 0.000015).run();

  return jsonResponse({ podcast_id: podcastId, status: 'done', audio_url: audioUrl, duration_seconds: estimatedDuration }, corsHeaders);
}

// --- User ---

async function handleUserUsage(request, env, corsHeaders) {
  const user = await authenticateRequest(request, env);
  if (!user) return jsonResponse({ error: 'Unauthorized' }, corsHeaders, 401);

  const userRecord = await env.DB.prepare('SELECT plan, credits_used, credits_limit FROM users WHERE id = ?').bind(user.id).first();
  const podcastCount = await env.DB.prepare('SELECT COUNT(*) as count FROM podcasts WHERE user_id = ?').bind(user.id).first();

  return jsonResponse({
    plan: userRecord.plan,
    credits_used: userRecord.credits_used,
    credits_limit: userRecord.credits_limit,
    podcast_count: podcastCount.count,
  }, corsHeaders);
}

// --- JWT Helpers ---

async function createJWT(payload, secret) {
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = btoa(JSON.stringify({ ...payload, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 86400 * 30 }));
  const data = `${header}.${body}`;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data));
  return `${data}.${btoa(String.fromCharCode(...new Uint8Array(sig)))}`;
}

async function verifyJWT(token, secret) {
  try {
    const [header, body, sig] = token.split('.');
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    const valid = await crypto.subtle.verify('HMAC', key, Uint8Array.from(atob(sig), c => c.charCodeAt(0)), new TextEncoder().encode(`${header}.${body}`));
    if (!valid) return null;
    const payload = JSON.parse(atob(body));
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch { return null; }
}

async function authenticateRequest(request, env) {
  const auth = request.headers.get('Authorization');
  if (!auth?.startsWith('Bearer ')) return null;
  const token = auth.slice(7);
  const payload = await verifyJWT(token, env.JWT_SECRET);
  if (!payload) return null;
  return { id: payload.sub, email: payload.email, name: payload.name };
}

// --- Content Extraction ---

function extractTextFromHTML(html) {
  // Simple HTML to text extraction
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<nav[\s\S]*?<\/nav>/gi, '')
    .replace(/<footer[\s\S]*?<\/footer>/gi, '')
    .replace(/<header[\s\S]*?<\/header>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

// --- Prompt Builder ---

function buildScriptPrompt(content, language = 'en', style = 'casual') {
  const styleGuide = {
    casual: 'like two friends chatting over coffee. Use informal language, humor, and personal reactions.',
    professional: 'like an NPR interview. Polished but warm, with thoughtful questions and clear explanations.',
    educational: 'like a university lecture discussion. Clear, structured, with examples and analogies.',
  };

  return `You are a podcast script writer. Convert the following content into a natural, engaging two-person podcast conversation.

ROLES:
- Host: Curious, asks good questions, guides the conversation
- Guest: Knowledgeable, explains concepts clearly, shares insights

STYLE: ${styleGuide[style] || styleGuide.casual}

RULES:
1. Make it sound like a REAL conversation, not a script being read
2. Include natural elements: "hmm", "right", "exactly", "you know what"
3. Host should ask follow-up questions the audience would want to know
4. Guest should use analogies and examples to explain complex ideas
5. Keep each speaking turn to 2-4 sentences
6. Total: about 15-20 exchanges (roughly 5-8 minutes when spoken)
7. Start with a brief engaging intro. End with a clear takeaway.
8. Language: ${language === 'zh' ? 'Chinese (Mandarin)' : 'English'}

OUTPUT: Return ONLY a JSON array, no other text:
[{"role":"host","text":"..."},{"role":"guest","text":"..."},...]

CONTENT TO CONVERT:
${content}`;
}
