import { useCallback, useEffect, useRef, useState } from 'react'

export interface ReminderAlarmItem {
  id: string
  task: string
  timeIst: string
  repeat: string
  message: string
  triggeredAt: string
}

/**
 * Plays a gentle two-tone alarm chime using Web Audio API.
 * Returns a stop function to silence the repeating interval.
 */
function startAlarmTone(): () => void {
  let stopped = false
  let ctx: AudioContext | null = null
  let intervalId: number | null = null

  const playChime = () => {
    if (stopped) return
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      if (!AudioCtx) return
      if (!ctx) {
        ctx = new AudioCtx()
      }
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {})
      }

      const now = ctx.currentTime
      const freqs = [660, 880, 660]
      freqs.forEach((freq, idx) => {
        if (!ctx) return
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        osc.type = 'sine'
        osc.frequency.setValueAtTime(freq, now + idx * 0.22)
        gain.gain.setValueAtTime(0.001, now + idx * 0.22)
        gain.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.22 + 0.03)
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.22 + 0.2)
        osc.connect(gain)
        gain.connect(ctx.destination)
        osc.start(now + idx * 0.22)
        osc.stop(now + idx * 0.22 + 0.21)
      })
    } catch {
      // Browser autoplay policy may block audio before user interaction
    }
  }

  playChime()
  intervalId = window.setInterval(playChime, 2600)

  return () => {
    stopped = true
    if (intervalId !== null) {
      window.clearInterval(intervalId)
    }
    if (ctx) {
      ctx.close().catch(() => {})
      ctx = null
    }
  }
}

export function useReminderNotifications(phone: string | null | undefined, isOnVoiceCall: boolean) {
  const [alarms, setAlarms] = useState<ReminderAlarmItem[]>([])
  const stopToneRef = useRef<(() => void) | null>(null)
  const isOnVoiceCallRef = useRef(isOnVoiceCall)
  isOnVoiceCallRef.current = isOnVoiceCall

  const requestNotificationPermission = useCallback(() => {
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {})
    }
  }, [])

  const stopSound = useCallback(() => {
    if (stopToneRef.current) {
      stopToneRef.current()
      stopToneRef.current = null
    }
  }, [])

  const dismissAlarm = useCallback(
    (id: string) => {
      setAlarms((prev) => {
        const next = prev.filter((a) => a.id !== id)
        if (next.length === 0) {
          stopSound()
        }
        return next
      })
    },
    [stopSound]
  )

  const dismissAllAlarms = useCallback(() => {
    stopSound()
    setAlarms([])
  }, [stopSound])

  useEffect(() => {
    const trimmed = phone?.trim()
    if (!trimmed) return

    const url = `/api/reminders/stream?phone=${encodeURIComponent(trimmed)}`
    const es = new EventSource(url)

    es.addEventListener('reminder_due', (event: MessageEvent) => {
      // If user is actively connected on a voice call, the agent speaks the reminder live.
      if (isOnVoiceCallRef.current) return

      try {
        const data = JSON.parse(event.data as string) as ReminderAlarmItem
        if (!data.task) return

        setAlarms((prev) => {
          if (prev.some((item) => item.id === data.id && item.triggeredAt === data.triggeredAt)) {
            return prev
          }
          return [...prev, data]
        })

        window.dispatchEvent(
          new CustomEvent('hellohelp:notification', {
            detail: {
              id: `alarm-${data.id}-${data.triggeredAt}`,
              title: 'Reminder Alarm',
              task: data.task,
              message: data.message || `${data.task} (${data.timeIst})`,
              type: 'alarm',
              receivedAt: data.triggeredAt || new Date().toISOString(),
            },
          })
        )

        if (!stopToneRef.current) {
          stopToneRef.current = startAlarmTone()
        }

        if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
          new Notification('HelloHelp रिमाइंडर • Reminder', {
            body: `${data.task} (${data.timeIst})`,
            requireInteraction: true,
          })
        }
      } catch {
        // Ignore malformed SSE payload
      }
    })

    return () => {
      es.close()
    }
  }, [phone])

  useEffect(() => {
    return () => {
      stopSound()
    }
  }, [stopSound])

  return {
    alarms,
    dismissAlarm,
    dismissAllAlarms,
    requestNotificationPermission,
  }
}
