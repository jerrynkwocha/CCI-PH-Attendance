// settings.js — Stage 4: branches, services, team access code, Admin PIN (Admin only). Birthdays now live in the Follow up tab.
const FOOT = '<p class="made">Built with ❤️ by <a href="https://primeflowtechnology.com.ng" target="_blank" rel="noopener">PrimeFlow Technology Limited</a></p>';
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

import { svcBranches } from './store.js';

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
        <div class="sech">Branches</div>${V.branches.length ? `<div class="grp">${V.branches.map(b => `<button class="srow" data-a="b-edit" data-id="${esc(b.id)}">${ic(PIN, 'sky')}<span class="stxt"><b>${esc(b.name)}</b><small>${esc(b.location)}</small></span>${CHV}</button>`).join('')}</div>` : ''}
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
    sheet(`<div class="left"><h2>${b.id ? 'Edit' : 'Add'} branch</h2><input id="b-name" placeholder="Branch name *" value="${esc(b.name || '')}"><input id="b-loc" placeholder="Location" value="${esc(b.location || '')}">
      <button class="btn primary" id="b-save">Save</button><button class="btn ghost" id="b-x">Cancel</button></div>`);
    $('#b-x').onclick = closeSheet;
    $('#b-save').onclick = () => { const name = $('#b-name').value.trim(); if (!name) return toast('Name is required', 'err'); save('saveBranch', { id: b.id, name, location: $('#b-loc').value.trim() }); };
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
