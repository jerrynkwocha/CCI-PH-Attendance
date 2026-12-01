// followup.js — the "Follow up" tab, for the whole team:
// new visitors (welcome checklist), absentees, birthdays, Saturday reminders and a log of follow-up notes,
// with call / WhatsApp icons, follow-up statuses and sharing.
import { todayStr, ageOf, svcAt } from './store.js';

const STATUS = { called: 'Called, spoke to them', willcome: "Said they'll come", noanswer: 'No answer', away: 'Away / travelling', moved: 'Moved away / left' };
const SNOOZE = { called: 7, willcome: 7, away: 14 }; // days a teen is hidden from "Needs follow-up" (moved = hidden for good)
const WSTEPS = [['msg', 'Welcome message sent'], ['call', 'Called (within 48 hours)'], ['group', 'Added to the group chat']];
const WINDOW = 120;                                  // days of attendance history used
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

export function initFollowup({ store, getV, getCtx, esc, toast, sheet, closeSheet }) {
  const $ = s => document.querySelector(s);
  const f = { campus: null, min: 3, show: 'need', rsvc: '' };               // campus null = this phone's campus, chosen on first use
  const ex = { log: false, sent: false, grp: {} };                         // expanded? campus groups with more than 10 people start collapsed
  const last = { log: false, sent: false, grp: {} };
  let built = false, rows = null, at = 0, loading = false, tab = '', showF = false;
  try { const c = JSON.parse(localStorage.getItem('att.fu') || 'null'); if (c && c.rows) { rows = c.rows; at = c.at; } } catch {}

  /* ---------- small helpers ---------- */
  const dShort = d => d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
  const sShort = s => dShort(new Date(s + 'T00:00:00'));
  const bName = id => getV().branches.find(b => b.id === id)?.name || '';
  const tel = p => 'tel:' + String(p || '').replace(/[^\d+]/g, '');
  const waUrl = (p, text) => {
    const raw = String(p || '').trim(); let x = raw.replace(/\D/g, '');
    if (x && !raw.startsWith('+')) { if (x.startsWith('234')) x = x.slice(3); x = '234' + x.replace(/^0/, ''); }
    return `https://wa.me/${x}?text=${encodeURIComponent(text)}`;
  };
  const camp = () => f.campus ?? 'all';
  const inCampus = t => camp() === 'all' || (camp() === '__none' ? !getV().branches.some(b => b.id === t.homeBranchId) : t.homeBranchId === camp());
  function initCampus() {
    if (f.campus === null && getV().branches.length) f.campus = getV().branches.some(b => b.id === getCtx().branchId) ? getCtx().branchId : 'all';
  }
  const ICO_CALL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>';
  const ICO_WA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>';
  // one line: who it is · the number · call and WhatsApp icons. A guardian's name sits underneath, so it is clear who the number belongs to.
  const contact = (label, name, p, msg) => `<div class="ctb"><div class="ct"><span class="ctl">${label}</span>${p
    ? `<span class="ph">${esc(p)}</span><a class="ico" href="${tel(p)}" aria-label="Call ${label}" title="Call">${ICO_CALL}</a><a class="ico wa" href="${esc(waUrl(p, msg))}" target="_blank" rel="noopener" aria-label="WhatsApp ${label}" title="WhatsApp">${ICO_WA}</a>`
    : '<span class="ph muted" style="font-weight:500">no number</span>'}</div>${name ? `<div class="ctn">${esc(name)}</div>` : ''}</div>`;

  /* ---------- who is absent ---------- */
  // Sessions = the dates a teen's usual service was held (before today). Missed = sessions after the last day they were seen at ANY campus or service.
  function absList() {
    if (!rows) return [];
    const t0 = todayStr(), tm = new Map(getV().teens.map(t => [t.id, t])), per = new Map(), svcDates = new Map();
    rows.forEach(r => {
      let p = per.get(r.teenId); if (!p) per.set(r.teenId, p = { dates: new Set(), svc: new Map() });
      p.dates.add(r.date); p.svc.set(r.serviceId, (p.svc.get(r.serviceId) || 0) + 1);
      if (r.date < t0) { let s = svcDates.get(r.serviceId); if (!s) svcDates.set(r.serviceId, s = new Set()); s.add(r.date); }
    });
    const out = [];
    per.forEach((p, id) => {
      const t = tm.get(id); if (!t || t.status === 'archived') return;
      const lastSeen = [...p.dates].sort().pop(), svc = [...p.svc].sort((a, b) => b[1] - a[1])[0][0];
      const missed = [...(svcDates.get(svc) || [])].filter(d => d > lastSeen).length;
      if (missed >= f.min) out.push({ t, missed, last: lastSeen, fu: fuOf(id, lastSeen) });
    });
    return out.sort((a, b) => b.missed - a.missed || a.t.fullName.localeCompare(b.t.fullName));
  }
  // latest follow-up made AFTER they were last seen; some statuses hide the teen for a while
  function fuOf(id, lastSeen) {
    const x = (getV().followups || []).filter(r => r.teenId === id && String(r.at).slice(0, 10) > lastSeen).sort((a, b) => String(b.at).localeCompare(String(a.at)))[0];
    if (!x) return null;
    const days = (Date.now() - Date.parse(x.at)) / 864e5;
    return { ...x, hidden: x.status === 'moved' || (!!SNOOZE[x.status] && days < SNOOZE[x.status]) };
  }
  const visibleAbs = () => absList().filter(a => inCampus(a.t) && (f.show === 'all' || !(a.fu && a.fu.hidden)));

  // used at check-in: a streak ("8 services in a row") or a welcome back after 3+ missed services
  function info(id) {
    if (!rows) return null;
    const t0 = todayStr(), mine = rows.filter(r => r.teenId === id);
    if (!mine.length) return { streak: 1, missed: 0, last: '' };
    const cnt = new Map(); mine.forEach(r => cnt.set(r.serviceId, (cnt.get(r.serviceId) || 0) + 1));
    const svc = [...cnt].sort((a, b) => b[1] - a[1])[0][0], seen = new Set(mine.map(r => r.date));
    const sess = [...new Set(rows.filter(r => r.serviceId === svc && r.date < t0).map(r => r.date))].sort().reverse();
    const lastSeen = [...seen].filter(d => d < t0).sort().pop() || '';
    let streak = 1; for (const d of sess) { if (seen.has(d)) streak++; else break; }
    return { streak, missed: sess.filter(d => d > lastSeen).length, last: lastSeen };
  }

  /* ---------- new visitors and their welcome checklist ---------- */
  function welcomeOf(id) {
    const out = { msg: null, call: null, group: null, owner: '' };
    (getV().welcome || []).filter(x => x.teenId === id).sort((a, b) => String(a.at).localeCompare(String(b.at))).forEach(x => {
      if (x.step === 'owner') out.owner = x.value || ''; else out[x.step] = x.value === 'done' ? { by: x.by, at: x.at } : null;
    });
    return out;
  }
  function newVisitors() { // first-timers added in the last 3 weeks whose checklist is not finished
    const cut = todayStr(new Date(Date.now() - 21 * 864e5));
    return getV().teens.filter(t => t.status !== 'archived' && t.firstTimer === 'yes' && String(t.dateAdded) >= cut && inCampus(t)).map(t => {
      const w = welcomeOf(t.id), done = ['msg', 'call', 'group'].filter(k => w[k]).length;
      return { t, w, done, overdue: !w.call && (Date.now() - Date.parse(t.dateAdded + 'T00:00:00')) / 864e5 >= 2 };
    }).filter(x => x.done < 3).sort((a, b) => b.overdue - a.overdue || String(b.t.dateAdded).localeCompare(String(a.t.dateAdded)));
  }

  /* ---------- birthdays ---------- */
  function birthdays() { // Monday to Sunday of this week
    const now = new Date(), mon = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() + 6) % 7);
    const days = Array.from({ length: 7 }, (_, i) => new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + i)), out = [];
    getV().teens.forEach(t => {
      const m = String(t.dob || '').match(/^(\d{4})-(\d{2})-(\d{2})/); if (!m || t.status === 'archived') return;
      const d = days.find(x => x.getMonth() + 1 === +m[2] && x.getDate() === +m[3]);
      if (d) out.push({ d, t, age: d.getFullYear() - +m[1] });
    });
    return out.sort((a, b) => a.d - b.d || a.t.fullName.localeCompare(b.t.fullName));
  }
  function groupsOf(list) { // one block per home campus
    const V = getV(), known = new Set(V.branches.map(b => b.id));
    const gs = V.branches.map(b => ({ id: b.id, name: b.name, items: list.filter(x => x.t.homeBranchId === b.id) }));
    gs.push({ id: '__none', name: 'No home campus', items: list.filter(x => !known.has(x.t.homeBranchId)) });
    return gs.filter(g => g.items.length);
  }

  /* ---------- reminders: "see you tomorrow" for the teens who usually come ---------- */
  function remInfo() {
    const V = getV(), campus = camp() === 'all' || camp() === '__none' ? getCtx().branchId : camp();
    const svcs = V.services.filter(s => svcAt(s, campus)); if (!svcs.length || !campus) return null;
    const svc = svcs.find(s => s.id === f.rsvc) || svcs.find(s => s.id === getCtx().serviceId) || svcs[0];
    const t0 = todayStr(), from = todayStr(new Date(Date.now() - 28 * 864e5));
    const ids = new Set((rows || []).filter(r => r.branchId === campus && r.serviceId === svc.id && r.date >= from && r.date < t0).map(r => r.teenId));
    const teens = V.teens.filter(t => ids.has(t.id) && t.status !== 'archived').sort((a, b) => a.fullName.localeCompare(b.fullName));
    const di = DAYS.indexOf(String(svc.day || '').toLowerCase()), td = new Date().getDay();
    return { campus, svcs, svc, teens, when: di < 0 ? 'soon' : di === td ? 'today' : (td + 1) % 7 === di ? 'tomorrow' : 'this ' + svc.day };
  }
  const remMsg = (r, t, toG) => toG
    ? `Hello! A reminder that ${t.fullName} is expected at Celebteens ${r.when} (${r.svc.name}, ${r.svc.time}). We look forward to seeing them. God bless you.`
    : `Hi ${t.fullName}! 😊 See you ${r.when} at Celebteens (${r.svc.name}, ${r.svc.time}). We can't wait to see you!`;
  const remKey = r => `${todayStr()}|${r.campus}|${r.svc.id}`;
  const sentSet = r => { try { return new Set((JSON.parse(localStorage.getItem('att.rem') || '{}'))[remKey(r)] || []); } catch { return new Set(); } };
  function markSent(r, id) { // remembered on this phone for the day, so the team can see who has been messaged
    try {
      const all = JSON.parse(localStorage.getItem('att.rem') || '{}'), k = remKey(r), s = new Set(all[k] || []); s.add(id); all[k] = [...s];
      const keep = {}; Object.keys(all).slice(-6).forEach(x => { keep[x] = all[x]; }); localStorage.setItem('att.rem', JSON.stringify(keep));
    } catch {}
  }

  /* ---------- sharing (names, dates and contacts: only vetted people use the app) ---------- */
  const absLine = a => `• ${a.t.fullName}: missed ${a.missed}, last seen ${sShort(a.last)}\n   Teen ${a.t.phone || '–'}${a.t.guardianName || a.t.guardianPhone ? ' | Guardian ' + [a.t.guardianName, a.t.guardianPhone].filter(Boolean).join(' ') : ''}`;
  async function shareText(text) {
    if (text.length < 3000) return window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank');
    try { if (navigator.share) return await navigator.share({ text }); await navigator.clipboard.writeText(text); toast('Copied. Paste it into WhatsApp.'); } catch {}
  }
  async function copy(text, msg) { try { await navigator.clipboard.writeText(text); toast(msg); } catch { toast('Could not copy. Select and copy it by hand.', 'err'); } }
  function share(kind, id) {
    const gs = kind === 'a' ? groupsOf(visibleAbs()) : groupsOf(birthdays().filter(x => inCampus(x.t))), g = gs.find(x => x.id === id); if (!g) return;
    shareText(kind === 'a'
      ? `📋 Absentees · ${g.name} (${g.items.length})\n` + g.items.map(absLine).join('\n')
      : `🎂 Birthdays this week · ${g.name}\n` + g.items.map(x => `${dShort(x.d)}: ${x.t.fullName} (turns ${x.age})${x.t.phone ? ' · ' + x.t.phone : ''}`).join('\n'));
  }

/* ---------- the tab: four sub-tabs, one list at a time ---------- */
  // opens on the sub-tab you used last today; on a new day: Saturday = Remind, Sunday/Monday = New, other days = Absent
  const pickTab = () => {
    try { const s = JSON.parse(localStorage.getItem('att.fu.tab') || 'null'); if (s && s.day === todayStr() && ['nv', 'abs', 'bd', 'rem'].includes(s.tab)) return s.tab; } catch {}
    const d = new Date().getDay(); return d === 6 ? 'rem' : d <= 1 ? 'nv' : 'abs';
  };
  const setHtml = (id, h) => { const el = $(id); if (el.dataset.h !== h) { el.innerHTML = h; el.dataset.h = h; } };
  const setBody = h => setHtml('#fu-body', h);
  function setTab(k) { tab = k; try { localStorage.setItem('att.fu.tab', JSON.stringify({ tab: k, day: todayStr() })); } catch {} render(); }
  function remNext() { // opens the next unsent WhatsApp chat in one tap
    const r = remInfo(); if (!r) return;
    const sent = sentSet(r), t = r.teens.find(x => !sent.has(x.id) && (x.guardianPhone || x.phone));
    if (!t) return toast('Everyone with a number has been messaged.');
    markSent(r, t.id); window.open(waUrl(t.guardianPhone || t.phone, remMsg(r, t, !!t.guardianPhone)), '_blank'); render();
  }
  function build() {
    $('#fu').innerHTML = '<select id="fu-c" class="pillsel" aria-label="Campus"></select><div id="fu-tabs" class="fut"></div><div id="fu-body"></div>';
    $('#fu-c').onchange = e => { f.campus = e.target.value; render(); badge(); };
    $('#fu-tabs').onclick = e => { const b = e.target.closest('button'); if (b) setTab(b.dataset.tab); };
    $('#fu-body').onclick = onClick;
    $('#fu-body').onchange = e => {
      const d = e.target.dataset;
      if (d.rs !== undefined) f.rsvc = e.target.value; else if (d.fm !== undefined) f.min = +e.target.value; else if (d.fs !== undefined) f.show = e.target.value; else return;
      render(); badge();
    };
    built = true;
  }
  function onClick(e) {
    const link = e.target.closest('a[data-rem]');
    if (link) { const r = remInfo(); if (r) { markSent(r, link.dataset.rem); setTimeout(render, 80); } return; } // the link itself still opens WhatsApp
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.sec) { ex[d.sec] = !last[d.sec]; return render(); }
    if (d.grp) { ex.grp[d.grp] = !last.grp[d.grp]; return render(); }
    if (d.do === 'filt') { showF = !showF; return render(); }
    if (d.do === 'viewall') return viewAll();
    if (d.do === 'remnext') return remNext();
    if (d.do === 'remcopy') { const r = remInfo(); return r && copy(`Hi! 😊 See you ${r.when} at Celebteens (${r.svc.name}, ${r.svc.time}). We can't wait to see you!`, 'Message copied'); }
    if (d.do === 'remnums') { const r = remInfo(); return r && copy(r.teens.map(t => t.guardianPhone || t.phone).filter(Boolean).join('\n'), 'Numbers copied'); }
    if (d.do && d.do.startsWith('share:')) { const [, k, ...id] = d.do.split(':'); return share(k, id.join(':')); }
    if (d.t) return detail(d.t, d.k);
  }
  function render() {
    if (!built) return;
    initCampus();
    const V = getV(), fill = (id, h, v) => { const el = $(id); if (el.dataset.h !== h) { el.innerHTML = h; el.dataset.h = h; } el.value = v; };
    const noCamp = V.teens.some(t => t.status !== 'archived' && !V.branches.some(b => b.id === t.homeBranchId));
    fill('#fu-c', '<option value="all">All campuses</option>' + V.branches.map(b => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('') + (noCamp ? '<option value="__none">No home campus</option>' : ''), camp());
    if (!rows) { setHtml('#fu-tabs', ''); return setBody('<p class="muted">Loading…</p>'); }
    const abs = visibleAbs(), bd = birthdays().filter(x => inCampus(x.t)), nv = newVisitors(), rem = remInfo();
    const sent = rem ? sentSet(rem) : new Set();
    const reach = rem ? rem.teens.filter(t => !sent.has(t.id) && (t.guardianPhone || t.phone)) : [];
    // counts on the tabs; a red dot means something urgent (an overdue welcome call, or someone who has missed 5 or more)
    setHtml('#fu-tabs', [['nv', 'New', nv.length, nv.some(x => x.overdue)], ['abs', 'Absent', abs.length, abs.some(a => a.missed >= 5)], ['bd', 'Birthdays', bd.length, false], ['rem', 'Remind', reach.length, false]]
      .map(([k, l, n, u]) => `<button class="${tab === k ? 'on' : ''}" data-tab="${k}"><b>${l}</b><i>${n}</i>${u ? '<span class="dot"></span>' : ''}</button>`).join(''));
    const chev = o => `<em class="chev ${o ? 'up' : ''}"></em>`;
    let h = '';
    const acc = (sec, title, n, o, extra = '') => `<button class="acc"${h ? ' style="margin-top:12px"' : ''} data-sec="${sec}"><span>${title} <small class="muted">${n}${extra}</small></span>${chev(o)}</button>`;

    if (tab === 'nv') { // first visits: time-critical
      h += nv.length ? nv.map(x => `<button class="arow v" data-t="${esc(x.t.id)}" data-k="w"><span class="an"><b>${esc(x.t.fullName)}</b><small class="muted">${esc(bName(x.t.homeBranchId))} · added ${esc(sShort(x.t.dateAdded))}${x.w.owner ? ' · ' + esc(x.w.owner) : ''}</small></span><span class="am">${x.done}/3${x.overdue ? ' ⏰' : ''}</span></button>`).join('')
        : '<p class="muted">No new visitors waiting for a welcome. 🎉</p>';
    } else if (tab === 'abs') {
      h += `<div class="two"><button class="chip wide" data-do="filt">Filters ${showF ? '▴' : '▾'}</button><button class="chip wide" data-do="viewall">View all details</button></div>`;
      h += showF
        ? `<div class="fpanel"><select data-fm>${[3, 4, 5].map(n => `<option value="${n}"${f.min === n ? ' selected' : ''}>Missed ${n} or more</option>`).join('')}</select><select data-fs><option value="need"${f.show === 'need' ? ' selected' : ''}>Needs follow-up</option><option value="all"${f.show === 'all' ? ' selected' : ''}>Everyone absent</option></select></div>`
        : `<p class="muted sum">Missed ${f.min}+ · ${f.show === 'need' ? 'Needs follow-up' : 'Everyone absent'}</p>`;
      if (!abs.length) h += '<p class="muted">Nobody to follow up. 🎉</p>';
      groupsOf(abs).forEach(g => {
        const key = 'a:' + g.id, gOpen = last.grp[key] = ex.grp[key] ?? g.items.length <= 10;
        h += `<div class="grph"><button class="grpt" data-grp="${esc(key)}"><b>${esc(g.name)}</b><small class="muted">${g.items.length}</small>${chev(gOpen)}</button><button class="chip" data-do="share:a:${esc(g.id)}">Share</button></div>`;
        if (gOpen) h += '<div class="arow h"><span>Name</span><span>Missed</span><span>Last seen</span></div>' + g.items.map(a =>
          `<button class="arow" data-t="${esc(a.t.id)}" data-k="a"><span class="an"><b>${esc(a.t.fullName)}</b>${a.fu ? `<small class="stch">${esc(STATUS[a.fu.status] || a.fu.status)} · ${esc(dShort(new Date(a.fu.at)))}</small>` : ''}</span><span class="am">${a.missed}</span><span class="al">${esc(sShort(a.last))}</span></button>`).join('');
      });
      const tm = new Map(V.teens.map(t => [t.id, t]));
      const logRows = (V.followups || []).filter(x => tm.get(x.teenId) && inCampus(tm.get(x.teenId))).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 60);
      if (logRows.length) { // every follow-up note, newest first (collapsed until opened)
        const o = last.log = ex.log;
        h += acc('log', 'Follow-up log', logRows.length, o);
        if (o) h += logRows.map(x => `<button class="arow lg" data-t="${esc(x.teenId)}" data-k="l"><span class="an"><b>${esc(tm.get(x.teenId).fullName)}</b><small class="stch">${esc(STATUS[x.status] || x.status)} · ${esc(x.by || 'someone')} · ${esc(dShort(new Date(x.at)))}</small>${x.note ? `<small class="muted">${esc(x.note)}</small>` : ''}</span></button>`).join('');
      }
    } else if (tab === 'bd') {
      if (!bd.length) h += '<p class="muted">No birthdays this week.</p>';
      groupsOf(bd).forEach(g => {
        const key = 'b:' + g.id, gOpen = last.grp[key] = ex.grp[key] ?? g.items.length <= 10;
        h += `<div class="grph"><button class="grpt" data-grp="${esc(key)}"><b>${esc(g.name)}</b><small class="muted">${g.items.length}</small>${chev(gOpen)}</button><button class="chip" data-do="share:b:${esc(g.id)}">Share</button></div>`;
        if (gOpen) h += g.items.map(x => `<button class="arow b" data-t="${esc(x.t.id)}" data-k="b"><span class="an"><b>${esc(x.t.fullName)}</b><small class="muted">turns ${x.age}</small></span><span class="al">${x.d.toDateString() === new Date().toDateString() ? '🎂 Today' : esc(dShort(x.d))}</span></button>`).join('');
      });
    } else if (rem && rem.teens.length) { // reminders: not-yet-messaged first, the messaged ones tucked away
      const row = t => { const toG = !!t.guardianPhone, p = t.guardianPhone || t.phone;
        return `<div class="arow rm"><span class="an"><b>${esc(t.fullName)}</b><small class="muted">${toG ? 'to guardian' + (t.guardianName ? ' · ' + esc(t.guardianName) : '') : 'to teen'}</small></span>${p ? `<a class="ico wa" data-rem="${esc(t.id)}" href="${esc(waUrl(p, remMsg(rem, t, toG)))}" target="_blank" rel="noopener" aria-label="WhatsApp ${esc(t.fullName)}" title="WhatsApp">${ICO_WA}</a>` : '<span class="muted">no number</span>'}<span class="sent">${sent.has(t.id) ? '✓ sent' : ''}</span></div>`; };
      const todo = rem.teens.filter(t => !sent.has(t.id)), done = rem.teens.filter(t => sent.has(t.id));
      h += `<select data-rs>${rem.svcs.map(s => `<option value="${esc(s.id)}"${s.id === rem.svc.id ? ' selected' : ''}>${esc(s.name)} · ${esc(s.day || '')} ${esc(s.time || '')}</option>`).join('')}</select>
        <button class="btn primary" data-do="remnext" ${reach.length ? '' : 'disabled'} style="margin:0 0 8px">Next unsent</button>
        <div class="selrow"><span class="muted">${sent.size} of ${rem.teens.length} sent</span><span><button class="chip" data-do="remcopy">Copy message</button> <button class="chip" data-do="remnums">Copy numbers</button></span></div>`;
      h += todo.map(row).join('') || '<p class="muted">Everyone has been messaged. 🎉</p>';
      if (done.length) { const o = last.sent = ex.sent; h += acc('sent', 'Sent', done.length, o); if (o) h += done.map(row).join(''); }
    } else h += '<p class="muted">Nobody to remind yet. This fills in after a few Sundays of check-ins.</p>';
    setBody(h);
  }
  function badge() { // number on the tab: teens who still need a follow-up on this phone's campus (absentees + unfinished new visitors)
    initCampus(); const el = document.getElementById('fu-badge'); if (!el) return;
    const n = rows ? absList().filter(a => inCampus(a.t) && !(a.fu && a.fu.hidden)).length + newVisitors().length : 0;
    el.textContent = n > 99 ? '99+' : String(n); el.hidden = !n;
  }
  async function load(force) {
    if (loading || (!force && rows && Date.now() - at < 300000)) return;
    if (!navigator.onLine || (!store.auth.code && !store.auth.pin)) return;
    loading = true;
    try {
      const d = await store.read('attendanceRange', { from: todayStr(new Date(Date.now() - WINDOW * 864e5)), to: todayStr(), slim: true });
      rows = d.attendance; at = Date.now();
      try { localStorage.setItem('att.fu', JSON.stringify({ rows, at })); } catch {}
    } catch {}
    loading = false; render(); badge();
  }

  /* ---------- everyone at a glance (full details, search, share) ---------- */
  const missMsg = t => `Hi ${t.fullName}, we missed you at Celebteens recently. We hope you're doing well and would love to see you this Sunday!`;
  const guardMsg = t => `Hello, this is Celebteens. We have missed ${t.fullName} at our recent services. We hope all is well and would love to see them again.`;
  const welMsg = t => `Hi ${t.fullName}, welcome to Celebteens! 🎉 We're so glad you joined us and look forward to seeing you again this Sunday!`;
  const welGuard = t => `Hello, this is Celebteens. Thank you for letting ${t.fullName} join us. We're so glad to have them and look forward to seeing them again!`;
  function viewAll() {
    let vq = '', vc = 'all';
    const V = getV();
    const list = () => { const w = vq.toLowerCase().split(/\s+/).filter(Boolean);
      return absList().filter(a => (f.show === 'all' || !(a.fu && a.fu.hidden)) && (vc === 'all' || (vc === '__none' ? !V.branches.some(b => b.id === a.t.homeBranchId) : a.t.homeBranchId === vc)) && w.every(x => a.t.fullName.toLowerCase().includes(x))); };
    sheet(`<div class="left"><div class="hd"><h2>All absentees</h2><button class="x" id="va-x" aria-label="Close">✕</button></div>
      <input id="va-q" type="search" placeholder="Search name…" autocomplete="off">
      <select id="va-c"><option value="all">All campuses</option>${V.branches.map(b => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('')}</select>
      <div class="selrow"><span class="muted" id="va-n"></span><button class="chip" id="va-share">Share</button></div><div id="va-list"></div></div>`);
    const draw = () => {
      const l = list(); $('#va-n').textContent = `${l.length} teen${l.length === 1 ? '' : 's'}, longest absence first`;
      $('#va-list').innerHTML = l.map(a => `<div class="vcard" data-t="${esc(a.t.id)}"><div class="vh"><b>${esc(a.t.fullName)}</b><small class="muted">${esc(bName(a.t.homeBranchId))}</small></div>
        <div class="vs">Missed ${a.missed} · Last seen ${esc(sShort(a.last))}${a.fu ? ` · <em class="tag">${esc(STATUS[a.fu.status] || a.fu.status)}</em>` : ''}</div>
        ${contact('Teen', '', a.t.phone, missMsg(a.t))}${contact('Guardian', a.t.guardianName, a.t.guardianPhone, guardMsg(a.t))}</div>`).join('') || '<p class="muted">No match.</p>';
    };
    draw();
    $('#va-x').onclick = closeSheet;
    $('#va-q').oninput = e => { vq = e.target.value; draw(); };
    $('#va-c').onchange = e => { vc = e.target.value; draw(); };
    $('#va-share').onclick = () => { const l = list(); if (l.length) shareText(`📋 Absentees (${l.length})\n` + l.map(absLine).join('\n')); };
    $('#va-list').onclick = e => { if (e.target.closest('a')) return; const c = e.target.closest('.vcard'); if (c) detail(c.dataset.t, 'a', viewAll); };
  }

  /* ---------- one teen: contacts, status or checklist, history ---------- */
  function detail(id, kind, back) {
    const V = getV(), t = V.teens.find(x => x.id === id); if (!t) return;
    const a = kind === 'a' ? absList().find(x => x.t.id === id) : null, b = kind === 'b' ? birthdays().find(x => x.t.id === id) : null, isW = kind === 'w';
    const w = isW ? welcomeOf(id) : null;
    const age = ageOf(t), stat = (k, v) => v ? `<div class="stat"><span class="muted">${k}</span><b>${esc(v)}</b></div>` : '';
    const hist = (V.followups || []).filter(x => x.teenId === id).sort((p, q) => String(q.at).localeCompare(String(p.at))).slice(0, kind === 'l' ? 15 : 4);
    const bdMsg = `Happy birthday ${t.fullName}! 🎂 Everyone at Celebteens is celebrating you today. Have a blessed year ahead!`;
    const bdGuard = `Hello, today is ${t.fullName}'s birthday! 🎂 Everyone at Celebteens is celebrating them. God bless you for raising them well.`;
    const mTeen = b ? bdMsg : isW ? welMsg(t) : missMsg(t), mGuard = b ? bdGuard : isW ? welGuard(t) : guardMsg(t);
    let pick = '';
    sheet(`<div class="left"><div class="hd"><h2>${esc(t.fullName)}</h2><button class="x" id="d-x" aria-label="Close">✕</button></div>
      <p class="muted" style="margin:0 0 6px">${esc([isNaN(age) ? '' : age + ' yrs', t.gender, bName(t.homeBranchId)].filter(Boolean).join(' · '))}</p>
      ${a ? stat('Services missed', a.missed) + stat('Last seen', sShort(a.last)) : ''}${b ? stat('Birthday', dShort(b.d)) + stat('Turns', b.age) : ''}${isW ? stat('First visit', sShort(t.dateAdded)) : ''}
      ${contact('Teen', '', t.phone, mTeen)}${contact('Guardian', t.guardianName, t.guardianPhone, mGuard)}
      ${isW ? `<h3>Welcome checklist</h3>${WSTEPS.map(([k, label]) => `<button class="step" data-step="${k}"><span class="ck ${w[k] ? 'on' : ''}"></span><span>${label}${w[k] ? `<small class="muted">${esc(w[k].by || '')} · ${esc(dShort(new Date(w[k].at)))}</small>` : ''}</span></button>`).join('')}
        <input id="w-owner" placeholder="Who is looking after them? (owner)" value="${esc(w.owner)}"><button class="btn" id="w-save">Save owner</button>` : ''}
      ${a ? `<h3>What happened?</h3><div class="stgrid">${Object.entries(STATUS).map(([k, v]) => `<button class="st" data-s="${k}">${esc(v)}</button>`).join('')}</div>
        <input id="d-note" placeholder="Note (optional)" style="margin-top:10px"><button class="btn primary" id="d-save">Save follow-up</button>` : ''}
      ${hist.length ? `<h3>Follow-up history</h3>${hist.map(x => `<div class="stat"><span>${esc(STATUS[x.status] || x.status)}${x.note ? ' · ' + esc(x.note) : ''}</span><span class="muted">${esc(dShort(new Date(x.at)))}${x.by ? ' · ' + esc(x.by) : ''}</span></div>`).join('')}` : ''}
      ${back ? '<button class="btn ghost" id="d-back">Back</button>' : ''}</div>`);
    $('#d-x').onclick = closeSheet;
    if (back) $('#d-back').onclick = back;
    document.querySelectorAll('.stgrid .st').forEach(s => s.onclick = () => { pick = s.dataset.s; document.querySelectorAll('.stgrid .st').forEach(x => x.classList.toggle('on', x === s)); });
    const save = $('#d-save');
    if (save) save.onclick = () => {
      if (!pick) return toast('Choose what happened first', 'err');
      store.addFollowUp({ teenId: id, status: pick, note: $('#d-note').value.trim() });
      closeSheet(); toast('Follow-up saved');
    };
    document.querySelectorAll('.step').forEach(s => s.onclick = () => { // tick or untick a step, then redraw this window
      const k = s.dataset.step; store.addWelcome({ teenId: id, step: k, value: welcomeOf(id)[k] ? 'undo' : 'done' }); detail(id, kind, back);
    });
    const ws = $('#w-save'); if (ws) ws.onclick = () => { store.addWelcome({ teenId: id, step: 'owner', value: $('#w-owner').value.trim() }); toast('Owner saved'); };
  }

  return {
    show() { if (!built) build(); tab = pickTab(); render(); load(); badge(); },
    onData() { badge(); if (built && !$('#fu').hidden) render(); },
    load, info,
  };
}
