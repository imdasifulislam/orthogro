import type { IncomingMessage, ServerResponse } from 'node:http';
import { getGeminiApiKey } from './_lib/assistantCore.ts';

type VercelRequest = IncomingMessage & {
  method?: string;
};

type VercelResponse = ServerResponse & {
  status: (code: number) => VercelResponse;
  json: (data: unknown) => void;
};

export default function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  res.status(200).json({
    ok: true,
    aiConfigured: Boolean(getGeminiApiKey()),
    liveVoice: false,
  });
}
