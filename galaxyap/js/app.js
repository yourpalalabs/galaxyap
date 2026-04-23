// =========================================
//  Galaxy-AP — App Core (MySQL / async API)
// =========================================

document.addEventListener('DOMContentLoaded', () => App.init());

const App = {
  currentPage: 'dashboard',

  init() {
    this.initTheme();
    this.startClock();
    this.bindNav();
    this.bindActions();
    Pages.bindLenderFormAutoCalc();
    this.navigate('dashboard');
  },

  initTheme() {
    const savedTheme = localStorage.getItem('galaxy-theme');
    const preferredTheme = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    this.setTheme(savedTheme || preferredTheme, false);
  },

  setTheme(theme, persist = true) {
    const nextTheme = theme === 'light' ? 'light' : 'dark';
    document.body.dataset.theme = nextTheme;
    if (persist) localStorage.setItem('galaxy-theme', nextTheme);
    const toggle = document.getElementById('theme-toggle');
    if (toggle) toggle.textContent = nextTheme === 'light' ? 'Dark Mode' : 'Light Mode';
  },

  toggleTheme() {
    const current = document.body.dataset.theme === 'light' ? 'light' : 'dark';
    this.setTheme(current === 'light' ? 'dark' : 'light');
  },

  startClock() {
    const update = () => {
      const now = new Date();
      const t = document.getElementById('sidebar-time');
      const d = document.getElementById('sidebar-date');
      if (t) t.textContent = now.toLocaleTimeString('en-PH', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      if (d) d.textContent = now.toLocaleDateString('en-PH', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
    };
    update(); setInterval(update, 1000);
  },

  bindNav() {
    document.querySelectorAll('.nav-item').forEach(item => {
      item.addEventListener('click', () => { if (item.dataset.page) this.navigate(item.dataset.page); });
    });
  },

  bindActions() {
    document.addEventListener('click', async (event) => {
      const button = event.target.closest('[data-action]');
      if (!button) return;

      const action = button.dataset.action;
      const id = button.dataset.id;
      const id2 = button.dataset.id2;

      if (button.tagName === 'BUTTON' || button.tagName === 'A') event.preventDefault();

      try {
        switch (action) {
          case 'toggle-theme':
            this.toggleTheme();
            break;
          case 'open-lenders':
            this.navigate('lenders');
            break;
          case 'open-add-lender':
            this.navigate('lenders');
            setTimeout(() => Pages.openAddLenderModal(), 100);
            break;
          case 'download-monthly-report':
            await Pages.downloadMonthlyReport();
            break;
          case 'open-payment':
            await Pages.openPaymentModal(id);
            if (button.dataset.close) document.getElementById(button.dataset.close)?.classList.remove('open');
            break;
          case 'open-edit-payment':
            await Pages.openEditPaymentModal(id);
            break;
          case 'save-payment':
            await Pages.savePayment();
            break;
          case 'close-payment':
            Pages.closePaymentModal();
            break;
          case 'close-detail':
            Pages.closeDetailModal();
            break;
          case 'close-lender':
            Pages.closeLenderModal();
            break;
          case 'save-lender':
            await Pages.saveLender();
            break;
          case 'view-lender':
            await Pages.viewLenderDetail(id);
            break;
          case 'edit-lender':
            await Pages.editLender(id);
            if (button.dataset.close) document.getElementById(button.dataset.close)?.classList.remove('open');
            break;
          case 'delete-lender':
            await Pages.deleteLender(id, button.dataset.name || 'this lender');
            break;
          case 'restore-lender':
            await Pages.restoreDeletedLender(id, button.dataset.name || 'this lender');
            break;
          case 'download-pdf':
            await Pages.getPDFForLender(id);
            break;
          case 'download-csv':
            await Pages.getCSVForLender(id);
            break;
          case 'quick-pay':
            await Pages.quickPay(id, parseInt(button.dataset.seq, 10), parseFloat(button.dataset.amount || '0'));
            break;
          case 'toggle-amort-details':
            Pages.toggleAmortizationDetails(button);
            break;
          case 'undo-payment':
            await Pages.undoPayment(id, id2);
            break;
          default:
            break;
        }
      } catch (error) {
        console.error(error);
        Utils.toast(error.message || 'Action failed', 'error');
      }
    });
  },

  navigate(page) {
    this.currentPage = page;
    document.querySelectorAll('.nav-item').forEach(el => el.classList.toggle('active', el.dataset.page === page));
    document.querySelectorAll('.page').forEach(el => el.classList.toggle('active', el.id === 'page-' + page));
    switch (page) {
      case 'dashboard':       Pages.renderDashboard();        break;
      case 'lenders':         Pages.renderLenders();          break;
      case 'payments':        Pages.renderPayments();         break;
      case 'amortization':    Pages.renderAmortizationList(); break;
      case 'history-deleted': Pages.renderDeletedHistory();   break;
      case 'reports':         Pages.renderReports();          break;
    }
    window.scrollTo(0, 0);
  },
};

// ── Loading helper ──────────────────────────────────────────
function loadingRow(cols, msg = 'Loading...') {
  return `<tr><td colspan="${cols}"><div class="empty-state"><div class="empty-icon">...</div><p>${msg}</p></div></td></tr>`;
}

// =========================================
//  PAGES
// =========================================
const Pages = {

  // =====================
  //  DASHBOARD
  // =====================
  async renderDashboard() {
    try {
      const stats = await DB.getDashboardStats();

      document.getElementById('dash-total-lenders').textContent = stats.total_lenders;
      document.getElementById('dash-active').textContent        = stats.active_lenders;
      document.getElementById('dash-outstanding').textContent   = Utils.currency(stats.outstanding_balance);
      document.getElementById('dash-collected').textContent     = Utils.currency(stats.total_collected);
      document.getElementById('dash-overdue').textContent       = stats.overdue_count;
      document.getElementById('dash-due-today').textContent     = stats.due_today_count;

      // Recent lenders
      const recentBody = document.getElementById('dash-recent-body');
      if (!stats.recent_borrowers?.length) {
        recentBody.innerHTML = `<tr><td colspan="5"><div class="empty-state"><div class="empty-icon">-</div><h3>No lenders yet</h3><p>Click "+ Add Lender" to get started</p></div></td></tr>`;
      } else {
        recentBody.innerHTML = stats.recent_borrowers.map(l => `<tr class="clickable-row" data-action="view-lender" data-id="${l.id}" role="button" tabindex="0">
          <td><strong>${Utils.esc(l.borrower_name)}</strong><br><small style="color:var(--text-muted)">${Utils.esc(l.pn_no)}</small></td>
          <td>${Utils.currency(l.principal_amount)}</td>
          <td>${l.next_due_date ? Utils.date(l.next_due_date) : '—'}</td>
          <td>${Utils.currency(l.current_outstanding)}</td>
          <td>${Utils.lenderStatusBadge(l.status)}</td>
        </tr>`).join('');
      }

      // Upcoming dues
      const duesBody = document.getElementById('dash-upcoming-body');
      if (!stats.upcoming_dues?.length) {
        duesBody.innerHTML = `<tr><td colspan="4"><div class="empty-state"><div class="empty-icon">-</div><h3>No upcoming dues</h3></div></td></tr>`;
      } else {
        duesBody.innerHTML = stats.upcoming_dues.map(r => `<tr>
          <td><strong>${Utils.esc(r.borrower_name)}</strong></td>
          <td>${Utils.date(r.due_date)}</td>
          <td>${Utils.currency(r.remaining_due ?? r.total_amortization)}</td>
          <td>${Utils.statusBadge(r.due_date, r.is_paid)}</td>
        </tr>`).join('');
      }
    } catch (e) { console.error(e); }
  },

  // =====================
  //  LENDERS
  // =====================
  async renderLenders(search = '') {
    const tbody = document.getElementById('lenders-body');
    tbody.innerHTML = loadingRow(9);
    try {
      const lenders = await DB.getLenders(search);
      if (!lenders.length) {
        tbody.innerHTML = `<tr><td colspan="9"><div class="empty-state"><div class="empty-icon">B</div><h3>No lenders found</h3><p>Click "+ Add Lender" to get started</p></div></td></tr>`;
        return;
      }
      tbody.innerHTML = lenders.map(l => {
        const total = parseInt(l.total_schedule_rows || l.total_payments || 0);
        const paid  = parseInt(l.paid_rows || 0);
        const principal = parseFloat(l.principal_amount) || 0;
        const outstanding = parseFloat(l.current_outstanding) || 0;
        const pct   = total > 0 ? Math.round((paid / total) * 100) : 0;
        return `<tr>
          <td><strong>${Utils.esc(l.borrower_name)}</strong><br><small style="color:var(--text-muted)">${Utils.esc(l.pn_no)}</small></td>
          <td>${Utils.currency(principal)}</td>
          <td>${l.interest_rate}%</td>
          <td>${Utils.date(l.date_granted)}<br><small style="color:var(--text-muted)">→ ${Utils.date(l.maturity_date)}</small></td>
          <td><small style="color:var(--text-muted)">${Utils.formatTerms(l.total_payments, l.payment_interval)}</small></td>
          <td>${Utils.currency(outstanding)}</td>
          <td>${l.next_due_date ? Utils.statusBadge(l.next_due_date, false) : Utils.lenderStatusBadge(l.status)}</td>
          <td>
            <div class="progress-bar" style="width:100px"><div class="progress-fill" style="width:${pct}%"></div></div>
            <small style="color:var(--text-muted);font-size:0.7rem">${pct}%</small>
          </td>
          <td>
            <div style="display:flex;gap:4px;flex-wrap:wrap">
              <button class="btn btn-xs btn-secondary" type="button" data-action="view-lender" data-id="${l.id}">View</button>
              <button class="btn btn-xs btn-gold" type="button" data-action="download-pdf" data-id="${l.id}">PDF</button>
              <button class="btn btn-xs btn-secondary" type="button" data-action="download-csv" data-id="${l.id}">CSV</button>
              <button class="btn btn-xs btn-danger" type="button" data-action="delete-lender" data-id="${l.id}" data-name="${Utils.esc(l.borrower_name)}">Delete</button>
            </div>
          </td>
        </tr>`;
      }).join('');
    } catch(e) { tbody.innerHTML = `<tr><td colspan="9"><div class="empty-state"><div class="empty-icon">!</div><h3>Error loading data</h3><p>${e.message}</p></div></td></tr>`; }
  },

  async getPDFForLender(id) {
    const l = await DB.getLender(id);
    Exporter.downloadPDF(l);
  },

  async getCSVForLender(id) {
    const l = await DB.getLender(id);
    Exporter.downloadCSV(l);
  },

  openAddLenderModal() {
    document.getElementById('lender-modal-title').textContent = 'Add New Lender';
    document.getElementById('lender-id-field').value = '';
    document.getElementById('f-name').value = '';
    document.getElementById('f-principal').value = '';
    document.getElementById('f-interest').value = '';
    document.getElementById('f-pn').value = '';
    document.getElementById('f-interval').value = '30';
    document.getElementById('f-terms').value = '';
    document.getElementById('f-payments').value = '';
    document.getElementById('f-address').value = '';
    document.getElementById('f-contact').value = '';
    document.getElementById('f-notes').value = '';
    document.getElementById('f-date-granted').value = Utils.today();
    document.getElementById('f-maturity').value = '';
    document.getElementById('lender-modal').classList.add('open');
  },

  bindLenderFormAutoCalc() {
    const termsEl = document.getElementById('f-terms');
    const intervalEl = document.getElementById('f-interval');
    const paymentsEl = document.getElementById('f-payments');
    const dateGrantedEl = document.getElementById('f-date-granted');
    const maturityEl = document.getElementById('f-maturity');
    if (!termsEl || !intervalEl || !paymentsEl || !dateGrantedEl || !maturityEl) return;

    const syncFromTerms = () => {
      const terms = parseFloat(termsEl.value);
      const interval = parseInt(intervalEl.value, 10) || 30;
      if (!terms || terms <= 0) {
        paymentsEl.value = '';
        maturityEl.value = '';
        return;
      }

      paymentsEl.value = Utils.paymentsFromTerms(terms, interval);
      maturityEl.value = Utils.calcMaturityDate(dateGrantedEl.value, terms);
    };

    const syncTermsFromPayments = () => {
      const payments = parseInt(paymentsEl.value, 10);
      const interval = parseInt(intervalEl.value, 10) || 30;
      if (!payments || payments <= 0) {
        termsEl.value = '';
        return;
      }
      const inferredTerms = Utils.inferTermsMonths(payments, interval);
      const roundedTerms = Math.round(inferredTerms * 10) / 10;
      termsEl.value = Number.isInteger(roundedTerms) ? String(roundedTerms) : roundedTerms.toFixed(1);
      maturityEl.value = Utils.calcMaturityDate(dateGrantedEl.value, Math.round(inferredTerms));
    };

    termsEl.addEventListener('input', syncFromTerms);
    intervalEl.addEventListener('change', () => {
      if (termsEl.value) syncFromTerms();
      else if (paymentsEl.value) syncTermsFromPayments();
    });
    dateGrantedEl.addEventListener('change', () => {
      if (termsEl.value) maturityEl.value = Utils.calcMaturityDate(dateGrantedEl.value, parseFloat(termsEl.value));
    });
    paymentsEl.addEventListener('input', syncTermsFromPayments);
  },

  closeLenderModal() {
    document.getElementById('lender-modal').classList.remove('open');
  },

  async saveLender() {
    const id = document.getElementById('lender-id-field').value;
    const principalVal = parseFloat(document.getElementById('f-principal').value) || 0;
    const interestVal = parseFloat(document.getElementById('f-interest').value) || 0;
    let paymentsVal = parseInt(document.getElementById('f-payments').value) || 0;
    const termsVal = parseFloat(document.getElementById('f-terms').value) || 0;
    const intervalVal = parseInt(document.getElementById('f-interval').value) || 30;
    const grantedDateVal = document.getElementById('f-date-granted').value;

    if (termsVal > 0) {
      paymentsVal = Utils.paymentsFromTerms(termsVal, intervalVal);
      document.getElementById('f-payments').value = paymentsVal;
      const maturityAuto = Utils.calcMaturityDate(grantedDateVal, termsVal);
      if (maturityAuto) document.getElementById('f-maturity').value = maturityAuto;
    }
    
    const data = {
      borrower_name:    document.getElementById('f-name').value.trim(),
      principal_amount: principalVal,
      interest_rate:    interestVal,
      pn_no:            document.getElementById('f-pn').value.trim(),
      date_granted:     document.getElementById('f-date-granted').value,
      maturity_date:    document.getElementById('f-maturity').value,
      payment_interval: document.getElementById('f-interval').value,
      total_payments:   paymentsVal,
      terms_months:     termsVal,
      address:          document.getElementById('f-address').value.trim(),
      contact_no:       document.getElementById('f-contact').value.trim(),
      notes:            document.getElementById('f-notes').value.trim(),
      force_rebuild_schedule: !!id,
    };

    if (!data.borrower_name || !principalVal || !interestVal || !data.date_granted || !termsVal || !paymentsVal || !data.maturity_date) {
      Utils.toast('Please fill in all required fields.', 'error'); return;
    }

    try {
      const btn = document.querySelector('#lender-modal .btn-primary');
      btn.textContent = 'Saving...'; btn.disabled = true;
      if (id) {
        const result = await DB.updateLender(id, data);
        if (result?.rebuild_skipped_reason) {
          Utils.toast(`Lender updated. ${result.rebuild_skipped_reason}`, 'warning');
        } else {
          Utils.toast('Lender updated!', 'success');
        }
      }
      else     { await DB.addLender(data);        Utils.toast('Lender added!',   'success'); }
      this.closeLenderModal();
      this.renderLenders();
      this.renderDashboard();
    } catch(e) {
      Utils.toast('Save failed: ' + e.message, 'error');
    } finally {
      const btn = document.querySelector('#lender-modal .btn-primary');
      if (btn) { btn.textContent = 'Save Lender'; btn.disabled = false; }
    }
  },

  async editLender(id) {
    const l = await DB.getLender(id);
    document.getElementById('lender-modal-title').textContent = 'Edit Lender';
    document.getElementById('lender-id-field').value   = id;
    document.getElementById('f-name').value            = l.borrower_name;
    document.getElementById('f-principal').value       = l.principal_amount;
    document.getElementById('f-interest').value        = l.interest_rate;
    document.getElementById('f-pn').value              = l.pn_no;
    document.getElementById('f-date-granted').value    = l.date_granted;
    document.getElementById('f-maturity').value        = l.maturity_date;
    document.getElementById('f-interval').value        = l.payment_interval;
    document.getElementById('f-payments').value        = l.total_payments;
    const inferredTerms = Utils.inferTermsMonths(l.total_payments, l.payment_interval);
    const roundedTerms = Math.round(inferredTerms * 10) / 10;
    document.getElementById('f-terms').value = roundedTerms > 0
      ? (Number.isInteger(roundedTerms) ? String(roundedTerms) : roundedTerms.toFixed(1))
      : '';
    document.getElementById('f-address').value         = l.address || '';
    document.getElementById('f-contact').value         = l.contact_no || '';
    document.getElementById('f-notes').value           = l.notes || '';
    document.getElementById('lender-modal').classList.add('open');
  },

  async deleteLender(id, name) {
    if (!Utils.confirm(`Delete lender "${name}"? This action will be archived in history.`)) return;
    await DB.deleteLender(id);
    Utils.toast(`"${name}" has been deleted.`, 'info');
    this.renderLenders();
    this.renderDashboard();
  },

  // =====================
  //  LENDER DETAIL MODAL
  // =====================
  async viewLenderDetail(id) {
    const modal = document.getElementById('detail-modal');
    document.getElementById('detail-modal-title').textContent = 'Loading...';
    document.getElementById('detail-body').innerHTML = '<div style="padding:40px;text-align:center;color:var(--text-muted)">Loading schedule...</div>';
    modal.classList.add('open');

    try {
      const l = await DB.getLender(id);
      document.getElementById('detail-modal-title').textContent = l.borrower_name;

      const sched = l.schedule || [];
      const totalRows = sched.filter(r => r.seq > 0).length;
      const paidRows  = sched.filter(r => r.seq > 0 && r.is_paid == 1).length;
      const pct = totalRows > 0 ? Math.round((paidRows / totalRows) * 100) : 0;
      const totalAmort    = sched.reduce((s,r) => s + parseFloat(r.total_amortization||0), 0);
      const totalInterest = sched.reduce((s,r) => s + parseFloat(r.interest||0), 0);

      document.getElementById('detail-body').innerHTML = `
        <div class="amort-meta" style="margin-bottom:18px">
          <div class="amort-meta-item"><div class="meta-label">PN No</div><div class="meta-value">${Utils.esc(l.pn_no)}</div></div>
          <div class="amort-meta-item"><div class="meta-label">Principal</div><div class="meta-value">${Utils.currency(l.principal_amount)}</div></div>
          <div class="amort-meta-item"><div class="meta-label">Interest Rate</div><div class="meta-value">${l.interest_rate}%</div></div>
          <div class="amort-meta-item"><div class="meta-label">Date Granted</div><div class="meta-value">${Utils.date(l.date_granted)}</div></div>
          <div class="amort-meta-item"><div class="meta-label">Maturity Date</div><div class="meta-value">${Utils.date(l.maturity_date)}</div></div>
          <div class="amort-meta-item"><div class="meta-label">Terms</div><div class="meta-value">${Utils.formatTerms(l.total_payments, l.payment_interval)}</div></div>
          <div class="amort-meta-item"><div class="meta-label">Status</div><div class="meta-value">${Utils.lenderStatusBadge(l.status)}</div></div>
        </div>
        <div style="margin-bottom:16px">
          <div style="display:flex;justify-content:space-between;margin-bottom:5px">
            <span style="font-size:0.78rem;color:var(--text-secondary)">Payment Progress</span>
            <span style="font-size:0.78rem;color:var(--text-secondary)">${paidRows}/${totalRows} (${pct}%)</span>
          </div>
          <div class="progress-bar"><div class="progress-fill" style="width:${pct}%"></div></div>
        </div>
        <div style="display:flex;gap:8px;margin-bottom:18px;flex-wrap:wrap">
          <button class="btn btn-success btn-sm" type="button" data-action="open-payment" data-id="${l.id}" data-close="detail-modal">Record Payment</button>
          <button class="btn btn-secondary btn-sm" type="button" data-action="edit-lender" data-id="${l.id}" data-close="detail-modal">Edit</button>
          <button class="btn btn-gold btn-sm" type="button" data-action="download-pdf" data-id="${l.id}">Download PDF</button>
          <button class="btn btn-secondary btn-sm" type="button" data-action="download-csv" data-id="${l.id}">Download CSV</button>
        </div>
        <div class="section-title">Amortization Schedule</div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Term</th><th>Due Date</th><th>Total Amort.</th><th>Interest</th><th>Principal</th><th>Outstanding Balance</th><th>Status</th><th></th></tr></thead>
            <tbody>
              ${sched.map(row => {
                if (row.seq == 0) return `<tr><td>Opening</td><td>${Utils.date(row.due_date)}</td><td>—</td><td>—</td><td>—</td><td>${Utils.currency(row.outstanding_balance)}</td><td><span class="badge badge-blue">Opening Balance</span></td><td></td></tr>`;
                const st = Utils.rowStatus(row.due_date, row.is_paid);
                const paidInterest = parseFloat(row.paid_interest || 0);
                const paidPrincipal = parseFloat(row.paid_principal || 0);
                const rowInterest = parseFloat(row.interest || 0);
                const rowPrincipal = parseFloat(row.principal || 0);
                const outstandingDisplay = (row.is_paid == 1)
                  ? parseFloat(row.outstanding_balance || 0)
                  : (parseFloat(row.outstanding_balance || 0) + rowPrincipal - paidPrincipal);
                const hasPartial = paidInterest > 0 || paidPrincipal > 0;
                const componentHints = Utils.componentPaidBadges(rowInterest, rowPrincipal, paidInterest, paidPrincipal);
                return `<tr class="${st==='paid'?'paid':''} ${st==='overdue'?'overdue':''} ${st==='due-soon'?'current-due':''}">
                  <td style="color:var(--text-muted)">${row.seq}</td>
                  <td>${Utils.date(row.due_date)}</td>
                  <td>${Utils.currency(row.total_amortization)}</td>
                  <td>${Utils.currency(rowInterest)}${hasPartial ? `<br><small style="color:var(--text-muted)">Paid ${Utils.currency(paidInterest)}</small>` : ''}</td>
                  <td>${Utils.currency(rowPrincipal)}${hasPartial ? `<br><small style="color:var(--text-muted)">Paid ${Utils.currency(paidPrincipal)}</small>` : ''}</td>
                  <td>${outstandingDisplay > 0 ? Utils.currency(outstandingDisplay) : '—'}</td>
                  <td>${row.is_paid == 1 ? Utils.statusBadge(row.due_date, row.is_paid) : (hasPartial ? '<span class="badge badge-warning">Partial</span>' : Utils.statusBadge(row.due_date, row.is_paid))}${componentHints}</td>
                  <td>${row.is_paid == 1 && row.payment_id ? `<button class="btn btn-xs btn-danger" type="button" data-action="undo-payment" data-id="${row.payment_id}" data-id2="${l.id}">Undo</button>` : ''}</td>
                </tr>`;
              }).join('')}
            </tbody>
            <tfoot>
              <tr style="background:rgba(0,91,234,0.1)">
                <td colspan="2"><strong>TOTAL</strong></td>
                <td><strong>${Utils.currency(totalAmort)}</strong></td>
                <td><strong>${Utils.currency(totalInterest)}</strong></td>
                <td><strong>${Utils.currency(l.principal_amount)}</strong></td>
                <td colspan="3"></td>
              </tr>
            </tfoot>
          </table>
        </div>`;
    } catch(e) { document.getElementById('detail-body').innerHTML = `<p style="color:var(--danger);padding:20px">Error: ${e.message}</p>`; }
  },

  closeDetailModal() { document.getElementById('detail-modal').classList.remove('open'); },

  async quickPay(lenderId, seq, amount) {
    if (!Utils.confirm(`Mark payment #${seq} (${Utils.currency(amount)}) as paid?`)) return;
    await DB.recordPayment(lenderId, seq, amount, Utils.today(), '', 'full');
    Utils.toast('Payment recorded!', 'success');
    this.viewLenderDetail(lenderId);
    this.renderLenders();
    this.renderDashboard();
  },

  async unrecordPayment(paymentId, lenderId) {
    if (!Utils.confirm('Undo this payment? The record will be removed.')) return;
    await DB.unrecordPayment(paymentId);
    Utils.toast('Payment undone.', 'info');
    this.viewLenderDetail(lenderId);
    this.renderLenders();
    this.renderDashboard();
  },

  // =====================
  //  PAYMENT MODAL
  // =====================
  async openPaymentModal(lenderId) {
    const l = await DB.getLender(lenderId);
    if (!l) return;
    document.getElementById('payment-modal-title').textContent = 'Record Payment';
    document.getElementById('pay-lender-name').textContent = l.borrower_name;
    document.getElementById('pay-lender-id').value = lenderId;
    document.getElementById('pay-payment-id').value = '';
    const select = document.getElementById('pay-seq');
    const typeSelect = document.getElementById('pay-type');
    const amountInput = document.getElementById('pay-amount');
    const breakdown = document.getElementById('pay-breakdown');
    select.disabled = false;
    const unpaid = (l.schedule || []).filter(r => r.seq > 0 && r.is_paid != 1);
    if (!unpaid.length) {
      Utils.toast('No unpaid schedule found for this lender.', 'info');
      return;
    }
    select.innerHTML = unpaid.map(r => {
      const interest = parseFloat(r.interest) || 0;
      const principal = parseFloat(r.principal) || 0;
      const paidInterest = parseFloat(r.paid_interest) || 0;
      const paidPrincipal = parseFloat(r.paid_principal) || 0;
      const remInterest = Math.max(0, interest - paidInterest);
      const remPrincipal = Math.max(0, principal - paidPrincipal);
      const remTotal = remInterest + remPrincipal;
      const doneText = Utils.componentPaidText(interest, principal, paidInterest, paidPrincipal);
      const suffix = doneText ? ` | ${doneText}` : '';
      return `<option value="${r.seq}" data-rem-interest="${remInterest}" data-rem-principal="${remPrincipal}" data-rem-total="${remTotal}" data-paid-interest="${paidInterest}" data-paid-principal="${paidPrincipal}">${Utils.date(r.due_date)} — ${Utils.currency(remTotal)}${suffix}</option>`;
    }).join('');

    const setPaymentBreakdown = (opt) => {
      const remInterest = parseFloat(opt.dataset.remInterest) || 0;
      const remPrincipal = parseFloat(opt.dataset.remPrincipal) || 0;
      const remTotal = parseFloat(opt.dataset.remTotal) || 0;
      const paidInterest = parseFloat(opt.dataset.paidInterest) || 0;
      const paidPrincipal = parseFloat(opt.dataset.paidPrincipal) || 0;
      breakdown.textContent = `Remaining: Interest ${Utils.currency(remInterest)} | Principal ${Utils.currency(remPrincipal)} | Total ${Utils.currency(remTotal)}. Already paid: Interest ${Utils.currency(paidInterest)} | Principal ${Utils.currency(paidPrincipal)}`;
    };

    const refreshPaymentSuggestion = () => {
      if (!select.options.length) {
        amountInput.value = '';
        breakdown.textContent = 'No unpaid schedules available.';
        return;
      }
      const opt = select.options[select.selectedIndex];
      const remInterest = parseFloat(opt.dataset.remInterest) || 0;
      const remPrincipal = parseFloat(opt.dataset.remPrincipal) || 0;
      const remTotal = parseFloat(opt.dataset.remTotal) || 0;
      const mode = typeSelect.value;
      let suggested = remTotal;
      if (mode === 'interest') suggested = remInterest;
      if (mode === 'principal') suggested = remPrincipal;
      amountInput.value = suggested.toFixed(2);
      setPaymentBreakdown(opt);
    };

    typeSelect.value = 'full';
    select.onchange = refreshPaymentSuggestion;
    typeSelect.onchange = refreshPaymentSuggestion;
    amountInput.oninput = () => {
      if (!select.options.length) return;
      const opt = select.options[select.selectedIndex];
      setPaymentBreakdown(opt);
    };

    refreshPaymentSuggestion();
    document.getElementById('pay-date').value  = Utils.today();
    document.getElementById('pay-notes').value = '';
    document.getElementById('payment-modal').classList.add('open');
  },

  async openEditPaymentModal(paymentId) {
    const payment = await DB.getPayment(paymentId);
    if (!payment) return;
    const lender = await DB.getLender(payment.borrower_id);
    if (!lender) return;

    document.getElementById('payment-modal-title').textContent = 'Edit Payment';
    document.getElementById('pay-payment-id').value = payment.id;
    document.getElementById('pay-lender-id').value = payment.borrower_id;
    document.getElementById('pay-lender-name').textContent = payment.borrower_name;

    const select = document.getElementById('pay-seq');
    const typeSelect = document.getElementById('pay-type');
    const amountInput = document.getElementById('pay-amount');
    const breakdown = document.getElementById('pay-breakdown');
    const scheduleRow = (lender.schedule || []).find(row => String(row.seq) === String(payment.schedule_seq));
    const totalInterest = parseFloat(scheduleRow?.interest || 0);
    const totalPrincipal = parseFloat(scheduleRow?.principal || 0);
    const schedulePaidInterest = parseFloat(scheduleRow?.paid_interest || 0);
    const schedulePaidPrincipal = parseFloat(scheduleRow?.paid_principal || 0);

    select.disabled = true;
    select.innerHTML = `<option value="${payment.schedule_seq}">${Utils.date(payment.payment_date)} — #${payment.schedule_seq}</option>`;
    select.value = String(payment.schedule_seq);
    typeSelect.value = payment.payment_type || 'full';
    amountInput.value = parseFloat(payment.amount || 0).toFixed(2);
    document.getElementById('pay-date').value = payment.payment_date;
    document.getElementById('pay-notes').value = payment.notes || '';
    breakdown.textContent = `Saved breakdown: Interest ${Utils.currency(payment.interest_component || 0)} | Principal ${Utils.currency(payment.principal_component || 0)} | Schedule Interest ${Utils.currency(totalInterest)} | Schedule Principal ${Utils.currency(totalPrincipal)} | Already settled in schedule: Interest ${Utils.currency(schedulePaidInterest)} | Principal ${Utils.currency(schedulePaidPrincipal)}`;

    document.getElementById('payment-modal').classList.add('open');
  },

  closePaymentModal() { document.getElementById('payment-modal').classList.remove('open'); },

  async savePayment() {
    const lenderId = document.getElementById('pay-lender-id').value;
    const seq      = parseInt(document.getElementById('pay-seq').value);
    const amount   = parseFloat(document.getElementById('pay-amount').value);
    const type     = document.getElementById('pay-type').value;
    const date     = document.getElementById('pay-date').value;
    const notes    = document.getElementById('pay-notes').value;
    const paymentId = document.getElementById('pay-payment-id').value;
    if (!lenderId || isNaN(seq) || isNaN(amount) || amount <= 0) { Utils.toast('Fill in all required fields.', 'error'); return; }
    try {
      if (paymentId) {
        await DB.updatePayment(paymentId, lenderId, seq, amount, date, notes, type);
        Utils.toast('Payment updated!', 'success');
      } else {
        await DB.recordPayment(lenderId, seq, amount, date, notes, type);
        Utils.toast('Payment recorded!', 'success');
      }
      this.closePaymentModal();
      this.renderLenders();
      this.renderPayments();
      this.renderDashboard();
    } catch(e) { Utils.toast(e.message, 'error'); }
  },

  // =====================
  //  PAYMENTS PAGE
  // =====================
  async renderPayments(search = '') {
    const tbody = document.getElementById('payments-body');
    tbody.innerHTML = loadingRow(8);
    try {
      const payments = await DB.getPayments(search);
      const totalAmount = payments.reduce((s,p) => s + (parseFloat(p.amount) || 0), 0);
      document.getElementById('total-payments-count').textContent  = payments.length;
      document.getElementById('total-payments-amount').textContent = Utils.currency(totalAmount);
      if (!payments.length) {
        tbody.innerHTML = `<tr><td colspan="8"><div class="empty-state"><div class="empty-icon">P</div><h3>No payments yet</h3></div></td></tr>`;
        return;
      }
      tbody.innerHTML = payments.map(p => `<tr>
        <td>${Utils.date(p.payment_date)}</td>
        <td><strong>${Utils.esc(p.borrower_name)}</strong></td>
        <td>${Utils.esc(p.pn_no)}</td>
        <td>#${p.schedule_seq}</td>
        <td>${Utils.paymentTypeLabel(p.payment_type)}</td>
        <td>${Utils.currency(p.amount)}</td>
        <td>${p.notes ? Utils.esc(p.notes) : '—'}<br><small style="color:var(--text-muted)">I: ${Utils.currency(p.interest_component || 0)} | P: ${Utils.currency(p.principal_component || 0)}</small>${Utils.paymentComponentBadges(p.interest_component || 0, p.principal_component || 0)}</td>
        <td>
          <div style="display:flex;gap:4px;flex-wrap:wrap">
            <button class="btn btn-xs btn-secondary" type="button" data-action="open-edit-payment" data-id="${p.id}">Edit</button>
            <button class="btn btn-xs btn-danger" type="button" data-action="undo-payment" data-id="${p.id}">Undo</button>
          </div>
        </td>
      </tr>`).join('');
    } catch(e) { tbody.innerHTML = `<tr><td colspan="8"><div class="empty-state"><div class="empty-icon">!</div><h3>${e.message}</h3></div></td></tr>`; }
  },

  async undoPayment(id) {
    if (!Utils.confirm('Undo this payment? The schedule row will be marked unpaid.')) return;
    await DB.unrecordPayment(id);
    Utils.toast('Payment undone.', 'info');
    this.renderPayments();
    this.renderLenders();
    this.renderDashboard();
  },

  async deletePayment(id) { return this.undoPayment(id); },

  // =====================
  //  AMORTIZATION PAGE
  // =====================
  async renderAmortizationList(search = '') {
    const container = document.getElementById('amort-list-body');
    container.innerHTML = '<div style="padding:40px;text-align:center;color:var(--text-muted)">Loading...</div>';
    try {
      const lenders = await DB.getLenders(search);
      if (!lenders.length) {
        container.innerHTML = `<div class="empty-state"><div class="empty-icon">A</div><h3>No lenders</h3></div>`;
        return;
      }
      container.innerHTML = lenders.map(l => {
        const total = parseInt(l.total_schedule_rows || l.total_payments || 0);
        const paid  = parseInt(l.paid_rows || 0);
        const pct   = total > 0 ? Math.round((paid / total) * 100) : 0;
        return `<div class="glass-card glossy-shine" style="margin-bottom:20px">
          <div class="card-header" style="cursor:pointer" data-action="toggle-amort-details">
            <div>
              <h2>${Utils.esc(l.borrower_name)} <span style="color:var(--text-muted);font-size:0.78rem">${Utils.esc(l.pn_no)}</span></h2>
              <div style="margin-top:6px;display:flex;gap:16px;flex-wrap:wrap;font-size:0.78rem;color:var(--text-secondary)">
                <span>Principal: ${Utils.currency(l.principal_amount)}</span>
                <span>Rate: ${l.interest_rate}%</span>
                <span>Terms: ${Utils.formatTerms(l.total_payments, l.payment_interval)}</span>
                <span>Paid: ${paid}/${total}</span>
                <span>Maturity: ${Utils.date(l.maturity_date)}</span>
              </div>
              <div class="progress-bar" style="width:200px;margin-top:8px"><div class="progress-fill" style="width:${pct}%"></div></div>
            </div>
            <div style="display:flex;gap:8px">
              <button class="btn btn-sm btn-gold" type="button" data-action="download-pdf" data-id="${l.id}">PDF</button>
              <button class="btn btn-sm btn-secondary" type="button" data-action="download-csv" data-id="${l.id}">CSV</button>
            </div>
          </div>
          <div style="display:none">
            <div class="card-body" style="padding-top:0">
              <div style="padding:12px;text-align:center;color:var(--text-muted);font-size:0.82rem">
                Click "View" in the Lenders page or the View button to see the full schedule.
                <br><button class="btn btn-sm btn-secondary" type="button" style="margin-top:8px" data-action="view-lender" data-id="${l.id}">Open Full Schedule</button>
              </div>
            </div>
          </div>
        </div>`;
      }).join('');
    } catch(e) { container.innerHTML = `<div class="empty-state"><div class="empty-icon">!</div><h3>${e.message}</h3></div>`; }
  },

  // =====================
  //  DELETED HISTORY
  // =====================
  async renderDeletedHistory() {
    const tbody = document.getElementById('deleted-body');
    tbody.innerHTML = loadingRow(6);
    try {
      const deleted = await DB.getDeletedLenders();
      if (!deleted.length) {
        tbody.innerHTML = `<tr><td colspan="6"><div class="empty-state"><div class="empty-icon">H</div><h3>No deleted records</h3></div></td></tr>`;
        return;
      }
      tbody.innerHTML = deleted.map(l => `<tr>
        <td><strong>${Utils.esc(l.borrower_name)}</strong></td>
        <td>${Utils.esc(l.pn_no)}</td>
        <td>${Utils.currency(l.principal_amount)}</td>
        <td>${Utils.date(l.date_granted)}</td>
        <td>${Utils.date(l.deleted_at)}</td>
        <td>
          <button class="btn btn-xs btn-success" type="button" data-action="restore-lender" data-id="${l.id}" data-name="${Utils.esc(l.borrower_name)}">Undo Delete</button>
        </td>
      </tr>`).join('');
    } catch(e) { tbody.innerHTML = `<tr><td colspan="6"><div class="empty-state"><div class="empty-icon">!</div><h3>${e.message}</h3></div></td></tr>`; }
  },

  async restoreDeletedLender(id, name) {
    if (!Utils.confirm(`Restore lender "${name}" to active records?`)) return;
    await DB.restoreLender(id);
    Utils.toast(`"${name}" restored. Redirecting to dashboard...`, 'success');
    this.renderDeletedHistory();
    this.renderLenders();
    this.renderDashboard();
    App.navigate('dashboard');
  },

  // =====================
  //  REPORTS
  // =====================
  renderReports() {
    const now = new Date();
    if (!document.getElementById('report-year').value) {
      document.getElementById('report-year').value  = now.getFullYear();
      document.getElementById('report-month').value = now.getMonth() + 1;
    }
    this.updateReport();
  },

  async updateReport() {
    const year  = parseInt(document.getElementById('report-year').value);
    const month = parseInt(document.getElementById('report-month').value);

    try {
      const [report, yearly] = await Promise.all([
        DB.getMonthlyReport(year, month),
        DB.getYearlyReport(year),
      ]);

      document.getElementById('rep-collected').textContent    = Utils.currency(report.total_collected);
      document.getElementById('rep-interest').textContent     = Utils.currency(report.interest_earned);
      document.getElementById('rep-new-loans').textContent    = report.new_loan_count;
      document.getElementById('rep-payments-count').textContent = report.payment_count;

      // Details table
      const tbody = document.getElementById('report-details-body');
      if (!report.payments?.length) {
        tbody.innerHTML = `<tr><td colspan="6"><div class="empty-state"><div class="empty-icon">📈</div><h3>No payments this month</h3></div></td></tr>`;
      } else {
        tbody.innerHTML = report.payments.map(p => `<tr>
          <td>${Utils.date(p.payment_date)}</td>
          <td><strong>${Utils.esc(p.borrower_name)}</strong></td>
          <td>${Utils.esc(p.pn_no)}</td>
          <td>${Utils.currency(p.amount)}</td>
          <td>${Utils.currency(p.sched_interest)}</td>
          <td>${Utils.currency(p.sched_principal)}</td>
        </tr>`).join('');
      }

      // Bar chart
      const chartEl = document.getElementById('yearly-chart');
      const maxC = Math.max(...(yearly.months || []).map(m => m.total_collected), 1);
      chartEl.innerHTML = (yearly.months || []).map(m => {
        const h  = Math.max((m.total_collected / maxC) * 100, 2);
        const cur = (m.month == month);
        return `<div style="display:flex;flex-direction:column;align-items:center;gap:5px;flex:1">
          <div style="font-size:0.6rem;color:var(--text-muted)">${m.total_collected > 0 ? '₱' + Number(m.total_collected).toLocaleString('en-PH',{maximumFractionDigits:0}) : ''}</div>
          <div style="width:100%;height:100px;display:flex;align-items:flex-end">
            <div style="width:100%;height:${h}%;background:${cur?'linear-gradient(180deg,var(--accent),var(--accent2))':'rgba(0,198,251,0.2)'};border-radius:4px 4px 0 0;min-height:3px"></div>
          </div>
          <div style="font-size:0.68rem;color:${cur?'var(--accent)':'var(--text-muted)'};font-weight:${cur?'700':'400'}">${Utils.monthName(m.month)}</div>
        </div>`;
      }).join('');

      document.getElementById('year-total-collected').textContent = Utils.currency(yearly.total_collected);
      document.getElementById('year-total-interest').textContent  = Utils.currency(yearly.total_interest);
      document.getElementById('year-new-principal').textContent   = Utils.currency(yearly.total_new_principal || 0);
    } catch(e) { console.error(e); }
  },

  async downloadMonthlyReport() {
    const year  = parseInt(document.getElementById('report-year').value);
    const month = parseInt(document.getElementById('report-month').value);
    const report = await DB.getMonthlyReport(year, month);
    Exporter.downloadMonthlyReportPDF(report, year, month);
  },

  toggleAmortizationDetails(element) {
    const panel = element?.nextElementSibling;
    if (!panel) return;
    panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
  },
};

window.App   = App;
window.Pages = Pages;
