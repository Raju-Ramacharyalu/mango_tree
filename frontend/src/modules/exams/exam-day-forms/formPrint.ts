import type { ExamCycle, ExamRoomAllotmentRun } from '@/types/exams'
import {
  escapeHtml,
  fetchInstitutionBranding,
  openBrandedPrintWindow,
  renderBrandedHeaderHtml,
  renderWatermarkHtml,
} from '../printBranding'
import {
  formatExamDateDmy,
  formatExamMonthYear,
  groupUsnsBySeriesPrefix,
  inferDegreeLabel,
  inferSemesterFromCourseCode,
  pad2,
  type FormARollupRow,
  type FormBSheetChunk,
} from './formHelpers'

export async function printOfficialFormB(params: {
  institutionId: string
  institutionName: string
  cycle: ExamCycle
  run: ExamRoomAllotmentRun
  chunks: FormBSheetChunk[]
  examTimeLabel: string
  targetRowsPerSheet: number
  padBlankRows: boolean
}): Promise<void> {
  const {
    institutionId,
    institutionName,
    cycle,
    run,
    chunks,
    examTimeLabel,
    targetRowsPerSheet,
    padBlankRows,
  } = params
  const branding = await fetchInstitutionBranding(institutionId, institutionName)
  const dateDmy = formatExamDateDmy(run.exam_date)
  const monthYear = formatExamMonthYear(run.exam_date)

  const pagesHtml = chunks
    .map((chunk) => {
      const degree = inferDegreeLabel(chunk.program_name, chunk.program_code)
      const sem = inferSemesterFromCourseCode(chunk.effective_course_code)
      const seatRange =
        chunk.firstUsn === chunk.lastUsn
          ? chunk.firstUsn
          : `${chunk.firstUsn} TO ${chunk.lastUsn}`

      const rowCount = padBlankRows
        ? Math.max(targetRowsPerSheet, chunk.seats.length)
        : Math.max(1, chunk.seats.length)

      // Auto-scale row height & font size so 10..35 rows always fit cleanly on 1 A4 page
      const rowHeightPx = rowCount <= 20 ? 22 : rowCount <= 25 ? 19 : rowCount <= 30 ? 16.5 : 14.5
      const cellFontPx = rowCount <= 20 ? 10.2 : rowCount <= 25 ? 9.5 : rowCount <= 30 ? 8.8 : 8.2

      const gridRows: string[] = []
      for (let i = 0; i < rowCount; i += 1) {
        const s = chunk.seats[i]
        gridRows.push(`<tr style="height:${rowHeightPx}px">
          <td class="usn-cell" style="font-size:${cellFontPx}px">${s ? escapeHtml(s.student_reg_no) : '&nbsp;'}</td>
          <td class="center-cell" style="font-size:${cellFontPx}px">${s && s.booklet_number ? escapeHtml(s.booklet_number) : ''}</td>
          <td></td>
          <td></td>
          <td></td>
        </tr>`)
      }

      const roomPartTag =
        chunk.roomPartTotal > 1 ? ` <span class="part-pill">Pt ${chunk.roomPartIndex}/${chunk.roomPartTotal}</span>` : ''

      return `<section class="page">
        ${renderWatermarkHtml(branding, 'per-page')}
        <div class="doc-body form-b-wrap">
          <div class="form-b-top-tag">FORM B</div>
          ${renderBrandedHeaderHtml(
            branding,
            "ATTENDANCE & ROOM SUPERINTENDENT'S / EXAMINER'S REPORT (In Triplicate)",
            `${cycle.name} (${cycle.code})`
          )}

          <table class="meta-tbl">
            <tbody>
              <tr>
                <td style="width:20%"><strong>Program:</strong> ${escapeHtml(degree)}</td>
                <td style="width:13%"><strong>Sem:</strong> ${escapeHtml(sem)}</td>
                <td style="width:27%"><strong>Examination:</strong> ${escapeHtml(monthYear || cycle.code)}</td>
                <td style="width:40%;text-align:center;background:#f8fafc">
                  <span class="box-label">Block / Room No.:</span>
                  <span class="code-box">${escapeHtml(chunk.room_number)}</span>${roomPartTag}
                  <span style="margin-left:6px;font-weight:700;font-size:10px">${chunk.sheetIndex} OF ${chunk.sheetTotal}</span>
                </td>
              </tr>
              <tr>
                <td colspan="3"><strong>Branch / Program:</strong> ${escapeHtml(chunk.program_name)} (${escapeHtml(chunk.program_code)})</td>
                <td style="text-align:center;background:#f8fafc">
                  <span class="box-label">Course Code:</span>
                  <span class="code-box">${escapeHtml(chunk.effective_course_code)}</span>
                </td>
              </tr>
              <tr>
                <td colspan="4"><strong>Course Title:</strong> ${escapeHtml(chunk.course_title)}</td>
              </tr>
              <tr>
                <td colspan="2"><strong>Centre:</strong> ${escapeHtml(branding.name)}</td>
                <td colspan="2"><strong>Seat No’s from:</strong> <span class="mono-bold">${escapeHtml(seatRange)}</span></td>
              </tr>
              <tr>
                <td colspan="2"><strong>Date:</strong> ${escapeHtml(dateDmy)}</td>
                <td colspan="2"><strong>Time:</strong> ${escapeHtml(examTimeLabel)}</td>
              </tr>
            </tbody>
          </table>

          <table class="grid-tbl">
            <thead>
              <tr>
                <th style="width:20%">Seat Number of the Candidate</th>
                <th style="width:24%">Answer Book / Main Drawing Sheet Number</th>
                <th style="width:22%">Signature of the Candidate</th>
                <th style="width:24%">Additional / Drawing / Graph Sheet Numbers</th>
                <th style="width:10%">Total</th>
              </tr>
            </thead>
            <tbody>
              ${gridRows.join('')}
            </tbody>
          </table>

          <div class="hall-box">
            <div class="hall-line"><strong>Seat Number of the candidates absent:</strong></div>
            <div class="hall-write-space"></div>
            <div class="hall-line"><strong>Seat Number of the candidates booked under Malpractice:</strong></div>
            <div class="hall-write-space"></div>
          </div>

          <div class="count-strip">
            <span><strong>Total Number of students:</strong> ${pad2(chunk.seats.length)}</span>
            <span><strong>Number of students present:</strong> ______________________</span>
          </div>

          <table class="sign-tbl">
            <thead>
              <tr>
                <th style="width:36%">Room Superintendent / Examiner – I</th>
                <th style="width:32%">Examiner – II</th>
                <th style="width:32%">Deputy Chief Superintendent</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <div class="sign-line">Signature with date: ___________________</div>
                  <div class="sign-line">Name: ________________________________</div>
                  <div class="sign-line">Affiliation: ${escapeHtml(branding.name)}</div>
                </td>
                <td>
                  <div class="sign-line">Signature with date: _______________</div>
                  <div class="sign-line">Name: ____________________________</div>
                  <div class="sign-line">&nbsp;</div>
                </td>
                <td style="vertical-align:bottom;text-align:center;padding-bottom:8px">
                  <div class="sign-line">Signature with date &amp; seal</div>
                </td>
              </tr>
            </tbody>
          </table>

          <div class="form-note">
            <strong>NOTE:</strong> 1. Separate sheets to be used for each course &amp; branch. 2. Hand over signed Form B along with answer scripts to the Chief Superintendent / COE Control Room immediately after the examination.
          </div>
        </div>
      </section>`
    })
    .join('')

  openBrandedPrintWindow({
    title: `${cycle.code}_${run.exam_date}_FormB`,
    landscape: false,
    branding,
    watermarkMode: 'per-page',
    extraCss: `
      .form-b-wrap { font-size: 10px; position: relative; }
      .form-b-top-tag { text-align: right; font-size: 13px; font-weight: 800; letter-spacing: 0.6px; margin-bottom: 2px; }
      .meta-tbl { width: 100%; border-collapse: collapse; margin-bottom: 5px; font-size: 9.8px; }
      .meta-tbl td { border: 1px solid #334155; padding: 2.5px 6px; }
      .box-label { font-size: 8.8px; font-weight: 700; text-transform: uppercase; color: #334155; margin-right: 4px; }
      .code-box { display: inline-block; border: 1.5px solid #0f172a; padding: 1px 6px; font-family: monospace; font-weight: 800; font-size: 11px; background: #fff; }
      .part-pill { display: inline-block; margin-left: 4px; font-size: 8.5px; font-weight: 700; border: 1px solid #475569; padding: 0 4px; border-radius: 3px; }
      .mono-bold { font-family: monospace; font-weight: 700; }
      .grid-tbl { width: 100%; border-collapse: collapse; margin-bottom: 5px; font-size: 9.5px; }
      .grid-tbl th { border: 1px solid #1e293b; background: #f1f5f9; padding: 3.5px 4px; text-align: center; font-weight: 700; line-height: 1.15; }
      .grid-tbl td { border: 1px solid #334155; padding: 1px 5px; }
      .usn-cell { font-family: monospace; font-weight: 700; text-align: center; }
      .center-cell { text-align: center; font-family: monospace; }
      .hall-box { border: 1px solid #334155; padding: 4px 8px; margin-bottom: 5px; }
      .hall-line { font-size: 9.8px; margin-bottom: 2px; }
      .hall-write-space { border-bottom: 1px dotted #64748b; height: 16px; margin-bottom: 5px; }
      .count-strip { display: flex; justify-content: space-between; font-size: 10px; padding: 3px 6px; margin-bottom: 5px; border: 1px solid #334155; background: #f8fafc; }
      .sign-tbl { width: 100%; border-collapse: collapse; font-size: 9.2px; margin-bottom: 4px; }
      .sign-tbl th { border: 1px solid #334155; background: #f1f5f9; padding: 3px 5px; text-align: center; font-weight: 700; }
      .sign-tbl td { border: 1px solid #334155; padding: 5px 6px 4px; vertical-align: top; }
      .sign-line { margin-top: 7px; }
      .form-note { font-size: 8.3px; color: #334155; line-height: 1.25; }
    `,
    bodyHtml: pagesHtml,
  })
}

export async function printOfficialFormA(params: {
  institutionId: string
  institutionName: string
  cycle: ExamCycle
  run: ExamRoomAllotmentRun
  rows: FormARollupRow[]
  examTimeLabel: string
  inDuplicate: boolean
}): Promise<void> {
  const { institutionId, institutionName, cycle, run, rows, examTimeLabel, inDuplicate } = params
  const branding = await fetchInstitutionBranding(institutionId, institutionName)
  const dateDmy = formatExamDateDmy(run.exam_date)
  const copies = inDuplicate ? [1, 2] : [1]

  const renderUsnSeriesBlock = (usns: string[]): string => {
    if (usns.length === 0) return 'Nil'
    const groups = groupUsnsBySeriesPrefix(usns)
    return groups.map((g) => `<div class="usn-series">${escapeHtml(g.join(', '))}</div>`).join('')
  }

  const pagesHtml = rows
    .flatMap((r) =>
      copies.map((copyNo) => {
        const degree = inferDegreeLabel(r.program_name, r.program_code)
        const sem = inferSemesterFromCourseCode(r.effective_course_code)
        const examTypeLabel =
          (cycle.cycle_type || 'REGULAR').toUpperCase() === 'REGULAR'
            ? 'Semester End Examination'
            : cycle.name

        return `<section class="page">
          ${renderWatermarkHtml(branding, 'per-page')}
          <div class="doc-body form-a-wrap">
            ${renderBrandedHeaderHtml(
              branding,
              `FORM - A${inDuplicate ? ` (COPY ${copyNo} OF 2)` : ''}`,
              'CONSOLIDATED ATTENDANCE REPORT FOR PACKING OF ANSWER SCRIPTS (In Duplicate)'
            )}

            <table class="fa-meta">
              <tbody>
                <tr class="fa-strip">
                  <td style="width:18%;text-align:center"><strong>${escapeHtml(degree)}</strong></td>
                  <td style="width:30%;text-align:center"><strong>${escapeHtml(cycle.code)}</strong></td>
                  <td style="width:14%;text-align:center"><strong>Sem: ${escapeHtml(sem)}</strong></td>
                  <td style="width:38%;text-align:center"><strong>${escapeHtml(examTypeLabel)}</strong></td>
                </tr>
                <tr>
                  <td><strong>Branch / Program:</strong></td>
                  <td colspan="3" style="font-weight:700">${escapeHtml(r.program_name)} (${escapeHtml(r.program_code)})</td>
                </tr>
                <tr>
                  <td><strong>Course Title:</strong></td>
                  <td colspan="2">${escapeHtml(r.course_title)}${r.is_omr_exam ? ' <strong>(OMR)</strong>' : ''}</td>
                  <td style="text-align:center;background:#f8fafc">
                    <span class="fa-code-lbl">Course Code:</span>
                    <span class="fa-code-box">${escapeHtml(r.effective_course_code)}</span>
                  </td>
                </tr>
                <tr>
                  <td><strong>Date:</strong></td>
                  <td>${escapeHtml(dateDmy)}</td>
                  <td><strong>Time:</strong></td>
                  <td>${escapeHtml(examTimeLabel)}</td>
                </tr>
              </tbody>
            </table>

            <table class="fa-main">
              <thead>
                <tr>
                  <th style="width:84%;text-align:left">SEAT NUMBERS OF CANDIDATES PRESENT</th>
                  <th style="width:16%;text-align:center">COUNT</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td class="usn-box present-box">${renderUsnSeriesBlock(r.presentUsns)}</td>
                  <td class="cnt-cell">${pad2(r.presentUsns.length)}</td>
                </tr>
                <tr class="sec-hdr">
                  <td colspan="2">SEAT NUMBERS OF CANDIDATES ABSENT</td>
                </tr>
                <tr>
                  <td class="usn-box">${renderUsnSeriesBlock(r.absentUsns)}</td>
                  <td class="cnt-cell">${pad2(r.absentUsns.length)}</td>
                </tr>
                <tr class="sec-hdr">
                  <td colspan="2">SEAT NUMBERS OF CANDIDATES BOOKED UNDER MALPRACTICE</td>
                </tr>
                <tr>
                  <td class="usn-box">${renderUsnSeriesBlock(r.malpracticeUsns)}</td>
                  <td class="cnt-cell">${pad2(r.malpracticeUsns.length)}</td>
                </tr>
                <tr class="tot-row">
                  <td style="text-align:right">TOTAL REGISTERED CANDIDATES (Present + Absent + Malpractice)</td>
                  <td class="cnt-cell">${pad2(r.total)}</td>
                </tr>
              </tbody>
            </table>

            <div class="fa-sign-heading">Signatures with date:</div>
            <div class="fa-sign-row">
              <div class="fa-sign-col">
                <div class="fa-sign-line"></div>
                <div><strong>Deputy Chief Superintendent</strong></div>
              </div>
              <div class="fa-sign-col">
                <div class="fa-sign-line"></div>
                <div><strong>Chief Superintendent</strong></div>
              </div>
            </div>
          </div>
        </section>`
      })
    )
    .join('')

  openBrandedPrintWindow({
    title: `${cycle.code}_${run.exam_date}_FormA`,
    landscape: false,
    branding,
    watermarkMode: 'per-page',
    extraCss: `
      .form-a-wrap { font-size: 10.5px; }
      .fa-meta { width: 100%; border-collapse: collapse; margin-bottom: 10px; font-size: 10.5px; }
      .fa-meta td { border: 1px solid #1e293b; padding: 5px 7px; }
      .fa-strip td { background: #f1f5f9; }
      .fa-code-lbl { font-size: 9.5px; font-weight: 700; margin-right: 5px; }
      .fa-code-box { display: inline-block; border: 1.5px solid #0f172a; padding: 1px 8px; font-family: monospace; font-weight: 800; font-size: 12px; background: #fff; }
      .fa-main { width: 100%; border-collapse: collapse; margin-bottom: 18px; }
      .fa-main th, .fa-main td { border: 1px solid #1e293b; padding: 7px 9px; vertical-align: top; }
      .fa-main th { background: #e2e8f0; font-size: 10.5px; font-weight: 800; letter-spacing: 0.2px; }
      .sec-hdr td { background: #e2e8f0; font-size: 10.5px; font-weight: 800; padding: 5px 9px; }
      .usn-box { font-family: monospace; font-size: 10px; line-height: 1.55; min-height: 44px; }
      .present-box { min-height: 180px; }
      .usn-series + .usn-series { margin-top: 6px; padding-top: 5px; border-top: 1px dashed #cbd5e1; }
      .cnt-cell { text-align: center; vertical-align: middle !important; font-family: monospace; font-size: 15px; font-weight: 800; }
      .tot-row td { background: #f8fafc; font-weight: 700; font-size: 10px; }
      .fa-sign-heading { font-size: 10.5px; font-weight: 700; margin-top: 14px; margin-bottom: 36px; }
      .fa-sign-row { display: flex; justify-content: space-between; gap: 40px; padding: 0 12px; }
      .fa-sign-col { width: 42%; text-align: center; font-size: 10.5px; }
      .fa-sign-line { border-bottom: 1px solid #0f172a; margin-bottom: 6px; }
    `,
    bodyHtml: pagesHtml,
  })
}
