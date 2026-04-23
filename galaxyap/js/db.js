// =========================================
//  Galaxy-AP — Data Layer (MySQL via PHP API)
// =========================================

const DB = {
  BASE: './api',

  async _fetch(url, options = {}) {
    try {
      const res = await fetch(url, {
        headers: { 'Content-Type': 'application/json' },
        ...options,
      });
      const raw = await res.text();
      let data;
      try {
        data = raw ? JSON.parse(raw) : {};
      } catch {
        const htmlTitle = raw.match(/<title>(.*?)<\/title>/i)?.[1];
        throw new Error(htmlTitle || 'Server returned a non-JSON response. Check PHP error logs.');
      }
      if (!res.ok) {
        throw new Error(data.error || `Request failed with status ${res.status}`);
      }
      if (data.error) throw new Error(data.error);
      return data;
    } catch (err) {
      Utils.toast('API Error: ' + err.message, 'error');
      throw err;
    }
  },

  // =====================
  //  BORROWERS
  // =====================
  async getLenders(search = '') {
    const url = `${this.BASE}/borrowers.php${search ? '?search=' + encodeURIComponent(search) : ''}`;
    return this._fetch(url);
  },

  async getLender(id) {
    return this._fetch(`${this.BASE}/borrowers.php?id=${id}`);
  },

  async addLender(data) {
    return this._fetch(`${this.BASE}/borrowers.php`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  async updateLender(id, data) {
    return this._fetch(`${this.BASE}/borrowers.php`, {
      method: 'PUT',
      body: JSON.stringify({ ...data, id }),
    });
  },

  async deleteLender(id) {
    return this._fetch(`${this.BASE}/borrowers.php?id=${id}`, { method: 'DELETE' });
  },

  // =====================
  //  PAYMENTS
  // =====================
  async getPayments(search = '') {
    const url = `${this.BASE}/payments.php${search ? '?search=' + encodeURIComponent(search) : ''}`;
    return this._fetch(url);
  },

  async getPayment(id) {
    return this._fetch(`${this.BASE}/payments.php?id=${id}`);
  },

  async getPaymentsForLender(borrowerId) {
    return this._fetch(`${this.BASE}/payments.php?borrower_id=${borrowerId}`);
  },

  async recordPayment(borrowerId, scheduleSeq, amount, paymentDate, notes, paymentType = 'full') {
    return this._fetch(`${this.BASE}/payments.php`, {
      method: 'POST',
      body: JSON.stringify({ borrower_id: borrowerId, schedule_seq: scheduleSeq, amount, payment_date: paymentDate, notes, payment_type: paymentType }),
    });
  },

  async updatePayment(paymentId, borrowerId, scheduleSeq, amount, paymentDate, notes, paymentType = 'full') {
    return this._fetch(`${this.BASE}/payments.php`, {
      method: 'PUT',
      body: JSON.stringify({ id: paymentId, borrower_id: borrowerId, schedule_seq: scheduleSeq, amount, payment_date: paymentDate, notes, payment_type: paymentType }),
    });
  },

  async unrecordPayment(paymentId) {
    return this._fetch(`${this.BASE}/payments.php?id=${paymentId}`, { method: 'DELETE' });
  },

  // =====================
  //  REPORTS / STATS
  // =====================
  async getDashboardStats() {
    return this._fetch(`${this.BASE}/reports.php?type=dashboard`);
  },

  async getMonthlyReport(year, month) {
    return this._fetch(`${this.BASE}/reports.php?type=monthly&year=${year}&month=${month}`);
  },

  async getYearlyReport(year) {
    return this._fetch(`${this.BASE}/reports.php?type=yearly&year=${year}`);
  },

  async getDeletedLenders() {
    return this._fetch(`${this.BASE}/reports.php?type=deleted`);
  },

  async restoreLender(id) {
    return this._fetch(`${this.BASE}/reports.php?type=restore`, {
      method: 'POST',
      body: JSON.stringify({ id }),
    });
  },
};

window.DB = DB;
