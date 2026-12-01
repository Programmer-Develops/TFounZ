import React, { useState, useRef, useEffect } from 'react';
import { Mic, Square, AudioLines, Volume2 } from 'lucide-react';
import { useStudio } from '../context/StudioContext';
import { apiFetch, apiFetchBlobUrl } from '../utils/api';
import { blobToWavResult } from '../utils/wavEncoder';
import { cleanVoiceLabel } from '../utils/studioPrefs';
import { stopAiAudioPlayback } from '../utils/soundboard';

export default function LiveVoiceDubPanel({ meetingId, defaultVoiceId = 'romantic_hero' }) {
  const { voices } = useStudio();
  const [voiceId, setVoiceId] = useState(defaultVoiceId);
  const [recording, setRecording] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [resultUrl, setResultUrl] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [error, setError] = useState('');

  const recorderRef = useRef(null);
  const chunksRef = useRef([]);

  useEffect(() => {
    if (defaultVoiceId) setVoiceId(defaultVoiceId);
  }, [defaultVoiceId]);

  useEffect(() => () => resultUrl && URL.revokeObjectURL(resultUrl), [resultUrl]);

  const humanOptions = voices.human_actor_zero_shot || [];
  const rvcOptions = voices.cartoon_anime_rvc || [];
  const allVoiceOptions = [...humanOptions, ...rvcOptions];

  const startMic = async () => {
    setError('');
    setStatusMsg('');
    stopAiAudioPlayback();
    window.speechSynthesis?.cancel();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const rawBlob = new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' });
        await convertWithSounz(rawBlob);
      };
      rec.start();
      recorderRef.current = rec;
      setRecording(true);
    } catch (err) {
      setError(`Microphone access failed: ${err.message}`);
    }
  };

  const stopMic = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    setRecording(false);
  };

  const convertWithSounz = async (rawBlob) => {
    setProcessing(true);
    setStatusMsg('Encoding clean PCM WAV...');
    try {
      const { file: wavFile, durationSec, peak, rms } = await blobToWavResult(
        rawBlob,
        `show_dub_${Date.now()}.wav`
      );

      if (durationSec < 0.35 || peak < 0.015 || rms < 0.002) {
        setError('No clear speech detected — hold the mic open for 1–5s and speak clearly.');
        setStatusMsg('');
        return;
      }

      const picked = allVoiceOptions.find((v) => v.id === voiceId);
      const voiceLabel = cleanVoiceLabel(picked?.label || voiceId);
      const isRvc = rvcOptions.some((v) => v.id === voiceId);
      setStatusMsg(
        isRvc
          ? `Running SounZ AI neural RVC (${voiceLabel})...`
          : `Running SounZ AI zero-shot conversion (${voiceLabel})...`
      );

      const form = new FormData();
      form.append('file', wavFile);
      form.append(
        'instruction',
        `Denoise and convert my voice to ${voiceId.replace(/_/g, ' ')} and normalize loudness`
      );
      form.append('voiceId', voiceId);
      form.append('explicitVoiceConvert', 'true');
      if (meetingId) form.append('meetingId', meetingId);

      const res = await apiFetch('/api/studio/sounz/process', {
        method: 'POST',
        body: form,
      });

      const blobUrl = await apiFetchBlobUrl(res.data.downloadUrl);
      setResultUrl(blobUrl);

      const vcOp = (res.data.operations || []).find(
        (op) => (op.operation_type || op.type) === 'voice_convert'
      );
      const engineUsed = vcOp?.parameters?.engine_used || vcOp?.params?.engine_used;
      setStatusMsg(
        engineUsed
          ? `Converted to ${voiceLabel} (${engineUsed}).`
          : `Converted to ${voiceLabel}.`
      );
    } catch (err) {
      setError(err.message);
      setStatusMsg('');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div
      style={{
        padding: 12,
        borderRadius: 'var(--radius-sm)',
        background: 'var(--bg-surface)',
        border: '1px solid var(--border-subtle)',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
        <AudioLines size={14} color="var(--accent)" />
        <span style={{ fontSize: '0.8rem', fontWeight: 600 }}>SounZ AI Live Voice Dub</span>
      </div>

      <select
        className="select"
        style={{ height: 34, fontSize: '0.8rem' }}
        value={voiceId}
        onChange={(e) => setVoiceId(e.target.value)}
        disabled={recording || processing}
      >
        {allVoiceOptions.length === 0 ? (
          <option value={defaultVoiceId}>{defaultVoiceId.replace(/_/g, ' ')}</option>
        ) : (
          <>
            {humanOptions.length > 0 && (
              <optgroup label="Actors & Hosts (Zero-Shot)">
                {humanOptions.map((v) => (
                  <option key={v.id} value={v.id}>
                    {cleanVoiceLabel(v.label)}
                  </option>
                ))}
              </optgroup>
            )}
            {rvcOptions.length > 0 && (
              <optgroup label="Anime & Cartoon Characters (RVC)">
                {rvcOptions.map((v) => (
                  <option key={v.id} value={v.id}>
                    {cleanVoiceLabel(v.label)}
                  </option>
                ))}
              </optgroup>
            )}
          </>
        )}
      </select>

      {!recording ? (
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={startMic}
          disabled={processing}
        >
          <Mic size={13} /> {processing ? 'Converting Voice...' : 'Record & Dub Line'}
        </button>
      ) : (
        <button type="button" className="btn btn-danger btn-sm" onClick={stopMic}>
          <Square size={12} fill="currentColor" /> Stop &amp; Convert
        </button>
      )}

      {statusMsg && (
        <div style={{ fontSize: '0.76rem', color: 'var(--status-positive)' }}>{statusMsg}</div>
      )}
      {error && (
        <div className="banner-error" style={{ padding: 8, fontSize: '0.76rem' }}>
          {error}
        </div>
      )}
      {resultUrl && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Volume2 size={14} color="var(--accent)" />
          <audio controls src={resultUrl} autoPlay style={{ height: 32, flex: 1 }} />
        </div>
      )}
    </div>
  );
}
