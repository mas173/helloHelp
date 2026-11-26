import { config } from '../config';
import { createCallLogger } from '../logger';
import { recordFailure } from '../observability/alerts';

const TTS_URL = 'https://api.sarvam.ai/text-to-speech';
const WAV_HEADER_BYTES = 44;

async function doSynthesize(text: string, language: string): Promise<Buffer> {
  const response = await fetch(TTS_URL, {
    method: 'POST',
    headers: {
      'api-subscription-key': config.sarvamApiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      inputs: [text],
      target_language_code: language || 'hi-IN',
      speaker: 'meera',
      model: config.sarvamTtsModel,
      sample_rate: 8000,
      enable_preprocessing: true,
    }),
    signal: AbortSignal.timeout(8_000),
  });

  if (!response.ok) {
    throw new Error(`Sarvam TTS HTTP ${response.status}: ${response.statusText}`);
  }

  const data = (await response.json()) as { audios?: string[] };
  const base64Audio = data.audios?.[0];
  if (!base64Audio) throw new Error('TTS returned empty audio');

  const wavBuffer = Buffer.from(base64Audio, 'base64');
  // Strip WAV header (first 44 bytes) to get raw PCM
  if (wavBuffer.length <= WAV_HEADER_BYTES) {
    throw new Error('TTS audio too short to strip WAV header');
  }
  return wavBuffer.subarray(WAV_HEADER_BYTES);
}

export async function synthesize(text: string, language: string, callId: string): Promise<Buffer> {
  const log = createCallLogger(callId, '');
  try {
    log.info({ msg: 'TTS request', textLen: text.length, language });
    const pcm = await doSynthesize(text, language);
    log.info({ msg: 'TTS done', pcmBytes: pcm.length });
    return pcm;
  } catch (err) {
    log.warn({ msg: 'TTS first attempt failed, retrying', err });
    try {
      const pcm = await doSynthesize(text, language);
      return pcm;
    } catch (retryErr) {
      log.error({ msg: 'TTS retry failed', err: retryErr });
      recordFailure('tts', callId, retryErr instanceof Error ? retryErr.message : 'TTS failed');
      throw retryErr;
    }
  }
}

export async function synthesizeStream(
  sentences: string[],
  language: string,
  onChunk: (pcm: Buffer) => void,
  callId: string
): Promise<void> {
  for (const sentence of sentences) {
    if (!sentence.trim()) continue;
    const pcm = await synthesize(sentence, language, callId);
    onChunk(pcm);
  }
}
