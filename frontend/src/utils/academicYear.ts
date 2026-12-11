/**
 * Computes the default academic year label (e.g. "2026-27") from the current date.
 * Sessions starting May–December map to YYYY-(YY+1); January–April belong
 * to the ongoing (YYYY-1)-YY academic session.
 */
export function getDefaultAcademicYear(now: Date = new Date()): string {
  const year = now.getFullYear()
  const startYear = now.getMonth() >= 4 ? year : year - 1
  const endTwoDigit = String((startYear + 1) % 100).padStart(2, '0')
  return `${startYear}-${endTwoDigit}`
}
