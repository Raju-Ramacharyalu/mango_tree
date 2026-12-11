import {
  escapeHtml,
  fetchInstitutionBranding,
  openBrandedPrintWindow,
  renderBrandedHeaderHtml,
  renderWatermarkHtml,
} from '@/modules/exams/printBranding'
import type { PublicPaymentConfig } from './challanPrint'

export interface DemandLetterFeeHead {
  head_name?: string
  name?: string
  amount: number
  ledger_code?: string
}

export interface DemandLetterAllocation {
  academic_year: string
  usn: string
  student_name: string
  program_code: string
  admission_route: string
  study_year: number
  gross_amount: number
  concession_amount: number
  net_payable: number
  amount_paid: number
  balance_due: number
  fee_heads_snapshot_json: DemandLetterFeeHead[]
}

export async function printBankFeeDemandLetterPdf(params: {
  institutionId: string
  institutionName: string
  allocation: DemandLetterAllocation
  paymentConfig: PublicPaymentConfig | null
  bankAddressee?: string
}): Promise<void> {
  const { institutionId, institutionName, allocation, paymentConfig, bankAddressee } = params
  const branding = await fetchInstitutionBranding(institutionId, institutionName)
  const todayStr = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })

  const heads = (allocation.fee_heads_snapshot_json ?? []).filter((h) => Number(h.amount) > 0)
  const rowsHtml =
    heads.length > 0
      ? heads
          .map(
            (h, idx) => `
          <tr>
            <td style="text-align:center">${idx + 1}</td>
            <td>${escapeHtml(h.head_name || h.name || 'Academic Fee Head')}</td>
            <td style="text-align:right;font-family:monospace">₹${Number(h.amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
          </tr>`
          )
          .join('')
      : `<tr><td style="text-align:center">1</td><td>Annual Tuition &amp; Institutional Fees (${escapeHtml(allocation.admission_route)})</td><td style="text-align:right;font-family:monospace">₹${Number(allocation.gross_amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td></tr>`

  openBrandedPrintWindow({
    title: `Fee_Demand_Letter_${allocation.usn}_${allocation.academic_year}`,
    landscape: false,
    branding,
    watermarkMode: 'fixed',
    bodyHtml: `
      ${renderWatermarkHtml(branding, 'per-page')}
      ${renderBrandedHeaderHtml(
        branding,
        'BONAFIDE & ANNUAL FEE DEMAND CERTIFICATE (FOR EDUCATION LOAN)',
        `Academic Year: ${allocation.academic_year} · Issued on ${todayStr}`
      )}
      <div style="font-size:11px;line-height:1.55;margin:10px 0 12px 0">
        <p><strong>To:</strong> ${escapeHtml(bankAddressee?.trim() || 'The Branch Manager, Education Loan Processing Desk (Bank / Vidya Lakshmi Portal)')}</p>
        <p style="margin-top:8px">
          This is to certify that <strong>${escapeHtml(allocation.student_name)}</strong>
          (USN / Reg. No.: <strong>${escapeHtml(allocation.usn)}</strong>) is a bonafide student of this institution,
          enrolled in <strong>${escapeHtml(allocation.program_code)}</strong> — <strong>Year ${allocation.study_year}</strong>
          under the <strong>${escapeHtml(allocation.admission_route)}</strong> admission quota for the Academic Year
          <strong>${escapeHtml(allocation.academic_year)}</strong>.
        </p>
        <p style="margin-top:6px">
          The prescribed annual fee structure payable to the institution for Academic Year <strong>${escapeHtml(allocation.academic_year)}</strong> is detailed below:
        </p>
      </div>

      <table>
        <thead>
          <tr>
            <th style="width:42px;text-align:center">#</th>
            <th>Fee Particulars</th>
            <th style="width:140px;text-align:right">Amount (INR)</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
          ${
            Number(allocation.concession_amount) > 0
              ? `<tr><td colspan="2" style="text-align:right">Less: Institutional Concession / Waiver</td><td style="text-align:right;font-family:monospace">-₹${Number(allocation.concession_amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td></tr>`
              : ''
          }
          <tr style="background:#f8fafc">
            <td colspan="2" style="text-align:right;font-size:12px"><strong>TOTAL ANNUAL FEE PAYABLE</strong></td>
            <td style="text-align:right;font-family:monospace;font-size:12px;font-weight:800">₹${Number(allocation.net_payable).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
          </tr>
          <tr>
            <td colspan="2" style="text-align:right">Amount Already Paid by Student</td>
            <td style="text-align:right;font-family:monospace">₹${Number(allocation.amount_paid).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
          </tr>
          <tr style="background:#eef2ff">
            <td colspan="2" style="text-align:right;font-size:12px"><strong>BALANCE PAYABLE / ELIGIBLE FOR LOAN DISBURSEMENT</strong></td>
            <td style="text-align:right;font-family:monospace;font-size:13px;font-weight:800">₹${Number(allocation.balance_due).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
          </tr>
        </tbody>
      </table>

      <div style="margin-top:14px;border:1px solid #cbd5e1;border-radius:6px;padding:10px 12px;font-size:11px;background:#f8fafc">
        <p style="font-weight:700;margin-bottom:4px">INSTITUTION BANK ACCOUNT DETAILS (FOR DIRECT NEFT / RTGS DISBURSEMENT)</p>
        <table style="margin:0">
          <tbody>
            <tr>
              <th style="width:160px">Beneficiary Name</th>
              <td><strong>${escapeHtml(paymentConfig?.beneficiary_name || institutionName)}</strong></td>
            </tr>
            <tr>
              <th>Bank &amp; Branch</th>
              <td>${escapeHtml(paymentConfig?.bank_name || 'Confirm with Accounts Office')}${paymentConfig?.bank_branch ? ` · ${escapeHtml(paymentConfig.bank_branch)}` : ''}</td>
            </tr>
            <tr>
              <th>Account Number &amp; IFSC</th>
              <td style="font-family:monospace"><strong>${escapeHtml(paymentConfig?.account_number || '—')}</strong> · IFSC: <strong>${escapeHtml(paymentConfig?.ifsc_code || '—')}</strong></td>
            </tr>
            <tr>
              <th>Mandatory NEFT Narration</th>
              <td style="font-family:monospace">${escapeHtml(allocation.usn)} / ${escapeHtml(allocation.academic_year)} / EDU-LOAN</td>
            </tr>
          </tbody>
        </table>
      </div>

      <p style="font-size:10px;color:#475569;margin-top:10px">
        Note: Kindly remit the sanctioned loan amount directly to the institutional account above via NEFT/RTGS and share the UTR advice with the Accounts Office quoting the student's USN.
      </p>

      <div class="signatures" style="margin-top:46px">
        <div class="sig-col"><div class="sig-img-wrap"></div><div class="sig-line"></div><span>Accounts Officer</span></div>
        <div class="sig-col"><div class="sig-img-wrap"></div><div class="sig-line"></div><span>Principal / Authorized Signatory</span></div>
      </div>
    `,
  })
}
