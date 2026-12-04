// Pure TypeScript ISO/IEC 18004 QR Code encoder (Byte mode, ECC Level L, Versions 1..10)
// Zero external dependencies; produces crisp vector SVG for UI and A4/A3 print standees.

const GF_EXP = new Uint8Array(512)
const GF_LOG = new Uint8Array(256)
{
  let x = 1
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x
    GF_LOG[x] = i
    x <<= 1
    if (x & 0x100) x ^= 0x11d
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255]
  }
}

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0
  return GF_EXP[GF_LOG[a] + GF_LOG[b]]
}

function rsGenPoly(deg: number): number[] {
  let p = [1]
  for (let i = 0; i < deg; i += 1) {
    const next = new Array<number>(p.length + 1).fill(0)
    const f = GF_EXP[i]
    for (let j = 0; j < p.length; j += 1) {
      next[j] ^= p[j]
      next[j + 1] ^= gfMul(p[j], f)
    }
    p = next
  }
  return p
}

function rsEncode(data: number[], ecLen: number): number[] {
  const gen = rsGenPoly(ecLen)
  const msg = [...data, ...new Array<number>(ecLen).fill(0)]
  for (let i = 0; i < data.length; i += 1) {
    const coef = msg[i]
    if (coef !== 0) {
      for (let j = 1; j < gen.length; j += 1) {
        msg[i + j] ^= gfMul(gen[j], coef)
      }
    }
  }
  return msg.slice(data.length)
}

const QR_L_SPECS: ReadonlyArray<[number, number, number, number, number, number] | null> = [
  null,
  [26, 7, 1, 19, 0, 0],
  [44, 10, 1, 34, 0, 0],
  [70, 15, 1, 55, 0, 0],
  [100, 20, 1, 80, 0, 0],
  [134, 26, 1, 108, 0, 0],
  [172, 18, 2, 68, 0, 0],
  [196, 20, 2, 78, 0, 0],
  [242, 24, 2, 97, 0, 0],
  [292, 30, 2, 116, 0, 0],
  [346, 18, 2, 68, 2, 69],
]

const ALIGN_POS: Record<number, number[]> = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50],
}

const VERSION_BITS: Record<number, number> = {
  7: 0x07c94,
  8: 0x085bc,
  9: 0x09a99,
  10: 0x0a4d3,
}

const FORMAT_BITS_L = [0x77c4, 0x72f3, 0x7daa, 0x789d, 0x662f, 0x6318, 0x6c41, 0x6976]

export function encodeQrMatrix(text: string): boolean[][] {
  const raw = Array.from(new TextEncoder().encode(text))
  let ver = 0
  for (let v = 1; v <= 10; v += 1) {
    const spec = QR_L_SPECS[v]!
    const cap = spec[2] * spec[3] + spec[4] * spec[5]
    const ccBits = v <= 9 ? 8 : 16
    if (4 + ccBits + raw.length * 8 <= cap * 8) {
      ver = v
      break
    }
  }
  if (ver === 0) {
    throw new Error('QR payload exceeds supported length (271 bytes)')
  }

  const [, ec, b1, d1, b2, d2] = QR_L_SPECS[ver]!
  const cap = b1 * d1 + b2 * d2

  const bits: number[] = []
  const pushBits = (val: number, n: number) => {
    for (let i = n - 1; i >= 0; i -= 1) {
      bits.push((val >> i) & 1)
    }
  }

  pushBits(0b0100, 4)
  pushBits(raw.length, ver <= 9 ? 8 : 16)
  for (const byte of raw) pushBits(byte, 8)
  const rem = cap * 8 - bits.length
  pushBits(0, Math.min(4, rem))
  while (bits.length % 8 !== 0) bits.push(0)

  const dataBytes: number[] = []
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0
    for (let j = 0; j < 8; j += 1) val = (val << 1) | bits[i + j]
    dataBytes.push(val)
  }
  const pad = [0xec, 0x11]
  let padIdx = 0
  while (dataBytes.length < cap) {
    dataBytes.push(pad[padIdx & 1])
    padIdx += 1
  }

  const blocks: number[][] = []
  const ecBlocks: number[][] = []
  let pos = 0
  for (let i = 0; i < b1; i += 1) {
    const blk = dataBytes.slice(pos, pos + d1)
    blocks.push(blk)
    ecBlocks.push(rsEncode(blk, ec))
    pos += d1
  }
  for (let i = 0; i < b2; i += 1) {
    const blk = dataBytes.slice(pos, pos + d2)
    blocks.push(blk)
    ecBlocks.push(rsEncode(blk, ec))
    pos += d2
  }

  const codewords: number[] = []
  const maxD = Math.max(d1, d2)
  for (let i = 0; i < maxD; i += 1) {
    for (const blk of blocks) {
      if (i < blk.length) codewords.push(blk[i])
    }
  }
  for (let i = 0; i < ec; i += 1) {
    for (const ecb of ecBlocks) {
      codewords.push(ecb[i])
    }
  }

  const size = ver * 4 + 17
  const grid: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false))
  const isFunc: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false))

  const setFunc = (r: number, c: number, val: boolean) => {
    if (r >= 0 && r < size && c >= 0 && c < size) {
      grid[r][c] = val
      isFunc[r][c] = true
    }
  }

  const placeFinder = (r0: number, c0: number) => {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const r = r0 + dr
        const c = c0 + dc
        if (r >= 0 && r < size && c >= 0 && c < size) {
          const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6
          const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6
          const inInner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4
          setFunc(r, c, inOuter && (onBorder || inInner))
        }
      }
    }
  }

  placeFinder(0, 0)
  placeFinder(0, size - 7)
  placeFinder(size - 7, 0)

  const apos = ALIGN_POS[ver] ?? []
  for (const ar of apos) {
    for (const ac of apos) {
      if ((ar <= 8 && ac <= 8) || (ar <= 8 && ac >= size - 9) || (ar >= size - 9 && ac <= 8)) {
        continue
      }
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          setFunc(ar + dr, ac + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1)
        }
      }
    }
  }

  for (let i = 8; i < size - 8; i += 1) {
    if (!isFunc[6][i]) setFunc(6, i, i % 2 === 0)
    if (!isFunc[i][6]) setFunc(i, 6, i % 2 === 0)
  }

  for (let i = 0; i < 9; i += 1) {
    if (i !== 6) {
      setFunc(8, i, false)
      setFunc(i, 8, false)
    }
  }
  for (let i = 0; i < 8; i += 1) {
    setFunc(8, size - 1 - i, false)
    setFunc(size - 1 - i, 8, false)
  }
  setFunc(size - 8, 8, true)

  if (ver >= 7) {
    const vb = VERSION_BITS[ver]
    for (let i = 0; i < 18; i += 1) {
      const bit = Boolean((vb >> i) & 1)
      const r = Math.floor(i / 3)
      const c = size - 11 + (i % 3)
      setFunc(r, c, bit)
      setFunc(c, r, bit)
    }
  }

  const cwBits: boolean[] = []
  for (const cw of codewords) {
    for (let i = 7; i >= 0; i -= 1) cwBits.push(Boolean((cw >> i) & 1))
  }

  let bitIdx = 0
  let upward = true
  let col = size - 1
  while (col > 0) {
    if (col === 6) col -= 1
    for (let step = 0; step < size; step += 1) {
      const row = upward ? size - 1 - step : step
      for (const dc of [0, -1]) {
        const c = col + dc
        if (!isFunc[row][c]) {
          grid[row][c] = bitIdx < cwBits.length ? cwBits[bitIdx] : false
          bitIdx += 1
        }
      }
    }
    col -= 2
    upward = !upward
  }

  const applyMask = (maskId: number): boolean[][] => {
    const mgrid = grid.map((row) => [...row])
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        if (isFunc[r][c]) continue
        let cond = false
        if (maskId === 0) cond = (r + c) % 2 === 0
        else if (maskId === 1) cond = r % 2 === 0
        else if (maskId === 2) cond = c % 3 === 0
        else if (maskId === 3) cond = (r + c) % 3 === 0
        else if (maskId === 4) cond = (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0
        else if (maskId === 5) cond = ((r * c) % 2) + ((r * c) % 3) === 0
        else if (maskId === 6) cond = (((r * c) % 2) + ((r * c) % 3)) % 2 === 0
        else cond = (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
        if (cond) mgrid[r][c] = !mgrid[r][c]
      }
    }
    const fb = FORMAT_BITS_L[maskId]
    for (let i = 0; i < 15; i += 1) {
      const bit = Boolean((fb >> i) & 1)
      if (i < 6) mgrid[i][8] = bit
      else if (i < 8) mgrid[i + 1][8] = bit
      else mgrid[size - 15 + i][8] = bit

      if (i < 8) mgrid[8][size - 1 - i] = bit
      else if (i === 8) mgrid[8][7] = bit
      else mgrid[8][14 - i] = bit
    }
    return mgrid
  }

  let bestGrid = applyMask(0)
  let bestScore = Number.MAX_SAFE_INTEGER
  for (let m = 0; m < 8; m += 1) {
    const g = applyMask(m)
    let dark = 0
    let score = 0
    for (let r = 0; r < size; r += 1) {
      let run = 1
      for (let c = 0; c < size; c += 1) {
        if (g[r][c]) dark += 1
        if (c > 0) {
          if (g[r][c] === g[r][c - 1]) {
            run += 1
            if (run === 5) score += 3
            else if (run > 5) score += 1
          } else {
            run = 1
          }
        }
      }
    }
    score += Math.abs(Math.floor((dark * 100) / (size * size)) - 50) * 2
    if (score < bestScore) {
      bestScore = score
      bestGrid = g
    }
  }
  return bestGrid
}

export function renderQrSvgString(text: string, sizePx = 220): string {
  const mat = encodeQrMatrix(text)
  const n = mat.length
  const quiet = 4
  const total = n + quiet * 2
  const parts: string[] = []
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (mat[r][c]) {
        parts.push(`M${c + quiet},${r + quiet}h1v1h-1z`)
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${sizePx}" height="${sizePx}" shape-rendering="crispEdges" role="img" aria-label="QR Code"><rect width="${total}" height="${total}" fill="#ffffff"/><path d="${parts.join('')}" fill="#0f172a"/></svg>`
}
