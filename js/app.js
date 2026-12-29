/* 樓管好幫手 PropertyOwnersHub v1.1.0 — local-first PWA.
   Resident data: localStorage on this device only. No analytics, no upload.
   Fees are records only (never collect). Notices are text only (never auto-send). */
(function () {
  'use strict';
  var C = window.POHCore, I = window.POHI18n;
  var LS_STATE = 'poh_state_v1', LS_AGENTS = 'poh_agents_v1', LS_PIN = 'poh_pin_v1', LS_DISMISS = 'poh_dismissed_update';

  var state = loadState();
  var agents = loadJSON(LS_AGENTS, []);
  var view = 'home';
  var ticketFilter = 'all';
  var residentQuery = '';
  var noticeDraft = { template: 'water', title: '', body: '' };
  var financePeriod = C.periodOf(C.todayStr());
  var feePeriod = C.periodOf(C.todayStr());

  function loadJSON(k, fallback) {
    try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
  }
  function loadState() {
    var s = loadJSON(LS_STATE, null);
    if (!s) return C.emptyState();
    try { return C.importState(s); } catch (e) { return C.emptyState(); }
  }
  function save() { try { localStorage.setItem(LS_STATE, JSON.stringify(state)); } catch (e) { toast('⚠ storage full'); } }
  function saveAgents() { try { localStorage.setItem(LS_AGENTS, JSON.stringify(agents)); } catch (e) {} }
  function lang() { return state.settings.lang || 'zh-Hant'; }
  function t(key, vars) { return I.t(lang(), key, vars); }
  function esc(s) { return C.esc(s); }
  function money(v) { return 'HK$' + C.num(v).toLocaleString('en-HK', { minimumFractionDigits: 0, maximumFractionDigits: 2 }); }
  function role() { return state.settings.role || 'admin'; }
  function can(action) { return C.can(role(), action); }
  function guard(action) { if (!can(action)) { toast(t('readOnly')); return false; } return true; }

  var toastTimer = null;
  function toast(msg) {
    var el = document.getElementById('toast');
    el.textContent = msg; el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 3200);
  }

  /* ---------- shell ---------- */
  var NAV = [
    ['home', 'navHome'], ['residents', 'navResidents'], ['fees', 'navFees'], ['tickets', 'navTickets'],
    ['meetings', 'navMeetings'], ['notices', 'navNotices'], ['finance', 'navFinance'],
    ['reminders', 'navReminders'], ['ai', 'navAI'], ['settings', 'navSettings']
  ];
  function applySettings() {
    var s = state.settings;
    document.documentElement.lang = lang();
    document.body.classList.toggle('elder', !!s.elder);
    document.body.classList.toggle('high-contrast', !!s.highContrast);
    document.body.classList.toggle('reduce-motion', !!s.reduceMotion || !!s.lowStimulus);
    document.body.classList.toggle('simple-mode', s.mode !== 'advanced');
    document.getElementById('appName').textContent = t('appName');
    document.getElementById('appSub').textContent = (state.building.name ? state.building.name + ' · ' : '') + t('appSub');
    document.getElementById('langSel').value = lang();
    document.querySelectorAll('#modeSeg .seg-btn').forEach(function (b) {
      b.textContent = b.dataset.mode === 'simple' ? t('simple') : t('advanced');
      b.setAttribute('aria-pressed', String((s.mode || 'simple') === b.dataset.mode));
    });
    var eb = document.getElementById('elderBtn');
    eb.textContent = t('elder'); eb.setAttribute('aria-pressed', String(!!s.elder));
    document.getElementById('lockBtn').hidden = !localStorage.getItem(LS_PIN);
    document.getElementById('footerNote').textContent = t('footerNote', { version: C.VERSION });
    document.getElementById('installHint').textContent = t('installHint');
    renderNav();
  }
  function renderNav() {
    document.getElementById('mainNav').innerHTML = NAV.map(function (n) {
      return '<button type="button" class="nav-btn" data-view="' + n[0] + '"' +
        (view === n[0] ? ' aria-current="page"' : '') + '>' + esc(t(n[1])) + '</button>';
    }).join('');
    document.querySelectorAll('.nav-btn').forEach(function (b) {
      b.addEventListener('click', function () { view = b.dataset.view; render(); document.getElementById('main').focus(); });
    });
  }

  /* ---------- modal form helper ---------- */
  function openModal(html) {
    var root = document.getElementById('modalRoot');
    root.innerHTML = '<div class="modal-backdrop"><div class="modal" role="dialog" aria-modal="true">' + html + '</div></div>';
    root.querySelector('.modal-backdrop').addEventListener('click', function (e) {
      if (e.target === e.currentTarget) closeModal();
    });
    var first = root.querySelector('input,select,textarea,button');
    if (first) first.focus();
  }
  function closeModal() { document.getElementById('modalRoot').innerHTML = ''; }
  function field(label, inner) { return '<label class="field"><span>' + esc(label) + '</span>' + inner + '</label>'; }
  function input(name, value, type, extra) {
    return '<input name="' + name + '" type="' + (type || 'text') + '" value="' + esc(value == null ? '' : value) + '" ' + (extra || '') + '>';
  }
  function select(name, options, value) {
    return '<select name="' + name + '">' + options.map(function (o) {
      return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(value) ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
    }).join('') + '</select>';
  }
  function formModal(title, fieldsHtml, onSubmit) {
    openModal('<h2>' + esc(title) + '</h2><form id="modalForm"><div class="form-grid">' + fieldsHtml + '</div>' +
      '<p class="error" id="formError" role="alert"></p><div class="row" style="margin-top:1rem">' +
      '<button type="submit" class="btn btn-primary">' + esc(t('save')) + '</button>' +
      '<button type="button" class="btn btn-ghost" id="modalCancel">' + esc(t('cancel')) + '</button></div></form>');
    document.getElementById('modalCancel').addEventListener('click', closeModal);
    document.getElementById('modalForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var data = {};
      new FormData(e.target).forEach(function (v, k) { data[k] = v; });
      var err = onSubmit(data);
      if (err) document.getElementById('formError').textContent = err;
      else { closeModal(); save(); render(); toast(t('saved')); }
    });
  }
  function confirmAction(msg, fn) {
    openModal('<h2>' + esc(msg) + '</h2><div class="row"><button type="button" class="btn btn-danger" id="cfYes">' +
      esc(t('del')) + '</button><button type="button" class="btn btn-ghost" id="cfNo">' + esc(t('cancel')) + '</button></div>');
    document.getElementById('cfNo').addEventListener('click', closeModal);
    document.getElementById('cfYes').addEventListener('click', function () { closeModal(); fn(); save(); render(); });
  }
  function download(filename, text, mime) {
    var blob = new Blob(['\uFEFF' + text], { type: (mime || 'text/plain') + ';charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast(t('copied')); }, function () { toast(t('copyFail')); });
    } else toast(t('copyFail'));
  }

  /* ---------- views ---------- */
  function statCard(num, lbl) { return '<div class="card stat"><div class="num">' + esc(num) + '</div><div class="lbl">' + esc(lbl) + '</div></div>'; }

  function viewHome() {
    var today = C.todayStr(), period = C.periodOf(today);
    var col = C.collectionRate(state, period);
    var arr = C.arrearsList(state, today);
    var ts = C.ticketStats(state, today);
    var upcoming = C.dueReminders(state, today, 14);
    var empty = !state.residents.length && !state.tickets.length;
    return '<section class="hero"><h2>' + esc(state.building.name || t('appName')) + '</h2><p>' + esc(t('tagline')) + '</p>' +
      '<p><strong>' + esc(t('privacyNote')) + '</strong></p>' +
      (empty ? '<div class="row"><button type="button" class="btn btn-primary" id="demoBtn">' + esc(t('demoData')) + '</button></div>' : '') +
      '</section>' +
      '<h2>' + esc(t('dashboard')) + '</h2><div class="grid">' +
      statCard(state.residents.length, t('units')) +
      statCard(col.rate == null ? '—' : col.rate + '%', t('collectionRate')) +
      statCard(arr.length + ' · ' + money(arr.reduce(function (s, a) { return s + a.balance; }, 0)), t('arrearsUnits') + ' / ' + t('arrearsTotal')) +
      statCard(money(C.fundBalance(state)), t('fundBalance')) +
      statCard(ts.open, t('openTickets')) +
      statCard(ts.overdue, t('overdueTickets')) +
      '</div>' +
      '<section class="panel"><h3>' + esc(t('quickActions')) + '</h3><div class="quick-grid">' +
      [['residents', 'addResident'], ['fees', 'recordPayment'], ['tickets', 'newTicket'], ['meetings', 'newMeeting'], ['notices', 'makeNotice'], ['finance', 'viewFinance']]
        .map(function (q) { return '<button type="button" class="quick-btn" data-goto="' + q[0] + '">' + esc(t(q[1])) + '</button>'; }).join('') +
      '</div></section>' +
      '<section class="panel"><h3>' + esc(t('upcoming')) + '</h3>' + reminderListHtml(upcoming.slice(0, 8)) + '</section>';
  }
  function reminderListHtml(list) {
    if (!list.length) return '<p class="muted">' + esc(t('noData')) + '</p>';
    var kindLabel = { fee_overdue: t('kindFeeOverdue'), ticket_due: t('kindTicketDue'), meeting: t('kindMeeting'),
      insurance: t('kindInsurance'), contract: t('kindContract'), licence: t('kindLicence'), custom: t('kindCustom') };
    return '<div class="table-wrap"><table><thead><tr><th>' + esc(t('date')) + '</th><th>' + esc(t('reminderKind')) +
      '</th><th>' + esc(t('title')) + '</th><th></th></tr></thead><tbody>' + list.map(function (r) {
      var when = r.overdue ? '<span class="badge overdue">' + esc(t('overdue')) + '</span>'
        : r.days === 0 ? esc(t('today')) : r.days === 1 ? esc(t('tomorrow')) : r.days + ' ' + esc(t('inDays'));
      return '<tr><td>' + esc(r.date) + '</td><td><span class="badge">' + esc(kindLabel[r.kind] || r.kind) + '</span></td><td>' +
        esc(r.ref) + (r.amount ? ' · ' + money(r.amount) : '') + '</td><td>' + when + '</td></tr>';
    }).join('') + '</tbody></table></div>';
  }

  function viewResidents() {
    var list = C.searchResidents(state.residents, residentQuery);
    var typeLabel = { owner: t('owner'), tenant: t('tenant'), other: t('other') };
    return '<section class="panel"><div class="row spread"><h2>' + esc(t('navResidents')) + ' (' + state.residents.length + ')</h2>' +
      '<div class="row"><button type="button" class="btn btn-primary" id="addResidentBtn">' + esc(t('addResident')) + '</button>' +
      '<button type="button" class="btn advanced-only" id="exportResidentsBtn">' + esc(t('exportCSV')) + '</button>' +
      '<label class="btn advanced-only" style="display:inline-flex;align-items:center">' + esc(t('importCSV')) +
      '<input type="file" id="importResidentsFile" accept=".csv,text/csv" class="sr"></label></div></div>' +
      '<p class="muted advanced-only">' + esc(t('csvHint')) + '</p>' +
      '<label class="field"><span>' + esc(t('search')) + '</span><input id="residentSearch" type="search" value="' + esc(residentQuery) + '"></label>' +
      (list.length ? '<div class="table-wrap"><table><thead><tr><th>' + esc(t('unit')) + '</th><th>' + esc(t('name')) + '</th><th>' +
        esc(t('type')) + '</th><th>' + esc(t('shares')) + '</th><th>' + esc(t('phone')) + '</th><th>' + esc(t('balance')) +
        '</th><th></th></tr></thead><tbody>' + list.map(function (r) {
        var bal = C.unitBalance(state, r.unit).balance;
        return '<tr><td><strong>' + esc(r.unit) + '</strong></td><td>' + esc(r.name) + '</td><td>' + esc(typeLabel[r.type] || r.type) +
          '</td><td>' + esc(r.shares) + '</td><td>' + esc(r.phone) + '</td><td>' + (bal > 0 ? '<strong>' + money(bal) + '</strong>' : money(0)) +
          '</td><td><div class="row"><button type="button" class="btn btn-small" data-edit-resident="' + esc(r.id) + '">' + esc(t('edit')) +
          '</button><button type="button" class="btn btn-small btn-danger" data-del-resident="' + esc(r.id) + '">' + esc(t('del')) + '</button></div></td></tr>';
      }).join('') + '</tbody></table></div>' : '<p class="muted">' + esc(t('noData')) + '</p>') + '</section>';
  }
  function residentForm(existing) {
    if (!guard('editResidents')) return;
    var r = existing || { unit: '', name: '', type: 'owner', shares: '', phone: '', email: '', moveIn: '', notes: '' };
    formModal(existing ? t('edit') : t('addResident'),
      field(t('unit') + ' *', input('unit', r.unit, 'text', 'required')) +
      field(t('name') + ' *', input('name', r.name, 'text', 'required')) +
      field(t('type'), select('type', [['owner', t('owner')], ['tenant', t('tenant')], ['other', t('other')]], r.type)) +
      field(t('shares'), input('shares', r.shares, 'number', 'min="0" step="any"')) +
      field(t('phone'), input('phone', r.phone, 'tel')) +
      field(t('email'), input('email', r.email, 'email')) +
      field(t('moveIn'), input('moveIn', r.moveIn, 'date')) +
      field(t('notes'), input('notes', r.notes)),
      function (d) {
        var rec = { id: existing ? existing.id : C.uid('res'), unit: C.normalizeUnit(d.unit), name: d.name.trim(),
          type: d.type, shares: d.shares === '' ? '' : C.num(d.shares), phone: d.phone.trim(), email: d.email.trim(),
          moveIn: d.moveIn, notes: d.notes.trim() };
        var errs = C.validateResident(rec, state.residents, rec.id);
        if (errs.length) return t('required') + ' (' + errs.join(', ') + ')';
        if (existing) state.residents = state.residents.map(function (x) { return x.id === rec.id ? rec : x; });
        else state.residents.push(rec);
        return null;
      });
  }

  function viewFees() {
    var today = C.todayStr();
    var col = C.collectionRate(state, feePeriod);
    var arr = C.arrearsList(state, today);
    var aging = C.agingBuckets(state, today);
    var unitOptions = state.residents.map(function (r) { return [r.unit, r.unit + ' ' + r.name]; });
    return '<section class="panel"><h2>' + esc(t('feesTitle')) + '</h2><p class="muted">' + esc(t('feesNote')) + '</p>' +
      '<div class="grid">' + statCard(money(col.charged), t('charge') + ' ' + feePeriod) +
      statCard(money(col.paid), t('paid')) +
      statCard(col.rate == null ? '—' : col.rate + '%', t('collectionRate')) +
      statCard(money(arr.reduce(function (s, a) { return s + a.balance; }, 0)), t('arrearsTotal')) + '</div>' +
      '<div class="form-grid"><label class="field"><span>' + esc(t('period')) + '</span>' +
      '<input id="feePeriodInput" type="month" value="' + esc(feePeriod) + '"></label></div>' +
      '<div class="row" style="margin-top:1rem">' +
      '<button type="button" class="btn btn-primary" id="genChargesBtn">' + esc(t('generateCharges')) + '</button>' +
      '<button type="button" class="btn" id="addChargeBtn">' + esc(t('add')) + ' ' + esc(t('charge')) + '</button>' +
      '<button type="button" class="btn btn-warm" id="addPaymentBtn">' + esc(t('recordPayment')) + '</button>' +
      '<button type="button" class="btn advanced-only" id="exportArrearsBtn">' + esc(t('exportArrearsCSV')) + '</button></div>' +
      (unitOptions.length ? '' : '<p class="error">' + esc(t('noData')) + ' — ' + esc(t('addResident')) + '</p>') +
      '</section>' +
      '<section class="panel"><h3>' + esc(t('arrears')) + '</h3>' +
      (arr.length ? '<div class="table-wrap"><table><thead><tr><th>' + esc(t('unit')) + '</th><th>' + esc(t('balance')) + '</th><th>' +
        esc(t('oldestDue')) + '</th><th>' + esc(t('overdueDays')) + '</th></tr></thead><tbody>' + arr.map(function (a) {
        return '<tr><td><strong>' + esc(a.unit) + '</strong></td><td>' + money(a.balance) + '</td><td>' + esc(a.oldestDue || '—') +
          '</td><td>' + (a.overdueDays > 0 ? '<span class="badge overdue">' + a.overdueDays + '</span>' : '0') + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<p class="ok-text">' + esc(t('noData')) + '</p>') + '</section>' +
      '<section class="panel advanced-only"><h3>' + esc(t('aging')) + '</h3><div class="grid">' +
      statCard(money(aging.current), t('agingCurrent')) + statCard(money(aging.d1_30), t('aging1')) +
      statCard(money(aging.d31_60), t('aging2')) + statCard(money(aging.d61_90), t('aging3')) +
      statCard(money(aging.over90), t('aging4')) + '</div></section>' +
      '<section class="panel advanced-only"><h3>' + esc(t('payment')) + '</h3>' + paymentsTable() + '</section>';
  }
  function paymentsTable() {
    var list = state.payments.slice().sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); }).slice(0, 50);
    if (!list.length) return '<p class="muted">' + esc(t('noData')) + '</p>';
    var mLabel = { cash: t('cash'), bank: t('bank'), cheque: t('cheque'), autopay: t('autopay'), fps: t('fps') };
    return '<div class="table-wrap"><table><thead><tr><th>' + esc(t('date')) + '</th><th>' + esc(t('unit')) + '</th><th>' +
      esc(t('period')) + '</th><th>' + esc(t('amount')) + '</th><th>' + esc(t('method')) + '</th><th>' + esc(t('ref')) + '</th><th></th></tr></thead><tbody>' +
      list.map(function (p) {
        return '<tr><td>' + esc(p.date) + '</td><td>' + esc(p.unit) + '</td><td>' + esc(p.period) + '</td><td>' + money(p.amount) +
          '</td><td>' + esc(mLabel[p.method] || p.method) + '</td><td>' + esc(p.ref) + '</td>' +
          '<td><button type="button" class="btn btn-small btn-danger" data-del-payment="' + esc(p.id) + '">' + esc(t('del')) + '</button></td></tr>';
      }).join('') + '</tbody></table></div>';
  }
  function chargeForm() {
    if (!guard('editFees')) return;
    var units = state.residents.map(function (r) { return [r.unit, r.unit + ' ' + r.name]; });
    if (!units.length) { toast(t('noData')); return; }
    formModal(t('add') + ' ' + t('charge'),
      field(t('unit'), select('unit', units, units[0][0])) +
      field(t('period'), input('period', feePeriod, 'month', 'required')) +
      field(t('label'), input('label', '管理費', 'text', 'required')) +
      field(t('amount'), input('amount', '', 'number', 'min="0" step="any" required')) +
      field(t('dueDate'), input('dueDate', feePeriod + '-15', 'date')),
      function (d) {
        if (!C.validPeriod(d.period) || C.num(d.amount) <= 0) return t('required');
        state.charges.push({ id: C.uid('chg'), unit: C.normalizeUnit(d.unit), period: d.period, label: d.label.trim(),
          amount: C.round2(d.amount), dueDate: d.dueDate, note: '' });
        return null;
      });
  }
  function paymentForm() {
    if (!guard('editFees')) return;
    var units = state.residents.map(function (r) { return [r.unit, r.unit + ' ' + r.name]; });
    if (!units.length) { toast(t('noData')); return; }
    formModal(t('recordPayment'),
      field(t('unit'), select('unit', units, units[0][0])) +
      field(t('period'), input('period', feePeriod, 'month', 'required')) +
      field(t('amount'), input('amount', '', 'number', 'min="0" step="any" required')) +
      field(t('date'), input('date', C.todayStr(), 'date', 'required')) +
      field(t('method'), select('method', [['bank', t('bank')], ['cash', t('cash')], ['cheque', t('cheque')], ['autopay', t('autopay')], ['fps', t('fps')]], 'bank')) +
      field(t('ref'), input('ref', '')) + field(t('notes'), input('note', '')),
      function (d) {
        if (!C.validPeriod(d.period) || C.num(d.amount) <= 0) return t('required');
        state.payments.push({ id: C.uid('pay'), unit: C.normalizeUnit(d.unit), period: d.period, amount: C.round2(d.amount),
          date: d.date, method: d.method, ref: d.ref.trim(), note: d.note.trim() });
        return null;
      });
  }
  function generateChargesForm() {
    if (!guard('editFees')) return;
    formModal(t('generateCharges'),
      field(t('period'), input('period', feePeriod, 'month', 'required')) +
      field(t('label'), input('label', '管理費', 'text', 'required')) +
      field(t('amount') + ' / ' + t('unit'), input('amount', '', 'number', 'min="0" step="any" required')) +
      field(t('dueDate'), input('dueDate', feePeriod + '-15', 'date')),
      function (d) {
        var res = C.generateMonthlyCharges(state, d.period, C.num(d.amount), d.dueDate, d.label.trim());
        if (!res.added && !res.skipped) return t('required');
        state.charges = state.charges.concat(res.charges);
        setTimeout(function () { toast(t('imported') + ': +' + res.added + ' / ' + t('skipped') + ' ' + res.skipped); }, 50);
        return null;
      });
  }

  function viewTickets() {
    var ts = C.ticketStats(state);
    var list = C.sortTickets(state.tickets).filter(function (tk) {
      if (ticketFilter === 'open') return tk.status !== 'done' && tk.status !== 'closed';
      if (ticketFilter === 'done') return tk.status === 'done' || tk.status === 'closed';
      return true;
    });
    var stLabel = { open: t('stOpen'), assigned: t('stAssigned'), in_progress: t('stProgress'), waiting_parts: t('stWaiting'), done: t('stDone'), closed: t('stClosed') };
    var prLabel = { urgent: t('urgent'), high: t('high'), normal: t('normal'), low: t('low') };
    var catLabel = { electrical: t('catElectrical'), plumbing: t('catPlumbing'), lift: t('catLift'), cleaning: t('catCleaning'), security: t('catSecurity'), structure: t('catStructure'), other: t('catOther') };
    return '<section class="panel"><div class="row spread"><h2>' + esc(t('ticketsTitle')) + '</h2>' +
      '<button type="button" class="btn btn-primary" id="addTicketBtn">' + esc(t('newTicket')) + '</button></div>' +
      '<div class="grid">' + statCard(ts.open, t('openTickets')) + statCard(ts.overdue, t('overdueTickets')) +
      statCard(money(ts.estCostOpen), t('estCost')) + statCard(money(ts.actualCostDone), t('actualCost')) + '</div>' +
      '<div class="row" role="group" aria-label="filter">' +
      [['all', 'filterAll'], ['open', 'filterOpen'], ['done', 'filterDone']].map(function (f) {
        return '<button type="button" class="chip-btn" data-ticket-filter="' + f[0] + '" aria-pressed="' + (ticketFilter === f[0]) + '">' + esc(t(f[1])) + '</button>';
      }).join('') + '</div>' +
      (list.length ? list.map(function (tk) {
        var overdue = tk.due && tk.due < C.todayStr() && tk.status !== 'done' && tk.status !== 'closed';
        return '<article class="card" style="margin-top:1rem"><div class="row spread"><h3 style="margin:0">' + esc(tk.title) + '</h3>' +
          '<span><span class="badge ' + esc(tk.priority) + '">' + esc(prLabel[tk.priority] || tk.priority) + '</span> ' +
          '<span class="badge' + (tk.status === 'done' || tk.status === 'closed' ? ' done' : '') + '">' + esc(stLabel[tk.status] || tk.status) + '</span>' +
          (overdue ? ' <span class="badge overdue">' + esc(t('overdue')) + '</span>' : '') + '</span></div>' +
          '<p class="muted">' + esc(catLabel[tk.category] || tk.category) + ' · ' + esc(tk.location) + ' · ' + esc(t('dueDate')) + ': ' + esc(tk.due || '—') +
          (tk.assignee ? ' · ' + esc(t('assignee')) + ': ' + esc(tk.assignee) : '') + (tk.vendor ? ' · ' + esc(tk.vendor) : '') +
          ' · ' + esc(t('estCost')) + ' ' + money(tk.estCost) + (C.num(tk.actualCost) ? ' · ' + esc(t('actualCost')) + ' ' + money(tk.actualCost) : '') + '</p>' +
          ((tk.updates || []).length ? '<details><summary>' + esc(t('updates')) + ' (' + tk.updates.length + ')</summary><ul>' +
            tk.updates.map(function (u) { return '<li>' + esc(u.date) + ' — ' + esc(u.text) + '</li>'; }).join('') + '</ul></details>' : '') +
          '<div class="row" style="margin-top:.7rem"><button type="button" class="btn btn-small" data-edit-ticket="' + esc(tk.id) + '">' + esc(t('edit')) + '</button>' +
          '<button type="button" class="btn btn-small" data-update-ticket="' + esc(tk.id) + '">' + esc(t('addUpdate')) + '</button>' +
          '<button type="button" class="btn btn-small btn-danger" data-del-ticket="' + esc(tk.id) + '">' + esc(t('del')) + '</button></div></article>';
      }).join('') : '<p class="muted">' + esc(t('noData')) + '</p>') + '</section>';
  }
  function ticketForm(existing) {
    if (!guard('editTickets')) return;
    var tk = existing || { title: '', location: '', category: 'other', priority: 'normal', status: 'open', assignee: '', vendor: '', estCost: '', actualCost: '', due: C.addDays(C.todayStr(), 7) };
    formModal(existing ? t('edit') : t('newTicket'),
      field(t('title') + ' *', input('title', tk.title, 'text', 'required')) +
      field(t('location'), input('location', tk.location)) +
      field(t('category'), select('category', [['electrical', t('catElectrical')], ['plumbing', t('catPlumbing')], ['lift', t('catLift')], ['cleaning', t('catCleaning')], ['security', t('catSecurity')], ['structure', t('catStructure')], ['other', t('catOther')]], tk.category)) +
      field(t('priority'), select('priority', [['urgent', t('urgent')], ['high', t('high')], ['normal', t('normal')], ['low', t('low')]], tk.priority)) +
      field(t('status'), select('status', [['open', t('stOpen')], ['assigned', t('stAssigned')], ['in_progress', t('stProgress')], ['waiting_parts', t('stWaiting')], ['done', t('stDone')], ['closed', t('stClosed')]], tk.status)) +
      field(t('assignee'), input('assignee', tk.assignee)) + field(t('vendor'), input('vendor', tk.vendor)) +
      field(t('estCost'), input('estCost', tk.estCost, 'number', 'min="0" step="any"')) +
      field(t('actualCost'), input('actualCost', tk.actualCost, 'number', 'min="0" step="any"')) +
      field(t('dueDate'), input('due', tk.due, 'date')),
      function (d) {
        if (!d.title.trim()) return t('required');
        var rec = { id: existing ? existing.id : C.uid('tkt'), title: d.title.trim(), location: d.location.trim(),
          category: d.category, priority: d.priority, status: d.status, assignee: d.assignee.trim(), vendor: d.vendor.trim(),
          estCost: C.round2(d.estCost), actualCost: C.round2(d.actualCost),
          created: existing ? existing.created : C.todayStr(), due: d.due,
          updates: existing ? (existing.updates || []) : [{ date: C.todayStr(), text: t('stOpen') }] };
        if (existing) state.tickets = state.tickets.map(function (x) { return x.id === rec.id ? rec : x; });
        else state.tickets.push(rec);
        return null;
      });
  }

  function viewMeetings() {
    var typeLabel = { agm: t('agm'), egm: t('egm'), committee: t('committee') };
    var list = state.meetings.slice().sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
    return '<section class="panel"><div class="row spread"><h2>' + esc(t('meetingsTitle')) + '</h2>' +
      '<button type="button" class="btn btn-primary" id="addMeetingBtn">' + esc(t('newMeeting')) + '</button></div>' +
      (list.length ? list.map(function (m) {
        return '<article class="card" style="margin-top:1rem"><h3 style="margin-top:0">' + esc(m.title) +
          ' <span class="badge">' + esc(typeLabel[m.type] || m.type) + '</span></h3>' +
          '<p class="muted">' + esc(m.date) + ' ' + esc(m.time) + ' · ' + esc(m.venue) + '</p>' +
          ((m.agenda || []).length ? '<p><strong>' + esc(t('agenda')) + '</strong></p><ol>' + m.agenda.map(function (a) { return '<li>' + esc(a) + '</li>'; }).join('') + '</ol>' : '') +
          (m.minutes ? '<details><summary>' + esc(t('minutes')) + '</summary><p style="white-space:pre-wrap">' + esc(m.minutes) + '</p></details>' : '') +
          '<div class="row"><button type="button" class="btn btn-small" data-copy-agenda="' + esc(m.id) + '">' + esc(t('copyAgenda')) + '</button>' +
          '<button type="button" class="btn btn-small" data-copy-minutes="' + esc(m.id) + '">' + esc(t('copyMinutes')) + '</button>' +
          '<button type="button" class="btn btn-small" data-edit-meeting="' + esc(m.id) + '">' + esc(t('edit')) + '</button>' +
          '<button type="button" class="btn btn-small btn-danger" data-del-meeting="' + esc(m.id) + '">' + esc(t('del')) + '</button></div></article>';
      }).join('') : '<p class="muted">' + esc(t('noData')) + '</p>') + '</section>';
  }
  function meetingForm(existing) {
    if (!guard('editMeetings')) return;
    var m = existing || { type: 'committee', title: '', date: C.addDays(C.todayStr(), 14), time: '20:00', venue: '', agenda: [], minutes: '', decisions: [], attendees: '', quorum: '' };
    formModal(existing ? t('edit') : t('newMeeting'),
      field(t('meetingType'), select('type', [['committee', t('committee')], ['agm', t('agm')], ['egm', t('egm')]], m.type)) +
      field(t('title') + ' *', input('title', m.title, 'text', 'required')) +
      field(t('date'), input('date', m.date, 'date', 'required')) + field(t('time'), input('time', m.time, 'time')) +
      field(t('venue'), input('venue', m.venue)) +
      '<label class="field" style="grid-column:1/-1"><span>' + esc(t('agenda')) + '</span><textarea name="agenda">' + esc((m.agenda || []).join('\n')) + '</textarea></label>' +
      '<label class="field" style="grid-column:1/-1"><span>' + esc(t('minutes')) + '</span><textarea name="minutes">' + esc(m.minutes) + '</textarea></label>' +
      '<label class="field" style="grid-column:1/-1"><span>' + esc(t('decisions')) + '</span><textarea name="decisions">' + esc((m.decisions || []).join('\n')) + '</textarea></label>' +
      field(t('attendees'), input('attendees', m.attendees)) + field(t('quorum'), input('quorum', m.quorum)),
      function (d) {
        if (!d.title.trim()) return t('required');
        var lines = function (s) { return s.split('\n').map(function (x) { return x.trim(); }).filter(Boolean); };
        var rec = { id: existing ? existing.id : C.uid('mtg'), type: d.type, title: d.title.trim(), date: d.date, time: d.time,
          venue: d.venue.trim(), agenda: lines(d.agenda), minutes: d.minutes.trim(), decisions: lines(d.decisions),
          attendees: d.attendees.trim(), quorum: d.quorum.trim() };
        if (existing) state.meetings = state.meetings.map(function (x) { return x.id === rec.id ? rec : x; });
        else state.meetings.push(rec);
        return null;
      });
  }

  function viewNotices() {
    var tplKeys = [['water', 'tplWater'], ['repair', 'tplRepair'], ['typhoon', 'tplTyphoon'], ['cleaning', 'tplCleaning'],
      ['security', 'tplSecurity'], ['fee', 'tplFee'], ['arrears', 'tplArrears'], ['meeting', 'tplMeeting'], ['custom', 'tplCustom']];
    return '<section class="panel"><h2>' + esc(t('noticesTitle')) + '</h2><p class="muted">' + esc(t('noticeNote')) + '</p>' +
      '<div class="form-grid">' +
      field(t('template'), select('tplSel', tplKeys.map(function (k) { return [k[0], t(k[1])]; }), noticeDraft.template).replace('name="tplSel"', 'id="tplSel" name="tplSel"')) +
      field(t('date'), '<input id="noticeDate" type="date" value="' + esc(C.todayStr()) + '">') +
      field(t('time'), '<input id="noticeTime" type="text" placeholder="09:00–17:00">') +
      field(t('location'), '<input id="noticeLocation" type="text">') +
      field(t('unit') + ' / ' + t('amount'), '<input id="noticeUnitAmount" type="text" placeholder="1A / 1200">') +
      '</div><div class="row" style="margin:1rem 0"><button type="button" class="btn btn-primary" id="genNoticeBtn">' + esc(t('makeNotice')) + '</button></div>' +
      field(t('title'), '<input id="noticeTitle" type="text" value="' + esc(noticeDraft.title) + '">') +
      '<label class="field" style="margin-top:1rem"><span>' + esc(t('noticeBody')) + '</span>' +
      '<textarea id="noticeBody" style="min-height:180px">' + esc(noticeDraft.body) + '</textarea></label>' +
      '<div class="row" style="margin-top:1rem">' +
      '<button type="button" class="btn" id="copyNoticeBtn">' + esc(t('copyAgenda').replace(/議程|议程|agenda/i, '')) + '📋</button>' +
      '<button type="button" class="btn" id="readNoticeBtn">🔊 ' + esc(t('readAloud')) + '</button>' +
      '<button type="button" class="btn btn-ghost" id="stopReadBtn">' + esc(t('stopRead')) + '</button>' +
      '<button type="button" class="btn" id="printNoticeBtn">' + esc(t('print')) + '</button>' +
      '<button type="button" class="btn btn-primary" id="saveNoticeBtn">' + esc(t('saveNotice')) + '</button></div></section>' +
      '<section class="panel advanced-only"><h3>' + esc(t('saveNotice')) + ' (' + state.notices.length + ')</h3>' +
      (state.notices.length ? state.notices.slice().reverse().map(function (n) {
        return '<article class="card" style="margin-top:.8rem"><strong>' + esc(n.title) + '</strong> <span class="muted">' + esc(n.date) + '</span>' +
          '<p style="white-space:pre-wrap">' + esc(n.body) + '</p>' +
          '<button type="button" class="btn btn-small btn-danger" data-del-notice="' + esc(n.id) + '">' + esc(t('del')) + '</button></article>';
      }).join('') : '<p class="muted">' + esc(t('noData')) + '</p>') + '</section>';
  }
  function generateNotice() {
    var tpl = document.getElementById('tplSel').value;
    var def = C.NOTICE_TEMPLATES[tpl] || C.NOTICE_TEMPLATES.custom;
    var ua = document.getElementById('noticeUnitAmount').value.split('/');
    var vars = {
      building: state.building.name || t('appName'),
      date: document.getElementById('noticeDate').value,
      time: document.getElementById('noticeTime').value,
      location: document.getElementById('noticeLocation').value,
      venue: document.getElementById('noticeLocation').value,
      unit: (ua[0] || '').trim(), amount: (ua[1] || '').trim(),
      period: C.periodOf(C.todayStr()), agenda: '', content: ''
    };
    noticeDraft = { template: tpl, title: def.title, body: C.fillTemplate(def.body, vars) };
    render();
  }
  function speak(text) {
    if (!('speechSynthesis' in window)) { toast(t('copyFail')); return; }
    speechSynthesis.cancel();
    var u = new SpeechSynthesisUtterance(text);
    u.lang = lang() === 'en' ? 'en-US' : lang() === 'zh-Hans' ? 'zh-CN' : 'zh-HK';
    u.rate = state.settings.elder ? 0.85 : 1;
    speechSynthesis.speak(u);
  }

  function viewFinance() {
    var sum = C.monthlySummary(state, financePeriod);
    var catLabel = { cleaning: t('expCleaning'), security: t('expSecurity'), repair: t('expRepair'), utilities: t('expUtilities'), insurance: t('expInsurance'), management: t('expManagement'), other: t('expOther') };
    var expenses = state.expenses.filter(function (e) { return C.periodOf(e.date) === financePeriod; })
      .sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
    return '<section class="panel"><h2>' + esc(t('financeTitle')) + '</h2><p class="muted">' + esc(t('financeNote')) + '</p>' +
      '<div class="form-grid"><label class="field"><span>' + esc(t('period')) + '</span>' +
      '<input id="financePeriodInput" type="month" value="' + esc(financePeriod) + '"></label></div>' +
      '<h3>' + esc(t('monthlyReport')) + ' · ' + esc(financePeriod) + '</h3><div class="grid">' +
      statCard(money(sum.income), t('income')) + statCard(money(sum.expense), t('expense')) +
      statCard(money(sum.net), t('net')) + statCard(money(C.fundBalance(state)), t('fundBalance')) + '</div>' +
      (Object.keys(sum.byCategory).length ? '<div class="table-wrap"><table><thead><tr><th>' + esc(t('expCategory')) + '</th><th>' +
        esc(t('amount')) + '</th></tr></thead><tbody>' + Object.keys(sum.byCategory).map(function (k) {
          return '<tr><td>' + esc(catLabel[k] || k) + '</td><td>' + money(sum.byCategory[k]) + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '') +
      '<div class="row" style="margin-top:1rem"><button type="button" class="btn btn-primary" id="addExpenseBtn">' + esc(t('addExpense')) + '</button>' +
      '<button type="button" class="btn" id="exportFinanceBtn">' + esc(t('exportFinanceCSV')) + '</button>' +
      '<button type="button" class="btn" id="exportArrearsBtn2">' + esc(t('exportArrearsCSV')) + '</button>' +
      '<button type="button" class="btn btn-ghost" id="printFinanceBtn">' + esc(t('printReport')) + '</button></div></section>' +
      '<section class="panel"><h3>' + esc(t('expense')) + '</h3>' +
      (expenses.length ? '<div class="table-wrap"><table><thead><tr><th>' + esc(t('date')) + '</th><th>' + esc(t('expCategory')) +
        '</th><th>' + esc(t('label')) + '</th><th>' + esc(t('vendor')) + '</th><th>' + esc(t('amount')) + '</th><th></th></tr></thead><tbody>' +
        expenses.map(function (e) {
          return '<tr><td>' + esc(e.date) + '</td><td>' + esc(catLabel[e.category] || e.category) + '</td><td>' + esc(e.label) +
            '</td><td>' + esc(e.vendor) + '</td><td>' + money(e.amount) + '</td>' +
            '<td><button type="button" class="btn btn-small btn-danger" data-del-expense="' + esc(e.id) + '">' + esc(t('del')) + '</button></td></tr>';
        }).join('') + '</tbody></table></div>' : '<p class="muted">' + esc(t('noData')) + '</p>') + '</section>';
  }
  function expenseForm() {
    if (!guard('editFees')) return;
    formModal(t('addExpense'),
      field(t('date'), input('date', C.todayStr(), 'date', 'required')) +
      field(t('expCategory'), select('category', [['cleaning', t('expCleaning')], ['security', t('expSecurity')], ['repair', t('expRepair')], ['utilities', t('expUtilities')], ['insurance', t('expInsurance')], ['management', t('expManagement')], ['other', t('expOther')]], 'other')) +
      field(t('label') + ' *', input('label', '', 'text', 'required')) +
      field(t('amount'), input('amount', '', 'number', 'min="0" step="any" required')) +
      field(t('vendor'), input('vendor', '')) + field(t('notes'), input('note', '')),
      function (d) {
        if (!d.label.trim() || C.num(d.amount) <= 0) return t('required');
        state.expenses.push({ id: C.uid('exp'), date: d.date, category: d.category, label: d.label.trim(),
          amount: C.round2(d.amount), vendor: d.vendor.trim(), note: d.note.trim() });
        return null;
      });
  }

  function viewReminders() {
    var all = C.dueReminders(state, C.todayStr(), 365);
    return '<section class="panel"><div class="row spread"><h2>' + esc(t('remindersTitle')) + '</h2>' +
      '<button type="button" class="btn btn-primary" id="addReminderBtn">' + esc(t('addReminder')) + '</button></div>' +
      reminderListHtml(all) + '</section>' +
      '<section class="panel advanced-only"><h3>' + esc(t('addReminder')) + ' (' + state.reminders.length + ')</h3>' +
      (state.reminders.length ? '<div class="table-wrap"><table><tbody>' + state.reminders.map(function (r) {
        return '<tr><td>' + esc(r.date) + '</td><td>' + esc(r.title) + '</td><td>' + (r.done ? '✓ ' + esc(t('done')) : '') + '</td>' +
          '<td><div class="row"><button type="button" class="btn btn-small" data-toggle-reminder="' + esc(r.id) + '">' + esc(t('done')) + '</button>' +
          '<button type="button" class="btn btn-small btn-danger" data-del-reminder="' + esc(r.id) + '">' + esc(t('del')) + '</button></div></td></tr>';
      }).join('') + '</tbody></table></div>' : '<p class="muted">' + esc(t('noData')) + '</p>') + '</section>';
  }
  function reminderForm() {
    if (!guard('editMeetings')) return;
    formModal(t('addReminder'),
      field(t('title') + ' *', input('title', '', 'text', 'required')) +
      field(t('date'), input('date', C.addDays(C.todayStr(), 30), 'date', 'required')) +
      field(t('reminderKind'), select('kind', [['insurance', t('kindInsurance')], ['contract', t('kindContract')], ['licence', t('kindLicence')], ['custom', t('kindCustom')]], 'custom')) +
      field(t('notes'), input('note', '')),
      function (d) {
        if (!d.title.trim()) return t('required');
        state.reminders.push({ id: C.uid('rem'), title: d.title.trim(), date: d.date, kind: d.kind, note: d.note.trim(), done: false });
        return null;
      });
  }

  function insightText(ins) {
    var map = { arrears: 'insightArrears', low_collection: 'insightLowCollection', tickets_overdue: 'insightTicketsOverdue',
      tickets_urgent: 'insightTicketsUrgent', fund_negative: 'insightFundNegative', all_good: 'insightAllGood' };
    return t(map[ins.code] || 'insightAllGood', ins.data);
  }
  function viewAI() {
    var insights = C.localInsights(state);
    return '<section class="panel"><h2>' + esc(t('aiTitle')) + '</h2><p class="muted">' + esc(t('aiNote')) + '</p>' +
      '<h3>' + esc(t('localAnalysis')) + '</h3><ul>' + insights.map(function (i) {
        return '<li>' + (i.level === 'warn' ? '⚠ ' : i.level === 'ok' ? '✓ ' : 'ℹ ') + esc(insightText(i)) + '</li>';
      }).join('') + '</ul></section>' +
      '<section class="panel advanced-only"><div class="row spread"><h3>' + esc(t('addAgent')) + ' (' + agents.length + '/5)</h3>' +
      '<button type="button" class="btn btn-primary" id="addAgentBtn">' + esc(t('addAgent')) + '</button></div>' +
      '<p class="muted">' + C.AI_PROVIDERS.map(function (p) { return esc(p.name) + ' — ' + esc(p.note); }).join(' · ') + '</p>' +
      (agents.length ? agents.map(function (a) {
        return '<article class="card" style="margin-top:.8rem"><strong>' + esc(a.name) + '</strong> <span class="badge">' + esc(a.kind) + '</span>' +
          '<p class="muted">' + esc(a.base) + ' · ' + esc(a.model) + (a.apiKey ? ' · Key ✓ (device only)' : '') + '</p>' +
          '<div class="row"><button type="button" class="btn btn-small" data-test-agent="' + esc(a.id) + '">' + esc(t('testConnection')) + '</button>' +
          '<button type="button" class="btn btn-small btn-danger" data-del-agent="' + esc(a.id) + '">' + esc(t('del')) + '</button></div></article>';
      }).join('') : '<p class="muted">' + esc(t('noData')) + '</p>') +
      '<h3 style="margin-top:1.4rem">' + esc(t('askAI')) + '</h3>' +
      field(t('provider'), select('agentSel', agents.map(function (a) { return [a.id, a.name]; }), agents.length ? agents[0].id : '').replace('name="agentSel"', 'id="agentSel" name="agentSel"')) +
      '<label class="field" style="margin-top:1rem"><span>' + esc(t('aiQuestion')) + '</span><textarea id="aiQuestion"></textarea></label>' +
      '<p class="muted">' + esc(t('aiCostNote')) + '</p>' +
      '<button type="button" class="btn btn-primary" id="askAiBtn">' + esc(t('askAI')) + '</button>' +
      '<div id="aiResult" style="margin-top:1rem"></div></section>';
  }
  function agentForm() {
    if (!guard('manageAI')) return;
    if (agents.length >= 5) { toast(t('maxAgents')); return; }
    formModal(t('addAgent'),
      field(t('provider'), select('provider', C.AI_PROVIDERS.map(function (p) { return [p.id, p.name + ' — ' + p.note]; }), 'ollama')) +
      field(t('agentName'), input('name', '')) +
      field(t('baseUrl'), input('base', '')) +
      field(t('model'), input('model', '')) +
      field(t('apiKey'), input('apiKey', '', 'password', 'autocomplete="off"')),
      function (d) {
        var prov = C.AI_PROVIDERS.filter(function (p) { return p.id === d.provider; })[0] || C.AI_PROVIDERS[0];
        var rec = { id: C.uid('agt'), provider: prov.id, kind: prov.kind,
          name: d.name.trim() || prov.name, base: (d.base.trim() || prov.base).replace(/\/$/, ''),
          model: d.model.trim() || prov.model, apiKey: d.apiKey.trim() };
        var errs = C.validateAgent(rec, agents);
        if (errs.length) return errs.join(', ');
        agents.push(rec); saveAgents();
        return null;
      });
    // prefill from provider choice
    var sel = document.querySelector('select[name="provider"]');
    if (sel) sel.addEventListener('change', function () {
      var prov = C.AI_PROVIDERS.filter(function (p) { return p.id === sel.value; })[0];
      if (!prov) return;
      document.querySelector('input[name="base"]').value = prov.base;
      document.querySelector('input[name="model"]').value = prov.model;
      document.querySelector('input[name="name"]').value = prov.name;
    });
  }
  function callAgent(agent, messages) {
    var ctrl = ('AbortController' in window) ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 30000) : null;
    var headers = { 'Content-Type': 'application/json' };
    if (agent.apiKey) headers.Authorization = 'Bearer ' + agent.apiKey;
    return fetch(agent.base.replace(/\/$/, '') + '/chat/completions', {
      method: 'POST', headers: headers, signal: ctrl ? ctrl.signal : undefined,
      body: JSON.stringify({ model: agent.model, messages: messages, temperature: 0.3 })
    }).then(function (r) {
      if (timer) clearTimeout(timer);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (j) {
      var txt = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
      if (!txt) throw new Error('empty');
      return txt;
    });
  }

  function viewSettings() {
    var s = state.settings;
    var toggle = function (key, label) {
      return '<label><input type="checkbox" data-setting="' + key + '"' + (s[key] ? ' checked' : '') + '> ' + esc(label) + '</label>';
    };
    return '<section class="panel"><h2>' + esc(t('settingsTitle')) + '</h2>' +
      '<form id="buildingForm"><div class="form-grid">' +
      field(t('buildingName'), input('name', state.building.name)) +
      field(t('buildingAddress'), input('address', state.building.address)) +
      field(t('ocName'), input('ocName', state.building.ocName)) +
      field(t('buildingContact'), input('contact', state.building.contact)) +
      '</div><div class="row" style="margin-top:1rem"><button type="submit" class="btn btn-primary">' + esc(t('save')) + '</button></div></form></section>' +
      '<section class="panel"><h3>' + esc(t('accessibility')) + ' / ' + esc(t('mode')) + '</h3><div class="toggle-row">' +
      toggle('elder', t('elder')) + toggle('highContrast', t('highContrast')) +
      toggle('reduceMotion', t('reduceMotion')) + toggle('lowStimulus', t('lowStimulus')) +
      '</div></section>' +
      '<section class="panel advanced-only"><h3>' + esc(t('role')) + '</h3>' +
      field(t('role'), select('roleSel', [['admin', t('roleAdmin')], ['committee', t('roleCommittee')], ['viewer', t('roleViewer')]], role()).replace('name="roleSel"', 'id="roleSel" name="roleSel"')) +
      '<p class="muted">' + esc(t('roleNote')) + '</p></section>' +
      '<section class="panel advanced-only"><h3>' + esc(t('pinTitle')) + '</h3><p class="muted">' + esc(t('pinNote')) + '</p>' +
      '<div class="row"><button type="button" class="btn" id="setPinBtn">' + esc(t('setPin')) + '</button>' +
      (localStorage.getItem(LS_PIN) ? '<button type="button" class="btn btn-danger" id="removePinBtn">' + esc(t('removePin')) + '</button>' +
        '<button type="button" class="btn btn-ghost" id="lockNowBtn">' + esc(t('lockNow')) + '</button>' : '') + '</div></section>' +
      '<section class="panel"><h3>' + esc(t('backup')) + '</h3>' +
      '<p class="muted">' + esc(t('lastBackup')) + ': ' + esc(s.lastBackup || t('neverBackup')) + '</p>' +
      '<p class="muted">' + esc(t('encryptedHint')) + '</p>' +
      field(t('backupPass'), input('backupPass', '', 'password', 'id="backupPass" autocomplete="new-password"')) +
      '<div class="row"><button type="button" class="btn btn-primary" id="exportBackupBtn">' + esc(t('exportBackup')) + '</button>' +
      '<button type="button" class="btn" id="exportEncryptedBtn">' + esc(t('exportEncrypted')) + '</button>' +
      '<label class="btn" style="display:inline-flex;align-items:center">' + esc(t('importBackup')) +
      '<input type="file" id="importBackupFile" accept=".json,application/json" class="sr"></label>' +
      '<button type="button" class="btn" id="demoBtn2">' + esc(t('demoData')) + '</button>' +
      '<button type="button" class="btn btn-danger" id="clearAllBtn">' + esc(t('clearAll')) + '</button></div></section>' +
      '<section class="panel advanced-only"><h3>' + esc(t('nameCandidates')) + '</h3>' +
      '<p>1. <strong>樓管好幫手 PropertyOwnersHub</strong>（推薦 Recommended）<br>2. 法團管家 OwnersCorp Butler<br>3. 大廈通 BuildingMate HK</p>' +
      '<p class="muted">' + esc(t('version')) + ' ' + C.VERSION + '</p></section>';
  }

  /* ---------- PIN ---------- */
  function hashPin(pin) {
    var text = 'poh-salt:' + pin;
    if (window.crypto && crypto.subtle && crypto.subtle.digest) {
      return crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(function (buf) {
        return Array.from(new Uint8Array(buf)).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
      });
    }
    var h = 2166136261;
    for (var i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
    return Promise.resolve('fnv' + (h >>> 0).toString(16));
  }
  function showPinScreen() {
    document.getElementById('pinTitle').textContent = t('enterPin');
    document.getElementById('pinUnlockBtn').textContent = t('unlock');
    document.getElementById('pinScreen').hidden = false;
    document.getElementById('pinInput').focus();
  }
  function tryUnlock() {
    var pin = document.getElementById('pinInput').value;
    hashPin(pin).then(function (h) {
      if (h === localStorage.getItem(LS_PIN)) {
        document.getElementById('pinScreen').hidden = true;
        document.getElementById('pinInput').value = '';
        document.getElementById('pinError').textContent = '';
        render();
      } else document.getElementById('pinError').textContent = t('wrongPin');
    });
  }

  /* ---------- render + events ---------- */
  function render() {
    applySettings();
    var views = { home: viewHome, residents: viewResidents, fees: viewFees, tickets: viewTickets,
      meetings: viewMeetings, notices: viewNotices, finance: viewFinance, reminders: viewReminders,
      ai: viewAI, settings: viewSettings };
    document.getElementById('view').innerHTML = (views[view] || viewHome)();
    bindView();
  }
  function on(id, ev, fn) { var el = document.getElementById(id); if (el) el.addEventListener(ev, fn); }
  function bindView() {
    document.querySelectorAll('[data-goto]').forEach(function (b) {
      b.addEventListener('click', function () { view = b.dataset.goto; render(); });
    });
    var loadDemo = function () {
      if (!guard('manageSettings')) return;
      confirmAction(t('demoData') + '?', function () {
        var keepSettings = state.settings;
        state = C.demoState(); state.settings = keepSettings;
        toast(t('demoLoaded'));
      });
    };
    on('demoBtn', 'click', loadDemo); on('demoBtn2', 'click', loadDemo);

    // residents
    on('addResidentBtn', 'click', function () { residentForm(null); });
    on('residentSearch', 'input', function (e) {
      residentQuery = e.target.value;
      var pos = e.target.selectionStart; render();
      var s = document.getElementById('residentSearch'); s.focus(); s.setSelectionRange(pos, pos);
    });
    document.querySelectorAll('[data-edit-resident]').forEach(function (b) {
      b.addEventListener('click', function () { residentForm(state.residents.filter(function (r) { return r.id === b.dataset.editResident; })[0]); });
    });
    document.querySelectorAll('[data-del-resident]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (!guard('editResidents')) return;
        confirmAction(t('confirmDelete'), function () {
          state.residents = state.residents.filter(function (r) { return r.id !== b.dataset.delResident; });
        });
      });
    });
    on('exportResidentsBtn', 'click', function () {
      if (!guard('exportData')) return;
      download('residents.csv', C.residentsCSV(state), 'text/csv');
    });
    on('importResidentsFile', 'change', function (e) {
      if (!guard('editResidents')) return;
      var f = e.target.files[0]; if (!f) return;
      f.text().then(function (text) {
        var res = C.importResidentsCSV(state, text);
        if (res.residents) state.residents = state.residents.concat(res.residents);
        save(); render();
        toast(t('imported') + ': +' + res.added + ' / ' + t('skipped') + ' ' + res.skipped);
      });
    });

    // fees
    on('feePeriodInput', 'change', function (e) { if (C.validPeriod(e.target.value)) { feePeriod = e.target.value; render(); } });
    on('genChargesBtn', 'click', generateChargesForm);
    on('addChargeBtn', 'click', chargeForm);
    on('addPaymentBtn', 'click', paymentForm);
    var exportArrears = function () { if (guard('exportData')) download('arrears.csv', C.arrearsCSV(state), 'text/csv'); };
    on('exportArrearsBtn', 'click', exportArrears); on('exportArrearsBtn2', 'click', exportArrears);
    document.querySelectorAll('[data-del-payment]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (!guard('editFees')) return;
        confirmAction(t('confirmDelete'), function () {
          state.payments = state.payments.filter(function (p) { return p.id !== b.dataset.delPayment; });
        });
      });
    });

    // tickets
    on('addTicketBtn', 'click', function () { ticketForm(null); });
    document.querySelectorAll('[data-ticket-filter]').forEach(function (b) {
      b.addEventListener('click', function () { ticketFilter = b.dataset.ticketFilter; render(); });
    });
    document.querySelectorAll('[data-edit-ticket]').forEach(function (b) {
      b.addEventListener('click', function () { ticketForm(state.tickets.filter(function (x) { return x.id === b.dataset.editTicket; })[0]); });
    });
    document.querySelectorAll('[data-update-ticket]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (!guard('editTickets')) return;
        formModal(t('addUpdate'), field(t('updates'), input('text', '', 'text', 'required')), function (d) {
          var tk = state.tickets.filter(function (x) { return x.id === b.dataset.updateTicket; })[0];
          if (tk) { tk.updates = tk.updates || []; tk.updates.push({ date: C.todayStr(), text: d.text.trim() }); }
          return null;
        });
      });
    });
    document.querySelectorAll('[data-del-ticket]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (!guard('editTickets')) return;
        confirmAction(t('confirmDelete'), function () {
          state.tickets = state.tickets.filter(function (x) { return x.id !== b.dataset.delTicket; });
        });
      });
    });

    // meetings
    on('addMeetingBtn', 'click', function () { meetingForm(null); });
    document.querySelectorAll('[data-edit-meeting]').forEach(function (b) {
      b.addEventListener('click', function () { meetingForm(state.meetings.filter(function (x) { return x.id === b.dataset.editMeeting; })[0]); });
    });
    document.querySelectorAll('[data-del-meeting]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (!guard('editMeetings')) return;
        confirmAction(t('confirmDelete'), function () {
          state.meetings = state.meetings.filter(function (x) { return x.id !== b.dataset.delMeeting; });
        });
      });
    });
    document.querySelectorAll('[data-copy-agenda]').forEach(function (b) {
      b.addEventListener('click', function () {
        var m = state.meetings.filter(function (x) { return x.id === b.dataset.copyAgenda; })[0];
        if (m) copyText(C.meetingAgendaText(m, state.building.name));
      });
    });
    document.querySelectorAll('[data-copy-minutes]').forEach(function (b) {
      b.addEventListener('click', function () {
        var m = state.meetings.filter(function (x) { return x.id === b.dataset.copyMinutes; })[0];
        if (m) copyText(C.meetingMinutesText(m, state.building.name));
      });
    });

    // notices
    on('genNoticeBtn', 'click', generateNotice);
    on('copyNoticeBtn', 'click', function () {
      copyText(document.getElementById('noticeTitle').value + '\n\n' + document.getElementById('noticeBody').value);
    });
    on('readNoticeBtn', 'click', function () { speak(document.getElementById('noticeBody').value); });
    on('stopReadBtn', 'click', function () { if ('speechSynthesis' in window) speechSynthesis.cancel(); });
    on('printNoticeBtn', 'click', function () { window.print(); });
    on('saveNoticeBtn', 'click', function () {
      if (!guard('editNotices')) return;
      state.notices.push({ id: C.uid('ntc'), template: noticeDraft.template,
        title: document.getElementById('noticeTitle').value, body: document.getElementById('noticeBody').value,
        date: C.todayStr(), status: 'saved' });
      save(); render(); toast(t('saved'));
    });
    document.querySelectorAll('[data-del-notice]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (!guard('editNotices')) return;
        confirmAction(t('confirmDelete'), function () {
          state.notices = state.notices.filter(function (x) { return x.id !== b.dataset.delNotice; });
        });
      });
    });

    // finance
    on('financePeriodInput', 'change', function (e) { if (C.validPeriod(e.target.value)) { financePeriod = e.target.value; render(); } });
    on('addExpenseBtn', 'click', expenseForm);
    on('exportFinanceBtn', 'click', function () {
      if (guard('exportData')) download('finance-' + financePeriod + '.csv', C.financeCSV(state, financePeriod), 'text/csv');
    });
    on('printFinanceBtn', 'click', function () { window.print(); });
    document.querySelectorAll('[data-del-expense]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (!guard('editFees')) return;
        confirmAction(t('confirmDelete'), function () {
          state.expenses = state.expenses.filter(function (x) { return x.id !== b.dataset.delExpense; });
        });
      });
    });

    // reminders
    on('addReminderBtn', 'click', reminderForm);
    document.querySelectorAll('[data-toggle-reminder]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (!guard('editMeetings')) return;
        var r = state.reminders.filter(function (x) { return x.id === b.dataset.toggleReminder; })[0];
        if (r) { r.done = !r.done; save(); render(); }
      });
    });
    document.querySelectorAll('[data-del-reminder]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (!guard('editMeetings')) return;
        confirmAction(t('confirmDelete'), function () {
          state.reminders = state.reminders.filter(function (x) { return x.id !== b.dataset.delReminder; });
        });
      });
    });

    // AI
    on('addAgentBtn', 'click', agentForm);
    document.querySelectorAll('[data-del-agent]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (!guard('manageAI')) return;
        confirmAction(t('confirmDelete'), function () {
          agents = agents.filter(function (a) { return a.id !== b.dataset.delAgent; }); saveAgents();
        });
      });
    });
    document.querySelectorAll('[data-test-agent]').forEach(function (b) {
      b.addEventListener('click', function () {
        var a = agents.filter(function (x) { return x.id === b.dataset.testAgent; })[0];
        if (!a) return;
        toast(t('testing'));
        callAgent(a, [{ role: 'user', content: 'Reply with OK only.' }])
          .then(function () { toast(t('testOk')); })
          .catch(function () { toast(t('testFail')); });
      });
    });
    on('askAiBtn', 'click', function () {
      var sel = document.getElementById('agentSel');
      var a = agents.filter(function (x) { return x.id === (sel && sel.value); })[0];
      var q = document.getElementById('aiQuestion').value.trim();
      if (!a || !q) { toast(t('required')); return; }
      var summary = C.anonymisedSummary(state);
      openModal('<h2>' + esc(t('previewSummary')) + '</h2><pre class="notice-box">' + esc(JSON.stringify(summary, null, 2)) +
        '</pre><p>' + esc(q) + '</p><p class="muted">' + esc(t('aiCostNote')) + '</p>' +
        '<div class="row"><button type="button" class="btn btn-primary" id="confirmSendBtn">' + esc(t('confirmSend')) + '</button>' +
        '<button type="button" class="btn btn-ghost" id="cancelSendBtn">' + esc(t('cancel')) + '</button></div>');
      document.getElementById('cancelSendBtn').addEventListener('click', closeModal);
      document.getElementById('confirmSendBtn').addEventListener('click', function () {
        closeModal(); toast(t('testing'));
        callAgent(a, [
          { role: 'system', content: 'You advise a Hong Kong owners\u2019 corporation committee. Reply in the user\u2019s language. Use only the anonymised aggregate data provided.' },
          { role: 'user', content: 'Anonymised building summary: ' + JSON.stringify(summary) + '\n\nQuestion: ' + q }
        ]).then(function (txt) {
          document.getElementById('aiResult').innerHTML = '<h3>' + esc(t('aiAnswer')) + '</h3><div class="notice-box">' + esc(txt) + '</div>';
        }).catch(function () {
          document.getElementById('aiResult').innerHTML = '<p class="error">' + esc(t('testFail')) + '</p><ul>' +
            C.localInsights(state).map(function (i) { return '<li>' + esc(insightText(i)) + '</li>'; }).join('') + '</ul>';
        });
      });
    });

    // settings
    on('buildingForm', 'submit', function (e) {
      e.preventDefault();
      if (!guard('manageSettings')) return;
      var d = {}; new FormData(e.target).forEach(function (v, k) { d[k] = v; });
      state.building = { name: d.name.trim(), address: d.address.trim(), ocName: d.ocName.trim(), contact: d.contact.trim() };
      save(); render(); toast(t('saved'));
    });
    document.querySelectorAll('[data-setting]').forEach(function (cb) {
      cb.addEventListener('change', function () {
        state.settings[cb.dataset.setting] = cb.checked; save(); render();
      });
    });
    on('roleSel', 'change', function (e) { state.settings.role = e.target.value; save(); render(); });
    on('setPinBtn', 'click', function () {
      if (!guard('manageSettings')) return;
      formModal(t('setPin'), field('PIN (4–12)', input('pin', '', 'password', 'inputmode="numeric" minlength="4" maxlength="12" required')), function (d) {
        if (!/^\d{4,12}$/.test(d.pin)) return t('required');
        hashPin(d.pin).then(function (h) { localStorage.setItem(LS_PIN, h); applySettings(); toast(t('pinSet')); });
        return null;
      });
    });
    on('removePinBtn', 'click', function () {
      if (!guard('manageSettings')) return;
      localStorage.removeItem(LS_PIN); render(); toast(t('pinRemoved'));
    });
    on('lockNowBtn', 'click', showPinScreen);
    on('exportBackupBtn', 'click', function () {
      if (!guard('exportData')) return;
      download('propertyownershub-backup-' + C.todayStr() + '.json', JSON.stringify(C.exportState(state), null, 2), 'application/json');
      state.settings.lastBackup = C.todayStr(); save(); render();
    });
    on('exportEncryptedBtn', 'click', function () {
      if (!guard('exportData')) return;
      var passEl = document.getElementById('backupPass');
      var pass = passEl ? passEl.value : '';
      if (!pass || pass.length < 8) { toast(t('passTooShort')); return; }
      C.encryptBackup(state, pass).then(function (j) {
        download('propertyownershub-encrypted-backup-' + C.todayStr() + '.json', JSON.stringify(j, null, 2), 'application/json');
        if (passEl) passEl.value = '';
        state.settings.lastBackup = C.todayStr(); save(); render();
      }).catch(function () { toast(t('decryptFail')); });
    });
    on('importBackupFile', 'change', function (e) {
      if (!guard('manageSettings')) return;
      var f = e.target.files[0]; if (!f) return;
      f.text().then(function (text) {
        var parsed = null;
        try { parsed = JSON.parse(text); } catch (err) { parsed = null; }
        if (parsed && C.isEncryptedBackup(parsed)) {
          var passEl = document.getElementById('backupPass');
          var pass = passEl ? passEl.value : '';
          if (!pass || pass.length < 8) { toast(t('passTooShort')); return; }
          C.decryptBackup(parsed, pass).then(function (plain) {
            state = C.importState(plain); save(); render(); toast(t('imported'));
          }).catch(function () { toast(t('decryptFail')); });
          return;
        }
        try { state = C.importState(text); save(); render(); toast(t('imported')); }
        catch (err) { toast(t('required')); }
      });
    });
    on('clearAllBtn', 'click', function () {
      if (!guard('manageSettings')) return;
      confirmAction(t('confirmClear'), function () {
        var keep = { lang: lang(), mode: state.settings.mode };
        state = C.emptyState(); state.settings.lang = keep.lang; state.settings.mode = keep.mode;
      });
    });
  }

  /* ---------- top bar / update / boot ---------- */
  document.querySelectorAll('#modeSeg .seg-btn').forEach(function (b) {
    b.addEventListener('click', function () { state.settings.mode = b.dataset.mode; save(); render(); });
  });
  document.getElementById('langSel').addEventListener('change', function (e) {
    state.settings.lang = e.target.value; save(); render();
  });
  document.getElementById('elderBtn').addEventListener('click', function () {
    state.settings.elder = !state.settings.elder; save(); render();
  });
  document.getElementById('lockBtn').addEventListener('click', showPinScreen);
  document.getElementById('pinUnlockBtn').addEventListener('click', tryUnlock);
  document.getElementById('pinInput').addEventListener('keydown', function (e) { if (e.key === 'Enter') tryUnlock(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeModal(); });

  function checkUpdate() {
    if (!/^https?:$/.test(location.protocol)) return;
    fetch('version.json', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (v) {
      if (v && v.version && C.compareVersion(v.version, C.VERSION) > 0 &&
          localStorage.getItem(LS_DISMISS) !== v.version) {
        var bar = document.getElementById('updateBar');
        document.getElementById('updateText').textContent = '✨ ' + t('updateAvailable') + ' v' + v.version;
        var now = document.getElementById('updateNowBtn'), later = document.getElementById('updateLaterBtn');
        now.textContent = t('updateNow'); later.textContent = t('updateLater');
        bar.hidden = false;
        now.onclick = function () { location.reload(); };
        later.onclick = function () { localStorage.setItem(LS_DISMISS, v.version); bar.hidden = true; };
      }
    }).catch(function () { /* offline: stay quiet */ });
  }

  render();
  if (localStorage.getItem(LS_PIN)) showPinScreen();
  checkUpdate();
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }
})();
