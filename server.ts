import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';
import {
  Modality,
  type LiveServerMessage,
  type Session,
} from '@google/genai';
import {
  buildContextPromptSection,
  CONFIRM_SAVE_PREVIEW_TOOL,
  getGeminiApiKey,
  getLiveGeminiClient,
  handleAssistantParseRequest,
  isRateLimited,
  isValidBase64,
  isValidISODate,
  LIVE_GEMINI_MODEL,
  normalizeMemoDraft,
  normalizeNoteDraft,
  normalizeTransactionDrafts,
  PROPOSE_MEMO_TOOL,
  PROPOSE_NOTE_TOOL,
  PROPOSE_TRANSACTIONS_TOOL,
  sanitizeContext,
} from './api/_lib/assistantCore.ts';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const MAX_LIVE_AUDIO_FRAME_CHARS = 131_072; // ~96KB PCM frame
const LIVE_SESSION_MAX_MS = 180_000; // 3 minutes

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '14mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, aiConfigured: Boolean(getGeminiApiKey()), liveVoice: true });
  });

  app.post('/api/assistant/parse', async (req, res) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const result = await handleAssistantParseRequest(req.body, clientIp);
    res.status(result.status).json(result.payload);
  });

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });

  if (!IS_PROD) {
    if (process.env.DISABLE_HMR !== 'false') {
      process.env.DISABLE_HMR = 'true';
    }
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
        ws: { server: httpServer },
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(import.meta.dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.on('upgrade', (request, socket, head) => {
    let pathname = '';
    try {
      const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
      pathname = url.pathname;
    } catch {
      socket.destroy();
      return;
    }

    if (pathname === '/api/live-voice') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
      return;
    }

    const wsProtocol = request.headers['sec-websocket-protocol'];
    if (!IS_PROD && (wsProtocol === 'vite-hmr' || wsProtocol === 'vite-ping')) {
      return;
    }

    socket.destroy();
  });

  wss.on('connection', (clientWs: WebSocket, req: http.IncomingMessage) => {
    const forwarded = req.headers['x-forwarded-for'];
    const clientIp =
      (typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : '') ||
      req.socket.remoteAddress ||
      'unknown';

    const sendToClient = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        try {
          clientWs.send(JSON.stringify(payload));
        } catch {
          // Ignore write failures on closing socket
        }
      }
    };

    if (isRateLimited(clientIp)) {
      sendToClient({ type: 'error', message: 'Too many requests. Please wait a moment.' });
      clientWs.close(1008, 'Rate limited');
      return;
    }

    const liveAi = getLiveGeminiClient();
    if (!liveAi) {
      sendToClient({
        type: 'error',
        message: 'Gemini API key is not configured on the server.',
      });
      clientWs.close(1011, 'API key missing');
      return;
    }

    let liveSession: Session | null = null;
    let isInitialized = false;
    let readySent = false;
    let isClosed = false;
    let initTimer: NodeJS.Timeout | null = null;
    let maxSessionTimer: NodeJS.Timeout | null = null;

    const cleanup = () => {
      if (isClosed) return;
      isClosed = true;
      if (initTimer) {
        clearTimeout(initTimer);
        initTimer = null;
      }
      if (maxSessionTimer) {
        clearTimeout(maxSessionTimer);
        maxSessionTimer = null;
      }
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // Ignore close errors
        }
        liveSession = null;
      }
    };

    initTimer = setTimeout(() => {
      if (!isInitialized && !isClosed) {
        sendToClient({ type: 'error', message: 'Voice session initialization timed out.' });
        clientWs.close(1008, 'Init timeout');
        cleanup();
      }
    }, 10_000);

    maxSessionTimer = setTimeout(() => {
      if (!isClosed) {
        sendToClient({ type: 'session_ended', reason: 'timeout' });
        clientWs.close(1000, 'Session time limit');
        cleanup();
      }
    }, LIVE_SESSION_MAX_MS);

    clientWs.on('close', cleanup);
    clientWs.on('error', cleanup);

    clientWs.on('message', async (rawData) => {
      if (isClosed) return;
      let msg: Record<string, unknown>;
      try {
        const text = typeof rawData === 'string' ? rawData : rawData.toString('utf8');
        const parsed = JSON.parse(text) as unknown;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
        msg = parsed as Record<string, unknown>;
      } catch {
        return;
      }

      const msgType = typeof msg.type === 'string' ? msg.type : '';

      if (!isInitialized) {
        if (msgType !== 'init') return;
        isInitialized = true;
        if (initTimer) {
          clearTimeout(initTimer);
          initTimer = null;
        }

        const lang: 'en' | 'bn' = msg.lang === 'bn' ? 'bn' : 'en';
        const todayISO = isValidISODate(msg.todayISO)
          ? msg.todayISO
          : new Date().toISOString().slice(0, 10);
        const ctx = sanitizeContext(msg.context);

        const liveInstruction = `You are OrthoGro's warm, real-time voice personal finance assistant.
Speak clearly, naturally, and concisely (1-2 crisp spoken sentences per turn — fast interactive voice dialogue).
Default to ${lang === 'bn' ? 'natural everyday Bangla (বাংলা)' : 'natural English'}, or seamlessly match whichever language the user speaks.

${buildContextPromptSection(ctx, lang, todayISO)}

REAL-TIME INTERACTIVE SLOT-FILLING RULES:
1. When the user wants to add a transaction:
   - Check ALL required fields before calling "propose_transactions":
     * Expense / Income: needs (1) amount, (2) clear purpose/title & category, AND (3) wallet/account (e.g., Cash, Bkash, Bank).
     * Transfer / Deposit: needs (1) amount, (2) fromWallet, AND (3) toWallet (or savings account).
     * Lend / Borrow: needs (1) amount, (2) person name in title, AND (3) wallet.
   - If ANY required detail is missing (for instance user says "আজ ১০০ টাকা খরচ করেছি" or "Spent 500"), DO NOT call any tool yet and DO NOT guess a category or wallet! Instead ask concisely aloud for only the missing details (e.g., "১০০ টাকা কোন খাতে খরচ করেছেন আর কোন অ্যাকাউন্ট থেকে—যেমন ক্যাশ, বিকাশ নাকি ব্যাংক?").
   - Once the user answers (e.g., "খাবারে, বিকাশ থেকে"), immediately call "propose_transactions" combining everything from the conversation and tell the user in 1 short sentence that the preview card is ready on screen to check or save.
2. If the user asks to save/confirm after a preview card has already been shown ("হ্যাঁ সেভ করো", "save it"), call "confirm_save_preview" and immediately confirm aloud in 1 warm, clear sentence that the transaction has been added (e.g., "ট্রানজেকশন এড করা হয়েছে।" in Bangla or "Transaction has been added!" in English).
3. Support Bazar Memos ("propose_memo"), Notes ("propose_note"), Balance/Spending lookups (answer directly from USER LIVE SNAPSHOT), App Feature help, and Money Management tips.`;

        try {
          liveSession = await liveAi.live.connect({
            model: LIVE_GEMINI_MODEL,
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Zephyr' } },
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              tools: [
                {
                  functionDeclarations: [
                    PROPOSE_TRANSACTIONS_TOOL,
                    PROPOSE_MEMO_TOOL,
                    PROPOSE_NOTE_TOOL,
                    CONFIRM_SAVE_PREVIEW_TOOL,
                  ],
                },
              ],
              systemInstruction: liveInstruction,
            },
            callbacks: {
              onopen: () => {
                // Ready signal is sent right after liveSession resolves below
              },
              onmessage: (message: LiveServerMessage) => {
                if (isClosed) return;

                if (message.serverContent?.interrupted) {
                  sendToClient({ type: 'interrupted' });
                }

                const inText = message.serverContent?.inputTranscription?.text;
                if (typeof inText === 'string' && inText) {
                  sendToClient({ type: 'input_transcript', text: inText });
                }

                const outText = message.serverContent?.outputTranscription?.text;
                if (typeof outText === 'string' && outText) {
                  sendToClient({ type: 'output_transcript', text: outText });
                }

                const parts = message.serverContent?.modelTurn?.parts;
                if (Array.isArray(parts)) {
                  for (const part of parts) {
                    if (
                      part.inlineData?.data &&
                      typeof part.inlineData.mimeType === 'string' &&
                      part.inlineData.mimeType.startsWith('audio/pcm')
                    ) {
                      sendToClient({
                        type: 'audio',
                        data: part.inlineData.data,
                        mimeType: part.inlineData.mimeType,
                      });
                    }
                  }
                }

                if (message.serverContent?.turnComplete) {
                  sendToClient({ type: 'turn_complete' });
                }

                const calls = message.toolCall?.functionCalls;
                if (Array.isArray(calls) && calls.length > 0 && liveSession) {
                  const responses: Array<{
                    id?: string;
                    name?: string;
                    response: Record<string, unknown>;
                  }> = [];

                  for (const fc of calls) {
                    const args =
                      fc.args && typeof fc.args === 'object'
                        ? (fc.args as Record<string, unknown>)
                        : {};

                    if (fc.name === 'propose_transactions') {
                      const drafts = normalizeTransactionDrafts(args.transactions, ctx, todayISO);
                      if (drafts.length > 0) {
                        sendToClient({
                          type: 'preview',
                          preview: { kind: 'transaction', drafts },
                        });
                        responses.push({
                          id: fc.id,
                          name: fc.name,
                          response: { ok: true, count: drafts.length, drafts },
                        });
                      } else {
                        responses.push({
                          id: fc.id,
                          name: fc.name,
                          response: {
                            ok: false,
                            error: 'Need valid amount, category/purpose, and wallet.',
                          },
                        });
                      }
                    } else if (fc.name === 'propose_memo') {
                      const memo = normalizeMemoDraft(args, ctx, todayISO);
                      if (memo) {
                        sendToClient({
                          type: 'preview',
                          preview: { kind: 'memo', memo },
                        });
                        responses.push({
                          id: fc.id,
                          name: fc.name,
                          response: { ok: true, itemCount: memo.items.length },
                        });
                      } else {
                        responses.push({
                          id: fc.id,
                          name: fc.name,
                          response: { ok: false, error: 'Need at least one item for memo.' },
                        });
                      }
                    } else if (fc.name === 'propose_note') {
                      const note = normalizeNoteDraft(args, lang, todayISO);
                      if (note) {
                        sendToClient({
                          type: 'preview',
                          preview: { kind: 'note', note },
                        });
                        responses.push({
                          id: fc.id,
                          name: fc.name,
                          response: { ok: true },
                        });
                      } else {
                        responses.push({
                          id: fc.id,
                          name: fc.name,
                          response: { ok: false, error: 'Need note content.' },
                        });
                      }
                    } else if (fc.name === 'confirm_save_preview') {
                      sendToClient({ type: 'confirm_save' });
                      responses.push({
                        id: fc.id,
                        name: fc.name,
                        response: { ok: true },
                      });
                    }
                  }

                  if (responses.length > 0) {
                    try {
                      liveSession.sendToolResponse({ functionResponses: responses });
                    } catch {
                      // Ignore if session already closed
                    }
                  }
                }
              },
              onerror: (err: unknown) => {
                if (isClosed) return;
                const message =
                  err instanceof Error
                    ? err.message
                    : typeof err === 'object' && err !== null && 'message' in err
                    ? String((err as { message?: unknown }).message)
                    : 'Live voice connection error';
                console.error('[Live Voice] Gemini Live error:', message);
                sendToClient({
                  type: 'error',
                  message:
                    lang === 'bn'
                      ? 'লাইভ ভয়েস সংযোগে সমস্যা হয়েছে। আবার চেষ্টা করুন।'
                      : 'Live voice connection interrupted. Please try again.',
                });
              },
              onclose: () => {
                if (!isClosed) {
                  if (!readySent) {
                    sendToClient({
                      type: 'error',
                      message:
                        lang === 'bn'
                          ? 'লাইভ ভয়েস চালু করা যায়নি। আবার চেষ্টা করুন।'
                          : 'Could not start live voice session. Please try again.',
                    });
                    clientWs.close(1011, 'Gemini live unavailable');
                  } else {
                    sendToClient({ type: 'session_ended', reason: 'closed' });
                    clientWs.close(1000, 'Live closed');
                  }
                  cleanup();
                }
              },
            },
          });
          if (isClosed) {
            try {
              liveSession.close();
            } catch {
              // Ignore close errors
            }
            liveSession = null;
          } else {
            readySent = true;
            sendToClient({ type: 'ready' });
            const greetingText =
              lang === 'bn'
                ? 'হ্যালো! আমি আপনার অর্থগ্রো অ্যাসিস্ট্যান্ট। আজ আপনার হিসাব ও অর্থ ব্যবস্থাপনায় কীভাবে সাহায্য করতে পারি?'
                : "Hello! I'm your OrthoGro assistant. How can I help you manage your finances today?";
            try {
              liveSession.sendClientContent({
                turns: [
                  {
                    role: 'user',
                    parts: [
                      {
                        text: `Say this exact greeting warmly aloud right now and nothing else: "${greetingText}"`,
                      },
                    ],
                  },
                ],
                turnComplete: true,
              });
            } catch {
              // Ignore if live session closed immediately
            }
          }
        } catch (err) {
          console.error('[Live Voice] Failed to open Gemini Live session:', err);
          sendToClient({
            type: 'error',
            message:
              lang === 'bn'
                ? 'লাইভ ভয়েস চালু করা যায়নি। আবার চেষ্টা করুন।'
                : 'Could not start live voice session. Please try again.',
          });
          clientWs.close(1011, 'Gemini live failed');
          cleanup();
        }
        return;
      }

      if (!liveSession) return;

      if (msgType === 'audio') {
        const data = typeof msg.data === 'string' ? msg.data : '';
        if (data && data.length <= MAX_LIVE_AUDIO_FRAME_CHARS && isValidBase64(data)) {
          try {
            liveSession.sendRealtimeInput({
              audio: {
                data,
                mimeType: 'audio/pcm;rate=16000',
              },
            });
          } catch {
            // Ignore transient closed-session writes
          }
        }
      } else if (msgType === 'text') {
        const text = typeof msg.text === 'string' ? msg.text.trim().slice(0, 2000) : '';
        if (text) {
          try {
            liveSession.sendClientContent({
              turns: [{ role: 'user', parts: [{ text }] }],
              turnComplete: true,
            });
          } catch {
            // Ignore transient closed-session writes
          }
        }
      } else if (msgType === 'stop') {
        clientWs.close(1000, 'Stopped by user');
        cleanup();
      }
    });
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`OrthoGro server running on http://0.0.0.0:${PORT} (${IS_PROD ? 'prod' : 'dev'})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
