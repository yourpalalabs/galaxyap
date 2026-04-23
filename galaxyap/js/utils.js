// =========================================
//  Galaxy-AP — Utilities
// =========================================

const Utils = {
  currency(v, symbol = '₱') {
    const num = parseFloat(v);
    if (v == null || isNaN(num)) return symbol + '0.00';
    return symbol + num.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  },

  date(str) {
    if (!str) return '—';
    const d = new Date(str + (str.length === 10 ? 'T00:00:00' : ''));
    return d.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: '2-digit' });
  },

  today() { return new Date().toISOString().split('T')[0]; },

  monthName(m) {
    return ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][m - 1];
  },

  fullMonthName(m) {
    return ['January','February','March','April','May','June','July','August','September','October','November','December'][m - 1];
  },

  daysUntil(dateStr) {
    const today = new Date(); today.setHours(0,0,0,0);
    const target = new Date(dateStr + 'T00:00:00');
    return Math.round((target - today) / 86400000);
  },

  rowStatus(dueDate, paid) {
    if (paid || paid == 1) return 'paid';
    const days = this.daysUntil(dueDate);
    if (days < 0) return 'overdue';
    if (days <= 5) return 'due-soon';
    return 'upcoming';
  },

  statusBadge(dueDate, paid) {
    if (paid == 1 || paid === true) return '<span class="badge badge-success">Paid</span>';
    const days = this.daysUntil(dueDate);
    if (days < 0) return `<span class="badge badge-danger">Overdue ${Math.abs(days)}d</span>`;
    if (days === 0) return '<span class="badge badge-warning">Due Today</span>';
    if (days <= 5) return `<span class="badge badge-warning">Due in ${days}d</span>`;
    return `<span class="badge badge-blue">Upcoming</span>`;
  },

  lenderStatusBadge(status) {
    if (status === 'completed') return '<span class="badge badge-success">Completed</span>';
    if (status === 'defaulted') return '<span class="badge badge-danger">Defaulted</span>';
    return '<span class="badge badge-blue">Active</span>';
  },

  paymentTypeLabel(type) {
    const t = (type || 'full').toLowerCase();
    if (t === 'interest') return '<span class="badge badge-warning">Interest</span>';
    if (t === 'principal') return '<span class="badge badge-blue">Principal</span>';
    return '<span class="badge badge-success">Full</span>';
  },

  componentPaidBadges(totalInterest, totalPrincipal, paidInterest, paidPrincipal) {
    const tI = parseFloat(totalInterest || 0);
    const tP = parseFloat(totalPrincipal || 0);
    const pI = parseFloat(paidInterest || 0);
    const pP = parseFloat(paidPrincipal || 0);
    const eps = 0.005;

    const interestDone = tI > 0 && pI >= (tI - eps);
    const principalDone = tP > 0 && pP >= (tP - eps);

    const badges = [];
    if (interestDone) badges.push('<span class="component-chip component-chip-interest">Interest Paid</span>');
    if (principalDone) badges.push('<span class="component-chip component-chip-principal">Principal Paid</span>');

    return badges.length ? `<div class="component-hints">${badges.join('')}</div>` : '';
  },

  componentPaidText(totalInterest, totalPrincipal, paidInterest, paidPrincipal) {
    const tI = parseFloat(totalInterest || 0);
    const tP = parseFloat(totalPrincipal || 0);
    const pI = parseFloat(paidInterest || 0);
    const pP = parseFloat(paidPrincipal || 0);
    const eps = 0.005;

    const parts = [];
    if (tI > 0 && pI >= (tI - eps)) parts.push('Interest paid');
    if (tP > 0 && pP >= (tP - eps)) parts.push('Principal paid');
    return parts.length ? parts.join(' + ') : '';
  },

  paymentComponentBadges(interestComponent, principalComponent) {
    const i = parseFloat(interestComponent || 0);
    const p = parseFloat(principalComponent || 0);
    const badges = [];
    if (i > 0) badges.push('<span class="component-chip component-chip-interest">Interest</span>');
    if (p > 0) badges.push('<span class="component-chip component-chip-principal">Principal</span>');
    return badges.length ? `<div class="component-hints">${badges.join('')}</div>` : '';
  },

  loanProgress(lender) {
    const total = lender.schedule ? lender.schedule.filter(r => r.seq > 0).length : (lender.total_payments || 0);
    const paid  = lender.schedule ? lender.schedule.filter(r => r.seq > 0 && (r.is_paid == 1 || r.is_paid === true)).length : (lender.paid_rows || 0);
    return total > 0 ? Math.round((paid / total) * 100) : 0;
  },

  toast(msg, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    const icons = { success: 'OK', error: 'ERR', info: 'i' };
    el.innerHTML = `<span>${icons[type] || 'i'}</span><span>${msg}</span>`;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateX(30px)';
      el.style.transition = 'all 0.3s ease';
      setTimeout(() => el.remove(), 300);
    }, 3200);
  },

  confirm(msg) { return window.confirm(msg); },

  esc(str) {
    if (!str) return '';
    return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  },

  totalInterestFromSchedule(schedule) {
    return (schedule || []).reduce((s, r) => s + parseFloat(r.interest || 0), 0);
  },

  totalAmortizationFromSchedule(schedule) {
    return (schedule || []).reduce((s, r) => s + parseFloat(r.total_amortization || 0), 0);
  },

  paymentsFromTerms(termsMonths, paymentIntervalDays) {
    const months = parseFloat(termsMonths);
    const interval = parseInt(paymentIntervalDays, 10) || 30;
    if (!months || months <= 0) return 0;

    if (interval === 30) return months;
    if (interval === 15) return months * 2;

    // Fallback for non-standard intervals.
    return Math.max(1, Math.round((months * 30) / interval));
  },

  inferTermsMonths(totalPayments, paymentIntervalDays) {
    const payments = parseFloat(totalPayments);
    const interval = parseInt(paymentIntervalDays, 10) || 30;
    if (!payments || payments <= 0) return 0;

    if (interval === 30) return payments;
    if (interval === 15) return payments / 2;

    return (payments * interval) / 30;
  },

  formatTerms(totalPayments, paymentIntervalDays) {
    const months = this.inferTermsMonths(totalPayments, paymentIntervalDays);
    if (!months) return '—';
    const rounded = Math.round(months * 10) / 10;
    const label = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
    return `${label} month${rounded === 1 ? '' : 's'}`;
  },

  calcMaturityDate(dateGranted, termsMonths) {
    const months = Math.round(parseFloat(termsMonths));
    if (!dateGranted || !months || months <= 0) return '';

    const base = new Date(`${dateGranted}T00:00:00`);
    if (Number.isNaN(base.getTime())) return '';

    const year = base.getFullYear();
    const month = base.getMonth();
    const day = base.getDate();
    const target = new Date(year, month + months, 1);
    const daysInTargetMonth = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    target.setDate(Math.min(day, daysInTargetMonth));

    const yyyy = target.getFullYear();
    const mm = String(target.getMonth() + 1).padStart(2, '0');
    const dd = String(target.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  },
};

window.Utils = Utils;
