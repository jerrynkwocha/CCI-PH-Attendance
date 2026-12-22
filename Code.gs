/**
 * Church Attendance backend (Stage 1) — Google Apps Script web app.
 * Setup: Sheet > Extensions > Apps Script > paste this > run setup() once >
 * Deploy > New deployment > Web app (Execute as: Me, Access: Anyone).
 * The browser only ever talks to this script, never to the Sheet.
 */
const SCHEMA = {
  Teenagers: ['id','fullName','gender','age','dob','phone','guardianName','guardianPhone','homeBranchId','medicalNotes','dateAdded','status','opId','firstTimer','selfEntered'],
  Branches:  ['id','name','location','selfCode','lat','lng','geo','tz'],
  Services:  ['id','name','day','time','branchId'],
  Attendance:['id','teenId','branchId','serviceId','date','checkIn','checkOut','checkoutNote','guardianCode','checkedInBy','checkedOutBy','codeCheck','status','opId','teenName','branchName','serviceName','adjusted'],
  FollowUps: ['id','teenId','teenName','status','note','by','at','opId'],
  Welcome: ['id','teenId','teenName','step','value','by','at','opId'],
  SelfPending: ['id','kind','teenId','teenName','branchId','serviceId','date','at','guardianCode','geo','payload','status','by','opId']
};
const TEEN_EDIT = ['fullName','gender','age','dob','phone','guardianName','guardianPhone','homeBranchId','medicalNotes','status','firstTimer','selfEntered'];
const ADMIN_ONLY = ['medicalNotes']; // the team can see guardian phone numbers (vetted users); medical notes stay admin-only

function setup() {
  const ss = SpreadsheetApp.getActive();
  Object.keys(SCHEMA).forEach(name => {
    const sh = ss.getSheetByName(name) || ss.insertSheet(name), h = SCHEMA[name];
    if (sh.getMaxColumns() < h.length) sh.insertColumnsAfter(sh.getMaxColumns(), h.length - sh.getMaxColumns());
    sh.getRange(1, 1, 1, h.length).setValues([h]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange(2, 1, sh.getMaxRows() - 1, h.length).setNumberFormat('@'); // keep phones/dates/codes as typed
  });
  const p = PropertiesService.getScriptProperties();
  if (!p.getProperty('TEAM_CODE')) p.setProperty('TEAM_CODE', 'change-me');
  if (!p.getProperty('ADMIN_PIN')) p.setProperty('ADMIN_PIN', '0000');
  if (!p.getProperty('REV')) p.setProperty('REV', String(Date.now()));
  backfillNames(); // fills teen / campus / service names on existing attendance rows (safe to run again)
  ensureSelfCodes_(); // every campus gets a door code for self check-in
}

/* ---------- HTTP entry ---------- */
function doGet() { return json_({ ok: true, service: 'attendance' }); }
function doPost(e) {
  try {
    const p = JSON.parse(e.postData.contents);
    if (/^self(Info|Search|CheckIn|New|Complete)$/.test(p.action || '')) return json_({ ok: true, data: selfRoute_(p) }); // public self check-in: guarded by the campus door code, not the team code
    return json_({ ok: true, data: route_(p, role_(p)) });
  } catch (err) {
    return json_({ ok: false, error: err.code || 'server_error', message: String(err.message || err) });
  }
}
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function fail_(code, msg) { const e = new Error(msg || code); e.code = code; return e; }

function role_(p) {
  const pr = PropertiesService.getScriptProperties();
  if (p.pin && p.pin === pr.getProperty('ADMIN_PIN')) return 'admin';
  if (p.code && p.code === pr.getProperty('TEAM_CODE')) return 'team';
  throw fail_('unauthorized', 'Wrong access code');
}

const ROUTES = { // [handler, adminOnly]
  state: [state_, false], addFollowUp: [addFollowUp_, false], welcomeStep: [welcomeStep_, false], checkIn: [checkIn_, false], checkOut: [checkOut_, false], checkOutAll: [checkOutAll_, false],
  undoCheckIn: [undoCheckIn_, false], undoCheckOut: [undoCheckOut_, false], addTeen: [addTeen_, false],
  saveTeen: [saveTeen_, true], saveBranch: [saveBranch_, true], fillBlanks: [fillBlanks_, false], decideSelf: [decideSelf_, false],
  saveService: [p => saveSimple_('Services', ['name','day','time','branchId'], 's', p.item), true],
  setSecrets: [setSecrets_, true], attendanceRange: [attendanceRange_, false], bulkAdd: [bulkAdd_, true], readSheet: [readSheet_, true]
};
function route_(p, role) {
  const r = ROUTES[p.action];
  if (!r) throw fail_('bad_action');
  if (r[1] && role !== 'admin') throw fail_('admin_only', 'Admin PIN required');
  return r[0](p, role);
}

/* ---------- Sheet helpers ---------- */
function tbl_(name) {
  const sh = SpreadsheetApp.getActive().getSheetByName(name) || makeSheet_(name), cols = SCHEMA[name];
  const row = o => cols.map(c => o[c] == null ? '' : String(o[c]));
  return {
    all() {
      const n = sh.getLastRow() - 1;
      if (n < 1) return [];
      return sh.getRange(2, 1, n, cols.length).getValues().map((v, i) => {
        const o = { _row: i + 2 }; cols.forEach((c, j) => o[c] = String(v[j])); return o;
      });
    },
    add(o) { const r = sh.getLastRow() + 1; sh.getRange(r, 1, 1, cols.length).setNumberFormat('@').setValues([row(o)]); o._row = r; },
    addMany(list) { if (list.length) sh.getRange(sh.getLastRow() + 1, 1, list.length, cols.length).setNumberFormat('@').setValues(list.map(row)); },
    set(o) { sh.getRange(o._row, 1, 1, cols.length).setValues([row(o)]); }
  };
}
const strip_ = o => { const c = Object.assign({}, o); delete c._row; return c; };
const pubTeen_ = (t, role) => { const o = strip_(t); if (role !== 'admin') { o.hasMedical = String(t.medicalNotes || '').trim() ? 'yes' : ''; ADMIN_ONLY.forEach(f => delete o[f]); } return o; }; // the team sees only THAT a medical note exists
const pubAtt_ = (a, role) => { const o = strip_(a); if (role !== 'admin') delete o.guardianCode; return o; };
const nameOf_ = (tab, id, key) => (tbl_(tab).all().find(x => x.id === id) || {})[key] || '';
const newId_ = prefix => prefix + '_' + Utilities.getUuid().replace(/-/g, '').slice(0, 10);
const today_ = () => Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd');
const PAST = /past date/;   // only an admin may mark an entry "past date"
const mark_ = (a, b) => { if (!b) return a || ''; return [...new Set(String(a || '').split(' + ').concat(String(b).split(' + ')).filter(Boolean))].join(' + '); };
const time_ = at => { const now = Date.now(), t = at ? Date.parse(at) : NaN; return new Date(isNaN(t) || t > now + 300000 ? now : t).toISOString(); };
function pick_(src) { const o = {}; TEEN_EDIT.forEach(k => { if (src[k] != null) o[k] = String(src[k]).trim(); }); return o; }

// All writes go through here: one writer at a time, then bump the revision so polling clients refresh.
function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const r = fn();
    PropertiesService.getScriptProperties().setProperty('REV', String(Date.now()));
    return r;
  } finally { lock.releaseLock(); }
}

/* ---------- Reads ---------- */
function state_(p, role) {
  const pr = PropertiesService.getScriptProperties(), rev = pr.getProperty('REV');
  if (p.rev && p.rev === rev) return { rev, role, unchanged: true };
  if (role === 'admin') ensureSelfCodes_();
  return {
    rev, role,
    teamCode: role === 'admin' ? pr.getProperty('TEAM_CODE') : null,
    teens: tbl_('Teenagers').all().filter(t => role === 'admin' || t.status !== 'archived').map(t => pubTeen_(t, role)),
    attendance: tbl_('Attendance').all().filter(r => r.date === p.date && r.status !== 'void').map(strip_), // today's rows include the pickup code so ushers can confirm it
    branches: tbl_('Branches').all().map(strip_),
    services: tbl_('Services').all().map(strip_),
    followups: followups_(),
    welcome: welcome_(),
    selfPending: selfPending_()
  };
}
function attendanceRange_(p) {
  return { attendance: tbl_('Attendance').all().filter(r => r.status !== 'void' && r.date >= p.from && r.date <= p.to && (!p.teenId || r.teenId === p.teenId)).map(r => p.slim ? { id: r.id, teenId: r.teenId, branchId: r.branchId, serviceId: r.serviceId, date: r.date, checkIn: r.checkIn, checkOut: r.checkOut, by: r.checkedInBy } : pubAtt_(r, 'team')) };
}

/* ---------- Attendance writes (append-only; opId makes retries safe) ---------- */
function find_(rows, p) {
  const r = rows.find(x => (p.id && x.id === p.id) || (p.refOpId && x.opId === p.refOpId));
  if (!r) throw fail_('not_found', 'Record not found');
  return r;
}
function checkIn_(p, role) {
  return withLock_(() => {
    if (!p.opId) throw fail_('missing_field', 'opId required');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date || '')) throw fail_('bad_date', 'Invalid date');
    if (PAST.test(p.adjusted || '') && role !== 'admin') throw fail_('admin_only', 'Only an admin can check in on a past date');
    const A = tbl_('Attendance'), rows = A.all();
    const replay = rows.find(r => r.opId === p.opId);
    if (replay) return { record: pubAtt_(replay, 'admin'), replayed: true };
    const teen = tbl_('Teenagers').all().find(t => t.status !== 'archived' && ((p.teenId && t.id === p.teenId) || (p.teenRefOpId && t.opId === p.teenRefOpId)));
    if (!teen) throw fail_('no_teen', 'Teen not found');
    if (rows.some(r => r.teenId === teen.id && r.serviceId === p.serviceId && r.date === p.date && r.status !== 'void'))
      throw fail_('duplicate', 'Already checked in for this service');
    // Code is generated on the device so it can show offline; codes only need to match their own row.
    const code = /^\d{4}$/.test(p.guardianCode || '') ? p.guardianCode : String(Math.floor(Math.random() * 10000)).padStart(4, '0');
    const rec = { id: newId_('att'), teenId: teen.id, branchId: p.branchId, serviceId: p.serviceId, date: p.date, checkIn: time_(p.at),
      checkOut: '', checkoutNote: '', guardianCode: code, checkedInBy: p.by || '', checkedOutBy: '', codeCheck: '', status: 'in', opId: p.opId,
      teenName: teen.fullName, branchName: nameOf_('Branches', p.branchId, 'name'), serviceName: nameOf_('Services', p.serviceId, 'name'), adjusted: String(p.adjusted || '').slice(0, 40) };
    A.add(rec);
    return { record: pubAtt_(rec, 'admin') };
  });
}
function checkOut_(p, role) {
  return withLock_(() => {
    const A = tbl_('Attendance'), r = find_(A.all(), p);
    if (r.status === 'void') throw fail_('voided', 'This check-in was undone');
    if (r.checkOut) return { record: pubAtt_(r, 'admin'), replayed: true };
    if (!p.skipCode && r.guardianCode && String(p.pickupCode || '') !== r.guardianCode) throw fail_('bad_code', 'Code does not match');
    if (PAST.test(p.adjusted || '') && role !== 'admin') throw fail_('admin_only', 'Only an admin can check out on a past date');
    let t = time_(p.at);   // a check-out can never be earlier than the check-in (2 minutes of clock difference between phones is forgiven)
    if (r.checkIn && Date.parse(t) < Date.parse(r.checkIn)) { if (Date.parse(r.checkIn) - Date.parse(t) > 120000) throw fail_('bad_time', 'Check-out time is earlier than the check-in time'); t = r.checkIn; }
    Object.assign(r, { checkOut: t, checkoutNote: p.note || '', checkedOutBy: p.by || '', codeCheck: p.skipCode ? 'skipped' : 'verified', adjusted: mark_(r.adjusted, p.adjusted) });
    A.set(r);
    return { record: pubAtt_(r, 'admin') };
  });
}
function checkOutAll_(p, role) {
  return withLock_(() => {
    if (PAST.test(p.adjusted || '') && role !== 'admin') throw fail_('admin_only', 'Only an admin can check out on a past date');
    const A = tbl_('Attendance'), t = time_(p.at); let n = 0;
    A.all().filter(r => r.serviceId === p.serviceId && r.date === p.date && (!p.branchId || r.branchId === p.branchId) && r.status !== 'void' && !r.checkOut).forEach(r => {
      Object.assign(r, { checkOut: r.checkIn && Date.parse(r.checkIn) > Date.parse(t) ? r.checkIn : t, checkoutNote: 'Bulk check-out', checkedOutBy: p.by || '', codeCheck: 'bulk', adjusted: mark_(r.adjusted, p.adjusted) });
      A.set(r); n++;
    });
    return { count: n };
  });
}
function undoCheckIn_(p) {
  return withLock_(() => {
    const A = tbl_('Attendance'), r = find_(A.all(), p);
    r.status = 'void'; A.set(r);
    return { record: pubAtt_(r, 'admin') };
  });
}
function undoCheckOut_(p) {
  return withLock_(() => {
    const A = tbl_('Attendance'), r = find_(A.all(), p);
    Object.assign(r, { checkOut: '', checkoutNote: '', checkedOutBy: '', codeCheck: '' }); A.set(r);
    return { record: pubAtt_(r, 'admin') };
  });
}

/* ---------- Teens ---------- */
function addTeen_(p, role) { // quick-add; allowed for the team
  return withLock_(() => {
    const T = tbl_('Teenagers'), t0 = p.teen || {};
    const hit = p.opId && T.all().find(t => t.opId === p.opId);
    if (hit) return { teen: pubTeen_(hit, role), replayed: true };
    ['fullName', 'gender', 'phone'].forEach(k => { if (!String(t0[k] || '').trim()) throw fail_('missing_field', k + ' is required'); });
    if (!String(t0.age || '').trim() && !String(t0.dob || '').trim()) throw fail_('missing_field', 'age or birthday is required');
    const t = Object.assign({ id: newId_('t'), dateAdded: today_(), status: 'active', opId: p.opId }, pick_(t0));
    T.add(t);
    return { teen: pubTeen_(t, role) };
  });
}
function saveTeen_(p) { // admin: create/edit/archive (status: 'archived'); no hard delete
  return withLock_(() => {
    const T = tbl_('Teenagers'), inc = p.teen || {};
    let t = T.all().find(r => r.id === inc.id);
    if (t) { Object.assign(t, pick_(inc)); T.set(t); }
    else { t = Object.assign({ id: newId_('t'), dateAdded: today_(), status: 'active', opId: '' }, pick_(inc)); T.add(t); }
    return { teen: pubTeen_(t, 'admin') };
  });
}

/* ---------- Admin ---------- */
function saveSimple_(name, fields, prefix, item) { // branches & services (edit only, so history never breaks)
  return withLock_(() => {
    const T = tbl_(name); item = item || {};
    let r = T.all().find(x => x.id === item.id);
    if (!r) { r = { id: newId_(prefix) }; fields.forEach(k => r[k] = String(item[k] || '')); T.add(r); }
    else { fields.forEach(k => { if (k in item) r[k] = String(item[k]); }); T.set(r); }
    return { item: strip_(r) };
  });
}
function setSecrets_(p) {
  return withLock_(() => {
    const pr = PropertiesService.getScriptProperties();
    if (p.teamCode != null) { if (String(p.teamCode).length < 4) throw fail_('weak', 'Team code needs 4+ characters'); pr.setProperty('TEAM_CODE', String(p.teamCode)); }
    if (p.newPin != null) { if (!/^\d{4,8}$/.test(String(p.newPin))) throw fail_('weak', 'PIN must be 4-8 digits'); pr.setProperty('ADMIN_PIN', String(p.newPin)); }
    return { ok: true };
  });
}
function bulkAdd_(p) { // used by the Stage 4 import tool; max 500 rows per call
  return withLock_(() => {
    const name = p.table;
    if (['Teenagers', 'Attendance'].indexOf(name) < 0) throw fail_('bad_table');
    let rows = (p.rows || []).slice(0, 500).map(r => {
      const o = Object.assign({}, r, { id: newId_(name === 'Teenagers' ? 't' : 'att') });
      if (name === 'Teenagers') { o.status = o.status || 'active'; o.dateAdded = o.dateAdded || today_(); }
      else o.status = o.status || 'in';
      return o;
    });
    let skipped = 0;
    if (name === 'Attendance') { // never double-count a teen at the same service and date
      const seen = new Set(tbl_('Attendance').all().filter(r => r.status !== 'void').map(r => r.teenId + '|' + r.serviceId + '|' + r.date));
      rows = rows.filter(r => { const k = r.teenId + '|' + r.serviceId + '|' + r.date; if (seen.has(k)) { skipped++; return false; } seen.add(k); return true; });
      const tn = new Map(tbl_('Teenagers').all().map(t => [t.id, t.fullName])), bn = new Map(tbl_('Branches').all().map(b => [b.id, b.name])), sn = new Map(tbl_('Services').all().map(s => [s.id, s.name]));
      rows.forEach(r => { r.teenName = r.teenName || tn.get(r.teenId) || ''; r.branchName = r.branchName || bn.get(r.branchId) || ''; r.serviceName = r.serviceName || sn.get(r.serviceId) || ''; });
    }
    tbl_(name).addMany(rows);
    return { added: rows.length, skipped, ids: rows.map(r => r.id) };
  });
}

// Reads one tab of a Google Sheet your account can open (used by Import > Connect Google Sheet).
function readSheet_(p) {
  const m = String(p.url || '').match(/\/d\/([a-zA-Z0-9_-]+)/);
  if (!m) throw fail_('bad_url', 'That is not a Google Sheets link');
  let ss; try { ss = SpreadsheetApp.openById(m[1]); } catch (e) { throw fail_('no_access', 'Cannot open that Sheet. Share it with the Google account that owns this script.'); }
  const gid = (String(p.url).match(/[#&?]gid=(\d+)/) || [])[1];
  const sh = (gid && ss.getSheets().find(s => String(s.getSheetId()) === gid)) || ss.getSheets()[0];
  return { name: ss.getName() + ' / ' + sh.getName(), rows: sh.getDataRange().getDisplayValues().slice(0, 5000) };
}

// Writes readable names next to the ids on the Attendance tab. Run setup() (or this) again any time to refresh them.
function backfillNames() {
  const nm = new Map(tbl_('Teenagers').all().map(t => [t.id, t.fullName]));
  const bn = new Map(tbl_('Branches').all().map(b => [b.id, b.name])), sn = new Map(tbl_('Services').all().map(s => [s.id, s.name]));
  const A = tbl_('Attendance').all(); if (!A.length) return;
  const out = A.map(r => [nm.get(r.teenId) || r.teenName || '', bn.get(r.branchId) || r.branchName || '', sn.get(r.serviceId) || r.serviceName || '']);
  SpreadsheetApp.getActive().getSheetByName('Attendance').getRange(2, SCHEMA.Attendance.indexOf('teenName') + 1, out.length, 3).setNumberFormat('@').setValues(out);
}

// A tab added by an update is created the first time it is needed, so nothing breaks before setup() is run again.
function makeSheet_(name) {
  const sh = SpreadsheetApp.getActive().insertSheet(name), h = SCHEMA[name];
  sh.getRange(1, 1, 1, h.length).setValues([h]).setFontWeight('bold'); sh.setFrozenRows(1);
  sh.getRange(2, 1, sh.getMaxRows() - 1, h.length).setNumberFormat('@');
  return sh;
}

/* ---------- Follow up: a log of calls and visits to absent teens (append-only) ---------- */
const FU_STATUS = ['called', 'willcome', 'noanswer', 'away', 'moved'];
function followups_() {
  try { const cut = new Date(Date.now() - 150 * 864e5).toISOString(); return tbl_('FollowUps').all().filter(r => r.at >= cut).map(strip_); } catch (e) { return []; }
}
function addFollowUp_(p) {
  return withLock_(() => {
    const F = tbl_('FollowUps'), hit = p.opId && F.all().find(r => r.opId === p.opId);
    if (hit) return { followup: strip_(hit), replayed: true };
    if (FU_STATUS.indexOf(p.status) < 0) throw fail_('bad_status', 'Unknown status');
    const t = tbl_('Teenagers').all().find(x => x.id === p.teenId);
    if (!t) throw fail_('no_teen', 'Teen not found');
    const rec = { id: newId_('fu'), teenId: t.id, teenName: t.fullName, status: p.status, note: String(p.note || '').slice(0, 300), by: p.by || '', at: time_(p.at), opId: p.opId || '' };
    F.add(rec);
    return { followup: strip_(rec) };
  });
}

/* ---------- New visitors: welcome checklist (append-only; the latest entry for a step wins) ---------- */
const W_STEPS = ['msg', 'call', 'group', 'owner'];
function welcome_() {
  try { const cut = new Date(Date.now() - 90 * 864e5).toISOString(); return tbl_('Welcome').all().filter(r => r.at >= cut).map(strip_); } catch (e) { return []; }
}
function welcomeStep_(p) {
  return withLock_(() => {
    const W = tbl_('Welcome'), hit = p.opId && W.all().find(r => r.opId === p.opId);
    if (hit) return { welcome: strip_(hit), replayed: true };
    if (W_STEPS.indexOf(p.step) < 0) throw fail_('bad_step', 'Unknown step');
    if (p.step !== 'owner' && p.value !== 'done' && p.value !== 'undo') throw fail_('bad_value', 'Unknown value');
    const t = tbl_('Teenagers').all().find(x => x.id === p.teenId);
    if (!t) throw fail_('no_teen', 'Teen not found');
    const rec = { id: newId_('w'), teenId: t.id, teenName: t.fullName, step: p.step, value: String(p.value || '').slice(0, 40), by: p.by || '', at: time_(p.at), opId: p.opId || '' };
    W.add(rec);
    return { welcome: strip_(rec) };
  });
}

/* ====================== Self check-in (the public page self.html) ====================== */
// Every campus has a 4-digit door code (on the poster). The code picks the campus. Check-in is open from 30 minutes before a service starts until
// 2 hours after it starts. Existing teens join the list straight away when their phone is at the campus (or the location check is off);
// otherwise, and for every new teen, an usher approves.
function nowDate_() { return new Date(); } // (a test can replace this)
const GEO_RADIUS_M = 200;
const DAYNAMES_ = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const tzOf_ = b => b.tz || 'Africa/Lagos';
const clean_ = (s, n) => String(s == null ? '' : s).replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, n || 80);
function parseMins_(t) {
  const m = String(t || '').match(/(\d{1,2})[:.](\d{2})\s*(am|pm)?/i); if (!m) return null;
  let h = +m[1]; const ap = (m[3] || '').toLowerCase(); if (ap === 'pm' && h < 12) h += 12; if (ap === 'am' && h === 12) h = 0;
  return h * 60 + +m[2];
}
const svcBranches_ = s => String(s.branchId || '').replace(/[\[\]]/g, '').split(/[;,]/).map(x => x.trim()).filter(Boolean);
const campusServices_ = b => tbl_('Services').all().filter(s => { const br = svcBranches_(s); return !br.length || br.indexOf(b.id) >= 0; });
function localNow_(b, now) {
  const tz = tzOf_(b), hm = Utilities.formatDate(now, tz, 'HH:mm').split(':');
  return { date: Utilities.formatDate(now, tz, 'yyyy-MM-dd'), day: Utilities.formatDate(now, tz, 'EEEE').toLowerCase(), mins: +hm[0] * 60 + +hm[1] };
}
function openServices_(b, now) {
  const L = localNow_(b, now);
  return campusServices_(b).filter(s => { const st = parseMins_(s.time); return String(s.day || '').toLowerCase() === L.day && st != null && L.mins >= st - 30 && L.mins <= st + 120; });
}
function nextOpen_(b, now) {
  const L = localNow_(b, now), di = DAYNAMES_.indexOf(L.day); let best = null;
  campusServices_(b).forEach(s => {
    const si = DAYNAMES_.indexOf(String(s.day || '').toLowerCase()), st = parseMins_(s.time); if (si < 0 || st == null) return;
    let wait = ((si - di + 7) % 7) * 1440 + (st - 30) - L.mins; if (wait < 0) wait += 7 * 1440;
    if (!best || wait < best.wait) best = { wait, name: s.name, day: s.day, time: s.time };
  });
  return best ? { name: best.name, day: best.day, time: best.time } : null;
}
function rate_(key, max, secs) {
  const ck = CacheService.getScriptCache(), n = (+ck.get(key) || 0) + 1; ck.put(key, String(n), secs);
  if (n > max) throw fail_('slow_down', 'Too many requests. Please wait a moment and try again.');
}
function doorBranch_(p) { // the door code finds the campus; wrong guesses are slowed down
  const ck = CacheService.getScriptCache(), dev = 'wf:' + clean_(p.device || 'anon', 40);
  if ((+ck.get(dev) || 0) >= 10 || (+ck.get('wf:all') || 0) >= 400) throw fail_('locked', 'Too many wrong codes. Please wait a few minutes and try again.');
  const code = String(p.code || '').trim(), b = /^\d{4}$/.test(code) && tbl_('Branches').all().find(x => x.selfCode === code);
  if (!b) { ck.put(dev, String((+ck.get(dev) || 0) + 1), 300); ck.put('wf:all', String((+ck.get('wf:all') || 0) + 1), 600); throw fail_('bad_code', 'That code is not right.'); }
  return b;
}
function ensureSelfCodes_() {
  const B = tbl_('Branches'); if (B.all().every(b => b.selfCode && b.geo && b.tz)) return false;
  return withLock_(() => {
    const rs = B.all(), used = new Set(rs.map(b => b.selfCode).filter(Boolean));
    rs.forEach(b => {
      let ch = false;
      if (!b.selfCode) { let c; do { c = String(1000 + Math.floor(Math.random() * 9000)); } while (used.has(c)); used.add(c); b.selfCode = c; ch = true; }
      if (!b.geo) { b.geo = 'yes'; ch = true; } if (!b.tz) { b.tz = 'Africa/Lagos'; ch = true; }
      if (ch) B.set(b);
    });
    return true;
  });
}
function saveBranch_(p) {
  const it = Object.assign({}, p.item || {}), all = tbl_('Branches').all();
  if ('selfCode' in it && String(it.selfCode) !== '') {
    if (!/^\d{4}$/.test(String(it.selfCode))) throw fail_('bad_code', 'The door code must be 4 digits.');
    if (all.some(b => b.selfCode === String(it.selfCode) && b.id !== it.id)) throw fail_('code_taken', 'Another campus already uses that code.');
  }
  if (it.tz) { try { Utilities.formatDate(new Date(), String(it.tz), 'yyyy'); } catch (e) { throw fail_('bad_tz', 'That time zone is not recognised.'); } }
  const r = saveSimple_('Branches', ['name', 'location', 'selfCode', 'lat', 'lng', 'geo', 'tz'], 'b', it);
  ensureSelfCodes_(); // a new campus gets its own door code straight away
  return r;
}
function ageOfDob_(dob, today) {
  const m = String(dob || '').match(/^(\d{4})-(\d{2})-(\d{2})/), n = String(today || '').match(/^(\d{4})-(\d{2})-(\d{2})/); if (!m || !n) return '';
  let a = +n[1] - +m[1]; if (+n[2] < +m[2] || (+n[2] === +m[2] && +n[3] < +m[3])) a--; return a;
}
const validDob_ = s => {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); if (!m) return false;
  const y = +m[1], d = new Date(y, +m[2] - 1, +m[3]), ny = nowDate_().getFullYear();
  return d.getFullYear() === y && d.getMonth() === +m[2] - 1 && d.getDate() === +m[3] && y >= ny - 25 && y <= ny - 4;
};
const validPhone_ = s => { const d = String(s || '').replace(/\D/g, ''); return d.length >= 7 && d.length <= 15; };
const missing_ = t => ['dob', 'guardianName', 'guardianPhone'].filter(k => !String(t[k] || '').trim());
const pickupCode_ = () => String(Math.floor(Math.random() * 10000)).padStart(4, '0');
function distM_(a, b, c, d) {
  const R = 6371000, rad = x => x * Math.PI / 180, dl = rad(c - a), dn = rad(d - b);
  const h = Math.sin(dl / 2) ** 2 + Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h));
}
function geoEval_(b, g) { // 'off' = no check for this campus, 'none' = no location from the phone, 'ok' / 'far'
  if (b.geo === 'no' || !b.lat || !b.lng) return 'off';
  if (!g || isNaN(+g.lat) || isNaN(+g.lng)) return 'none';
  return distM_(+b.lat, +b.lng, +g.lat, +g.lng) <= GEO_RADIUS_M + Math.min(+g.acc || 0, 100) ? 'ok' : 'far';
}
function addPending_(rec) {
  return withLock_(() => {
    const S = tbl_('SelfPending'), all = S.all();
    const dup = all.find(x => (rec.opId && x.opId === rec.opId) || (rec.kind === 'checkin' && x.status === 'pending' && x.teenId === rec.teenId && x.serviceId === rec.serviceId && x.date === rec.date));
    if (dup) return dup;
    const r = Object.assign({ id: newId_('sp'), status: 'pending' }, rec); S.add(r); return r;
  });
}
function selfRoute_(p) {
  const f = { selfInfo: selfInfo_, selfSearch: selfSearch_, selfCheckIn: selfCheckIn_, selfNew: selfNew_, selfComplete: selfComplete_ }[p.action];
  return f(p);
}
function selfInfo_(p) {
  const b = doorBranch_(p), now = nowDate_(), open = openServices_(b, now);
  return { campus: { name: b.name }, geo: b.geo !== 'no' && !!(b.lat && b.lng),
    services: open.map(s => ({ id: s.id, name: s.name, day: s.day, time: s.time })), next: open.length ? null : nextOpen_(b, now) };
}
function selfSearch_(p) { // 3+ letters, at most 5 matches, only name + date of birth (+ age)
  const b = doorBranch_(p); rate_('rs:' + b.id, 300, 60);
  const q = String(p.q || '').toLowerCase().replace(/\s+/g, ' ').trim(); if (q.replace(/ /g, '').length < 3) return { results: [] };
  const words = q.split(' '), L = localNow_(b, nowDate_());
  const hits = tbl_('Teenagers').all().filter(t => t.status !== 'archived' && words.every(w => t.fullName.toLowerCase().indexOf(w) >= 0)).sort((a, c) => a.fullName.localeCompare(c.fullName));
  return { more: hits.length > 5, results: hits.slice(0, 5).map(t => ({ id: t.id, name: t.fullName, dob: t.dob || '', age: ageOfDob_(t.dob, L.date) || t.age || '' })) };
}
function selfCheckIn_(p) {
  const b = doorBranch_(p); rate_('sc:' + b.id, 400, 60);
  const now = nowDate_(), L = localNow_(b, now), svc = openServices_(b, now).find(s => s.id === p.serviceId);
  if (!svc) throw fail_('closed', 'Check-in is not open for that service right now.');
  const t = tbl_('Teenagers').all().find(x => x.id === p.teenId && x.status !== 'archived'); if (!t) throw fail_('no_teen', 'We could not find that name.');
  const code = /^\d{4}$/.test(p.guardianCode || '') ? p.guardianCode : pickupCode_(), g = geoEval_(b, p.geo), opId = String(p.opId || ('self_' + newId_('o')));
  const base = { campus: b.name, service: svc.name, name: t.fullName, missing: missing_(t) };
  if (g === 'ok' || g === 'off') {
    try { const r = checkIn_({ opId, teenId: t.id, branchId: b.id, serviceId: svc.id, date: L.date, guardianCode: code, by: 'self' }, 'team'); return Object.assign({ status: 'in', code: r.record.guardianCode }, base); }
    catch (e) { if (e.code === 'duplicate') return Object.assign({ status: 'already' }, base); throw e; }
  }
  if (tbl_('Attendance').all().some(r => r.teenId === t.id && r.serviceId === svc.id && r.date === L.date && r.status !== 'void')) return Object.assign({ status: 'already' }, base);
  const rec = addPending_({ kind: 'checkin', teenId: t.id, teenName: t.fullName, branchId: b.id, serviceId: svc.id, date: L.date, at: now.toISOString(), guardianCode: code, geo: g, payload: '', by: '', opId });
  return Object.assign({ status: 'pending', code: rec.guardianCode, reason: g }, base);
}
function selfNew_(p) { // a new teen always waits for an usher's approval
  const b = doorBranch_(p); rate_('sn:' + b.id, 60, 60);
  const now = nowDate_(), L = localNow_(b, now), svc = openServices_(b, now).find(s => s.id === p.serviceId);
  if (!svc) throw fail_('closed', 'Check-in is not open for that service right now.');
  const f = p.teen || {}, name = clean_(f.fullName, 80), gender = f.gender === 'Male' || f.gender === 'Female' ? f.gender : '', dobOk = validDob_(f.dob), ageOk = +f.age >= 4 && +f.age <= 30;
  if (name.length < 3 || !gender || !validPhone_(f.phone) || !(dobOk || ageOk)) throw fail_('missing_field', 'Please fill in your name, gender, phone, and date of birth or age.');
  const teen = { fullName: name, gender, age: dobOk ? '' : String(Math.round(+f.age)), dob: dobOk ? f.dob : '', phone: clean_(f.phone, 20), guardianName: clean_(f.guardianName, 80),
    guardianPhone: validPhone_(f.guardianPhone) ? clean_(f.guardianPhone, 20) : '', homeBranchId: b.id, firstTimer: f.firstTimer === 'no' ? 'no' : 'yes' };
  teen.selfEntered = ['dob', 'guardianName', 'guardianPhone'].filter(k => teen[k]).join(',');
  const code = /^\d{4}$/.test(p.guardianCode || '') ? p.guardianCode : pickupCode_();
  const rec = addPending_({ kind: 'new', teenId: '', teenName: name, branchId: b.id, serviceId: svc.id, date: L.date, at: now.toISOString(), guardianCode: code, geo: 'new', payload: JSON.stringify(teen), by: '', opId: String(p.opId || ('self_' + newId_('o'))) });
  return { status: 'pending', code: rec.guardianCode, campus: b.name, service: svc.name, name };
}
function selfComplete_(p) { // after checking in, a teen may add the details that are missing; blanks only, never overwriting
  const b = doorBranch_(p), L = localNow_(b, nowDate_());
  return withLock_(() => {
    const T = tbl_('Teenagers'), t = T.all().find(x => x.id === p.teenId && x.status !== 'archived'); if (!t) throw fail_('no_teen', 'We could not find that name.');
    const here = tbl_('Attendance').all().some(r => r.teenId === t.id && r.branchId === b.id && r.date === L.date && r.status !== 'void') || tbl_('SelfPending').all().some(r => r.teenId === t.id && r.branchId === b.id && r.date === L.date);
    if (!here) throw fail_('not_in', 'Please check in first.');
    const f = p.fields || {}, added = [];
    if (!t.dob && validDob_(f.dob)) { t.dob = f.dob; added.push('dob'); }
    if (!t.guardianName && clean_(f.guardianName, 80).length >= 2) { t.guardianName = clean_(f.guardianName, 80); added.push('guardianName'); }
    if (!t.guardianPhone && validPhone_(f.guardianPhone)) { t.guardianPhone = clean_(f.guardianPhone, 20); added.push('guardianPhone'); }
    if (added.length) { t.selfEntered = [...new Set(String(t.selfEntered || '').split(',').filter(Boolean).concat(added))].join(','); T.set(t); }
    return { added };
  });
}
function selfPending_() {
  try { const cut = new Date(nowDate_().getTime() - 3 * 864e5).toISOString().slice(0, 10); return tbl_('SelfPending').all().filter(r => r.status === 'pending' && r.date >= cut).map(strip_); } catch (e) { return []; }
}
function decideSelf_(p) { // an usher approves or rejects a waiting self check-in
  const r = tbl_('SelfPending').all().find(x => x.id === p.id); if (!r) throw fail_('not_found', 'That request was not found.');
  if (r.status !== 'pending') return { status: r.status };
  let teenId = r.teenId;
  if (p.ok) {
    if (r.kind === 'new') teenId = addTeen_({ teen: JSON.parse(r.payload || '{}'), opId: 'pn_' + r.id }, 'team').teen.id;
    try { checkIn_({ opId: 'pc_' + r.id, teenId, branchId: r.branchId, serviceId: r.serviceId, date: r.date, guardianCode: r.guardianCode, by: 'self' }, 'team'); } catch (e) { if (e.code !== 'duplicate') throw e; }
  }
  return withLock_(() => {
    const S = tbl_('SelfPending'), x = S.all().find(y => y.id === p.id);
    if (x.status === 'pending') { x.status = p.ok ? 'approved' : 'rejected'; x.by = clean_(p.by, 40); x.teenId = teenId; S.set(x); }
    return { status: x.status };
  });
}
function fillBlanks_(p) { // an usher completes missing details at check-in; blanks only
  return withLock_(() => {
    const T = tbl_('Teenagers'), t = T.all().find(x => x.id === p.teenId); if (!t) throw fail_('no_teen', 'Teen not found');
    const f = p.fields || {}; let n = 0;
    if (!t.dob && validDob_(f.dob)) { t.dob = f.dob; n++; }
    if (!t.guardianName && clean_(f.guardianName, 80).length >= 2) { t.guardianName = clean_(f.guardianName, 80); n++; }
    if (!t.guardianPhone && validPhone_(f.guardianPhone)) { t.guardianPhone = clean_(f.guardianPhone, 20); n++; }
    if (n) T.set(t);
    return { teen: pubTeen_(t, 'team'), filled: n };
  });
}
