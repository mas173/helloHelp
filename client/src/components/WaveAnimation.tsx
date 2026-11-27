import { useRef, useEffect, useCallback } from 'react'

interface WaveAnimationProps {
  isActive: boolean
  color: string
  analyserNode?: AnalyserNode
}

export default function WaveAnimation({ isActive, color, analyserNode }: WaveAnimationProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const rafRef = useRef<number>(0)
  const phaseRef = useRef(0)

  const draw = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const { width, height } = canvas
    ctx.clearRect(0, 0, width, height)

    if (isActive && analyserNode) {
      const bufferLength = analyserNode.frequencyBinCount
      const dataArray = new Uint8Array(bufferLength)
      analyserNode.getByteTimeDomainData(dataArray)

      ctx.beginPath()
      ctx.strokeStyle = color
      ctx.lineWidth = 2.5
      ctx.lineJoin = 'round'

      const sliceWidth = width / bufferLength
      let x = 0

      for (let i = 0; i < bufferLength; i++) {
        const v = dataArray[i] / 128.0
        const y = (v * height) / 2
        if (i === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
        x += sliceWidth
      }

      ctx.lineTo(width, height / 2)
      ctx.stroke()
    } else if (isActive) {
      ctx.beginPath()
      ctx.strokeStyle = color
      ctx.lineWidth = 2.5
      ctx.lineJoin = 'round'

      phaseRef.current += 0.06
      const amplitude = 16
      const frequency = 0.025

      for (let x = 0; x <= width; x++) {
        const y = height / 2 + amplitude * Math.sin(x * frequency + phaseRef.current)
        if (x === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.stroke()
    } else {
      ctx.beginPath()
      ctx.strokeStyle = '#cbd5e1'
      ctx.lineWidth = 2
      ctx.setLineDash([4, 4])
      ctx.moveTo(0, height / 2)
      ctx.lineTo(width, height / 2)
      ctx.stroke()
      ctx.setLineDash([])
    }

    rafRef.current = requestAnimationFrame(draw)
  }, [isActive, color, analyserNode])

  useEffect(() => {
    rafRef.current = requestAnimationFrame(draw)
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current)
    }
  }, [draw])

  return (
    <canvas
      ref={canvasRef}
      width={340}
      height={72}
      style={{
        display: 'block',
        width: '100%',
        maxWidth: 340,
        height: 72,
        borderRadius: 'var(--radius-md)',
        background: 'transparent',
      }}
      aria-hidden="true"
    />
  )
}
