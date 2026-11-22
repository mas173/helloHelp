import { config } from '../config';
import { createCallLogger } from '../logger';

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

async function doTranscribe(wavBuffer: Buffer, callId: string): Promise<SttResult> {
  const formData = new FormData();
  const blob = new Blob([wavBuffer], { type: 'audio/wav' });
  formData.append('file', blob, `${callId}.wav`);
  formData.append('model', config.sarvamSttModel);
  formData.append('language_code', 'hi-IN');

  const response = await fetch('https://api.sarvam.ai/speech-to-text', {
    method: 'POST',
    headers: {
      'api-subscription-key': config.sarvamApiKey,
    },
    body: formData,
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    throw new Error(`Sarvam STT HTTP ${response.status}: ${response.statusText}`);
  }

  const data = (await response.json()) as { transcript?: string; language_code?: string; confidence?: number };
  const transcript = data.transcript || '';
  const language_code = data.language_code || 'hi';
  const confidence = data.confidence || 0;

  const wordCount = transcript.trim().split(/\s+/).filter(Boolean).length;
  const lowConfidence = confidence < 0.6 || wordCount < 2;

  return { transcript, confidence, language: language_code, wordCount, lowConfidence };
}

export async function transcribeAudio(audioBuffer: Buffer, callId: string): Promise<SttResult> {
  const log = createCallLogger(callId, '');
  const wavBuffer = pcmToWav(audioBuffer);

  try {
    log.info({ msg: 'STT request start', bytes: audioBuffer.length });
    const result = await doTranscribe(wavBuffer, callId);
    log.info({
      msg: 'STT result',
      transcript: result.transcript.substring(0, 80),
      confidence: result.confidence,
      wordCount: result.wordCount,
      lowConfidence: result.lowConfidence,
    });
    return result;
  } catch (err) {
    log.warn({ msg: 'STT first attempt failed, retrying', err });
    try {
      const result = await doTranscribe(wavBuffer, callId);
      return result;
    } catch (retryErr) {
      log.error({ msg: 'STT retry failed', err: retryErr });
      throw retryErr;
    }
  }
}
