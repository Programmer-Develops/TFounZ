import crypto from 'crypto';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import env from '../config/env.js';
import { AppError } from '../middleware/errorMiddleware.js';

const RVC_VOICE_IDS = new Set([
  'shinchan',
  'doraemon',
  'ben_10',
  'pikachu',
  'ash_ketchum',
  'spiderman',
  'gojo',
  'sukuna',
  'goku',
  'vegeta',
  'naruto',
  'itachi',
  'luffy',
  'zoro',
  'tanjiro',
  'levi',
  'anya',
  'sonic',
  'spongebob',
  'mickey',
  'patrick',
  'peter_griffin',
  'anime_idol',
  'joker',
]);

const HIGH_REGISTER_RVC_IDS = new Set([
  'shinchan',
  'doraemon',
  'pikachu',
  'anya',
  'anime_idol',
  'mickey',
]);

const RVC_DEFAULT_PITCH = {
  shinchan: 2,
  doraemon: 2,
  ben_10: 2,
  pikachu: 4,
  ash_ketchum: 3,
  spiderman: 1,
  gojo: 0,
  sukuna: -2,
  goku: 2,
  vegeta: 0,
  naruto: 4,
  itachi: -1,
  luffy: 4,
  zoro: -1,
  tanjiro: 2,
  levi: -1,
  anya: 4,
  sonic: 3,
  spongebob: 6,
  mickey: 4,
  patrick: -3,
  peter_griffin: 0,
  anime_idol: 4,
  joker: 2,
};

// Mirrors SounZ-AI's BUILTIN_HUMAN_VOICES for fast, zero-buzz character synthesis
const HUMAN_NEURAL_VOICES = {
  romantic_hero: { voice: 'hi-IN-MadhurNeural', rate: '-5%', pitch: '-4Hz' },
  bollywood_baritone: { voice: 'en-IN-PrabhatNeural', rate: '-12%', pitch: '-18Hz' },
  south_mass_hero: { voice: 'te-IN-MohanNeural', rate: '-8%', pitch: '-14Hz' },
  krrish_superhero: { voice: 'ur-IN-SalmanNeural', rate: '-2%', pitch: '-6Hz' },
  bollywood_diva: { voice: 'en-IN-NeerjaExpressiveNeural', rate: '+5%', pitch: '+6Hz' },
  desi_gamer: { voice: 'hi-IN-MadhurNeural', rate: '+14%', pitch: '+8Hz' },
  cricket_captain: { voice: 'en-IN-PrabhatNeural', rate: '+7%', pitch: '-3Hz' },
  tony_stark_hero: { voice: 'en-US-AndrewNeural', rate: '+6%', pitch: '-5Hz' },
  hype_youtuber: { voice: 'en-US-RogerNeural', rate: '+14%', pitch: '+6Hz' },
  kpop_idol_vocal: { voice: 'en-US-BrianNeural', rate: '+2%', pitch: '+5Hz' },
  cute_kid: { voice: 'hi-IN-SwaraNeural', rate: '+8%', pitch: '+22Hz' },
  storyteller_female: { voice: 'en-IN-NeerjaNeural', rate: '-3%', pitch: '+2Hz' },
  movie_narrator: { voice: 'en-US-ChristopherNeural', rate: '-10%', pitch: '-15Hz' },
  british_detective: { voice: 'en-GB-RyanNeural', rate: '-5%', pitch: '-8Hz' },
};

const VALID_DSP_PRESETS = new Set(['chipmunk', 'deep', 'robot', 'reverb', 'radio']);

const FALLBACK_VOICES = {
  cartoon_anime_rvc: [
    { id: 'shinchan', label: 'Shinchan (Cartoon)', category: 'cartoon' },
    { id: 'doraemon', label: 'Doraemon (Cartoon)', category: 'cartoon' },
    { id: 'gojo', label: 'Gojo Satoru (JJK)', category: 'anime' },
    { id: 'goku', label: 'Goku (Dragon Ball Z)', category: 'anime' },
    { id: 'naruto', label: 'Naruto Uzumaki (Anime)', category: 'anime' },
    { id: 'sukuna', label: 'Sukuna (JJK)', category: 'anime' },
    { id: 'luffy', label: 'Luffy (One Piece)', category: 'anime' },
    { id: 'spongebob', label: 'SpongeBob (Cartoon)', category: 'cartoon' },
  ],
  human_actor_zero_shot: [
    { id: 'romantic_hero', label: 'SRK / King Romance Style', category: 'human' },
    { id: 'bollywood_baritone', label: 'Amitabh / Megastar Baritone', category: 'human' },
    { id: 'desi_gamer', label: 'Desi Gamer (Techno / Carry Vibe)', category: 'human' },
    { id: 'cricket_captain', label: 'Cricket Captain (Virat / Mahi Vibe)', category: 'human' },
    { id: 'bollywood_diva', label: 'Alia / Gen-Z Actress', category: 'human' },
    { id: 'tony_stark_hero', label: 'Iron Hero (Tony Stark Style)', category: 'human' },
    { id: 'storyteller_female', label: 'Expressive Female Lead', category: 'human' },
    { id: 'movie_narrator', label: 'Epic Trailer Narrator', category: 'human' },
  ],
  classic_dsp_presets: [
    { id: 'chipmunk', label: 'Chipmunk (+7 st)' },
    { id: 'deep', label: 'Deep Giant (-5 st)' },
    { id: 'robot', label: 'Robot Ring-Mod' },
    { id: 'reverb', label: 'Cavern Reverb' },
    { id: 'radio', label: 'Vintage Radio' },
  ],
  dsp_presets: [
    { id: 'chipmunk', label: 'Chipmunk (+7 st)' },
    { id: 'deep', label: 'Deep Giant (-5 st)' },
    { id: 'robot', label: 'Robot Ring-Mod' },
    { id: 'reverb', label: 'Cavern Reverb' },
    { id: 'radio', label: 'Vintage Radio' },
  ],
};

// Short-lived cache for voices catalog (5 min) and neural TTS buffers (10 min, max 40 entries)
let cachedVoices = null;
let cachedVoicesAt = 0;
let cachedRvcIds = new Set(RVC_VOICE_IDS);
const localAudioCache = new Map();
const LOCAL_AUDIO_TTL_MS = 10 * 60 * 1000;
const LOCAL_AUDIO_MAX = 40;

function normalizeVoiceKey(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function storeLocalAudio(buffer) {
  const now = Date.now();
  for (const [key, entry] of localAudioCache.entries()) {
    if (now - entry.createdAt > LOCAL_AUDIO_TTL_MS) {
      localAudioCache.delete(key);
    }
  }
  while (localAudioCache.size >= LOCAL_AUDIO_MAX) {
    const oldestKey = localAudioCache.keys().next().value;
    localAudioCache.delete(oldestKey);
  }
  const filename = `sounz_neural_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.mp3`;
  localAudioCache.set(filename, { buffer, createdAt: now });
  return filename;
}

export function getLocalAudioBuffer(filename) {
  const entry = localAudioCache.get(filename);
  if (!entry) return null;
  if (Date.now() - entry.createdAt > LOCAL_AUDIO_TTL_MS) {
    localAudioCache.delete(filename);
    return null;
  }
  return entry.buffer;
}

async function synthesizeEdgeMp3Buffer(text, { voice = 'en-US-AndrewNeural', rate = '+0%', pitch = '+0Hz' } = {}) {
  const tts = new MsEdgeTTS();
  await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
  const { audioStream } = tts.toStream(text, { rate, pitch });
  const chunks = [];
  for await (const chunk of audioStream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const mp3 = Buffer.concat(chunks);
  if (mp3.length < 200) {
    throw new AppError('Neural TTS returned empty audio stream', 502);
  }
  return mp3;
}

export function isRvcVoice(voiceId) {
  const key = normalizeVoiceKey(voiceId);
  return cachedRvcIds.has(key) || RVC_VOICE_IDS.has(key);
}

export async function checkHealth() {
  try {
    const res = await fetch(`${env.sounzAiUrl}/api/v1/health`, {
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) {
      return { online: false, status: res.status, url: env.sounzAiUrl };
    }
    const payload = await res.json();
    return {
      online: true,
      url: env.sounzAiUrl,
      details: payload?.data || payload,
    };
  } catch (err) {
    return {
      online: false,
      url: env.sounzAiUrl,
      error: err?.name === 'TimeoutError' ? 'Space waking up / timed out' : err.message,
    };
  }
}

export async function getVoices({ forceRefresh = false } = {}) {
  if (!forceRefresh && cachedVoices && Date.now() - cachedVoicesAt < 5 * 60 * 1000) {
    return cachedVoices;
  }

  try {
    const res = await fetch(`${env.sounzAiUrl}/api/v1/voices`, {
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      return { ...FALLBACK_VOICES, fallback: true };
    }
    const payload = await res.json();
    const data = payload?.data || FALLBACK_VOICES;
    const normalized = {
      ...data,
      dsp_presets: data.dsp_presets || data.classic_dsp_presets || FALLBACK_VOICES.dsp_presets,
      classic_dsp_presets:
        data.classic_dsp_presets || data.dsp_presets || FALLBACK_VOICES.classic_dsp_presets,
      fallback: false,
    };

    const nextRvc = new Set(RVC_VOICE_IDS);
    for (const v of normalized.cartoon_anime_rvc || []) {
      if (v?.id) nextRvc.add(normalizeVoiceKey(v.id));
    }
    cachedRvcIds = nextRvc;
    cachedVoices = normalized;
    cachedVoicesAt = Date.now();
    return normalized;
  } catch {
    return { ...FALLBACK_VOICES, fallback: true };
  }
}

export async function uploadAudio(buffer, filename = 'recording.wav', mimetype = 'audio/wav') {
  const form = new FormData();
  const blob = new Blob([buffer], { type: mimetype || 'audio/wav' });
  form.append('file', blob, filename);

  let res;
  try {
    res = await fetch(`${env.sounzAiUrl}/api/v1/upload/audio`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(60000),
    });
  } catch (err) {
    throw new AppError(
      `SounZ AI upload unreachable (${err.message}). If the Hugging Face Space was sleeping, wait 30s and retry.`,
      502
    );
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new AppError(
      data?.detail || data?.message || `SounZ AI upload failed (${res.status})`,
      res.status >= 400 && res.status < 500 ? 400 : 502
    );
  }

  const audioId =
    data?.data?.metadata?.audio_id || data?.data?.audio_id || data?.audio_id;
  if (!audioId) {
    throw new AppError('SounZ AI did not return an audio_id after upload', 502);
  }

  return { audioId, metadata: data?.data?.metadata || data?.data || {} };
}

export async function processInstruction(audioId, instruction) {
  let res;
  try {
    res = await fetch(`${env.sounzAiUrl}/api/v1/process/instruction`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audio_id: audioId, instruction }),
      signal: AbortSignal.timeout(240000),
    });
  } catch (err) {
    throw new AppError(
      `SounZ AI processing timed out or unreachable (${err.message})`,
      504
    );
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.status === 'error') {
    throw new AppError(
      data?.detail || data?.message || `SounZ AI processing failed (${res.status})`,
      502
    );
  }

  return {
    outputFilename: data.output_filename,
    operations: data.operations || [],
    remoteDownloadUrl: data.download_url,
  };
}

export async function processOperations(audioId, operations, outputFormat = 'mp3', timeoutMs = 150000) {
  let res;
  try {
    res = await fetch(`${env.sounzAiUrl}/api/v1/process/operations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        audio_id: audioId,
        output_format: outputFormat,
        operations,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw new AppError(`SounZ AI operations timed out (${err.message})`, 504);
  }

  const data = await res.json().catch(() => ({}));
  const outputFilename = data?.data?.output_filename || data?.output_filename;
  if (!res.ok || data?.status === 'error' || !outputFilename) {
    throw new AppError(
      data?.detail || data?.message || `SounZ AI operations failed (${res.status})`,
      502
    );
  }

  return {
    outputFilename,
    operations: data?.data?.operations || operations,
    remoteDownloadUrl: data?.data?.download_url || data?.download_url,
  };
}

/**
 * Deterministic voice conversion for recorded mic/audio clips (used by LiveVoiceDubPanel & Studio Lab).
 * Runs: denoise (prevents amplifying mic hum into buzz) -> exact voice_convert (RVC or Zero-Shot) -> safe positive-headroom normalize.
 */
export async function convertAudioVoice(audioId, voiceId, { denoise = true } = {}) {
  const key = normalizeVoiceKey(voiceId);
  if (!key) {
    throw new AppError('A valid SounZ AI voiceId is required for voice conversion', 400);
  }

  const rvc = isRvcVoice(key);
  const operations = [];
  if (denoise) {
    operations.push({
      operation_type: 'denoise',
      parameters: { prop_decrease: 0.75 },
    });
  }
  operations.push({
    operation_type: 'voice_convert',
    parameters: {
      target_voice: key,
      engine: rvc ? 'rvc' : 'zero_shot',
    },
  });
  operations.push({
    operation_type: 'normalize',
    parameters: { headroom: 1.0 },
  });

  return processOperations(audioId, operations, 'mp3', 180000);
}

/**
 * Live AI Talk Show character speech synthesis via SounZ AI.
 *
 * Root-cause fixes:
 * 1. Passes the exact selected character `voiceId` (actor/human OR anime/cartoon RVC) instead of ignoring it.
 * 2. Uses SounZ AI's native `/api/v1/tts/character` endpoint when deployed (zero silent seed, zero 70s XTTS stall).
 * 3. Backwards-compatible fallback (if hosted HF Space hasn't added `/tts/character` yet):
 *    - Generates clean neural base speech via Edge TTS (~0.6s) — NEVER uploads 0.1s silence into XTTS!
 *    - For Anime/Cartoon RVC voices (gojo, shinchan, goku, etc.): uploads clean speech & runs SounZ AI `voice_convert (rvc)`!
 *    - For Built-in Human/Actor voices: uses the exact character-tuned neural voice directly (~0.7s, zero buzz),
 *      routing through SounZ AI DSP/Zero-Shot when custom voices or DSP presets are requested.
 * 4. Never injects SounZ AI's synthetic white-noise SFX (`applause`/`laughter`/`beep`) into dialogue audio.
 */
export async function synthesizeSpeechWithSounz({
  text,
  voiceId = 'romantic_hero',
  dspVoicePreset = '',
}) {
  const cleanText = String(text || '').trim().slice(0, 500);
  if (!cleanText) {
    throw new AppError('Text is required for SounZ AI speech synthesis', 400);
  }

  const voiceKey = normalizeVoiceKey(voiceId || 'romantic_hero') || 'romantic_hero';
  const cleanDsp = VALID_DSP_PRESETS.has(String(dspVoicePreset || '').trim().toLowerCase())
    ? String(dspVoicePreset).trim().toLowerCase()
    : '';

  // Tier 1: Direct SounZ AI `/api/v1/tts/character` endpoint (fastest & single round-trip once Space is updated)
  try {
    const res = await fetch(`${env.sounzAiUrl}/api/v1/tts/character`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(95000),
      body: JSON.stringify({
        text: cleanText,
        voice_id: voiceKey,
        dsp_preset: cleanDsp,
        output_format: 'mp3',
      }),
    });

    if (res.ok) {
      const payload = await res.json().catch(() => ({}));
      const outputFilename = payload?.data?.output_filename || payload?.output_filename;
      if (outputFilename) {
        return {
          audioId: payload?.data?.audio_id || '',
          voiceId: voiceKey,
          engineUsed: payload?.data?.engine_used || `sounz:${voiceKey}`,
          outputFilename,
          proxyDownloadUrl: `/api/studio/sounz/download/${encodeURIComponent(outputFilename)}`,
        };
      }
    } else if (res.status !== 404 && res.status !== 405) {
      const errData = await res.json().catch(() => ({}));
      throw new AppError(
        errData?.detail || errData?.message || `SounZ AI character TTS failed (${res.status})`,
        502
      );
    }
  } catch (err) {
    // Only fall through to compatibility bridge if endpoint is missing (404) or Space not yet updated
    if (err instanceof AppError) {
      throw err;
    }
  }

  // Tier 2: Backwards-compatible bridge against existing SounZ AI Space (NO silent seed, NO XTTS freeze!)
  const rvc = isRvcVoice(voiceKey);

  // 2A. Cartoon / Anime RVC character -> crisp neural speech + real SounZ AI RVC conversion
  if (rvc) {
    const baseVoice = HIGH_REGISTER_RVC_IDS.has(voiceKey)
      ? 'en-US-AriaNeural'
      : 'en-US-AndrewNeural';
    const baseMp3 = await synthesizeEdgeMp3Buffer(cleanText, { voice: baseVoice });
    const { audioId } = await uploadAudio(baseMp3, `tts_base_${voiceKey}.mp3`, 'audio/mpeg');

    const ops = [
      {
        operation_type: 'voice_convert',
        parameters: {
          target_voice: voiceKey,
          engine: 'rvc',
          pitch_shift: RVC_DEFAULT_PITCH[voiceKey] ?? 0,
        },
      },
    ];
    if (cleanDsp) {
      ops.push({
        operation_type: 'voice_changer',
        parameters: { preset: cleanDsp },
      });
    }
    ops.push({
      operation_type: 'normalize',
      parameters: { headroom: 1.0 },
    });

    const processed = await processOperations(audioId, ops, 'mp3', 120000);
    return {
      audioId,
      voiceId: voiceKey,
      engineUsed: `sounz_rvc:${voiceKey}`,
      outputFilename: processed.outputFilename,
      proxyDownloadUrl: `/api/studio/sounz/download/${encodeURIComponent(processed.outputFilename)}`,
    };
  }

  // 2B. Built-in Human / Actor voice -> exact character-tuned Microsoft Neural speech (~0.7s, crystal clear)
  const humanProfile = HUMAN_NEURAL_VOICES[voiceKey];
  if (humanProfile) {
    const actorMp3 = await synthesizeEdgeMp3Buffer(cleanText, humanProfile);

    // If a classic DSP effect is explicitly requested, process it through SounZ AI
    if (cleanDsp) {
      const { audioId } = await uploadAudio(actorMp3, `tts_${voiceKey}.mp3`, 'audio/mpeg');
      const processed = await processOperations(
        audioId,
        [
          { operation_type: 'voice_changer', parameters: { preset: cleanDsp } },
          { operation_type: 'normalize', parameters: { headroom: 1.0 } },
        ],
        'mp3',
        60000
      );
      return {
        audioId,
        voiceId: voiceKey,
        engineUsed: `sounz_neural:${voiceKey}+dsp:${cleanDsp}`,
        outputFilename: processed.outputFilename,
        proxyDownloadUrl: `/api/studio/sounz/download/${encodeURIComponent(processed.outputFilename)}`,
      };
    }

    const filename = storeLocalAudio(actorMp3);
    return {
      audioId: filename,
      voiceId: voiceKey,
      engineUsed: `sounz_neural:${voiceKey}`,
      outputFilename: filename,
      proxyDownloadUrl: `/api/studio/sounz/download/${encodeURIComponent(filename)}`,
    };
  }

  // 2C. Custom uploaded actor voice on SounZ AI -> crisp neutral speech + SounZ AI Zero-Shot Seed-VC conversion
  const baseMp3 = await synthesizeEdgeMp3Buffer(cleanText, { voice: 'en-IN-PrabhatNeural' });
  const { audioId } = await uploadAudio(baseMp3, `tts_custom_${voiceKey}.mp3`, 'audio/mpeg');
  const ops = [
    {
      operation_type: 'voice_convert',
      parameters: { target_voice: voiceKey, engine: 'zero_shot' },
    },
  ];
  if (cleanDsp) {
    ops.push({ operation_type: 'voice_changer', parameters: { preset: cleanDsp } });
  }
  ops.push({ operation_type: 'normalize', parameters: { headroom: 1.0 } });

  const processed = await processOperations(audioId, ops, 'mp3', 120000);
  return {
    audioId,
    voiceId: voiceKey,
    engineUsed: `sounz_zero_shot:${voiceKey}`,
    outputFilename: processed.outputFilename,
    proxyDownloadUrl: `/api/studio/sounz/download/${encodeURIComponent(processed.outputFilename)}`,
  };
}

export async function downloadAudioResponse(filename) {
  const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '');
  if (!safeName || safeName !== filename) {
    throw new AppError('Invalid SounZ AI filename', 400);
  }

  const res = await fetch(
    `${env.sounzAiUrl}/api/v1/download/${encodeURIComponent(safeName)}`,
    { signal: AbortSignal.timeout(60000) }
  );

  if (!res.ok) {
    throw new AppError(`Failed to fetch processed audio (${res.status})`, res.status === 404 ? 404 : 502);
  }
  return res;
}
