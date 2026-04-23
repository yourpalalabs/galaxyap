// =========================================
//  Galaxy-AP — Export: PDF & CSV
// =========================================

const Exporter = {

  downloadCSV(lender) {
    const rows = [];
    rows.push(['Galaxy Credit Cooperative - Amortization Schedule']);
    rows.push([]);
    rows.push(['Borrower:', lender.borrower_name]);
    rows.push(['Principal Amount:', lender.principal_amount]);
    rows.push(['PN No:', lender.pn_no]);
    rows.push(['Date Granted:', Utils.date(lender.date_granted)]);
    rows.push(['Maturity Date:', Utils.date(lender.maturity_date)]);
    rows.push(['Interest Rate:', lender.interest_rate + '%']);
    rows.push(['Terms:', Utils.formatTerms(lender.total_payments, lender.payment_interval)]);
    rows.push([]);
    rows.push(['TERM', 'DUE DATE', 'TOTAL AMORTIZATION', 'INTEREST', 'PRINCIPAL', 'OUTSTANDING BALANCE', 'STATUS']);

    (lender.schedule || []).forEach(row => {
      if (row.seq == 0) {
        rows.push(['Opening', Utils.date(row.due_date), '', '', '', row.outstanding_balance, '']);
      } else {
        rows.push([
          row.seq,
          Utils.date(row.due_date),
          row.total_amortization,
          row.interest,
          row.principal,
          row.outstanding_balance,
          (row.is_paid == 1) ? 'PAID' : 'UNPAID',
        ]);
      }
    });

    const sched = (lender.schedule || []).filter(r => r.seq > 0);
    rows.push([
      'TOTAL',
      sched.reduce((s,r) => s + parseFloat(r.total_amortization||0), 0).toFixed(2),
      sched.reduce((s,r) => s + parseFloat(r.interest||0), 0).toFixed(2),
      sched.reduce((s,r) => s + parseFloat(r.principal||0), 0).toFixed(2),
      '', '',
    ]);

    const csv = rows.map(r => r.map(c => `"${c}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Amortization_${lender.borrower_name.replace(/\s+/g,'_')}_${lender.pn_no}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    Utils.toast('CSV downloaded!', 'success');
  },

  downloadPDF(lender) {
    const win = window.open('', '_blank', 'width=900,height=700');
    const sched = lender.schedule || [];
    const scheduleRows = sched.map(row => {
      if (row.seq == 0) {
        return `<tr><td>Opening</td><td>${Utils.date(row.due_date)}</td><td>-</td><td>-</td><td>-</td>
          <td class="num">${Number(row.outstanding_balance).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2})}</td><td></td></tr>`;
      }
      return `<tr class="${row.is_paid == 1 ? 'paid-row' : ''}">
        <td>${row.seq}</td>
        <td>${Utils.date(row.due_date)}</td>
        <td class="num">${Number(row.total_amortization).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2})}</td>
        <td class="num">${Number(row.interest).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2})}</td>
        <td class="num">${Number(row.principal).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2})}</td>
        <td class="num">${row.outstanding_balance > 0 ? Number(row.outstanding_balance).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2}) : '-'}</td>
        <td>${row.is_paid == 1 ? '✓ PAID' : ''}</td>
      </tr>`;
    }).join('');

    const totals = sched.filter(r => r.seq > 0);
    const totalAmort    = totals.reduce((s,r) => s + parseFloat(r.total_amortization||0), 0);
    const totalInterest = totals.reduce((s,r) => s + parseFloat(r.interest||0), 0);
    const totalPrincipal= totals.reduce((s,r) => s + parseFloat(r.principal||0), 0);

    win.document.write(`<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<title>Amortization Schedule - ${lender.borrower_name}</title>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: "Helvetica Neue", Helvetica, Arial, sans-serif; font-size: 11px; color: #1a1a2e; padding: 30px; }
  .header { display: flex; align-items: flex-start; gap: 20px; margin-bottom: 18px; }
  .org-logo { width: 54px; height: 54px; border-radius: 12px; object-fit: cover; border: 1px solid #d7e2f0; flex-shrink: 0; }
  .org-info h1 { font-size: 16px; font-weight: 700; }
  .org-info p { font-size: 10px; color: #666; }
  .doc-title { text-align: center; font-size: 13px; font-weight: 700; letter-spacing: 2px; text-transform: uppercase; margin: 12px 0 18px; border-top: 2px solid #1a3a5c; border-bottom: 1px solid #ddd; padding: 8px 0; }
  .meta-grid { display: grid; grid-template-columns: repeat(3,1fr); gap: 8px 20px; margin-bottom: 18px; }
  .meta-label { font-size: 9px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px; color: #666; }
  .meta-value { font-size: 11px; font-weight: 700; color: #1a1a2e; margin-top: 2px; }
  table { width: 100%; border-collapse: collapse; }
  thead { background: #1a3a5c; color: white; }
  th { padding: 8px 10px; text-align: left; font-size: 9px; text-transform: uppercase; letter-spacing: 0.8px; }
  td { padding: 7px 10px; border-bottom: 1px solid #e8edf5; font-size: 10.5px; }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  tr:nth-child(even) { background: #f5f8ff; }
  tr.paid-row { opacity: 0.6; }
  tfoot tr { background: #1a3a5c !important; color: white; font-weight: 700; }
  tfoot td { border: none; }
  .signatures { display: grid; grid-template-columns: repeat(3,1fr); gap: 40px; margin-top: 40px; }
  .sig-item { text-align: center; }
  .sig-line { border-top: 1px solid #1a3a5c; padding-top: 6px; margin-top: 30px; }
  .sig-name { font-weight: 700; font-size: 11px; }
  .sig-role { font-size: 9px; color: #666; text-transform: uppercase; }
  @media print { body { padding: 15px; } }
</style>
</head>
<body>
<div class="header">
  <img class="org-logo" src="./image/GalaxyCC-Logo.png" alt="Galaxy Credit Cooperative Logo">
  <div class="org-info"><h1>Galaxy Credit Cooperative</h1><p>Davao City</p></div>
</div>
<div class="doc-title">Amortization Schedule</div>
<div class="meta-grid">
  <div><div class="meta-label">Borrower</div><div class="meta-value">${Utils.esc(lender.borrower_name)}</div></div>
  <div><div class="meta-label">Principal Amount</div><div class="meta-value">${Number(lender.principal_amount).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2})}</div></div>
  <div><div class="meta-label">PN No</div><div class="meta-value">${Utils.esc(lender.pn_no)}</div></div>
  <div><div class="meta-label">Date Granted</div><div class="meta-value">${Utils.date(lender.date_granted)}</div></div>
  <div><div class="meta-label">Maturity Date</div><div class="meta-value">${Utils.date(lender.maturity_date)}</div></div>
  <div><div class="meta-label">Interest Rate</div><div class="meta-value">${lender.interest_rate}%</div></div>
  <div><div class="meta-label">Terms</div><div class="meta-value">${Utils.formatTerms(lender.total_payments, lender.payment_interval)}</div></div>
</div>
<table>
  <thead><tr><th>Term</th><th>Due Date</th><th class="num">Total Amortization</th><th class="num">Interest</th><th class="num">Principal</th><th class="num">Outstanding Balance</th><th>Status</th></tr></thead>
  <tbody>${scheduleRows}</tbody>
  <tfoot>
    <tr>
      <td></td>
      <td><strong>TOTAL</strong></td>
      <td class="num"><strong>${totalAmort.toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2})}</strong></td>
      <td class="num"><strong>${totalInterest.toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2})}</strong></td>
      <td class="num"><strong>${totalPrincipal.toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2})}</strong></td>
      <td></td><td></td>
    </tr>
  </tfoot>
</table>
<div class="signatures">
  <div class="sig-item"><div class="sig-line"><div class="sig-name">Prepared By</div><div class="sig-role">Loan Officer</div></div></div>
  <div class="sig-item"><div class="sig-line"><div class="sig-name">Checked By</div><div class="sig-role">Accounting</div></div></div>
  <div class="sig-item"><div class="sig-line"><div class="sig-name">${Utils.esc(lender.borrower_name)}</div><div class="sig-role">Borrower</div></div></div>
</div>
<script>
  window.onload = () => {
    const images = Array.from(document.images || []);
    if (!images.length) {
      window.print();
      return;
    }

    let pending = images.filter((img) => !img.complete).length;
    if (pending === 0) {
      window.print();
      return;
    }

    const done = () => {
      pending -= 1;
      if (pending <= 0) window.print();
    };

    images.forEach((img) => {
      if (!img.complete) {
        img.addEventListener('load', done, { once: true });
        img.addEventListener('error', done, { once: true });
      }
    });

    setTimeout(() => { if (pending > 0) window.print(); }, 1200);
  };
<\/script>
</body>
</html>`);
    win.document.close();
  },

  downloadMonthlyReportPDF(report, year, month) {
    const win = window.open('', '_blank', 'width=900,height=700');
    const rows = (report.payments || []).map(p => `<tr>
      <td>${p.payment_date}</td>
      <td>${Utils.esc(p.borrower_name || 'N/A')}</td>
      <td>${Utils.esc(p.pn_no || '—')}</td>
      <td class="num">${Number(p.amount).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2})}</td>
      <td class="num">${p.sched_interest != null ? Number(p.sched_interest).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2}) : '—'}</td>
      <td class="num">${p.sched_principal != null ? Number(p.sched_principal).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2}) : '—'}</td>
      <td>${Utils.esc(p.notes || '')}</td>
    </tr>`).join('');

    win.document.write(`<!DOCTYPE html>
<html><head><meta charset="UTF-8"><title>Monthly Report - ${Utils.fullMonthName(month)} ${year}</title>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: "Helvetica Neue", Helvetica, Arial, sans-serif; font-size: 11px; padding: 30px; }
  h1 { font-size: 16px; margin-bottom: 4px; }
  .sub { color: #666; margin-bottom: 18px; }
  .summary-grid { display: grid; grid-template-columns: repeat(4,1fr); gap: 10px; margin-bottom: 20px; }
  .sum-card { background: #f0f5ff; border: 1px solid #c0d0f0; border-radius: 8px; padding: 12px; }
  .sum-label { font-size: 9px; text-transform: uppercase; letter-spacing: 0.8px; color: #666; }
  .sum-val { font-size: 14px; font-weight: 700; color: #1a3a5c; margin-top: 4px; }
  table { width: 100%; border-collapse: collapse; }
  thead { background: #1a3a5c; color: white; }
  th { padding: 8px 10px; font-size: 9px; text-transform: uppercase; }
  td { padding: 7px 10px; border-bottom: 1px solid #eee; }
  .num { text-align: right; }
  tr:nth-child(even) { background: #f8faff; }
</style>
</head>
<body>
<h1>Galaxy Credit Cooperative</h1>
<div class="sub">Monthly Collection Report — ${Utils.fullMonthName(month)} ${year}</div>
<div class="summary-grid">
  <div class="sum-card"><div class="sum-label">Total Collected</div><div class="sum-val">₱${Number(report.total_collected||0).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2})}</div></div>
  <div class="sum-card"><div class="sum-label">Interest Earned</div><div class="sum-val">₱${Number(report.interest_earned||0).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2})}</div></div>
  <div class="sum-card"><div class="sum-label">New Loans</div><div class="sum-val">${report.new_loan_count||0}</div></div>
  <div class="sum-card"><div class="sum-label">Payments Made</div><div class="sum-val">${report.payment_count||0}</div></div>
</div>
<table>
  <thead><tr><th>Date</th><th>Borrower</th><th>PN No</th><th class="num">Amount</th><th class="num">Interest</th><th class="num">Principal</th><th>Notes</th></tr></thead>
  <tbody>${rows || '<tr><td colspan="7" style="text-align:center;padding:20px;color:#999">No payments this month</td></tr>'}</tbody>
</table>
<script>window.onload = () => { window.print(); }<\/script>
</body></html>`);
    win.document.close();
  },
};

window.Exporter = Exporter;
