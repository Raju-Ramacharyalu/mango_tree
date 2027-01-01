import { useEffect, useRef, useState } from 'react'
import { cn } from '@/utils/cn'

export function computeSplashRemainingMs(elapsedMs: number, minDisplayMs: number): number {
  return Math.max(0, minDisplayMs - Math.max(0, elapsedMs))
}

interface Props {
  isReady: boolean
  minDisplayMs?: number
  subtitle?: string
}

export function MangoTreeSplash({
  isReady,
  minDisplayMs = 1050,
  subtitle = 'Smart Campus Suite',
}: Props) {
  const mountedAtRef = useRef<number>(Date.now())
  const [fadingOut, setFadingOut] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const [imgFailed, setImgFailed] = useState(false)

  useEffect(() => {
    if (!isReady) return
    const remaining = computeSplashRemainingMs(Date.now() - mountedAtRef.current, minDisplayMs)
    const fadeTimer = window.setTimeout(() => {
      setFadingOut(true)
    }, remaining)
    const hideTimer = window.setTimeout(() => {
      setDismissed(true)
    }, remaining + 340)

    return () => {
      window.clearTimeout(fadeTimer)
      window.clearTimeout(hideTimer)
    }
  }, [isReady, minDisplayMs])

  if (dismissed) return null

  return (
    <div
      role="status"
      aria-label="Loading Mango Tree"
      className={cn(
        'fixed inset-0 z-[100] mt-indigo-hero flex flex-col items-center justify-center px-6 text-center transition-opacity duration-300',
        fadingOut ? 'opacity-0 pointer-events-none' : 'opacity-100'
      )}
    >
      <div className="mt-logo-bloom flex flex-col items-center gap-5 max-w-xs w-full">
        <div className="relative">
          <div className="absolute -inset-3 rounded-[34px] bg-gradient-to-tr from-amber-500/35 via-orange-500/20 to-emerald-500/25 blur-xl" />
          <div className="relative h-36 w-36 sm:h-40 sm:w-40 rounded-[32px] bg-[#FFFBF2] p-3.5 shadow-2xl ring-2 ring-amber-300/60 flex items-center justify-center">
            {!imgFailed ? (
              <img
                src="/mangotree-logo.png"
                alt="Mango Tree"
                onError={() => setImgFailed(true)}
                className="h-full w-full object-contain select-none"
              />
            ) : (
              <span className="font-display text-2xl font-extrabold text-[#1A1C4B]">Mango Tree</span>
            )}
          </div>
        </div>

        <div className="space-y-1">
          <p className="font-display text-xl sm:text-2xl font-extrabold tracking-tight text-white">
            Mango Tree
          </p>
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-amber-300/95">
            {subtitle}
          </p>
        </div>

        <div className="w-40 h-1.5 rounded-full bg-white/15 overflow-hidden">
          <div className="h-full w-1/2 rounded-full bg-gradient-to-r from-amber-400 via-orange-500 to-amber-300 mt-splash-bar" />
        </div>
      </div>
    </div>
  )
}
