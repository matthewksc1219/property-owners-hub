/* Node tests: core logic + i18n parity + privacy guards. Run: node tests/test_core.js */
'use strict';
const fs = require('fs');
const path = require('path');
const C = require('../js/core.js');
const I = require('../js/i18n.js');
let pass = 0, fail = 0;
function ok(cond, name) { if (cond) { pass++; } else { fail++; console.error('FAIL:', name); } }
function eq(a, b, name) { ok(JSON.stringify(a) === JSON.stringify(b), name + ` (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`); }

/* dates */
eq(C.addDays('2026-01-31', 1), '2026-02-01', 'addDays month rollover');
eq(C.daysBetween('2026-01-01', '2026-01-31'), 30, 'daysBetween');
ok(C.validPeriod('2026-12') && !C.validPeriod('2026-13') && !C.validPeriod('2026-1'), 'validPeriod');

/* roles */
ok(C.can('admin', 'manageAI') && C.can('committee', 'editFees') && !C.can('committee', 'manageSettings'), 'role matrix committee');
ok(C.can('viewer', 'view') && !C.can('viewer', 'editResidents') && !C.can('viewer', 'exportData'), 'viewer read-only');
ok(!C.can('nonsense', 'editFees'), 'unknown role falls back to viewer');

/* residents */
const s = C.emptyState();
s.residents = [
  { id: 'r1', unit: '1A', name: '甲', type: 'owner', shares: 10, phone: '9123', email: '', moveIn: '', notes: '' },
  { id: 'r2', unit: '1B', name: '乙', type: 'tenant', shares: 10, phone: '', email: '', moveIn: '', notes: '' }
];
ok(C.validateResident({ unit: '', name: 'x' }, []).includes('unit_required'), 'resident unit required');
ok(C.validateResident({ unit: '1a', name: 'x' }, s.residents).includes('unit_duplicate'), 'duplicate unit case-insensitive');
eq(C.searchResidents(s.residents, '9123').length, 1, 'search by phone');
eq(C.searchResidents(s.residents, '').length, 2, 'search empty returns all');

/* fees: records only */
let gen = C.generateMonthlyCharges(s, '2026-12', 1200, '2026-12-15', '管理費');
eq(gen.added, 2, 'generate charges for all units');
s.charges = s.charges.concat(gen.charges);
gen = C.generateMonthlyCharges(s, '2026-12', 1200, '2026-12-15', '管理費');
eq(gen.added, 0, 'generate charges idempotent');
eq(gen.skipped, 2, 'generate charges skips existing');
s.payments.push({ id: 'p1', unit: '1A', period: '2026-12', amount: 1200, date: '2026-12-10', method: 'bank', ref: 'R1', note: '' });
eq(C.unitBalance(s, '1A').balance, 0, 'paid unit balance zero');
eq(C.unitBalance(s, '1b').balance, 1200, 'unpaid unit balance');
const arr = C.arrearsList(s, '2027-01-20');
eq(arr.length, 1, 'arrears list one unit');
eq(arr[0].overdueDays, 36, 'overdue days computed');
const aging = C.agingBuckets(s, '2027-01-20');
eq(aging.d31_60, 1200, 'aging bucket 31-60');
eq(C.collectionRate(s, '2026-12').rate, 50, 'collection rate 50%');
eq(C.collectionRate(s, '2020-01').rate, null, 'collection rate null when no charges');

/* finance */
s.expenses.push({ id: 'e1', date: '2026-12-05', category: 'cleaning', label: '清潔,月費', amount: 3000, vendor: 'V', note: '' });
const sum = C.monthlySummary(s, '2026-12');
eq(sum.income, 1200, 'monthly income from payment records');
eq(sum.expense, 3000, 'monthly expense');
eq(sum.net, -1800, 'monthly net');
eq(C.fundBalance(s), -1800, 'fund balance');
const fcsv = C.financeCSV(s, '2026-12');
ok(fcsv.includes('"清潔,月費"'), 'CSV quotes commas');
ok(fcsv.includes('payment_record'), 'finance CSV has payment records');
ok(C.arrearsCSV(s, '2027-01-20').includes('1B,1200'), 'arrears CSV row');
ok(C.residentsCSV(s).includes('1A,甲,owner,10'), 'residents CSV row');

/* CSV import */
const imp = C.importResidentsCSV(s, 'unit,name,type,shares,phone,email\n2A,"丙,丁",owner,12,9000,\n1A,重複,owner,1,,\n,無單位,owner,1,,\n');
eq(imp.added, 1, 'CSV import adds valid');
eq(imp.skipped, 2, 'CSV import skips duplicate + missing unit');
eq(imp.residents[0].name, '丙,丁', 'CSV quoted comma parsed');
const impZh = C.importResidentsCSV(C.emptyState(), '單位,姓名,類別,份數,電話\n3A,戊,owner,8,9111\n');
eq(impZh.added, 1, 'CSV import Chinese headers');
eq(C.importResidentsCSV(s, 'foo,bar\n1,2').errors[0], 'header_missing', 'CSV import rejects bad header');

/* tickets */
s.tickets = [
  { id: 't1', title: '燈', location: '大堂', category: 'electrical', priority: 'urgent', status: 'open', estCost: 500, actualCost: 0, due: '2026-12-01', updates: [] },
  { id: 't2', title: '門', location: '後門', category: 'security', priority: 'low', status: 'done', estCost: 900, actualCost: 800, due: '2026-12-01', updates: [] }
];
const ts = C.ticketStats(s, '2026-12-19');
eq(ts.open, 1, 'ticket open count'); eq(ts.overdue, 1, 'ticket overdue count');
eq(ts.urgentOpen, 1, 'ticket urgent open'); eq(ts.actualCostDone, 800, 'ticket actual cost');
eq(C.sortTickets(s.tickets)[0].id, 't1', 'open urgent ticket sorts first');

/* meetings + notices */
const m = { title: '管委會', date: '2026-12-20', time: '20:00', venue: '會議室', agenda: ['財務', '維修'], minutes: '紀錄內容', decisions: ['通過預算'], attendees: '甲乙', quorum: '足夠' };
ok(C.meetingAgendaText(m, '示範大廈').includes('1. 財務'), 'agenda text numbered');
ok(C.meetingMinutesText(m, '示範大廈').includes('通過預算'), 'minutes text has decisions');
eq(C.fillTemplate('你好 {unit}，欠 HK${amount}', { unit: '1B', amount: 1200 }), '你好 1B，欠 HK$1200', 'template fill');
eq(C.fillTemplate('{missing}', {}), '{missing}', 'template keeps unknown placeholder');
ok(Object.keys(C.NOTICE_TEMPLATES).length >= 9, 'at least 9 notice templates');

/* reminders */
s.meetings = [{ id: 'm1', type: 'committee', title: '會議', date: '2026-12-25', agenda: [], minutes: '', decisions: [] }];
s.reminders = [{ id: 'rem1', title: '保險到期', date: '2026-12-28', kind: 'insurance', done: false },
               { id: 'rem2', title: '已完成', date: '2026-12-21', kind: 'custom', done: true }];
const rems = C.dueReminders(s, '2026-12-19', 14);
ok(rems.some(r => r.kind === 'meeting'), 'reminder includes meeting');
ok(rems.some(r => r.kind === 'insurance'), 'reminder includes insurance');
ok(rems.some(r => r.kind === 'ticket_due' && r.overdue), 'reminder includes overdue ticket');
ok(!rems.some(r => r.ref === '已完成'), 'done reminder excluded');

/* AI agents */
ok(C.AI_PROVIDERS[0].kind === 'local', 'local provider first (privacy)');
ok(C.AI_PROVIDERS.some(p => p.id === 'ollama') && C.AI_PROVIDERS.some(p => p.id === 'lmstudio'), 'Ollama + LM Studio present');
const five = [1, 2, 3, 4, 5].map(i => ({ id: 'a' + i, name: 'A' + i, base: 'http://x' }));
ok(C.validateAgent({ name: 'new', base: 'http://y' }, five).includes('max_5_agents'), 'max 5 agents enforced');
eq(C.validateAgent({ name: 'ok', base: 'http://y' }, []).length, 0, 'valid agent passes');

/* anonymised summary: no PII */
const anon = JSON.stringify(C.anonymisedSummary(s, '2026-12-19'));
ok(!anon.includes('甲') && !anon.includes('9123') && !anon.includes('1B'), 'anonymised summary has no name/phone/unit');
ok(C.localInsights(s, '2026-12-19').length >= 1, 'local insights produced');

/* export/import strips secrets */
const dirty = C.emptyState();
dirty.aiAgents = [{ name: 'x', apiKey: 'sk-' + '1234567890abcdef1234' }];
dirty.pinHash = 'abc'; dirty.settings.pinHash = 'def';
dirty.residents = s.residents;
const exported = C.exportState(dirty);
ok(!JSON.stringify(exported).includes('sk-' + '1234'), 'export excludes API keys');
ok(!('pinHash' in exported) && !exported.settings.pinHash, 'export excludes PIN hash');
const reimported = C.importState(JSON.stringify(dirty));
ok(!reimported.aiAgents && !reimported.pinHash, 'import strips secrets even from tampered file');
eq(reimported.residents.length, 2, 'import keeps residents');
let threw = false; try { C.importState('not json'); } catch (e) { threw = true; }
ok(threw, 'import rejects invalid JSON');

/* secret scanner + version + ads */
ok(C.containsSecret('key sk-' + '1234567890abcdef1234'), 'secret scanner catches sk-');
ok(!C.containsSecret('管理費紀錄正常'), 'secret scanner clean text');
ok(C.compareVersion('1.1.0', '1.0.0') > 0 && C.compareVersion('1.0.0', '1.0.0') === 0, 'compareVersion');
ok(!('shouldShowAd' in C), 'no ad logic in core (ad-free version)');

/* demo + escaping */
const demo = C.demoState('2026-12-19');
ok(demo.building.name.includes('示範'), 'demo clearly labelled');
eq(C.esc('<script>"x"</script>'), '&lt;script&gt;&quot;x&quot;&lt;/script&gt;', 'HTML escaping');

/* i18n parity */
const langs = I.LANGS;
const baseKeys = Object.keys(I.STRINGS['zh-Hant']).sort();
ok(baseKeys.length >= 150, 'at least 150 UI strings (' + baseKeys.length + ')');
langs.forEach(l => {
  eq(Object.keys(I.STRINGS[l]).sort(), baseKeys, 'i18n parity ' + l);
  baseKeys.forEach(k => ok(String(I.STRINGS[l][k]).trim().length > 0, `i18n non-empty ${l}.${k}`));
});
eq(I.t('en', 'insightArrears', { units: 2, total: 100 }).includes('2 units'), true, 'i18n interpolation');

/* shipped files: no external resources, no fake ad id, version consistency */
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
ok(!/https?:\/\//.test(html.replace(/<!--[\s\S]*?-->/g, '')), 'index.html loads no external resources');
const appJs = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
ok(!/ca-pub-\d/.test(appJs + html), 'no fake AdSense publisher id');
ok(!/adSlot|renderAd|shouldShowAd|paidNoAds|adClosed/.test(appJs + html), 'no ad slot / ad-removal switch in code');
const css = fs.readFileSync(path.join(root, 'css/styles.css'), 'utf8');
ok(!/\.ad-slot/.test(css), 'no ad-slot CSS');
ok(!/google-analytics|gtag\(|mixpanel|segment\.io/.test(appJs), 'no analytics/tracking');
const vj = JSON.parse(fs.readFileSync(path.join(root, 'version.json'), 'utf8'));
eq(vj.version, C.VERSION, 'version.json matches core VERSION');
eq(fs.readFileSync(path.join(root, 'VERSION'), 'utf8').trim(), C.VERSION, 'VERSION file matches');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.webmanifest'), 'utf8'));
ok(manifest.display === 'standalone' && manifest.icons.length >= 2, 'PWA manifest ok');
['assets/icon.svg', 'sw.js', 'css/styles.css', 'README.md', '.github/workflows/build.yml'].forEach(f =>
  ok(fs.existsSync(path.join(root, f)), 'exists ' + f));

/* encrypted backup + CSV formula guard (async) */
ok(C.residentsCSV({residents:[{unit:'1A',name:'=HYPERLINK("x")',type:'owner',shares:1,phone:'+852',email:'@x',moveIn:'',notes:'-note'}]}).includes("'=HYPERLINK"), 'CSV formula guard prefixes =');
ok(C.toCSV([['@cmd'],['+1'],['-2']]).includes("'@cmd") && C.toCSV([['+1']]).includes("'+1"), 'CSV formula guard @/+/-');
const encState = C.emptyState();
encState.residents = [{id:'r9',unit:'9Z',name:'SecretResident',type:'owner',shares:1,phone:'91234567',email:'',moveIn:'',notes:''}];
encState.aiAgents = [{name:'x',apiKey:'sk-' + '1234567890abcdef1234'}];
C.encryptBackup(encState, 'correct horse battery').then(j => {
  ok(C.isEncryptedBackup(j), 'encrypted backup recognised');
  const raw = JSON.stringify(j);
  ok(!raw.includes('SecretResident') && !raw.includes('91234567') && !raw.includes('sk-1234'), 'ciphertext hides resident/phone/key');
  return C.decryptBackup(j, 'correct horse battery').then(plain => {
    eq(C.importState(plain).residents[0].name, 'SecretResident', 'decrypt round-trip');
    return C.decryptBackup(j, 'wrong passphrase').then(
      () => ok(false, 'wrong passphrase must reject'),
      () => ok(true, 'wrong passphrase rejected'));
  });
}).then(() => C.encryptBackup(encState, 'short').then(
  () => ok(false, 'short passphrase must reject'),
  () => ok(true, 'short passphrase rejected')))
.then(() => { console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })
.catch(e => { console.error(e); process.exit(1); });
