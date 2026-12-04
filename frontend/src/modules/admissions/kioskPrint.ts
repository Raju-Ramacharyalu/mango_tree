import {
  escapeHtml,
  fetchInstitutionBranding,
  openBrandedPrintWindow,
  renderBrandedHeaderHtml,
} from '@/modules/exams/printBranding'
import { renderQrSvgString } from './qrSvg'

export async function printKioskGateStandeePdf(params: {
  institutionId: string
  institutionName: string
  groupName: string | null
  collegesLine: string
  kioskUrl: string
  headline: string
  subheadline: string
}): Promise<void> {
  const { institutionId, institutionName, groupName, collegesLine, kioskUrl, headline, subheadline } = params
  const branding = await fetchInstitutionBranding(institutionId, institutionName)
  const qrSvg = renderQrSvgString(kioskUrl, 290)

  openBrandedPrintWindow({
    title: `Admissions_QR_Standee_${institutionName.replace(/\s+/g, '_')}`,
    landscape: false,
    branding,
    bodyHtml: `
      ${renderBrandedHeaderHtml(
        branding,
        headline || 'ZERO-WAIT ADMISSIONS SELF-REGISTRATION',
        groupName ? `${groupName} · ${collegesLine}` : collegesLine
      )}
      <div style="text-align:center;margin:18px auto 10px;max-width:620px">
        <p style="font-size:15px;font-weight:700;color:#1e293b;margin:0 0 6px">${escapeHtml(subheadline)}</p>
        <p style="font-size:12px;color:#475569;margin:0 0 18px">
          Skip the queue! Scan with your phone camera, fill in 60 seconds, and get your live Digital Token immediately.
        </p>

        <div style="display:inline-block;padding:18px;border:4px solid #312e81;border-radius:18px;background:#ffffff;box-shadow:0 6px 20px rgba(15,23,42,0.08)">
          ${qrSvg}
          <div style="margin-top:10px;font-family:monospace;font-size:11px;font-weight:700;color:#312e81;word-break:break-all;max-width:300px">
            ${escapeHtml(kioskUrl)}
          </div>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:20px 0 16px">
        <div style="border:2px solid #10b981;border-radius:10px;padding:10px;background:#ecfdf5">
          <div style="font-size:11px;font-weight:800;color:#065f46;text-transform:uppercase">Green Lane · Fast Track</div>
          <div style="font-size:10.5px;color:#064e3b;margin-top:4px">
            KEA / COMEDK / PGCET / BU Merit seat already allotted — instant verification &amp; Temp ID.
          </div>
        </div>
        <div style="border:2px solid #0ea5e9;border-radius:10px;padding:10px;background:#f0f9ff">
          <div style="font-size:11px;font-weight:800;color:#075985;text-transform:uppercase">Blue Lane · Explore</div>
          <div style="font-size:10.5px;color:#0c4a6e;margin-top:4px">
            Campus tour, branch &amp; cutoff discussion, lab visit, hostel &amp; bus info before option entry.
          </div>
        </div>
        <div style="border:2px solid #f59e0b;border-radius:10px;padding:10px;background:#fffbeb">
          <div style="font-size:11px;font-weight:800;color:#92400e;text-transform:uppercase">Amber Lane · Direct Seat</div>
          <div style="font-size:10.5px;color:#78350f;margin-top:4px">
            Direct / Management / NRI seat enquiry &amp; immediate counseling with Admissions Desk.
          </div>
        </div>
      </div>

      <div style="border-top:1px dashed #cbd5e1;padding-top:10px;display:flex;justify-content:space-between;font-size:10.5px;color:#475569">
        <span><strong>Step 1:</strong> Scan QR &amp; pick lane</span>
        <span><strong>Step 2:</strong> Enter details (60 sec)</span>
        <span><strong>Step 3:</strong> Watch Lobby TV for your Token</span>
      </div>
    `,
  })
}
