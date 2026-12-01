/**
 * Encode Float32Array PCM samples into a clean 16-bit mono WAV Blob.
 * Strips DC offset before quantization so laptop mics do not introduce low-frequency buzz/clicks.
 * Required because SounZ AI's /api/v1/upload/audio validates wav/mp3/ogg/flac/m4a
 * and rejects browser MediaRecorder .webm audio containers.
 */
export function encodeSamplesToWav(samples, sampleRate = 44100) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);

  const writeString = (offset, str) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, samples.length * 2, true);

  // Compute mean to remove DC offset
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i];
  const mean = samples.length > 0 ? sum / samples.length : 0;

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i] - mean));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

export async function blobToWavResult(audioBlob, filename = 'recording.wav') {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const arrayBuffer = await audioBlob.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));

    const length = audioBuffer.length;
    const mono = new Float32Array(length);
    const channels = audioBuffer.numberOfChannels;
    for (let c = 0; c < channels; c++) {
      const chData = audioBuffer.getChannelData(c);
      for (let i = 0; i < length; i++) {
        mono[i] += chData[i] / channels;
      }
    }

    let sum = 0;
    for (let i = 0; i < length; i++) sum += mono[i];
    const mean = length > 0 ? sum / length : 0;

    let sumSq = 0;
    let peak = 0;
    for (let i = 0; i < length; i++) {
      const v = mono[i] - mean;
      sumSq += v * v;
      const a = Math.abs(v);
      if (a > peak) peak = a;
    }
    const rms = length > 0 ? Math.sqrt(sumSq / length) : 0;
    const durationSec = audioBuffer.sampleRate > 0 ? length / audioBuffer.sampleRate : 0;

    const wavBlob = encodeSamplesToWav(mono, audioBuffer.sampleRate);
    return {
      file: new File([wavBlob], filename, { type: 'audio/wav' }),
      durationSec,
      rms,
      peak,
    };
  } finally {
    await ctx.close().catch(() => {});
  }
}

export async function blobToWavFile(audioBlob, filename = 'recording.wav') {
  const { file } = await blobToWavResult(audioBlob, filename);
  return file;
}
