(() => {
  'use strict';

  // Objetivos: margen mensual, metas simples o compuestas, monedas sin conversiones forzadas y simulador de cuotas.
  const view = document.querySelector('#goals');
  if (!view) return;

  const moneyFormat = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const currencyLabel = { ARS: 'ARS', ARC: 'USDs ARC', USD: 'USD Billete' };
  const priorityLabel = { alta: 'Alta', media: 'Media', baja: 'Baja' };
  const previews = new Map();
  const openGoals = new Set();
  let model;
  let signature;
  let opener;
  let submitter;
  let busy = false;

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const button = (text, handler, className = 'button') => {
    const node = el('button', className, text);
    node.type = 'button';
    node.addEventListener('click', handler);
    return node;
  };
  const money = (minor, currency = 'ARS') => minor === null || minor === undefined ? '—'
    : (currency === 'ARS' ? '$ ' : 'USD ') + moneyFormat.format(minor / 100);
  const clean = error => String(error?.message ?? error).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  const daysAgo = date => Math.max(0, Math.round((Date.parse(model.date + 'T00:00:00Z') - Date.parse(date + 'T00:00:00Z')) / 86400000));
  const decimal = minor => minor ? moneyFormat.format(minor / 100) : '';
  const readNumber = raw => {
    const text = String(raw ?? '').trim();
    if (!text) return NaN;
    return Number(/,/.test(text) ? text.replace(/\./g, '').replace(',', '.') : /^\d{1,3}(\.\d{3})+$/.test(text) ? text.replace(/\./g, '') : text);
  };

  view.innerHTML = [
    '<header class="view-header"><h1 id="goals-title" tabindex="-1">Objetivos</h1><div class="actions">',
    '  <button type="button" class="button" id="goals-settings" popovertarget="goals-settings-menu">Ajustes</button>',
    '  <button type="button" class="button primary" id="goals-new"><svg class="icon animated-icon" data-icon="plus" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2"/><path class="glyph-plus" d="M12 8v8m-4-4h8"/></svg>Nuevo objetivo</button></div></header>',
    '<div id="goals-settings-menu" class="goals-settings" popover aria-label="Ajustes de Objetivos">',
    '  <label class="shader-switch"><span>Mostrar "Te alcanza hoy / Lo juntás en X meses"</span><input id="goals-reach" class="appearance-switch" type="checkbox" role="switch"></label>',
    '  <p class="pantry-form-hint">Para calcular los plazos uso las cotizaciones en vivo por dentro (ARC con su cotización, billete con el Blue). Los precios se siguen mostrando en su moneda.</p>',
    '</div>',
    '<section class="goals-header" aria-label="Margen mensual">',
    '  <div class="goals-stat"><span class="goals-label">Plata guardada hoy</span><strong id="goals-saved"></strong><small id="goals-saved-detail"></small></div>',
    '  <div class="goals-stat"><span class="goals-label">Margen libre por mes</span><strong id="goals-margin"></strong><small id="goals-margin-detail"></small></div>',
    '  <div class="goals-stat"><span class="goals-label">Disponible acumulado</span><strong id="goals-available"></strong><small>Lo que te queda a fin de mes según el proyectado</small></div>',
    '</section>',
    '<p class="goals-totals" id="goals-totals"></p>',
    '<div id="goals-list" class="goals-list"></div>'
  ].join('');

  const dialog = el('dialog', 'pantry-dialog goals-dialog');
  dialog.setAttribute('aria-labelledby', 'goals-dialog-title');
  dialog.innerHTML = '<header class="dialog-header"><h2 id="goals-dialog-title"></h2><button type="button" class="icon-button" data-close aria-label="Cerrar">' +
    '<svg class="icon" aria-hidden="true"><use href="assets/iconos.svg#close"></use></svg></button></header>' +
    '<form class="goals-form"><div class="goals-fields"></div><p class="form-error" role="alert" hidden></p>' +
    '<footer class="dialog-actions"><button type="button" class="button" data-close>Cancelar</button><button type="submit" class="button primary"></button></footer></form>';
  document.body.append(dialog);
  const form = dialog.querySelector('form');
  const submit = dialog.querySelector('[type="submit"]');

  function input(label, name, { value = '', type = 'text', required = false, list, maxLength, inputMode, placeholder, min, max } = {}) {
    const wrap = el('label', 'goals-field');
    let control;
    if (list) {
      control = el('select');
      control.append(...list.map(([key, text]) => new Option(text, key, false, key === value)));
    } else {
      control = el('input');
      control.type = type;
      control.value = value;
      if (maxLength) control.maxLength = maxLength;
      if (inputMode) control.inputMode = inputMode;
      if (placeholder) control.placeholder = placeholder;
      if (min !== undefined) control.min = min;
      if (max !== undefined) control.max = max;
    }
    control.name = name;
    control.required = required;
    wrap.append(el('span', '', label), control);
    return wrap;
  }

  function open(title, source, fields, label, build, success, setup) {
    opener = source;
    submitter = { build, success };
    dialog.querySelector('#goals-dialog-title').textContent = title;
    dialog.querySelector('.form-error').hidden = true;
    submit.textContent = label;
    dialog.querySelector('.goals-fields').replaceChildren(...fields);
    form.oninput = null;
    form.onchange = null;
    setup?.();
    dialog.showModal();
    dialog.querySelector('.goals-fields input:not([type="hidden"]), .goals-fields select')?.focus();
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || !submitter) return;
    busy = true;
    submit.disabled = true;
    const error = dialog.querySelector('.form-error');
    try {
      const command = submitter.build(Object.fromEntries(new FormData(form)));
      if (command) {
        const next = await window.indep.applyGoals(command);
        window.indepUi.accept(next);
      }
      dialog.close();
      if (submitter.success) window.indepUi.announce(submitter.success);
    } catch (failure) {
      error.textContent = clean(failure);
      error.hidden = false;
    } finally {
      busy = false;
      submit.disabled = false;
    }
  });
  for (const close of dialog.querySelectorAll('[data-close]')) close.addEventListener('click', () => { if (!busy) dialog.close(); });
  dialog.addEventListener('close', () => { if (opener?.isConnected) opener.focus(); });

  async function run(command, success) {
    try {
      const next = await window.indep.applyGoals(command);
      window.indepUi.accept(next);
      if (success) window.indepUi.announce(success);
    } catch (error) {
      window.indepUi.announce(clean(error), true);
    }
  }

  // —— Conversión solo para previsualizar (tocando el badge) ——
  function rates() {
    return { ARC: model.walletQuotes?.arc?.buyRate4 ?? null, USD: model.blueQuote?.sellRate4 ?? null };
  }

  function convert(minor, from, to) {
    if (from === to) return minor;
    const r = rates();
    const toArs = from === 'ARS' ? minor : r[from] ? minor * r[from] / 10000 : null;
    if (toArs === null) return null;
    if (to === 'ARS') return Math.round(toArs);
    return r[to] ? Math.round(toArs * 10000 / r[to]) : null;
  }

  function totalsText(totals) {
    const parts = ['ARS', 'ARC', 'USD'].filter(key => totals[key]).map(key => key === 'ARS' ? money(totals[key]) : money(totals[key], 'USD') + (key === 'ARC' ? ' ARC' : ' billete'));
    return parts.length ? parts.join(' + ') : money(0);
  }

  function priceBadge(item, goalId) {
    const order = ['ARS', 'ARC', 'USD'];
    const key = item.id;
    const shown = previews.get(key) ?? item.currency;
    const value = convert(item.amountMinor, item.currency, shown);
    const badge = el('button', 'goal-price' + (shown !== item.currency ? ' is-preview' : ''));
    badge.type = 'button';
    badge.append(el('strong', '', value === null ? 'Sin cotización' : (shown !== item.currency ? '≈ ' : '') + money(value, shown === 'ARS' ? 'ARS' : 'USD')),
      el('small', '', currencyLabel[shown]));
    badge.setAttribute('aria-label', 'Precio de ' + item.name + ' en ' + currencyLabel[shown] + '. Tocá para ver en otra moneda.');
    badge.addEventListener('click', event => {
      event.stopPropagation();
      openGoals.add(goalId);
      previews.set(key, order[(order.indexOf(shown) + 1) % order.length]);
      if (previews.get(key) === item.currency) previews.delete(key);
      renderList();
    });
    return badge;
  }

  function goalForm(goal, source) {
    const values = goal ?? { kind: 'simple', priority: 'media', items: [{ currency: 'ARS' }] };
    const kind = input('Tipo', 'goalKind', { value: values.kind, list: [['simple', 'Simple (un solo precio)'], ['compuesto', 'Proyecto con varios ítems']] });
    const rows = el('div', 'goal-item-rows');
    const addRow = (item = { currency: 'ARS' }) => {
      const row = el('div', 'goal-item-row');
      row.dataset.id = item.id ?? '';
      row.dataset.checked = String(Boolean(item.checked));
      const name = input('Ítem', 'i-name', { value: item.name ?? '', maxLength: 100, placeholder: 'Ej.: Heladera' });
      const currency = input('Moneda', 'i-currency', { value: item.currency, list: [['ARS', 'ARS'], ['ARC', 'USDs ARC'], ['USD', 'USD Billete']] });
      const amount = input('Precio', 'i-amount', { value: decimal(item.amountMinor), inputMode: 'decimal', maxLength: 20, placeholder: '0,00' });
      const link = input('Link (opcional)', 'i-link', { value: item.link ?? '', type: 'url', maxLength: 500, placeholder: 'https://' });
      const remove = button('Quitar', () => { if (rows.children.length > 1) row.remove(); }, 'bare');
      row.append(name, currency, amount, link, remove);
      rows.append(row);
    };
    values.items.forEach(addRow);
    const more = button('+ Agregar ítem', () => { addRow(); syncKind(); }, 'bare');
    const note = window.indepNotes.editor('note', values.note ?? '', 'Notas (opcional)');
    function syncKind() {
      const compound = form.elements.goalKind.value === 'compuesto';
      more.hidden = !compound;
      if (!compound) while (rows.children.length > 1) rows.lastElementChild.remove();
      for (const remove of rows.querySelectorAll('.bare')) remove.hidden = !compound;
    }
    open(goal ? 'Editar objetivo' : 'Nuevo objetivo', source, [
      input('Nombre', 'name', { value: values.name ?? '', required: true, maxLength: 100, placeholder: 'Ej.: Mudanza' }),
      kind,
      (() => {
        const pair = el('div', 'goals-pair');
        pair.append(input('Etiqueta (opcional)', 'category', { value: values.category ?? '', maxLength: 40, placeholder: 'Ej.: Casa' }),
          input('Prioridad', 'priority', { value: values.priority, list: [['alta', 'Alta'], ['media', 'Media'], ['baja', 'Baja']] }));
        return pair;
      })(),
      rows, more, note
    ], 'Guardar objetivo', data => {
      const items = [...rows.children].map(row => ({
        id: row.dataset.id || undefined, checked: row.dataset.checked === 'true',
        name: row.querySelector('[name="i-name"]').value, currency: row.querySelector('[name="i-currency"]').value,
        amount: row.querySelector('[name="i-amount"]').value, link: row.querySelector('[name="i-link"]').value
      }));
      return { kind: 'save-goal', id: goal?.id, name: data.name, goalKind: data.goalKind, category: data.category, priority: data.priority,
        note: data.note ?? '', items, color: goal?.color ?? null };
    }, goal ? 'Objetivo actualizado.' : 'Objetivo creado.', () => {
      form.elements.goalKind.addEventListener('change', syncKind);
      syncKind();
    });
  }

  // Simulador de cuotas: valor de cuota, total y margen libre que queda.
  function planPreview(amountMinor, count, interestPct) {
    const total = Math.round(amountMinor * (1 + interestPct / 100));
    const each = count > 0 ? Math.round(total / count) : total;
    const margin = model.goals.margin.marginMinor;
    return { total, each, rest: margin - (count > 1 ? each : 0) };
  }

  function installmentsForm(goal, source, buying) {
    const pending = goal ? goal.pendingArsMinor : null;
    const wallets = model.state.wallets;
    const expense = model.state.categories.filter(row => row.scope === 'expense' && !row.archived);
    const result = el('div', 'plan-result');
    result.setAttribute('aria-live', 'polite');
    const fields = [
      input('Precio total (en la moneda de la billetera)', 'amount', { value: decimal(pending), inputMode: 'decimal', required: true, maxLength: 20 }),
      input('Forma de pago', 'count', { value: '1', list: model.goals.plans.map(n => [String(n), n === 1 ? 'Al contado' : n + ' cuotas']) }),
      input('Interés total (%)', 'interest', { value: '0', inputMode: 'decimal', maxLength: 8 }),
      result
    ];
    if (buying) {
      fields.push(input('Billetera', 'walletId', { value: 'brubank', list: wallets.map(row => [row.id, row.name + ' · ' + row.currency]) }),
        input('Categoría', 'categoryId', { value: expense[0]?.id, list: expense.map(row => [row.id, row.name]) }),
        input('Fecha de compra', 'date', { value: model.date, type: 'date', max: model.date }),
        el('p', 'pantry-form-hint', 'Al contado se descuenta de la billetera. En cuotas, se agendan todas en la Agenda (y en Próximos) para confirmarlas con ✓.'));
    }
    const update = () => {
      const amount = readNumber(form.elements.amount.value);
      const count = Number(form.elements.count.value);
      const interest = readNumber(form.elements.interest.value) || 0;
      form.elements.interest.closest('label').hidden = count === 1;
      if (!(amount > 0)) {
        result.replaceChildren(el('p', 'pantry-form-hint', 'Ingresá el precio total.'));
        return;
      }
      const plan = planPreview(Math.round(amount * 100), count, count === 1 ? 0 : interest);
      const box = el('dl', 'plan-facts');
      const fact = (label, value, className = '') => {
        const row = el('div', className);
        row.append(el('dt', '', label), el('dd', '', value));
        box.append(row);
      };
      if (count > 1) fact('Cuota', money(plan.each));
      fact('Total', money(plan.total));
      fact('Margen libre que queda por mes', money(plan.rest), plan.rest < 0 ? 'is-negative' : '');
      result.replaceChildren(box);
    };
    open(buying ? 'Ya lo compré · ' + (goal?.name ?? '') : 'Simular cuotas' + (goal ? ' · ' + goal.name : ''), source, fields,
      buying ? 'Confirmar compra' : 'Cerrar', data => buying ? {
        kind: 'buy-goal', goalId: goal?.id, amount: data.amount, count: Number(data.count), interest: data.interest ?? '0',
        walletId: data.walletId, categoryId: data.categoryId, date: data.date
      } : null, buying ? 'Compra registrada.' : '', () => {
        form.oninput = update;
        form.onchange = update;
        update();
      });
  }

  function goalCard(goal) {
    const card = el('details', 'goal-card is-' + goal.priority + (goal.boughtAt ? ' is-bought' : ''));
    card.dataset.goal = goal.id;
    if (openGoals.has(goal.id)) card.open = true;
    card.addEventListener('toggle', () => { if (card.open) openGoals.add(goal.id); else openGoals.delete(goal.id); });
    const summary = el('summary', 'goal-summary');
    const title = el('div', 'goal-title');
    title.append(el('span', 'goal-priority', priorityLabel[goal.priority]), el('strong', '', goal.name));
    if (goal.category) title.append(el('span', 'goal-tag', goal.category));
    const side = el('div', 'goal-side');
    side.append(el('span', 'goal-total', totalsText(goal.totals)));
    if (goal.boughtAt) side.append(el('span', 'goal-reach is-done', 'Comprado el ' + goal.boughtAt.split('-').reverse().join('/')));
    else if (goal.reach) side.append(el('span', 'goal-reach is-' + goal.reach.status, goal.reach.label));
    summary.append(title, side);
    if (goal.kind === 'compuesto') {
      const meter = el('meter', 'goal-progress');
      meter.min = 0;
      meter.max = goal.progress.total;
      meter.value = goal.progress.checked;
      meter.setAttribute('aria-label', goal.progress.checked + ' de ' + goal.progress.total + ' ítems listos');
      summary.append(meter);
    }
    const body = el('div', 'goal-body');
    const list = el('ul', 'goal-items');
    for (const item of goal.items) {
      const row = el('li', 'goal-item' + (item.checked ? ' is-checked' : ''));
      if (goal.kind === 'compuesto') {
        const check = el('input');
        check.type = 'checkbox';
        check.checked = item.checked;
        check.setAttribute('aria-label', 'Listo: ' + item.name);
        check.addEventListener('change', () => openGoals.add(goal.id) && run({ kind: 'toggle-item', goalId: goal.id, itemId: item.id, checked: check.checked }));
        row.append(check);
      }
      const info = el('div', 'goal-item-info');
      info.append(el('span', '', item.name));
      const meta = [];
      if (item.priceDate) {
        const days = daysAgo(item.priceDate);
        meta.push(days === 0 ? 'Precio anotado hoy' : 'Precio anotado hace ' + days + (days === 1 ? ' día' : ' días'));
      }
      if (meta.length) info.append(el('small', 'pantry-meta' + (item.priceDate && daysAgo(item.priceDate) > 30 ? ' is-old' : ''), meta.join(' · ')));
      if (item.link) {
        const link = button('Abrir link', () => window.indep.openLink(item.link).catch(error => window.indepUi.announce(clean(error), true)), 'bare goal-link');
        link.title = item.link;
        info.append(link);
      }
      row.append(info, priceBadge(item, goal.id));
      list.append(row);
    }
    body.append(list);
    if (goal.note) {
      const note = el('div', 'note-view goal-note');
      note.append(window.indepNotes.render(goal.note));
      body.append(note);
    }
    const pendingInstallments = goal.installments.filter(row => !row.paid);
    if (goal.installments.length) {
      body.append(el('p', 'pantry-meta', 'Cuotas: ' + (goal.installments.length - pendingInstallments.length) + ' de ' + goal.installments.length +
        ' pagadas' + (pendingInstallments[0] ? ' · próxima ' + pendingInstallments[0].dueDate.split('-').reverse().join('/') + ' por ' + money(pendingInstallments[0].amountMinor) : '')));
    }
    const actions = el('div', 'goal-actions');
    if (!goal.boughtAt) {
      actions.append(button('Ya lo compré', event => installmentsForm(goal, event.currentTarget, true), 'button primary'),
        button('Simular cuotas', event => installmentsForm(goal, event.currentTarget, false)));
    }
    actions.append(button('Editar', event => goalForm(goal, event.currentTarget), 'bare'),
      button('Eliminar', event => open('Eliminar objetivo', event.currentTarget, [
        el('p', 'pantry-form-hint', goal.name + ' se elimina.' + (pendingInstallments.length ? ' Sus ' + pendingInstallments.length + ' cuotas pendientes salen de la Agenda; las pagadas quedan en Movimientos.' : ''))
      ], 'Eliminar', () => ({ kind: 'delete-goal', id: goal.id }), 'Objetivo eliminado.'), 'bare is-danger'));
    body.append(actions);
    card.append(summary, body);
    return card;
  }

  function renderList() {
    const goals = model.goals.goals;
    view.querySelector('#goals-list').replaceChildren(...(goals.length ? goals.map(goalCard)
      : [el('p', 'empty', 'Todavía no hay objetivos. Creá uno simple (ej. "Bicicleta") o un proyecto con varios ítems (ej. "Mudanza").')]));
  }

  function render(data) {
    if (!data?.goals) return;
    model = data;
    const next = JSON.stringify([data.goals, data.walletQuotes, data.blueQuote, data.date]);
    if (next === signature) return;
    signature = next;
    const goals = data.goals;
    view.querySelector('#goals-saved').textContent = money(goals.savedMinor);
    view.querySelector('#goals-saved-detail').textContent = data.state.wallets.map(wallet =>
      wallet.name + ' ' + money(data.balances[wallet.id], wallet.currency)).join(' · ');
    const margin = view.querySelector('#goals-margin');
    margin.textContent = money(goals.margin.marginMinor);
    margin.classList.toggle('is-negative', goals.margin.marginMinor < 0);
    view.querySelector('#goals-margin-detail').textContent = 'Ingresos fijos ' + money(goals.margin.incomeMinor) + ' − comida ' + money(goals.margin.foodMinor) +
      ' − fijos y suscripciones ' + money(goals.margin.fixedMinor) + (goals.margin.missingRate ? ' · falta alguna cotización' : '') +
      (goals.margin.incomeMinor === 0 ? '. Marcá tu sueldo u otros ingresos como "Se repite todos los meses" para calcular el margen.' : '');
    view.querySelector('#goals-available').textContent = money(goals.availableMinor);
    view.querySelector('#goals-totals').textContent = goals.goals.some(goal => !goal.boughtAt) ? 'Pendiente en objetivos: ' + totalsText(goals.totals) : '';
    view.querySelector('#goals-reach').checked = goals.reach;
    renderList();
  }

  view.querySelector('#goals-new').addEventListener('click', event => goalForm(null, event.currentTarget));
  view.querySelector('#goals-reach').addEventListener('change', event => run({ kind: 'set-reach', reach: event.target.checked },
    event.target.checked ? 'Plazos activados.' : 'Plazos ocultos.'));

  window.goalsUi = { render };
})();
