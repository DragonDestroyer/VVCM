/* VAULT local queue
 * Holds money actions when the worker returns 429 or times out.
 * Client checks stop a balance from going negative before the server sees the batch.
 */
(function () {
  const QUEUE_KEY = 'vv_queue';
  const CACHE_KEY = 'vv_cache';
  const PAUSE_KEY = 'vv_session_paused';
  const IDLE_MS = 2 * 60 * 1000;
  const NO_RESPONSE_MS = 45 * 1000;

  const CODES = {
    'VAULT-429': 'The worker hit its request limit. The action was stored on this device and will be sent when the limit resets.',
    'VAULT-408': 'The worker did not answer in time. The action was stored on this device.',
    'VAULT-NET': 'The network failed. The action was stored on this device.',
    'VAULT-NEG': 'This action was not applied because it would make the balance negative.',
    'VAULT-DUP': 'This action was already applied, so it was not applied again.',
    'VAULT-PAUSE': 'New money actions are paused because the worker has not answered. Keep this tab open.',
    'VAULT-QUEUE': 'The action is waiting on this device.',
    'VAULT-OK': 'The action was accepted and applied.',
  };

  function read(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key) || '') ?? fallback; }
    catch { return fallback; }
  }
  function write(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) {}
  }

  const state = {
    lastActive: Date.now(),
    warned: false,
    flushing: false,
    inflightSince: 0,
  };

  function queue() { return read(QUEUE_KEY, []); }
  function setQueue(items) { write(QUEUE_KEY, items); paintIcon(); }
  function cache() { return read(CACHE_KEY, {}); }
  function setCache(patch) { write(CACHE_KEY, Object.assign(cache(), patch, { at: Date.now() })); }

  function pending() { return queue().filter((q) => q.status === 'pending' || q.status === 'sending'); }

  function baseBalance() {
    const c = cache();
    const me = c.me || {};
    return Number(me.balance || 0);
  }
  function projectedBalance() {
    const held = pending().reduce((sum, q) => sum + Number(q.debit || 0), 0);
    return Math.round((baseBalance() - held) * 100) / 100;
  }
  function paused() { return localStorage.getItem(PAUSE_KEY) === '1'; }
  function setPaused(on) {
    if (on) localStorage.setItem(PAUSE_KEY, '1');
    else localStorage.removeItem(PAUSE_KEY);
    paintIcon();
  }

  function canDebit(amount) {
    if (paused()) return { ok: false, code: 'VAULT-PAUSE', error: CODES['VAULT-PAUSE'] };
    const n = Number(amount);
    if (!(n > 0)) return { ok: false, error: 'Enter an amount greater than zero.' };
    if (projectedBalance() < n) {
      return {
        ok: false,
        code: 'VAULT-NEG',
        error: 'That would put you below zero once pending payments are counted. Pending: ' + pending().length + '.',
      };
    }
    return { ok: true };
  }

  function enqueue(item) {
    const items = queue();
    const row = Object.assign({
      id: (crypto.randomUUID && crypto.randomUUID()) || String(Date.now()),
      at: Date.now(),
      status: 'pending',
      debit: 0,
    }, item);
    items.push(row);
    setQueue(items);
    return row;
  }

  function paintIcon() {
    const btn = document.getElementById('vv-pending-btn');
    if (!btn) return;
    const n = pending().length;
    btn.classList.toggle('hidden', n === 0 && !paused());
    const badge = btn.querySelector('[data-count]');
    if (badge) badge.textContent = String(n);
    btn.title = n ? (n + ' action' + (n === 1 ? '' : 's') + ' waiting to upload') : 'No pending actions';
  }

  function ping() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = 880;
      g.gain.value = 0.08;
      o.connect(g);
      g.connect(ctx.destination);
      o.start();
      setTimeout(() => { o.stop(); ctx.close(); }, 180);
    } catch (_) {}
  }

  function showWarning() {
    const el = document.getElementById('vv-pending-screen');
    if (!el) return;
    const n = pending().length;
    const body = document.getElementById('vv-pending-copy');
    if (body) {
      body.textContent = n
        ? 'Please keep this tab open until your data is stored. This tab will play a quick ping noise upon upload. ' + n + ' action' + (n === 1 ? '' : 's') + ' waiting.'
        : 'No actions are waiting. You can keep working.';
    }
    el.classList.remove('hidden');
    state.warned = true;
  }
  function hideWarning() {
    const el = document.getElementById('vv-pending-screen');
    if (el) el.classList.add('hidden');
  }

  function injectUi() {
    if (document.getElementById('vv-pending-btn')) return;
    const logo = document.querySelector('header a[title="VAULT"], header img[alt="VAULT"]');
    const anchor = logo && (logo.closest('a') || logo);
    if (anchor && anchor.parentElement) {
      const btn = document.createElement('button');
      btn.id = 'vv-pending-btn';
      btn.type = 'button';
      btn.className = 'hidden ml-2 inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-amber-400/10 px-2 py-1 text-xs text-amber-200';
      btn.innerHTML = '<span>Pending</span><span data-count class="font-mono">0</span>';
      btn.addEventListener('click', showWarning);
      anchor.insertAdjacentElement('afterend', btn);
    }
    if (!document.getElementById('vv-pending-screen')) {
      const screen = document.createElement('div');
      screen.id = 'vv-pending-screen';
      screen.className = 'hidden fixed inset-0 z-[80] bg-black/70 flex items-center justify-center p-4';
      screen.innerHTML = `
        <div class="max-w-md w-full bg-[#0b1220] border border-amber-400/30 rounded-2xl p-6 text-center">
          <h2 class="text-lg font-semibold text-amber-200">Waiting to store</h2>
          <p id="vv-pending-copy" class="text-sm text-white/70 mt-3"></p>
          <div class="flex gap-2 mt-5">
            <button type="button" id="vv-keep-working" class="flex-1 py-2 rounded-xl bg-vv-green-500 text-vv-blue-950 font-semibold text-sm">Keep working</button>
            <button type="button" id="vv-pending-close" class="flex-1 py-2 rounded-xl border border-white/15 text-sm">Close</button>
          </div>
        </div>`;
      document.body.appendChild(screen);
      document.getElementById('vv-keep-working').onclick = () => { hideWarning(); };
      document.getElementById('vv-pending-close').onclick = hideWarning;
    }
    paintIcon();
  }

  async function flush() {
    if (state.flushing) return;
    const items = pending();
    if (!items.length || !window.VV_WORKER) return;
    state.flushing = true;
    state.inflightSince = Date.now();
    try {
      const res = await VV_WORKER.post('/ledger/queue', {
        items: items.map((q) => ({
          id: q.id,
          kind: q.kind,
          path: q.path,
          body: q.body,
          debit: q.debit || 0,
        })),
      });
      state.inflightSince = 0;
      if (res.status === 429 || res.status === 408 || res.status === 0) {
        if (Date.now() - (items[0].at || Date.now()) > NO_RESPONSE_MS) setPaused(true);
        return;
      }
      setPaused(false);
      if (!res.ok || !res.data || !Array.isArray(res.data.results)) return;
      const byId = new Map(res.data.results.map((r) => [r.id, r]));
      const next = queue().map((q) => {
        const r = byId.get(q.id);
        if (!r) return q;
        return Object.assign({}, q, { status: r.valid ? 'done' : 'denied', reason: r.reason || '' });
      });
      setQueue(next.filter((q) => q.status === 'pending' || q.status === 'sending'));
      if (res.data.balance != null) setCache({ me: Object.assign(cache().me || {}, { balance: res.data.balance }) });
      if (res.data.results.some((r) => r.valid)) ping();
    } finally {
      state.flushing = false;
      state.inflightSince = 0;
    }
  }

  async function tryMoney(path, body, meta) {
    const debit = Number(meta && meta.debit || 0);
    if (debit > 0) {
      const gate = canDebit(debit);
      if (!gate.ok) return { ok: false, status: 400, error: gate.error, code: gate.code, data: null, queued: false };
    }
    const res = await VV_WORKER.post(path, body);
    const limited = res.status === 429 || res.status === 408 || res.status === 0;
    if (limited) {
      const row = enqueue(Object.assign({ path, body, kind: (meta && meta.kind) || 'action' }, meta || {}));
      setPaused(false);
      return Object.assign({}, res, {
        ok: false,
        queued: true,
        code: res.status === 429 ? 'VAULT-429' : (res.status === 408 ? 'VAULT-408' : 'VAULT-NET'),
        error: CODES[res.status === 429 ? 'VAULT-429' : (res.status === 408 ? 'VAULT-408' : 'VAULT-NET')],
        queueId: row.id,
      });
    }
    return Object.assign({ queued: false }, res);
  }

  function touch() { state.lastActive = Date.now(); }
  function watch() {
    ['click', 'keydown', 'mousemove', 'scroll', 'touchstart'].forEach((ev) => {
      window.addEventListener(ev, touch, { passive: true });
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && pending().length && (state.warned || document.hidden === false)) {
        if (Date.now() - state.lastActive > 1000) showWarning();
      }
      if (document.visibilityState === 'hidden' && pending().length) state.warned = true;
    });
    setInterval(() => {
      if (pending().length && Date.now() - state.lastActive >= IDLE_MS) showWarning();
      if (state.inflightSince && Date.now() - state.inflightSince >= NO_RESPONSE_MS) setPaused(true);
      flush();
    }, 15000);
  }

  async function preload() {
    if (!window.VV_WORKER || !VV_WORKER.getToken()) return;
    const get = (path) => VV_WORKER.get(path).catch(() => ({ ok: false }));
    const [me, activity, gigs, companies, bank, contracts, citizens] = await Promise.all([
      get('/me'),
      get('/me/activity'),
      get('/me/gigs'),
      get('/companies'),
      get('/bank/accounts'),
      get('/contracts'),
      get('/citizens'),
    ]);
    const gigItems = (gigs.ok && gigs.data && gigs.data.items) ? gigs.data.items.slice(0, 3) : [];
    const overviews = {};
    for (const g of gigItems) {
      const id = g.companyId || g.id;
      if (!id) continue;
      const ov = await get('/companies/' + encodeURIComponent(id));
      if (ov.ok) overviews[id] = ov.data;
    }
    const patch = {
      me: me.ok ? me.data : cache().me,
      activity: activity.ok && activity.data ? activity.data.items || [] : [],
      gigs: (gigs.ok && gigs.data && gigs.data.items) || [],
      companies: (companies.ok && companies.data && companies.data.items) || [],
      bank: bank.ok ? bank.data : null,
      contractsPreview: (contracts.ok && contracts.data) || null,
      citizens: (citizens.ok && citizens.data && citizens.data.items) || [],
      overviews,
    };
    if (me.ok && me.data && (me.data.admin || me.data.isAdmin)) {
      const city = await VV_WORKER.adminGet('/admin/transfers').catch(() => ({ ok: false }));
      if (city.ok) patch.adminReport = city.data;
    }
    setCache(patch);
  }

  window.VV_QUEUE = {
    CODES,
    queue, pending, projectedBalance, canDebit, enqueue, tryMoney, flush, preload,
    cache, setCache, showWarning, hideWarning, paused, setPaused, ping,
  };
  window.VV_CODES = CODES;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { injectUi(); watch(); });
  } else {
    injectUi();
    watch();
  }
})();
