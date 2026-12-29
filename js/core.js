/* 樓管好幫手 PropertyOwnersHub — pure core logic (no DOM, no network).
   Resident data lives only on the user's device. This file never uploads anything.
   Fees are RECORDS ONLY: the app never collects money. */
(function (root) {
  'use strict';
  var VERSION = '1.1.0';

  function uid(prefix) {
    return (prefix || 'id') + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }
  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
  function round2(v) { return Math.round(num(v) * 100) / 100; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function todayStr(d) {
    d = d || new Date();
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function addDays(dateStr, days) {
    var d = new Date(dateStr + 'T00:00:00');
    if (isNaN(d)) return dateStr;
    d.setDate(d.getDate() + num(days));
    return todayStr(d);
  }
  function daysBetween(a, b) { // b - a in whole days
    var da = new Date(a + 'T00:00:00'), db = new Date(b + 'T00:00:00');
    if (isNaN(da) || isNaN(db)) return 0;
    return Math.round((db - da) / 86400000);
  }
  function periodOf(dateStr) { return String(dateStr || '').slice(0, 7); } // YYYY-MM
  function validPeriod(p) { return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(p || '')); }

  /* ---------- roles & permissions ---------- */
  var ROLES = ['admin', 'committee', 'viewer'];
  var PERMISSIONS = {
    admin:     { view: true, editResidents: true, editFees: true, editTickets: true, editMeetings: true, editNotices: true, exportData: true, manageSettings: true, manageAI: true },
    committee: { view: true, editResidents: true, editFees: true, editTickets: true, editMeetings: true, editNotices: true, exportData: true, manageSettings: false, manageAI: false },
    viewer:    { view: true, editResidents: false, editFees: false, editTickets: false, editMeetings: false, editNotices: false, exportData: false, manageSettings: false, manageAI: false }
  };
  function can(role, action) {
    var p = PERMISSIONS[role] || PERMISSIONS.viewer;
    return !!p[action];
  }

  /* ---------- empty state ---------- */
  function emptyState() {
    return {
      schema: 1, version: VERSION,
      building: { name: '', address: '', ocName: '', contact: '' },
      residents: [],   // {id, unit, name, type:owner|tenant|other, shares, phone, email, moveIn, notes}
      charges: [],     // {id, unit, period, label, amount, dueDate, note}  management-fee charge records
      payments: [],    // {id, unit, period, amount, date, method, ref, note} recorded payments (never collected here)
      expenses: [],    // {id, date, category, label, amount, vendor, note}
      tickets: [],     // {id, title, location, category, priority, status, assignee, vendor, estCost, actualCost, created, due, updates:[{date,text}]}
      meetings: [],    // {id, type, title, date, time, venue, agenda:[], minutes, decisions:[], attendees, quorum}
      notices: [],     // {id, template, title, body, date, status}
      reminders: [],   // {id, title, date, kind, note, done}
      settings: { mode: 'simple', lang: 'zh-Hant', elder: false, highContrast: false, reduceMotion: false,
                  lowStimulus: false, role: 'admin', lastBackup: '' }
    };
  }

  /* ---------- residents ---------- */
  function normalizeUnit(u) { return String(u || '').trim().toUpperCase().replace(/\s+/g, ''); }
  function validateResident(r, residents, selfId) {
    var errs = [];
    if (!normalizeUnit(r.unit)) errs.push('unit_required');
    if (!String(r.name || '').trim()) errs.push('name_required');
    if (r.shares !== '' && r.shares != null && num(r.shares) < 0) errs.push('shares_negative');
    var dup = (residents || []).some(function (x) {
      return x.id !== selfId && normalizeUnit(x.unit) === normalizeUnit(r.unit) && normalizeUnit(r.unit);
    });
    if (dup) errs.push('unit_duplicate');
    return errs;
  }
  function searchResidents(residents, q) {
    q = String(q || '').trim().toLowerCase();
    if (!q) return residents.slice();
    return residents.filter(function (r) {
      return [r.unit, r.name, r.phone, r.email, r.type].join(' ').toLowerCase().indexOf(q) >= 0;
    });
  }

  /* ---------- fees (records only, never collect) ---------- */
  function unitBalance(state, unit) {
    unit = normalizeUnit(unit);
    var charged = 0, paid = 0;
    state.charges.forEach(function (c) { if (normalizeUnit(c.unit) === unit) charged += num(c.amount); });
    state.payments.forEach(function (p) { if (normalizeUnit(p.unit) === unit) paid += num(p.amount); });
    return { charged: round2(charged), paid: round2(paid), balance: round2(charged - paid) }; // balance>0 = arrears
  }
  function arrearsList(state, today) {
    today = today || todayStr();
    var units = {};
    state.charges.forEach(function (c) { units[normalizeUnit(c.unit)] = true; });
    var out = [];
    Object.keys(units).forEach(function (u) {
      var b = unitBalance(state, u);
      if (b.balance > 0.005) {
        var overdue = state.charges.filter(function (c) {
          return normalizeUnit(c.unit) === u && c.dueDate && c.dueDate < today;
        });
        var oldest = overdue.map(function (c) { return c.dueDate; }).sort()[0] || '';
        out.push({ unit: u, balance: b.balance, charged: b.charged, paid: b.paid,
                   oldestDue: oldest, overdueDays: oldest ? daysBetween(oldest, today) : 0 });
      }
    });
    return out.sort(function (a, b) { return b.balance - a.balance; });
  }
  function agingBuckets(state, today) {
    today = today || todayStr();
    var buckets = { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, over90: 0 };
    arrearsList(state, today).forEach(function (a) {
      var d = a.overdueDays;
      if (!a.oldestDue || d <= 0) buckets.current += a.balance;
      else if (d <= 30) buckets.d1_30 += a.balance;
      else if (d <= 60) buckets.d31_60 += a.balance;
      else if (d <= 90) buckets.d61_90 += a.balance;
      else buckets.over90 += a.balance;
    });
    Object.keys(buckets).forEach(function (k) { buckets[k] = round2(buckets[k]); });
    return buckets;
  }
  function collectionRate(state, period) {
    var charged = 0, paid = 0;
    state.charges.forEach(function (c) { if (!period || c.period === period) charged += num(c.amount); });
    state.payments.forEach(function (p) { if (!period || p.period === period) paid += num(p.amount); });
    return { charged: round2(charged), paid: round2(paid),
             rate: charged > 0 ? Math.round((paid / charged) * 1000) / 10 : null };
  }
  // Generate one charge per resident unit for a period; skips units already charged that period+label.
  function generateMonthlyCharges(state, period, amount, dueDate, label) {
    if (!validPeriod(period) || num(amount) <= 0) return { added: 0, skipped: 0, charges: [] };
    label = label || '管理費';
    var added = [], skipped = 0;
    state.residents.forEach(function (r) {
      var unit = normalizeUnit(r.unit);
      if (!unit) { skipped++; return; }
      var exists = state.charges.some(function (c) {
        return normalizeUnit(c.unit) === unit && c.period === period && c.label === label;
      });
      if (exists) { skipped++; return; }
      added.push({ id: uid('chg'), unit: unit, period: period, label: label,
                   amount: round2(amount), dueDate: dueDate || (period + '-15'), note: '' });
    });
    return { added: added.length, skipped: skipped, charges: added };
  }

  /* ---------- finance ---------- */
  function monthlySummary(state, period) {
    var income = 0, expense = 0, byCat = {};
    state.payments.forEach(function (p) { if (periodOf(p.date) === period) income += num(p.amount); });
    state.expenses.forEach(function (e) {
      if (periodOf(e.date) === period) { expense += num(e.amount); byCat[e.category || 'other'] = round2((byCat[e.category || 'other'] || 0) + num(e.amount)); }
    });
    return { period: period, income: round2(income), expense: round2(expense),
             net: round2(income - expense), byCategory: byCat };
  }
  function fundBalance(state) {
    var income = 0, expense = 0;
    state.payments.forEach(function (p) { income += num(p.amount); });
    state.expenses.forEach(function (e) { expense += num(e.amount); });
    return round2(income - expense);
  }
  function csvCell(v) {
    var s = String(v == null ? '' : v);
    // formula-injection guard: spreadsheet apps must not execute cell text
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    if (/[",\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  function toCSV(rows) { return rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n'); }
  function financeCSV(state, period) {
    var rows = [['type', 'date', 'unit_or_category', 'label', 'amount_hkd', 'method_or_vendor', 'ref', 'note']];
    state.payments.filter(function (p) { return !period || periodOf(p.date) === period; })
      .forEach(function (p) { rows.push(['payment_record', p.date, p.unit, p.period, num(p.amount), p.method || '', p.ref || '', p.note || '']); });
    state.expenses.filter(function (e) { return !period || periodOf(e.date) === period; })
      .forEach(function (e) { rows.push(['expense', e.date, e.category || '', e.label || '', -num(e.amount), e.vendor || '', '', e.note || '']); });
    return toCSV(rows);
  }
  function arrearsCSV(state, today) {
    var rows = [['unit', 'balance_hkd', 'charged_hkd', 'paid_hkd', 'oldest_due', 'overdue_days']];
    arrearsList(state, today).forEach(function (a) {
      rows.push([a.unit, a.balance, a.charged, a.paid, a.oldestDue, a.overdueDays]);
    });
    return toCSV(rows);
  }
  function residentsCSV(state) {
    var rows = [['unit', 'name', 'type', 'shares', 'phone', 'email', 'move_in', 'notes']];
    state.residents.forEach(function (r) {
      rows.push([r.unit, r.name, r.type, r.shares, r.phone, r.email, r.moveIn, r.notes]);
    });
    return toCSV(rows);
  }
  function parseCSV(text) {
    var rows = [], row = [], cur = '', inQ = false, i, c;
    text = String(text || '').replace(/^\uFEFF/, '');
    for (i = 0; i < text.length; i++) {
      c = text[i];
      if (inQ) {
        if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else inQ = false; }
        else cur += c;
      } else if (c === '"') inQ = true;
      else if (c === ',') { row.push(cur); cur = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cur); cur = '';
        if (row.length > 1 || row[0] !== '') rows.push(row);
        row = [];
      } else cur += c;
    }
    row.push(cur);
    if (row.length > 1 || row[0] !== '') rows.push(row);
    return rows;
  }
  function importResidentsCSV(state, text) {
    var rows = parseCSV(text);
    if (!rows.length) return { added: 0, skipped: 0, errors: ['empty'] };
    var head = rows[0].map(function (h) { return String(h).trim().toLowerCase(); });
    var idx = function (names) { for (var i = 0; i < names.length; i++) { var j = head.indexOf(names[i]); if (j >= 0) return j; } return -1; };
    var iu = idx(['unit', '單位', '单位']), iname = idx(['name', '姓名', '住戶', '住户']),
        itype = idx(['type', '類別', '类别']), ish = idx(['shares', '份數', '份数']),
        iph = idx(['phone', '電話', '电话']), iem = idx(['email', '電郵', '电邮']);
    if (iu < 0 || iname < 0) return { added: 0, skipped: 0, errors: ['header_missing'] };
    var added = [], skipped = 0;
    rows.slice(1).forEach(function (r) {
      var rec = { id: uid('res'), unit: normalizeUnit(r[iu]), name: String(r[iname] || '').trim(),
        type: itype >= 0 && ['owner', 'tenant', 'other'].indexOf(r[itype]) >= 0 ? r[itype] : 'owner',
        shares: ish >= 0 ? num(r[ish]) : '', phone: iph >= 0 ? String(r[iph] || '').trim() : '',
        email: iem >= 0 ? String(r[iem] || '').trim() : '', moveIn: '', notes: '' };
      var errs = validateResident(rec, state.residents.concat(added));
      if (errs.length) skipped++; else added.push(rec);
    });
    return { added: added.length, skipped: skipped, residents: added, errors: [] };
  }

  /* ---------- maintenance tickets ---------- */
  var TICKET_STATUS = ['open', 'assigned', 'in_progress', 'waiting_parts', 'done', 'closed'];
  var TICKET_PRIORITY = ['urgent', 'high', 'normal', 'low'];
  function ticketStats(state, today) {
    today = today || todayStr();
    var s = { total: state.tickets.length, open: 0, overdue: 0, urgentOpen: 0, done: 0, estCostOpen: 0, actualCostDone: 0 };
    state.tickets.forEach(function (t) {
      var isOpen = t.status !== 'done' && t.status !== 'closed';
      if (isOpen) {
        s.open++; s.estCostOpen += num(t.estCost);
        if (t.due && t.due < today) s.overdue++;
        if (t.priority === 'urgent') s.urgentOpen++;
      } else { s.done++; s.actualCostDone += num(t.actualCost); }
    });
    s.estCostOpen = round2(s.estCostOpen); s.actualCostDone = round2(s.actualCostDone);
    return s;
  }
  function sortTickets(tickets) {
    var pw = { urgent: 0, high: 1, normal: 2, low: 3 };
    return tickets.slice().sort(function (a, b) {
      var ao = (a.status === 'done' || a.status === 'closed') ? 1 : 0;
      var bo = (b.status === 'done' || b.status === 'closed') ? 1 : 0;
      if (ao !== bo) return ao - bo;
      if ((pw[a.priority] || 2) !== (pw[b.priority] || 2)) return (pw[a.priority] || 2) - (pw[b.priority] || 2);
      return String(a.due || '9999').localeCompare(String(b.due || '9999'));
    });
  }

  /* ---------- meetings ---------- */
  function meetingAgendaText(m, buildingName) {
    var lines = [];
    lines.push((buildingName || '') + ' ' + (m.title || ''));
    lines.push('日期 Date: ' + (m.date || '') + ' ' + (m.time || '') + '  地點 Venue: ' + (m.venue || ''));
    lines.push('議程 Agenda:');
    (m.agenda || []).forEach(function (a, i) { lines.push((i + 1) + '. ' + a); });
    return lines.join('\n');
  }
  function meetingMinutesText(m, buildingName) {
    var lines = [meetingAgendaText(m, buildingName), '', '會議紀錄 Minutes:', m.minutes || ''];
    if ((m.decisions || []).length) {
      lines.push('', '決議 Decisions:');
      m.decisions.forEach(function (d, i) { lines.push((i + 1) + '. ' + d); });
    }
    if (m.attendees) lines.push('', '出席 Attendees: ' + m.attendees);
    if (m.quorum) lines.push('法定人數 Quorum: ' + m.quorum);
    return lines.join('\n');
  }

  /* ---------- notice templates (fill-in, never auto-send) ---------- */
  var NOTICE_TEMPLATES = {
    water:    { title: '暫停供水通告', body: '各位住戶：\n因維修工程，本大廈將於 {date} {time} 暫停供水，敬請預先儲水。不便之處，敬請原諒。\n{building} 管理處 / 業主立案法團' },
    repair:   { title: '維修工程通告', body: '各位住戶：\n{location} 將於 {date} {time} 進行維修工程，期間可能有噪音／需要暫停使用有關設施。敬請留意，謝謝合作。\n{building} 管理處 / 業主立案法團' },
    typhoon:  { title: '颱風／惡劣天氣提示', body: '各位住戶：\n颱風接近本港，請關好門窗、收起露台雜物、留意管理處最新通告。如遇緊急情況，請致電管理處或 999。\n{building} 管理處 / 業主立案法團' },
    cleaning: { title: '公用地方清潔通告', body: '各位住戶：\n本大廈將於 {date} {time} 清洗 {location}，期間請勿停放雜物。謝謝合作。\n{building} 管理處 / 業主立案法團' },
    security: { title: '保安提示通告', body: '各位住戶：\n請勿讓陌生人跟隨進入大廈，離開時請確保大門關好。如發現可疑情況，請即通知管理處。\n{building} 管理處 / 業主立案法團' },
    fee:      { title: '管理費繳交通知', body: '各位住戶：\n{period} 管理費現已到期，請於 {date} 或之前按大廈既定方式繳交，並保留收據。如已繳交，請忽略本通告。\n{building} 管理處 / 業主立案法團' },
    arrears:  { title: '管理費溫馨提示', body: '{unit} 住戶：\n我們的紀錄顯示貴單位尚有管理費結餘 HK${amount}。如已繳交，請提供收據以便核對；如有困難或疑問，歡迎聯絡管理處商量。謝謝。\n{building} 管理處 / 業主立案法團' },
    meeting:  { title: '業主會議通告', body: '各位業主：\n本法團將於 {date} {time} 於 {venue} 舉行會議，議程包括：{agenda}。敬請出席或按規定委任代表。\n{building} 業主立案法團' },
    custom:   { title: '通告', body: '各位住戶：\n{content}\n{building} 管理處 / 業主立案法團' }
  };
  function fillTemplate(tpl, vars) {
    vars = vars || {};
    return String(tpl || '').replace(/\{(\w+)\}/g, function (m, k) {
      return vars[k] != null && vars[k] !== '' ? String(vars[k]) : m;
    });
  }

  /* ---------- reminders (derived + manual) ---------- */
  function dueReminders(state, today, withinDays) {
    today = today || todayStr();
    withinDays = withinDays == null ? 14 : withinDays;
    var horizon = addDays(today, withinDays);
    var out = [];
    arrearsList(state, today).forEach(function (a) {
      if (a.oldestDue && a.oldestDue <= horizon) {
        out.push({ kind: 'fee_overdue', date: a.oldestDue, ref: a.unit,
                   overdue: a.oldestDue < today, amount: a.balance, days: daysBetween(today, a.oldestDue) });
      }
    });
    state.tickets.forEach(function (t) {
      if (t.status !== 'done' && t.status !== 'closed' && t.due && t.due <= horizon) {
        out.push({ kind: 'ticket_due', date: t.due, ref: t.title, id: t.id,
                   overdue: t.due < today, days: daysBetween(today, t.due) });
      }
    });
    state.meetings.forEach(function (m) {
      if (m.date && m.date >= today && m.date <= horizon) {
        out.push({ kind: 'meeting', date: m.date, ref: m.title, id: m.id, overdue: false, days: daysBetween(today, m.date) });
      }
    });
    state.reminders.forEach(function (r) {
      if (!r.done && r.date && r.date <= horizon) {
        out.push({ kind: r.kind || 'custom', date: r.date, ref: r.title, id: r.id,
                   overdue: r.date < today, days: daysBetween(today, r.date) });
      }
    });
    return out.sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
  }

  /* ---------- AI agents (max 5, keys never exported) ---------- */
  var AI_PROVIDERS = [
    { id: 'ollama',    name: 'Ollama (本地)',    kind: 'local', base: 'http://localhost:11434/v1', model: 'llama3.1', needsKey: false, note: '完全本機，唔上傳' },
    { id: 'lmstudio',  name: 'LM Studio (本地)', kind: 'local', base: 'http://localhost:1234/v1',  model: 'local-model', needsKey: false, note: '完全本機，唔上傳' },
    { id: 'jan',       name: 'Jan (本地)',       kind: 'local', base: 'http://localhost:1337/v1',  model: 'jan-model', needsKey: false, note: '完全本機，唔上傳' },
    { id: 'gpt4all',   name: 'GPT4All (本地)',   kind: 'local', base: 'http://localhost:4891/v1',  model: 'gpt4all', needsKey: false, note: '完全本機，唔上傳' },
    { id: 'llamacpp',  name: 'llama.cpp (本地)', kind: 'local', base: 'http://localhost:8080/v1',  model: 'local', needsKey: false, note: '完全本機，唔上傳' },
    { id: 'groq',      name: 'Groq (免費額度)',  kind: 'free',  base: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile', needsKey: true, note: '免費額度優先，唔綁卡' },
    { id: 'openrouter',name: 'OpenRouter (免費模型)', kind: 'free', base: 'https://openrouter.ai/api/v1', model: 'meta-llama/llama-3.3-70b-instruct:free', needsKey: true, note: '揀 :free 模型' },
    { id: 'cloudflare',name: 'Cloudflare Workers AI (免費額度)', kind: 'free', base: '', model: '@cf/meta/llama-3.1-8b-instruct', needsKey: true, note: '需自行填 endpoint' },
    { id: 'custom',    name: '自訂 OpenAI 相容 (可付費)', kind: 'paid', base: '', model: '', needsKey: true, note: '付費可選，費用自付' }
  ];
  function validateAgent(agent, existing) {
    var errs = [];
    if (!agent || !String(agent.name || '').trim()) errs.push('name_required');
    if (!agent || !String(agent.base || '').trim()) errs.push('base_required');
    if (existing && existing.length >= 5 && !(agent && agent.id && existing.some(function (a) { return a.id === agent.id; }))) errs.push('max_5_agents');
    return errs;
  }
  // Anonymised aggregate summary: NO names, phones, emails or unit-level arrears leave the device.
  function anonymisedSummary(state, today) {
    today = today || todayStr();
    var period = periodOf(today);
    var col = collectionRate(state, period);
    var ts = ticketStats(state, today);
    var aging = agingBuckets(state, today);
    return {
      buildingUnits: state.residents.length,
      period: period,
      collectionRatePct: col.rate,
      arrearsUnits: arrearsList(state, today).length,
      agingHKD: aging,
      fundBalanceHKD: fundBalance(state),
      tickets: { open: ts.open, overdue: ts.overdue, urgentOpen: ts.urgentOpen },
      upcomingMeetings: state.meetings.filter(function (m) { return m.date >= today; }).length
    };
  }
  function localInsights(state, today) {
    today = today || todayStr();
    var out = [];
    var arr = arrearsList(state, today);
    var col = collectionRate(state, periodOf(today));
    var ts = ticketStats(state, today);
    if (arr.length) out.push({ code: 'arrears', level: arr.some(function (a) { return a.overdueDays > 60; }) ? 'warn' : 'info',
      data: { units: arr.length, total: round2(arr.reduce(function (s, a) { return s + a.balance; }, 0)) } });
    if (col.rate != null && col.rate < 80) out.push({ code: 'low_collection', level: 'warn', data: { rate: col.rate } });
    if (ts.overdue) out.push({ code: 'tickets_overdue', level: 'warn', data: { count: ts.overdue } });
    if (ts.urgentOpen) out.push({ code: 'tickets_urgent', level: 'warn', data: { count: ts.urgentOpen } });
    if (fundBalance(state) < 0) out.push({ code: 'fund_negative', level: 'warn', data: { balance: fundBalance(state) } });
    if (!out.length) out.push({ code: 'all_good', level: 'ok', data: {} });
    return out;
  }

  /* ---------- export / import (keys & PIN always excluded) ---------- */
  function exportState(state) {
    var copy = JSON.parse(JSON.stringify(state));
    delete copy.aiAgents; delete copy.pinHash; delete copy.pin;
    if (copy.settings) { delete copy.settings.pinHash; }
    copy.exportedAt = new Date().toISOString();
    copy.app = 'PropertyOwnersHub'; copy.version = VERSION;
    return copy;
  }
  function importState(json) {
    var s = typeof json === 'string' ? JSON.parse(json) : json;
    if (!s || typeof s !== 'object') throw new Error('invalid_backup');
    var base = emptyState();
    ['building', 'residents', 'charges', 'payments', 'expenses', 'tickets', 'meetings', 'notices', 'reminders', 'settings']
      .forEach(function (k) { if (s[k] != null) base[k] = s[k]; });
    // never import secrets even if a tampered file contains them
    delete base.aiAgents; delete base.pinHash; delete base.pin;
    if (base.settings) delete base.settings.pinHash;
    return base;
  }

  /* ---------- encrypted backup: AES-GCM-256 + PBKDF2-SHA256, passphrase never stored ---------- */
  function b64enc(bytes) { var bin = ''; bytes.forEach(function (b) { bin += String.fromCharCode(b); }); return btoa(bin); }
  function b64dec(str) { var bin = atob(str), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; }
  function isEncryptedBackup(j) {
    return !!(j && j.format === 'propertyownershub-encrypted-backup' && j.ciphertext && j.salt && j.iv); }
  function deriveKey(pass, salt, iterations, subtle) {
    return subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey'])
      .then(function (km) { return subtle.deriveKey(
        { name: 'PBKDF2', salt: salt, iterations: iterations, hash: 'SHA-256' }, km,
        { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']); }); }
  function encryptBackup(state, pass, cryptoObj) {
    cryptoObj = cryptoObj || globalThis.crypto;
    if (!pass || String(pass).length < 8) return Promise.reject(new Error('passphrase-too-short'));
    var salt = cryptoObj.getRandomValues(new Uint8Array(16));
    var iv = cryptoObj.getRandomValues(new Uint8Array(12)), iterations = 210000;
    return deriveKey(String(pass), salt, iterations, cryptoObj.subtle).then(function (key) {
      return cryptoObj.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key,
        new TextEncoder().encode(JSON.stringify(exportState(state))));
    }).then(function (ct) {
      return { format: 'propertyownershub-encrypted-backup', version: 1, app: 'PropertyOwnersHub',
        kdf: 'PBKDF2-SHA256', iterations: iterations, salt: b64enc(salt), iv: b64enc(iv),
        ciphertext: b64enc(new Uint8Array(ct)) }; }); }
  function decryptBackup(j, pass, cryptoObj) {
    cryptoObj = cryptoObj || globalThis.crypto;
    if (!isEncryptedBackup(j)) return Promise.reject(new Error('not-encrypted-backup'));
    var iterations = Math.min(Math.max(+j.iterations || 210000, 100000), 2000000);
    return deriveKey(String(pass || ''), b64dec(j.salt), iterations, cryptoObj.subtle)
      .then(function (key) { return cryptoObj.subtle.decrypt(
        { name: 'AES-GCM', iv: b64dec(j.iv) }, key, b64dec(j.ciphertext)); })
      .then(function (pt) { return JSON.parse(new TextDecoder().decode(pt)); }); }

  function containsSecret(text) {
    // used by tests / pre-upload scan: flag obvious key shapes
    return /(sk-[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{16,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/.test(String(text || ''));
  }
  function compareVersion(a, b) { // >0 if a newer than b
    var pa = String(a || '0').split('.').map(num), pb = String(b || '0').split('.').map(num);
    for (var i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0); }
    return 0;
  }

  /* ---------- demo seed (clearly labelled, one-tap clear) ---------- */
  function demoState(today) {
    today = today || todayStr();
    var period = periodOf(today);
    var s = emptyState();
    s.building = { name: '示範大廈 Demo Building', address: '示範地址', ocName: '示範業主立案法團', contact: '管理處示範電話' };
    s.residents = [
      { id: 'demo-r1', unit: '1A', name: '示範住戶甲', type: 'owner', shares: 10, phone: '', email: '', moveIn: '', notes: '示範資料' },
      { id: 'demo-r2', unit: '1B', name: '示範住戶乙', type: 'owner', shares: 10, phone: '', email: '', moveIn: '', notes: '示範資料' },
      { id: 'demo-r3', unit: '2A', name: '示範租戶丙', type: 'tenant', shares: 12, phone: '', email: '', moveIn: '', notes: '示範資料' }
    ];
    s.charges = s.residents.map(function (r, i) {
      return { id: 'demo-c' + i, unit: r.unit, period: period, label: '管理費', amount: 1200, dueDate: period + '-15', note: '示範' };
    });
    s.payments = [{ id: 'demo-p1', unit: '1A', period: period, amount: 1200, date: today, method: 'bank', ref: 'DEMO', note: '示範紀錄（非收款）' }];
    s.expenses = [{ id: 'demo-e1', date: today, category: 'cleaning', label: '示範清潔費', amount: 3000, vendor: '示範承辦商', note: '' }];
    s.tickets = [{ id: 'demo-t1', title: '示範：大堂燈光維修', location: '大堂', category: 'electrical', priority: 'normal',
      status: 'open', assignee: '', vendor: '', estCost: 800, actualCost: 0, created: today, due: addDays(today, 7),
      updates: [{ date: today, text: '示範工單建立' }] }];
    s.meetings = [{ id: 'demo-m1', type: 'committee', title: '示範管理委員會會議', date: addDays(today, 10), time: '20:00',
      venue: '示範會議室', agenda: ['通過上次會議紀錄', '財務報告', '維修事項'], minutes: '', decisions: [], attendees: '', quorum: '' }];
    s.reminders = [{ id: 'demo-rem1', title: '示範：大廈保險到期', date: addDays(today, 30), kind: 'insurance', note: '', done: false }];
    return s;
  }

  var api = {
    VERSION: VERSION, uid: uid, num: num, round2: round2, esc: esc, todayStr: todayStr, addDays: addDays,
    daysBetween: daysBetween, periodOf: periodOf, validPeriod: validPeriod,
    ROLES: ROLES, PERMISSIONS: PERMISSIONS, can: can, emptyState: emptyState,
    normalizeUnit: normalizeUnit, validateResident: validateResident, searchResidents: searchResidents,
    unitBalance: unitBalance, arrearsList: arrearsList, agingBuckets: agingBuckets, collectionRate: collectionRate,
    generateMonthlyCharges: generateMonthlyCharges, monthlySummary: monthlySummary, fundBalance: fundBalance,
    toCSV: toCSV, financeCSV: financeCSV, arrearsCSV: arrearsCSV, residentsCSV: residentsCSV,
    parseCSV: parseCSV, importResidentsCSV: importResidentsCSV,
    TICKET_STATUS: TICKET_STATUS, TICKET_PRIORITY: TICKET_PRIORITY, ticketStats: ticketStats, sortTickets: sortTickets,
    meetingAgendaText: meetingAgendaText, meetingMinutesText: meetingMinutesText,
    NOTICE_TEMPLATES: NOTICE_TEMPLATES, fillTemplate: fillTemplate, dueReminders: dueReminders,
    AI_PROVIDERS: AI_PROVIDERS, validateAgent: validateAgent, anonymisedSummary: anonymisedSummary,
    localInsights: localInsights, exportState: exportState, importState: importState,
    isEncryptedBackup: isEncryptedBackup, encryptBackup: encryptBackup, decryptBackup: decryptBackup,
    containsSecret: containsSecret, compareVersion: compareVersion, demoState: demoState
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.POHCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
