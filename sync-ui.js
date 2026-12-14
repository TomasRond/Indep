(() => {
  'use strict';

  // Sincronización con Google Drive: ajustes, estado en vivo, ↻ manual y elección la primera vez.
  const api = window.indep;
  const $ = id => document.getElementById(id);
  const form = $('sync-form');
  if (!form || !api?.syncStatus) return;
  const proxyForm = $('coto-proxy-form');
  const statusText = $('sync-status-text');
  const pill = $('sync-pill');
  const choice = $('sync-choice-dialog');
  const desktop = api.platform === 'desktop';
  const clean = error => String(error?.message ?? error).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  let status = { connected: false, phase: 'idle' };
  let filled = false;

  $('sync-secret-field').hidden = !desktop;

  function ago(iso) {
    if (!iso) return '';
    const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
    if (minutes < 1) return 'recién';
    if (minutes < 60) return 'hace ' + minutes + ' min';
    const hours = Math.round(minutes / 60);
    return hours < 24 ? 'hace ' + hours + ' h' : 'hace ' + Math.round(hours / 24) + ' días';
  }

  // Texto claro del estado: Sincronizado hace X min · Guardando… · Modo sin conexión — cambios pendientes de subir.
  function describe() {
    if (!status.connected) return ['off', 'Sin conectar'];
    if (status.phase === 'syncing') return ['syncing', 'Guardando…'];
    if (status.phase === 'offline') return ['offline', status.dirty ? 'Modo sin conexión — cambios pendientes de subir' : 'Modo sin conexión'];
    if (status.phase === 'auth') return ['error', 'Tocá ↻ para renovar la sesión de Google'];
    if (status.phase === 'error') return ['error', 'No se pudo sincronizar: ' + (status.error ?? 'error desconocido')];
    if (status.needsChoice) return ['error', 'Elegí cómo combinar los datos con Drive'];
    if (status.dirty) return ['pending', 'Cambios pendientes de subir'];
    return ['ok', status.lastSyncedAt ? 'Sincronizado ' + ago(status.lastSyncedAt) : 'Conectado'];
  }

  function paint() {
    const [phase, text] = describe();
    statusText.dataset.phase = phase;
    statusText.textContent = text;
    pill.hidden = !status.connected;
    pill.dataset.phase = phase;
    pill.querySelector('.sync-pill-text').textContent = phase === 'ok' ? 'Drive ✓' : phase === 'syncing' ? 'Guardando…' : phase === 'offline' ? 'Sin conexión' : 'Drive';
    pill.title = text;
    pill.setAttribute('aria-label', 'Google Drive: ' + text + '. Tocá para sincronizar.');
    $('sync-now').hidden = !status.connected;
    $('sync-disconnect').hidden = !status.connected;
    $('sync-connect').textContent = status.connected ? 'Volver a conectar' : 'Conectar con Google Drive';
    if (status.needsChoice && !choice.open) choice.showModal();
  }

  async function refresh(next) {
    status = next ?? await api.syncStatus();
    paint();
    // Si llegaron datos desde Drive, se recarga la vista con lo nuevo.
    if (status.changed) window.indepUi?.accept(await api.state());
  }

  function fill(model) {
    const settings = model?.state?.settings?.plataforma ?? {};
    if (!filled || document.activeElement?.form !== form) form.elements.googleClientId.value = settings.googleClientId ?? '';
    if (!filled || document.activeElement?.form !== proxyForm) proxyForm.elements.cotoProxyUrl.value = settings.cotoProxyUrl ?? '';
    filled = true;
  }

  async function run(task, button) {
    $('sync-error').hidden = true;
    if (button) button.disabled = true;
    try {
      await refresh(await task());
    } catch (error) {
      $('sync-error').textContent = clean(error);
      $('sync-error').hidden = false;
      await refresh();
    } finally {
      if (button) button.disabled = false;
    }
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    run(async () => {
      const id = form.elements.googleClientId.value.trim();
      window.indepUi.accept(await api.setPlatform({ googleClientId: id }));
      const result = await api.syncConnect({ secret: form.elements.clientSecret.value });
      form.elements.clientSecret.value = '';
      window.indepUi.announce(result.connected ? 'Google Drive conectado.' : 'No se pudo conectar.');
      return result;
    }, $('sync-connect'));
  });
  $('sync-disconnect').addEventListener('click', async () => {
    if (!await window.indepUi.confirm('Desconectar Google Drive', 'Los datos quedan en este dispositivo y en tu Drive. Solo se deja de sincronizar.', 'Desconectar')) return;
    run(() => api.syncDisconnect());
  });
  const syncNow = event => run(() => api.syncNow(), event.currentTarget);
  $('sync-now').addEventListener('click', syncNow);
  pill.addEventListener('click', syncNow);
  proxyForm.addEventListener('submit', async event => {
    event.preventDefault();
    try {
      window.indepUi.accept(await api.setPlatform({ cotoProxyUrl: proxyForm.elements.cotoProxyUrl.value }));
      window.indepUi.announce('URL del puente de Coto guardada.');
    } catch (error) {
      window.indepUi.announce(clean(error), true);
    }
  });
  choice.addEventListener('click', event => {
    const option = event.target.closest('[data-sync-choice]');
    if (!option) return;
    choice.close();
    status.needsChoice = false;
    if (option.dataset.syncChoice) run(() => api.syncChoice(option.dataset.syncChoice));
    else paint();
  });
  choice.addEventListener('cancel', () => { status.needsChoice = false; });

  api.onSyncChange?.(() => { void refresh(); });
  setInterval(paint, 30000);
  window.syncUi = { render: fill, refresh };
  void refresh();
})();
