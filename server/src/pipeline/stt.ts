import { config } from '../config';
import { createCallLogger } from '../logger';
import { recordFailure } from '../observability/alerts';
import {
  normalizeSttLanguage,
  resolveSttLanguageCode,
  type SessionLanguage,
} from './language';

export interface SttResult {
  transcript: string;
  confidence: number;
  language: string;
  wordCount: number;
  lowConfidence: boolean;
}

function pcmToWav(pcmBuffer: Buffer): Buffer {
  const wavHeader = Buffer.alloc(44);
  wavHeader.write('RIFF', 0);
  wavHeader.writeUInt32LE(36 + pcmBuffer.length, 4);
  wavHeader.write('WAVE', 8);
  wavHeader.write('fmt ', 12);
  wavHeader.writeUInt32LE(16, 16);
  wavHeader.writeUInt16LE(1, 20); // PCM
  wavHeader.writeUInt16LE(1, 22); // mono
  wavHeader.writeUInt32LE(8000, 24); // 8kHz
  wavHeader.writeUInt32LE(8000 * 2, 28); // byte rate
  wavHeader.writeUInt16LE(2, 32); // block align
  wavHeader.writeUInt16LE(16, 34); // bits per sample
  wavHeader.write('data', 36);
  wavHeader.writeUInt32LE(pcmBuffer.length, 40);
  return Buffer.concat([wavHeader, pcmBuffer]);
}

async function doTranscribe(
  wavBuffer: Buffer,
  callId: string,
  languageHint?: SessionLanguage
): Promise<SttResult> {
  const formData = new FormData();
  const blob = new Blob([wavBuffer], { type: 'audio/wav' });
  formData.append('file', blob, `${callId}.wav`);
  formData.append('model', config.sarvamSttModel);
  // No hardcoded language: the caller's known language is the best
  // hint (hinglish → hi-IN on the v2 model); otherwise the configured
  // default, or 'auto' on Saaras v4. See pipeline/language.ts.
  formData.append(
    'language_code',
    resolveSttLanguageCode(config.sarvamSttLanguage, config.sarvamSttModel, languageHint)
  );

  const response = await fetch('https://api.sarvam.ai/speech-to-text', {
    method: 'POST',
    headers: {
      'api-subscription-key': config.sarvamApiKey,
    },
    body: formData,
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(
      `Sarvam STT HTTP ${response.status}: ${response.statusText}${detail ? ` - ${detail.slice(0, 200)}` : ''}`
    );
  }

  const data = (await response.json()) as { transcript?: string; language_code?: string; confidence?: number };
  const transcript = (data.transcript || '').trim();
  // Sarvam returns a provider code ('hi-IN'); normalise it to a
  // session language ('hi') so the caller-facing code never has to
  // guess what 'hi-IN' means. Unknown codes stay 'unknown'.
  const language = normalizeSttLanguage(data.language_code || '');
  const wordCount = transcript.split(/\s+/).filter(Boolean).length;
  // Sarvam Saaras REST responses may omit `confidence`. When omitted on a
  // non-empty transcript, treat it as confident (0.85) so valid speech isn't
  // rejected as lowConfidence, and allow 1-word confirmations ("haan", "yes", "bye").
  const hasConfidence = typeof data.confidence === 'number';
  const confidence = hasConfidence ? data.confidence! : transcript.length > 0 ? 0.85 : 0;
  const lowConfidence = wordCount === 0 || (hasConfidence && confidence < 0.6);

  return { transcript, confidence, language, wordCount, lowConfidence };
}

export async function transcribeAudio(
  audioBuffer: Buffer,
  callId: string,
  languageHint?: SessionLanguage
): Promise<SttResult> {
  const log = createCallLogger(callId, '');
  const wavBuffer = pcmToWav(audioBuffer);

  try {
    log.info({ msg: 'STT request start', bytes: audioBuffer.length });
    const result = await doTranscribe(wavBuffer, callId, languageHint);
    log.info({
      msg: 'STT result',
      transcript: result.transcript.substring(0, 80),
      confidence: result.confidence,
      language: result.language,
      wordCount: result.wordCount,
      lowConfidence: result.lowConfidence,
    });
    return result;
  } catch (err) {
    log.warn({ msg: 'STT first attempt failed, retrying', err });
    try {
      const result = await doTranscribe(wavBuffer, callId, languageHint);
      return result;
    } catch (retryErr) {
      log.error({ msg: 'STT retry failed', err: retryErr });
      recordFailure('stt', callId, retryErr instanceof Error ? retryErr.message : 'STT failed');
      throw retryErr;
    }
  }
}
