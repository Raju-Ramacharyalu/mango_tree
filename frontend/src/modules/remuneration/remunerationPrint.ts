import {
  escapeHtml,
  fetchInstitutionBranding,
  openBrandedPrintWindow,
  renderBrandedHeaderHtml,
  renderWatermarkHtml,
} from '@/modules/exams/printBranding'
import type { RemunerationBillItemRow, RemunerationBillRow } from './types'

export async function printRemunerationVoucherPdf(params: {
  institutionId: string
  institutionName: string
  cycleCode: string
  bill: RemunerationBillRow
  items: RemunerationBillItemRow[]
}): Promise<void> {
  const { institutionId, institutionName, cycleCode, bill, items } = params
  const branding = await fetchInstitutionBranding(institutionId, institutionName)

  const rowsHtml = items
    .map(
      (it, idx) => `
      <tr>
        <td style="text-align:center">${idx + 1}</td>
        <td><strong>${escapeHtml(it.duty_category.replace(/_/g, ' '))}</strong><br/><span style="font-size:10px;color:#475569">${escapeHtml(it.description)}</span></td>
        <td style="text-align:center">${Number(it.quantity)}</td>
        <td style="text-align:right">₹${Number(it.unit_rate).toFixed(2)}</td>
        <td style="text-align:right">₹${Number(it.allowance_amount).toFixed(2)}</td>
        <td style="text-align:right;font-weight:700">₹${Number(it.line_total).toFixed(2)}</td>
      </tr>`
    )
    .join('')

  openBrandedPrintWindow({
    title: `${bill.bill_number}_${bill.payee_name}`,
    landscape: false,
    branding,
    watermarkMode: 'fixed',
    bodyHtml: `
      ${renderWatermarkHtml(branding, 'per-page')}
      ${renderBrandedHeaderHtml(
        branding,
        'EXAMINATION REMUNERATION & HONORARIUM VOUCHER',
        `Exam Cycle: ${cycleCode} · Payee Category: ${bill.payee_type}`
      )}
      <div class="meta">
        <span><strong>Bill No:</strong> ${escapeHtml(bill.bill_number)}</span>
        <span><strong>Status:</strong> ${escapeHtml(bill.status.replace(/_/g, ' '))}</span>
        <span><strong>Date:</strong> ${escapeHtml(bill.created_at.slice(0, 10))}</span>
      </div>
      <table>
        <tbody>
          <tr>
            <th style="width:150px">Payee Name</th>
            <td><strong>${escapeHtml(bill.payee_name)}</strong> ${bill.payee_code ? `(${escapeHtml(bill.payee_code)})` : ''}</td>
            <th style="width:130px">Designation</th>
            <td>${escapeHtml(bill.designation ?? '—')}</td>
          </tr>
          <tr>
            <th>Dept / College</th>
            <td>${escapeHtml(bill.department_or_college ?? '—')}</td>
            <th>Phone / Email</th>
            <td>${escapeHtml(bill.phone ?? '—')}${bill.email ? ` · ${escapeHtml(bill.email)}` : ''}</td>
          </tr>
          <tr>
            <th>Bank &amp; IFSC</th>
            <td>${escapeHtml(bill.bank_name ?? '—')} ${bill.bank_ifsc ? `· IFSC: ${escapeHtml(bill.bank_ifsc)}` : ''}</td>
            <th>Account / PAN</th>
            <td>${escapeHtml(bill.bank_account_no ?? '—')} ${bill.pan_number ? `· PAN: ${escapeHtml(bill.pan_number)}` : ''}</td>
          </tr>
        </tbody>
      </table>
      <table>
        <thead>
          <tr>
            <th style="width:36px">#</th>
            <th>Duty / Particulars</th>
            <th style="width:55px;text-align:center">Qty</th>
            <th style="width:80px;text-align:right">Rate</th>
            <th style="width:80px;text-align:right">TA/DA</th>
            <th style="width:90px;text-align:right">Amount</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
          <tr>
            <td colspan="5" style="text-align:right"><strong>Gross + Allowance</strong></td>
            <td style="text-align:right;font-weight:700">₹${(Number(bill.gross_amount) + Number(bill.allowance_amount)).toFixed(2)}</td>
          </tr>
          ${
            Number(bill.deduction_amount) > 0
              ? `<tr><td colspan="5" style="text-align:right">Less: TDS / Deductions</td><td style="text-align:right">-₹${Number(bill.deduction_amount).toFixed(2)}</td></tr>`
              : ''
          }
          <tr style="background:#f8fafc">
            <td colspan="5" style="text-align:right;font-size:12px"><strong>NET PAYABLE AMOUNT</strong></td>
            <td style="text-align:right;font-size:13px;font-weight:800">₹${Number(bill.net_payable).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
          </tr>
        </tbody>
      </table>
      ${
        bill.payment_reference
          ? `<p style="font-size:10px;margin-top:8px"><strong>Payment Settlement:</strong> ${escapeHtml(bill.payment_mode ?? 'NEFT')} · Ref: ${escapeHtml(bill.payment_reference)} (${escapeHtml(bill.paid_at?.slice(0, 10) ?? '')})</p>`
          : ''
      }
      <div class="signatures" style="margin-top:44px">
        <div class="sig-col"><div class="sig-img-wrap"></div><div class="sig-line"></div><span>Claimant / Examiner Signature</span></div>
        <div class="sig-col"><div class="sig-img-wrap"></div><div class="sig-line"></div><span>Verified by COE</span></div>
        <div class="sig-col"><div class="sig-img-wrap"></div><div class="sig-line"></div><span>Approved by Finance / Principal</span></div>
      </div>
    `,
  })
}
