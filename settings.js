// settings.js — Stage 4: branches, services, team access code, Admin PIN (Admin only). Birthdays now live in the Follow up tab.
const FOOT = '<p class="made">Built with ❤️ by <a href="https://primeflowtechnology.com.ng" target="_blank" rel="noopener">PrimeFlow Technology Limited</a></p>';
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

import { svcBranches } from './store.js';
import { logoFile, isChristmas } from './season.js';

export function initSettings({ store, getV, esc, toast, sheet, closeSheet, unlock }) {
  const $ = s => document.querySelector(s);
  const isAdmin = () => getV().role === 'admin';
  let last = '', wired = false;
  const bName = id => getV().branches.find(b => b.id === id)?.name || '';

  function draw() {
    const V = getV(), root = $('#set');
    if (!wired) { root.onclick = onClick; wired = true; }
    let h;
    if (!isAdmin()) h = `<h2>Settings</h2><p class="muted">Settings need the Admin PIN.</p><button class="btn" data-a="unlock">Unlock (Admin PIN)</button>`;
    else {
      const ic = (p, c) => `<span class="ib ${c}"><svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg></span>`;
      const KEY = '<path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/>';
      const LOCK = '<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>';
      const PIN = '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>';
      const CLOCK = '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>';
      const CHV = '<svg class="chv" viewBox="0 0 24 24" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>';
      h = `<div class="sech">Security</div><div class="grp">
        <div class="srow col"><div class="srow-h">${ic(KEY, 'rose')}<b>Team access code</b></div><input id="s-code" value="${esc(V.teamCode || '')}" placeholder="Team access code"><button class="btn" data-a="code">Save code</button></div>
        <div class="srow col"><div class="srow-h">${ic(LOCK, 'lav')}<b>Admin PIN</b></div><input id="s-pin" type="password" inputmode="numeric" placeholder="New PIN (4–8 digits)"><button class="btn" data-a="pin">Change PIN</button></div></div>
        <div class="sech">Branches</div>${V.branches.length ? `<div class="grp">${V.branches.map(b => `<button class="srow" data-a="b-edit" data-id="${esc(b.id)}">${ic(PIN, 'sky')}<span class="stxt"><b>${esc(b.name)}</b><small>${esc([b.location, b.selfCode ? 'Door code ' + b.selfCode : ''].filter(Boolean).join(' · '))}</small></span>${CHV}</button>`).join('')}</div>` : ''}
        <button class="btn addbtn" data-a="b-new">+ Add branch</button>
        <div class="sech">Services</div>${V.services.length ? `<div class="grp">${V.services.map(s => `<button class="srow" data-a="s-edit" data-id="${esc(s.id)}">${ic(CLOCK, 'mint')}<span class="stxt"><b>${esc(s.name)}</b><small>${esc([s.day, s.time, svcBranches(s).map(bName).join(', ')].filter(Boolean).join(' · '))}</small></span>${CHV}</button>`).join('')}</div>` : ''}
        <button class="btn addbtn" data-a="s-new">+ Add service</button>`;
    }
    h += FOOT;
    if (h !== last) { root.innerHTML = h; last = h; }
  }

  async function onClick(e) {
    const el = e.target.closest('button'); if (!el) return;
    const a = el.dataset.a, V = getV();
    if (a === 'unlock') unlock();
    else if (a === 'code') secret({ teamCode: $('#s-code').value.trim() }, (v) => store.login(v.teamCode, store.auth.pin, store.auth.usher), 'Team code updated');
    else if (a === 'pin') secret({ newPin: $('#s-pin').value.trim() }, (v) => store.login(store.auth.code, v.newPin, store.auth.usher), 'Admin PIN changed');
    else if (a === 'b-new') branchForm();
    else if (a === 'b-edit') branchForm(V.branches.find(b => b.id === el.dataset.id));
    else if (a === 's-new') svcForm();
    else if (a === 's-edit') svcForm(V.services.find(s => s.id === el.dataset.id));
  }
  async function secret(body, relogin, msg) {
    try { await store.read('setSecrets', body); await relogin(body); toast(msg); } catch (e) { toast(e.message, 'err'); }
  }
  async function save(action, item) {
    try { await store.admin(action, { item }); closeSheet(); toast('Saved'); } catch (e) { toast(e.message, 'err'); }
  }
  function branchForm(b = {}) {
    const st = { lat: b.lat || '', lng: b.lng || '', geo: b.geo === 'no' ? 'no' : 'yes' };
    const TZS = ['Africa/Lagos', 'Africa/Accra', 'Africa/Nairobi', 'Africa/Johannesburg', 'Europe/London', 'Europe/Paris', 'America/New_York', 'America/Chicago', 'America/Los_Angeles', 'UTC'];
    sheet(`<div class="left"><h2>${b.id ? 'Edit' : 'Add'} branch</h2><input id="b-name" placeholder="Branch name *" value="${esc(b.name || '')}"><input id="b-loc" placeholder="Location" value="${esc(b.location || '')}">
      <h3>Self check-in</h3><p class="muted" style="margin:0 0 6px">The door code is printed on the poster. It tells the self check-in page which campus this is.</p>
      <input id="b-code" inputmode="numeric" maxlength="4" placeholder="4-digit door code" value="${esc(b.selfCode || '')}"><button class="btn" id="b-newcode">Make a new random code</button>
      <input id="b-tz" list="b-tzs" placeholder="Time zone (for the 30 min before / 2 hours after window)" value="${esc(b.tz || 'Africa/Lagos')}"><datalist id="b-tzs">${TZS.map(z => `<option value="${z}">`).join('')}</datalist>
      <div class="seg2" id="b-geo"><button data-g="yes" class="${st.geo === 'yes' ? 'on' : ''}">Location check on</button><button data-g="no" class="${st.geo === 'no' ? 'on' : ''}">Off</button></div>
      <div class="stat"><span class="muted">Campus spot</span><b id="b-spot">${st.lat && st.lng ? 'Saved ✓' : 'Not saved yet'}</b></div>
      <button class="btn" id="b-here">Use where I am now as the campus spot</button>
      ${b.id ? '<button class="btn" id="b-poster">Self check-in poster (print)</button>' : ''}
      <button class="btn primary" id="b-save">Save</button><button class="btn ghost" id="b-x">Cancel</button></div>`);
    $('#b-x').onclick = closeSheet;
    $('#b-newcode').onclick = () => { $('#b-code').value = String(1000 + Math.floor(Math.random() * 9000)); };
    document.querySelectorAll('#b-geo button').forEach(x => x.onclick = () => { st.geo = x.dataset.g; document.querySelectorAll('#b-geo button').forEach(y => y.classList.toggle('on', y === x)); });
    $('#b-here').onclick = () => {
      if (!navigator.geolocation) return toast('This phone cannot share its location.', 'err');
      navigator.geolocation.getCurrentPosition(p => { st.lat = p.coords.latitude.toFixed(6); st.lng = p.coords.longitude.toFixed(6); $('#b-spot').textContent = 'Saved ✓ (tap Save)'; },
        () => toast('Could not get the location. Allow location for this site and stand at the venue.', 'err'), { enableHighAccuracy: true, timeout: 12000 });
    };
    const ps = $('#b-poster'); if (ps) ps.onclick = () => poster({ ...b, selfCode: $('#b-code').value.trim() || b.selfCode });
    $('#b-save').onclick = () => {
      const name = $('#b-name').value.trim(); if (!name) return toast('Name is required', 'err');
      save('saveBranch', { id: b.id, name, location: $('#b-loc').value.trim(), selfCode: $('#b-code').value.trim(), tz: $('#b-tz').value.trim() || 'Africa/Lagos', geo: st.geo, lat: st.lat, lng: st.lng });
    };
  }
  function poster(b) { // opens a printable page: logo, QR code to the self check-in page, the door code and the steps
    if (!/^\d{4}$/.test(b.selfCode || '')) return toast('Save a 4-digit door code first.', 'err');
    if (typeof qrcode === 'undefined') return toast('The QR code tool did not load. Reload the app and try again.', 'err');
    const url = location.origin + '/self.html', q = qrcode(0, 'M'); q.addData(url); q.make();
    const svc = getV().services.filter(s => { const l = svcBranches(s); return !l.length || l.includes(b.id); });
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Self check-in · ${esc(b.name)}</title><style>
      body{font-family:Inter,system-ui,sans-serif;margin:0;text-align:center;color:#1c1917}.p{max-width:680px;margin:0 auto;padding:36px 28px}
      img.l{width:110px;height:110px;border-radius:${isChristmas() ? 0 : '50%'}}h1{font-size:42px;margin:14px 0 4px}h2{font-size:26px;margin:0 0 18px;color:#78716c;font-weight:600}
      .q{display:inline-block;padding:18px;border:6px solid #1c1917;border-radius:28px;margin:10px 0}.q svg{width:300px;height:300px;display:block}
      .c{font-size:20px;margin-top:10px}.c b{display:block;font-size:88px;letter-spacing:14px;padding-left:14px;color:#ad3229}
      ol{text-align:left;display:inline-block;font-size:19px;line-height:1.7}.s{color:#78716c;margin-top:12px;font-size:15px}
      </style></head><body><div class="p"><img class="l" src="${location.origin}/${logoFile()}" alt=""><h1>Self check-in</h1><h2>${esc(b.name)}</h2>
      <div class="q">${q.createSvgTag({ cellSize: 6, margin: 0, scalable: true })}</div><div class="c">Door code<b>${esc(b.selfCode)}</b></div>
      <ol><li>Scan the QR code, or open ${esc(url.replace('https://', ''))}</li><li>Enter the door code above</li><li>Choose your service and find your name</li><li>Show your pickup code to your guardian</li></ol>
      <div class="s">Opens 30 minutes before each service${svc.length ? ': ' + svc.map(s => esc(s.name) + ' ' + esc(s.day || '') + ' ' + esc(s.time || '')).join(' · ') : ''}. Check-out is always with an usher.</div></div></body></html>`;
    const w = window.open('', '_blank'); if (!w) return toast('Allow pop-ups to print the poster.', 'err');
    w.document.write(html); w.document.close(); setTimeout(() => { try { w.print(); } catch {} }, 600);
  }
  function svcForm(s = {}) {
    sheet(`<div class="left"><h2>${s.id ? 'Edit' : 'Add'} service</h2><input id="v-name" placeholder="Service name *" value="${esc(s.name || '')}">
      <select id="v-day">${DAYS.map(d => `<option${d === s.day ? ' selected' : ''}>${d}</option>`).join('')}</select>
      <input id="v-time" type="time" value="${esc(s.time || '09:00')}">
      <p class="muted" style="margin:2px 0 8px">Held at (tap to select; none selected = all branches)</p>
      <div class="seg2" id="v-br">${getV().branches.map(b => `<button data-b="${esc(b.id)}" class="${svcBranches(s).includes(b.id) ? 'on' : ''}">${esc(b.name)}</button>`).join('')}</div>
      <button class="btn primary" id="v-save">Save</button><button class="btn ghost" id="v-x">Cancel</button></div>`);
    $('#v-x').onclick = closeSheet;
    document.querySelectorAll('#v-br button').forEach(b => b.onclick = () => b.classList.toggle('on'));
    $('#v-save').onclick = () => {
      const name = $('#v-name').value.trim(); if (!name) return toast('Name is required', 'err');
      save('saveService', { id: s.id, name, day: $('#v-day').value, time: $('#v-time').value, branchId: [...document.querySelectorAll('#v-br button.on')].map(b => b.dataset.b).join(';') });
    };
  }

  return { show: draw, onData() { if (!$('#set').hidden) draw(); } };
}
