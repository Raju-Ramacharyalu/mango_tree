import type {
  IaDescriptiveQuestion,
  IaOmrQuestion,
  IaQpAllocationRow,
  IaQpPattern,
  IaQuestionSet,
} from '@/types/qpVault'
import {
  escapeHtml,
  fetchInstitutionBranding,
  openBrandedPrintWindow,
  renderBrandedHeaderHtml,
  renderWatermarkHtml,
} from '@/modules/exams/printBranding'
import { KATEX_PRINT_HEAD_HTML, renderMathToHtmlString } from '@/modules/qp-vault/vaultCrypto'
import { computeScrutinyMetrics } from './helpers'

export async function printIaQuestionPaperPack(params: {
  institutionId: string
  institutionName: string
  allocation: IaQpAllocationRow
  activeSet: number
  qpPattern: IaQpPattern
  questionSet: IaQuestionSet
  coStatements: string
  facultyFullName: string
  includeScrutiny: boolean
}): Promise<void> {
  const {
    institutionId,
    institutionName,
    allocation,
    activeSet,
    qpPattern,
    questionSet,
    coStatements,
    facultyFullName,
    includeScrutiny,
  } = params

  const branding = await fetchInstitutionBranding(institutionId, institutionName)
  const setLetter = String.fromCharCode(64 + activeSet)
  const isOmr = qpPattern.startsWith('OMR')
  const { blooms, coMap } = computeScrutinyMetrics(questionSet, isOmr)

  let qpHtml = ''
  if (isOmr) {
    const mcqs = (questionSet as IaOmrQuestion[]).filter((q) => q.text.trim())
    qpHtml = `<table><thead><tr><th style="width:40px">Q</th><th>Question &amp; Options</th>${includeScrutiny ? '<th style="width:36px">Key</th>' : ''}<th style="width:42px">M</th></tr></thead><tbody>${mcqs
      .map(
        (q) =>
          `<tr><td style="text-align:center;font-weight:700">${q.qNum}</td><td>${renderMathToHtmlString(q.text)}${q.image ? `<br/><img src="${escapeHtml(q.image)}" style="max-height:90px" alt="" />` : ''}<br/><span style="font-size:10px">(A) ${renderMathToHtmlString(q.options.A)} &nbsp; (B) ${renderMathToHtmlString(q.options.B)} &nbsp; (C) ${renderMathToHtmlString(q.options.C)} &nbsp; (D) ${renderMathToHtmlString(q.options.D)}</span></td>${includeScrutiny ? `<td style="text-align:center;font-weight:700;color:#166534">${q.ans}</td>` : ''}<td style="text-align:center">${q.marks}</td></tr>`
      )
      .join('')}</tbody></table>`
  } else {
    const rowsHtml: string[] = []
    ;(questionSet as IaDescriptiveQuestion[]).forEach((q, qIdx) => {
      q.parts
        .filter((p) => p.text.trim())
        .forEach((p, pIdx) => {
          rowsHtml.push(
            `<tr><td style="text-align:center;font-weight:700">${pIdx === 0 ? `${q.qNum}.${p.id}` : p.id}</td><td>${renderMathToHtmlString(p.text)}${p.image ? `<br/><img src="${escapeHtml(p.image)}" style="max-height:105px" alt="" />` : ''}</td><td style="text-align:center">${escapeHtml(p.marks)}</td><td style="text-align:center">${escapeHtml(p.co)}</td><td style="text-align:center">${escapeHtml(p.blooms)}</td></tr>`
          )
        })
      if (qIdx === 0 || qIdx === 2 || qIdx === 4) {
        rowsHtml.push(`<tr><td colspan="5" style="text-align:center;font-weight:700;background:#f8fafc">OR</td></tr>`)
      }
    })
    qpHtml = `<table><thead><tr><th style="width:44px">Q.No</th><th>Question</th><th style="width:40px">M</th><th style="width:44px">CO</th><th style="width:44px">Lvl</th></tr></thead><tbody>${rowsHtml.join('')}</tbody></table>`
  }

  const coRows = Object.entries(coMap)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(
      ([co, info]) =>
        `<tr><td style="text-align:center;font-weight:700">${escapeHtml(info.qs.join(', '))}</td><td style="text-align:center;font-weight:700">${escapeHtml(co)}</td><td style="text-align:center">${escapeHtml(Array.from(info.lvls).join(', '))}</td></tr>`
    )
    .join('')

  const scrutinyPage = includeScrutiny
    ? `<section class="page">${renderWatermarkHtml(branding, 'per-page')}<div class="doc-body">
        ${renderBrandedHeaderHtml(branding, 'INTERNAL ASSESSMENT QUESTION PAPER SCRUTINIZER FORMAT', `${allocation.course_code} — ${allocation.course_title} (IA-${allocation.ia_number} · Set ${setLetter})`)}
        ${coRows ? `<table><thead><tr><th>Question Numbers</th><th>Mapped CO</th><th>Bloom's Levels</th></tr></thead><tbody>${coRows}</tbody></table>` : ''}
        <table><thead><tr><th colspan="6" style="text-align:center">Bloom's Cognitive Levels Covered (Auto-Counted)</th></tr></thead><tbody><tr>${(['L1', 'L2', 'L3', 'L4', 'L5', 'L6'] as const).map((l) => `<td style="text-align:center;font-weight:700">${l}: ${blooms[l]}</td>`).join('')}</tr></tbody></table>
        <table><thead><tr><th>Scrutiny Parameter</th><th style="width:90px;text-align:center">Observation</th></tr></thead><tbody>
          <tr><td>Questions set strictly within covered syllabus?</td><td style="text-align:center">YES / NO</td></tr>
          <tr><td>Properly mapped to COs and Bloom's cognitive levels?</td><td style="text-align:center">YES / NO</td></tr>
          <tr><td>Marks distribution and Autonomous format followed?</td><td style="text-align:center">YES / NO</td></tr>
        </tbody></table>
        <p style="font-size:10px"><strong>CO Statements:</strong><br/>${escapeHtml(coStatements).replace(/\n/g, '<br/>')}</p>
        <div class="signatures">
          <div class="sig-col"><div class="sig-img-wrap"></div><div class="sig-line"></div><span>Prepared By (${escapeHtml(facultyFullName)})</span></div>
          <div class="sig-col"><div class="sig-img-wrap"></div><div class="sig-line"></div><span>Module / PAC Scrutinizer</span></div>
          <div class="sig-col"><div class="sig-img-wrap"></div><div class="sig-line"></div><span>Academic Advisor / HOD</span></div>
        </div>
      </div></section>`
    : ''

  openBrandedPrintWindow({
    title: `IA${allocation.ia_number}_${allocation.course_code}_Set${setLetter}_${includeScrutiny ? 'SCRUTINY' : 'CLEAN'}`,
    landscape: false,
    branding,
    watermarkMode: 'per-page',
    headHtml: KATEX_PRINT_HEAD_HTML,
    bodyHtml: `<section class="page">${renderWatermarkHtml(branding, 'per-page')}<div class="doc-body">
      ${renderBrandedHeaderHtml(branding, `INTERNAL ASSESSMENT – ${allocation.ia_number}${isOmr ? ' (OMR)' : ''} (SET ${setLetter})`, `${allocation.course_code} — ${allocation.course_title} | Max Marks: 50 | Time: 90 mins`)}
      <div style="margin-bottom:8px"><table style="width:240px;margin:0"><tr><th style="width:42px;text-align:center">USN</th>${'<td></td>'.repeat(10)}</tr></table></div>
      ${qpHtml}
    </div></section>${scrutinyPage}`,
  })
}
