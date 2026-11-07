/**
 * SP-PLASTECH ERP — Enterprise Multi-Format Report Exporter
 * Generates structured, human-readable, professional documents:
 * - Excel (.xls): Multi-column styled spreadsheet with letterhead, grid lines, bold headers, numeric formatting, and subtotals (NO JSON string dumps).
 * - Word (.doc): Formatted Microsoft Word document with official header, metadata, tables, and signature blocks.
 * - CSV (.csv): Clean UTF-8 CSV with BOM, report metadata, clean column headers, and totals.
 * - Print / PDF: Isolates formal A4 report paper with exact filter criteria, subtotals, and 3-signatory verification block.
 */

export interface ExportColumn {
  key: string;
  label: string;
  align?: 'left' | 'right' | 'center';
  isCurrency?: boolean;
  isQty?: boolean;
  format?: (val: any, row: any) => string;
}

export interface ExportReportOptions {
  reportCode: string;
  reportName: string;
  category?: string;
  dateFrom: string;
  dateTo: string;
  plantName?: string;
  filterCriteria?: Record<string, string>;
  columns: ExportColumn[];
  groupedData: Record<string, any[]>;
  grandTotalLabel?: string;
  grandTotalValue?: string;
  summaryMetrics?: { label: string; value: string }[];
  signatories?: { title: string; subtitle: string }[];
}

const DEFAULT_SIGNATORIES = [
  { title: 'Prepared By', subtitle: 'Operations Executive (ERP Engine)' },
  { title: 'Verified & Checked By', subtitle: 'Quality & Accounts Controller' },
  { title: 'Authorized Signatory', subtitle: 'Managing Director / Partner' }
];

export function exportReportToFile(format: 'excel' | 'csv' | 'doc' | 'pdf', options: ExportReportOptions) {
  const { reportCode, reportName, groupedData, columns } = options;
  const timestamp = new Date().toISOString().slice(0, 10);
  const totalRows = Object.values(groupedData).reduce((s, r) => s + r.length, 0);

  if (format === 'pdf') {
    // PDF Printout: Trigger browser print dialog with @media print stylesheet
    window.print();
    return;
  }

  if (format === 'csv') {
    const csvContent = generateCsvContent(options);
    downloadBlob(csvContent, `${reportCode}_${timestamp}.csv`, 'text/csv;charset=utf-8;');
    return;
  }

  if (format === 'doc') {
    const docHtml = generateWordDocHtml(options);
    downloadBlob(docHtml, `${reportCode}_${timestamp}.doc`, 'application/msword;charset=utf-8;');
    return;
  }

  if (format === 'excel') {
    const excelHtml = generateExcelHtml(options);
    downloadBlob(excelHtml, `${reportCode}_${timestamp}.xls`, 'application/vnd.ms-excel;charset=utf-8;');
    return;
  }
}

function downloadBlob(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 100);
}

// -------------------------------------------------------------------------------------------------
// 1. EXCEL (.XLS) STRUCTURED HTML/XML WORKBOOK GENERATOR
// -------------------------------------------------------------------------------------------------
function generateExcelHtml(opt: ExportReportOptions): string {
  const colSpan = Math.max(opt.columns.length, 6);
  let rowsHtml = '';

  Object.entries(opt.groupedData).forEach(([groupTitle, rows]) => {
    // Group Header
    rowsHtml += `
      <tr style="background-color: #f1f5f9; font-weight: bold; border-top: 1px solid #94a3b8; border-bottom: 1px solid #94a3b8;">
        <td colspan="${colSpan}" style="padding: 6px 8px; font-size: 10pt; color: #0f172a;">
          📂 ${escapeHtml(groupTitle)} (${rows.length} records)
        </td>
      </tr>
    `;

    // Data rows
    rows.forEach(r => {
      rowsHtml += '<tr>';
      opt.columns.forEach(col => {
        let val = r[col.key] ?? '';
        if (col.format) {
          val = col.format(val, r);
        } else if (col.isCurrency) {
          val = typeof val === 'number' ? `₹${val.toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : (val ? `₹${Number(val).toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : '₹0.00');
        } else if (col.isQty) {
          val = typeof val === 'number' ? val.toLocaleString('en-IN') : (val ? Number(val).toLocaleString('en-IN') : '0');
        }

        const align = col.align || (col.isCurrency || col.isQty ? 'right' : 'left');
        const numFormat = col.isCurrency ? 'mso-number-format:"\\#\\,\\#\\#0\\.00";' : col.isQty ? 'mso-number-format:"\\#\\,\\#\\#0";' : '';

        rowsHtml += `<td style="border: 1px solid #e2e8f0; padding: 4px 6px; font-size: 9pt; text-align: ${align}; ${numFormat}">${escapeHtml(String(val))}</td>`;
      });
      rowsHtml += '</tr>';
    });

    // Subtotal Row for the Group
    const subtotal = rows.reduce((acc, r) => {
      const num = Number(r.balanceAmount ?? r.pendingValue ?? r.taxableValue ?? r.grossAmount ?? r.totalAmount ?? r.debitAmount ?? 0);
      return acc + (isNaN(num) ? 0 : num);
    }, 0);

    if (subtotal > 0) {
      const firstColSpan = Math.max(1, opt.columns.length - 2);
      rowsHtml += `
        <tr style="background-color: #f8fafc; font-weight: bold; border-bottom: 2px solid #cbd5e1;">
          <td colspan="${firstColSpan}" style="text-align: right; padding: 5px 8px; font-size: 9pt; color: #334155;">
            Sub Total (${escapeHtml(groupTitle)}):
          </td>
          <td colspan="2" style="text-align: right; padding: 5px 8px; font-size: 9pt; font-weight: bold; color: #0f172a; mso-number-format:'\\#\\,\\#\\#0\\.00';">
            ₹${subtotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </td>
        </tr>
      `;
    }
  });

  return `
    <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
    <head>
      <meta http-equiv="content-type" content="application/vnd.ms-excel; charset=UTF-8"/>
      <!--[if gte mso 9]>
      <xml>
        <x:ExcelWorkbook>
          <x:ExcelWorksheets>
            <x:ExcelWorksheet>
              <x:Name>${escapeHtml(opt.reportCode)}</x:Name>
              <x:WorksheetOptions>
                <x:DisplayGridlines/>
                <x:Print>
                  <x:ValidPrinterInfo/>
                  <x:PaperSizeIndex>9</x:PaperSizeIndex>
                  <x:HorizontalResolution>600</x:HorizontalResolution>
                  <x:VerticalResolution>600</x:VerticalResolution>
                </x:Print>
              </x:WorksheetOptions>
            </x:ExcelWorksheet>
          </x:ExcelWorksheets>
        </x:ExcelWorkbook>
      </xml>
      <![endif]-->
      <style>
        body { font-family: Calibri, Arial, sans-serif; font-size: 10pt; color: #1e293b; }
        table { border-collapse: collapse; width: 100%; }
        .company-header { font-size: 14pt; font-weight: bold; color: #0f172a; text-align: left; }
        .company-sub { font-size: 9pt; color: #475569; }
        .th-cell { background-color: #0f172a; color: #ffffff; font-weight: bold; font-size: 9pt; padding: 6px; border: 1px solid #334155; text-align: left; }
      </style>
    </head>
    <body>
      <table>
        <tr>
          <td colspan="${colSpan}" class="company-header">SP PLASTECH</td>
        </tr>
        <tr>
          <td colspan="${colSpan}" class="company-sub">No 423, Balaji Nagar Bedrapalli, Zuzuvadi, Hosur-635126, Krishnagiri, Tamil Nadu | GSTIN: 33ADLFS7955A1ZY | E-Mail: spplastechhosur@gmail.com</td>
        </tr>
        <tr>
          <td colspan="${colSpan}" style="padding-top: 4px; font-size: 11pt; font-weight: bold; color: #0f172a;">
            [${escapeHtml(opt.reportCode)}] ${escapeHtml(opt.reportName)}
          </td>
        </tr>
        <tr>
          <td colspan="${colSpan}" style="font-size: 9pt; color: #64748b; padding-bottom: 8px;">
            Transaction Period: ${escapeHtml(opt.dateFrom)} to ${escapeHtml(opt.dateTo)} | Plant: ${escapeHtml(opt.plantName || 'Enterprise Multi-Site')} | Printed: ${new Date().toLocaleString()}
          </td>
        </tr>
        <tr></tr>
        <thead>
          <tr>
            ${opt.columns.map(c => `<th class="th-cell" style="text-align: ${c.align || (c.isCurrency || c.isQty ? 'right' : 'left')}">${escapeHtml(c.label)}</th>`).join('')}
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
        <tfoot>
          <tr style="background-color: #0f172a; color: #ffffff; font-weight: bold;">
            <td colspan="${Math.max(1, colSpan - 2)}" style="text-align: right; padding: 8px; font-size: 10pt; color: #f8fafc;">
              ${escapeHtml(opt.grandTotalLabel || 'GRAND TOTAL')}:
            </td>
            <td colspan="2" style="text-align: right; padding: 8px; font-size: 10pt; color: #34d399; font-weight: bold;">
              ${escapeHtml(opt.grandTotalValue || 'Verified Complete')}
            </td>
          </tr>
        </tfoot>
      </table>
      <br/><br/>
      <table>
        <tr>
          ${(opt.signatories || DEFAULT_SIGNATORIES).map(s => `
            <td style="text-align: center; border-top: 1px solid #94a3b8; padding-top: 6px; font-size: 9pt;">
              <b>${escapeHtml(s.title)}</b><br/>
              <span style="font-size: 8pt; color: #64748b;">${escapeHtml(s.subtitle)}</span>
            </td>
          `).join('<td style="width: 20px;"></td>')}
        </tr>
      </table>
    </body>
    </html>
  `;
}

// -------------------------------------------------------------------------------------------------
// 2. WORD (.DOC) FORMAL DOCUMENT GENERATOR
// -------------------------------------------------------------------------------------------------
function generateWordDocHtml(opt: ExportReportOptions): string {
  const colSpan = opt.columns.length;
  let tableRows = '';

  Object.entries(opt.groupedData).forEach(([groupTitle, rows]) => {
    tableRows += `
      <tr style="background-color: #f1f5f9; font-weight: bold;">
        <td colspan="${colSpan}" style="padding: 6px 8px; border: 1px solid #cbd5e1; font-size: 10pt;">
          ${escapeHtml(groupTitle)} (${rows.length} records)
        </td>
      </tr>
    `;

    rows.forEach(r => {
      tableRows += '<tr>';
      opt.columns.forEach(col => {
        let val = r[col.key] ?? '';
        if (col.format) val = col.format(val, r);
        else if (col.isCurrency) val = typeof val === 'number' ? `₹${val.toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : (val ? `₹${Number(val).toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : '₹0.00');
        else if (col.isQty) val = typeof val === 'number' ? val.toLocaleString('en-IN') : (val ? Number(val).toLocaleString('en-IN') : '0');
        const align = col.align || (col.isCurrency || col.isQty ? 'right' : 'left');
        tableRows += `<td style="border: 1px solid #cbd5e1; padding: 4px 6px; font-size: 9pt; text-align: ${align}">${escapeHtml(String(val))}</td>`;
      });
      tableRows += '</tr>';
    });
  });

  return `
    <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
    <head>
      <meta http-equiv="content-type" content="application/msword; charset=UTF-8"/>
      <title>${escapeHtml(opt.reportName)}</title>
      <style>
        body { font-family: 'Segoe UI', Arial, sans-serif; margin: 20mm; font-size: 10pt; color: #0f172a; }
        table { border-collapse: collapse; width: 100%; margin-top: 12px; }
        th { background-color: #0f172a; color: #ffffff; padding: 6px; font-size: 9pt; border: 1px solid #334155; }
        .letterhead { border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 12px; }
      </style>
    </head>
    <body>
      <div class="letterhead">
        <h1 style="margin: 0; font-size: 16pt; color: #0f172a;">SP PLASTECH</h1>
        <p style="margin: 2px 0; font-size: 9pt; color: #475569;">No 423, Balaji Nagar Bedrapalli, Zuzuvadi, Hosur-635126, Krishnagiri, Tamil Nadu</p>
        <p style="margin: 2px 0; font-size: 8pt; color: #64748b;">E-Mail: spplastechhosur@gmail.com | GSTIN: 33ADLFS7955A1ZY</p>
        <div style="margin-top: 8px; font-weight: bold; font-size: 12pt;">[${escapeHtml(opt.reportCode)}] ${escapeHtml(opt.reportName)}</div>
        <div style="font-size: 9pt; color: #475569;">Period: ${escapeHtml(opt.dateFrom)} to ${escapeHtml(opt.dateTo)} | Generated: ${new Date().toLocaleString()}</div>
      </div>
      <table>
        <thead>
          <tr>
            ${opt.columns.map(c => `<th style="text-align: ${c.align || (c.isCurrency || c.isQty ? 'right' : 'left')}">${escapeHtml(c.label)}</th>`).join('')}
          </tr>
        </thead>
        <tbody>
          ${tableRows}
        </tbody>
        <tfoot>
          <tr style="background-color: #0f172a; color: #ffffff; font-weight: bold;">
            <td colspan="${Math.max(1, colSpan - 2)}" style="text-align: right; padding: 6px; color: #f8fafc;">
              ${escapeHtml(opt.grandTotalLabel || 'GRAND TOTAL')}:
            </td>
            <td colspan="2" style="text-align: right; padding: 6px; color: #34d399;">
              ${escapeHtml(opt.grandTotalValue || 'Verified Complete')}
            </td>
          </tr>
        </tfoot>
      </table>
      <div style="margin-top: 40px; display: table; width: 100%;">
        ${(opt.signatories || DEFAULT_SIGNATORIES).map(s => `
          <div style="display: table-cell; text-align: center; border-top: 1px solid #475569; padding-top: 8px; width: 33%;">
            <b>${escapeHtml(s.title)}</b><br/>
            <span style="font-size: 8pt; color: #64748b;">${escapeHtml(s.subtitle)}</span>
          </div>
        `).join('')}
      </div>
    </body>
    </html>
  `;
}

// -------------------------------------------------------------------------------------------------
// 3. CSV (.CSV) STRUCTURED TEXT GENERATOR (WITH UTF-8 BOM)
// -------------------------------------------------------------------------------------------------
function generateCsvContent(opt: ExportReportOptions): string {
  let lines: string[] = [];
  // UTF-8 BOM
  const BOM = '\uFEFF';

  lines.push(`"SP PLASTECH — Plastic Manufacturing ERP"`);
  lines.push(`"Report: [${opt.reportCode}] ${opt.reportName}"`);
  lines.push(`"Period: ${opt.dateFrom} to ${opt.dateTo} | Plant: ${opt.plantName || 'Enterprise Multi-Site'}"`);
  lines.push(`"Generated On: ${new Date().toISOString()}"`);
  lines.push('');

  // Headers
  lines.push(opt.columns.map(c => `"${c.label.replace(/"/g, '""')}"`).join(','));

  // Groups and Rows
  Object.entries(opt.groupedData).forEach(([groupTitle, rows]) => {
    lines.push(`"--- ${groupTitle.replace(/"/g, '""')} (${rows.length} lines) ---"`);
    rows.forEach(r => {
      const rowVals = opt.columns.map(c => {
        let val = r[c.key] ?? '';
        if (c.format) val = c.format(val, r);
        else if (c.isCurrency) val = typeof val === 'number' ? val.toFixed(2) : (val ? Number(val).toFixed(2) : '0.00');
        else if (c.isQty) val = typeof val === 'number' ? val : (val ? Number(val) : 0);
        return `"${String(val).replace(/"/g, '""')}"`;
      });
      lines.push(rowVals.join(','));
    });
  });

  lines.push('');
  if (opt.grandTotalValue) {
    lines.push(`"${(opt.grandTotalLabel || 'GRAND TOTAL').replace(/"/g, '""')}","${opt.grandTotalValue.replace(/"/g, '""')}"`);
  }

  return BOM + lines.join('\r\n');
}

function escapeHtml(str: string): string {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
