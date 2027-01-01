import { describe, expect, it } from 'vitest'
import { computeSplashRemainingMs } from './MangoTreeSplash'

describe('computeSplashRemainingMs', () => {
  it('holds splash until minimum display duration elapses', () => {
    expect(computeSplashRemainingMs(250, 1050)).toBe(800)
    expect(computeSplashRemainingMs(1050, 1050)).toBe(0)
    expect(computeSplashRemainingMs(1800, 1050)).toBe(0)
  })

  it('guards against negative elapsed timestamps', () => {
    expect(computeSplashRemainingMs(-50, 1000)).toBe(1000)
  })
})
