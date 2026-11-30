export function createAudioContext(preferredRate?: number): AudioContext {
  if (preferredRate) {
    try {
      return new AudioContext({ sampleRate: preferredRate })
    } catch {
      // Some audio drivers reject custom rates like 8000 Hz; default context resamples automatically.
    }
  }
  return new AudioContext()
}

export async function getCleanMicStream(): Promise<MediaStream> {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error('Microphone access requires HTTPS or localhost in this browser.')
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'NotAllowedError') {
      throw new Error(
        'Microphone permission denied. Allow microphone access in browser site settings and Windows Privacy settings, then try again.'
      )
    }
    if (err instanceof DOMException && err.name === 'NotFoundError') {
      throw new Error('No microphone found. Please connect or enable a microphone and try again.')
    }
    throw err
  }
}

/**
 * Downsamples Float32 mic samples (typically 48kHz or 44.1kHz) to 8kHz 16-bit PCM
 * using boxcar averaging per output bucket to avoid aliasing noise in STT.
 */
export function downsampleFloat32ToInt16Pcm(
  inputData: Float32Array,
  inputRate: number,
  targetRate = 8000
): Int16Array {
  const ratio = Math.max(1, inputRate / targetRate)
  const targetLen = Math.floor(inputData.length / ratio)
  const int16 = new Int16Array(targetLen)

  for (let i = 0; i < targetLen; i++) {
    const start = Math.floor(i * ratio)
    const end = Math.min(inputData.length, Math.max(start + 1, Math.floor((i + 1) * ratio)))
    let sum = 0
    for (let j = start; j < end; j++) {
      sum += inputData[j]
    }
    const avg = sum / (end - start)
    const clamped = Math.max(-1, Math.min(1, avg))
    int16[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff
  }

  return int16
}
