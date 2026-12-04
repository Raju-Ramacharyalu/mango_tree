import { describe, expect, it } from 'vitest'
import { encodeQrMatrix, renderQrSvgString } from './qrSvg'
import { buildKioskTvUrl, buildKioskUrl, KIOSK_LANE_META, maskVisitorName } from './kioskHelpers'

describe('admissions QR kiosk & token helpers', () => {
  it('encodes valid QR matrices and vector SVGs across short and long URLs', () => {
    const shortMat = encodeQrMatrix('G-001')
    expect(shortMat.length).toBe(21)
    expect(shortMat[0][0]).toBe(true)
    expect(shortMat[0][20]).toBe(true)
    expect(shortMat[20][0]).toBe(true)

    const url = 'https://mango-tree.example.com/kiosk?org=AMC&inst=AMCEC&round=ROUND_2'
    const svg = renderQrSvgString(url, 240)
    expect(svg).toContain('<svg')
    expect(svg).toContain('width="240"')
    expect(svg).toContain('<path d="M')
  })

  it('masks visitor names safely for public lobby TV display', () => {
    expect(maskVisitorName('Aarav Kumar Sharma')).toBe('Aarav S.')
    expect(maskVisitorName('Ananya')).toBe('Ananya')
    expect(maskVisitorName('')).toBe('Visitor')
  })

  it('builds clean kiosk & lobby TV URLs and lane prefixes', () => {
    expect(buildKioskUrl('https://erp.amcec.edu.in/', { orgCode: 'AMC', instCode: 'AMCEC', round: 'ROUND_1' })).toBe(
      'https://erp.amcec.edu.in/kiosk?org=AMC&inst=AMCEC&round=ROUND_1'
    )
    expect(buildKioskTvUrl('https://erp.amcec.edu.in', { orgCode: 'AMC' })).toBe(
      'https://erp.amcec.edu.in/kiosk-tv?org=AMC'
    )
    expect(KIOSK_LANE_META.GREEN_ALLOTTED.prefix).toBe('G')
    expect(KIOSK_LANE_META.BLUE_EXPLORE.prefix).toBe('B')
    expect(KIOSK_LANE_META.AMBER_MANAGEMENT.prefix).toBe('A')
  })
})
