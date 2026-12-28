{
const $ = (s, e = document) => e.querySelector(s), main = $('#main');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const { num, money, dmy, iso } = Core, today = () => iso(new Date());
const clone = o => JSON.parse(JSON.stringify(o));
const MON = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');

/* ---- data ---- */
const S = { bills: [], customers: [], rates: [], co: null, ready: false, late: false, dead: '' };
let db = null, downloads = null;
let F = { q: '', cust: '', pay: '', month: '' };   // register filters
let E = null;                                      // bill being written
let ask = '', openForm = '', form = null, payOpen = false;
let forBill = false;                               // adding a customer from the bill being written

let tt; const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 4200); };
const keep = { get: k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
const why = e => ({ quota_exceeded: 'The storage for this app is full.', invalid_argument: 'You may not have permission to change this app’s data.', resource_exhausted: 'Too many changes at once. Wait a moment and try again.' })[e?.code] || 'Could not reach the storage. Check your connection and try again.';
async function write(fn) {
  if (!db) { toast('Storage is not available in this view.'); return false; }
  try { await fn(); return true; } catch (e) {
    if (e?.code === 'unavailable') { await new Promise(r => setTimeout(r, 700 + Math.random() * 600)); try { await fn(); return true; } catch (e2) { e = e2; } }
    toast('Not saved. ' + why(e)); return false;
  }
}
const idOf = no => no.trim().replace(/[^A-Za-z0-9-]+/g, '-');
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'item';
const billAt = id => S.bills.find(b => b.id === id);
const custAt = id => S.customers.find(c => c.id === id);
const byNo = (a, b) => { const x = Core.split(a.no), y = Core.split(b.no); return x.stem === y.stem ? y.seq - x.seq : x.stem < y.stem ? 1 : -1; };

/* ---- drawing the bill ---- */
const cv = document.createElement('canvas').getContext('2d'); if ('fontKerning' in cv) cv.fontKerning = 'none';
const CSSF = { n: '', b: 'bold ', i: 'italic ', z: 'italic bold ' }, memo = new Map();
const meas = (s, st, size) => { const k = st + s; let w = memo.get(k); if (w == null) { cv.font = `${CSSF[st]}100px Caladea, Cambria, Georgia, serif`; w = cv.measureText(s).width / 100; memo.set(k, w); } return w * size * Core.PT; };
const fonts = Promise.all(Object.values(CSSF).map(f => document.fonts.load(f + '20px Caladea').catch(() => 0))).then(() => { memo.clear(); if (S.ready) paint(); });
const printable = b => ({ ...b, ...(({ text, calc, taxable, tax, total }) => ({ text, calc, taxable, tax, total }))(Core.compute(b)) });
function svg(b) {
  const f = n => +n.toFixed(2);
  return Core.layout(b, S.co || {}, meas).map((ops, i, a) => `<svg viewBox="0 0 210 297" role="img" aria-label="${esc(b.no)}, page ${i + 1} of ${a.length}">${ops.map(o =>
    o.t === 'l' ? `<path d="M${f(o.x1)} ${f(o.y1)}L${f(o.x2)} ${f(o.y2)}" stroke="#111" stroke-width=".3" stroke-linecap="square"/>`
    : o.t === 'i' ? `<image href="logo.jpg" x="${f(o.x)}" y="${f(o.y)}" width="${o.w}" height="${o.h}"/>`
    : o.t === 'q' ? `<image href="${esc(S.co.qr)}" x="${f(o.x)}" y="${f(o.y)}" width="${o.w}" height="${o.h}"/>`
    : `<text x="${f(o.x)}" y="${f(o.y)}" font-size="${f(o.size * Core.PT)}" fill="${o.c}"${o.al === 'c' ? ' text-anchor="middle"' : o.al === 'r' ? ' text-anchor="end"' : ''}${'bz'.includes(o.st) ? ' font-weight="700"' : ''}${'iz'.includes(o.st) ? ' font-style="italic"' : ''}>${esc(o.s)}</text>`).join('')}</svg>`).join('');
}
const b64 = async u => { const r = await fetch(u); if (!r.ok) throw new Error(u); const a = new Uint8Array(await r.arrayBuffer()); let s = ''; for (let i = 0; i < a.length; i += 8192) s += String.fromCharCode(...a.subarray(i, i + 8192)); return btoa(s); };
let parts;
async function pdf(b) {
  for (let i = 0; !window.jspdf && i < 50; i++) await new Promise(r => setTimeout(r, 200));
  if (!window.jspdf) throw new Error('lib');
  parts ||= Promise.all(['Caladea-Regular.ttf', 'Caladea-Bold.ttf', 'Caladea-Italic.ttf', 'Caladea-BoldItalic.ttf', 'logo.jpg'].map(b64)).catch(e => { parts = null; throw e; });
  const p = await parts; await fonts;
  const d = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', compress: true }), ST = { n: 'normal', b: 'bold', i: 'italic', z: 'bolditalic' };
  Object.values(ST).forEach((st, i) => { d.addFileToVFS(`c${i}.ttf`, p[i]); d.addFont(`c${i}.ttf`, 'Caladea', st); });
  d.setProperties({ title: b.no, author: S.co.name }); d.setLineWidth(.3); d.setDrawColor('#111111');
  Core.layout(b, S.co, meas).forEach((ops, i) => {
    if (i) d.addPage();
    for (const o of ops) {
      if (o.t === 'l') d.line(o.x1, o.y1, o.x2, o.y2);
      else if (o.t === 'i') d.addImage('data:image/jpeg;base64,' + p[4], 'JPEG', o.x, o.y, o.w, o.h, 'logo');
      else if (o.t === 'q') d.addImage(S.co.qr, 'PNG', o.x, o.y, o.w, o.h, 'qr');
      else { d.setFont('Caladea', ST[o.st]); d.setFontSize(o.size); d.setTextColor(o.c); d.text(o.s, o.x, o.y, { align: { l: 'left', c: 'center', r: 'right' }[o.al] }); }
    }
  });
  return d.output('blob');
}
async function save(filename, data) {
  if (!downloads) return toast('Downloads are not available in this browser.');
  try { await downloads.save({ filename, data }); toast(`${filename} saved`); }
  catch (e) { toast(({ declined: 'Download cancelled.', rate_limited: 'A download is already waiting for you to confirm.', host_unavailable: 'This app cannot save files here. Open it in a browser instead.' })[e?.code] || 'The file could not be saved.'); }
}
async function savePdf(b, btn) {
  btn.disabled = true; const t = btn.textContent; btn.textContent = 'Making PDF…';
  try { const f = await pdf(printable(b)); await save(`${idOf(b.no)} ${Core.guestOf(printable(b).text).replace(/[^\w .-]+/g, ' ').trim().slice(0, 40)}.pdf`.replace(/ +\.pdf/, '.pdf'), f); }
  catch { toast('The PDF could not be made. Check your connection and try again.'); }
  btn.disabled = false; btn.textContent = t;
}

/* ---- bills register ---- */
const payOf = b => b.cancelled ? ['Cancelled', 'void'] : b.paid ? [num(b.paid.amount) + .5 < b.total ? 'Part paid' : 'Paid', 'paid'] : ['Not marked', 'dim'];
function found(noMonth) {
  const q = F.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return S.bills.filter(b => (noMonth || !F.month || b.date.startsWith(F.month)) && (!F.cust || b.cust === F.cust)
    && (!F.pay || (F.pay === 'paid' ? b.paid && !b.cancelled : F.pay === 'open' ? !b.paid && !b.cancelled : b.cancelled))
    && (!q.length || (b._q ||= [b.no, b.custName, b.text, b.total, dmy(b.date)].join(' ').toLowerCase(), q.every(w => b._q.includes(w))))).sort(byNo);
}
const sumOf = a => a.reduce((s, b) => s + (b.cancelled ? 0 : b.total), 0);
const short = n => n >= 1e7 ? (n / 1e7).toFixed(2) + ' Cr' : n >= 1e5 ? (n / 1e5).toFixed(2) + ' L' : Math.round(n).toLocaleString('en-IN');
function listHTML() {
  const L = found();
  const all = found(true), by = {}; all.forEach(b => { const k = b.date.slice(0, 7); by[k] = (by[k] || 0) + (b.cancelled ? 0 : b.total); });
  const ks = Object.keys(by).sort().slice(-12), top = Math.max(1, ...Object.values(by));
  $('#months').innerHTML = ks.map(k => `<button data-do="month" data-v="${k}" aria-pressed="${F.month === k}"><b>${short(by[k])}</b><i style="height:${Math.round(by[k] / top * 62)}%"></i><span>${MON[+k.slice(5) - 1]} ${k.slice(2, 4)}</span></button>`).join('');
  $('#sum').innerHTML = `<b>${L.length}</b> ${L.length === 1 ? 'bill' : 'bills'}, <b>Rs. ${money(sumOf(L))}</b> including GST${F.month || F.q || F.cust || F.pay ? ' <button class="link" data-do="clear">Clear filters</button>' : ''}`;
  const cap = S.cap || 150;
  $('#rows').innerHTML = L.length ? `<div class="row h"><span>Bill no</span><span>Date</span><span>Guest</span><span>Customer</span><span class="amt">Total (Rs.)</span><span>Payment</span></div>` + L.slice(0, cap).map(b => {
    const [p, c] = payOf(b);
    return `<a class="row${b.cancelled ? ' x' : ''}" href="#bill-${esc(b.id)}"><span class="no">${esc(b.no)}</span><span class="dt">${dmy(b.date)}</span><span class="gu">${esc(Core.guestOf(b.text) || '—')}</span><span class="cu">${esc(b.custName)}</span><span class="amt">${money(b.total)}</span><span class="pay ${c}">${p}</span></a>`;
  }).join('') + (L.length > cap ? `<p class="none"><button data-do="more">Show ${Math.min(150, L.length - cap)} more</button></p>` : '')
    : `<p class="none">${S.bills.length ? 'No bills match. Try a shorter search or clear the filters.' : 'No bills yet. Use New bill to make the first one.'}</p>`;
}
function billsView() {
  const used = [...new Map(S.bills.map(b => [b.cust, b.custName])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  main.innerHTML = `<div class="head"><h1>Bills</h1><button data-do="csv">Download register (CSV)</button></div>
  <div class="months" id="months" aria-label="Billed each month"></div>
  <div class="tools"><label>Search<input id="q" type="search" placeholder="Guest, bill no, place or amount" value="${esc(F.q)}"></label>
  <label>Customer<select id="fc"><option value="">All customers</option>${used.map(([i, n]) => `<option value="${esc(i)}"${F.cust === i ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
  <label>Payment<select id="fp">${[['', 'Any'], ['open', 'Not marked'], ['paid', 'Paid'], ['void', 'Cancelled']].map(([v, n]) => `<option value="${v}"${F.pay === v ? ' selected' : ''}>${n}</option>`).join('')}</select></label></div>
  <p class="sum" id="sum"></p><div id="rows"></div>`;
  listHTML();
}
function csv() {
  const q = v => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s) && Number.isNaN(Number(s))) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const rows = [['Bill no', 'Date', 'Customer', 'GSTIN', 'Buyer state code', 'Guest', 'SAC', 'Taxable value', 'GST %', 'GST amount', 'CGST', 'SGST', 'IGST', 'Round off', 'Total', 'Received', 'Received on', 'Status']];
  found().slice().reverse().forEach(b => {
    const g = gstinIn(b.billTo) || custAt(b.cust)?.gstin || '', h = Core.r2(b.tax / 2);
    rows.push([b.no, dmy(b.date), b.custName, g, /^\d\d/.test(g) ? g.slice(0, 2) : '', Core.guestOf(b.text), b.sac, b.taxable, b.gst, b.tax, b.split === 'cs' ? h : '', b.split === 'cs' ? Core.r2(b.tax - h) : '', b.split === 'i' ? b.tax : '', Core.r2(b.total - b.taxable - b.tax), b.total, b.paid?.amount ?? '', dmy(b.paid?.date), payOf(b)[0]]);
  });
  save(`Bill register ${today()}.csv`, '\ufeff' + rows.map(r => r.map(q).join(',')).join('\r\n'));
}
const gstinIn = t => (/\b\d{2}[A-Z0-9]{11,13}\b/.exec(t || '') || [''])[0];

/* ---- one bill ---- */
/* WhatsApp number as wa.me wants it: digits with country code. '' = none given, null = not usable. */
function waNo(v) {
  const raw = String(v ?? '').trim(); if (!raw) return '';
  let d = raw.replace(/\D/g, ''); const intl = /^(\+|00)/.test(raw);
  d = d.replace(/^0+/, '');
  if (!intl && d.length === 10) d = '91' + d;
  return d.length >= 11 && d.length <= 15 ? d : null;
}
function waLink(b) {
  const guest = Core.guestOf(b.text), got = b.paid ? num(b.paid.amount) : 0, due = Core.r2(b.total - got);
  const msg = [`Bill from ${S.co?.name || 'Unique Tours and Travels'}`, '', `Bill no: ${b.no}`, `Date: ${Core.dmyFull(b.date)}`, guest && `Guest: ${guest}`, `Total: Rs. ${money(b.total)}`,
    got && `Received: Rs. ${money(got)}`, got && due >= .5 && `Balance: Rs. ${money(due)}`, '', 'The PDF bill follows this message.'].filter(x => x || x === '').join('\n');
  return `https://wa.me/${waNo(custAt(b.cust)?.phone) || ''}?text=${encodeURIComponent(msg)}`;
}
function billView(id) {
  const b = billAt(id);
  if (!b) { main.innerHTML = `<h1>Bill not found</h1><p class="none">It may have been deleted or renumbered. <a href="#bills">Back to bills</a></p>`; return; }
  const [p, c] = payOf(b), rep = b.cancelled ? [] : Core.repeats(b.text, S.bills, b.no);
  main.innerHTML = `<div class="head"><h1>${esc(b.no)}</h1><div class="acts"><button class="hot" data-do="pdf">Download PDF</button>${b.cancelled ? '' : `<a class="btn" id="wa" href="${esc(waLink(b))}" target="_blank" rel="noopener">WhatsApp</a>`}<button data-do="edit">Edit</button><button data-do="copy">Copy to new bill</button></div></div>
  <div class="two view"><div class="sheet">${svg(b)}</div><div class="side">
  <dl class="facts"><dt>Total</dt><dd class="big">Rs. ${money(b.total)}</dd><dt>Customer</dt><dd>${esc(b.custName)}</dd><dt>Guest</dt><dd>${esc(Core.guestOf(b.text))}</dd><dt>Bill date</dt><dd>${Core.dmyFull(b.date)}</dd><dt>Payment</dt><dd class="${c}">${p}${b.paid ? `: Rs. ${money(num(b.paid.amount))} on ${dmy(b.paid.date)}` : ''}</dd></dl>
  ${b.cancelled ? '' : `<p class="dim" style="font-size:15px">Download the PDF first, then attach it in WhatsApp.${waNo(custAt(b.cust)?.phone) ? '' : ' No WhatsApp number is saved for this customer, so you will pick the contact there.'}</p>`}
  ${rep.length ? `<div class="note">Same guest and day on another bill<ul>${rep.map(r => `<li><a href="#bill-${esc(idOf(r.no))}">${esc(r.no)}</a> (${r.days.join(', ')})</li>`).join('')}</ul></div>` : ''}
  ${b.cancelled ? '' : payOpen ? `<div class="form"><div class="g"><label class="w3" for="pa">Amount received<input id="pa" inputmode="decimal" value="${esc(b.paid?.amount ?? b.total)}"></label><label class="w3" for="pd">Received on<input id="pd" type="date" value="${esc(b.paid?.date || today())}"></label></div><p class="acts" style="margin-top:12px"><button class="hot" data-do="paysave">Save payment</button>${b.paid ? '<button data-do="payclear">Remove payment</button>' : ''}<button class="link" data-do="payno">Close</button></p></div>` : `<p><button data-do="pay">${b.paid ? 'Change payment' : 'Record payment'}</button></p>`}
  <p class="acts" style="margin-top:14px"><button class="link" data-do="void">${b.cancelled ? 'Restore this bill' : ask === 'void' ? 'Yes, cancel this bill' : 'Cancel bill'}</button><button class="link bad" data-do="del">${ask === 'del' ? 'Yes, delete for good' : 'Delete'}</button></p>
  <p class="dim" style="font-size:15px">${ask === 'del' ? 'Deleting leaves a gap in your bill numbers. Cancelling keeps the number on record.' : ask === 'void' ? 'The bill stays in the register marked cancelled and leaves the totals.' : ''}</p></div></div>`;
}

/* ---- writing a bill ---- */
const cardsFor = c => { const n = {}; S.rates.forEach(r => n[r.city] = (n[r.city] || 0) + 1); return S.rates.slice().sort((a, b) => (b.cust === c) - (a.cust === c) || a.cust.localeCompare(b.cust) || n[b.city] - n[a.city] || Core.cardName(b).localeCompare(Core.cardName(a))); };
const snap = r => r ? (({ id, vehicle, city, bh, bk, br, xh, xk, rep, tr, od, ok }) => ({ id, vehicle, city, bh, bk, br, xh, xk, rep, tr, od, ok }))(r) : { vehicle: '', city: '' };
const blankTrip = () => { const l = E?.trips?.at(-1); return { kind: 'local', d: '', d2: '', h: '', k: '', days: '', note: '', q: '', a: '', r: l ? clone(l.r) : snap() }; };
function setCust(id) {
  const c = custAt(id); E.cust = id; if (!c) return;
  Object.assign(E, { custName: c.name, billTo: c.billTo, gst: String(c.gst ?? 5), split: c.split || '' });
  /* A card made for another customer must not stay on this customer's bill. */
  (E.trips || []).forEach(t => { const r = S.rates.find(x => x.id === t.r?.id); if (r?.cust && r.cust !== id) t.r = snap(S.rates.find(x => x.cust === id && x.vehicle === r.vehicle && x.city === r.city)); });
}
function fresh(from) {
  const co = S.co || {}, n = {}; S.bills.forEach(b => n[b.cust] = (n[b.cust] || 0) + 1);
  E = { orig: '', no: '', auto: true, date: today(), heading: 'TAX INVOICE', cust: '', custName: '', billTo: '', title: co.title || 'Tour Package', sac: co.sac || '996601', gst: '5', split: '', round: true, mode: 'trips', guest: '', trips: [], extras: [], text: '', calc: '', refs: {} };
  if (from) { const c = clone(from); for (const k of ['heading', 'cust', 'custName', 'billTo', 'title', 'sac', 'split', 'round', 'mode', 'guest', 'trips', 'extras', 'text', 'calc', 'refs']) if (c[k] != null) E[k] = c[k]; E.gst = String(from.gst); }
  else { setCust(Object.keys(n).filter(custAt).sort((a, b) => n[b] - n[a])[0] || S.customers[0]?.id || ''); E.trips = [blankTrip()]; }
  E.no = Core.nextNo(S.bills, co.prefix || 'INV', E.date); draft();
}
function edit(b) { E = Object.assign({ guest: '', trips: [], extras: [], refs: {} }, clone((({ _q, _k, ...r }) => r)(b)), { orig: b.id, auto: false, gst: String(b.gst) }); draft(); }
const draft = () => keep.set('ut-draft', E);
const touched = () => E && (E.guest || E.text || E.calc || E.trips.some(t => t.h || t.k || t.d || t.note) || E.extras.length);

const inp = (k, label, cls = '', attr = '') => `<label class="${cls}" for="f-${k.replace(/\./g, '-')}">${label}<input id="f-${k.replace(/\./g, '-')}" data-k="${k}" value="${esc(k.split('.').reduce((o, p) => o?.[p], E))}" ${attr}></label>`;
const sel = (k, label, opts, cls = '') => { const v = String(k.split('.').reduce((o, p) => o?.[p], E) ?? ''); return `<label class="${cls}" for="f-${k.replace(/\./g, '-')}">${label}<select id="f-${k.replace(/\./g, '-')}" data-k="${k}">${opts.map(([o, n]) => `<option value="${esc(o)}"${o === v ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>`; };
const NUM = 'inputmode="decimal" autocomplete="off"';
const KINDS = [['local', 'Local use (hrs and kms)'], ['transfer', 'Airport or one-way transfer'], ['out', 'Outstation (days)'], ['other', 'Other charge']];
function tripHTML(t, i) {
  const p = `trips.${i}.`, cards = cardsFor(E.cust), kind = t.kind;
  const who = id => { const c = custAt(id); return c ? c.name.split(/[ ,]/)[0] : 'Any customer'; };
  const opts = [...cards.map(r => [r.id, `${Core.cardName(r)} (${who(r.cust)})`])];
  if (!cards.some(r => r.id === t.r?.id)) opts.unshift([t.r?.id || '', t.r?.vehicle ? Core.cardName(t.r) + ' (saved with this bill)' : 'Choose a rate card']);
  E.trips[i].card = t.r?.id || '';
  const notes = { local: ['Where', 'City use'], transfer: ['Transfer', 'Arrival transfer, airport to hotel'], out: ['Route', 'Chennai - AP Plant - Chennai'], other: ['Description', 'Force Traveller 17+1, full day'] }[kind];
  return `<div class="trip"><div class="top"><h3>Trip ${i + 1}</h3><div><button class="link" data-do="dup" data-i="${i}">Copy</button><button class="link bad" data-do="rm" data-i="${i}">Remove</button></div></div>
  <div class="g">${sel(p + 'kind', 'Type', KINDS, 'w3')}${kind === 'other' ? inp(p + 'd', 'Date', 'w3', 'type="date"') : sel(p + 'card', 'Rate card', opts, 'w3')}
  ${kind === 'other' ? inp(p + 'note', notes[0], 'w6', `placeholder="${notes[1]}"`) + inp(p + 'q', 'Quantity', 'w3', NUM + ' placeholder="1"') + inp(p + 'a', 'Rate (Rs.)', 'w3', NUM)
    : kind === 'out' ? inp(p + 'd', 'From', '', 'type="date"') + inp(p + 'd2', 'To', '', 'type="date"') + inp(p + 'days', 'Days', 'w1', `${NUM} placeholder="${Core.daysBetween(t.d, t.d2)}"`) + inp(p + 'k', 'Total kms', 'w1', NUM)
    : inp(p + 'd', 'Date', 's6', 'type="date"') + inp(p + 'h', 'Hours', '', NUM) + inp(p + 'k', 'Kms', '', NUM)}
  ${kind === 'other' ? '' : inp(p + 'note', notes[0], 'w6', `placeholder="${notes[1]}"`)}</div>
  <div class="res" id="res-${i}"></div>
  ${kind === 'other' ? '' : `<details id="rt-${i}"${t.open ? ' open' : ''}><summary>Change the rates for this trip only</summary><div class="g">${kind === 'local' ? inp(p + 'r.br', `Package rate`, '', NUM) + inp(p + 'r.bh', 'Package hrs', '', NUM) + inp(p + 'r.bk', 'Package kms', '', NUM) + inp(p + 'r.xh', 'Extra hour', 'w3', NUM) + inp(p + 'r.xk', 'Extra km', 'w3', NUM) : kind === 'out' ? inp(p + 'r.od', 'Rate a day', '', NUM) + inp(p + 'r.ok', 'Kms a day', '', NUM) + inp(p + 'r.xk', 'Extra km', '', NUM) : inp(p + 'r.tr', 'Transfer rate', '', NUM) + inp(p + 'r.bk', 'Kms included', '', NUM) + inp(p + 'r.xk', 'Extra km', '', NUM)}</div></details>`}</div>`;
}
const QUICK = ['Parking/toll fees', 'Permit/tax', 'Driver late night allowance', 'Water bottles/tissues', 'Arrival assistance'];
function editView() {
  const pickC = S.customers.slice().sort((a, b) => a.name.localeCompare(b.name)).map(c => [c.id, c.name]);
  if (E.cust && !custAt(E.cust)) pickC.unshift([E.cust, E.custName]); if (!E.cust) pickC.unshift(['', 'Choose a customer']);
  const guests = [...new Set(S.bills.map(b => Core.guestOf(b.text)))].filter(g => g && g.length < 60).sort();
  main.innerHTML = `<div class="head"><h1>${E.orig ? 'Edit ' + esc(E.no) : 'New bill'}</h1><div class="acts">${E.orig ? `<button data-do="stop">Discard changes</button>` : `<button data-do="reset">Start over</button>`}</div></div>
  <div class="two"><form id="ed" autocomplete="off">
  <fieldset><legend>Bill</legend><div class="g">${sel('cust', 'Customer', pickC, 'w4')}<button type="button" class="s6" data-do="newcust" style="align-self:end">New customer</button>${inp('no', 'Bill no', 'w3')}${inp('date', 'Bill date', 'w3', 'type="date"')}</div>
  <details id="d-buyer"><summary>Buyer address, heading and reference numbers</summary><div class="g"><label class="w6" for="f-billTo">Buyer (Bill To)<textarea id="f-billTo" data-k="billTo" rows="6">${esc(E.billTo)}</textarea></label>
  ${sel('heading', 'Heading', [['TAX INVOICE', 'TAX INVOICE'], ['INVOICE', 'INVOICE']], 'w3')}${inp('title', 'Package title', 'w3')}
  ${[['dn', 'Delivery note'], ['ref', 'Reference no and date'], ['oref', 'Other references'], ['bo', 'Buyer’s order no'], ['bod', 'Order dated'], ['dd', 'Dispatch doc no'], ['dnd', 'Delivery note date'], ['dt', 'Dispatch through'], ['dest', 'Destination']].map(([k, n]) => inp('refs.' + k, n, 'w3')).join('')}</div></details></fieldset>
  <fieldset><legend>Particulars</legend>
  <div class="seg"><button type="button" data-do="mode" data-v="trips" aria-pressed="${E.mode === 'trips'}">Build from trips</button><button type="button" data-do="mode" data-v="text" aria-pressed="${E.mode === 'text'}">Type it myself</button></div>
  ${E.mode === 'trips' ? `<div class="g" style="margin-bottom:12px"><label class="w6" for="f-guest">Guest name<input id="f-guest" data-k="guest" list="gs" value="${esc(E.guest)}" placeholder="Mr. / Ms. and full name"></label></div><datalist id="gs">${guests.map(g => `<option value="${esc(g)}">`).join('')}</datalist>
  ${E.trips.map(tripHTML).join('')}<p style="margin-bottom:22px"><button type="button" data-do="add">Add a trip</button></p>
  <h2 style="font-size:17px;margin-bottom:8px">Tolls, permits and extras</h2><div class="chips">${QUICK.map(q => `<button type="button" data-do="ex" data-v="${q}">${q}</button>`).join('')}<button type="button" data-do="ex" data-v="">Other</button></div>
  ${E.extras.map((e, i) => `<div class="ex"><input id="f-extras-${i}-d" data-k="extras.${i}.d" aria-label="Charge" value="${esc(e.d)}" placeholder="Charge"><input id="f-extras-${i}-q" data-k="extras.${i}.q" aria-label="Quantity" ${NUM} value="${esc(e.q)}" placeholder="Qty"><input id="f-extras-${i}-a" data-k="extras.${i}.a" aria-label="Amount in rupees" ${NUM} value="${esc(e.a)}" placeholder="Rs."><button type="button" class="link bad" data-do="exrm" data-i="${i}" aria-label="Remove charge">✕</button></div>`).join('')}`
    : `<div class="g"><label class="w6" for="f-text">What the bill says, line by line<textarea id="f-text" data-k="text" rows="16" placeholder="Guest Name: Mr. …&#10;AC Crysta - Chennai&#10;&#10;04-08-26: 11 hrs/141 kms City use&#10;Car hire charges for 10 hrs/100 kms - Rs. 4600.00">${esc(E.text)}</textarea></label><label class="w6" for="f-calc">Amount before GST: type a figure or a sum, as in Excel<input id="f-calc" data-k="calc" ${NUM.replace('decimal', 'text')} value="${esc(E.calc)}" placeholder="4600+460+943"></label></div>`}</fieldset>
  <fieldset><legend>Tax</legend><div class="g">${sel('gst', 'GST rate', [['5', '5%'], ['18', '18%'], ['12', '12%'], ['0', 'No GST']].concat(['5', '18', '12', '0'].includes(E.gst) ? [] : [[E.gst, E.gst + '%']]))}${sel('split', 'Show as', [['', 'One GST row'], ['cs', 'CGST + SGST'], ['i', 'IGST']])}${inp('sac', 'SAC')}<label class="ck w6" for="f-round"><input type="checkbox" id="f-round" data-k="round"${E.round ? ' checked' : ''}>Round the total to a whole rupee</label></div></fieldset>
  </form><div class="stick"><div id="check"></div><div class="tot" id="tot"></div><p class="acts" style="margin-bottom:16px"><button class="hot" data-do="save">Save bill</button><button data-do="savepdf">Save and download PDF</button></p><div class="sheet" id="prev"></div></div></div>`;
  live();
}
let pvT;
function live() {
  if (!$('#ed')) return;
  const c = Core.compute(E), need = [...c.need];
  if (!E.cust) need.unshift('Customer'); if (!E.no.trim()) need.push('Bill no'); if (!E.date) need.push('Bill date');
  const clash = S.bills.find(b => b.id !== E.orig && Core.sameNo(b.no, E.no));
  if (E.mode === 'trips') E.trips.forEach((t, i) => {
    const el = $('#res-' + i); if (!el) return; const x = Core.trip(t);
    el.innerHTML = x.L.filter(l => / - Rs\. [\d.]+$/.test(l)).map(l => { const j = l.lastIndexOf(' - Rs. '); return `<div><span>${esc(l.slice(0, j))}</span><b>${money(+l.slice(j + 7))}</b></div>`; }).join('') + (x.need.length && (t.h || t.k || t.d || t.note) ? `<div class="err">Still needed: ${esc(x.need.join(', '))}</div>` : '');
  });
  const st = gstinIn(E.billTo).slice(0, 2), home = (S.co?.gstin || '').slice(0, 2), rep = Core.repeats(c.text, S.bills, E.orig ? billAt(E.orig)?.no : '');
  $('#check').innerHTML = (clash ? `<div class="note stop">${esc(clash.no)} is already used. The next free number is ${esc(Core.nextNo(S.bills, S.co?.prefix || 'INV', E.date || today()))}.</div>` : '')
    + (rep.length ? `<div class="note">This guest is already billed for the same day<ul>${rep.map(r => `<li>${esc(r.no)} (${r.days.join(', ')})</li>`).join('')}</ul></div>` : '')
    + (st && home && st !== home && E.split !== 'i' && num(E.gst) ? `<div class="note">The buyer’s GSTIN starts with ${esc(st)}, outside your state (${esc(home)}). Check whether this bill needs IGST.</div>` : '');
  $('#tot').innerHTML = `<dl><dt>Before GST</dt><dd>${money(c.taxable)}</dd><dt>GST ${esc(E.gst)}%</dt><dd>${money(c.tax)}</dd><dt class="big">Total</dt><dd class="big">Rs. ${money(c.total)}</dd></dl><p>${c.taxable ? esc(Core.words(c.total)) : need.length ? 'Still needed: ' + esc(need.join(', ')) : ''}</p>`;
  E.stop = clash ? 'That bill number is already used.' : need.length ? 'Still needed: ' + need.join(', ') : '';
  clearTimeout(pvT); pvT = setTimeout(() => { const p = $('#prev'); if (p && E) p.innerHTML = svg({ ...E, ...c, gst: num(E.gst) }); }, 120);
}
async function saveBill(btn, withPdf) {
  live(); if (E.stop) return toast(E.stop);
  const c = Core.compute(E), old = E.orig && billAt(E.orig), id = idOf(E.no);
  const rec = { no: E.no.trim(), date: E.date, heading: E.heading, cust: E.cust, custName: custAt(E.cust)?.name || E.custName, billTo: E.billTo, title: E.title, sac: E.sac, gst: num(E.gst), split: E.split, round: !!E.round, refs: E.refs || {}, mode: E.mode, text: c.text, calc: c.calc, taxable: c.taxable, tax: c.tax, total: c.total, paid: old?.paid || null, cancelled: !!old?.cancelled, src: old?.src || 'app', saved: new Date().toISOString() };
  if (E.mode === 'trips') Object.assign(rec, { guest: E.guest, trips: E.trips.map(({ open, card, ...t }) => t), extras: E.extras });
  btn.disabled = true;
  let taken = false;
  const ok = await write(async () => {
    const ref = db.collection('invoices').doc(id);
    if (id !== E.orig) { const s = await ref.get(); if (s.exists) { taken = true; return; } }
    await ref.set(clone(rec)); if (E.orig && E.orig !== id) await db.collection('invoices').doc(E.orig).delete();
  });
  btn.disabled = false;
  if (taken) return toast(`${rec.no} was just used by someone else. Pick the next number.`);
  if (!ok) return;
  if (!billAt(id)) S.bills.push({ ...rec, id }); else Object.assign(billAt(id), rec);
  E = null; draft(); toast(`${rec.no} saved`); location.hash = 'bill-' + id; route();
  if (withPdf) { const b = $('[data-do=pdf]'); if (b) savePdf({ ...rec, id }, b); }
}

/* ---- reports: money by month, who has paid, what is pending ---- */
const R = { m: null, c: '', sel: new Set(), d: '' };
const gotOf = b => b.paid ? Math.min(num(b.paid.amount), b.total) : 0;
const dueOf = b => { const d = Core.r2(b.total - gotOf(b)); return d < .5 ? 0 : d; };
const mName = k => `${MON[+k.slice(5) - 1]} ${k.slice(0, 4)}`;
const tally = L => L.reduce((t, b) => ({ n: t.n + 1, billed: t.billed + b.total, net: t.net + num(b.taxable), got: t.got + b.total - dueOf(b), due: t.due + dueOf(b), open: t.open + (dueOf(b) ? 1 : 0) }), { n: 0, billed: 0, net: 0, got: 0, due: 0, open: 0 });
const pending = () => S.bills.filter(b => !b.cancelled && dueOf(b) && (!R.m || b.date.startsWith(R.m)) && (!R.c || b.cust === R.c)).sort((a, b) => a.date.localeCompare(b.date) || a.no.localeCompare(b.no));
function reportsView() {
  const live = S.bills.filter(b => !b.cancelled), by = {};
  live.forEach(b => (by[b.date.slice(0, 7)] ||= []).push(b));
  const ks = Object.keys(by).sort(), now = today().slice(0, 7);
  if (R.m === null) R.m = by[now] ? now : ks.at(-1) || '';
  if (!live.length) { main.innerHTML = '<div class="head"><h1>Reports</h1></div><p class="none">Reports appear here once you have saved a bill.</p>'; return; }
  const L = R.m ? by[R.m] || [] : live, t = tally(L), last = ks.slice(-12), T = Object.fromEntries(ks.map(k => [k, tally(by[k])])), top = Math.max(1, ...last.map(k => T[k].billed));
  const prev = R.m && ks[ks.indexOf(R.m) - 1], box = (l, v, n, c = '') => `<div><span>${l}</span><b class="${c}">₹${money(v)}</b><small>${n}</small></div>`;
  const who = {}; L.forEach(b => (who[b.cust] ||= { id: b.cust, name: custAt(b.cust)?.name || b.custName, L: [] }).L.push(b));
  const W = Object.values(who).map(w => ({ ...w, ...tally(w.L) })).sort((a, b) => b.due - a.due || b.billed - a.billed);
  if (R.c && !who[R.c]) R.c = '';
  main.innerHTML = `<div class="head"><h1>Reports</h1><label class="pick" for="r-m">Period<select id="r-m"><option value="">All months</option>${ks.slice().reverse().map(k => `<option value="${k}"${R.m === k ? ' selected' : ''}>${mName(k)}</option>`).join('')}</select></label></div>
  <div class="kpi">${box('Billed, with GST', t.billed, `${t.n} ${t.n === 1 ? 'bill' : 'bills'}${prev ? `. ${mName(prev)}: Rs. ${money(T[prev].billed)}` : ''}`)}${box('Revenue before GST', t.net, `GST: Rs. ${money(t.billed - t.net)}`)}${box('Received', t.got, `${t.n - t.open} fully paid`, 'paid')}${box('Pending', t.due, `${t.open} ${t.open === 1 ? 'bill' : 'bills'} not fully paid`, t.due ? 'void' : '')}</div>
  <section class="card"><div class="cap"><h2>Billed each month</h2><p class="key"><i class="got"></i>Received <i></i>Pending</p></div>
  <div class="months flat">${last.map(k => { const x = T[k], h = x.billed / top * 62; return `<button data-do="rmonth" data-v="${k}" aria-pressed="${R.m === k}" aria-label="${mName(k)}: billed Rs. ${money(x.billed)}, received Rs. ${money(x.got)}"><b>${short(x.billed)}</b><i style="height:${h.toFixed(1)}%"><u style="height:${(x.got / x.billed * 100 || 0).toFixed(1)}%"></u></i><span>${MON[+k.slice(5) - 1]} ${k.slice(2, 4)}</span></button>`; }).join('')}</div></section>
  <h2 class="grp">Customers, ${R.m ? mName(R.m) : 'all months'}</h2>
  <div>${W.map(w => `<div class="item pay4"><h3>${esc(w.name)}</h3><span><small>Billed</small>${money(w.billed)}</span><span class="${w.got ? 'paid' : 'dim'}"><small>Received</small>${money(w.got)}</span><span class="${w.due ? 'void' : 'paid'}"><small>Pending</small>${w.due ? money(w.due) : 'All paid'}</span>${w.due ? `<button data-do="rcust" data-v="${esc(w.id)}">See pending</button>` : '<span></span>'}</div>`).join('')}</div>
  <div id="r-open"></div>`;
  const g = $('.months.flat'); g.scrollLeft = g.scrollWidth;
  openHTML();
}
function remindLink(L) {
  const co = S.co || {}, show = L.slice(0, 20), sum = L.reduce((t, b) => t + dueOf(b), 0);
  const bank = [co.holder && `Name: ${co.holder}`, co.bank && `Bank: ${co.bank}`, co.account && `A/C no: ${co.account}`, co.ifsc && `Branch and IFSC: ${co.ifsc}`].filter(Boolean);
  const msg = ['Hello,', '', `This is a gentle reminder from ${co.name || 'Unique Tours and Travels'} about the ${L.length === 1 ? 'bill' : `${L.length} bills`} below.`, '',
    ...show.map(b => `${b.no} (${Core.dmyFull(b.date)}): Rs. ${money(dueOf(b))}${b.paid ? ' balance' : ''}`), ...(L.length > show.length ? [`and ${L.length - show.length} more`] : []), '',
    `Total pending: Rs. ${money(sum)}`, ...(bank.length ? ['', 'Payment details', ...bank] : []), '', 'If you have already paid, please share the payment details so we can update our records. Thank you.'].join('\n');
  return `https://wa.me/${waNo(custAt(R.c)?.phone) || ''}?text=${encodeURIComponent(msg)}`;
}
function openHTML() {
  const L = pending(), ids = new Set(L.map(b => b.id)); R.sel.forEach(i => ids.has(i) || R.sel.delete(i));
  const pick = L.filter(b => R.sel.has(b.id)), days = b => Math.max(0, Core.daysBetween(b.date, today()) - 1);
  $('#r-open').innerHTML = `<div class="cap grp"><h2>Pending bills${R.c ? ': ' + esc(custAt(R.c)?.name || '') : ''}</h2>${R.c ? '<button class="link" data-do="rcust" data-v="">Show every customer</button>' : ''}</div>`
    + (L.length ? `<div class="bar"><label class="ck" for="r-all"><input type="checkbox" id="r-all"${pick.length === L.length ? ' checked' : ''}>Select all ${L.length}</label><label class="pick" for="r-d">Received on<input id="r-d" type="date" max="${today()}" value="${esc(R.d || today())}"></label>${R.c ? `<a class="btn" id="r-wa" href="${esc(remindLink(pick.length ? pick : L))}" target="_blank" rel="noopener">Remind on WhatsApp${pick.length ? ` (${pick.length})` : ''}</a>` : ''}<button class="hot" data-do="rpaid"${pick.length ? '' : ' disabled'}>${pick.length ? `Mark ${pick.length} as paid, Rs. ${money(pick.reduce((s, b) => s + dueOf(b), 0))}` : 'Mark as paid'}</button></div>${R.c ? `<p class="dim" style="font-size:15px;margin:0 4px 14px">The reminder lists ${pick.length ? 'the bills you ticked' : 'every bill shown here'}. Mark the paid ones first.${waNo(custAt(R.c)?.phone) ? '' : ' No WhatsApp number is saved for this customer, so you will pick the contact in WhatsApp.'}</p>` : ''}
    <div>${L.map(b => `<div class="due"><input type="checkbox" id="r-${esc(b.id)}" data-sel="${esc(b.id)}" aria-label="Select ${esc(b.no)}"${R.sel.has(b.id) ? ' checked' : ''}><a href="#bill-${esc(b.id)}">${esc(b.no)}</a><span class="gu">${esc(b.custName)}<small>${esc(Core.guestOf(b.text) || '')}</small></span><span class="dt">${dmy(b.date)}<small>${days(b)} ${days(b) === 1 ? 'day' : 'days'} ago</small></span><b>${money(dueOf(b))}${b.paid ? `<small>of ${money(b.total)}</small>` : ''}</b></div>`).join('')}</div>` : '<p class="none">Nothing pending here. Every bill is paid.</p>');
}
async function markPaid(btn) {
  const d = $('#r-d').value, L = pending().filter(b => R.sel.has(b.id)); if (!d || d > today()) return toast('Choose the date the money came in.'); if (!L.length) return;
  btn.disabled = true; let n = 0;
  for (const b of L) { const paid = { amount: b.total, date: d }; if (!await write(() => db.collection('invoices').doc(b.id).update({ paid }))) break; b.paid = paid; R.sel.delete(b.id); n++; }
  reportsView(); if (n === L.length) toast(`${n} ${n === 1 ? 'bill' : 'bills'} marked as paid`);
}

/* ---- customers, rates, company ---- */
const fi = (k, l, cls = '', attr = '') => `<label class="${cls}" for="m-${k}">${l}<input id="m-${k}" data-m="${k}" value="${esc(form[k])}" ${attr}></label>`;
function custForm() {
  return `<div class="form"><div class="g">${fi('name', 'Name', 'w4')}${fi('gstin', 'GSTIN')}${fi('phone', 'WhatsApp number', 'w6', 'type="tel" inputmode="tel" placeholder="10 digits, or + and country code"')}<label class="w6" for="m-billTo">Buyer (Bill To), as printed on the bill<textarea id="m-billTo" data-m="billTo" rows="7">${esc(form.billTo)}</textarea></label>
  <label class="w3" for="m-gst">Usual GST rate<select id="m-gst" data-m="gst">${['5', '18', '12', '0'].map(v => `<option value="${v}"${String(form.gst) === v ? ' selected' : ''}>${v === '0' ? 'No GST' : v + '%'}</option>`).join('')}</select></label>
  <label class="w3" for="m-split">Show GST as<select id="m-split" data-m="split">${[['', 'One GST row'], ['cs', 'CGST + SGST'], ['i', 'IGST']].map(([v, n]) => `<option value="${v}"${form.split === v ? ' selected' : ''}>${n}</option>`).join('')}</select></label></div>${formActs('cust')}</div>`;
}
const formActs = k => `<p class="acts" style="margin-top:14px"><button class="hot" data-do="fsave" data-v="${k}">Save</button><button data-do="fclose">${forBill ? 'Back to the bill' : 'Cancel'}</button>${openForm !== 'new' && k !== 'co' ? `<button class="link bad" data-do="fdel" data-v="${k}">${ask === 'fdel' ? 'Yes, delete' : 'Delete'}</button>` : ''}</p>`;
function customersView() {
  const n = {}; S.bills.forEach(b => { const x = n[b.cust] ||= { c: 0, t: 0 }; if (!b.cancelled) { x.c++; x.t += b.total; } });
  main.innerHTML = `<div class="head"><h1>Customers</h1><button data-do="fopen" data-v="new">Add a customer</button></div>${openForm === 'new' ? custForm() : ''}` + S.customers.slice().sort((a, b) => (n[b.id]?.t || 0) - (n[a.id]?.t || 0)).map(c => openForm === c.id ? custForm() : `<div class="item"><h3>${esc(c.name)}</h3><span class="${c.gstin && !Core.gstinOk(c.gstin) ? 'err' : 'dim'}">${c.gstin ? esc(c.gstin) + (Core.gstinOk(c.gstin) ? '' : '<br>Check this GSTIN') : 'No GSTIN'}</span><span class="amt"><b>Rs. ${money(n[c.id]?.t || 0)}</b><br><button class="link" data-do="tobills" data-v="${esc(c.id)}">${n[c.id]?.c || 0} ${n[c.id]?.c === 1 ? 'bill' : 'bills'}</button></span><button data-do="fopen" data-v="${esc(c.id)}">Edit</button></div>`).join('') + (S.customers.length ? '' : '<p class="none">No customers yet.</p>');
}
function rateForm() {
  return `<div class="form"><div class="g"><label class="w6" for="m-cust">Customer<select id="m-cust" data-m="cust"><option value="">Any customer</option>${S.customers.map(c => `<option value="${esc(c.id)}"${form.cust === c.id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
  ${fi('vehicle', 'Vehicle', 'w3', 'placeholder="AC Crysta"')}${fi('city', 'City', 'w3')}${fi('bh', 'Package hours', '', NUM)}${fi('bk', 'Package kms', '', NUM)}${fi('br', 'Package rate', '', NUM)}${fi('xh', 'Extra hour', '', NUM)}${fi('xk', 'Extra km', '', NUM)}${fi('tr', 'Transfer', '', NUM)}${fi('od', 'Outstation, a day', 'w3', NUM)}${fi('ok', 'Kms included a day', 'w3', NUM)}
  <label class="ck w6" for="m-rep"><input type="checkbox" id="m-rep" data-m="rep"${form.rep ? ' checked' : ''}>Repeat the package for longer days. Up to 2 hours over is billed as extra hours, more moves up to the next package.</label></div>${formActs('rate')}</div>`;
}
function ratesView() {
  const v = n => num(n) ? num(n).toLocaleString('en-IN') : '—', groups = [...new Set(S.rates.map(r => r.cust))].sort((a, b) => S.rates.filter(r => r.cust === b).length - S.rates.filter(r => r.cust === a).length);
  main.innerHTML = `<div class="head"><h1>Rates</h1><button data-do="fopen" data-v="new">Add a rate card</button></div><p class="dim">Changing a card affects new trips only. Saved bills keep the rates they were made with.</p>${openForm === 'new' ? rateForm() : ''}` + groups.map(g => `<h2 class="grp">${esc(custAt(g)?.name || 'Any customer')}</h2>` + S.rates.filter(r => r.cust === g).sort((a, b) => a.city.localeCompare(b.city) || a.vehicle.localeCompare(b.vehicle)).map(r => openForm === r.id ? rateForm() : `<div class="item rate"><h3>${esc(r.vehicle)}<small>${esc(r.city)}</small></h3><span><small>${num(r.bh) ? `${r.bh} hrs/${r.bk} kms` : 'Package'}</small>${v(r.br)}</span><span><small>Extra hour</small>${v(r.xh)}</span><span><small>Extra km</small>${v(r.xk)}</span><span><small>Transfer</small>${v(r.tr)}</span><span><small>Outstation day</small>${v(r.od)}</span><button data-do="fopen" data-v="${esc(r.id)}">Edit</button></div>`).join('')).join('') + (S.rates.length ? '' : '<p class="none">No rate cards yet.</p>');
}
function companyView() {
  if (!form || openForm !== 'co') { form = clone(S.co || {}); openForm = 'co'; }
  main.innerHTML = `<div class="head"><h1>Company</h1></div><p class="dim" style="margin-bottom:14px">These details print on every bill, including older ones when you download them again.</p><div class="form"><div class="g">${fi('name', 'Company name', 'w6')}<label class="w6" for="m-address">Address<textarea id="m-address" data-m="address" rows="4">${esc(form.address)}</textarea></label>${fi('gstin', 'GSTIN')}${fi('pan', 'PAN')}${fi('msme', 'MSME', 's6')}${fi('phone', 'Phone', 'w6')}${fi('holder', 'Account holder', 'w3')}${fi('bank', 'Bank', 'w3')}${fi('account', 'Account no')}${fi('ifsc', 'Branch and IFSC', 's6')}${fi('swift', 'Swift code')}${fi('signFor', 'Sign for', 'w3')}${fi('prefix', 'Bill number starts with', 'w3')}${fi('sac', 'Usual SAC', 'w3')}${fi('title', 'Package title', 'w3')}</div><p class="acts" style="margin-top:14px"><button class="hot" data-do="fsave" data-v="co">Save</button></p></div>`;
}
async function saveForm(kind) {
  const f = clone(form), id = f.id; delete f.id;
  if (kind === 'co') { if (await write(() => db.doc('settings/company').set(f))) { S.co = f; toast('Company details saved'); } return; }
  if (kind === 'cust') { if (!f.name?.trim()) return toast('Give the customer a name.'); if (waNo(f.phone) === null) return toast('Check the WhatsApp number. It needs 10 digits, or + and the country code.'); f.phone = (f.phone || '').trim(); f.gst = num(f.gst); f.gstin = (f.gstin || '').trim().toUpperCase(); }
  else { if (!f.vehicle?.trim()) return toast('Give the vehicle a name.'); for (const k of ['bh', 'bk', 'br', 'xh', 'xk', 'tr', 'od', 'ok']) f[k] = num(f[k]) || null; f.city = f.city || ''; }
  const col = kind === 'cust' ? 'customers' : 'rates', list = S[col];
  let nid = id; if (!nid) { const b = slug(kind === 'cust' ? f.name : `${f.cust || 'any'}-${f.vehicle}-${f.city}`); nid = b; for (let i = 2; list.some(x => x.id === nid); i++) nid = `${b}-${i}`; }
  if (await write(() => db.collection(col).doc(nid).set(f))) { const o = list.find(x => x.id === nid); o ? Object.assign(o, f) : list.push({ ...f, id: nid }); closeForm(); if (forBill && E) { forBill = false; setCust(nid); draft(); location.hash = 'new'; toast(`${f.name.trim()} added to this bill`); } else { route(); toast('Saved'); } }
}
const closeForm = () => { openForm = ''; form = null; ask = ''; };

/* ---- actions ---- */
const patch = async (b, d, msg) => { if (await write(() => db.collection('invoices').doc(b.id).update(d))) { Object.assign(b, d); ask = ''; payOpen = false; toast(msg); route(); } };
const cur = () => billAt(location.hash.slice(6));
const redo = (focus) => { draft(); editView(); if (focus) { const el = $(focus); el?.focus(); } };
const DO = {
  month: v => { F.month = F.month === v ? '' : v; listHTML(); }, clear: () => { F = { q: '', cust: '', pay: '', month: '' }; billsView(); }, more: () => { S.cap = (S.cap || 150) + 150; listHTML(); }, csv,
  tobills: v => { F = { q: '', cust: v, pay: '', month: '' }; location.hash = 'bills'; },
  pdf: (v, b) => savePdf(cur(), b), edit: () => { edit(cur()); location.hash = 'new'; }, copy: () => { fresh(cur()); location.hash = 'new'; toast('Copied. Change the dates and details, then save.'); },
  pay: () => { payOpen = true; route(); $('#pa').select(); }, payno: () => { payOpen = false; route(); }, payclear: () => patch(cur(), { paid: null }, 'Payment removed'),
  paysave: () => { const a = num($('#pa').value), d = $('#pd').value; if (!a || !d) return toast('Enter the amount and the date.'); patch(cur(), { paid: { amount: a, date: d } }, 'Payment saved'); },
  void: () => { const b = cur(); if (!b.cancelled && ask !== 'void') { ask = 'void'; return route(); } patch(b, { cancelled: !b.cancelled }, b.cancelled ? 'Bill restored' : 'Bill cancelled'); },
  del: async () => { if (ask !== 'del') { ask = 'del'; return route(); } const b = cur(); if (await write(() => db.collection('invoices').doc(b.id).delete())) { S.bills = S.bills.filter(x => x !== b); ask = ''; toast(`${b.no} deleted`); location.hash = 'bills'; } },
  mode: v => { if (v === E.mode) return; if (v === 'text') { const c = Core.compute(E); if (c.text.replace(/guest name:/i, '').trim()) { E.text = c.text; E.calc = c.calc; } } else if (!E.trips.length) { E.guest = Core.guestOf(E.text); E.trips = [blankTrip()]; } E.mode = v; redo(); },
  add: () => { E.trips.push(blankTrip()); redo(`#f-trips-${E.trips.length - 1}-kind`); }, dup: (v, b) => { const i = +b.dataset.i; E.trips.splice(i + 1, 0, { ...clone(E.trips[i]), d: '', d2: '' }); redo(`#f-trips-${i + 1}-d`); }, rm: (v, b) => { E.trips.splice(+b.dataset.i, 1); redo(); },
  ex: v => { E.extras.push({ d: v, q: '', a: '' }); redo(`#f-extras-${E.extras.length - 1}-${v ? 'a' : 'd'}`); }, exrm: (v, b) => { E.extras.splice(+b.dataset.i, 1); redo(); },
  reset: () => { fresh(); editView(); }, stop: () => { const o = E.orig; E = null; draft(); location.hash = 'bill-' + o; }, save: (v, b) => saveBill(b), savepdf: (v, b) => saveBill(b, true),
  fopen: v => { ask = ''; const list = location.hash === '#rates' ? S.rates : S.customers; openForm = v; form = v === 'new' ? (list === S.rates ? { cust: '', vehicle: '', city: '', rep: false, ok: 250 } : { name: '', gstin: '', billTo: '', gst: 5, split: '' }) : clone(list.find(x => x.id === v)); route(); $('.form input,.form select')?.focus(); },
  rmonth: v => { R.m = R.m === v ? '' : v; R.c = ''; reportsView(); }, rcust: v => { R.c = v; R.sel.clear(); openHTML(); $('#r-open').scrollIntoView({ block: 'start' }); }, rpaid: (v, b) => markPaid(b),
  newcust: () => { forBill = true; location.hash = 'customers'; },
  fclose: () => { closeForm(); if (forBill) { forBill = false; location.hash = 'new'; } else route(); }, fsave: v => saveForm(v),
  fdel: async v => { if (ask !== 'fdel') { ask = 'fdel'; return route(); } const col = v === 'cust' ? 'customers' : 'rates', id = form.id; if (await write(() => db.collection(col).doc(id).delete())) { S[col] = S[col].filter(x => x.id !== id); closeForm(); route(); toast('Deleted'); } },
};
document.addEventListener('click', e => { const b = e.target.closest('[data-do]'); if (!b) { if (e.target.closest('header .hot') && location.hash === '#new' && E?.orig) { fresh(); route(); } return; } e.preventDefault(); DO[b.dataset.do]?.(b.dataset.v, b); });
document.addEventListener('submit', e => e.preventDefault());
document.addEventListener('toggle', e => { const m = /^rt-(\d+)$/.exec(e.target.id || ''); if (m && E?.trips[m[1]]) E.trips[m[1]].open = e.target.open; }, true);
document.addEventListener('input', e => {
  const t = e.target, v = t.type === 'checkbox' ? t.checked : t.value;
  if (t.id === 'r-m') { R.m = v; R.c = ''; R.sel.clear(); reportsView(); return $('#r-m').focus(); }
  if (t.id === 'r-d') { R.d = v; return; }
  if (t.id === 'r-all' || t.dataset.sel) { if (t.dataset.sel) v ? R.sel.add(t.dataset.sel) : R.sel.delete(t.dataset.sel); else pending().forEach(b => v ? R.sel.add(b.id) : R.sel.delete(b.id)); openHTML(); return document.getElementById(t.id)?.focus(); }
  if (t.id === 'q') { F.q = v; listHTML(); } else if (t.id === 'fc') { F.cust = v; listHTML(); } else if (t.id === 'fp') { F.pay = v; listHTML(); }
  else if (t.dataset.m) form[t.dataset.m] = v;
  else if (t.dataset.k && E) {
    const p = t.dataset.k.split('.'), last = p.pop(), o = p.reduce((x, k) => x[k] ??= {}, E); o[last] = v;
    if (t.dataset.k === 'no') E.auto = false;
    if (t.dataset.k === 'date' && E.auto && v) { E.no = Core.nextNo(S.bills, S.co?.prefix || 'INV', v); $('#f-no').value = E.no; }
    if (t.dataset.k === 'gst' && ['996601', '998555'].includes(E.sac)) { E.sac = v === '18' ? '998555' : S.co?.sac || '996601'; $('#f-sac').value = E.sac; }
    if (last === 'card') { o.r = snap(S.rates.find(r => r.id === v)); return redo('#' + t.id); }
    if (last === 'kind') return redo('#' + t.id);
    if (t.dataset.k === 'cust') { setCust(v); return redo('#f-cust'); }
    if (last === 'd' && p[0] === 'trips' && o.kind === 'out' || last === 'd2') { const d = $(`#f-trips-${p[1]}-days`); if (d) d.placeholder = Core.daysBetween(o.d, o.d2); }
    draft(); live();
  }
});

/* ---- screens ---- */
let was = '';
function route() {
  const h = location.hash.slice(1) || 'bills', top = h.startsWith('bill-') || h === 'new' ? 'bills' : h;
  document.querySelectorAll('nav a').forEach(a => a.hash === '#' + top && h !== 'new' ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  if (h !== was) { if (was) { ask = ''; payOpen = false; closeForm(); } scrollTo(0, 0); was = h; if (forBill && h === 'customers') { openForm = 'new'; form = { name: '', gstin: '', billTo: '', gst: 5, split: '' }; } else forBill = false; }
  if (S.dead) { main.innerHTML = `<h1>Bills can’t be opened here</h1><p class="none">${S.dead}</p>`; return; }
  if (!S.ready) { main.innerHTML = `<p class="wait">${S.late ? 'Still trying to reach your bills. Check your connection; this page will fill in by itself.' : 'Opening your bills…'}</p>`; return; }
  if (h === 'new') { if (!E) { const d = keep.get('ut-draft'); if (d && d.trips) { E = d; if (!d.orig && d.auto) E.no = Core.nextNo(S.bills, S.co?.prefix || 'INV', E.date || today()); if (!touched() && !d.orig) fresh(); } else fresh(); } editView(); }
  else if (h.startsWith('bill-')) billView(h.slice(5));
  else if (h === 'customers') customersView(); else if (h === 'rates') ratesView(); else if (h === 'company') companyView(); else if (h === 'reports') reportsView(); else billsView();
}
/* New data arrived: refresh what is on screen without disturbing anything being typed. */
function paint() {
  const h = location.hash.slice(1) || 'bills';
  if (h === 'new' && $('#ed')) { if (E?.auto && !E.orig) { E.no = Core.nextNo(S.bills, S.co?.prefix || 'INV', E.date || today()); const f = $('#f-no'); if (f && f !== document.activeElement) f.value = E.no; } live(); }
  else if (h === 'bills' && $('#rows')) listHTML();
  else if (openForm || payOpen) return; else route();
}
addEventListener('hashchange', () => { S.cap = 0; route(); });

async function start(d) {
  if (d?.E) E = d.E; if (d?.F) F = d.F; if (d?.form) { form = d.form; openForm = d.openForm; was = location.hash.slice(1) || 'bills'; }
  route();
  const use = n => window.claude?.use ? window.claude.use(n).catch(() => null) : null;
  use('downloads')?.then(x => downloads = x);
  db = await use('db');
  if (!db) { S.dead = 'Sign in again to open your bills.'; return route(); }
  const got = {}, wait = ['bills', 'customers', 'rates', 'co'];
  const late = setTimeout(() => { S.late = true; if (!S.ready) route(); }, 10000);
  const done = k => { got[k] = 1; if (wait.every(x => got[x])) { clearTimeout(late); if (!S.ready) { S.ready = true; route(); } else paint(); } };
  const fail = e => { clearTimeout(late); if (S.ready) toast('Live updates stopped. Reload the page to see changes made elsewhere.'); else { S.dead = why(e); route(); } };
  const list = (col, k) => db.collection(col).onSnapshot(s => { if (s.empty && s.metadata.fromCache) return; S[k] = s.docs.map(x => ({ ...x.data(), id: x.id })).filter(x => k !== 'bills' || x.no && x.date); done(k); }, fail);
  list('invoices', 'bills'); list('customers', 'customers'); list('rates', 'rates');
  db.doc('settings/company').onSnapshot(s => { if (!s.exists && s.metadata.fromCache) return; S.co = s.data() || { prefix: 'INV' }; done('co'); }, fail);
}
const hot = window.claude?.hot;
hot?.snapshot?.(() => ({ E, F, form, openForm }));
hot?.ready ? hot.ready(start) : start(hot?.data ?? {});
}
