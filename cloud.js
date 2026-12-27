/* Login and storage. Gives app.js the same small document API it already uses, backed by Supabase.
   The key below is the public browser key; row level security lets only signed-in staff read or write. */
(() => {
  const sb = supabase.createClient('https://lcdcanuqhskfblpgiioy.supabase.co', 'sb_publishable_UxTUAGSqI1BTKu6eBZPcRg_VwP5jJZF');
  const T = () => sb.from('records'), $ = s => document.querySelector(s);
  const fail = e => { const code = e?.code === '42501' ? 'invalid_argument' : 'unavailable'; return Object.assign(new Error(e?.message || 'storage'), { code }); };
  const ok = r => { if (r.error) throw fail(r.error); return r.data; };

  /* ---- documents ---- */
  let writes = 0; const subs = [];
  const all = async col => { const out = []; for (let i = 0; ; i += 1000) { const p = ok(await T().select('id,data').eq('col', col).order('id').range(i, i + 999)); out.push(...p); if (p.length < 1000) return out; } };
  async function pull(s, first) {
    const at = writes;
    try { const rows = await all(s.col); if (at !== writes && !first) return; const k = JSON.stringify(rows); if (k !== s.last) { s.last = k; s.fn(rows); } }
    catch (e) { if (first) s.err(e); }
  }
  const refresh = () => { if (!document.hidden && !$('#login').open) subs.forEach(s => pull(s)); };
  const wrote = async p => { writes++; try { ok(await p); } finally { writes++; } };
  const snap = (id, data) => ({ id, exists: data !== undefined, metadata: { fromCache: false }, data: () => data });
  const doc = (col, id) => ({
    get: async () => { const r = ok(await T().select('data').eq('col', col).eq('id', id).maybeSingle()); return snap(id, r?.data); },
    set: data => wrote(T().upsert({ col, id, data, updated_at: new Date().toISOString() })),
    update: async d => { const r = ok(await T().select('data').eq('col', col).eq('id', id).maybeSingle()); if (!r) throw fail({ code: '42501' }); await wrote(T().update({ data: { ...r.data, ...d }, updated_at: new Date().toISOString() }).eq('col', col).eq('id', id)); },
    delete: () => wrote(T().delete().eq('col', col).eq('id', id)),
    onSnapshot: (fn, err) => sub(col, rows => fn(snap(id, rows.find(r => r.id === id)?.data)), err),
  });
  const sub = (col, fn, err) => { const s = { col, fn, err }; subs.push(s); pull(s, true); };
  const db = {
    collection: col => ({ doc: id => doc(col, id), onSnapshot: (fn, err) => sub(col, rows => fn({ empty: !rows.length, metadata: { fromCache: false }, docs: rows.map(r => snap(r.id, r.data)) }), err) }),
    doc: path => doc(...path.split('/')),
  };
  setInterval(refresh, 45000); document.addEventListener('visibilitychange', refresh);

  const downloads = { save: async ({ filename, data }) => {
    const u = URL.createObjectURL(data instanceof Blob ? data : new Blob([data])), a = document.createElement('a');
    a.href = u; a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000);
  } };

  /* ---- login ---- */
  const box = $('#login'), say = m => $('#l-msg').textContent = m || '';
  let open; const ready = new Promise(r => open = r);
  async function enter(user) {
    const { data, error } = await sb.from('staff').select('email').limit(1);
    if (error) { box.open || box.showModal(); return say('Could not reach the billing server. Check your connection and sign in again.'); }
    if (!data.length) { await sb.auth.signOut({ scope: 'local' }); box.open || box.showModal(); return say('This user ID has not been given access to the bills.'); }
    $('#who').textContent = user.email; $('#acct').hidden = false; box.open && box.close(); open(db);
  }
  box.addEventListener('cancel', e => e.preventDefault());
  $('#l-form').addEventListener('submit', async e => {
    e.preventDefault(); const b = $('#l-go'); b.disabled = true; say('Signing in…');
    const { data, error } = await sb.auth.signInWithPassword({ email: $('#l-id').value.trim().toLowerCase(), password: $('#l-pw').value });
    if (error) say(error.code === 'invalid_credentials' ? 'Wrong user ID or password.' : error.code === 'email_not_confirmed' ? 'This user ID is not confirmed yet.' : error.status === 429 ? 'Too many tries. Wait a few minutes.' : 'Could not sign in. Check your connection and try again.');
    else { $('#l-pw').value = ''; say(); await enter(data.user); }
    b.disabled = false;
  });
  $('#out').addEventListener('click', async () => { await sb.auth.signOut({ scope: 'local' }); try { localStorage.removeItem('ut-draft'); } catch {} location.hash = ''; location.reload(); });
  $('#pw').addEventListener('click', () => { $('#p-form').hidden = !$('#p-form').hidden; $('#p-new').focus(); });
  $('#p-form').addEventListener('submit', async e => {
    e.preventDefault(); const v = $('#p-new').value, m = t => $('#p-msg').textContent = t;
    if (v.length < 8) return m('Use at least 8 characters.');
    const { error } = await sb.auth.updateUser({ password: v });
    if (error) return m('Not changed. ' + error.message);
    $('#p-new').value = ''; $('#p-form').hidden = true; m('Password changed.');
  });
  /* ---- backup: import adds what is missing and never replaces a saved record ---- */
  const COLS = ['invoices', 'customers', 'rates', 'settings'], note = t => $('#p-msg').textContent = t;
  $('#bk').addEventListener('click', async () => {
    try {
      const records = []; for (const col of COLS) records.push(...(await all(col)).map(r => ({ col, ...r })));
      const d = new Date(), day = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-');
      await downloads.save({ filename: `unique-tours-backup-${day}.json`, data: new Blob([JSON.stringify({ app: 'unique-tours-billing', records })], { type: 'application/json' }) });
      note(`Backup made: ${records.length} records.`);
    } catch { note('The backup could not be made. Check your connection and try again.'); }
  });
  $('#im').addEventListener('click', () => $('#im-f').click());
  $('#im-f').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    let rows; try { const j = JSON.parse(await f.text()); if (j.app !== 'unique-tours-billing') throw 0; rows = j.records.map(({ col, id, data }) => { if (!COLS.includes(col) || !/^[\w-]+$/.test(id) || !data || typeof data !== 'object') throw 0; return { col, id, data }; }); } catch { return note('That is not a backup file from this app.'); }
    if (!rows.length) return note('That backup file is empty. Choose the file that has your old bills.');
    note('Importing…'); $('#im').disabled = true;
    try {
      let n = 0; writes++;
      for (let i = 0; i < rows.length; i += 200) n += ok(await T().upsert(rows.slice(i, i + 200), { onConflict: 'col,id', ignoreDuplicates: true }).select('id')).length;
      writes++; note(`Imported ${n} records.${n < rows.length ? ` ${rows.length - n} were already here and were left as they are.` : ''}`); refresh();
    } catch { note('The import stopped. Check your connection and import the same file again; nothing will be doubled.'); }
    $('#im').disabled = false;
  });
  sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT' && !$('#acct').hidden) { $('#acct').hidden = true; location.reload(); } });
  sb.auth.getSession().then(({ data }) => data.session ? enter(data.session.user) : box.showModal());

  window.claude = { use: async n => n === 'db' ? ready : n === 'downloads' ? downloads : null };
})();
