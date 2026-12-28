/* Billing rules and bill layout. No DOM here, so it can be tested in Node. */
const Core = (() => {
  const num = v => { const n = parseFloat(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };
  const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
  const money = n => r2(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const rs = n => 'Rs. ' + r2(n).toFixed(2);

  /* A sum typed the way it is typed in Excel: =1600+4800*2+(300) */
  function calc(src) {
    const s = String(src ?? '').replace(/^\s*=/, '').replace(/[,\s]/g, '');
    if (!s) return 0;
    let i = 0;
    const expr = () => { let v = term(); while (s[i] === '+' || s[i] === '-') v = s[i++] === '+' ? v + term() : v - term(); return v; };
    const term = () => { let v = atom(); while (s[i] === '*' || s[i] === '/') v = s[i++] === '*' ? v * atom() : v / atom(); return v; };
    const atom = () => {
      if (s[i] === '-') { i++; return -atom(); }
      if (s[i] === '(') { i++; const v = expr(); if (s[i++] !== ')') throw 0; return v; }
      const m = /^\d*\.?\d+/.exec(s.slice(i)) || /^\d+\.?/.exec(s.slice(i));
      if (!m) throw 0;
      i += m[0].length; return parseFloat(m[0]);
    };
    try { const v = expr(); return i === s.length && Number.isFinite(v) ? r2(v) : NaN; } catch { return NaN; }
  }

  const ONES = ' One Two Three Four Five Six Seven Eight Nine Ten Eleven Twelve Thirteen Fourteen Fifteen Sixteen Seventeen Eighteen Nineteen'.split(' ');
  const TENS = '  Twenty Thirty Forty Fifty Sixty Seventy Eighty Ninety'.split(' ');
  const two = n => n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : '');
  function whole(n) {
    if (!n) return 'Zero';
    const out = [];
    const cr = Math.floor(n / 1e7), lk = Math.floor(n / 1e5) % 100, th = Math.floor(n / 1e3) % 100, h = Math.floor(n / 100) % 10, t = n % 100;
    if (cr) out.push(whole(cr) + ' Crore');
    if (lk) out.push(two(lk) + ' Lakh');
    if (th) out.push(two(th) + ' Thousand');
    if (h) out.push(ONES[h] + ' Hundred');
    if (t) out.push((out.length ? 'And ' : '') + two(t));
    return out.join(' ');
  }
  function words(n) {
    const p = Math.round(n * 100), r = Math.floor(p / 100), ps = p % 100;
    return whole(r) + (r === 1 ? ' Rupee' : ' Rupees') + (ps ? ' And ' + two(ps) + ' Paise' : '') + ' Only';
  }

  /* Dates are plain yyyy-mm-dd strings, read as local days. */
  const pad = n => String(n).padStart(2, '0');
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const day = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const dmy = s => /^\d{4}-\d\d-\d\d$/.test(s || '') ? `${s.slice(8)}-${s.slice(5, 7)}-${s.slice(2, 4)}` : '';
  const dmyFull = s => dmy(s) && `${s.slice(8)}-${s.slice(5, 7)}-${s.slice(0, 4)}`;
  const daysBetween = (a, b) => a && b ? Math.round((day(b) - day(a)) / 864e5) + 1 : 1;
  const fy = s => { const y = +s.slice(0, 4), a = +s.slice(5, 7) >= 4 ? y : y - 1; return `${pad(a % 100)}-${pad((a + 1) % 100)}`; };

  const split = no => { const m = /^(.*?)(\d+)\s*$/.exec(no || ''); return m ? { stem: m[1], seq: +m[2] } : { stem: no || '', seq: 0 }; };
  function nextNo(bills, prefix, date) {
    const stem = `${prefix}-${fy(date)}-`;
    let top = 0;
    for (const b of bills) { const p = split(b.no); if (p.stem === stem && p.seq > top) top = p.seq; }
    return stem + String(top + 1).padStart(3, '0');
  }
  const sameNo = (a, b) => { const x = split(a), y = split(b); return x.stem.trim().toLowerCase() === y.stem.trim().toLowerCase() && x.seq === y.seq; };

  /* Package blocks. A 5 hrs/50 kms card repeats: 7 hrs is one block plus 2 extra hours,
     8 hrs moves up to two blocks. An 8 hrs/80 kms card is charged once, the rest is extra. */
  function blocks(hrs, r) {
    const bh = num(r.bh); if (!bh) return null;
    if (hrs <= bh) return { n: 1, over: 0 };
    if (!r.rep) return { n: 1, over: hrs - bh };
    const n = Math.floor(hrs / bh + 1e-9), rem = r2(hrs - n * bh);
    return rem > 2 ? { n: n + 1, over: 0 } : { n, over: rem };
  }
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const usage = (h, k) => [h ? plural(h, 'hr') : '', k ? plural(k, 'km') : ''].filter(Boolean).join('/');

  /* One trip -> the lines printed on the bill, the amounts behind them, and what is missing. */
  function trip(t) {
    if (t.kind !== 'other' && !Object.values(t.r || {}).some(v => v && v !== true)) return { L: [], A: [], need: ['rate card'] };
    const r = t.r || {}, h = num(t.h), k = num(t.k), L = [], A = [], need = [];
    const d = dmy(t.d), lead = d ? d + ': ' : '', note = (t.note || '').trim();
    const charge = (txt, a) => { L.push(`${txt} - ${rs(a)}`); A.push(r2(a)); };
    const extraKm = (free) => {
      if (k <= free) return;
      const x = r2(k - free);
      if (!num(r.xk)) return need.push(`extra km rate for ${x} kms`);
      charge(`Extra ${plural(x, 'km')} @ Rs.${num(r.xk).toFixed(2)}`, x * num(r.xk));
    };
    if (t.kind === 'local') {
      const b = blocks(h, r);
      L.push(`${lead}${[usage(h, k), note || 'City use'].filter(Boolean).join(' ')}`);
      if (!b || !num(r.br)) need.push('package rate');
      else {
        const bh = num(r.bh) * b.n, bk = num(r.bk) * b.n;
        charge(`Car hire charges for ${bh} hrs/${bk} kms`, num(r.br) * b.n);
        if (b.over) num(r.xh) ? charge(`Extra ${plural(b.over, 'hr')} @ Rs.${num(r.xh).toFixed(2)}`, b.over * num(r.xh)) : need.push(`extra hour rate for ${plural(b.over, 'hr')}`);
        extraKm(bk);
      }
      if (!h && !k) need.push('hours and kms');
    } else if (t.kind === 'transfer') {
      const u = usage(h, k);
      L.push(`${lead}${note || 'Airport transfer'}${u ? ` (${u})` : ''}`);
      num(r.tr) ? charge('Car hire charges', num(r.tr)) : need.push('transfer rate');
      if (num(r.bk)) extraKm(num(r.bk));
    } else if (t.kind === 'out') {
      const n = Math.max(1, num(t.days) || daysBetween(t.d, t.d2)), free = num(r.ok) * n;
      const to = t.d2 && t.d2 !== t.d ? `${d} to ${dmy(t.d2)}: ` : lead;
      L.push(`${to}${plural(n, 'day')} outstation${k ? `/${k} kms` : ''}${note ? ' - ' + note : ''}`);
      if (!num(r.od)) need.push('outstation day rate');
      else charge(`Car hire charges for ${plural(n, 'day')} outstation${free ? `, ${free} kms` : ''}${n > 1 ? ` @ Rs.${num(r.od).toFixed(2)}` : ''}`, n * num(r.od));
      if (free) extraKm(free);
    } else {
      const q = num(t.q) || 1, a = num(t.a);
      charge(`${lead}${note || 'Charges'}${q !== 1 ? ` ${q} @ Rs.${a.toFixed(2)}` : ''}`, q * a);
      if (!a) need.push('amount');
      if (!note) need.push('description');
    }
    return { L, A, need };
  }

  const cardName = r => r ? [r.vehicle, r.city].filter(Boolean).join(' - ') : '';

  /* Everything the bill prints, worked out from what is in the form. */
  function compute(b) {
    const need = []; let text = b.text || '', sum = b.calc || '';
    if (b.mode === 'trips') {
      const out = [`Guest Name: ${(b.guest || '').trim()}`], amts = []; let car = null;
      (b.trips || []).forEach((t, i) => {
        const x = trip(t), name = t.kind === 'other' ? car : cardName(t.r);
        out.push('');
        if (name && name !== car) { out.push(name, ''); car = name; }
        out.push(...x.L); amts.push(...x.A);
        x.need.forEach(n => need.push(`Trip ${i + 1}: ${n}`));
      });
      const ex = (b.extras || []).filter(e => (e.d || '').trim() || num(e.a));
      if (ex.length) out.push('');
      ex.forEach((e, i) => {
        const q = num(e.q) || 1, a = r2(q * num(e.a));
        out.push(`${(e.d || 'Other charges').trim()}${q !== 1 ? ` ${q} @ Rs.${num(e.a).toFixed(2)}` : ''} - ${rs(a)}`); amts.push(a);
        if (!num(e.a)) need.push(`Extra charge ${i + 1}: amount`);
      });
      text = out.join('\n'); sum = amts.join('+');
      if (!(b.guest || '').trim()) need.push('Guest name');
      if (!(b.trips || []).length && !ex.length) need.push('At least one trip or charge');
    }
    const taxable = calc(sum);
    if (Number.isNaN(taxable)) need.push('Amount: check the sum');
    else if (!taxable) need.push('Amount');
    if (!text.trim()) need.push('Particulars');
    const base = taxable || 0, raw = base * (1 + num(b.gst) / 100);
    return { text, calc: sum, taxable: base, tax: r2(base * num(b.gst) / 100), total: b.round ? Math.round(raw + 1e-9) : r2(raw), need };
  }

  /* Guest + day pairs, used to warn when a trip is already on another bill. Years are ignored
     because they are the part most often mistyped. */
  const DATE = String.raw`\d{1,2}\s*[-./']\s*\d{1,2}\s*[-./ ]\s*\d{2,4}`;
  function tripKeys(text) {
    const names = new Set(), days = new Set();
    const nm = String(text).replace(/\b(Mr|Mrs|Ms|Miss|Dr)\b\.?\s*(?:[A-Z]\.\s*)?([A-Za-z.]+(?: [A-Za-z.]+){0,3})/gi, (_, a, n) => { names.add(n.replace(/\bx\b.*$/i, '').toLowerCase().replace(/[^a-z]/g, '')); return ''; });
    if (!names.size) { const m = /guest\s*(?:name)?\s*:?\s*(.+)/i.exec(nm); if (m) names.add(m[1].toLowerCase().replace(/[^a-z]/g, '')); }
    const md = s => { const p = s.split(/\D+/).filter(Boolean).map(Number); return p[1] >= 1 && p[1] <= 12 && p[0] <= 31 ? [p[0], p[1]] : null; };
    const re = new RegExp(`(${DATE})(?:\\s*(?:to|-|–)\\s*(${DATE}))?`, 'gi');
    for (const m of String(text).matchAll(re)) {
      const a = md(m[1]), z = m[2] && md(m[2]); if (!a) continue;
      const s = new Date(2024, a[1] - 1, a[0]), e = z ? new Date(2024, z[1] - 1, z[0]) : s;
      for (let i = 0, x = new Date(s); x <= e && i < 31; i++, x.setDate(x.getDate() + 1)) days.add(iso(x).slice(5));
      if (e < s) days.add(iso(s).slice(5));
    }
    names.delete('');
    return { names: [...names], days: [...days] };
  }
  function repeats(text, bills, skip) {
    const a = tripKeys(text), hits = [];
    if (!a.names.length || !a.days.length) return hits;
    for (const b of bills) {
      if (b.cancelled || b.no === skip) continue;
      const k = b._k || (b._k = tripKeys(b.text)), n = a.names.find(x => k.names.includes(x)), d = n && a.days.filter(x => k.days.includes(x));
      if (d && d.length) hits.push({ no: b.no, days: d.sort().map(x => x.slice(3) + '-' + x.slice(0, 2)) });
    }
    return hits;
  }

  const guestOf = text => { const l = String(text || '').split('\n').map(s => s.trim()).find(Boolean) || ''; return l.replace(/^guest\s*(name)?\s*:?\s*/i, '').trim(); };
  const gstinOk = g => /^\d{2}[A-Z]{5}\d{4}[A-Z][0-9A-Z]Z[0-9A-Z]$/.test((g || '').trim().toUpperCase());

  /* ---- Layout: the workbook's TAX INVOICE sheet on A4, as drawing steps in mm.
     Both the on-screen bill and the PDF are drawn from the same steps. ---- */
  const PT = 0.352778;
  function runs(line, first) {
    const l = line.replace(/\t/g, ' ');
    if (first || /^\s*guest\b/i.test(l)) return [[l.trim(), 'b']];
    const m = new RegExp(`^\\s*${DATE}(\\s*(to|-|–)\\s*${DATE})?\\s*:?`, 'i').exec(l);
    const st = s => /Rs\.?\s*:?\s*\d|\d\/-/.test(s) ? 'z' : 'n';
    if (!m) return [[l.trim(), st(l)]];
    const rest = l.slice(m[0].length);
    return rest.trim() ? [[m[0].trim() + ' ', 'b'], [rest.trim(), st(rest)]] : [[m[0].trim(), 'b']];
  }
  function wrap(rs_, w, size, meas) {
    const out = []; let cur = [], x = 0;
    const push = (s, st) => { const z = cur[cur.length - 1]; if (z && z[1] === st) z[0] += s; else cur.push([s, st]); };
    for (const [s, st] of rs_) for (const tok of s.match(/\s+|\S+/g) || []) {
      const tw = meas(tok, st, size);
      if (x + tw > w && x > 0 && tok.trim()) { out.push(cur); cur = []; x = 0; }
      if (!tok.trim() && x === 0) continue;
      push(tok, st); x += tw;
    }
    out.push(cur); return out;
  }

  function layout(b, co, meas) {
    const X0 = 12, X1 = 198, XL = 52, XC = 120, XD = 159, TOP = 11, BOT = 286;
    const pages = []; let ops, y;
    const line = (x1, y1, x2, y2) => ops.push({ t: 'l', x1, y1, x2, y2 });
    const text = (x, yy, s, st = 'n', size = 10, al = 'l', c = '#111111') => s !== '' && s != null && ops.push({ t: 't', x, y: yy, s: String(s), st, size, al, c });
    const fit = (s, st, size, w) => { while (size > 6 && meas(s, st, size) > w) size -= .25; return size; };
    const lh = size => size * PT * 1.2;
    const newPage = () => { ops = []; pages.push(ops); y = TOP; };
    const label = (x, yy, h, s) => text(x + 1.3, yy + h / 2 + 1.2, s, 'b', 9.5);
    const value = (x, x2, yy, h, s) => s && text((x + x2) / 2, yy + h / 2 + 1.2, s, 'b', fit(s, 'b', 9.5, x2 - x - 2), 'c');

    /* top block */
    newPage();
    const rf = b.refs || {}, f = { start: y };
    line(X0, y, X1, y);
    text((X0 + X1) / 2, y + 6, (b.heading || 'TAX INVOICE') + (b.cancelled ? '  -  CANCELLED' : ''), 'b', 13, 'c', b.cancelled ? '#b3261e' : '#111111');
    y += 9; line(X0, y, X1, y);
    const coL = [co.name, ...String(co.address || '').split('\n'), co.msme && `MSME : ${co.msme}`, co.gstin && `GSTIN : ${co.gstin}`, co.phone && `PH: ${co.phone}`].filter(Boolean);
    const hh = Math.max(34, coL.length * lh(9.5) + 3), rh = hh / 5;
    ops.push({ t: 'i', x: X0 + 1.5, y: y + (hh - 25) / 2, w: 37, h: 25 });
    coL.forEach((s, i) => text(XL + 1.3, y + 4.2 + i * lh(9.5), s, 'b', fit(s, 'b', 9.5, XC - XL - 2.5), 'l', '#1f3b7d'));
    const hy = y;
    label(XC, hy, rh, 'Invoice No'); label(XD, hy, rh, 'Dated');
    value(XC, XD, hy + rh, rh, b.no); value(XD, X1, hy + rh, rh, dmyFull(b.date));
    label(XC, hy + 2 * rh, rh, 'Delivery note'); value(XD, X1, hy + 2 * rh, rh, rf.dn);
    label(XC, hy + 3 * rh, rh, 'Reference No & Date'); label(XD, hy + 3 * rh, rh, 'Other References');
    value(XC, XD, hy + 4 * rh, rh, rf.ref); value(XD, X1, hy + 4 * rh, rh, rf.oref);
    for (let i = 1; i < 5; i++) line(XC, hy + i * rh, X1, hy + i * rh);
    y += hh; line(X0, y, X1, y); line(XL, hy, XL, y);
    const bill = String(b.billTo || '').split('\n').flatMap(s => s.trim() ? wrap([[s.trim(), 'b']], XC - X0 - 3, 9.5, meas).map(r => r.map(q => q[0]).join('')) : ['']);
    const bh = Math.max(39, (bill.length + 1.6) * lh(9.5) + 4), br = bh / 6, by = y;
    text(X0 + 1.3, by + 4.4, 'Buyer (Bill To)', 'b', 9.5);
    bill.forEach((s, i) => text(X0 + 1.3, by + 4.4 + (i + 1.5) * lh(9.5), s, 'b', 9.5));
    [['Buyers order No', 'Dated', rf.bo, rf.bod], ['Dispatch Doc No', 'Delivery Note Date', rf.dd, rf.dnd], ['Dispatch Through', 'Destination', rf.dt, rf.dest]].forEach(([l1, l2, v1, v2], i) => {
      label(XC, by + 2 * i * br, br, l1); label(XD, by + 2 * i * br, br, l2);
      value(XC, XD, by + (2 * i + 1) * br, br, v1); value(XD, X1, by + (2 * i + 1) * br, br, v2);
    });
    for (let i = 1; i < 6; i++) line(XC, by + i * br, X1, by + i * br);
    y += bh; line(X0, y, X1, y); line(XD, hy, XD, y); line(XC, hy, XC, y);
    const heads = () => {
      text((X0 + XC) / 2, y + 4.6, 'Particulars', 'b', 10, 'c'); text((XC + XD) / 2, y + 4.6, 'SAC', 'b', 10, 'c'); text((XD + X1) / 2, y + 4.6, 'Amount', 'b', 10, 'c');
      f.cols = y; y += 6.6; line(X0, y, X1, y);
    };
    heads();
    text((X0 + XC) / 2, y + 5.4, b.title || 'Tour Package', 'b', 11.5, 'c'); y += 7.6; line(X0, y, XC, y);

    /* totals block */
    const g = num(b.gst), tax = b.split === 'cs' ? [[`CGST ${g / 2}%`, b.tax / 2], [`SGST ${g / 2}%`, b.tax / 2]] : [[g ? `${b.split === 'i' ? 'IGST' : 'GST'} ${g}%` : 'GST', b.tax]];
    const wl = wrap([[words(b.total), 'i']], XC - X0 - 4, 10, meas).map(r => r.map(q => q[0]).join(''));
    const bk = co.qr ? 6.6 : 5.4;   // bank rows are taller when the payment QR sits beside them
    const wh = Math.max(8, wl.length * lh(10) + 3); let sg = 19, FOOT = tax.length * 6.6 + 7 + 5.8 + wh + 5 * bk + sg;

    /* particulars */
    const src = String(b.text || '').replace(/\s+$/, '').split('\n').filter((l, i, a) => l.trim() || (i && a[i - 1].trim()));
    const flow = size => { let seen = false; return src.flatMap(l => { if (!l.trim()) return [{ h: lh(size) * .55, r: [] }]; const w = wrap(runs(l, !seen), XC - X0 - 3, size, meas).map(r => ({ h: lh(size), r })); seen = true; return w; }); };
    const height = a => a.reduce((s, l) => s + l.h, 0) + 4;
    /* a full one-page bill gives up signature space for the QR rather than spill onto page 2 */
    const over = height(flow(8)) - (BOT - FOOT - y); if (co.qr && over > 0 && over <= 6) { sg -= 6; FOOT -= 6; }
    let size = 10.5, rows = flow(size);
    while (size > 8 && height(rows) > BOT - FOOT - y) rows = flow(size -= .5);
    if (height(rows) > BOT - FOOT - y) rows = flow(size = 9);
    const put = (n, bottom) => {
      const h0 = y; let yy = y + 1.2;
      for (const l of rows.splice(0, n)) { yy += l.h; let x = X0 + 1.5; for (const [s, st] of l.r) { text(x, yy, s, st, size); x += meas(s, st, size); } }
      y = bottom; line(X0, y, X1, y);
      return h0;
    };
    const take = room => { let h = 4, n = 0; while (n < rows.length && h + rows[n].h <= room) h += rows[n++].h; return n; };
    const cut = n => { for (let i = n; i > n * .6; i--) if (!rows[i]?.r.length) return i; return n; };
    let h0;
    for (;;) {
      if (height(rows) <= BOT - FOOT - y) { h0 = put(rows.length, BOT - FOOT); break; }
      let n = take(BOT - 7 - y);
      if (n >= rows.length) n = take(BOT - FOOT - y);
      put(Math.max(1, cut(n)), BOT - 6);
      sides(true);
      text((X0 + X1) / 2, BOT - 1.5, `${b.no} continued on page ${pages.length + 1}`, 'i', 9, 'c');
      newPage(); f.start = y; line(X0, y, X1, y);
      text((X0 + X1) / 2, y + 5.6, `${b.heading || 'TAX INVOICE'}  ${b.no}  (page ${pages.length})`, 'b', 11, 'c'); y += 8.4; line(X0, y, X1, y); heads();
      while (rows.length && !rows[0].r.length) rows.shift();
    }
    function sides(open) { line(X0, f.start, X0, y); line(X1, f.start, X1, y); line(XC, f.cols, XC, y); line(XD, f.cols, XD, y); }
    const mid = (h0 + y) / 2;
    text((XC + XD) / 2, mid, b.sac, 'n', 11, 'c'); text((XD + X1) / 2, mid, money(b.taxable), 'n', 11, 'c');

    /* foot */
    for (const [n, a] of tax) { text((X0 + XC) / 2, y + 4.6, n, 'n', 10, 'c'); text((XD + X1) / 2, y + 4.6, money(a), 'n', 10, 'c'); y += 6.6; line(X0, y, X1, y); }
    text(XC - 1.5, y + 4.9, 'Total', 'b', 11, 'r'); text((XD + X1) / 2, y + 4.9, money(b.total), 'b', 11, 'c'); y += 7; line(X0, y, X1, y);
    line(XD, f.cols, XD, y);
    text(X0 + 1.3, y + 4.1, 'Amount Chargeable (in words)', 'b', 9.5); text((XC + X1) / 2, y + 4.1, 'E & O.E', 'b', 9.5, 'c'); y += 5.8; line(X0, y, X1, y);
    wl.forEach((s, i) => text((X0 + XC) / 2, y + (wh - wl.length * lh(10)) / 2 + 3.3 + i * lh(10), s, 'i', 10, 'c'));
    text((XC + X1) / 2, y + wh / 2 + 1.3, 'Company Bank Details', 'b', 10, 'c'); y += wh; line(X0, y, X1, y);
    if (co.qr) {
      ops.push({ t: 'q', x: (X0 + XL) / 2 - 13.25, y: y + 1.7, w: 26.5, h: 26.5 });
      text((X0 + XL) / 2, y + 32, 'Scan & Pay (UPI)', 'b', 8, 'c'); line(XL, y, XL, y + 5 * bk);
    }
    [["A/C Holder's Name", co.holder], ['Bank Name', co.bank], ['A/C No', co.account], ['Bank & IFSC Code', co.ifsc], ['Swift Code', co.swift]].forEach(([l, v], i) => {
      const ty = y + bk / 2 + 1.2;
      text(XC - 1.5, ty, l, 'b', 9.5, 'r'); text((XC + X1) / 2, ty, v, 'n', 9.5, 'c'); y += bk; line(co.qr && i < 4 ? XL : X0, y, X1, y);
    });
    text((X0 + XL) / 2, y + sg / 2 + 1, 'Company PAN', 'b', 10, 'c'); text((XL + XC) / 2, y + sg / 2 + 1, co.pan, 'b', 10, 'c');
    text((XC + X1) / 2, y + 4.3, `For ${co.signFor || co.name}`, 'b', 9.5, 'c'); text((XC + X1) / 2, y + sg - 2, 'Authorised Signatory', 'n', 8.5, 'c');
    line(XL, y, XL, y + sg); y += sg; line(X0, y, X1, y);
    line(X0, f.start, X0, y); line(X1, f.start, X1, y); line(XC, f.cols, XC, y);
    return pages;
  }

  return { num, r2, money, rs, calc, words, iso, day, dmy, dmyFull, fy, split, nextNo, sameNo, blocks, trip, cardName, compute, repeats, tripKeys, guestOf, gstinOk, layout, PT, daysBetween };
})();
if (typeof module !== 'undefined') module.exports = Core;
