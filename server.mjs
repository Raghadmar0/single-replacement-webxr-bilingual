// Minimal static server + Gemini TTS proxy for local testing (no build step needed).
// WebXR needs a secure context: http://localhost works on this machine;
// for Meta Quest 3 deploy with HTTPS or use `adb reverse tcp:4173 tcp:4173`
// and open http://localhost:4173 in the headset.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)));

// Load optional .env file without external dependencies; never overrides existing env vars.
try {
  const envText = readFileSync(resolve(root, '.env'), 'utf8');
  for (const rawLine of envText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = val;
  }
} catch {
  /* .env is optional */
}

const port = Number(process.env.PORT || 4173);
const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const DEFAULT_TTS_MODEL = process.env.GEMINI_TTS_MODEL || 'gemini-3.8-flash-tts';
const VOICE_BY_ROLE = {
  teacher: process.env.GEMINI_TTS_TEACHER_VOICE || 'Charon',
  narrator: process.env.GEMINI_TTS_NARRATOR_VOICE || 'Kore',
};

const ttsCache = new Map(); // key -> Buffer (WAV)
const TTS_CACHE_MAX = 200;

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
};
const ext = (name) => name.slice(name.lastIndexOf('.'));

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(body);
}

async function readJsonBody(req, maxBytes = 16384) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) throw new Error('Request body too large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function pcmToWav(pcmBuffer, sampleRate = 24000, channels = 1, bitsPerSample = 16) {
  const header = Buffer.alloc(44);
  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmBuffer.length, 40);
  return Buffer.concat([header, pcmBuffer]);
}

function styleFor(role, lang) {
  const isArabic = lang === 'ar';
  if (role === 'narrator') {
    return isArabic
      ? 'clear, calm educational narrator in Modern Standard Arabic'
      : 'clear, calm educational narrator';
  }
  return isArabic
    ? 'clear, warm, encouraging chemistry teacher in Modern Standard Arabic'
    : 'clear, warm, encouraging chemistry teacher';
}

async function synthesizeWithInteractions({ apiKey, model, text, voice, role, lang }) {
  const res = await fetch(`${GEMINI_API_BASE}/interactions`, {
    method: 'POST',
    headers: {
      'x-goog-api-key': apiKey,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model,
      input: [
        {
          type: 'user_input',
          content: [
            {
              type: 'text',
              text,
              annotations: [
                {
                  type: 'speech_metadata',
                  style: styleFor(role, lang),
                },
              ],
            },
          ],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [{ voice }],
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const err = new Error(`Gemini Interactions TTS failed (${res.status}): ${errText.slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }

  const data = await res.json();
  let b64 = data?.output_audio?.data;
  if (!b64 && Array.isArray(data?.steps)) {
    for (let i = data.steps.length - 1; i >= 0; i--) {
      const step = data.steps[i];
      if (step?.type !== 'model_output' || !Array.isArray(step.content)) continue;
      for (let j = step.content.length - 1; j >= 0; j--) {
        if (step.content[j]?.type === 'audio' && step.content[j]?.data) {
          b64 = step.content[j].data;
          break;
        }
      }
      if (b64) break;
    }
  }
  if (!b64) throw new Error('Gemini Interactions TTS returned no audio data');
  const buf = Buffer.from(b64, 'base64');
  // Interactions unary output is WAV by default; wrap only if raw PCM was returned.
  return buf.subarray(0, 4).toString('ascii') === 'RIFF' ? buf : pcmToWav(buf);
}

async function synthesizeWithGenerateContent({ apiKey, model, text, voice }) {
  const res = await fetch(`${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: {
      'x-goog-api-key': apiKey,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      contents: [{ parts: [{ text }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: voice },
          },
        },
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const err = new Error(`Gemini generateContent TTS failed (${res.status}): ${errText.slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }

  const data = await res.json();
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const audioPart = parts.find((p) => p?.inlineData?.data);
  if (!audioPart) throw new Error('Gemini generateContent TTS returned no audio data');

  const buf = Buffer.from(audioPart.inlineData.data, 'base64');
  const mime = String(audioPart.inlineData.mimeType || '').toLowerCase();
  if (mime.includes('wav') || buf.subarray(0, 4).toString('ascii') === 'RIFF') return buf;

  const rateMatch = mime.match(/rate=(\d+)/);
  const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
  return pcmToWav(buf, sampleRate, 1, 16);
}

async function generateGeminiSpeech({ text, lang, role }) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const err = new Error('GEMINI_API_KEY is not configured');
    err.status = 503;
    err.code = 'not_configured';
    throw err;
  }

  const model = process.env.GEMINI_TTS_MODEL || DEFAULT_TTS_MODEL;
  // One narration voice for the whole experiment (Charon by default), whatever the role.
  const voice = VOICE_BY_ROLE.teacher;
  const cacheKey = `${model}:${voice}:${lang}:${text}`;

  if (ttsCache.has(cacheKey)) {
    return { wav: ttsCache.get(cacheKey), voice, model, cached: true };
  }

  const useInteractions = model.startsWith('gemini-3.8-');
  const wav = useInteractions
    ? await synthesizeWithInteractions({ apiKey, model, text, voice, role, lang })
    : await synthesizeWithGenerateContent({ apiKey, model, text, voice });

  if (ttsCache.size >= TTS_CACHE_MAX) {
    const firstKey = ttsCache.keys().next().value;
    ttsCache.delete(firstKey);
  }
  ttsCache.set(cacheKey, wav);
  return { wav, voice, model, cached: false };
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    if (req.method === 'GET' && url.pathname === '/api/tts/status') {
      return sendJson(res, 200, {
        available: Boolean(process.env.GEMINI_API_KEY),
        model: process.env.GEMINI_TTS_MODEL || DEFAULT_TTS_MODEL,
        voices: VOICE_BY_ROLE,
      });
    }

    if (req.method === 'POST' && url.pathname === '/api/tts') {
      let body;
      try {
        body = await readJsonBody(req);
      } catch {
        return sendJson(res, 400, { error: 'Invalid JSON request body' });
      }
      const text = typeof body?.text === 'string' ? body.text.trim() : '';
      const lang = body?.lang === 'ar' ? 'ar' : 'en';
      const role = body?.role === 'narrator' ? 'narrator' : 'teacher';
      if (!text || text.length > 2000) {
        return sendJson(res, 400, { error: 'text must be a non-empty string up to 2000 characters' });
      }

      try {
        const { wav, voice, model, cached } = await generateGeminiSpeech({ text, lang, role });
        res.writeHead(200, {
          'content-type': 'audio/wav',
          'content-length': wav.length,
          'cache-control': 'public, max-age=3600',
          'x-content-type-options': 'nosniff',
          'x-tts-provider': 'gemini',
          'x-tts-voice': voice,
          'x-tts-model': model,
          'x-tts-cache': cached ? 'hit' : 'miss',
        });
        return res.end(wav);
      } catch (err) {
        // 503 only means "no API key here". An upstream Gemini error (429, 500, 503 overloaded)
        // is reported as 502 so the client retries instead of giving up on Gemini for good.
        if (err.code === 'not_configured') return sendJson(res, 503, { error: err.message, code: 'not_configured' });
        return sendJson(res, 502, { error: err.message, upstreamStatus: err.status || null });
      }
    }

    const path = resolve(root, `.${decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)}`);
    if (path !== root && !path.startsWith(root + sep)) throw new Error('invalid path');
    const data = await readFile(path);
    res.writeHead(200, {
      'content-type': types[ext(path)] || 'application/octet-stream',
      'cache-control': 'no-cache',
      'x-content-type-options': 'nosniff',
    });
    res.end(data);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }
}).listen(port, '0.0.0.0', () => console.log(`Lab ready on http://localhost:${port}`));
