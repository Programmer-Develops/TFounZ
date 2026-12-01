let sharedCtx = null;
let sharedBroadcastDest = null;
let sharedAiAnalyser = null;
let activeAiSource = null;

const SFX_ASSET_URLS = {
  applause: '/sfx/applause.mp3',
  laugh: '/sfx/laugh.mp3',
  drumroll: '/sfx/drumroll.mp3',
  rimshot: '/sfx/rimshot.mp3',
  sip_tea: '/sfx/sip_tea.mp3',
  buzzer: '/sfx/buzzer.mp3',
};

const SFX_VOLUME_LEVELS = {
  applause: 0.65,
  laugh: 0.68,
  drumroll: 0.72,
  rimshot: 0.75,
  sip_tea: 0.8,
  buzzer: 0.55,
};

const sfxBufferCache = new Map();
const sfxLoadingPromises = new Map();

function ensureAudioGraph() {
  if (!sharedCtx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    sharedCtx = new AudioCtx();
    sharedBroadcastDest = sharedCtx.createMediaStreamDestination();
    sharedAiAnalyser = sharedCtx.createAnalyser();
    sharedAiAnalyser.fftSize = 256;
    sharedAiAnalyser.smoothingTimeConstant = 0.72;
    // Connect analyser to outputs ONCE (prevents duplicate connections on repeated playbacks)
    sharedAiAnalyser.connect(sharedCtx.destination);
    if (sharedBroadcastDest) {
      sharedAiAnalyser.connect(sharedBroadcastDest);
    }
  }
  if (sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => {});
  }
  return { ctx: sharedCtx, dest: sharedBroadcastDest, analyser: sharedAiAnalyser };
}

export function getAiAnalyserNode() {
  const g = ensureAudioGraph();
  return g ? g.analyser : null;
}

function connectToOutputs(node, graph) {
  node.connect(graph.ctx.destination);
  if (graph.dest) {
    node.connect(graph.dest);
  }
}

async function loadSfxBuffer(sfx, graph) {
  if (sfxBufferCache.has(sfx)) return sfxBufferCache.get(sfx);
  const url = SFX_ASSET_URLS[sfx];
  if (!url) return null;

  if (!sfxLoadingPromises.has(sfx)) {
    const promise = fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then((arr) => graph.ctx.decodeAudioData(arr.slice(0)))
      .then((audioBuf) => {
        sfxBufferCache.set(sfx, audioBuf);
        return audioBuf;
      })
      .catch(() => null)
      .finally(() => {
        sfxLoadingPromises.delete(sfx);
      });
    sfxLoadingPromises.set(sfx, promise);
  }
  return sfxLoadingPromises.get(sfx);
}

/**
 * Preloads all real studio SFX MP3 files into Web Audio memory for zero-latency triggering.
 */
export function preloadStudioSfx() {
  const graph = ensureAudioGraph();
  if (!graph) return;
  Object.keys(SFX_ASSET_URLS).forEach((id) => {
    loadSfxBuffer(id, graph).catch(() => {});
  });
}

function playFallbackTone(graph, freq, startTime, duration, type = 'triangle', gainVal = 0.14) {
  const osc = graph.ctx.createOscillator();
  const gain = graph.ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, startTime);
  gain.gain.setValueAtTime(0.001, startTime);
  gain.gain.exponentialRampToValueAtTime(gainVal, startTime + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);
  osc.connect(gain);
  connectToOutputs(gain, graph);
  osc.start(startTime);
  osc.stop(startTime + duration + 0.02);
}

function playProceduralFallback(graph, sfx) {
  const now = graph.ctx.currentTime;
  switch (sfx) {
    case 'buzzer':
      playFallbackTone(graph, 185, now, 0.35, 'sawtooth', 0.12);
      break;
    case 'rimshot':
      playFallbackTone(graph, 160, now, 0.08, 'triangle', 0.18);
      playFallbackTone(graph, 210, now + 0.13, 0.08, 'triangle', 0.18);
      break;
    default:
      playFallbackTone(graph, 440, now, 0.16, 'sine', 0.1);
      break;
  }
}

export const SFX_OPTIONS = [
  { id: 'applause', label: 'Applause' },
  { id: 'laugh', label: 'Studio Laugh' },
  { id: 'drumroll', label: 'Drumroll' },
  { id: 'rimshot', label: 'Rimshot' },
  { id: 'sip_tea', label: 'Chai Sip' },
  { id: 'buzzer', label: 'Buzzer' },
];

/**
 * Plays a real recorded studio SFX audio buffer routed through both speakers and
 * sharedBroadcastDest (so BroadcastRecorder captures every SFX cleanly).
 */
export async function playStudioSfx(sfx, { volume } = {}) {
  const graph = ensureAudioGraph();
  if (!graph || !sfx) return;

  if (graph.ctx.state === 'suspended') {
    await graph.ctx.resume().catch(() => {});
  }

  const audioBuf = await loadSfxBuffer(sfx, graph);
  if (!audioBuf) {
    playProceduralFallback(graph, sfx);
    return;
  }

  const src = graph.ctx.createBufferSource();
  src.buffer = audioBuf;

  const gain = graph.ctx.createGain();
  gain.gain.value = typeof volume === 'number' ? volume : SFX_VOLUME_LEVELS[sfx] ?? 0.7;

  src.connect(gain);
  connectToOutputs(gain, graph);
  src.onended = () => {
    try {
      src.disconnect();
      gain.disconnect();
    } catch {
      // ignore
    }
  };
  src.start(0);
}

export function stopAiAudioPlayback() {
  if (activeAiSource) {
    try {
      activeAiSource.onended = null;
      activeAiSource.stop();
      activeAiSource.disconnect();
    } catch {
      // ignore if already stopped
    }
    activeAiSource = null;
  }
}

/**
 * Plays a SounZ AI audio Blob URL through the shared AudioContext:
 * - Drives live AnalyserNode for true audio-frequency avatar lip-sync
 * - Routes into speakers AND sharedBroadcastDest for BroadcastRecorder capture
 */
export async function playAiAudioBlobUrl(blobUrl, { onStart, onEnd } = {}) {
  const graph = ensureAudioGraph();
  if (!graph) {
    onStart?.();
    onEnd?.();
    return;
  }

  stopAiAudioPlayback();

  if (graph.ctx.state === 'suspended') {
    await graph.ctx.resume().catch(() => {});
  }

  const res = await fetch(blobUrl);
  const arrayBuf = await res.arrayBuffer();
  const audioBuffer = await graph.ctx.decodeAudioData(arrayBuf.slice(0));

  const src = graph.ctx.createBufferSource();
  src.buffer = audioBuffer;
  src.connect(graph.analyser);

  activeAiSource = src;
  onStart?.();
  src.onended = () => {
    try {
      src.disconnect();
    } catch {
      // ignore
    }
    if (activeAiSource === src) activeAiSource = null;
    onEnd?.();
  };
  src.start(0);
}

/**
 * Creates a live mixed audio track combining:
 * - SounZ AI speech & Real Studio Soundboard SFX (sharedBroadcastDest)
 * - Local microphone stream
 * - Connected WebRTC remote guest audio streams
 */
export function createBroadcastMixedAudio(micStream, remotePeers = []) {
  const graph = ensureAudioGraph();
  if (!graph) {
    return { tracks: micStream?.getAudioTracks?.() || [], cleanup: () => {} };
  }

  const mixDest = graph.ctx.createMediaStreamDestination();
  const connectedNodes = [];

  try {
    if (graph.dest?.stream?.getAudioTracks().length) {
      const studioSrc = graph.ctx.createMediaStreamSource(graph.dest.stream);
      studioSrc.connect(mixDest);
      connectedNodes.push(studioSrc);
    }
  } catch {
    // ignore
  }

  if (micStream && micStream.getAudioTracks().length > 0) {
    try {
      const micSrc = graph.ctx.createMediaStreamSource(micStream);
      micSrc.connect(mixDest);
      connectedNodes.push(micSrc);
    } catch {
      // ignore
    }
  }

  for (const peer of remotePeers || []) {
    if (peer?.stream && peer.stream.getAudioTracks().length > 0) {
      try {
        const peerSrc = graph.ctx.createMediaStreamSource(peer.stream);
        peerSrc.connect(mixDest);
        connectedNodes.push(peerSrc);
      } catch {
        // ignore
      }
    }
  }

  return {
    tracks: mixDest.stream.getAudioTracks(),
    cleanup: () => {
      connectedNodes.forEach((n) => {
        try {
          n.disconnect();
        } catch {
          // ignore
        }
      });
    },
  };
}
