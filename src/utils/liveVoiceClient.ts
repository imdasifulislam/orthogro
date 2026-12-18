import type { AppLanguage, TransactionDraft } from '../types';
import { getTodayISO } from './format';
import type { AssistantMemoDraft, AssistantNoteDraft } from './localAssistant';

export type LiveVoiceStatus = 'idle' | 'connecting' | 'listening' | 'speaking';

export type LivePreviewEvent =
  | { kind: 'transaction'; drafts: TransactionDraft[] }
  | { kind: 'memo'; memo: AssistantMemoDraft }
  | { kind: 'note'; note: AssistantNoteDraft };

export interface LiveVoiceClientCallbacks {
  onStatusChange: (status: LiveVoiceStatus) => void;
  onInputTranscript: (chunk: string) => void;
  onOutputTranscript: (chunk: string) => void;
  onTurnComplete: () => void;
  onPreview: (preview: LivePreviewEvent) => void;
  onConfirmSave: () => void;
  onError: (message: string) => void;
  onEnded: (reason?: string) => void;
  onUnavailable?: () => void;
}

const INPUT_SAMPLE_RATE = 16000;
const OUTPUT_SAMPLE_RATE = 24000;

function resampleFloat32(
  input: Float32Array,
  fromRate: number,
  toRate: number
): Float32Array {
  if (fromRate === toRate || input.length === 0) return input;
  const ratio = fromRate / toRate;
  const outLength = Math.max(1, Math.round(input.length / ratio));
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i += 1) {
    const pos = i * ratio;
    const idx0 = Math.floor(pos);
    const idx1 = Math.min(idx0 + 1, input.length - 1);
    const frac = pos - idx0;
    out[i] = input[idx0] * (1 - frac) + input[idx1] * frac;
  }
  return out;
}

function float32ToInt16Base64(samples: Float32Array): string {
  const int16 = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    int16[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64Pcm16ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const sampleCount = Math.floor(bytes.byteLength / 2);
  const view = new DataView(bytes.buffer, bytes.byteOffset, sampleCount * 2);
  const float32 = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i += 1) {
    const sample = view.getInt16(i * 2, true);
    float32[i] = sample / 32768;
  }
  return float32;
}

export function isLiveVoiceSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof WebSocket !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof AudioContext !== 'undefined'
  );
}

export class LiveVoiceClient {
  private ws: WebSocket | null = null;
  private mediaStream: MediaStream | null = null;
  private inputCtx: AudioContext | null = null;
  private outputCtx: AudioContext | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private activeSources = new Set<AudioBufferSourceNode>();
  private nextPlayTime = 0;
  private hasOpened = false;
  private isReady = false;
  private isStopped = false;
  private status: LiveVoiceStatus = 'idle';
  private callbacks: LiveVoiceClientCallbacks;

  constructor(callbacks: LiveVoiceClientCallbacks) {
    this.callbacks = callbacks;
  }

  private setStatus(next: LiveVoiceStatus) {
    if (this.status === next) return;
    this.status = next;
    this.callbacks.onStatusChange(next);
  }

  private stopQueuedPlayback() {
    for (const src of this.activeSources) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already-stopped source errors
      }
    }
    this.activeSources.clear();
    if (this.outputCtx) {
      this.nextPlayTime = this.outputCtx.currentTime;
    } else {
      this.nextPlayTime = 0;
    }
    if (!this.isStopped && this.isReady) {
      this.setStatus('listening');
    }
  }

  private enqueueOutputAudio(base64Pcm: string) {
    if (this.isStopped || !this.outputCtx) return;
    const ctx = this.outputCtx;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const float32 = base64Pcm16ToFloat32(base64Pcm);
    if (float32.length === 0) return;

    const buffer = ctx.createBuffer(1, float32.length, OUTPUT_SAMPLE_RATE);
    buffer.getChannelData(0).set(float32);

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(ctx.destination);

    const startTime = Math.max(this.nextPlayTime, ctx.currentTime);
    this.nextPlayTime = startTime + buffer.duration;

    this.activeSources.add(src);
    this.setStatus('speaking');

    src.onended = () => {
      this.activeSources.delete(src);
      if (!this.isStopped && this.activeSources.size === 0 && this.isReady) {
        this.setStatus('listening');
      }
    };

    try {
      src.start(startTime);
    } catch {
      this.activeSources.delete(src);
    }
  }

  async connect(params: {
    lang: AppLanguage;
    context: Record<string, unknown>;
  }): Promise<void> {
    this.isStopped = false;
    this.hasOpened = false;
    this.isReady = false;
    this.setStatus('connecting');

    // Open WebSocket immediately in parallel with audio/mic setup so server/Gemini handshake doesn't wait!
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/api/live-voice`;
    const ws = new WebSocket(wsUrl);
    this.ws = ws;

    let audioSetupComplete = false;
    let serverReady = false;
    let handshakeWatchdog: number | null = window.setTimeout(() => {
      handshakeWatchdog = null;
      if (this.isStopped || this.isReady) return;
      const failedBeforeOpen = !this.hasOpened;
      this.disconnect();
      if (failedBeforeOpen && this.callbacks.onUnavailable) {
        this.callbacks.onUnavailable();
      } else {
        this.callbacks.onError(
          params.lang === 'bn'
            ? 'লাইভ ভয়েস সংযোগে সময় বেশি লাগছে। আবার চেষ্টা করুন।'
            : 'Live voice connection timed out. Please try again.'
        );
      }
    }, 5500);

    const clearHandshakeWatchdog = () => {
      if (handshakeWatchdog !== null) {
        window.clearTimeout(handshakeWatchdog);
        handshakeWatchdog = null;
      }
    };

    const maybeMarkReady = () => {
      if (this.isStopped || this.isReady || !serverReady || !audioSetupComplete) {
        return;
      }
      clearHandshakeWatchdog();
      this.isReady = true;
      if (this.activeSources.size === 0) {
        this.setStatus('listening');
      }
    };

    ws.onopen = () => {
      if (this.isStopped) {
        clearHandshakeWatchdog();
        ws.close();
        return;
      }
      this.hasOpened = true;
      ws.send(
        JSON.stringify({
          type: 'init',
          lang: params.lang,
          todayISO: getTodayISO(),
          context: params.context,
        })
      );
    };

    ws.onmessage = (event) => {
      if (this.isStopped) return;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(event.data)) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = typeof msg.type === 'string' ? msg.type : '';
      if (type === 'ready') {
        serverReady = true;
        maybeMarkReady();
      } else if (type === 'audio' && typeof msg.data === 'string') {
        this.enqueueOutputAudio(msg.data);
      } else if (type === 'interrupted') {
        this.stopQueuedPlayback();
      } else if (type === 'input_transcript' && typeof msg.text === 'string') {
        this.callbacks.onInputTranscript(msg.text);
      } else if (type === 'output_transcript' && typeof msg.text === 'string') {
        this.callbacks.onOutputTranscript(msg.text);
      } else if (type === 'turn_complete') {
        this.callbacks.onTurnComplete();
      } else if (type === 'preview' && msg.preview && typeof msg.preview === 'object') {
        this.callbacks.onPreview(msg.preview as LivePreviewEvent);
      } else if (type === 'confirm_save') {
        this.callbacks.onConfirmSave();
      } else if (type === 'error') {
        clearHandshakeWatchdog();
        const errMsg =
          typeof msg.message === 'string' && msg.message
            ? msg.message
            : params.lang === 'bn'
            ? 'লাইভ ভয়েস সংযোগ বিচ্ছিন্ন হয়েছে।'
            : 'Live voice connection error.';
        this.disconnect();
        this.callbacks.onError(errMsg);
      } else if (type === 'session_ended') {
        clearHandshakeWatchdog();
        const reason = typeof msg.reason === 'string' ? msg.reason : undefined;
        this.disconnect();
        this.callbacks.onEnded(reason);
      }
    };

    ws.onerror = () => {
      clearHandshakeWatchdog();
      if (this.isStopped) return;
      const failedBeforeOpen = !this.hasOpened;
      this.disconnect();
      if (failedBeforeOpen && this.callbacks.onUnavailable) {
        this.callbacks.onUnavailable();
        return;
      }
      this.callbacks.onError(
        params.lang === 'bn'
          ? 'লাইভ ভয়েস সার্ভারে সংযোগ হয়নি।'
          : 'Could not connect to live voice server.'
      );
    };

    ws.onclose = () => {
      clearHandshakeWatchdog();
      if (!this.isStopped) {
        const failedBeforeOpen = !this.hasOpened;
        this.disconnect();
        if (failedBeforeOpen && this.callbacks.onUnavailable) {
          this.callbacks.onUnavailable();
          return;
        }
        this.callbacks.onEnded();
      }
    };

    // Create & unlock output AudioContext immediately inside user gesture
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.outputCtx = new AudioCtx({ sampleRate: OUTPUT_SAMPLE_RATE });
      if (this.outputCtx.state === 'suspended') {
        await this.outputCtx.resume();
      }
      this.nextPlayTime = this.outputCtx.currentTime;
    } catch {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.outputCtx = new AudioCtx();
    }

    // Request microphone permission & stream
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
    } catch {
      clearHandshakeWatchdog();
      this.disconnect();
      this.callbacks.onError(
        params.lang === 'bn'
          ? 'মাইক্রোফোন অনুমতি বন্ধ আছে। দয়া করে মাইক্রোফোন চালু করুন।'
          : 'Microphone permission denied. Please allow mic access.'
      );
      return;
    }

    if (this.isStopped) {
      clearHandshakeWatchdog();
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    this.mediaStream = stream;

    // Set up 16kHz PCM mic capture
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      try {
        this.inputCtx = new AudioCtx({ sampleRate: INPUT_SAMPLE_RATE });
      } catch {
        this.inputCtx = new AudioCtx();
      }
      if (this.inputCtx.state === 'suspended') {
        await this.inputCtx.resume();
      }

      const source = this.inputCtx.createMediaStreamSource(stream);
      const processor = this.inputCtx.createScriptProcessor(2048, 1, 1);
      const silentGain = this.inputCtx.createGain();
      silentGain.gain.value = 0;

      const captureRate = this.inputCtx.sampleRate;
      processor.onaudioprocess = (ev) => {
        if (this.isStopped || !this.isReady || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
          return;
        }
        const channel = ev.inputBuffer.getChannelData(0);
        const resampled = resampleFloat32(channel, captureRate, INPUT_SAMPLE_RATE);
        const base64 = float32ToInt16Base64(resampled);
        try {
          this.ws.send(JSON.stringify({ type: 'audio', data: base64 }));
        } catch {
          // Ignore send error while socket closes
        }
      };

      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(this.inputCtx.destination);
      this.sourceNode = source;
      this.processorNode = processor;
      audioSetupComplete = true;
      maybeMarkReady();
    } catch {
      clearHandshakeWatchdog();
      this.disconnect();
      this.callbacks.onError(
        params.lang === 'bn'
          ? 'মাইক্রোফোন অডিও চালু করা যায়নি।'
          : 'Failed to initialize microphone audio.'
      );
      return;
    }
  }

  sendTextTurn(text: string) {
    const cleaned = text.trim();
    if (!cleaned || !this.ws || this.ws.readyState !== WebSocket.OPEN || !this.isReady) return;
    try {
      this.ws.send(JSON.stringify({ type: 'text', text: cleaned }));
    } catch {
      // Ignore send errors
    }
  }

  disconnect() {
    if (this.isStopped && this.status === 'idle') return;
    this.isStopped = true;
    this.isReady = false;

    this.stopQueuedPlayback();

    if (this.processorNode) {
      try {
        this.processorNode.onaudioprocess = null;
        this.processorNode.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      this.processorNode = null;
    }

    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      this.sourceNode = null;
    }

    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((track) => track.stop());
      this.mediaStream = null;
    }

    if (this.inputCtx) {
      try {
        void this.inputCtx.close();
      } catch {
        // Ignore close errors
      }
      this.inputCtx = null;
    }

    if (this.outputCtx) {
      try {
        void this.outputCtx.close();
      } catch {
        // Ignore close errors
      }
      this.outputCtx = null;
    }

    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      try {
        if (sock.readyState === WebSocket.OPEN) {
          sock.send(JSON.stringify({ type: 'stop' }));
        }
        sock.close();
      } catch {
        // Ignore close errors
      }
    }

    this.setStatus('idle');
  }
}
