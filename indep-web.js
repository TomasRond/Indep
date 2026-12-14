// Indep web 1.4.0 — generado por scripts/build-web.mjs. No editar a mano.
(function () {
  const __INDEP_VERSION__ = "1.4.0";
  const definitions = {
    "src/web/runtime.js": function (module, exports, require) {
// Runtime web/PWA de Indep: implementa la misma API window.indep del escritorio, con IndexedDB como "datos.json".
// Usa el mismo núcleo (src/core/servicio.js) y la misma lógica de negocio que la app de escritorio.
const { createService } = require('../core/servicio');
const { initialState, validateState, upgradeState } = require('../main/data');
const { fetchCoto, openFoodFacts, TTL } = require('../core/coto-core');
const { SCOPE, content, same, driveClient, syncOnce } = require('../core/sync');

const VERSION = typeof __INDEP_VERSION__ === 'string' ? __INDEP_VERSION__ : 'web';
const encode = state => JSON.stringify(state);

// —— IndexedDB mínimo (clave → valor) ——
const db = (() => {
  let opening = null;
  const open = () => opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('indep', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('kv');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const run = (mode, action) => open().then(handle => new Promise((resolve, reject) => {
    const tx = handle.transaction('kv', mode);
    const request = action(tx.objectStore('kv'));
    tx.oncomplete = () => resolve(request?.result);
    tx.onerror = () => reject(tx.error);
  }));
  return {
    get: key => run('readonly', store => store.get(key)),
    set: (key, value) => run('readwrite', store => store.put(value, key)),
    del: key => run('readwrite', store => store.delete(key)),
    keys: () => run('readonly', store => store.getAllKeys())
  };
})();

// —— Almacenamiento con la misma interfaz que Store (escritorio) ——
class WebStore {
  constructor() {
    this.state = null;
    this.needsRecovery = false;
    this.queue = Promise.resolve();
  }

  static async open() {
    const store = new WebStore();
    const saved = await db.get('datos');
    try {
      if (saved) {
        const previous = JSON.parse(saved);
        const next = upgradeState(previous);
        if (previous.schemaVersion !== next.schemaVersion) await db.set('datos.backup', saved);
        store.state = next;
        if (encode(next) !== saved) await db.set('datos', encode(next));
      } else {
        store.state = initialState();
        await db.set('datos', encode(store.state));
      }
    } catch {
      store.needsRecovery = true;
    }
    return store;
  }

  snapshot() {
    return this.state ? structuredClone(this.state) : null;
  }

  change(mutate) {
    const work = this.queue.then(async () => {
      if (this.needsRecovery) throw new Error('Recuperá primero los datos de Indep.');
      const draft = this.snapshot();
      mutate(draft);
      validateState(draft);
      if (encode(draft) === encode(this.state)) return;
      draft.updatedAt = new Date().toISOString();
      await db.set('datos', encode(draft));
      this.state = draft;
      listeners.forEach(listener => listener());
    });
    this.queue = work.catch(() => {});
    return work;
  }

  // Copias automáticas rotativas (10) dentro del navegador.
  async backup() {
    if (!this.state) return;
    const list = (await db.get('backups')) ?? [];
    const body = encode(this.state);
    if (list[0] && list[0].body === body) return;
    list.unshift({ savedAt: new Date().toISOString(), body });
    await db.set('backups', list.slice(0, 10));
  }

  async restore(candidate) {
    await this.backup();
    const next = upgradeState(candidate);
    await db.set('datos', encode(next));
    this.state = next;
    this.needsRecovery = false;
    listeners.forEach(listener => listener());
  }
}

const listeners = new Set();

// —— Utilidades del navegador ——
function download(name, text) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 4000);
}

function pickFile(accept) {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null), { once: true });
    input.addEventListener('cancel', () => resolve(null), { once: true });
    input.click();
  });
}

async function sha256(buffer) {
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());

// —— Sincronización con Google Drive (Google Identity Services, token en el navegador) ——
function createWebSync(store, onPulled) {
  const status = { connected: false, phase: 'idle', lastSyncedAt: null, error: null, dirty: false, needsChoice: false };
  let token = null;
  let tokenClient = null;
  let running = null;
  let timer = null;
  const notify = new Set();
  const emit = () => notify.forEach(callback => callback());
  const clientId = () => store.snapshot()?.settings.plataforma?.googleClientId ?? null;

  function loadGis() {
    if (window.google?.accounts?.oauth2) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.onload = resolve;
      script.onerror = () => reject(new Error('No se pudo cargar el inicio de sesión de Google. Revisá la conexión.'));
      document.head.append(script);
    });
  }

  async function requestToken(prompt) {
    const id = clientId();
    if (!id) throw new Error('Primero guardá el Client ID de Google en Ajustes.');
    await loadGis();
    return new Promise((resolve, reject) => {
      tokenClient = window.google.accounts.oauth2.initTokenClient({
        client_id: id, scope: SCOPE,
        callback: response => {
          if (response.error) reject(new Error(response.error === 'access_denied' ? 'Cancelaste el permiso en Google.' : 'Google no devolvió la autorización.'));
          else {
            token = { value: response.access_token, expiresAt: Date.now() + Number(response.expires_in) * 1000 };
            sessionStorage.setItem('indep-google-token', JSON.stringify(token));
            resolve(token.value);
          }
        },
        error_callback: error => reject(new Error(error?.type === 'popup_closed' ? 'Se cerró la ventana de Google.' : 'No se pudo abrir la ventana de Google.'))
      });
      tokenClient.requestAccessToken({ prompt });
    });
  }

  async function accessToken(interactive = false) {
    if (token?.expiresAt > Date.now() + 60000) return token.value;
    if (!interactive) throw Object.assign(new Error('La sesión de Google venció. Tocá ↻ para renovarla.'), { code: 'auth' });
    return requestToken('');
  }

  async function init() {
    const meta = await db.get('sync-meta');
    status.connected = Boolean(meta?.connected);
    status.lastSyncedAt = meta?.syncedAt ?? null;
    try {
      token = JSON.parse(sessionStorage.getItem('indep-google-token') ?? 'null');
    } catch {
      token = null;
    }
    const base = await db.get('sync-base');
    status.dirty = Boolean(base) && !same(content(JSON.parse(base)), content(store.snapshot()));
    if (status.connected && token) schedule(3000);
  }

  async function connect() {
    await requestToken('consent');
    status.connected = true;
    await db.set('sync-meta', { connected: true, syncedAt: status.lastSyncedAt });
    return syncNow(null, true);
  }

  async function disconnect() {
    if (token?.value && window.google?.accounts?.oauth2) window.google.accounts.oauth2.revoke(token.value, () => {});
    token = null;
    sessionStorage.removeItem('indep-google-token');
    await db.del('sync-base');
    await db.set('sync-meta', { connected: false, syncedAt: null });
    Object.assign(status, { connected: false, phase: 'idle', error: null, needsChoice: false });
    emit();
    return snapshot();
  }

  async function syncNow(choice = null, interactive = false) {
    if (!status.connected) return snapshot();
    if (!navigator.onLine) {
      status.phase = 'offline';
      emit();
      return snapshot();
    }
    if (running) return running;
    running = (async () => {
      status.phase = 'syncing';
      emit();
      try {
        const access = await accessToken(interactive);
        const drive = driveClient(fetch.bind(window), () => access);
        const baseText = await db.get('sync-base');
        const result = await syncOnce({ drive, local: store.snapshot(), base: baseText ? JSON.parse(baseText) : null, validate: upgradeState, choice });
        if (result.action === 'needs-choice') {
          Object.assign(status, { needsChoice: true, phase: 'idle' });
          return snapshot();
        }
        if (result.action === 'pulled') {
          await store.backup();
          await store.change(draft => {
            for (const key of Object.keys(draft)) delete draft[key];
            Object.assign(draft, structuredClone(result.state));
          });
          onPulled();
        }
        await db.set('sync-base', encode(result.base));
        const syncedAt = new Date().toISOString();
        await db.set('sync-meta', { connected: true, syncedAt });
        Object.assign(status, { phase: 'idle', lastSyncedAt: syncedAt, error: null, dirty: false, needsChoice: false });
        return snapshot(result.action === 'pulled');
      } catch (error) {
        const offline = !navigator.onLine || /Failed to fetch|NetworkError/i.test(String(error?.message));
        Object.assign(status, { phase: offline ? 'offline' : error.code === 'auth' ? 'auth' : 'error', error: offline ? null : error.message });
        return snapshot();
      } finally {
        running = null;
        emit();
      }
    })();
    return running;
  }

  function schedule(delay = 8000) {
    if (!status.connected) return;
    clearTimeout(timer);
    timer = setTimeout(() => { void syncNow(); }, delay);
  }

  function markChanged() {
    if (!status.connected) return;
    status.dirty = true;
    emit();
    schedule();
  }

  function snapshot(changed = false) {
    return { ...status, clientId: clientId(), changed };
  }

  window.addEventListener('online', () => schedule(1500));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') schedule(1500); });
  setInterval(() => { if (status.connected && token) void syncNow(); }, 5 * 60 * 1000);
  return { init, connect, disconnect, syncNow, markChanged, status: snapshot, subscribe: callback => { notify.add(callback); return () => notify.delete(callback); } };
}

// —— Arranque ——
const ready = (async () => {
  const store = await WebStore.open();
  const service = createService({
    store, fetcher: (url, options) => fetch(url, options),
    context: () => ({ version: VERSION, dataPath: 'Este navegador (IndexedDB)', platform: 'web', startupProblem: null })
  });
  const sync = createWebSync(store, () => window.dispatchEvent(new Event('indep:sync-pulled')));
  await sync.init();
  // Copia automática al minuto de abrir y cada 15 minutos.
  setTimeout(() => store.backup().catch(() => {}), 60000);
  setInterval(() => store.backup().catch(() => {}), 15 * 60000);
  return { store, service, sync };
})();

const call = name => async payload => {
  const { service, sync } = await ready;
  const result = await service.handlers[name](payload);
  if (!['state', 'refresh-mep'].includes(name)) sync.markChanged();
  return result;
};

async function cotoSearch(term) {
  const query = typeof term === 'string' ? term.trim().replace(/\s+/g, ' ') : '';
  if (query.length < 2 || query.length > 80) throw new Error('Escribí entre 2 y 80 caracteres para buscar en Coto.');
  const { store } = await ready;
  const key = 'coto:' + query.toLowerCase();
  const cached = await db.get(key);
  if (cached && Date.now() - cached.savedAt < TTL) return { ...cached, source: 'cache' };
  try {
    const proxyUrl = store.snapshot()?.settings.plataforma?.cotoProxyUrl ?? null;
    const { items } = await fetchCoto(query, (url, options) => fetch(url, options), { proxyUrl, allowDirect: false });
    const fresh = { query, items, savedAt: Date.now() };
    await db.set(key, fresh);
    return { ...fresh, source: 'live' };
  } catch (error) {
    if (cached) return { ...cached, source: 'stale' };
    throw error;
  }
}

window.indep = {
  platform: 'web',
  state: call('state'),
  finance: call('finance'),
  applyAgenda: call('agenda'),
  applyPantry: call('pantry'),
  applyShopping: call('shopping'),
  applyGoals: call('goals'),
  refreshMep: call('refresh-mep'),
  setMep: call('set-mep'),
  setWalletQuote: call('set-wallet-quote'),
  saveDiscount: call('save-discount'),
  deleteDiscount: call('delete-discount'),
  setVisual: call('set-visual'),
  saveVisualDefaults: call('save-visual-defaults'),
  setPlatform: call('set-platform'),
  cotoSearch,
  offLookup: ean => openFoodFacts(ean, (url, options) => {
    // El navegador no permite cambiar el User-Agent: se manda el resto de los encabezados.
    const { headers = {}, ...rest } = options ?? {};
    const { 'User-Agent': _agent, ...others } = headers;
    void _agent;
    return fetch(url, { ...rest, headers: others });
  }),
  copyText: async text => {
    await navigator.clipboard.writeText(String(text));
    return true;
  },
  openLink: async link => {
    const url = new URL(String(link));
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Solo se abren links http o https.');
    window.open(url.href, '_blank', 'noopener');
    return true;
  },
  textureInfo: async asset => {
    if (asset) {
      const blob = await db.get('textura:' + asset);
      if (blob) return { url: URL.createObjectURL(blob), missing: false };
    }
    return { url: 'textura-piedra.jpg', missing: Boolean(asset) };
  },
  pickTexture: async () => {
    const file = await pickFile('image/jpeg,image/png,image/webp');
    if (!file) return null;
    const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[file.type];
    if (!ext) throw new Error('Elegí una imagen JPG, PNG o WebP válida.');
    const asset = (await sha256(await file.arrayBuffer())) + '.' + ext;
    await db.set('textura:' + asset, file);
    return { asset, name: file.name.slice(0, 255) };
  },
  exportBackup: async () => {
    const { store } = await ready;
    download('Indep-respaldo-' + today() + '.json', JSON.stringify(store.snapshot(), null, 2) + '\n');
    return true;
  },
  backupNow: async () => {
    const { store } = await ready;
    const name = 'Indep-respaldo-' + today() + '.json';
    download(name, JSON.stringify(store.snapshot(), null, 2) + '\n');
    return { file: name, folder: 'Descargas' };
  },
  showBackup: async () => false,
  listBackups: async () => ((await db.get('backups')) ?? []).map((row, index) => {
    const state = JSON.parse(row.body);
    return { id: 'copia-' + index, source: 'automatico', updatedAt: state.updatedAt, movements: state.movements.length,
      products: state.products?.length ?? 0, wallets: state.wallets.length };
  }),
  restoreBackup: async id => {
    const { store, service } = await ready;
    const row = ((await db.get('backups')) ?? [])[Number(String(id).replace('copia-', ''))];
    if (!row) throw new Error('Esa copia ya no está disponible.');
    if (!window.confirm('¿Restaurar esta copia? Antes se guarda una copia de los datos actuales.')) return { changed: false };
    await store.restore(JSON.parse(row.body));
    return { changed: true, view: await service.syncAgenda() };
  },
  importBackup: async () => {
    const file = await pickFile('application/json,.json');
    if (!file) return { changed: false };
    const { store, service } = await ready;
    const candidate = upgradeState(JSON.parse(await file.text()));
    if (!window.confirm('¿Restaurar el respaldo ' + file.name + '? Antes se guarda una copia de los datos actuales.')) return { changed: false };
    await store.restore(candidate);
    return { changed: true, view: await service.syncAgenda() };
  },
  recover: async () => {
    const { store, service } = await ready;
    const row = ((await db.get('backups')) ?? [])[0];
    if (!row) throw new Error('No hay una copia automática. Podés importar un respaldo JSON.');
    await store.restore(JSON.parse(row.body));
    return { changed: true, view: await service.syncAgenda() };
  },
  changelog: () => fetch('CHANGELOG.md').then(response => response.text()),
  syncStatus: async () => (await ready).sync.status(),
  syncConnect: async () => (await ready).sync.connect(),
  syncNow: async () => (await ready).sync.syncNow(null, true),
  syncChoice: async choice => (await ready).sync.syncNow(choice, true),
  syncDisconnect: async () => (await ready).sync.disconnect(),
  onSyncChange: callback => {
    let off = () => {};
    ready.then(({ sync }) => { off = sync.subscribe(callback); });
    const pulled = () => callback();
    window.addEventListener('indep:sync-pulled', pulled);
    return () => { off(); window.removeEventListener('indep:sync-pulled', pulled); };
  }
};

// Service worker: la app abre al instante y funciona sin conexión (súper sin señal).
if ('serviceWorker' in navigator && location.protocol === 'https:' || location.hostname === 'localhost') {
  window.addEventListener('load', () => navigator.serviceWorker?.register('service-worker.js').catch(() => {}));
}

    },
    "src/core/servicio.js": function (module, exports, require) {
// Núcleo compartido de Indep: la misma lógica corre en el escritorio (Electron) y en la web/PWA.
// La plataforma solo aporta el almacenamiento (store), la red (fetcher) y algunos datos de contexto.
const { applyFinance, balances, consolidated, arcEquivalent, parseDecimal, today, validRate } = require('../domain/finanzas');
const { applyAgenda, agendaView, expensesView, autoSettle } = require('../domain/agenda');
const { applyPantry, pantryView } = require('../domain/despensa');
const { setWalletQuote, walletQuote } = require('../domain/cotizaciones');
const { saveDiscount, deleteDiscount } = require('../domain/descuentos');
const { monthProjection } = require('../domain/proyeccion');
const { shoppingView, applyShopping } = require('../domain/compras');
const { goalsView, applyGoals } = require('../domain/objetivos');
const { editMovement, deleteMovement } = require('../domain/edicion');
const { refreshAll, effectiveMep } = require('../main/mep');
const { saveVisualPreferences, saveVisualDefaults, savePlatformSettings } = require('../main/preferences');

function createService({ store, fetcher, context = () => ({}), isClosing = () => false }) {
  let mepStatus = 'cache';
  let inFlightQuote = null;

  function view() {
    const state = store.snapshot();
    const common = { date: today(), ...context() };
    if (!state) return { ...common, recovery: Boolean(store.needsRecovery) };
    const quote = effectiveMep(state.settings.mep, mepStatus);
    const amounts = balances(state);
    // Cada cuenta en dólares se valúa con la cotización que eligió el usuario (MEP por defecto).
    const arcQuote = walletQuote(state, 'arc', quote);
    const total = consolidated(state, arcQuote.buyRate4);
    const agenda = agendaView(state, common.date, quote);
    const projection = monthProjection(state, common.date, { consolidatedMinor: total, rate4: arcQuote.buyRate4, agenda });
    const pantry = pantryView(state, common.date);
    const blue = state.settings.cotizaciones?.cache?.blue ?? null;
    return {
      ...common, recovery: false, state, quote, balances: amounts, walletQuotes: { arc: arcQuote },
      consolidated: total, arcEquivalent: arcEquivalent(amounts.arc, arcQuote.buyRate4),
      projection, discounts: state.settings.descuentos ?? [],
      agenda, expenses: expensesView(state, common.date), pantry,
      shopping: shoppingView(state, common.date, pantry),
      goals: goalsView(state, common.date, {
        rate4: arcQuote.buyRate4, blueRate4: blue?.sellRate4 ?? null, agenda,
        foodMinor: pantry.projection.month.costConsumedArsMinor, savedMinor: total, availableMinor: projection.projectedMinor
      }),
      blueQuote: blue
    };
  }

  async function syncAgenda() {
    if (store.snapshot()) {
      const date = today();
      // Suscripciones y cobros con fecha se descuentan / acreditan solos el día que corresponde.
      await store.change(draft => autoSettle(draft, date, effectiveMep(draft.settings.mep)));
    }
    return view();
  }

  async function updateMep() {
    if (!store.snapshot()) return view();
    if (inFlightQuote) return await inFlightQuote;
    inFlightQuote = (async () => {
      let quote;
      try {
        quote = await refreshAll(fetcher);
      } catch {
        mepStatus = 'cache';
        return view();
      }
      if (isClosing()) return view();
      await store.change(draft => {
        // Todas las casas quedan en caché local para usarlas sin internet.
        draft.settings.cotizaciones = { cache: { ...(draft.settings.cotizaciones?.cache ?? {}), ...quote.cache }, fetchedAt: quote.fetchedAt };
        const previous = draft.settings.mep.cache;
        const mep = quote.mep;
        if (mep && (!previous || (mep.sourceUpdatedAt >= previous.sourceUpdatedAt &&
          (mep.sourceUpdatedAt !== previous.sourceUpdatedAt || mep.buyRate4 !== previous.buyRate4 ||
            mep.sellRate4 !== previous.sellRate4)))) draft.settings.mep.cache = mep;
      });
      mepStatus = quote.mep && store.snapshot().settings.mep.cache?.sourceUpdatedAt === quote.mep.sourceUpdatedAt ? 'live' : 'cache';
      return view();
    })();
    try {
      return await inFlightQuote;
    } finally {
      inFlightQuote = null;
    }
  }

  function finance(command) {
    const note = typeof command.note === 'string' ? command.note.trim() || null : null;
    if (command.kind === 'transfer') {
      return {
        kind: command.kind, date: command.date, note,
        fromWalletId: command.fromWalletId, toWalletId: command.toWalletId,
        debitMinor: parseDecimal(command.debit, 2), creditMinor: parseDecimal(command.credit, 2)
      };
    }
    return {
      kind: command.kind, date: command.kind === 'adjustment' ? today() : command.date, note,
      walletId: command.walletId, categoryId: command.categoryId, amountMinor: parseDecimal(command.amount, 2),
      recurring: command.recurring === true, discountRuleId: typeof command.discountRuleId === 'string' && command.discountRuleId ? command.discountRuleId : null
    };
  }

  const arcRate = draft => walletQuote(draft, 'arc', effectiveMep(draft.settings.mep)).buyRate4;

  // Operaciones comunes a escritorio y web (mismo nombre que los canales indep:*).
  const handlers = {
    state: syncAgenda,
    agenda: async command => {
      await store.change(draft => {
        const date = today();
        const quote = effectiveMep(draft.settings.mep);
        applyAgenda(draft, command, { date, quote });
        autoSettle(draft, date, quote);
      });
      return view();
    },
    pantry: async command => {
      await store.change(draft => applyPantry(draft, command, { date: today(), quote: effectiveMep(draft.settings.mep) }));
      return view();
    },
    finance: async command => {
      if (command?.kind === 'delete') {
        await store.change(draft => deleteMovement(draft, { id: command.id }));
        return view();
      }
      const editing = typeof command?.id === 'string' && command.id.length > 0;
      const operation = finance(editing && command.kind !== 'transfer' && !command.categoryId ? { ...command, categoryId: null } : command);
      await store.change(draft => {
        if (editing) editMovement(draft, { ...operation, id: command.id }, today(), arcRate(draft));
        else applyFinance(draft, operation, today(), arcRate(draft));
      });
      return view();
    },
    'set-wallet-quote': async command => {
      const rate4 = command?.source === 'manual' ? parseDecimal(command.rate, 4) : null;
      await store.change(draft => setWalletQuote(draft, { walletId: command?.walletId, source: command?.source, rate4 }));
      return ['cripto', 'blue', 'oficial'].includes(command?.source) ? await updateMep() : view();
    },
    'save-discount': async command => {
      const capMinor = typeof command?.cap === 'string' && command.cap.trim() ? parseDecimal(command.cap, 2) : null;
      await store.change(draft => saveDiscount(draft, { ...command, capMinor }));
      return view();
    },
    'delete-discount': async command => {
      await store.change(draft => deleteDiscount(draft, command));
      return view();
    },
    shopping: async command => {
      await store.change(draft => {
        const date = today();
        const current = command?.kind === 'finish' ? shoppingView(draft, date, pantryView(draft, date)) : null;
        applyShopping(draft, command, { date, rate4: arcRate(draft), view: current });
      });
      return view();
    },
    goals: async command => {
      await store.change(draft => applyGoals(draft, command, { date: today(), rate4: arcRate(draft) }));
      return view();
    },
    'refresh-mep': updateMep,
    'set-visual': patch => store.change(draft => saveVisualPreferences(draft, patch)),
    'save-visual-defaults': values => store.change(draft => saveVisualDefaults(draft, values)),
    // Ajustes de plataforma que viajan con los datos: Client ID de Google y URL del puente de Coto.
    'set-platform': async patch => {
      await store.change(draft => savePlatformSettings(draft, patch));
      return view();
    },
    'set-mep': async input => {
      if (!['manual', 'auto'].includes(input.mode)) throw new Error('Elegí el modo de cotización.');
      const rate = input.mode === 'manual' ? parseDecimal(input.rate, 4) : null;
      if (input.mode === 'manual' && !validRate(rate)) throw new Error('Ingresá una cotización mayor a cero.');
      await store.change(draft => {
        draft.settings.mep.mode = input.mode;
        if (input.mode === 'manual') {
          draft.settings.mep.manualRate4 = rate;
          draft.settings.mep.manualUpdatedAt = new Date().toISOString();
        }
      });
      return view();
    }
  };

  return { view, syncAgenda, updateMep, handlers, resetQuoteStatus: () => { mepStatus = 'cache'; } };
}

module.exports = { createService };

    },
    "src/domain/finanzas.js": function (module, exports, require) {
const { randomUUID } = require('node:crypto');
const { discountFor, validMovementDiscount } = require('./descuentos');

const wallets = [
  { id: 'brubank', name: 'Brubank', currency: 'ARS' },
  { id: 'arc', name: 'ARC', currency: 'USD' }
];

const categories = [
  ['alimentacion', 'Alimentación', 'expense'], ['hogar', 'Hogar', 'expense'],
  ['transporte', 'Transporte', 'expense'], ['salud', 'Salud', 'expense'],
  ['servicios', 'Servicios', 'expense'], ['ocio', 'Ocio', 'expense'],
  ['otro-gasto', 'Otros gastos', 'expense'], ['trabajo', 'Trabajo', 'income'],
  ['reintegros', 'Reintegros', 'income'], ['otro-ingreso', 'Otros ingresos', 'income']
].map(([id, name, scope]) => ({ id, name, scope, archived: false }));

const timezone = 'America/Argentina/Buenos_Aires';
const calendar = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, dateStyle: 'short' });

function today(date = new Date()) {
  const parts = Object.fromEntries(calendar.formatToParts(date).map(part => [part.type, part.value]));
  return [parts.year, parts.month, parts.day].join('-');
}

function initialState() {
  return {
    schemaVersion: 1, updatedAt: new Date().toISOString(),
    settings: { timezone, mep: { mode: 'auto', manualRate4: null, manualUpdatedAt: null, cache: null } },
    wallets: structuredClone(wallets), categories: structuredClone(categories),
    movements: [], transfers: []
  };
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function validDate(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(date);
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === date;
}

function validTime(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
}

const validMoney = value => Number.isSafeInteger(value);
const positiveMoney = value => validMoney(value) && value > 0;
const validRate = value => positiveMoney(value) && value <= 10000000000000;
const walletId = value => wallets.some(wallet => wallet.id === value);
// Las notas admiten formato simple (**negrita**, *cursiva*, __subrayado__, viñetas y ☐/☑), por eso el máximo es mayor.
const NOTE_MAX = 2000;
const validNote = value => value === null || (typeof value === 'string' && value.length <= NOTE_MAX);

function parseDecimal(value, places) {
  const input = typeof value === 'string' ? value.trim() : '';
  const pattern = input.includes(',')
    ? /^(-?)(\d{1,3}(?:\.\d{3})+|\d+),(\d+)$/
    : /^(-?)(\d+)(?:\.(\d+))?$/;
  const match = (/^-?\d{1,3}(?:\.\d{3})+$/.test(input))
    ? /^(-?)([\d.]+)$/.exec(input)
    : pattern.exec(input);
  assert(match && (match[3]?.length ?? 0) <= places && input.length <= 32, 'Ingresá un importe válido.');
  const factor = 10n ** BigInt(places);
  const magnitude = BigInt(match[2].replaceAll('.', '')) * factor + BigInt((match[3] ?? '').padEnd(places, '0') || '0');
  const amount = Number(match[1] ? -magnitude : magnitude);
  assert(validMoney(amount), 'El importe supera el máximo permitido.');
  return amount;
}

function balances(state) {
  const result = { brubank: 0n, arc: 0n };
  for (const row of state.movements) {
    result[row.walletId] += BigInt(row.amountMinor) * (row.type === 'expense' ? -1n : 1n);
  }
  for (const row of state.transfers) {
    result[row.fromWalletId] -= BigInt(row.debitMinor);
    result[row.toWalletId] += BigInt(row.creditMinor);
  }
  const totals = { brubank: Number(result.brubank), arc: Number(result.arc) };
  assert(Object.values(totals).every(validMoney), 'El saldo supera el máximo permitido.');
  return totals;
}

function pesosFromUsd(usdMinor, rate4) {
  if (usdMinor === 0) return 0n;
  if (!validRate(rate4)) return null;
  const scaled = BigInt(usdMinor) * BigInt(rate4);
  return (scaled + (scaled < 0 ? -5000n : 5000n)) / 10000n;
}

function arcEquivalent(usdMinor, rate4) {
  const pesos = pesosFromUsd(usdMinor, rate4);
  return pesos !== null && validMoney(Number(pesos)) ? Number(pesos) : null;
}

function consolidated(state, rate4) {
  const { brubank, arc } = balances(state);
  const converted = pesosFromUsd(arc, rate4);
  if (converted === null) return null;
  const pesos = Number(BigInt(brubank) + converted);
  return validMoney(pesos) ? pesos : null;
}

function applyFinance(state, command, currentDate = today(), recordedRate4 = null) {
  const { kind, date, note = null } = command;
  assert(validDate(date) && date <= currentDate, 'Ingresá una fecha válida hasta hoy.');
  assert(validNote(note), 'La nota admite hasta 2.000 caracteres.');
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  if (kind === 'transfer') {
    const { fromWalletId, toWalletId, debitMinor, creditMinor } = command;
    assert(walletId(fromWalletId) && walletId(toWalletId) && fromWalletId !== toWalletId, 'Elegí dos billeteras diferentes.');
    assert(positiveMoney(debitMinor) && positiveMoney(creditMinor), 'Ingresá los dos importes mayores a cero.');
    state.transfers.push({ id, fromWalletId, toWalletId, debitMinor, creditMinor, date, note, createdAt });
    return;
  }
  assert(['income', 'expense', 'adjustment'].includes(kind) && walletId(command.walletId), 'Elegí el tipo de movimiento y la billetera.');
  const selectedWallet = command.walletId;
  if (kind === 'adjustment') {
    assert(date === currentDate && validMoney(command.amountMinor), 'Ingresá el saldo real de hoy.');
    const amount = command.amountMinor - balances(state)[selectedWallet];
    assert(validMoney(amount), 'El ajuste supera el máximo permitido.');
    if (amount !== 0) state.movements.push({
      id, type: kind, walletId: selectedWallet, amountMinor: amount, categoryId: null, date, note,
      recordedRate4: null, sourceType: 'balance', sourceId: null, createdAt
    });
    return;
  }
  const categoryId = command.categoryId;
  assert(state.categories.some(category => category.id === categoryId && category.scope === kind && !category.archived),
    'Elegí una categoría para el movimiento.');
  assert(positiveMoney(command.amountMinor), 'Ingresá un importe mayor a cero.');
  let amountMinor = command.amountMinor;
  let discount;
  if (kind === 'expense' && command.discountRuleId) {
    const { rule, savedMinor } = discountFor(state, command.discountRuleId, selectedWallet, date, amountMinor);
    discount = { ruleId: rule.id, merchant: rule.merchant, percent: rule.percent, savedMinor, fullMinor: amountMinor };
    amountMinor -= savedMinor;
  }
  state.movements.push({
    id, type: kind, walletId: selectedWallet, amountMinor, categoryId, date, note,
    recordedRate4: selectedWallet === 'arc' ? recordedRate4 : null, sourceType: 'manual', sourceId: null, createdAt,
    ...(command.recurring === true ? { recurring: true } : {}),
    ...(discount ? { discount } : {})
  });
}

function validateState(state) {
  assert(validTime(state.updatedAt) && Array.isArray(state.wallets) && Array.isArray(state.categories) &&
    Array.isArray(state.movements) && Array.isArray(state.transfers), 'El formato de datos de Indep está incompleto.');
  assert(state.wallets.length === wallets.length && wallets.every(reference =>
    state.wallets.some(wallet => wallet?.id === reference.id && wallet.currency === reference.currency && wallet.name === reference.name)),
  'Las billeteras del respaldo son inválidas.');
  const mep = state.settings?.mep;
  assert(state.settings?.timezone === timezone && mep && ['auto', 'manual'].includes(mep.mode) &&
    ((mep.manualRate4 === null && mep.manualUpdatedAt === null && mep.mode === 'auto') ||
      (validRate(mep.manualRate4) && validTime(mep.manualUpdatedAt))) &&
    (mep.cache === null || (validRate(mep.cache?.buyRate4) && validRate(mep.cache?.sellRate4) &&
      validTime(mep.cache?.sourceUpdatedAt) && validTime(mep.cache?.fetchedAt))), 'La cotización guardada es inválida.');
  const categoryLookup = new Map();
  for (const row of state.categories) {
    assert(typeof row?.id === 'string' && row.id.length > 0 && !categoryLookup.has(row.id) &&
      typeof row.name === 'string' && row.name.trim().length > 0 && row.name.length <= 100 &&
      (['income', 'expense'].includes(row.scope) || (state.schemaVersion >= 3 && row.scope === 'pantry')) &&
      typeof row.archived === 'boolean', 'Hay una categoría inválida.');
    categoryLookup.set(row.id, row);
  }
  const ids = new Set();
  for (const row of [...state.movements, ...state.transfers]) {
    assert(typeof row?.id === 'string' && row.id.length > 0 && !ids.has(row.id) &&
      validDate(row.date) && validTime(row.createdAt) && validNote(row.note), 'Hay un registro inválido o duplicado.');
    ids.add(row.id);
  }
  for (const row of state.movements) {
    const base = walletId(row.walletId) && (row.recordedRate4 === null ||
      (row.walletId === 'arc' && validRate(row.recordedRate4)));
    const adjustment = row.type === 'adjustment' && row.categoryId === null && validMoney(row.amountMinor) &&
      row.amountMinor !== 0 && row.sourceType === 'balance' && row.sourceId === null && row.recordedRate4 === null;
    const linked = typeof row.sourceId === 'string' && row.sourceId.length > 0 &&
      (row.type === 'income' ? row.sourceType === 'receivable' : ['subscription', 'reminder'].includes(row.sourceType) ||
        (state.schemaVersion >= 3 && row.sourceType === 'restock'));
    const transaction = ['income', 'expense'].includes(row.type) && categoryLookup.get(row.categoryId)?.scope === row.type &&
      positiveMoney(row.amountMinor) && ((row.sourceType === 'manual' && row.sourceId === null) || (state.schemaVersion >= 2 && linked));
    assert(base && (adjustment || transaction), 'Hay un movimiento inválido o una referencia de categoría incorrecta.');
    assert((row.recurring === undefined || typeof row.recurring === 'boolean') && validMovementDiscount(row.discount),
      'Hay un movimiento con datos de repetición o descuento inválidos.');
  }
  for (const row of state.transfers) {
    assert(walletId(row.fromWalletId) && walletId(row.toWalletId) && row.fromWalletId !== row.toWalletId &&
      positiveMoney(row.debitMinor) && positiveMoney(row.creditMinor), 'Hay una transferencia inválida.');
  }
  balances(state);
  return state;
}

module.exports = { initialState, applyFinance, balances, consolidated, arcEquivalent, parseDecimal, today, validateState, validRate, validDate, validTime };

    },
    "node:crypto": function (module, exports, require) {
module.exports = { randomUUID: () => crypto.randomUUID() };
    },
    "src/domain/descuentos.js": function (module, exports, require) {
const { randomUUID } = require('node:crypto');

// Reglas de descuento por billetera (ej.: Coto, miércoles, 20 %, tope por compra o por mes).
const channels = ['presencial', 'online', 'ambos'];
const periods = ['operation', 'month'];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const text = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const weekdayOf = date => (new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7 + 1;

function validRule(row, walletIds) {
  return row && typeof row === 'object' && typeof row.id === 'string' && row.id.length > 0 && row.id.length <= 100 &&
    walletIds.has(row.walletId) && text(row.merchant, 60) &&
    Array.isArray(row.weekdays) && row.weekdays.length > 0 && new Set(row.weekdays).size === row.weekdays.length &&
    row.weekdays.every(day => Number.isInteger(day) && day >= 1 && day <= 7) &&
    Number.isInteger(row.percent) && row.percent >= 1 && row.percent <= 100 &&
    (row.capMinor === null || (Number.isSafeInteger(row.capMinor) && row.capMinor > 0)) &&
    periods.includes(row.capPeriod) && channels.includes(row.channel) && typeof row.active === 'boolean';
}

function validateDiscounts(state) {
  const rows = state.settings?.descuentos;
  if (rows === undefined) return;
  const walletIds = new Set(state.wallets.map(wallet => wallet.id));
  const ids = new Set();
  assert(Array.isArray(rows) && rows.length <= 60 && rows.every(row => {
    if (!validRule(row, walletIds) || ids.has(row.id)) return false;
    ids.add(row.id);
    return true;
  }), 'Hay una regla de descuento inválida.');
}

function saveDiscount(state, command) {
  const rows = state.settings.descuentos ??= [];
  const previous = command.id ? rows.find(row => row.id === command.id) : null;
  assert(!command.id || previous, 'Ese descuento ya no está disponible.');
  const weekdays = [...new Set((Array.isArray(command.weekdays) ? command.weekdays : []).map(Number))].sort((a, b) => a - b);
  const rule = {
    id: previous?.id ?? randomUUID(),
    walletId: command.walletId,
    merchant: typeof command.merchant === 'string' ? command.merchant.trim() : '',
    weekdays,
    percent: Number(command.percent),
    capMinor: command.capMinor ?? null,
    capPeriod: command.capPeriod ?? 'operation',
    channel: command.channel ?? 'ambos',
    active: command.active !== false
  };
  assert(text(rule.merchant, 60), 'Ingresá el comercio, de hasta 60 caracteres.');
  assert(rule.weekdays.length > 0, 'Elegí al menos un día de la semana.');
  assert(Number.isInteger(rule.percent) && rule.percent >= 1 && rule.percent <= 100, 'Ingresá un porcentaje entero entre 1 y 100.');
  assert(validRule(rule, new Set(state.wallets.map(wallet => wallet.id))), 'Revisá los datos del descuento.');
  if (previous) Object.assign(previous, rule);
  else rows.push(rule);
}

function deleteDiscount(state, command) {
  const rows = state.settings.descuentos ?? [];
  const index = rows.findIndex(row => row.id === command.id);
  assert(index >= 0, 'Ese descuento ya no está disponible.');
  rows.splice(index, 1);
}

// Reglas activas de una billetera para una fecha.
function discountsFor(state, walletId, date) {
  const day = weekdayOf(date);
  return (state.settings?.descuentos ?? []).filter(row => row.active && row.walletId === walletId && row.weekdays.includes(day));
}

function usedThisMonth(state, ruleId, date) {
  const month = date.slice(0, 7);
  return state.movements.reduce((sum, row) => row.discount?.ruleId === ruleId && row.date.slice(0, 7) === month
    ? sum + row.discount.savedMinor : sum, 0);
}

// Ahorro real de una compra: porcentaje con tope por compra o lo que quede del tope mensual.
function discountFor(state, ruleId, walletId, date, amountMinor) {
  const rule = (state.settings?.descuentos ?? []).find(row => row.id === ruleId);
  assert(rule && rule.active, 'Ese descuento ya no está disponible.');
  assert(rule.walletId === walletId, 'El descuento corresponde a otra billetera.');
  assert(rule.weekdays.includes(weekdayOf(date)), 'Ese descuento no aplica el día de la compra.');
  let saved = Math.round(amountMinor * rule.percent / 100);
  if (rule.capMinor !== null) {
    const remaining = rule.capPeriod === 'month' ? Math.max(0, rule.capMinor - usedThisMonth(state, rule.id, date)) : rule.capMinor;
    saved = Math.min(saved, remaining);
  }
  return { rule, savedMinor: Math.max(0, Math.min(saved, amountMinor - 1)) };
}

function validMovementDiscount(value) {
  return value === undefined || (value && typeof value === 'object' && typeof value.ruleId === 'string' &&
    text(value.merchant, 60) && Number.isInteger(value.percent) && value.percent >= 1 && value.percent <= 100 &&
    Number.isSafeInteger(value.savedMinor) && value.savedMinor >= 0 &&
    Number.isSafeInteger(value.fullMinor) && value.fullMinor > value.savedMinor);
}

module.exports = { validateDiscounts, saveDiscount, deleteDiscount, discountsFor, discountFor, usedThisMonth, validMovementDiscount, weekdayOf };

    },
    "src/domain/agenda.js": function (module, exports, require) {
const { randomUUID } = require('node:crypto');
const { parseDecimal, validDate, validTime, validRate } = require('./finanzas');

const DAY_MS = 86400000;
const SCALE = 10000n;
const periodDefinitions = [
  { key: '1w', label: '1 semana', days: 7 }, { key: '2w', label: '2 semanas', days: 14 },
  { key: '3w', label: '3 semanas', days: 21 }, { key: '1m', label: '1 mes', months: 1 },
  { key: '3m', label: '3 meses', months: 3 }, { key: '6m', label: '6 meses', months: 6 },
  { key: '1y', label: '1 año', months: 12 }
];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const isText = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const colorPattern = /^#[0-9a-f]{6}$/i;
const validColor = value => value === undefined || value === null || (typeof value === 'string' && colorPattern.test(value));

function colorOf(value, previous) {
  if (value === undefined) return previous ?? null;
  if (value === null || value === '') return null;
  assert(typeof value === 'string' && colorPattern.test(value), 'Elegí un color válido.');
  return value.toUpperCase();
}
const isPositive = value => Number.isSafeInteger(value) && value > 0;
const isNonnegative = value => Number.isSafeInteger(value) && value >= 0;
const isCurrency = value => value === 'ARS' || value === 'USD';
const isDay = value => Number.isSafeInteger(value) && value >= 1 && value <= 31;
const isMonth = value => Number.isSafeInteger(value) && value >= 1 && value <= 12;
const isInterval = value => Number.isSafeInteger(value) && value >= 1 && value <= 36500;
const rounded = (amount, base) => (amount + base / 2n) / base;
const iso = day => day.toISOString().slice(0, 10);
const parseDate = value => new Date(value + 'T00:00:00Z');
const addDays = (value, days) => iso(new Date(parseDate(value).valueOf() + days * DAY_MS));
const reportLabel = value => value.slice(8, 10) + '/' + value.slice(5, 7);

function utcDay(year, month, day) {
  const date = new Date(0);
  date.setUTCFullYear(year, month, day);
  return date;
}

function monthDate(year, month, day) {
  const monthEnd = utcDay(year, month + 1, 0).getUTCDate();
  return iso(utcDay(year, month, Math.min(monthEnd, day)));
}

function shiftMonths(value, months) {
  const original = parseDate(value);
  return monthDate(original.getUTCFullYear(), original.getUTCMonth() + months, original.getUTCDate());
}

function walletCurrency(state, id) {
  return state.wallets.find(wallet => wallet.id === id)?.currency;
}

function categoryIs(state, id, scope, editing = false) {
  return state.categories.some(category => category.id === id && category.scope === scope && (!editing || !category.archived));
}

function record(state, command, collection) {
  if (command.id == null || command.id === '') return null;
  const found = state[collection].find(row => row.id === command.id);
  assert(found, 'Ese registro ya no está disponible.');
  return found;
}

function put(state, collection, previous, next) {
  if (previous) Object.assign(previous, next);
  else state[collection].push({ id: randomUUID(), ...next });
}

function nameOf(command) {
  assert(isText(command.name, 100), 'Ingresá un nombre de hasta 100 caracteres.');
  return command.name.trim();
}

function amountOf(amount, amountMinor) {
  const money = amountMinor ?? parseDecimal(amount, 2);
  assert(isPositive(money), 'Ingresá un importe mayor a cero.');
  return money;
}

function readInteger(input) {
  if (typeof input === 'number') return input;
  return typeof input === 'string' && /^\d+$/.test(input) ? Number(input) : NaN;
}

function validateDestination(state, command, scope) {
  assert(walletCurrency(state, command.walletId), 'Elegí una billetera.');
  assert(categoryIs(state, command.categoryId, scope, true), 'Elegí una categoría válida.');
}

function linkedMovement(state, row, type, sourceType, sourceId, date, amountMinor, quote, note) {
  const movement = {
    id: randomUUID(), type, walletId: row.walletId, amountMinor, categoryId: row.categoryId,
    date, note, recordedRate4: walletCurrency(state, row.walletId) === 'USD' && validRate(quote?.buyRate4) ? quote.buyRate4 : null,
    sourceType, sourceId, createdAt: new Date().toISOString()
  };
  state.movements.push(movement);
  return movement.id;
}

function subscriptionDue(subscription, lastPayment) {
  if (!subscription.active) return null;
  const firstAvailable = lastPayment && lastPayment.dueDate >= subscription.startDate
    ? addDays(lastPayment.dueDate, 1) : subscription.startDate;
  const first = parseDate(firstAvailable);
  const year = first.getUTCFullYear();
  const month = first.getUTCMonth();
  if (subscription.frequency === 'yearly') {
    const target = subscription.monthOfYear - 1;
    const thisYear = monthDate(year, target, subscription.dayOfMonth);
    return thisYear < firstAvailable ? monthDate(year + 1, target, subscription.dayOfMonth) : thisYear;
  }
  const thisMonth = monthDate(year, month, subscription.dayOfMonth);
  return thisMonth < firstAvailable ? monthDate(year, month + 1, subscription.dayOfMonth) : thisMonth;
}

function lastPayments(state) {
  const result = new Map();
  for (const payment of state.subscriptionPayments) {
    if (!result.has(payment.subscriptionId) || result.get(payment.subscriptionId).dueDate < payment.dueDate) {
      result.set(payment.subscriptionId, payment);
    }
  }
  return result;
}

function subscriptionEstimate(row, targetCurrency, quote) {
  let amount = BigInt(row.amountMinor) * (SCALE + BigInt(row.taxBps));
  let denominator = SCALE;
  let rate = null;
  if (row.currency !== targetCurrency) {
    rate = row.currency === 'USD' ? quote?.sellRate4 : quote?.buyRate4;
    if (!validRate(rate)) return { estimatedMinor: null, estimateRate4: null };
    if (row.currency === 'USD') {
      amount *= BigInt(rate);
      denominator *= SCALE;
    } else {
      amount *= SCALE;
      denominator *= BigInt(rate);
    }
  }
  const total = Number(rounded(amount, denominator));
  return { estimatedMinor: isNonnegative(total) ? total : null, estimateRate4: rate };
}

function saveSubscription(state, command, date) {
  const previous = record(state, command, 'subscriptions');
  validateDestination(state, command, 'expense');
  const dayOfMonth = readInteger(command.dayOfMonth);
  const monthOfYear = command.frequency === 'yearly' ? readInteger(command.monthOfYear) : null;
  const startDate = command.startDate || date;
  const taxBps = command.taxBps ?? parseDecimal(command.tax || '0', 2);
  assert(isCurrency(command.currency), 'Elegí la moneda del precio base.');
  assert(isNonnegative(taxBps), 'El porcentaje de impuestos debe ser cero o mayor.');
  assert(isDay(dayOfMonth) && (command.frequency === 'monthly' || (command.frequency === 'yearly' && isMonth(monthOfYear))),
    'Ingresá un día y una frecuencia de cobro válidos.');
  assert(validDate(startDate), 'Ingresá una fecha de inicio válida.');
  put(state, 'subscriptions', previous, {
    name: nameOf(command), categoryId: command.categoryId, walletId: command.walletId,
    currency: command.currency, amountMinor: amountOf(command.amount, command.amountMinor), taxBps,
    frequency: command.frequency, dayOfMonth, monthOfYear, startDate, active: command.active !== false,
    color: colorOf(command.color, previous?.color)
  });
}

function paySubscription(state, command, date, quote) {
  const row = record(state, command, 'subscriptions');
  assert(row && validDate(command.dueDate), 'Seleccioná un vencimiento de suscripción válido.');
  if (state.subscriptionPayments.some(payment => payment.subscriptionId === row.id && payment.dueDate === command.dueDate)) return;
  const nextDue = subscriptionDue(row, lastPayments(state).get(row.id));
  assert(nextDue === command.dueDate && nextDue <= date, 'Solo podés confirmar el vencimiento disponible.');
  const paidOn = command.paidOn || date;
  assert(validDate(paidOn) && paidOn >= nextDue && paidOn <= date, 'Ingresá una fecha de pago entre el vencimiento y hoy.');
  const estimate = subscriptionEstimate(row, walletCurrency(state, row.walletId), quote);
  const explicit = command.amountMinor != null || (typeof command.amount === 'string' && command.amount.trim() !== '');
  const amount = explicit ? amountOf(command.amount, command.amountMinor) : estimate.estimatedMinor;
  assert(isPositive(amount), 'Ingresá el importe que pagaste, en la moneda de la billetera.');
  const id = randomUUID();
  const movementId = linkedMovement(state, row, 'expense', 'subscription', id, paidOn, amount, quote, row.name);
  state.subscriptionPayments.push({
    id, subscriptionId: row.id, dueDate: nextDue, paidOn, walletId: row.walletId, currency: row.currency,
    baseMinor: row.amountMinor, taxBps: row.taxBps, rate4: estimate.estimateRate4, paidMinor: amount, movementId
  });
}

function saveReminder(state, command, date) {
  const previous = record(state, command, 'reminders');
  validateDestination(state, command, 'expense');
  const lastPurchaseOn = command.lastPurchaseOn || date;
  const intervalDays = readInteger(command.intervalDays);
  assert(isInterval(intervalDays), 'Ingresá una frecuencia de entre 1 y 36.500 días.');
  assert(validDate(lastPurchaseOn) && lastPurchaseOn <= date, 'Ingresá una fecha de última compra válida hasta hoy.');
  if (previous) {
    assert(!state.movements.some(movement => movement.sourceType === 'reminder' &&
      movement.sourceId === previous.id && movement.date > lastPurchaseOn),
    'La última compra debe incluir las confirmaciones registradas en el historial.');
  }
  put(state, 'reminders', previous, {
    name: nameOf(command), walletId: command.walletId, categoryId: command.categoryId,
    estimatedMinor: amountOf(command.amount, command.estimatedMinor), intervalDays, lastPurchaseOn, active: command.active !== false,
    color: colorOf(command.color, previous?.color)
  });
}

function confirmReminder(state, command, date, quote) {
  const row = record(state, command, 'reminders');
  assert(row && validDate(command.dueDate), 'Seleccioná una sugerencia de compra válida.');
  const expected = addDays(row.lastPurchaseOn, row.intervalDays);
  if (command.dueDate < expected) return;
  assert(row.active && command.dueDate === expected && expected <= date, 'La sugerencia de compra todavía no está disponible.');
  const purchasedOn = command.date || date;
  assert(validDate(purchasedOn) && row.lastPurchaseOn < purchasedOn && purchasedOn <= date,
    'Ingresá una fecha posterior a la última compra y hasta hoy.');
  const explicit = command.amountMinor != null || (typeof command.amount === 'string' && command.amount.trim() !== '');
  const amount = explicit ? amountOf(command.amount, command.amountMinor) : row.estimatedMinor;
  linkedMovement(state, row, 'expense', 'reminder', row.id, purchasedOn, amount, quote, row.name);
  row.lastPurchaseOn = purchasedOn;
}

function saveReceivable(state, command) {
  const previous = record(state, command, 'receivables');
  if (previous && previous.status !== 'pending') {
    // Ya cobrado: se pueden corregir el nombre, la nota y el color (el importe se corrige desde Movimientos).
    const note = typeof command.note === 'string' ? command.note.trim() || null : null;
    assert(note === null || isText(note, 2000), 'La nota admite hasta 2.000 caracteres.');
    Object.assign(previous, { name: nameOf(command), note, color: colorOf(command.color, previous.color) });
    return;
  }
  validateDestination(state, command, 'income');
  const dueDate = command.dueDate || null;
  const note = typeof command.note === 'string' ? command.note.trim() || null : null;
  assert(dueDate === null || validDate(dueDate), 'Ingresá una fecha de cobro válida.');
  assert(note === null || isText(note, 2000), 'La nota admite hasta 2.000 caracteres.');
  put(state, 'receivables', previous, {
    name: nameOf(command), walletId: command.walletId, categoryId: command.categoryId,
    amountMinor: amountOf(command.amount, command.amountMinor), dueDate, note,
    status: 'pending', confirmedOn: null, createdAt: previous?.createdAt ?? new Date().toISOString(),
    color: colorOf(command.color, previous?.color)
  });
}

function effectiveDate(row) {
  if (!row.confirmedOn) return null;
  return row.dueDate && row.dueDate > row.confirmedOn ? row.dueDate : row.confirmedOn;
}

function accreditReceivables(state, date, quote) {
  const credited = new Set(state.movements.filter(move => move.sourceType === 'receivable').map(move => move.sourceId));
  let created = 0;
  for (const row of state.receivables) {
    const dateToCredit = effectiveDate(row);
    if (row.status !== 'received' || !dateToCredit || dateToCredit > date || credited.has(row.id)) continue;
    linkedMovement(state, row, 'income', 'receivable', row.id, dateToCredit, row.amountMinor, quote, row.note || row.name);
    created++;
  }
  return created;
}

/*
 * Débitos y acreditaciones automáticas: desde la fecha en que se activó (settings.autoCobros.since),
 * cada suscripción se paga sola el día del vencimiento y cada cobro pendiente con fecha se acredita ese día.
 * Si el usuario elimina uno de esos movimientos, queda en "skip" y no se vuelve a generar.
 */
function autoSettle(state, date, quote) {
  const config = state.settings.autoCobros ??= { since: date, skip: [] };
  const skip = new Set(config.skip);
  for (const row of state.subscriptions) {
    for (let guard = 0; guard < 24; guard++) {
      const due = subscriptionDue(row, lastPayments(state).get(row.id));
      if (!due || due > date || due < config.since || skip.has('sub:' + row.id + '|' + due)) break;
      if (subscriptionEstimate(row, walletCurrency(state, row.walletId), quote).estimatedMinor === null) break;
      paySubscription(state, { id: row.id, dueDate: due, paidOn: due }, date, quote);
    }
  }
  for (const row of state.receivables) {
    if (row.status !== 'pending' || !row.dueDate || row.dueDate > date || row.dueDate < config.since || skip.has('rec:' + row.id)) continue;
    row.status = 'received';
    row.confirmedOn = row.dueDate;
  }
  accreditReceivables(state, date, quote);
}

function validateAutoSettle(state) {
  const config = state.settings?.autoCobros;
  assert(config === undefined || (config && validDate(config.since) && Array.isArray(config.skip) && config.skip.length <= 5000 &&
    config.skip.every(key => typeof key === 'string' && key.length <= 220)), 'La configuración de débitos automáticos es inválida.');
}

// Eliminar eventos de la Agenda. Lo que ya se pagó o cobró queda en Movimientos como movimiento común.
function detachMovements(state, sourceType, ids) {
  for (const move of state.movements) {
    if (move.sourceType === sourceType && ids.has(move.sourceId)) {
      move.sourceType = 'manual';
      move.sourceId = null;
    }
  }
}

function deleteSubscription(state, command) {
  const row = record(state, command, 'subscriptions');
  assert(row, 'Esa suscripción ya no existe.');
  const payments = state.subscriptionPayments.filter(item => item.subscriptionId === row.id);
  detachMovements(state, 'subscription', new Set(payments.map(item => item.id)));
  state.subscriptionPayments = state.subscriptionPayments.filter(item => item.subscriptionId !== row.id);
  state.subscriptions = state.subscriptions.filter(item => item.id !== row.id);
}

function deleteReminder(state, command) {
  const row = record(state, command, 'reminders');
  assert(row, 'Ese recordatorio ya no existe.');
  detachMovements(state, 'reminder', new Set([row.id]));
  state.reminders = state.reminders.filter(item => item.id !== row.id);
}

function deleteReceivable(state, command) {
  const row = record(state, command, 'receivables');
  assert(row, 'Ese cobro ya no existe.');
  detachMovements(state, 'receivable', new Set([row.id]));
  state.receivables = state.receivables.filter(item => item.id !== row.id);
}

function confirmReceivable(state, command, date, quote) {
  const row = record(state, command, 'receivables');
  assert(row, 'Seleccioná un cobro.');
  if (row.status === 'pending') {
    row.status = 'received';
    row.confirmedOn = date;
  }
  accreditReceivables(state, date, quote);
}

function setExpenseRate(state, command) {
  const row = state.movements.find(move => move.id === command.id && move.type === 'expense');
  assert(row && walletCurrency(state, row.walletId) === 'USD' && row.recordedRate4 === null,
    'El gasto debe estar en dólares y tener su cotización pendiente.');
  const rate = command.rate4 ?? parseDecimal(command.rate, 4);
  assert(validRate(rate), 'Ingresá una cotización mayor a cero.');
  row.recordedRate4 = rate;
}

const actions = {
  'save-subscription': saveSubscription, 'pay-subscription': paySubscription,
  'save-reminder': saveReminder, 'confirm-reminder': confirmReminder,
  'save-receivable': saveReceivable, 'confirm-receivable': confirmReceivable, 'set-expense-rate': setExpenseRate,
  'delete-subscription': deleteSubscription, 'delete-reminder': deleteReminder, 'delete-receivable': deleteReceivable
};

function applyAgenda(state, command, { date, quote }) {
  assert(command && Object.hasOwn(actions, command.kind) && validDate(date), 'La operación de agenda no es válida.');
  actions[command.kind](state, command, date, quote);
}

function agendaView(state, date, quote) {
  const payments = lastPayments(state);
  const credited = new Set(state.movements.filter(move => move.sourceType === 'receivable').map(move => move.sourceId));
  return {
    subscriptions: state.subscriptions.map(row => {
      const lastPayment = payments.get(row.id) ?? null;
      const estimateCurrency = walletCurrency(state, row.walletId);
      return { ...row, nextDue: subscriptionDue(row, lastPayment), estimateCurrency, lastPayment,
        ...subscriptionEstimate(row, estimateCurrency, quote) };
    }),
    subscriptionPayments: state.subscriptionPayments,
    reminders: state.reminders.map(row => {
      const nextDue = row.active ? addDays(row.lastPurchaseOn, row.intervalDays) : null;
      return { ...row, nextDue, due: nextDue !== null && nextDue <= date };
    }),
    receivables: state.receivables.map(row => ({ ...row, effectiveDate: effectiveDate(row), credited: credited.has(row.id) }))
  };
}

function checkedRecords(rows, valid, message) {
  assert(Array.isArray(rows), message);
  const lookup = new Map();
  for (const row of rows) {
    assert(isText(row?.id, 100) && !lookup.has(row.id) && valid(row), message);
    lookup.set(row.id, row);
  }
  return lookup;
}

function validateAgenda(state) {
  const validDestination = (row, scope) => isText(row.name, 100) && isCurrency(walletCurrency(state, row.walletId)) &&
    categoryIs(state, row.categoryId, scope) && validColor(row.color);
  const subscriptions = checkedRecords(state.subscriptions, row => validDestination(row, 'expense') &&
    isCurrency(row.currency) && isPositive(row.amountMinor) && isNonnegative(row.taxBps) && isDay(row.dayOfMonth) &&
    ((row.frequency === 'yearly' && isMonth(row.monthOfYear)) || (row.frequency === 'monthly' && row.monthOfYear === null)) &&
    validDate(row.startDate) && typeof row.active === 'boolean', 'Hay una suscripción inválida.');
  const reminders = checkedRecords(state.reminders, row => validDestination(row, 'expense') &&
    isPositive(row.estimatedMinor) && isInterval(row.intervalDays) && validDate(row.lastPurchaseOn) &&
    typeof row.active === 'boolean', 'Hay un recordatorio inválido.');
  const receivables = checkedRecords(state.receivables, row => validDestination(row, 'income') &&
    isPositive(row.amountMinor) && (row.dueDate === null || validDate(row.dueDate)) && (row.note === null || isText(row.note, 2000)) &&
    ((row.status === 'pending' && row.confirmedOn === null) || (row.status === 'received' && validDate(row.confirmedOn))) &&
    validTime(row.createdAt), 'Hay un cobro inválido.');
  const occurrences = new Set();
  const payments = checkedRecords(state.subscriptionPayments, row => {
    const occurrence = row.subscriptionId + '/' + row.dueDate;
    if (occurrences.has(occurrence)) return false;
    occurrences.add(occurrence);
    return subscriptions.has(row.subscriptionId) && validDate(row.dueDate) && validDate(row.paidOn) && row.paidOn >= row.dueDate &&
      isCurrency(walletCurrency(state, row.walletId)) && isCurrency(row.currency) && isPositive(row.baseMinor) &&
      isNonnegative(row.taxBps) && (row.rate4 === null || (row.currency !== walletCurrency(state, row.walletId) && validRate(row.rate4))) &&
      isPositive(row.paidMinor) && isText(row.movementId, 100);
  }, 'Hay un pago de suscripción inválido o duplicado.');
  const completed = new Set();
  const reminderPurchases = new Set();
  for (const move of state.movements) {
    if (move.sourceType === 'subscription') {
      const row = payments.get(move.sourceId);
      assert(row && move.id === row.movementId && move.type === 'expense' && move.walletId === row.walletId &&
        move.amountMinor === row.paidMinor && move.date === row.paidOn, 'Hay un gasto de suscripción sin su pago correspondiente.');
      completed.add(row.id);
    } else if (move.sourceType === 'receivable') {
      const row = receivables.get(move.sourceId);
      assert(row?.status === 'received' && !completed.has('receivable/' + row.id) && move.type === 'income' &&
        move.walletId === row.walletId && move.categoryId === row.categoryId && move.amountMinor === row.amountMinor &&
        move.date === effectiveDate(row), 'Hay un ingreso de agenda sin su cobro correspondiente o está duplicado.');
      completed.add('receivable/' + row.id);
    } else if (move.sourceType === 'reminder') {
      const row = reminders.get(move.sourceId);
      const key = move.sourceId + '/' + move.date;
      assert(row && move.type === 'expense' && move.date <= row.lastPurchaseOn && !reminderPurchases.has(key),
        'Hay un gasto sin su recordatorio correspondiente o está duplicado.');
      reminderPurchases.add(key);
    }
  }
  assert([...payments.keys()].every(id => completed.has(id)), 'Hay un pago de suscripción sin movimiento de gasto.');
}

function expenseBuckets(start, end, period) {
  const buckets = [];
  const weekly = period.months === 3;
  const monthly = period.months >= 6;
  let date = start;
  while (date <= end) {
    const limit = monthly ? shiftMonths(date.slice(0, 7) + '-01', 1) : addDays(date, weekly ? 7 : 1);
    buckets.push({ date, limit, label: reportLabel(date), total: 0n });
    date = limit;
  }
  return buckets;
}

function expensesView(state, date) {
  const nameById = new Map(state.categories.map(row => [row.id, row.name]));
  const expenses = state.movements.filter(move => move.type === 'expense' && move.date <= date).map(move => {
    const currency = walletCurrency(state, move.walletId);
    const priced = currency === 'ARS' || validRate(move.recordedRate4);
    const amount = BigInt(move.amountMinor);
    const value = !priced ? null : currency === 'ARS' ? amount : rounded(amount * BigInt(move.recordedRate4), SCALE);
    return { ...move, categoryName: nameById.get(move.categoryId), value };
  });
  return periodDefinitions.map(period => {
    const startDate = period.days ? addDays(date, 1 - period.days) : addDays(shiftMonths(date, -period.months), 1);
    const daily = expenseBuckets(startDate, date, period);
    const categories = new Map();
    const unpriced = [];
    let total = 0n;
    let unpricedTotal = 0n;
    for (const move of expenses) {
      if (move.date < startDate) continue;
      if (move.value === null) {
        unpricedTotal += BigInt(move.amountMinor);
        unpriced.push({ id: move.id, date: move.date, amountMinor: move.amountMinor, categoryName: move.categoryName });
        continue;
      }
      total += move.value;
      daily.find(bucket => move.date < bucket.limit).total += move.value;
      categories.set(move.categoryName, (categories.get(move.categoryName) ?? 0n) + move.value);
    }
    return {
      key: period.key, label: period.label, startDate, endDate: date, totalMinor: Number(total),
      usdUnpricedMinor: Number(unpricedTotal), unpriced,
      categories: [...categories].map(([name, value]) => ({ name, totalMinor: Number(value) })).sort((a, b) => b.totalMinor - a.totalMinor),
      series: daily.map(bucket => ({ date: bucket.date, label: bucket.label, totalMinor: Number(bucket.total) }))
    };
  });
}

module.exports = { applyAgenda, accreditReceivables, agendaView, validateAgenda, expensesView, autoSettle, validateAutoSettle };

    },
    "src/domain/despensa.js": function (module, exports, require) {
const { randomUUID } = require('node:crypto');
const { parseDecimal, validDate, validRate } = require('./finanzas');

const units = { units: ['units', 1n], g: ['mass', 1n], kg: ['mass', 1000n],
  ml: ['volume', 1n], l: ['volume', 1000n], servings: ['servings', 1n] };
const DAY = 86400000;
const SCALE = 10000n;
const quickUnitsMilli = { units: 1000n, servings: 1000n, g: 100000n, kg: 100n, ml: 100000n, l: 100n };

const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const colorPattern = /^#[0-9a-f]{6}$/i;
const nutrients = ['kcal', 'protein', 'carbs', 'fat'];
const nutrientFields = { kcal: 'nutritionKcal', protein: 'nutritionProtein', carbs: 'nutritionCarbs', fat: 'nutritionFat' };
const requestPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function initialSimulation() {
  return {
    slots: [
      { id: '1d4cf837-c99e-42cc-b669-53e64d3199b1', name: 'Mañana', time: '06:30' },
      { id: '0ee23e13-6308-4247-a909-5af4da4369fd', name: 'Mediodía', time: '12:00' },
      { id: 'be0a466d-3288-4a5e-a2eb-94bbc561fb12', name: 'Tarde', time: '17:00' },
      { id: '7b7bd83b-f4eb-44bc-8e6a-bac926f87aac', name: 'Noche', time: '20:00' }
    ],
    entries: []
  };
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const clean = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const positive = value => Number.isSafeInteger(value) && value > 0;
const nonnegative = value => Number.isSafeInteger(value) && value >= 0;
const optional = value => value == null || (typeof value === 'string' && value.trim() === '');
const validUnit = value => typeof value === 'string' && Object.hasOwn(units, value);
const validWeekday = value => Number.isInteger(value) && value >= 1 && value <= 7;
const round = (num, den) => (num + den / 2n) / den;
const fromDate = date => new Date(date + 'T00:00:00Z');
const iso = date => date.toISOString().slice(0, 10);
const byDays = (date, days) => new Date(date.getTime() + days * DAY);
const weekdayFor = date => (date.getUTCDay() + 6) % 7 + 1;
const measurable = unit => units[unit][0] === 'mass' || units[unit][0] === 'volume';
const validColor = value => value === undefined || value === null || (typeof value === 'string' && colorPattern.test(value));

// —— Fase 3: campos opcionales y retrocompatibles del producto ——
// ingredient: nombre del ingrediente base que agrupa variantes (marcas/tamaños). Sin él, el producto es su propia base.
// unitGramsMilli: gramos por unidad (×1000) para el puente unidades ↔ gramos.
// subPackQtyMilli: tamaño de cada sub-paquete dentro del pack (ej. 2 paquetes de 12 u.).
// portions: porciones rápidas "a ojo" en g/ml/unidad (×1000). priceHistory: historial no destructivo de precios del pack.
const smallFactor = { g: 1, kg: 1000, ml: 1, l: 1000, units: 1, servings: 1 };
const groupIcons = ['☕', '🥐', '🍝', '🥗', '🍎', '🧉', '🥤', '🍫', '🥩', '🐟', '🥛', '🍳', '🥖', '🧀', '🍚', '🌙'];
const eanPattern = /^\d{8,14}$/;
const MAX_HISTORY = 60;
const optionalText = (value, max) => value === undefined || value === null || clean(value, max);
const validIso = value => typeof value === 'string' && Number.isFinite(Date.parse(value));

function validPortions(value) {
  if (value === undefined) return true;
  const ids = new Set();
  return Array.isArray(value) && value.length <= 12 && value.every(row => row && clean(row.id, 100) && !ids.has(row.id) &&
    ids.add(row.id) && clean(row.name, 30) && positive(row.amountMilli));
}

function validHistory(value) {
  return value === undefined || (Array.isArray(value) && value.length <= MAX_HISTORY && value.every(row => row && validDate(row.date) &&
    nonnegative(row.priceMinor) && ['manual', 'coto', 'compra'].includes(row.source)));
}

function validCoto(value) {
  return value === undefined || value === null || (typeof value === 'object' && clean(value.id, 60) && clean(value.name, 200) &&
    (value.image === null || (typeof value.image === 'string' && /^https:\/\/static\.cotodigital3?\.com\.ar\//.test(value.image) && value.image.length <= 300)) &&
    nonnegative(value.listMinor) && (value.promo === null || clean(value.promo, 160)) && validIso(value.updatedAt));
}

function validProductExtras(row) {
  return optionalText(row.ingredient, 60) && optionalText(row.brand, 60) &&
    (row.onList === undefined || typeof row.onList === 'boolean') &&
    (row.unitGramsMilli === undefined || row.unitGramsMilli === null || positive(row.unitGramsMilli)) &&
    (row.subPackQtyMilli === undefined || row.subPackQtyMilli === null || (positive(row.subPackQtyMilli) && row.subPackQtyMilli <= row.packQtyMilli)) &&
    (row.ean === undefined || row.ean === null || (typeof row.ean === 'string' && eanPattern.test(row.ean))) &&
    validPortions(row.portions) && validHistory(row.priceHistory) && validCoto(row.coto);
}

// Estado visible del producto: Tengo, Referencia (sin stock, sirve para simular), Voy a comprar o Archivado.
function productState(product, stockQtyMilli) {
  if (product.archived) return 'archived';
  if (product.onList) return 'list';
  return stockQtyMilli > 0 ? 'stock' : 'reference';
}

const ingredientOf = product => (product.ingredient ?? product.name).trim();

function pushHistory(product, priceMinor, date, source) {
  const history = product.priceHistory ?? [];
  const last = history.at(-1);
  if (last && last.priceMinor === priceMinor && last.date === date) return;
  if (last && last.priceMinor === priceMinor && last.source === source) return;
  product.priceHistory = [...history, { date, priceMinor, source }].slice(-MAX_HISTORY);
}

function optionalMilli(value, milli, message) {
  if (milli !== undefined) return milli;
  if (optional(value)) return null;
  const parsed = decimalQuantity(value);
  assert(positive(parsed), message);
  return parsed;
}

function portionsOf(value, previous) {
  if (value === undefined) return previous;
  assert(Array.isArray(value) && value.length <= 12, 'Podés guardar hasta 12 porciones rápidas.');
  const rows = value.filter(row => row && !optional(row.name)).map(row => {
    assert(clean(row.name, 30), 'El nombre de cada porción admite hasta 30 caracteres.');
    const amountMilli = row.amountMilli ?? decimalQuantity(row.amount);
    assert(positive(amountMilli), 'Ingresá una cantidad mayor a cero para cada porción.');
    return { id: typeof row.id === 'string' && clean(row.id, 100) ? row.id : randomUUID(), name: row.name.trim(), amountMilli };
  });
  return rows.length ? rows : undefined;
}

function colorOf(value, previous) {
  if (value === undefined) return previous ?? null;
  if (value === null || value === '') return null;
  assert(typeof value === 'string' && colorPattern.test(value), 'Elegí un color válido.');
  return value.toUpperCase();
}

// Nutrición opcional por 100 g/ml (unidades de masa o volumen) o por unidad del producto, en décimas.
function nutritionOf(command, unit, previous, bridged = false) {
  const per100Allowed = measurable(unit) || bridged;
  const provided = command.nutritionBasis !== undefined || nutrients.some(key => command[nutrientFields[key]] !== undefined);
  if (!provided) {
    if (!previous) return null;
    return previous.basis === 'per100' && !per100Allowed ? { ...previous, basis: 'unit' } : previous;
  }
  const values = {};
  for (const key of nutrients) {
    const raw = command[nutrientFields[key]];
    if (optional(raw)) {
      values[key + '10'] = null;
      continue;
    }
    const tenths = parseDecimal(typeof raw === 'number' ? String(raw) : raw, 1);
    assert(nonnegative(tenths), 'Ingresá valores nutricionales mayores o iguales a cero, con hasta un decimal.');
    values[key + '10'] = tenths;
  }
  if (nutrients.every(key => values[key + '10'] === null)) return null;
  return { basis: command.nutritionBasis === 'per100' && per100Allowed ? 'per100' : 'unit', ...values };
}

function validNutrition(value, unit, bridged = false) {
  if (value === undefined || value === null) return true;
  if (typeof value !== 'object' || !['per100', 'unit'].includes(value.basis) || (value.basis === 'per100' && !measurable(unit) && !bridged)) return false;
  const amounts = nutrients.map(key => value[key + '10']);
  return amounts.every(amount => amount === null || nonnegative(amount)) && amounts.some(amount => amount !== null);
}

// Factor para llevar la cantidad simulada a la base de la información nutricional.
function nutritionFactor(product, qtyMilli) {
  const quantity = qtyMilli / 1000;
  if (product.nutrition.basis !== 'per100') return quantity;
  // Puente unidades ↔ gramos: una unidad pesa unitGramsMilli/1000 g.
  if (!measurable(product.unit)) return quantity * (product.unitGramsMilli ?? 0) / 1000 / 100;
  return quantity * Number(units[product.unit][1]) / 100;
}

function nameOf(value, detail) {
  assert(clean(value, 100), detail);
  return value.trim();
}

function decimalQuantity(value) {
  // The local money parser treats three digits after a dot as groups. A leading zero cannot delimit thousands.
  return parseDecimal(typeof value === 'string' && /^-?0\.\d{3}$/.test(value.trim())
    ? value.trim().replace('.', ',') : value, 3);
}

function quantityOf(value, milli, message = 'Ingresá una cantidad válida con hasta tres decimales.') {
  const quantity = milli ?? decimalQuantity(value);
  assert(nonnegative(quantity), message);
  return quantity;
}

function moneyOf(value, amountMinor) {
  const amount = amountMinor ?? parseDecimal(value, 2);
  assert(nonnegative(amount), 'Ingresá un precio de compra válido.');
  return amount;
}

function asInt(value) {
  return typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
}

function physicalStocks(state) {
  const stocks = new Map();
  for (const row of state.stockEntries) {
    stocks.set(row.productId, (stocks.get(row.productId) ?? 0n) + BigInt(row.deltaQtyMilli));
  }
  return stocks;
}

function safeInteger(value) {
  const number = Number(value);
  assert(Number.isSafeInteger(number), 'La cantidad o el costo supera el máximo permitido.');
  return number;
}

function walletCurrency(state, id) {
  return state.wallets.find(wallet => wallet.id === id)?.currency;
}

function productFor(state, id, allowArchived = false) {
  const row = state.products.find(product => product.id === id);
  assert(row && (allowArchived || !row.archived), 'Elegí un producto activo de la despensa.');
  return row;
}

function stockDate(command, date) {
  const operationDate = command.date || date;
  assert(validDate(operationDate) && operationDate <= date, 'Ingresá una fecha válida hasta hoy.');
  return operationDate;
}

function selectCategory(state, command, previous) {
  if (!optional(command.categoryName)) {
    const name = nameOf(command.categoryName, 'Ingresá un nombre de categoría de hasta 100 caracteres.');
    const exists = state.categories.find(row => row.scope === 'pantry' && !row.archived &&
      row.name.localeCompare(name, 'es-AR', { sensitivity: 'base' }) === 0);
    return { categoryId: exists?.id ?? randomUUID(), newCategory: exists ? null : name };
  }
  const categoryId = command.categoryId || previous?.categoryId;
  const category = state.categories.find(row => row.scope === 'pantry' && row.id === categoryId);
  assert(category && (!category.archived || previous?.categoryId === categoryId), 'Elegí o escribí una categoría de despensa.');
  return { categoryId, newCategory: null };
}

function updatedUnitAmounts(state, product, unit) {
  const stock = state.stockEntries.filter(entry => entry.productId === product.id);
  const scheduled = state.simulation.entries.filter(entry => entry.productId === product.id);
  if (!stock.length && !scheduled.length) return [];
  const [origin, from] = units[product.unit];
  const [target, to] = units[unit];
  assert(origin === target, 'La unidad elegida no es compatible con el stock o los consumos existentes.');
  function convert(row, key) {
    const scaled = BigInt(row[key]) * from;
    assert(scaled % to === 0n, 'El cambio de unidad perdería precisión en cantidades ya registradas.');
    return { row, key, value: safeInteger(scaled / to) };
  }
  const converted = [...stock.map(row => convert(row, 'deltaQtyMilli')), ...scheduled.map(row => convert(row, 'qtyMilli'))];
  safeInteger(converted.slice(0, stock.length).reduce((acc, row) => acc + BigInt(row.value), 0n));
  return converted;
}

function appendStock(state, productId, type, deltaQtyMilli, date, options = {}) {
  state.stockEntries.push({
    id: randomUUID(), productId, type, deltaQtyMilli, date, packCount: null, purchaseCurrency: null,
    purchaseTotalMinor: null, stockPriceRate4: null, expenseMovementId: null, ...options
  });
}

function saveProduct(state, command, date) {
  const previous = command.id ? productFor(state, command.id, true) : null;
  const name = nameOf(command.name, 'Ingresá un nombre de producto de hasta 100 caracteres.');
  const { unit } = command;
  assert(validUnit(unit), 'Elegí una unidad de medida.');
  const packQtyMilli = quantityOf(command.packQty, command.packQtyMilli);
  assert(positive(packQtyMilli), 'Ingresá una cantidad de pack mayor a cero.');
  const packPriceArsMinor = moneyOf(command.packPrice, command.packPriceArsMinor);
  const { categoryId, newCategory } = selectCategory(state, command, previous);
  const initialQty = previous || (optional(command.initialQty) && command.initialQtyMilli == null)
    ? 0 : quantityOf(command.initialQty, command.initialQtyMilli);
  const converted = previous && previous.unit !== unit ? updatedUnitAmounts(state, previous, unit) : [];
  const color = colorOf(command.color, previous?.color);
  const unitGramsMilli = measurable(unit) ? null
    : command.unitGrams !== undefined || command.unitGramsMilli !== undefined
      ? optionalMilli(command.unitGrams, command.unitGramsMilli, 'Ingresá cuántos gramos pesa una unidad.')
      : previous?.unitGramsMilli ?? null;
  const nutrition = nutritionOf(command, unit, previous?.nutrition, Boolean(unitGramsMilli));
  const subPackQtyMilli = command.subPackQty !== undefined || command.subPackQtyMilli !== undefined
    ? optionalMilli(command.subPackQty, command.subPackQtyMilli, 'Ingresá cuánto trae cada sub-paquete.')
    : previous?.subPackQtyMilli ?? null;
  assert(subPackQtyMilli === null || subPackQtyMilli <= packQtyMilli, 'Cada sub-paquete no puede traer más que el pack completo.');
  const extras = {};
  for (const [key, max] of [['ingredient', 60], ['brand', 60]]) {
    if (command[key] === undefined) continue;
    if (optional(command[key])) extras[key] = undefined;
    else {
      assert(clean(command[key], max), key === 'ingredient' ? 'El ingrediente admite hasta 60 caracteres.' : 'La marca admite hasta 60 caracteres.');
      extras[key] = command[key].trim();
    }
  }
  if (command.ean !== undefined) {
    const ean = optional(command.ean) ? null : String(command.ean).trim();
    assert(ean === null || eanPattern.test(ean), 'El código de barras (EAN) debe tener entre 8 y 14 números.');
    extras.ean = ean ?? undefined;
  }
  if (command.onList !== undefined) extras.onList = command.onList === true ? true : undefined;
  const portions = portionsOf(command.portions, previous?.portions);
  const source = command.priceSource === 'coto' ? 'coto' : 'manual';

  if (newCategory) state.categories.push({ id: categoryId, name: newCategory, scope: 'pantry', archived: false });
  let target = previous;
  const oldPrice = previous?.packPriceArsMinor;
  if (previous) {
    Object.assign(previous, { name, categoryId, unit, packQtyMilli, packPriceArsMinor, color, nutrition });
    for (const { row, key, value } of converted) row[key] = value;
  } else {
    const id = randomUUID();
    target = { id, name, categoryId, unit, packQtyMilli, packPriceArsMinor, archived: false, color, nutrition };
    state.products.push(target);
    if (initialQty !== 0) appendStock(state, id, 'initial', initialQty, date);
  }
  for (const [key, value] of Object.entries({ ...extras, unitGramsMilli, subPackQtyMilli, portions })) {
    if (value === undefined || value === null) delete target[key];
    else target[key] = value;
  }
  if (target.ingredient && target.ingredient === target.name) delete target.ingredient;
  if (command.coto !== undefined) {
    if (command.coto === null) delete target.coto;
    else {
      assert(validCoto(command.coto), 'Los datos de Coto Digital son inválidos.');
      target.coto = { ...command.coto };
    }
  }
  if (!previous || oldPrice !== packPriceArsMinor) {
    pushHistory(target, packPriceArsMinor, date, source);
  }
}

// Borrado definitivo: quita el producto, su stock y sus consumos. Los gastos ya registrados se conservan como gastos comunes.
function deleteProducts(state, command) {
  const ids = new Set(Array.isArray(command.ids) ? command.ids : [command.id]);
  assert(ids.size > 0 && ids.size <= 500 && [...ids].every(id => state.products.some(row => row.id === id)),
    'Elegí productos existentes para eliminar.');
  const entryIds = new Set(state.stockEntries.filter(row => ids.has(row.productId)).map(row => row.id));
  for (const movement of state.movements) {
    if (movement.sourceType === 'restock' && entryIds.has(movement.sourceId)) {
      movement.sourceType = 'manual';
      movement.sourceId = null;
    }
  }
  state.products = state.products.filter(row => !ids.has(row.id));
  state.stockEntries = state.stockEntries.filter(row => !ids.has(row.productId));
  const sim = state.simulation;
  sim.entries = sim.entries.filter(row => !ids.has(row.productId));
  for (const group of sim.groups ?? []) group.items = group.items.filter(row => !ids.has(row.productId));
  for (const placement of sim.placements ?? []) {
    if (placement.overrides) for (const id of ids) delete placement.overrides[id];
  }
  if (sim.muted) sim.muted = sim.muted.filter(id => !ids.has(id));
  const compras = state.settings.compras;
  if (compras?.packs) for (const id of ids) delete compras.packs['p:' + id];
  if (compras?.cart) compras.cart = compras.cart.filter(key => !ids.has(key.slice(2)));
}

function setList(state, command) {
  const ids = Array.isArray(command.ids) ? command.ids : [command.id];
  assert(ids.length > 0, 'Elegí al menos un producto.');
  for (const id of ids) {
    const product = productFor(state, id, true);
    if (command.onList === true) {
      product.onList = true;
      product.archived = false;
    } else delete product.onList;
  }
}

function setIngredient(state, command) {
  const ids = Array.isArray(command.ids) ? command.ids : [command.id];
  const name = optional(command.ingredient) ? null : nameOf(command.ingredient, 'El ingrediente admite hasta 60 caracteres.');
  assert(name === null || name.length <= 60, 'El ingrediente admite hasta 60 caracteres.');
  for (const id of ids) {
    const product = productFor(state, id, true);
    if (name === null || name === product.name) delete product.ingredient;
    else product.ingredient = name;
  }
}

// Cambio rápido de marca o variante: todos los consumos y grupos pasan a la otra presentación.
function swapVariant(state, command) {
  const from = productFor(state, command.from, true);
  const to = productFor(state, command.to);
  assert(from.id !== to.id && ingredientOf(from).localeCompare(ingredientOf(to), 'es-AR', { sensitivity: 'base' }) === 0,
    'Elegí otra variante del mismo ingrediente.');
  assert(units[from.unit][0] === units[to.unit][0], 'Las variantes deben medirse igual (peso, volumen o unidades).');
  const factor = [units[from.unit][1], units[to.unit][1]];
  const convert = qty => safeInteger(round(BigInt(qty) * factor[0], factor[1]) || 1n);
  for (const entry of [...state.simulation.entries]) {
    if (entry.productId !== from.id) continue;
    placeConsumption(state, entry, { weekday: entry.weekday, slotId: entry.slotId, productId: to.id }, convert(entry.qtyMilli), entry.active !== false);
  }
  for (const group of state.simulation.groups ?? []) {
    const moved = group.items.filter(item => item.productId === from.id);
    group.items = group.items.filter(item => item.productId !== from.id);
    for (const item of moved) {
      const existing = group.items.find(row => row.productId === to.id);
      if (existing) existing.qtyMilli = safeInteger(BigInt(existing.qtyMilli) + BigInt(convert(item.qtyMilli)));
      else group.items.push({ productId: to.id, qtyMilli: convert(item.qtyMilli) });
    }
  }
  for (const placement of state.simulation.placements ?? []) {
    if (placement.overrides && Object.hasOwn(placement.overrides, from.id)) {
      const value = placement.overrides[from.id];
      delete placement.overrides[from.id];
      placement.overrides[to.id] = value === 0 ? 0 : convert(value);
    }
  }
  if (state.simulation.muted?.includes(from.id)) state.simulation.muted = state.simulation.muted.filter(id => id !== from.id);
}

function muteProduct(state, command) {
  const id = productFor(state, command.productId, true).id;
  const muted = new Set(state.simulation.muted ?? []);
  if (command.muted === false) muted.delete(id);
  else muted.add(id);
  if (muted.size) state.simulation.muted = [...muted];
  else delete state.simulation.muted;
}

// —— Grupos de consumo ——
function groupItems(state, items) {
  assert(Array.isArray(items) && items.length > 0 && items.length <= 40, 'Agregá entre 1 y 40 productos al grupo.');
  const seen = new Map();
  for (const item of items) {
    const product = productFor(state, item.productId);
    const qtyMilli = quantityOf(item.quantity, item.qtyMilli);
    assert(positive(qtyMilli), 'Cada producto del grupo necesita una cantidad mayor a cero.');
    seen.set(product.id, safeInteger(BigInt(seen.get(product.id) ?? 0) + BigInt(qtyMilli)));
  }
  return [...seen].map(([productId, qtyMilli]) => ({ productId, qtyMilli }));
}

function groupFields(command, previous) {
  const name = nameOf(command.name, 'Ingresá un nombre de grupo de hasta 60 caracteres.');
  assert(name.length <= 60, 'Ingresá un nombre de grupo de hasta 60 caracteres.');
  const icon = command.icon ?? previous?.icon ?? groupIcons[0];
  assert(groupIcons.includes(icon), 'Elegí un ícono de la lista.');
  return { name, icon, color: colorOf(command.color, previous?.color) };
}

function saveGroup(state, command) {
  const groups = state.simulation.groups ??= [];
  const previous = command.id ? groups.find(row => row.id === command.id) : null;
  assert(!command.id || previous, 'Ese grupo ya no está disponible.');
  assert(previous || groups.length < 60, 'Podés tener hasta 60 grupos.');
  const fields = groupFields(command, previous);
  const items = groupItems(state, command.items);
  if (previous) Object.assign(previous, fields, { items });
  else groups.push({ id: randomUUID(), ...fields, items });
}

function duplicateGroup(state, command) {
  const groups = state.simulation.groups ?? [];
  const source = groups.find(row => row.id === command.id);
  assert(source, 'Ese grupo ya no está disponible.');
  assert(groups.length < 60, 'Podés tener hasta 60 grupos.');
  const name = (source.name + ' (copia)').slice(0, 60);
  groups.push({ ...structuredClone(source), id: randomUUID(), name });
}

function deleteGroup(state, command) {
  const groups = state.simulation.groups ?? [];
  assert(groups.some(row => row.id === command.id), 'Ese grupo ya no está disponible.');
  state.simulation.groups = groups.filter(row => row.id !== command.id);
  state.simulation.placements = (state.simulation.placements ?? []).filter(row => row.groupId !== command.id);
  if (!state.simulation.groups.length) delete state.simulation.groups;
  if (!state.simulation.placements.length) delete state.simulation.placements;
}

// "Guardar como grupo" desde la grilla: toma los productos de un día y franja.
function groupFromCell(state, command) {
  const weekday = asInt(command.weekday);
  const entries = state.simulation.entries.filter(row => row.weekday === weekday && row.slotId === command.slotId && row.active !== false);
  assert(entries.length, 'Ese día y franja no tienen productos para guardar como grupo.');
  saveGroup(state, { ...command, id: undefined, items: entries.map(row => ({ productId: row.productId, qtyMilli: row.qtyMilli })) });
  if (command.replace === true) {
    const group = state.simulation.groups.at(-1);
    state.simulation.entries = state.simulation.entries.filter(row => !entries.includes(row));
    placeGroup(state, { groupId: group.id, weekday, slotId: command.slotId });
  }
}

function placeGroup(state, command) {
  const group = (state.simulation.groups ?? []).find(row => row.id === command.groupId);
  assert(group, 'Elegí un grupo existente.');
  const weekday = asInt(command.weekday);
  assert(validWeekday(weekday), 'Elegí un día válido de la semana.');
  assert(state.simulation.slots.some(row => row.id === command.slotId), 'Elegí una franja horaria válida.');
  const placements = state.simulation.placements ??= [];
  const days = command.repeatDaily === true ? [1, 2, 3, 4, 5, 6, 7] : [weekday];
  for (const day of days) {
    if (placements.some(row => row.groupId === group.id && row.weekday === day && row.slotId === command.slotId)) continue;
    assert(placements.length < 400, 'Hay demasiados grupos ubicados en la semana.');
    placements.push({ id: randomUUID(), groupId: group.id, weekday: day, slotId: command.slotId });
  }
}

function placementFor(state, id) {
  const row = (state.simulation.placements ?? []).find(item => item.id === id);
  assert(row, 'Ese grupo ya no está en la semana.');
  return row;
}

// Edición puntual del grupo en un día: no toca la plantilla base.
function updatePlacement(state, command) {
  const row = placementFor(state, command.id);
  if (command.active !== undefined) {
    if (command.active === false) row.active = false;
    else delete row.active;
  }
  if (command.overrides !== undefined) {
    const group = state.simulation.groups.find(item => item.id === row.groupId);
    const overrides = {};
    for (const [productId, value] of Object.entries(command.overrides ?? {})) {
      const base = group.items.find(item => item.productId === productId);
      assert(base, 'Solo podés ajustar productos del grupo.');
      const qtyMilli = typeof value === 'number' ? value : quantityOf(value);
      assert(nonnegative(qtyMilli), 'Ingresá cantidades mayores o iguales a cero.');
      if (qtyMilli !== base.qtyMilli) overrides[productId] = qtyMilli;
    }
    if (Object.keys(overrides).length) row.overrides = overrides;
    else delete row.overrides;
  }
}

function deletePlacement(state, command) {
  placementFor(state, command.id);
  state.simulation.placements = state.simulation.placements.filter(row => row.id !== command.id);
  if (!state.simulation.placements.length) delete state.simulation.placements;
}

// Asistente: aplica una semana propuesta (reemplaza o suma a los consumos actuales).
function applyPlan(state, command) {
  assert(Array.isArray(command.entries) && command.entries.length > 0 && command.entries.length <= 400, 'La propuesta está vacía.');
  if (command.replace === true) state.simulation.entries = [];
  for (const row of command.entries) addConsumption(state, { ...row, active: true });
}

// Precio de Coto Digital: vincula el producto y guarda el precio sin borrar el historial.
function cotoPrice(state, command, date) {
  const product = productFor(state, command.id, true);
  assert(validCoto(command.coto) && command.coto, 'Los datos de Coto Digital son inválidos.');
  product.coto = { ...command.coto };
  if (command.updatePrice === true) {
    const price = command.priceMinor ?? command.coto.listMinor;
    assert(positive(price), 'El precio de Coto no es válido.');
    product.packPriceArsMinor = price;
    pushHistory(product, price, date, 'coto');
  }
}

function archiveProduct(state, command) {
  productFor(state, command.id, true).archived = command.archived !== false;
}

function adjustStock(state, command, date) {
  const product = productFor(state, command.id);
  const actual = quantityOf(command.quantity, command.quantityMilli, 'Ingresá un stock mayor o igual a cero.');
  const operationDate = stockDate(command, date);
  const current = physicalStocks(state).get(product.id) ?? 0n;
  const delta = safeInteger(BigInt(actual) - current);
  if (delta !== 0) appendStock(state, product.id, 'adjustment', delta, operationDate);
}

function quickConsumption(product, stock) {
  const step = quickUnitsMilli[product.unit];
  return stock < step ? stock : step;
}

function consumeStock(state, command, date) {
  const product = productFor(state, command.id);
  const stock = physicalStocks(state).get(product.id) ?? 0n;
  const amount = quickConsumption(product, stock);
  assert(amount > 0n, 'No queda stock para descontar.');
  appendStock(state, product.id, 'adjustment', -Number(amount), date);
}

function restock(state, command, date, quote) {
  const product = productFor(state, command.id);
  const requestId = command.requestId;
  if (requestId != null) {
    assert(typeof requestId === 'string' && requestPattern.test(requestId), 'La referencia de compra es inválida.');
    const duplicate = state.stockEntries.find(entry => entry.id === requestId);
    if (duplicate) {
      assert(duplicate.type === 'restock' && duplicate.productId === product.id, 'La referencia ya corresponde a otra compra.');
      return;
    }
  }
  const packs = asInt(command.packCount);
  assert(positive(packs), 'Ingresá una cantidad entera de packs mayor a cero.');
  const operationDate = stockDate(command, date);
  const delta = safeInteger(BigInt(product.packQtyMilli) * BigInt(packs));
  safeInteger((physicalStocks(state).get(product.id) ?? 0n) + BigInt(delta));
  const recordExpense = command.recordExpense === true;
  const purchaseCurrency = recordExpense ? walletCurrency(state, command.walletId) : 'ARS';
  let note = product.name;
  if (recordExpense) {
    assert(purchaseCurrency, 'Elegí una billetera para el gasto.');
    assert(state.categories.some(row => row.id === command.categoryId && row.scope === 'expense' && !row.archived),
      'Elegí una categoría de gasto.');
    if (!optional(command.note)) {
      assert(clean(command.note, 240), 'La nota admite hasta 240 caracteres.');
      note = command.note.trim();
    }
  }
  const hasTotal = !optional(command.total) || command.totalMinor != null;
  assert(hasTotal || purchaseCurrency === 'ARS', 'Ingresá el importe real pagado en dólares.');
  const total = hasTotal ? moneyOf(command.total, command.totalMinor)
    : safeInteger(BigInt(product.packPriceArsMinor) * BigInt(packs));
  assert(!recordExpense || total > 0, 'Para registrar un gasto, ingresá un importe mayor a cero.');
  const rate4 = purchaseCurrency === 'USD' && validRate(quote?.buyRate4) ? quote.buyRate4 : null;
  let nextPrice = product.packPriceArsMinor;
  if (command.updatePrice === true) {
    assert(purchaseCurrency === 'ARS' || rate4, 'Hace falta una cotización MEP para guardar el nuevo precio en ARS.');
    const amount = BigInt(total) * (purchaseCurrency === 'ARS' ? SCALE : BigInt(rate4));
    nextPrice = safeInteger(round(amount, SCALE * BigInt(packs)));
  }
  const id = requestId || randomUUID();
  const expenseMovementId = recordExpense ? randomUUID() : null;
  if (recordExpense) {
    state.movements.push({
      id: expenseMovementId, type: 'expense', walletId: command.walletId, categoryId: command.categoryId,
      amountMinor: total, date: operationDate, note, recordedRate4: rate4,
      sourceType: 'restock', sourceId: id, createdAt: new Date().toISOString()
    });
  }
  appendStock(state, product.id, 'restock', delta, operationDate, {
    id, packCount: packs, purchaseCurrency, purchaseTotalMinor: total, stockPriceRate4: rate4, expenseMovementId
  });
  if (nextPrice !== product.packPriceArsMinor) pushHistory(product, nextPrice, operationDate, 'compra');
  product.packPriceArsMinor = nextPrice;
}

function saveSlot(state, command) {
  const name = nameOf(command.name, 'Ingresá un nombre de franja de hasta 100 caracteres.');
  assert(typeof command.time === 'string' && timePattern.test(command.time), 'Ingresá una hora válida.');
  if (!command.id) {
    state.simulation.slots.push({ id: randomUUID(), name, time: command.time });
    return;
  }
  const slot = state.simulation.slots.find(row => row.id === command.id);
  assert(slot, 'La franja horaria ya no está disponible.');
  Object.assign(slot, { name, time: command.time });
}

function deleteSlot(state, command) {
  const index = state.simulation.slots.findIndex(row => row.id === command.id);
  assert(index >= 0, 'La franja horaria ya no está disponible.');
  state.simulation.slots.splice(index, 1);
  state.simulation.entries = state.simulation.entries.filter(row => row.slotId !== command.id);
}

function setConsumption(state, command) {
  const productId = productFor(state, command.productId).id;
  const weekday = asInt(command.weekday);
  assert(validWeekday(weekday), 'Elegí un día válido de la semana.');
  const { slotId } = command;
  assert(state.simulation.slots.some(row => row.id === slotId), 'Elegí una franja horaria válida.');
  const qtyMilli = quantityOf(command.quantity, command.qtyMilli);
  const entries = state.simulation.entries;
  const days = command.repeatDaily === true ? [1, 2, 3, 4, 5, 6, 7] : [weekday];
  for (const day of days) {
    const index = entries.findIndex(row => row.weekday === day && row.slotId === slotId && row.productId === productId);
    if (index < 0 && qtyMilli > 0) entries.push({ id: randomUUID(), weekday: day, slotId, productId, qtyMilli });
    else if (index >= 0 && qtyMilli === 0) entries.splice(index, 1);
    else if (index >= 0) entries[index].qtyMilli = qtyMilli;
  }
}

function consumptionEntry(state, id) {
  const entry = state.simulation.entries.find(row => row.id === id);
  assert(entry, 'Ese consumo ya no está en el simulador.');
  return entry;
}

function consumptionPosition(state, { productId, weekday, slotId }) {
  const product = productFor(state, productId).id;
  const day = asInt(weekday);
  assert(validWeekday(day), 'Elegí un día válido de la semana.');
  assert(state.simulation.slots.some(row => row.id === slotId), 'Elegí una franja horaria válida.');
  return { weekday: day, slotId, productId: product };
}

// Ubica un consumo; si ya hay otro del mismo producto en ese día y franja, suma las cantidades.
function placeConsumption(state, source, position, qtyMilli, active) {
  const entries = state.simulation.entries;
  const target = entries.find(row => row !== source && row.weekday === position.weekday &&
    row.slotId === position.slotId && row.productId === position.productId);
  let row = target;
  if (target) {
    target.qtyMilli = safeInteger(BigInt(target.qtyMilli) + BigInt(qtyMilli));
    if (source) entries.splice(entries.indexOf(source), 1);
  } else if (source) {
    row = Object.assign(source, position, { qtyMilli });
  } else {
    row = { id: randomUUID(), ...position, qtyMilli };
    entries.push(row);
  }
  if (active === false && !target) row.active = false;
  else if (active !== false) delete row.active;
}

function updateConsumption(state, command) {
  const entry = consumptionEntry(state, command.id);
  const qtyMilli = quantityOf(command.quantity, command.qtyMilli);
  if (qtyMilli === 0) {
    state.simulation.entries.splice(state.simulation.entries.indexOf(entry), 1);
    return;
  }
  const position = consumptionPosition(state, {
    productId: command.productId ?? entry.productId, weekday: command.weekday ?? entry.weekday, slotId: command.slotId ?? entry.slotId
  });
  const active = command.active === undefined ? entry.active !== false : command.active === true;
  placeConsumption(state, entry, position, qtyMilli, active);
}

function addConsumption(state, command) {
  const position = consumptionPosition(state, command);
  const qtyMilli = quantityOf(command.quantity, command.qtyMilli);
  assert(positive(qtyMilli), 'Ingresá una cantidad mayor a cero.');
  placeConsumption(state, null, position, qtyMilli, command.active !== false);
}

function toggleConsumption(state, command) {
  const entry = consumptionEntry(state, command.id);
  if (command.active === false) entry.active = false;
  else delete entry.active;
}

function deleteConsumption(state, command) {
  const entry = consumptionEntry(state, command.id);
  state.simulation.entries.splice(state.simulation.entries.indexOf(entry), 1);
}

const actions = {
  'save-product': saveProduct, 'archive-product': archiveProduct, 'adjust-stock': adjustStock,
  restock, 'consume-stock': consumeStock, 'save-slot': saveSlot, 'delete-slot': deleteSlot, 'set-consumption': setConsumption,
  'update-consumption': updateConsumption, 'add-consumption': addConsumption,
  'toggle-consumption': toggleConsumption, 'delete-consumption': deleteConsumption,
  'delete-products': deleteProducts, 'set-list': setList, 'set-ingredient': setIngredient, 'swap-variant': swapVariant,
  'mute-product': muteProduct, 'save-group': saveGroup, 'duplicate-group': duplicateGroup, 'delete-group': deleteGroup,
  'group-from-cell': groupFromCell, 'place-group': placeGroup, 'update-placement': updatePlacement,
  'delete-placement': deletePlacement, 'apply-plan': applyPlan, 'coto-price': cotoPrice
};

function applyPantry(state, command, { date, quote }) {
  assert(command && Object.hasOwn(actions, command.kind) && validDate(date), 'La operación de despensa no es válida.');
  actions[command.kind](state, command, date, quote);
}

function checkedRows(rows, check, message) {
  assert(Array.isArray(rows), message);
  const ids = new Map();
  for (const row of rows) {
    assert(clean(row?.id, 100) && !ids.has(row.id) && check(row), message);
    ids.set(row.id, row);
  }
  return ids;
}

function validatePantry(state) {
  const categories = new Set(state.categories.filter(row => row.scope === 'pantry').map(row => row.id));
  const products = checkedRows(state.products, row => clean(row.name, 100) && categories.has(row.categoryId) &&
    validUnit(row.unit) && positive(row.packQtyMilli) && nonnegative(row.packPriceArsMinor) && typeof row.archived === 'boolean' &&
    validColor(row.color) && validNutrition(row.nutrition, row.unit, positive(row.unitGramsMilli)) && validProductExtras(row),
  'Hay un producto inválido en la despensa.');
  const entries = checkedRows(state.stockEntries, row => {
    if (!products.has(row.productId) || !validDate(row.date) || !Number.isSafeInteger(row.deltaQtyMilli) || row.deltaQtyMilli === 0) return false;
    const noPurchase = row.packCount === null && row.purchaseCurrency === null && row.purchaseTotalMinor === null &&
      row.stockPriceRate4 === null && row.expenseMovementId === null;
    if (row.type === 'initial') return row.deltaQtyMilli > 0 && noPurchase;
    if (row.type === 'adjustment') return noPurchase;
    return row.type === 'restock' && row.deltaQtyMilli > 0 && positive(row.packCount) &&
      (row.purchaseCurrency === 'USD' || row.purchaseCurrency === 'ARS') && nonnegative(row.purchaseTotalMinor) &&
      (row.stockPriceRate4 === null || (row.purchaseCurrency === 'USD' && validRate(row.stockPriceRate4))) &&
      (row.expenseMovementId === null || (positive(row.purchaseTotalMinor) && clean(row.expenseMovementId, 100)));
  }, 'Hay un movimiento de stock inválido.');
  for (const pool of physicalStocks(state).values()) {
    assert(nonnegative(Number(pool)), 'El stock real no puede ser negativo ni exceder el máximo admitido.');
  }
  const linked = new Set();
  for (const movement of state.movements) {
    if (movement.sourceType !== 'restock') continue;
    const entry = entries.get(movement.sourceId);
    assert(entry?.type === 'restock' && !linked.has(entry.id) && movement.type === 'expense' &&
      movement.id === entry.expenseMovementId && movement.date === entry.date && movement.amountMinor === entry.purchaseTotalMinor &&
      walletCurrency(state, movement.walletId) === entry.purchaseCurrency &&
      (entry.stockPriceRate4 === null || movement.recordedRate4 === entry.stockPriceRate4),
    'Hay un gasto de reposición sin su entrada de stock correspondiente.');
    linked.add(entry.id);
  }
  assert([...entries.values()].every(row => row.expenseMovementId === null || linked.has(row.id)),
    'Hay una entrada de reposición sin su gasto vinculado.');
  const slots = checkedRows(state.simulation?.slots, row => clean(row.name, 100) &&
    typeof row.time === 'string' && timePattern.test(row.time), 'Hay una franja horaria inválida.');
  const positions = new Set();
  checkedRows(state.simulation.entries, row => {
    const position = row.weekday + '/' + row.slotId + '/' + row.productId;
    if (positions.has(position)) return false;
    positions.add(position);
    return products.has(row.productId) && slots.has(row.slotId) && validWeekday(row.weekday) && positive(row.qtyMilli) &&
      (row.active === undefined || typeof row.active === 'boolean');
  }, 'Hay un consumo simulado inválido o duplicado.');
  const sim = state.simulation;
  assert(sim.muted === undefined || (Array.isArray(sim.muted) && sim.muted.every(id => products.has(id))), 'Hay un producto silenciado inválido.');
  const groups = sim.groups === undefined ? new Map() : checkedRows(sim.groups, row => clean(row.name, 60) && groupIcons.includes(row.icon) &&
    validColor(row.color) && Array.isArray(row.items) && row.items.length <= 40 &&
    new Set(row.items.map(item => item.productId)).size === row.items.length &&
    row.items.every(item => products.has(item.productId) && positive(item.qtyMilli)), 'Hay un grupo de consumo inválido.');
  if (sim.placements !== undefined) {
    checkedRows(sim.placements, row => groups.has(row.groupId) && slots.has(row.slotId) && validWeekday(row.weekday) &&
      (row.active === undefined || row.active === false) &&
      (row.overrides === undefined || (row.overrides && typeof row.overrides === 'object' && Object.entries(row.overrides).every(([id, qty]) =>
        groups.get(row.groupId).items.some(item => item.productId === id) && nonnegative(qty)))),
    'Hay un grupo ubicado en la semana que es inválido.');
  }
}

// Consumos efectivos de la semana: productos sueltos + grupos ubicados (con sus ajustes del día), sin los silenciados.
function effectiveEntries(simulation, { includeMuted = false } = {}) {
  const muted = new Set(includeMuted ? [] : simulation.muted ?? []);
  const rows = simulation.entries.filter(row => row.active !== false && !muted.has(row.productId))
    .map(row => ({ weekday: row.weekday, slotId: row.slotId, productId: row.productId, qtyMilli: row.qtyMilli, source: 'entry' }));
  const groups = new Map((simulation.groups ?? []).map(row => [row.id, row]));
  for (const placement of simulation.placements ?? []) {
    const group = groups.get(placement.groupId);
    if (!group || placement.active === false) continue;
    for (const item of group.items) {
      const qtyMilli = placement.overrides?.[item.productId] ?? item.qtyMilli;
      if (qtyMilli > 0 && !muted.has(item.productId)) {
        rows.push({ weekday: placement.weekday, slotId: placement.slotId, productId: item.productId, qtyMilli, source: 'group', groupId: group.id });
      }
    }
  }
  return rows;
}

function nextMonth(date) {
  const target = new Date(date);
  target.setUTCDate(1);
  target.setUTCMonth(target.getUTCMonth() + 1);
  const last = new Date(target);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  target.setUTCDate(Math.min(date.getUTCDate(), last.getUTCDate()));
  return target;
}

function byProductAndDay(simulation, options) {
  const slots = new Map(simulation.slots.map(row => [row.id, row]));
  const byProduct = new Map();
  for (const entry of effectiveEntries(simulation, options)) {
    if (!byProduct.has(entry.productId)) byProduct.set(entry.productId, new Map());
    const days = byProduct.get(entry.productId);
    if (!days.has(entry.weekday)) days.set(entry.weekday, []);
    days.get(entry.weekday).push({ ...entry, slot: slots.get(entry.slotId) });
  }
  for (const days of byProduct.values()) {
    for (const list of days.values()) list.sort((a, b) => a.slot.time.localeCompare(b.slot.time));
  }
  return byProduct;
}

function projectQuantity(days, start, end) {
  let sum = 0n;
  for (let date = start; date <= end; date = byDays(date, 1)) {
    for (const item of days.get(weekdayFor(date)) ?? []) sum += BigInt(item.qtyMilli);
  }
  return sum;
}

function costEstimate(product, stock, consumption) {
  const missing = consumption > stock ? consumption - stock : 0n;
  const qtyPerPack = BigInt(product.packQtyMilli);
  const packsToBuy = (missing + qtyPerPack - 1n) / qtyPerPack;
  const price = BigInt(product.packPriceArsMinor);
  return {
    qtyMilli: Number(consumption), costConsumedArsMinor: Number(round(consumption * price, qtyPerPack)),
    replenishmentArsMinor: Number(packsToBuy * price), packsToBuy: Number(packsToBuy)
  };
}

function firstDepletion(days, start, stock, weekly) {
  if (weekly === 0n) return null;
  const skippedWeeks = stock > 0n ? (stock - 1n) / weekly : 0n;
  let available = stock - skippedWeeks * weekly;
  let date = byDays(start, Number(skippedWeeks * 7n));
  if (!Number.isFinite(date.valueOf()) || date.getUTCFullYear() > 9999) return null;
  for (let offset = 0; offset < 7; offset++, date = byDays(date, 1)) {
    for (const item of days.get(weekdayFor(date)) ?? []) {
      const qty = BigInt(item.qtyMilli);
      if (qty >= available) return { date: iso(date), slotId: item.slotId, slotName: item.slot.name,
        time: item.slot.time, insufficient: qty > available };
      available -= qty;
    }
  }
  return null;
}

function stockMetrics(product, stock, weekly) {
  const pack = BigInt(product.packQtyMilli);
  const price = BigInt(product.packPriceArsMinor);
  const availableWeekUnits = stock * 7n;
  const belowFiveDays = weekly > 0n && availableWeekUnits < weekly * 5n;
  const critical = stock === 0n || (weekly > 0n && availableWeekUnits < weekly);
  const needsRestock = belowFiveDays || stock * 4n < pack;
  const fiveDays = (weekly * 5n + 6n) / 7n;
  const target = pack > fiveDays ? pack : fiveDays;
  const packsNeeded = needsRestock ? (target - stock + pack - 1n) / pack : 0n;
  return {
    autonomyDays: weekly === 0n ? null : Number(availableWeekUnits) / Number(weekly),
    stockLevel: critical ? 'critical' : needsRestock ? 'low' : 'ok',
    stockValueArsMinor: Number(round(stock * price, pack)),
    restockPackCount: Number(packsNeeded),
    restockArsMinor: Number(packsNeeded * price),
    quickConsumptionQtyMilli: Number(quickConsumption(product, stock))
  };
}

function nutritionProjection(state, products, start) {
  const byId = new Map(products.map(row => [row.id, row]));
  const missing = new Set();
  let tracked = false;
  const days = [];
  for (let offset = 0; offset < 7; offset++) {
    const day = byDays(start, offset);
    const weekday = weekdayFor(day);
    const totals = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
    for (const entry of effectiveEntries(state.simulation)) {
      const product = byId.get(entry.productId);
      if (entry.weekday !== weekday || !product || product.archived) continue;
      if (!product.nutrition) {
        missing.add(product.name);
        continue;
      }
      tracked = true;
      const factor = nutritionFactor(product, entry.qtyMilli);
      for (const key of nutrients) {
        const value = product.nutrition[key + '10'];
        if (value !== null) totals[key] += value / 10 * factor;
      }
    }
    days.push({ date: iso(day), weekday, ...totals });
  }
  const total = Object.fromEntries(nutrients.map(key => [key, days.reduce((sum, row) => sum + row[key], 0)]));
  const average = Object.fromEntries(nutrients.map(key => [key, total[key] / 7]));
  return { days, total, average, tracked, missingProducts: [...missing].sort((a, b) => a.localeCompare(b, 'es-AR')) };
}

function pantryView(state, date) {
  const stocks = physicalStocks(state);
  const categories = new Map(state.categories.filter(row => row.scope === 'pantry').map(row => [row.id, row.name]));
  const muted = new Set(state.simulation.muted ?? []);
  const products = state.products.map(row => {
    const stockQtyMilli = Number(stocks.get(row.id) ?? 0n);
    return {
      ...row, categoryName: categories.get(row.categoryId), stockQtyMilli,
      unitPriceArsMinor: row.packPriceArsMinor * 1000 / row.packQtyMilli,
      state: productState(row, stockQtyMilli), ingredientName: ingredientOf(row), muted: muted.has(row.id)
    };
  });
  const daysByProduct = byProductAndDay(state.simulation, { includeMuted: true });
  const now = fromDate(date);
  const start = byDays(now, 1);
  const weekEnd = byDays(now, 7);
  const monthEnd = nextMonth(now);
  const estimates = [];
  for (const product of products) {
    if (product.archived) continue;
    const days = daysByProduct.get(product.id) ?? new Map();
    const stock = BigInt(product.stockQtyMilli);
    const weekly = projectQuantity(days, start, weekEnd);
    const monthly = projectQuantity(days, start, monthEnd);
    Object.assign(product, stockMetrics(product, stock, weekly));
    estimates.push({
      productId: product.id, week: costEstimate(product, stock, weekly), month: costEstimate(product, stock, monthly),
      packDurationDays: weekly === 0n ? null : product.packQtyMilli * 7 / Number(weekly),
      depletion: firstDepletion(days, start, stock, weekly), muted: product.muted
    });
  }
  const counted = estimates.filter(row => !row.muted);
  const summarize = (period, end) => ({
    startDate: iso(start), endDate: iso(end),
    costConsumedArsMinor: counted.reduce((total, row) => total + row[period].costConsumedArsMinor, 0),
    replenishmentArsMinor: counted.reduce((total, row) => total + row[period].replenishmentArsMinor, 0)
  });
  const dashboard = { stockValueArsMinor: 0, lowStockCount: 0, restockArsMinor: 0 };
  for (const product of products) {
    if (product.archived) continue;
    dashboard.stockValueArsMinor += product.stockValueArsMinor;
    if (product.stockLevel !== 'ok') dashboard.lowStockCount++;
    dashboard.restockArsMinor += product.restockArsMinor;
  }
  const counts = { stock: 0, reference: 0, list: 0, archived: 0 };
  for (const product of products) counts[product.state]++;
  return { products, dashboard, counts, groupIcons,
    simulation: { slots: state.simulation.slots, entries: state.simulation.entries, groups: state.simulation.groups ?? [],
      placements: state.simulation.placements ?? [], muted: state.simulation.muted ?? [] },
    projection: { week: summarize('week', weekEnd), month: summarize('month', monthEnd), products: estimates,
      nutrition: nutritionProjection(state, products, start) } };
}

module.exports = { initialSimulation, applyPantry, pantryView, validatePantry, appendStock, productFor, productState,
  ingredientOf, effectiveEntries, groupIcons, pushHistory, physicalStocks };

    },
    "src/domain/cotizaciones.js": function (module, exports, require) {
const { validRate, validTime, arcEquivalent } = require('./finanzas');

// Fuentes de cotización por cuenta en dólares. El MEP sigue el modo (automático o manual) de Ajustes.
const sources = { cripto: 'Cripto', mep: 'MEP', blue: 'Blue', oficial: 'Oficial', manual: 'Valor manual' };
const casas = { cripto: 'cripto', mep: 'bolsa', blue: 'blue', oficial: 'oficial' };

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const usdWallets = state => state.wallets.filter(wallet => wallet.currency === 'USD').map(wallet => wallet.id);
const validEntry = entry => entry && validRate(entry.buyRate4) && validRate(entry.sellRate4) && validTime(entry.sourceUpdatedAt);

function validateQuotes(state) {
  const config = state.settings?.walletQuotes;
  if (config !== undefined) {
    const allowed = new Set(usdWallets(state));
    assert(config && typeof config === 'object' && !Array.isArray(config) && Object.entries(config).every(([id, row]) =>
      allowed.has(id) && row && Object.hasOwn(sources, row.source) &&
      (row.manualRate4 === null || validRate(row.manualRate4)) &&
      (row.manualUpdatedAt === null || validTime(row.manualUpdatedAt)) &&
      (row.source !== 'manual' || (validRate(row.manualRate4) && validTime(row.manualUpdatedAt)))),
    'La cotización elegida para una cuenta en dólares es inválida.');
  }
  const cache = state.settings?.cotizaciones;
  if (cache !== undefined) {
    const names = new Set(Object.values(casas));
    assert(cache && validTime(cache.fetchedAt) && cache.cache && typeof cache.cache === 'object' &&
      Object.entries(cache.cache).every(([name, entry]) => names.has(name) && validEntry(entry)),
    'Las cotizaciones guardadas son inválidas.');
  }
}

function setWalletQuote(state, command, now = new Date()) {
  assert(usdWallets(state).includes(command.walletId), 'Elegí una cuenta en dólares.');
  assert(Object.hasOwn(sources, command.source), 'Elegí cómo se cotiza la cuenta.');
  const previous = state.settings.walletQuotes?.[command.walletId];
  const row = { source: command.source, manualRate4: previous?.manualRate4 ?? null, manualUpdatedAt: previous?.manualUpdatedAt ?? null };
  if (command.source === 'manual') {
    assert(validRate(command.rate4), 'Ingresá un valor manual mayor a cero.');
    row.manualRate4 = command.rate4;
    row.manualUpdatedAt = now.toISOString();
  }
  state.settings.walletQuotes = { ...(state.settings.walletQuotes ?? {}), [command.walletId]: row };
}

// Tasa efectiva de una cuenta en dólares. `mep` es la cotización MEP vigente (automática o manual).
function walletQuote(state, walletId, mep) {
  const config = state.settings.walletQuotes?.[walletId] ?? { source: 'mep' };
  const label = sources[config.source];
  if (config.source === 'mep') return { source: 'mep', label, status: mep.source, buyRate4: mep.buyRate4, sellRate4: mep.sellRate4, updatedAt: mep.updatedAt };
  if (config.source === 'manual') {
    return { source: 'manual', label, status: 'manual', buyRate4: config.manualRate4, sellRate4: config.manualRate4, updatedAt: config.manualUpdatedAt };
  }
  const entry = state.settings.cotizaciones?.cache?.[casas[config.source]];
  if (!entry) return { source: config.source, label, status: 'missing', buyRate4: null, sellRate4: null, updatedAt: null };
  return { source: config.source, label, status: 'cache', buyRate4: entry.buyRate4, sellRate4: entry.sellRate4, updatedAt: entry.sourceUpdatedAt };
}

// Convierte la respuesta de DolarApi (/v1/dolares) en una caché con las casas que usa Indep.
function parseQuotes(input) {
  assert(Array.isArray(input), 'DolarApi devolvió un formato inesperado.');
  const wanted = new Set(Object.values(casas));
  const cache = {};
  for (const row of input) {
    if (!wanted.has(row?.casa) || row.moneda !== 'USD') continue;
    const entry = {
      buyRate4: typeof row.compra === 'number' ? Math.round(row.compra * 10000) : NaN,
      sellRate4: typeof row.venta === 'number' ? Math.round(row.venta * 10000) : NaN,
      sourceUpdatedAt: typeof row.fechaActualizacion === 'string' && Number.isFinite(Date.parse(row.fechaActualizacion))
        ? new Date(row.fechaActualizacion).toISOString() : null
    };
    if (validEntry(entry)) cache[row.casa] = entry;
  }
  assert(Object.keys(cache).length > 0, 'DolarApi no devolvió cotizaciones válidas.');
  return cache;
}

function toPesos(amountMinor, currency, rate4) {
  return currency === 'USD' ? arcEquivalent(amountMinor, rate4) : amountMinor;
}

module.exports = { sources, casas, validateQuotes, setWalletQuote, walletQuote, parseQuotes, toPesos };

    },
    "src/domain/proyeccion.js": function (module, exports, require) {
const { toPesos } = require('./cotizaciones');

const monthEnd = date => {
  const [year, month] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
};
const plain = note => (note ?? '').replace(/[*_]/g, '').trim().slice(0, 60).toLowerCase();

// Movimientos "fijos" (se repiten todos los meses) que todavía no se cargaron este mes.
function pendingRecurring(state, date) {
  const monthStart = date.slice(0, 7) + '-01';
  const latest = new Map();
  for (const row of state.movements) {
    if (row.recurring !== true || row.sourceType !== 'manual' || !['income', 'expense'].includes(row.type)) continue;
    const key = [row.type, row.walletId, row.categoryId, plain(row.note)].join('|');
    if (!latest.has(key) || latest.get(key).date < row.date) latest.set(key, row);
  }
  return [...latest.values()].filter(row => row.date < monthStart);
}

/*
 * Proyectado fin de mes = total consolidado + ingresos pendientes del mes − gastos fijos pendientes del mes.
 * Ingresos pendientes: cobros sin confirmar con fecha hasta fin de mes y fijos de ingreso aún no cargados.
 * Gastos fijos: suscripciones y recordatorios que vencen hasta fin de mes y fijos de gasto aún no cargados.
 */
function monthProjection(state, date, { consolidatedMinor, rate4, agenda }) {
  const last = monthEnd(date);
  const currency = id => state.wallets.find(wallet => wallet.id === id)?.currency;
  const income = [];
  const fixed = [];
  let missingRate = false;
  const add = (list, name, amountMinor, walletCurrency, due) => {
    const pesos = toPesos(amountMinor, walletCurrency, rate4);
    if (pesos === null || amountMinor === null) {
      missingRate = true;
      return;
    }
    list.push({ name, amountMinor: pesos, date: due });
  };
  for (const row of agenda.receivables) {
    if (row.status === 'pending' && row.dueDate && row.dueDate <= last) add(income, row.name, row.amountMinor, currency(row.walletId), row.dueDate);
  }
  for (const row of agenda.subscriptions) {
    if (row.active && row.nextDue && row.nextDue <= last) add(fixed, row.name, row.estimatedMinor, row.estimateCurrency, row.nextDue);
  }
  for (const row of agenda.reminders) {
    if (row.active && row.nextDue && row.nextDue <= last) add(fixed, row.name, row.estimatedMinor, currency(row.walletId), row.nextDue);
  }
  // Cuotas de objetivos que vencen hasta fin de mes.
  for (const row of state.settings.objetivos?.installments ?? []) {
    if (!row.paid && row.dueDate <= last) add(fixed, row.name, row.amountMinor, currency(row.walletId), row.dueDate);
  }
  for (const row of pendingRecurring(state, date)) {
    const name = plain(row.note) || (state.categories.find(category => category.id === row.categoryId)?.name ?? 'Fijo');
    add(row.type === 'income' ? income : fixed, name, row.amountMinor, currency(row.walletId), null);
  }
  const incomeMinor = income.reduce((sum, row) => sum + row.amountMinor, 0);
  const fixedMinor = fixed.reduce((sum, row) => sum + row.amountMinor, 0);
  return {
    endDate: last, incomeMinor, fixedMinor, income, fixed, missingRate,
    projectedMinor: consolidatedMinor === null ? null : consolidatedMinor + incomeMinor - fixedMinor
  };
}

module.exports = { monthProjection, pendingRecurring };

    },
    "src/domain/compras.js": function (module, exports, require) {
const { randomUUID } = require('node:crypto');
const { parseDecimal, validDate, applyFinance } = require('./finanzas');
const { appendStock, productFor } = require('./despensa');
const { usedThisMonth, weekdayOf } = require('./descuentos');

// Planificador de compra mensual ("Voy a comprar"). Vive en settings.compras y es 100% opcional.
const DAY = 86400000;
const scopes = ['missing', 'month'];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const text = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const positive = value => Number.isSafeInteger(value) && value > 0;
const nonnegative = value => Number.isSafeInteger(value) && value >= 0;
const iso = date => date.toISOString().slice(0, 10);
const parse = date => new Date(date + 'T00:00:00Z');
const addDays = (date, days) => iso(new Date(parse(date).valueOf() + days * DAY));
const daysBetween = (from, to) => Math.round((parse(to) - parse(from)) / DAY);

function defaults() {
  return { schedule: { mode: 'day', day: 1, ruleId: null }, scope: 'missing', shippingMinor: 0, ruleId: null, extras: [], packs: {}, cart: [] };
}

function config(state) {
  return { ...defaults(), ...(state.settings.compras ?? {}) };
}

function validExtra(row) {
  return row && text(row.id, 100) && text(row.name, 120) && positive(row.packs) && row.packs <= 999 && nonnegative(row.priceMinor) &&
    (row.promo === undefined || row.promo === null || text(row.promo, 160)) &&
    (row.image === undefined || row.image === null || (typeof row.image === 'string' && /^https:\/\/static\.cotodigital3?\.com\.ar\//.test(row.image)));
}

function validateShopping(state) {
  const row = state.settings?.compras;
  if (row === undefined) return;
  const rules = new Set((state.settings.descuentos ?? []).map(rule => rule.id));
  const ids = new Set();
  assert(row && typeof row === 'object' && row.schedule && ['day', 'discount'].includes(row.schedule.mode) &&
    Number.isInteger(row.schedule.day) && row.schedule.day >= 1 && row.schedule.day <= 31 &&
    (row.schedule.ruleId === null || rules.has(row.schedule.ruleId)) && scopes.includes(row.scope) &&
    nonnegative(row.shippingMinor) && (row.ruleId === null || rules.has(row.ruleId)) &&
    Array.isArray(row.extras) && row.extras.length <= 200 && row.extras.every(extra => validExtra(extra) && !ids.has(extra.id) && ids.add(extra.id)) &&
    row.packs && typeof row.packs === 'object' && Object.values(row.packs).every(value => positive(value) && value <= 999) &&
    Array.isArray(row.cart) && row.cart.every(key => typeof key === 'string' && /^[px]:/.test(key)),
  'El planificador de compras tiene datos inválidos.');
}

// Próxima fecha de compra: día fijo del mes o el próximo día con descuento de la billetera elegida.
function nextShoppingDate(state, date) {
  const { schedule } = config(state);
  if (!state.settings.compras) return null;
  if (schedule.mode === 'discount') {
    const rule = (state.settings.descuentos ?? []).find(row => row.id === schedule.ruleId && row.active);
    if (!rule) return null;
    for (let offset = 0; offset < 8; offset++) {
      const candidate = addDays(date, offset);
      if (rule.weekdays.includes(weekdayOf(candidate))) return candidate;
    }
    return null;
  }
  const [year, month] = date.split('-').map(Number);
  for (const shift of [0, 1]) {
    const last = new Date(Date.UTC(year, month - 1 + shift + 1, 0)).getUTCDate();
    const candidate = iso(new Date(Date.UTC(year, month - 1 + shift, Math.min(schedule.day, last))));
    if (candidate >= date) return candidate;
  }
  return null;
}

function countdown(date, next) {
  if (!next) return null;
  const days = daysBetween(date, next);
  return { days, label: days === 0 ? 'Hoy toca compra' : days === 1 ? 'Mañana toca compra' : 'Próxima compra en ' + days + ' días' };
}

function packsFor(estimate, product, scope) {
  if (scope === 'month') return Math.ceil(estimate.month.qtyMilli / product.packQtyMilli);
  return estimate.month.packsToBuy;
}

/*
 * Lista dividida: 1) Reposición del Simulador (automática, en paquetes enteros, contra el stock real).
 * 2) Extras y varios: productos marcados "Voy a comprar" y renglones libres (limpieza, higiene, etc.).
 */
function shoppingView(state, date, pantry) {
  const cfg = config(state);
  const cart = new Set(cfg.cart);
  const byId = new Map(pantry.products.map(row => [row.id, row]));
  const line = (key, base) => {
    const packs = cfg.packs[key] ?? base.packs;
    return { ...base, key, packs, totalMinor: packs * base.priceMinor, inCart: cart.has(key) };
  };
  const auto = [];
  for (const estimate of pantry.projection.products) {
    const product = byId.get(estimate.productId);
    if (!product || product.archived || estimate.muted) continue;
    const packs = packsFor(estimate, product, cfg.scope);
    if (packs <= 0) continue;
    auto.push(line('p:' + product.id, {
      productId: product.id, name: product.name, unit: product.unit, packQtyMilli: product.packQtyMilli, packs,
      priceMinor: product.packPriceArsMinor, promo: product.coto?.promo ?? null, image: product.coto?.image ?? null,
      color: product.color ?? null, needQtyMilli: estimate.month.qtyMilli, stockQtyMilli: product.stockQtyMilli
    }));
  }
  const autoKeys = new Set(auto.map(row => row.key));
  const extras = [];
  for (const product of pantry.products) {
    if (product.state !== 'list' || autoKeys.has('p:' + product.id)) continue;
    extras.push(line('p:' + product.id, {
      productId: product.id, name: product.name, unit: product.unit, packQtyMilli: product.packQtyMilli, packs: 1,
      priceMinor: product.packPriceArsMinor, promo: product.coto?.promo ?? null, image: product.coto?.image ?? null, color: product.color ?? null
    }));
  }
  for (const extra of cfg.extras) {
    extras.push(line('x:' + extra.id, { extraId: extra.id, name: extra.name, packs: extra.packs, priceMinor: extra.priceMinor,
      promo: extra.promo ?? null, image: extra.image ?? null }));
  }
  const all = [...auto, ...extras];
  const grossMinor = all.reduce((sum, row) => sum + row.totalMinor, 0);
  const next = nextShoppingDate(state, date);
  // Descuento de billetera: se aplica a lo que no tiene promo propia de Coto (no acumulable).
  let discount = null;
  const rule = (state.settings.descuentos ?? []).find(row => row.id === cfg.ruleId && row.active);
  if (rule) {
    const eligibleMinor = all.filter(row => !row.promo).reduce((sum, row) => sum + row.totalMinor, 0);
    let savedMinor = Math.round(eligibleMinor * rule.percent / 100);
    if (rule.capMinor !== null) {
      const used = rule.capPeriod === 'month' ? usedThisMonth(state, rule.id, next ?? date) : 0;
      savedMinor = Math.min(savedMinor, Math.max(0, rule.capMinor - used));
    }
    const valid = !next || rule.weekdays.includes(weekdayOf(next));
    discount = { ruleId: rule.id, merchant: rule.merchant, percent: rule.percent, eligibleMinor, savedMinor, validOnDate: valid,
      excludedCount: all.filter(row => row.promo).length };
  }
  const savedMinor = discount?.savedMinor ?? 0;
  return {
    configured: Boolean(state.settings.compras), config: cfg, nextDate: next, countdown: countdown(date, next),
    auto: auto.sort((a, b) => Number(a.inCart) - Number(b.inCart) || a.name.localeCompare(b.name, 'es-AR')),
    extras: extras.sort((a, b) => Number(a.inCart) - Number(b.inCart) || a.name.localeCompare(b.name, 'es-AR')),
    grossMinor, discount, shippingMinor: cfg.shippingMinor, totalMinor: Math.max(0, grossMinor - savedMinor + cfg.shippingMinor),
    cartCount: all.filter(row => row.inCart).length, cartMinor: all.filter(row => row.inCart).reduce((sum, row) => sum + row.totalMinor, 0),
    itemCount: all.length
  };
}

function write(state, patch) {
  state.settings.compras = { ...config(state), ...patch };
}

function saveShoppingConfig(state, command) {
  const cfg = config(state);
  const mode = command.mode ?? cfg.schedule.mode;
  assert(['day', 'discount'].includes(mode), 'Elegí cómo se fija el día de compra.');
  const day = command.day === undefined ? cfg.schedule.day : Number(command.day);
  assert(Number.isInteger(day) && day >= 1 && day <= 31, 'Elegí un día del mes entre 1 y 31.');
  const rules = state.settings.descuentos ?? [];
  const scheduleRule = mode === 'discount' ? command.scheduleRuleId ?? cfg.schedule.ruleId : null;
  assert(mode !== 'discount' || rules.some(row => row.id === scheduleRule), 'Elegí el descuento que marca el día de compra.');
  const ruleId = command.ruleId === undefined ? cfg.ruleId : command.ruleId || null;
  assert(ruleId === null || rules.some(row => row.id === ruleId), 'Elegí un descuento válido.');
  const scope = command.scope ?? cfg.scope;
  assert(scopes.includes(scope), 'Elegí qué reponer.');
  let shippingMinor = cfg.shippingMinor;
  if (command.shipping !== undefined || command.shippingMinor !== undefined) {
    shippingMinor = command.shippingMinor ?? (typeof command.shipping === 'string' && command.shipping.trim() ? parseDecimal(command.shipping, 2) : 0);
    assert(nonnegative(shippingMinor), 'Ingresá un traslado o envío válido.');
  }
  write(state, { schedule: { mode, day, ruleId: scheduleRule }, ruleId, scope, shippingMinor });
}

function saveExtra(state, command) {
  const cfg = config(state);
  assert(text(command.name, 120), 'Ingresá un nombre de hasta 120 caracteres.');
  const packs = Number(command.packs ?? 1);
  assert(positive(packs) && packs <= 999, 'Ingresá una cantidad entera entre 1 y 999.');
  const priceMinor = command.priceMinor ?? (typeof command.price === 'string' && command.price.trim() ? parseDecimal(command.price, 2) : 0);
  assert(nonnegative(priceMinor), 'Ingresá un precio válido.');
  const row = { id: command.id || randomUUID(), name: command.name.trim(), packs, priceMinor };
  if (text(command.promo, 160)) row.promo = command.promo.trim();
  if (typeof command.image === 'string' && /^https:\/\/static\.cotodigital3?\.com\.ar\//.test(command.image)) row.image = command.image;
  const extras = cfg.extras.filter(extra => extra.id !== row.id);
  const index = cfg.extras.findIndex(extra => extra.id === row.id);
  if (index >= 0) extras.splice(index, 0, row);
  else {
    assert(extras.length < 200, 'La lista admite hasta 200 extras.');
    extras.push(row);
  }
  write(state, { extras });
}

function deleteExtra(state, command) {
  const cfg = config(state);
  assert(cfg.extras.some(row => row.id === command.id), 'Ese extra ya no está en la lista.');
  write(state, { extras: cfg.extras.filter(row => row.id !== command.id), cart: cfg.cart.filter(key => key !== 'x:' + command.id) });
}

function setPacks(state, command) {
  const cfg = config(state);
  assert(typeof command.key === 'string' && /^[px]:/.test(command.key), 'Elegí un renglón de la lista.');
  const packs = Number(command.packs);
  assert(Number.isInteger(packs) && packs >= 0 && packs <= 999, 'Ingresá una cantidad entera entre 0 y 999.');
  const next = { ...cfg.packs };
  if (command.key.startsWith('x:')) {
    const extras = cfg.extras.map(row => 'x:' + row.id === command.key ? { ...row, packs: Math.max(1, packs) } : row);
    write(state, { extras });
    return;
  }
  productFor(state, command.key.slice(2), true);
  if (command.reset === true) delete next[command.key];
  else if (packs === 0) next[command.key] = 1;
  else next[command.key] = packs;
  write(state, { packs: next });
}

// Modo changuito: tildar mueve el renglón abajo; lo no conseguido queda para la próxima.
function toggleCart(state, command) {
  const cfg = config(state);
  assert(typeof command.key === 'string' && /^[px]:/.test(command.key), 'Elegí un renglón de la lista.');
  const cart = new Set(cfg.cart);
  if (command.inCart === false || (command.inCart === undefined && cart.has(command.key))) cart.delete(command.key);
  else cart.add(command.key);
  write(state, { cart: [...cart] });
}

/*
 * "Ya hice la compra": suma al stock lo tildado (en packs enteros) y registra UN gasto puntual por el total real pagado,
 * así no se duplica el gasto estructural de comida que estima el Simulador.
 */
function finishShopping(state, command, date, rate4, view) {
  const cfg = config(state);
  const operationDate = command.date || date;
  assert(validDate(operationDate) && operationDate <= date, 'Ingresá una fecha válida hasta hoy.');
  const lines = [...view.auto, ...view.extras].filter(row => row.inCart);
  assert(lines.length > 0, 'Tildá en el changuito lo que compraste.');
  const totalMinor = command.totalMinor ?? parseDecimal(command.total, 2);
  assert(positive(totalMinor), 'Ingresá el total real pagado.');
  const products = lines.filter(row => row.productId);
  for (const row of products) {
    const product = productFor(state, row.productId, true);
    const delta = product.packQtyMilli * row.packs;
    assert(Number.isSafeInteger(delta), 'La cantidad comprada supera el máximo permitido.');
    appendStock(state, product.id, 'restock', delta, operationDate, {
      packCount: row.packs, purchaseCurrency: 'ARS', purchaseTotalMinor: row.totalMinor, stockPriceRate4: null, expenseMovementId: null
    });
    delete product.onList;
    product.archived = false;
  }
  const note = command.note && String(command.note).trim() ? String(command.note).trim().slice(0, 2000)
    : 'Compra del súper · ' + lines.length + (lines.length === 1 ? ' producto' : ' productos');
  applyFinance(state, { kind: 'expense', date: operationDate, walletId: command.walletId, categoryId: command.categoryId,
    amountMinor: totalMinor, note, recurring: false }, date, rate4);
  // El ahorro de la billetera queda anotado en el gasto para respetar el tope mensual de la regla.
  const discount = view.discount;
  if (discount && discount.savedMinor > 0 && discount.validOnDate && command.walletId === (state.settings.descuentos ?? [])
    .find(rule => rule.id === discount.ruleId)?.walletId) {
    state.movements.at(-1).discount = { ruleId: discount.ruleId, merchant: discount.merchant, percent: discount.percent,
      savedMinor: discount.savedMinor, fullMinor: totalMinor + discount.savedMinor };
  }
  const bought = new Set(lines.map(row => row.key));
  const packs = { ...cfg.packs };
  for (const key of bought) delete packs[key];
  write(state, {
    cart: cfg.cart.filter(key => !bought.has(key)),
    extras: cfg.extras.filter(row => !bought.has('x:' + row.id)),
    packs
  });
}

const actions = {
  'save-config': saveShoppingConfig, 'save-extra': saveExtra, 'delete-extra': deleteExtra,
  'set-packs': setPacks, 'toggle-cart': toggleCart
};

function applyShopping(state, command, { date, rate4, view }) {
  assert(command && (Object.hasOwn(actions, command.kind) || command.kind === 'finish') && validDate(date), 'La operación de compras no es válida.');
  if (command.kind === 'finish') return finishShopping(state, command, date, rate4, view);
  actions[command.kind](state, command, date);
}

module.exports = { shoppingView, applyShopping, validateShopping, nextShoppingDate };

    },
    "src/domain/objetivos.js": function (module, exports, require) {
const { randomUUID } = require('node:crypto');
const { parseDecimal, validDate, validTime, applyFinance } = require('./finanzas');
const { toPesos } = require('./cotizaciones');

// Objetivos de compra (simples o compuestos) y cuotas agendadas. Vive en settings.objetivos.
const currencies = ['ARS', 'ARC', 'USD'];
const priorities = ['alta', 'media', 'baja'];
const plans = [1, 3, 6, 9, 12, 18];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const text = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const positive = value => Number.isSafeInteger(value) && value > 0;
const nonnegative = value => Number.isSafeInteger(value) && value >= 0;
const iso = date => date.toISOString().slice(0, 10);
const optionalText = (value, max) => value === null || text(value, max);

function store(state) {
  return state.settings.objetivos ?? { reach: true, goals: [], installments: [] };
}

function validItem(row) {
  return row && text(row.id, 100) && text(row.name, 100) && currencies.includes(row.currency) && nonnegative(row.amountMinor) &&
    optionalText(row.link, 500) && (row.priceDate === null || validDate(row.priceDate)) && typeof row.checked === 'boolean';
}

function validGoal(row) {
  const ids = new Set();
  return row && text(row.id, 100) && text(row.name, 100) && ['simple', 'compuesto'].includes(row.kind) &&
    optionalText(row.category, 40) && priorities.includes(row.priority) && optionalText(row.note, 2000) &&
    (row.color === null || /^#[0-9A-F]{6}$/i.test(row.color)) && validTime(row.createdAt) &&
    (row.boughtAt === null || validDate(row.boughtAt)) && Array.isArray(row.items) && row.items.length >= 1 && row.items.length <= 60 &&
    (row.kind === 'compuesto' || row.items.length === 1) && row.items.every(item => validItem(item) && !ids.has(item.id) && ids.add(item.id));
}

function validateGoals(state) {
  const data = state.settings?.objetivos;
  if (data === undefined) return;
  const goals = new Set();
  const wallets = new Set(state.wallets.map(row => row.id));
  const categories = new Set(state.categories.filter(row => row.scope === 'expense').map(row => row.id));
  const ids = new Set();
  assert(data && typeof data.reach === 'boolean' && Array.isArray(data.goals) && data.goals.length <= 200 &&
    data.goals.every(row => validGoal(row) && !goals.has(row.id) && goals.add(row.id)) &&
    Array.isArray(data.installments) && data.installments.length <= 2000 && data.installments.every(row => row && text(row.id, 100) &&
      !ids.has(row.id) && ids.add(row.id) && text(row.name, 140) && Number.isInteger(row.number) && Number.isInteger(row.count) &&
      row.number >= 1 && row.number <= row.count && row.count <= 60 && validDate(row.dueDate) && positive(row.amountMinor) &&
      wallets.has(row.walletId) && categories.has(row.categoryId) && typeof row.paid === 'boolean' &&
      (row.movementId === null || (row.paid && text(row.movementId, 100))) && (row.goalId === null || text(row.goalId, 100))),
  'Los objetivos guardados son inválidos.');
}

function write(state, patch) {
  state.settings.objetivos = { ...store(state), ...patch };
}

function itemOf(row, previous, date) {
  assert(text(row?.name, 100), 'Cada ítem necesita un nombre de hasta 100 caracteres.');
  assert(currencies.includes(row.currency), 'Elegí la moneda de cada ítem.');
  const amountMinor = row.amountMinor ?? (typeof row.amount === 'string' && row.amount.trim() ? parseDecimal(row.amount, 2) : 0);
  assert(nonnegative(amountMinor), 'Ingresá un precio válido para cada ítem.');
  const link = typeof row.link === 'string' && row.link.trim() ? row.link.trim() : null;
  assert(link === null || (link.length <= 500 && /^https?:\/\//i.test(link)), 'El link debe empezar con http:// o https://.');
  const changed = !previous || previous.amountMinor !== amountMinor || previous.currency !== row.currency;
  const priceDate = row.priceDate && validDate(row.priceDate) ? row.priceDate : changed ? (amountMinor > 0 ? date : null) : previous.priceDate;
  return { id: previous?.id ?? (text(row.id, 100) ? row.id : randomUUID()), name: row.name.trim(), currency: row.currency, amountMinor, link,
    priceDate, checked: row.checked === true };
}

function saveGoal(state, command, date) {
  const data = store(state);
  const previous = command.id ? data.goals.find(row => row.id === command.id) : null;
  assert(!command.id || previous, 'Ese objetivo ya no está disponible.');
  assert(previous || data.goals.length < 200, 'Podés tener hasta 200 objetivos.');
  assert(text(command.name, 100), 'Ingresá un nombre de hasta 100 caracteres.');
  const kind = command.goalKind === 'compuesto' ? 'compuesto' : 'simple';
  const rawItems = Array.isArray(command.items) ? command.items : [];
  assert(rawItems.length >= 1 && rawItems.length <= 60, 'Agregá al menos un ítem.');
  assert(kind === 'compuesto' || rawItems.length === 1, 'Un objetivo simple tiene un solo precio.');
  const items = rawItems.map(row => itemOf(row, previous?.items.find(item => item.id === row.id), date));
  const priority = priorities.includes(command.priority) ? command.priority : 'media';
  const category = typeof command.category === 'string' && command.category.trim() ? command.category.trim() : null;
  assert(category === null || category.length <= 40, 'La etiqueta admite hasta 40 caracteres.');
  const note = typeof command.note === 'string' && command.note.trim() ? command.note.trim() : null;
  assert(note === null || note.length <= 2000, 'La nota admite hasta 2.000 caracteres.');
  const color = typeof command.color === 'string' && /^#[0-9a-f]{6}$/i.test(command.color) ? command.color.toUpperCase() : null;
  const goal = { id: previous?.id ?? randomUUID(), name: command.name.trim(), kind, category, priority, note, color,
    createdAt: previous?.createdAt ?? new Date().toISOString(), boughtAt: previous?.boughtAt ?? null, items };
  write(state, { goals: previous ? data.goals.map(row => row.id === goal.id ? goal : row) : [...data.goals, goal] });
}

function deleteGoal(state, command) {
  const data = store(state);
  assert(data.goals.some(row => row.id === command.id), 'Ese objetivo ya no está disponible.');
  // Las cuotas ya pagadas quedan en el historial; las pendientes se quitan de la Agenda.
  write(state, {
    goals: data.goals.filter(row => row.id !== command.id),
    installments: data.installments.filter(row => row.goalId !== command.id || row.paid)
  });
}

function toggleItem(state, command) {
  const data = store(state);
  const goal = data.goals.find(row => row.id === command.goalId);
  const item = goal?.items.find(row => row.id === command.itemId);
  assert(item, 'Ese ítem ya no está disponible.');
  item.checked = command.checked === undefined ? !item.checked : command.checked === true;
  write(state, { goals: data.goals });
}

function setReach(state, command) {
  write(state, { reach: command.reach !== false });
}

function addMonths(date, months) {
  const [year, month, day] = date.split('-').map(Number);
  const last = new Date(Date.UTC(year, month - 1 + months + 1, 0)).getUTCDate();
  return iso(new Date(Date.UTC(year, month - 1 + months, Math.min(day, last))));
}

// Plan de cuotas: total con interés repartido en N cuotas (la última ajusta el redondeo).
function installmentPlan(amountMinor, count, interestBps) {
  assert(positive(amountMinor), 'Ingresá el precio total.');
  assert(plans.includes(count), 'Elegí 1, 3, 6, 9, 12 o 18 cuotas.');
  assert(Number.isSafeInteger(interestBps) && interestBps >= 0 && interestBps <= 100000, 'Ingresá un interés entre 0 % y 1.000 %.');
  const totalMinor = Number((BigInt(amountMinor) * BigInt(10000 + interestBps) + 5000n) / 10000n);
  const base = Math.floor(totalMinor / count);
  const amounts = Array.from({ length: count }, (_, index) => index === count - 1 ? totalMinor - base * (count - 1) : base);
  return { totalMinor, perInstallmentMinor: base, amounts };
}

function buyGoal(state, command, date, rate4) {
  const data = store(state);
  const goal = command.goalId ? data.goals.find(row => row.id === command.goalId) : null;
  assert(!command.goalId || goal, 'Ese objetivo ya no está disponible.');
  const amountMinor = command.amountMinor ?? parseDecimal(command.amount, 2);
  const name = goal?.name ?? (text(command.name, 100) ? command.name.trim() : 'Compra en cuotas');
  const count = Number(command.count ?? 1);
  const purchaseDate = command.date || date;
  assert(validDate(purchaseDate) && purchaseDate <= date, 'Ingresá una fecha de compra válida hasta hoy.');
  if (count === 1) {
    applyFinance(state, { kind: 'expense', date: purchaseDate, walletId: command.walletId, categoryId: command.categoryId,
      amountMinor, note: 'Objetivo: ' + name, recurring: false }, date, rate4);
  } else {
    const interestBps = command.interestBps ?? (typeof command.interest === 'string' && command.interest.trim() ? parseDecimal(command.interest, 2) : 0);
    const { amounts } = installmentPlan(amountMinor, count, interestBps);
    assert(state.wallets.some(row => row.id === command.walletId), 'Elegí la billetera que paga las cuotas.');
    assert(state.categories.some(row => row.id === command.categoryId && row.scope === 'expense' && !row.archived), 'Elegí una categoría de gasto.');
    const first = command.firstDate && validDate(command.firstDate) ? command.firstDate : addMonths(purchaseDate, 1);
    const rows = amounts.map((amount, index) => ({
      id: randomUUID(), goalId: goal?.id ?? null, name: (name + ' · cuota ' + (index + 1) + '/' + count).slice(0, 140),
      number: index + 1, count, dueDate: addMonths(first, index), amountMinor: amount,
      walletId: command.walletId, categoryId: command.categoryId, paid: false, movementId: null
    }));
    write(state, { installments: [...store(state).installments, ...rows] });
  }
  if (goal) {
    const fresh = store(state);
    write(state, { goals: fresh.goals.map(row => row.id === goal.id ? { ...row, boughtAt: purchaseDate } : row) });
  }
}

function payInstallment(state, command, date, rate4) {
  const data = store(state);
  const row = data.installments.find(item => item.id === command.id);
  assert(row && !row.paid, 'Esa cuota ya está pagada o no existe.');
  const paidOn = command.date || date;
  assert(validDate(paidOn) && paidOn <= date, 'Ingresá una fecha de pago válida hasta hoy.');
  const amountMinor = command.amountMinor ?? (typeof command.amount === 'string' && command.amount.trim() ? parseDecimal(command.amount, 2) : row.amountMinor);
  applyFinance(state, { kind: 'expense', date: paidOn, walletId: row.walletId, categoryId: row.categoryId, amountMinor,
    note: row.name, recurring: false }, date, rate4);
  const movementId = state.movements.at(-1).id;
  write(state, { installments: store(state).installments.map(item => item.id === row.id ? { ...item, paid: true, movementId } : item) });
}

const actions = {
  'save-goal': saveGoal, 'delete-goal': deleteGoal, 'toggle-item': toggleItem, 'set-reach': setReach,
  'buy-goal': buyGoal, 'pay-installment': payInstallment
};

function applyGoals(state, command, { date, rate4 }) {
  assert(command && Object.hasOwn(actions, command.kind) && validDate(date), 'La operación de objetivos no es válida.');
  actions[command.kind](state, command, date, rate4);
}

/*
 * Margen libre por mes = ingresos fijos mensuales − comida estimada del Simulador − suscripciones y gastos fijos.
 * Todo se lleva a pesos con la cotización elegida para cada cuenta; los precios de los objetivos se muestran en su moneda.
 */
function monthlyMargin(state, date, { rate4, agenda, foodMinor }) {
  const currency = id => state.wallets.find(wallet => wallet.id === id)?.currency;
  let missingRate = false;
  const pesos = (amount, walletCurrency) => {
    const value = toPesos(amount, walletCurrency, rate4);
    if (value === null) missingRate = true;
    return value ?? 0;
  };
  // Fijos: la última carga de cada serie "se repite todos los meses", aunque ya se haya cargado este mes.
  const series = new Map();
  const plain = note => (note ?? '').replace(/[*_]/g, '').trim().slice(0, 60).toLowerCase();
  for (const row of state.movements) {
    if (row.recurring !== true || row.sourceType !== 'manual') continue;
    const key = [row.type, row.walletId, row.categoryId, plain(row.note)].join('|');
    if (!series.has(key) || series.get(key).date < row.date) series.set(key, row);
  }
  let incomeMinor = 0;
  let fixedMinor = 0;
  for (const row of series.values()) {
    const value = pesos(row.amountMinor, currency(row.walletId));
    if (row.type === 'income') incomeMinor += value;
    else fixedMinor += value;
  }
  let subscriptionsMinor = 0;
  for (const row of agenda.subscriptions) {
    if (!row.active || row.estimatedMinor === null) continue;
    const monthly = row.frequency === 'yearly' ? Math.round(row.estimatedMinor / 12) : row.estimatedMinor;
    subscriptionsMinor += pesos(monthly, row.estimateCurrency);
  }
  for (const row of agenda.reminders) {
    if (row.active) subscriptionsMinor += pesos(Math.round(row.estimatedMinor * 30 / row.intervalDays), currency(row.walletId));
  }
  const monthEnd = iso(new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7), 0)));
  let installmentsMinor = 0;
  for (const row of store(state).installments) {
    if (!row.paid && row.dueDate >= date.slice(0, 8) + '01' && row.dueDate <= monthEnd) installmentsMinor += pesos(row.amountMinor, currency(row.walletId));
  }
  const fixedTotal = fixedMinor + subscriptionsMinor + installmentsMinor;
  return { incomeMinor, foodMinor, fixedMinor: fixedTotal, recurringMinor: fixedMinor, subscriptionsMinor, installmentsMinor,
    marginMinor: incomeMinor - foodMinor - fixedTotal, missingRate };
}

function goalsView(state, date, { rate4, blueRate4, agenda, foodMinor, savedMinor, availableMinor }) {
  const data = store(state);
  const margin = monthlyMargin(state, date, { rate4, agenda, foodMinor });
  const toArs = (amount, currency) => currency === 'ARS' ? amount
    : currency === 'ARC' ? toPesos(amount, 'USD', rate4) : toPesos(amount, 'USD', blueRate4);
  const goals = data.goals.map(goal => {
    const totals = {};
    let pendingArs = 0;
    let missing = false;
    for (const item of goal.items) {
      totals[item.currency] = (totals[item.currency] ?? 0) + item.amountMinor;
      if (item.checked) continue;
      const ars = toArs(item.amountMinor, item.currency);
      if (ars === null) missing = true;
      else pendingArs += ars;
    }
    let reach = null;
    if (data.reach && !goal.boughtAt && !missing && availableMinor !== null) {
      if (pendingArs <= 0) reach = { status: 'done', label: 'Ya está todo' };
      else if (availableMinor >= pendingArs) reach = { status: 'today', label: 'Te alcanza hoy' };
      else if (margin.marginMinor > 0) {
        const months = Math.ceil((pendingArs - Math.max(0, availableMinor)) / margin.marginMinor);
        reach = { status: 'months', months, label: months === 1 ? 'Lo juntás en 1 mes' : 'Lo juntás en ' + months + ' meses' };
      } else reach = { status: 'never', label: 'Con el margen actual no se junta' };
    }
    const checked = goal.items.filter(item => item.checked).length;
    const installments = data.installments.filter(row => row.goalId === goal.id);
    return { ...goal, totals, pendingArsMinor: missing ? null : pendingArs, reach, progress: { checked, total: goal.items.length }, installments };
  });
  const order = { alta: 0, media: 1, baja: 2 };
  goals.sort((a, b) => Number(Boolean(a.boughtAt)) - Number(Boolean(b.boughtAt)) || order[a.priority] - order[b.priority] ||
    a.createdAt.localeCompare(b.createdAt));
  const totals = {};
  for (const goal of goals) {
    if (goal.boughtAt) continue;
    for (const item of goal.items) if (!item.checked) totals[item.currency] = (totals[item.currency] ?? 0) + item.amountMinor;
  }
  return { reach: data.reach, goals, totals, margin, savedMinor, availableMinor, plans,
    installments: data.installments, upcomingInstallments: data.installments.filter(row => !row.paid).sort((a, b) => a.dueDate.localeCompare(b.dueDate)) };
}

module.exports = { applyGoals, goalsView, validateGoals, installmentPlan, monthlyMargin, plans };

    },
    "src/domain/edicion.js": function (module, exports, require) {
const { applyFinance, validDate } = require('./finanzas');

// Editar y eliminar movimientos ya cargados. Los vinculados (Agenda, Despensa, Objetivos) actualizan también su origen.
function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const positive = value => Number.isSafeInteger(value) && value > 0;
const noteOf = note => typeof note === 'string' ? note.trim() || null : null;

function findRecord(state, id) {
  const movement = state.movements.findIndex(row => row.id === id);
  if (movement >= 0) return { list: state.movements, index: movement, row: state.movements[movement], transfer: false };
  const transfer = state.transfers.findIndex(row => row.id === id);
  assert(transfer >= 0, 'Ese movimiento ya no existe.');
  return { list: state.transfers, index: transfer, row: state.transfers[transfer], transfer: true };
}

// Origen de un movimiento vinculado (para mantenerlo coherente al editar o borrar).
function linkedSource(state, row) {
  if (row.sourceType === 'subscription') return { kind: 'subscription', record: state.subscriptionPayments.find(item => item.id === row.sourceId) };
  if (row.sourceType === 'receivable') return { kind: 'receivable', record: state.receivables.find(item => item.id === row.sourceId) };
  if (row.sourceType === 'reminder') return { kind: 'reminder', record: state.reminders.find(item => item.id === row.sourceId) };
  if (row.sourceType === 'restock') return { kind: 'restock', record: state.stockEntries.find(item => item.id === row.sourceId) };
  return null;
}

function editMovement(state, command, currentDate, rate4) {
  const { list, index, row, transfer } = findRecord(state, command.id);
  if (transfer) {
    // Una transferencia se vuelve a cargar con los datos nuevos y conserva su identidad.
    list.splice(index, 1);
    applyFinance(state, { kind: 'transfer', date: command.date, note: noteOf(command.note), fromWalletId: command.fromWalletId,
      toWalletId: command.toWalletId, debitMinor: command.debitMinor, creditMinor: command.creditMinor }, currentDate, rate4);
    const fresh = state.transfers.pop();
    list.splice(index, 0, { ...fresh, id: row.id, createdAt: row.createdAt });
    return;
  }
  assert(row.type !== 'adjustment', 'Los ajustes de saldo no se editan: eliminalo y volvé a ajustar el saldo real.');
  const source = linkedSource(state, row);
  if (!source) {
    // Gasto o ingreso cargado a mano: se reemplaza por completo (monto, billetera, categoría, fecha, nota, fijo, descuento).
    list.splice(index, 1);
    applyFinance(state, { kind: row.type, date: command.date, note: noteOf(command.note), walletId: command.walletId,
      categoryId: command.categoryId, amountMinor: command.amountMinor, recurring: command.recurring === true,
      discountRuleId: row.type === 'expense' ? command.discountRuleId || null : null }, currentDate, rate4);
    const fresh = state.movements.pop();
    list.splice(index, 0, { ...fresh, id: row.id, createdAt: row.createdAt });
    return;
  }
  // Vinculado: importe, fecha y nota. La billetera y la categoría vienen de su origen.
  const amount = command.amountMinor;
  assert(positive(amount), 'Ingresá un importe mayor a cero.');
  const date = command.date || row.date;
  assert(validDate(date) && date <= currentDate, 'Ingresá una fecha válida hasta hoy.');
  const note = noteOf(command.note);
  assert(note === null || note.length <= 2000, 'La nota admite hasta 2.000 caracteres.');
  const { kind, record } = source;
  assert(record, 'No encontré el registro de origen de este movimiento.');
  if (kind === 'subscription') {
    assert(date >= record.dueDate, 'La fecha de pago no puede ser anterior al vencimiento (' + record.dueDate.split('-').reverse().join('/') + ').');
    record.paidMinor = amount;
    record.paidOn = date;
  } else if (kind === 'receivable') {
    // El ingreso de un cobro se acredita en su fecha efectiva; solo cambia el importe del cobro.
    assert(date === row.date, 'La fecha de un cobro se cambia editando el cobro en la Agenda.');
    record.amountMinor = amount;
  } else if (kind === 'reminder') {
    assert(date <= record.lastPurchaseOn, 'La fecha no puede ser posterior a la última compra del recordatorio.');
  } else if (kind === 'restock') {
    record.purchaseTotalMinor = amount;
    record.date = date;
  }
  Object.assign(row, { amountMinor: amount, date, note });
  delete row.discount;
}

function deleteMovement(state, command) {
  const { list, index, row, transfer } = findRecord(state, command.id);
  list.splice(index, 1);
  if (transfer) return;
  const source = linkedSource(state, row);
  const auto = state.settings.autoCobros;
  if (source?.record && auto) {
    // Lo que se borró no se vuelve a generar solo.
    const key = source.kind === 'subscription' ? 'sub:' + source.record.subscriptionId + '|' + source.record.dueDate
      : source.kind === 'receivable' ? 'rec:' + source.record.id : null;
    if (key && !auto.skip.includes(key)) auto.skip = [...auto.skip, key].slice(-5000);
  }
  if (source?.record) {
    if (source.kind === 'subscription') {
      // El vencimiento vuelve a quedar pendiente de pago.
      state.subscriptionPayments = state.subscriptionPayments.filter(item => item.id !== source.record.id);
    } else if (source.kind === 'receivable') {
      source.record.status = 'pending';
      source.record.confirmedOn = null;
    } else if (source.kind === 'restock') {
      // El stock comprado se conserva; solo se quita el gasto.
      source.record.expenseMovementId = null;
    }
  }
  const goals = state.settings.objetivos;
  if (goals?.installments?.some(item => item.movementId === row.id)) {
    goals.installments = goals.installments.map(item => item.movementId === row.id ? { ...item, paid: false, movementId: null } : item);
  }
}

module.exports = { editMovement, deleteMovement, linkedSource };

    },
    "src/main/mep.js": function (module, exports, require) {
const { validRate } = require('../domain/finanzas');

const ENDPOINT = 'https://dolarapi.com/v1/dolares/bolsa';

async function refreshMep(fetcher = fetch, now = new Date()) {
  const response = await fetcher(ENDPOINT, {
    signal: AbortSignal.timeout(6000), redirect: 'error', headers: { Accept: 'application/json' }
  });
  if (!response.ok) throw new Error('DolarApi no respondió correctamente.');
  const input = await response.json();
  const buyRate4 = typeof input?.compra === 'number' ? Math.round(input.compra * 10000) : NaN;
  const sellRate4 = typeof input?.venta === 'number' ? Math.round(input.venta * 10000) : NaN;
  const sourceDate = typeof input?.fechaActualizacion === 'string' ? new Date(input.fechaActualizacion) : null;
  if (input?.moneda !== 'USD' || input?.casa !== 'bolsa' || !validRate(buyRate4) || !validRate(sellRate4) ||
    !sourceDate || !Number.isFinite(sourceDate.valueOf())) throw new Error('DolarApi devolvió una cotización inválida.');
  return { buyRate4, sellRate4, sourceUpdatedAt: sourceDate.toISOString(), fetchedAt: now.toISOString() };
}

function effectiveMep(config, status = 'cache') {
  if (config.mode === 'manual') {
    return { source: 'manual', buyRate4: config.manualRate4, sellRate4: config.manualRate4, updatedAt: config.manualUpdatedAt };
  }
  if (!config.cache) return { source: 'missing', buyRate4: null, sellRate4: null, updatedAt: null };
  return {
    source: status, buyRate4: config.cache.buyRate4,
    sellRate4: config.cache.sellRate4, updatedAt: config.cache.sourceUpdatedAt
  };
}

// Todas las cotizaciones (oficial, blue, MEP y cripto) en una sola consulta gratuita y sin clave.
const ALL_ENDPOINT = 'https://dolarapi.com/v1/dolares';

async function refreshAll(fetcher = fetch, now = new Date()) {
  const { parseQuotes } = require('../domain/cotizaciones');
  const response = await fetcher(ALL_ENDPOINT, {
    signal: AbortSignal.timeout(6000), redirect: 'error', headers: { Accept: 'application/json' }
  });
  if (!response.ok) throw new Error('DolarApi no respondió correctamente.');
  const cache = parseQuotes(await response.json());
  const fetchedAt = now.toISOString();
  const mep = cache.bolsa ? { ...cache.bolsa, fetchedAt } : null;
  return { cache, fetchedAt, mep };
}

module.exports = { ENDPOINT, ALL_ENDPOINT, refreshMep, refreshAll, effectiveMep };

    },
    "src/main/preferences.js": function (module, exports, require) {
const { isTextureAsset } = require('./textures');

const fraction = value => Number.isFinite(value) && value >= 0 && value <= 1;
const textureBlendModes = new Set([
  'normal', 'multiply', 'screen', 'overlay', 'soft-light', 'hard-light',
  'color-dodge', 'color-burn', 'difference', 'luminosity'
]);
const textureScale = value => Number.isFinite(value) && value >= 0.2 && value <= 2.5;
const range = (min, max) => value => Number.isFinite(value) && value >= min && value <= max;
const hexOrNull = value => value === null || (typeof value === 'string' && /^#[0-9A-F]{6}$/i.test(value));
const direction = value => value === 1 || value === -1;
const layerFields = {
  folds: {},
  line: { x: range(-1.5, 1.5), y: range(-1.5, 1.5), angle: range(-180, 180), curvature: range(0, 1), amplitude: range(0, 1),
    sharpness: range(0, 1), speed: range(0, 2), direction, width: range(0, 1) },
  orb: { x: range(-1.5, 1.5), y: range(-1.5, 1.5), radius: range(0.01, 1), mode: value => ['ring', 'diffuse', 'spot'].includes(value),
    orbit: range(0, 0.8), speed: range(0, 2), direction, sharpness: range(0, 1) },
  particles: { x: range(-1.5, 1.5), y: range(-1.5, 1.5), count: value => Number.isInteger(value) && value >= 1 && value <= 80,
    sizeMin: range(0.001, 0.08), sizeMax: range(0.001, 0.08), area: range(0.05, 1.5), speed: range(0, 2), softness: range(0, 1) }
};

// Campos opcionales por capa (si faltan, la capa se ve como siempre): inclinación, grosor, estela y dirección de partículas.
const optionalFields = { tilt: range(-180, 180), thickness: range(0, 1), trail: range(0, 1) };
const optionalByType = { folds: {}, line: optionalFields, orb: optionalFields, particles: { ...optionalFields, direction } };

// Capas del shader: hasta 12, con una sola capa de pliegues calibrados.
function validLayers(value) {
  if (!Array.isArray(value) || value.length > 12) return false;
  const ids = new Set();
  let folds = 0;
  return value.every(layer => {
    if (!layer || typeof layer !== 'object' || !Object.hasOwn(layerFields, layer.type)) return false;
    if (typeof layer.id !== 'string' || !/^[\w-]{1,40}$/.test(layer.id) || ids.has(layer.id)) return false;
    ids.add(layer.id);
    if (layer.type === 'folds' && ++folds > 1) return false;
    const fields = layerFields[layer.type];
    const keys = Object.keys(layer).filter(key => !['id', 'type', 'enabled', 'intensity', 'glow', 'color'].includes(key));
    return typeof layer.enabled === 'boolean' && range(0, 2)(layer.intensity) && range(0, 1)(layer.glow) && hexOrNull(layer.color) &&
      keys.every(key => (Object.hasOwn(fields, key) && fields[key](layer[key])) ||
        (Object.hasOwn(optionalByType[layer.type], key) && optionalByType[layer.type][key](layer[key]))) &&
      Object.keys(fields).every(key => keys.includes(key)) &&
      (layer.type !== 'particles' || layer.sizeMin <= layer.sizeMax);
  });
}

const validators = {
  enabled: value => typeof value === 'boolean',
  color: value => typeof value === 'string' && /^#[0-9A-F]{6}$/i.test(value),
  opacity: value => Number.isFinite(value) && value >= 0 && value <= 1,
  luminosity: value => Number.isFinite(value) && value >= 0 && value <= 1.5,
  sidebarCollapsed: value => typeof value === 'boolean',
  glassBg: value => typeof value === 'string' && /^#[0-9A-F]{6}$/i.test(value),
  glassOpacity: value => Number.isFinite(value) && value >= 0 && value <= 1,
  glassBlur: value => Number.isFinite(value) && value >= 0 && value <= 40,
  glassBorderOpacity: fraction,
  waves: value => Number.isInteger(value) && value >= 1 && value <= 6,
  sharpness: fraction,
  trail: fraction,
  curvature: fraction,
  speed: value => Number.isFinite(value) && value >= 0 && value <= 2,
  shaderGrain: fraction,
  textureEnabled: value => typeof value === 'boolean',
  textureAsset: value => value === null || isTextureAsset(value),
  textureName: value => value === null || (typeof value === 'string' && value.length > 0 && value.length <= 255),
  textureOpacity: fraction,
  textureScale,
  textureBlendMode: value => textureBlendModes.has(value),
  textureContrast: value => Number.isFinite(value) && value >= 0.5 && value <= 2,
  windowGrain: fraction,
  backgroundTexture: fraction,
  backgroundTextureBlendMode: value => Number.isInteger(value) && value >= 0 && value <= 8,
  backgroundTextureScale: textureScale,
  shaderBlur: value => Number.isFinite(value) && value >= 0 && value <= 50,
  glowIntensity: fraction,
  glowRadius: fraction,
  colorBlendMode: value => Number.isInteger(value) && value >= 0 && value <= 9,
  colorBlendStrength: fraction,
  glassBlendMode: value => textureBlendModes.has(value),
  shaderLayers: validLayers,
  surfaceFloor: range(0, 0.9),
  surfaceBlur: range(0, 40)
};

// Ajustes de plataforma que viajan con los datos (se sincronizan entre PC y celular).
const platformFields = {
  googleClientId: value => value === null || (typeof value === 'string' && /^[\w.-]{10,200}\.apps\.googleusercontent\.com$/.test(value)),
  cotoProxyUrl: value => value === null || (typeof value === 'string' && value.length <= 300 && /^https:\/\/[^\s]+$/.test(value))
};

function validPlatform(value) {
  return value === undefined || (value && typeof value === 'object' && !Array.isArray(value) &&
    Object.entries(value).every(([key, item]) => Object.hasOwn(platformFields, key) && platformFields[key](item)));
}

function savePlatformSettings(state, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('Los ajustes no son válidos.');
  const next = { ...(state.settings.plataforma ?? {}) };
  for (const [key, raw] of Object.entries(patch)) {
    if (!Object.hasOwn(platformFields, key)) throw new Error('Los ajustes no son válidos.');
    const value = typeof raw === 'string' && raw.trim() ? raw.trim().replace(/\/+$/, '') : null;
    if (!platformFields[key](value)) {
      throw new Error(key === 'googleClientId' ? 'El Client ID debe terminar en .apps.googleusercontent.com.'
        : 'La URL del puente debe empezar con https://.');
    }
    next[key] = value;
  }
  state.settings.plataforma = next;
}

function saveVisualPreferences(state, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new Error('Las preferencias visuales no son válidas.');
  }

  const changes = Object.entries(patch);
  if (!changes.length || !changes.every(([key, value]) => Object.hasOwn(validators, key) && validators[key](value))) {
    throw new Error('Las preferencias visuales no son válidas.');
  }

  const previous = state.settings.configuracionVisual;
  const current = previous && typeof previous === 'object' && !Array.isArray(previous) ? previous : {};
  state.settings.configuracionVisual = { ...current, ...patch };
  if (patch.color) state.settings.configuracionVisual.color = patch.color.toUpperCase();
  if (patch.glassBg) state.settings.configuracionVisual.glassBg = patch.glassBg.toUpperCase();
}

// Estética por defecto elegida en modo admin: se guarda aparte y la usa "Restaurar estética por defecto".
function saveVisualDefaults(state, values) {
  if (!values || typeof values !== 'object' || Array.isArray(values)) throw new Error('La estética no es válida.');
  const entries = Object.entries(values).filter(([key]) => key !== 'sidebarCollapsed');
  if (!entries.length || !entries.every(([key, value]) => Object.hasOwn(validators, key) && validators[key](value))) {
    throw new Error('La estética no es válida.');
  }
  state.settings.esteticaPorDefecto = Object.fromEntries(entries);
}

module.exports = { savePlatformSettings, validPlatform, saveVisualPreferences, saveVisualDefaults };

    },
    "src/main/textures.js": function (module, exports, require) {
module.exports = { isTextureAsset: value => typeof value === 'string' && /^[a-f0-9]{64}\.(jpg|png|webp)$/.test(value) };
    },
    "src/main/data.js": function (module, exports, require) {
const { validPlatform } = require('./preferences');
const finance = require('../domain/finanzas');
const { validateAgenda, validateAutoSettle } = require('../domain/agenda');
const { validatePantry, initialSimulation } = require('../domain/despensa');
const { validateQuotes } = require('../domain/cotizaciones');
const { validateDiscounts } = require('../domain/descuentos');
const { validateShopping } = require('../domain/compras');
const { validateGoals } = require('../domain/objetivos');

const core = ['schemaVersion', 'updatedAt', 'settings', 'wallets', 'categories', 'movements', 'transfers'];
const agenda = ['subscriptions', 'subscriptionPayments', 'reminders', 'receivables'];
const version2 = [...core, ...agenda];
const keysByVersion = { 1: core, 2: version2, 3: [...version2, 'products', 'stockEntries', 'simulation'] };

function validateState(state) {
  const version = state?.schemaVersion;
  if (!Number.isInteger(version) || !Object.hasOwn(keysByVersion, version)) {
    throw new Error('El respaldo tiene una versión de datos incompatible.');
  }
  const keys = keysByVersion[version];
  if (Object.keys(state).length !== keys.length || !keys.every(key => Object.hasOwn(state, key))) {
    throw new Error('El formato de datos de Indep está incompleto o tiene campos incompatibles.');
  }
  finance.validateState(state);
  validateQuotes(state);
  validateDiscounts(state);
  if (version >= 2) validateAgenda(state);
  if (version >= 3) {
    validatePantry(state);
    validateShopping(state);
  }
  validateGoals(state);
  validateAutoSettle(state);
  if (!validPlatform(state.settings?.plataforma)) throw new Error('Los ajustes de sincronización son inválidos.');
  return state;
}

function upgradeState(state) {
  validateState(state);
  if (state.schemaVersion === 3) return state;
  const withAgenda = state.schemaVersion === 1
    ? { ...state, subscriptions: [], subscriptionPayments: [], reminders: [], receivables: [] }
    : state;
  return validateState({
    ...withAgenda, schemaVersion: 3, products: [], stockEntries: [], simulation: initialSimulation()
  });
}

function initialState() {
  return upgradeState(finance.initialState());
}

module.exports = { initialState, validateState, upgradeState };

    },
    "src/core/coto-core.js": function (module, exports, require) {
// Lectura de Coto Digital y Open Food Facts sin dependencias de Node: la usan el escritorio, la web y el Worker.
const SEARCH = 'https://www.coto.com.ar/sitios/cdigi/categoria';
const IMAGE_HOSTS = ['static.cotodigital3.com.ar', 'static.cotodigital.com.ar'];
const TTL = 6 * 3600 * 1000;
const AGENT = 'Indep/1.3 (app local de finanzas personales)';

const first = (attributes, key) => Array.isArray(attributes?.[key]) ? attributes[key][0] : undefined;
function json(value) {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

// "400 GR", "1,5 LT", "900 CC", "12 UN" → cantidad en g/ml/unidades.
function parseContent(...texts) {
  // Si el texto trae unidades y peso (ej. "50u 125g"), conviene el peso: permite comparar por kg o litro.
  const all = texts.filter(raw => typeof raw === 'string').flatMap(raw =>
    [...raw.matchAll(/(\d+(?:[.,]\d+)?)\s*(kgs?|kgm|kilos?|grs?|grm|g|gramos|lts?|ltr|l|litros?|ml|cc|cm3|un|u|uni|unidades)\b/gi)]);
  all.sort((a, b) => Number(/^(un|u|uni|unidades)$/i.test(a[2])) - Number(/^(un|u|uni|unidades)$/i.test(b[2])));
  for (const match of all) {
    const amount = Number(match[1].replace(',', '.'));
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const unit = match[2].toLowerCase();
    if (/^(kgs?|kgm|kilos?)$/.test(unit)) return { qty: amount * 1000, unit: 'g' };
    if (/^(grs?|grm|g|gramos)$/.test(unit)) return { qty: amount, unit: 'g' };
    if (/^(lts?|ltr|l|litros?)$/.test(unit)) return { qty: amount * 1000, unit: 'ml' };
    if (/^(ml|cc|cm3)$/.test(unit)) return { qty: amount, unit: 'ml' };
    return { qty: amount, unit: 'units' };
  }
  return null;
}

function records(tree) {
  const found = [];
  const walk = node => {
    if (!node || typeof node !== 'object' || found.length > 200) return;
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (node['@class']?.endsWith('.Record') && node.attributes?.['sku.activePrice']) found.push(node.attributes);
    if (Array.isArray(node.records)) node.records.forEach(walk);
    for (const [key, value] of Object.entries(node)) if (key !== 'records' && typeof value === 'object') walk(value);
  };
  walk(tree);
  return found;
}

function product(attributes) {
  const id = first(attributes, 'record.id') || first(attributes, 'sku.repositoryId');
  const name = first(attributes, 'product.displayName') || first(attributes, 'sku.displayName');
  const price = Number(first(attributes, 'sku.activePrice'));
  if (!id || !name || !Number.isFinite(price) || price <= 0) return null;
  const features = json(first(attributes, 'product.dtoCaracteristicas')) ?? [];
  const content = features.find(row => /contenido/i.test(row?.nombre ?? ''))?.descripcion;
  const weighable = first(attributes, 'product.unidades.esPesable') === '1';
  const parsed = weighable ? { qty: 1000, unit: 'g' } : parseContent(content, name);
  const deals = json(first(attributes, 'product.dtoDescuentos')) ?? [];
  const deal = deals.find(row => row && (row.textoDescuento || row.precioDescuento));
  const promoPrice = deal ? Number(String(deal.precioDesc ?? '').replace(',', '.')) : NaN;
  const promo = deal ? [String(deal.textoDescuento ?? '').trim(), Number.isFinite(promoPrice) && promoPrice > 0 ? '$' + promoPrice : '',
    String(deal.comentarios ?? '').trim()].filter(Boolean).join(' · ').slice(0, 160) : null;
  let image = first(attributes, 'product.mediumImage.url') ?? first(attributes, 'product.largeImage.url') ?? null;
  try {
    if (image && (!IMAGE_HOSTS.includes(new URL(image).hostname) || new URL(image).protocol !== 'https:')) image = null;
  } catch {
    image = null;
  }
  const listMinor = Math.round(price * 100);
  const perBase = parsed ? listMinor / (parsed.unit === 'units' ? parsed.qty : parsed.qty / 1000) : null;
  return {
    id: String(id).slice(0, 60), name: String(name).trim().slice(0, 200), brand: first(attributes, 'product.brand') ?? null,
    image, listMinor, promo: promo || null, promoMinor: Number.isFinite(promoPrice) && promoPrice > 0 ? Math.round(promoPrice * 100) : null,
    ean: /^\d{8,14}$/.test(first(attributes, 'product.eanPrincipal') ?? '') ? first(attributes, 'product.eanPrincipal') : null,
    content: parsed, weighable, category: first(attributes, 'product.category') ?? null,
    // Precio normalizado: $/kg, $/litro o $/unidad.
    perBaseMinor: perBase === null ? null : Math.round(perBase), perBaseUnit: parsed ? { g: 'kg', ml: 'litro', units: 'unidad' }[parsed.unit] : null
  };
}

// Primero lo que empieza con lo buscado ("Arroz…"), después lo que lo contiene como palabra y al final el resto.
function rank(items, query) {
  const fold = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const term = fold(query);
  const words = term.split(' ');
  const score = item => {
    const name = fold(item.name);
    if (name.startsWith(term)) return 0;
    const tokens = name.split(/[^a-z0-9ñ]+/);
    if (words.every(word => tokens.some(token => token.startsWith(word)))) return name.startsWith(words[0]) ? 1 : 2;
    return 3;
  };
  return items.map((item, index) => ({ item, index, score: score(item) }))
    .sort((a, b) => a.score - b.score || a.index - b.index).map(row => row.item);
}

async function openFoodFacts(ean, fetcher) {
  const code = typeof ean === 'string' ? ean.trim() : '';
  if (!/^\d{8,14}$/.test(code)) throw new Error('El código de barras (EAN) debe tener entre 8 y 14 números.');
  const response = await fetcher('https://world.openfoodfacts.org/api/v2/product/' + code +
    '.json?fields=product_name,product_name_es,brands,quantity,nutriments,serving_size', {
    signal: AbortSignal.timeout(12000), headers: { Accept: 'application/json', 'User-Agent': AGENT }
  });
  if (!response.ok) throw new Error('Open Food Facts no respondió.');
  const body = await response.json();
  if (body?.status !== 1 || !body.product) return { found: false };
  const nutriments = body.product.nutriments ?? {};
  const value = key => {
    const number = Number(nutriments[key + '_100g']);
    return Number.isFinite(number) && number >= 0 ? Math.round(number * 10) / 10 : null;
  };
  const kcal = value('energy-kcal') ?? (Number.isFinite(Number(nutriments['energy_100g'])) ? Math.round(Number(nutriments['energy_100g']) / 4.184 * 10) / 10 : null);
  return {
    found: true, name: String(body.product.product_name_es || body.product.product_name || '').trim().slice(0, 100) || null,
    brand: String(body.product.brands || '').split(',')[0].trim().slice(0, 60) || null,
    quantity: String(body.product.quantity || '').slice(0, 40) || null,
    nutrition: { kcal, protein: value('proteins'), carbs: value('carbohydrates'), fat: value('fat') }
  };
}

const text = (value, max) => typeof value === 'string' && value.length > 0 ? value.slice(0, max) : null;
const money = value => Number.isSafeInteger(value) && value > 0 ? value : null;

// Normaliza lo que devuelve el puente (Cloudflare Worker): nunca se confía en datos externos.
function sanitize(item) {
  if (!item || typeof item !== 'object' || !text(item.id, 60) || !text(item.name, 200) || !money(item.listMinor)) return null;
  let image = null;
  try {
    const url = new URL(item.image);
    if (url.protocol === 'https:' && IMAGE_HOSTS.includes(url.hostname)) image = url.href;
  } catch {
    image = null;
  }
  const content = item.content && ['g', 'ml', 'units'].includes(item.content.unit) && Number.isFinite(item.content.qty) && item.content.qty > 0
    ? { qty: item.content.qty, unit: item.content.unit } : null;
  return {
    id: text(item.id, 60), name: text(item.name, 200), brand: text(item.brand, 60), image, listMinor: item.listMinor,
    promo: text(item.promo, 160), promoMinor: money(item.promoMinor), ean: /^\d{8,14}$/.test(item.ean ?? '') ? item.ean : null,
    content, weighable: item.weighable === true, category: text(item.category, 80),
    perBaseMinor: money(item.perBaseMinor), perBaseUnit: ['kg', 'litro', 'unidad'].includes(item.perBaseUnit) ? item.perBaseUnit : null
  };
}

// Búsqueda: primero el puente (si está configurado); si falla y la plataforma lo permite, consulta directa a Coto.
async function fetchCoto(query, fetcher, { proxyUrl = null, allowDirect = true } = {}) {
  if (proxyUrl) {
    try {
      const response = await fetcher(proxyUrl + '/?q=' + encodeURIComponent(query), {
        signal: AbortSignal.timeout(12000), headers: { Accept: 'application/json' }
      });
      if (!response.ok) throw new Error('El puente de Coto no respondió.');
      const body = await response.json();
      if (!Array.isArray(body?.items)) throw new Error('El puente de Coto devolvió datos inválidos.');
      return { items: rank(body.items.map(sanitize).filter(Boolean), query), via: 'proxy' };
    } catch (error) {
      if (!allowDirect) throw error;
    }
  }
  if (!allowDirect) throw new Error('Configurá la URL del puente de Coto (Cloudflare Worker) en Ajustes para buscar desde el celular.');
  // Ntk=product.displayName: busca solo en el nombre del producto (sin esto, Coto devuelve la categoría entera).
  const url = SEARCH + '?_dyncharset=utf-8&format=json&Nrpp=48&Ntk=product.displayName&Ntt=' + encodeURIComponent(query);
  const response = await fetcher(url, { signal: AbortSignal.timeout(12000), headers: { Accept: 'application/json', 'User-Agent': AGENT } });
  if (!response.ok) throw new Error('Coto Digital no respondió.');
  const items = records(await response.json()).map(product).filter(Boolean);
  return { items: rank([...new Map(items.map(row => [row.id, row])).values()], query), via: 'direct' };
}

module.exports = { openFoodFacts, parseContent, product, records, rank, sanitize, fetchCoto, IMAGE_HOSTS, TTL };

    },
    "src/core/sync.js": function (module, exports, require) {
// Sincronización offline-first con Google Drive (appDataFolder, archivo indep-datos.json).
// Fusión de tres vías: "base" (lo último sincronizado), "local" (este dispositivo) y "remoto" (Drive).
// Cada colección se fusiona registro por registro (por id); si los dos lados cambiaron lo mismo, gana el más reciente.

const FILE_NAME = 'indep-datos.json';
const DRIVE = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isIdArray = value => Array.isArray(value) && value.length > 0 && value.every(row => isObject(row) && typeof row.id === 'string');

function stable(value) {
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  if (isObject(value)) return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + stable(value[key])).join(',') + '}';
  return JSON.stringify(value) ?? 'undefined';
}
const same = (a, b) => stable(a) === stable(b);

// Datos sin la marca de guardado: sirve para saber si hubo cambios reales.
function content(state) {
  if (!state) return null;
  const { updatedAt, ...rest } = state;
  void updatedAt;
  return rest;
}

function mergeValue(base, local, remote, localWins) {
  if (same(local, remote)) return local;
  if (same(base, local)) return remote;
  if (same(base, remote)) return local;
  if ((isIdArray(local) || isIdArray(remote)) && Array.isArray(local) && Array.isArray(remote)) return mergeById(base, local, remote, localWins);
  if (isObject(local) && isObject(remote)) {
    const result = {};
    const keys = new Set([...Object.keys(local), ...Object.keys(remote)]);
    for (const key of keys) {
      const merged = mergeValue(isObject(base) ? base[key] : undefined, local[key], remote[key], localWins);
      if (merged !== undefined) result[key] = merged;
    }
    return result;
  }
  if (Array.isArray(local) && Array.isArray(remote) && [...local, ...remote].every(item => typeof item !== 'object')) {
    // Listas simples (ids silenciados, claves): unión, sin lo que un lado borró.
    const previous = new Set(Array.isArray(base) ? base : []);
    const removed = item => previous.has(item) && (!local.includes(item) || !remote.includes(item));
    return [...new Set([...local, ...remote])].filter(item => !removed(item));
  }
  return localWins ? local : remote;
}

function mergeById(base, local, remote, localWins) {
  const baseMap = new Map((Array.isArray(base) ? base : []).filter(isObject).map(row => [row.id, row]));
  const localMap = new Map(local.map(row => [row.id, row]));
  const remoteMap = new Map(remote.map(row => [row.id, row]));
  const order = [...local.map(row => row.id), ...remote.map(row => row.id).filter(id => !localMap.has(id))];
  const result = [];
  for (const id of order) {
    const b = baseMap.get(id);
    const l = localMap.get(id);
    const r = remoteMap.get(id);
    if (l && r) result.push(mergeValue(b, l, r, localWins));
    else if (l) {
      // Falta en Drive: si estaba sincronizado y acá no cambió, se borró en el otro dispositivo.
      if (!(b && same(b, l))) result.push(l);
    } else if (r) {
      if (!(b && same(b, r))) result.push(r);
    }
  }
  return result;
}

function merge3(base, local, remote) {
  const localWins = (local.updatedAt ?? '') >= (remote.updatedAt ?? '');
  const merged = mergeValue(content(base), content(local), content(remote), localWins);
  merged.updatedAt = localWins ? local.updatedAt : remote.updatedAt;
  return merged;
}

// Datos "de fábrica": la primera vez en un dispositivo nuevo se toma Drive sin preguntar.
function isPristine(state) {
  return !state || ['movements', 'transfers', 'subscriptions', 'reminders', 'receivables', 'products']
    .every(key => !Array.isArray(state[key]) || state[key].length === 0);
}

// —— Cliente mínimo de Drive (REST) ——
function driveClient(fetcher, token) {
  const headers = extra => ({ Authorization: 'Bearer ' + token(), ...extra });
  async function check(response) {
    if (response.status === 401) throw Object.assign(new Error('La sesión de Google venció. Volvé a conectar.'), { code: 'auth' });
    if (!response.ok) throw new Error('Google Drive respondió con error ' + response.status + '.');
    return response;
  }
  return {
    async find() {
      const query = encodeURIComponent("name='" + FILE_NAME + "' and trashed=false");
      const response = await check(await fetcher(DRIVE + '/files?spaces=appDataFolder&q=' + query + '&fields=files(id,modifiedTime)&pageSize=1',
        { headers: headers() }));
      return (await response.json()).files?.[0] ?? null;
    },
    async download(id) {
      const response = await check(await fetcher(DRIVE + '/files/' + id + '?alt=media', { headers: headers() }));
      return JSON.parse(await response.text());
    },
    async upload(state, id = null) {
      const boundary = 'indep' + Math.random().toString(36).slice(2);
      const metadata = id ? { name: FILE_NAME } : { name: FILE_NAME, parents: ['appDataFolder'] };
      const body = '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(metadata) +
        '\r\n--' + boundary + '\r\nContent-Type: application/json\r\n\r\n' + JSON.stringify(state) + '\r\n--' + boundary + '--';
      const url = UPLOAD + '/files' + (id ? '/' + id : '') + '?uploadType=multipart&fields=id,modifiedTime';
      const response = await check(await fetcher(url, {
        method: id ? 'PATCH' : 'POST', headers: headers({ 'Content-Type': 'multipart/related; boundary=' + boundary }), body
      }));
      return response.json();
    }
  };
}

/*
 * Un ciclo de sincronización. Devuelve { action, state } y nunca pierde datos:
 *  - Sin archivo en Drive → sube lo local (migración inicial).
 *  - Primera vez en este dispositivo con datos propios y archivo en Drive → pide elegir (fusionar / usar Drive / subir este).
 *  - Si no, fusión de tres vías, sube el resultado y lo aplica localmente.
 */
async function syncOnce({ drive, local, base, validate, choice = null }) {
  const file = await drive.find();
  if (!file) {
    const created = await drive.upload(local);
    return { action: 'uploaded-first', state: local, base: local, remoteModified: created.modifiedTime };
  }
  const remote = validate(await drive.download(file.id));
  let next;
  if (!base) {
    if (choice === 'remote' || (!choice && isPristine(local))) next = remote;
    else if (choice === 'local') next = local;
    else if (choice === 'merge') next = merge3({}, local, remote);
    else return { action: 'needs-choice', remote };
  } else {
    next = merge3(base, local, remote);
  }
  try {
    next = validate(next);
  } catch {
    // Si la fusión deja referencias rotas, se queda la versión más reciente completa (la otra queda en los respaldos).
    next = (local.updatedAt ?? '') >= (remote.updatedAt ?? '') ? local : remote;
  }
  let remoteModified = file.modifiedTime;
  if (!same(content(next), content(remote))) remoteModified = (await drive.upload(next, file.id)).modifiedTime;
  return { action: same(content(next), content(local)) ? 'in-sync' : 'pulled', state: next, base: next, remoteModified, previousLocal: local };
}

module.exports = { FILE_NAME, SCOPE, merge3, mergeValue, content, same, isPristine, driveClient, syncOnce };

    },
  };
  const resolutions = {"src/web/runtime.js":{"../core/servicio":"src/core/servicio.js","../main/data":"src/main/data.js","../core/coto-core":"src/core/coto-core.js","../core/sync":"src/core/sync.js"},"src/core/servicio.js":{"../domain/finanzas":"src/domain/finanzas.js","../domain/agenda":"src/domain/agenda.js","../domain/despensa":"src/domain/despensa.js","../domain/cotizaciones":"src/domain/cotizaciones.js","../domain/descuentos":"src/domain/descuentos.js","../domain/proyeccion":"src/domain/proyeccion.js","../domain/compras":"src/domain/compras.js","../domain/objetivos":"src/domain/objetivos.js","../domain/edicion":"src/domain/edicion.js","../main/mep":"src/main/mep.js","../main/preferences":"src/main/preferences.js"},"src/domain/finanzas.js":{"node:crypto":"node:crypto","./descuentos":"src/domain/descuentos.js"},"node:crypto":{},"src/domain/descuentos.js":{"node:crypto":"node:crypto"},"src/domain/agenda.js":{"node:crypto":"node:crypto","./finanzas":"src/domain/finanzas.js"},"src/domain/despensa.js":{"node:crypto":"node:crypto","./finanzas":"src/domain/finanzas.js"},"src/domain/cotizaciones.js":{"./finanzas":"src/domain/finanzas.js"},"src/domain/proyeccion.js":{"./cotizaciones":"src/domain/cotizaciones.js"},"src/domain/compras.js":{"node:crypto":"node:crypto","./finanzas":"src/domain/finanzas.js","./despensa":"src/domain/despensa.js","./descuentos":"src/domain/descuentos.js"},"src/domain/objetivos.js":{"node:crypto":"node:crypto","./finanzas":"src/domain/finanzas.js","./cotizaciones":"src/domain/cotizaciones.js"},"src/domain/edicion.js":{"./finanzas":"src/domain/finanzas.js"},"src/main/mep.js":{"../domain/finanzas":"src/domain/finanzas.js","../domain/cotizaciones":"src/domain/cotizaciones.js"},"src/main/preferences.js":{"./textures":"src/main/textures.js"},"src/main/textures.js":{},"src/main/data.js":{"./preferences":"src/main/preferences.js","../domain/finanzas":"src/domain/finanzas.js","../domain/agenda":"src/domain/agenda.js","../domain/despensa":"src/domain/despensa.js","../domain/cotizaciones":"src/domain/cotizaciones.js","../domain/descuentos":"src/domain/descuentos.js","../domain/compras":"src/domain/compras.js","../domain/objetivos":"src/domain/objetivos.js"},"src/core/coto-core.js":{},"src/core/sync.js":{}};
  const cache = {};
  function load(id) {
    if (cache[id]) return cache[id].exports;
    const module = { exports: {} };
    cache[id] = module;
    definitions[id](module, module.exports, spec => load(resolutions[id][spec]));
    return module.exports;
  }
  load('src/web/runtime.js');
})();
