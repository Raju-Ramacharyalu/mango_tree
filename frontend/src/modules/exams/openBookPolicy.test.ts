import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

function walkTsxFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...walkTsxFiles(full))
    else if (entry.isFile() && entry.name.endsWith('.tsx')) out.push(full)
  }
  return out
}

describe('Open Book dropdown policy (modules/exams)', () => {
  it('enforces zero native <select> elements across the entire Exams module', () => {
    const examsRoot = __dirname
    const violations: string[] = []
    for (const file of walkTsxFiles(examsRoot)) {
      const content = fs.readFileSync(file, 'utf-8')
      if (/<select\b/.test(content)) {
        violations.push(path.relative(examsRoot, file))
      }
    }
    expect(violations).toEqual([])
  })
})
