(() => {
  'use strict';

  const ui = window.indepUi;
  const api = window.indep;
  if (!ui || !api) return;
  const $ = selector => document.querySelector(selector);
  const money = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const rate = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const monthTitle = new Intl.DateTimeFormat('es-AR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const dayTitle = new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const walletNames = { brubank: 'Brubank', arc: 'ARC' };
  const currencies = { brubank: 'ARS', arc: 'USD' };
  const typeNames = { income: 'Ingreso', expense: 'Gasto', adjustment: 'Ajuste', transfer: 'Movido' };
  const weekdayShort = ['', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'];
  let model;
  let miniMonth = null;
  let selectedDay = null;
  let recentType = '';
  let discountWallet = null;
  let editingDiscount = null;
  const busy = new Set();

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const pesos = minor => '$ ' + money.format(minor / 100);
  const amount = (minor, currency) => money.format(minor / 100) + ' ' + currency;
  const iso = (year, month0, day) => new Date(Date.UTC(year, month0, day)).toISOString().slice(0, 10);
  const weekdayOf = date => (new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7 + 1;
  const daysBetween = (from, to) => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000);
  const capitalize = text => text.charAt(0).toUpperCase() + text.slice(1);
  const clean = error => String(error?.message ?? error).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  const plain = note => window.indepNotes?.plain(note) ?? note ?? '';

  function relative(date) {
    const days = daysBetween(model.date, date);
    if (days === 0) return 'Hoy';
    if (days === 1) return 'Mañana';
    if (days === -1) return 'Ayer';
    return days < 0 ? 'Hace ' + -days + ' días' : 'En ' + days + ' días';
  }

  function ago(timestamp) {
    if (!timestamp) return '';
    const minutes = Math.max(0, Math.round((Date.now() - Date.parse(timestamp)) / 60000));
    if (minutes < 1) return 'recién';
    if (minutes < 60) return 'hace ' + minutes + ' min';
    const hours = Math.round(minutes / 60);
    return hours < 48 ? 'hace ' + hours + ' h' : 'hace ' + Math.round(hours / 24) + ' días';
  }

  // —— Movimientos: pastilla con el último y ventana con búsqueda, filtros y carga rápida ——
  function transactions() {
    const { state } = model;
    return [...state.movements, ...state.transfers.map(row => ({ ...row, type: 'transfer' }))].sort((a, b) =>
      b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  }

  function signed(row) {
    if (row.type === 'transfer') return '−' + amount(row.debitMinor, currencies[row.fromWalletId]) + ' → +' + amount(row.creditMinor, currencies[row.toWalletId]);
    const sign = row.type === 'expense' ? '−' : row.amountMinor < 0 ? '' : '+';
    return sign + amount(row.amountMinor, currencies[row.walletId]);
  }

  function describe(row) {
    const category = model.state.categories.find(item => item.id === row.categoryId)?.name;
    return plain(row.note) || category || typeNames[row.type];
  }

  function renderPill() {
    const last = transactions()[0];
    $('#recent-pill-text').textContent = last ? describe(last) + ' · ' + signed(last) : 'Todavía no hay movimientos';
    $('#recent-open').setAttribute('aria-label', 'Último movimiento: ' + $('#recent-pill-text').textContent + '. Abrir movimientos.');
  }

  function renderRecent() {
    const dialog = $('#recent-dialog');
    if (!dialog.open) return;
    const query = $('#recent-search').value.trim().toLowerCase();
    const wallet = $('#recent-wallet').value;
    const categories = new Map(model.state.categories.map(item => [item.id, item.name.toLowerCase()]));
    const rows = transactions().filter(row => (!recentType || row.type === recentType) &&
      (!wallet || [row.walletId, row.fromWalletId, row.toWalletId].includes(wallet)) &&
      (!query || [plain(row.note).toLowerCase(), categories.get(row.categoryId) ?? '', signed(row), row.date.split('-').reverse().join('/')]
        .some(text => text.includes(query)))).slice(0, 60);
    const list = $('#recent-list');
    if (!rows.length) {
      list.replaceChildren(el('li', 'recent-empty', query || wallet || recentType ? 'No hay movimientos con estos filtros.' : 'Todavía no hay movimientos.'));
      return;
    }
    list.replaceChildren(...rows.map(row => {
      const item = el('li', 'recent-row is-' + row.type);
      const main = el('div', 'recent-main');
      main.append(el('strong', '', describe(row)));
      const meta = [row.date.split('-').reverse().join('/'), typeNames[row.type],
        row.type === 'transfer' ? walletNames[row.fromWalletId] + ' → ' + walletNames[row.toWalletId] : walletNames[row.walletId]];
      if (row.recurring) meta.push('Fijo');
      if (row.discount) meta.push('Ahorro ' + amount(row.discount.savedMinor, currencies[row.walletId]) + ' en ' + row.discount.merchant);
      main.append(el('small', '', meta.join(' · ')));
      item.append(main, el('span', 'recent-amount', signed(row)));
      return item;
    }));
  }

  $('#recent-open').addEventListener('click', () => {
    $('#recent-dialog').showModal();
    renderRecent();
    $('#recent-search').focus();
  });
  $('#recent-search').addEventListener('input', renderRecent);
  $('#recent-wallet').addEventListener('change', renderRecent);
  for (const control of document.querySelectorAll('[data-recent-type]')) {
    control.addEventListener('click', () => {
      recentType = control.dataset.recentType;
      for (const other of document.querySelectorAll('[data-recent-type]')) other.setAttribute('aria-pressed', String(other === control));
      renderRecent();
    });
  }
  for (const control of document.querySelectorAll('[data-quick]')) {
    control.addEventListener('click', () => {
      $('#recent-dialog').close();
      ui.openFinance(control.dataset.quick);
    });
  }
  $('#recent-history').addEventListener('click', () => {
    $('#recent-dialog').close();
    ui.showRoute('history', true);
  });

  // —— Proyectado fin de mes ——
  function renderProjection() {
    const projection = model.projection;
    const value = $('#projection-value');
    const detail = $('#projection-detail');
    if (!projection || projection.projectedMinor === null) {
      value.textContent = 'Falta la cotización';
      detail.replaceChildren(el('p', '', 'Para proyectar hace falta la cotización de las cuentas en dólares.'));
      return;
    }
    value.textContent = pesos(projection.projectedMinor);
    const list = (title, rows, sign) => {
      const box = el('div', 'projection-group');
      box.append(el('strong', '', title + ' · ' + sign + pesos(rows.reduce((sum, row) => sum + row.amountMinor, 0))));
      const ul = el('ul');
      for (const row of rows) ul.append(el('li', '', row.name + (row.date ? ' · ' + row.date.slice(8, 10) + '/' + row.date.slice(5, 7) : ' · fijo') + ' · ' + pesos(row.amountMinor)));
      if (!rows.length) ul.append(el('li', 'is-empty', 'Nada pendiente este mes.'));
      box.append(ul);
      return box;
    };
    detail.replaceChildren(
      el('p', '', 'Total actual + ingresos pendientes − gastos fijos pendientes hasta el ' + projection.endDate.split('-').reverse().join('/') + '.'),
      list('Ingresos pendientes', projection.income, '+'), list('Gastos fijos pendientes', projection.fixed, '−')
    );
    if (projection.missingRate) detail.append(el('p', 'field-hint', 'Algún importe en dólares quedó afuera porque falta la cotización.'));
  }
  $('#projection-toggle').addEventListener('click', event => {
    const detail = $('#projection-detail');
    detail.hidden = !detail.hidden;
    event.currentTarget.setAttribute('aria-expanded', String(!detail.hidden));
    event.currentTarget.textContent = detail.hidden ? 'Ver cálculo' : 'Ocultar cálculo';
  });

  // —— Cotización de la cuenta en dólares ——
  function renderQuote() {
    const quote = model.walletQuotes?.arc;
    if (!quote) return;
    const select = $('#arc-quote-source');
    if (document.activeElement !== select) select.value = quote.source;
    $('#arc-quote-manual').hidden = select.value !== 'manual';
    const label = $('#arc-quote-label');
    if (!quote.buyRate4) {
      label.textContent = 'Cotización ' + quote.label + ': sin datos todavía. Tocá ↻ para actualizar.';
      return;
    }
    const when = quote.status === 'manual' ? 'valor fijo' : ago(quote.updatedAt) + (quote.status === 'live' ? '' : quote.status === 'cache' ? '' : '');
    label.textContent = 'Cotización ' + quote.label + ': $ ' + rate.format(quote.buyRate4 / 10000) + (when ? ' · ' + when : '');
  }

  async function saveQuote(source, rateText) {
    try {
      const next = await api.setWalletQuote({ walletId: 'arc', source, rate: rateText });
      ui.accept(next);
      ui.announce('ARC ahora se cotiza con ' + next.walletQuotes.arc.label + '.');
    } catch (error) {
      ui.announce(clean(error), true);
    }
  }
  $('#arc-quote-source').addEventListener('change', event => {
    const source = event.target.value;
    $('#arc-quote-manual').hidden = source !== 'manual';
    if (source === 'manual') {
      $('#arc-quote-rate').focus();
      return;
    }
    void saveQuote(source);
  });
  $('#arc-quote-save').addEventListener('click', () => void saveQuote('manual', $('#arc-quote-rate').value));
  $('#arc-quote-refresh').addEventListener('click', async event => {
    const button = event.currentTarget;
    button.setAttribute('aria-busy', 'true');
    try {
      await ui.requestQuote(true);
    } finally {
      button.removeAttribute('aria-busy');
    }
  });

  // —— Próximos en Agenda con confirmación en un toque ——
  function upcoming() {
    const { agenda } = model;
    const horizon = iso(+model.date.slice(0, 4), +model.date.slice(5, 7) - 1, +model.date.slice(8, 10) + 30);
    const rows = [
      ...agenda.receivables.filter(row => row.status === 'pending').map(row => ({
        kind: 'income', item: row, date: row.dueDate, name: row.name, amountText: '+' + amount(row.amountMinor, currencies[row.walletId]),
        action: { kind: 'confirm-receivable', id: row.id }, actionLabel: 'Marcar cobrado ' + row.name
      })),
      ...agenda.subscriptions.filter(row => row.active && row.nextDue).map(row => ({
        kind: 'payment', item: row, date: row.nextDue, name: row.name,
        amountText: row.estimatedMinor === null ? 'Falta cotización' : '−' + amount(row.estimatedMinor, row.estimateCurrency),
        action: row.nextDue <= model.date && row.estimatedMinor !== null ? { kind: 'pay-subscription', id: row.id, dueDate: row.nextDue } : null,
        actionLabel: 'Confirmar pago de ' + row.name
      })),
      ...agenda.reminders.filter(row => row.active && row.nextDue).map(row => ({
        kind: 'payment', item: row, date: row.nextDue, name: row.name, amountText: '−' + amount(row.estimatedMinor, currencies[row.walletId]),
        action: row.due ? { kind: 'confirm-reminder', id: row.id, dueDate: row.nextDue } : null, actionLabel: 'Confirmar compra de ' + row.name
      })),
      // Cuotas de Objetivos: se confirman con ✓ cuando vencen.
      ...(model.goals?.upcomingInstallments ?? []).map(row => ({
        kind: 'payment', item: row, date: row.dueDate, name: row.name, amountText: '−' + amount(row.amountMinor, currencies[row.walletId]),
        action: row.dueDate <= model.date ? { api: 'goals', kind: 'pay-installment', id: row.id } : null, actionLabel: 'Pagar ' + row.name
      })),
      // Día de compra del planificador ("Voy a comprar").
      ...(model.shopping?.nextDate ? [{
        kind: 'shopping', item: { id: 'shopping', name: 'Compra del súper', color: null }, date: model.shopping.nextDate,
        name: model.shopping.countdown?.label ?? 'Compra del súper', amountText: model.shopping.totalMinor ? '≈ ' + amount(model.shopping.totalMinor, 'ARS') : '',
        action: null
      }] : [])
    ];
    return rows.filter(row => !row.date || row.date <= horizon)
      .sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999') || a.name.localeCompare(b.name));
  }

  function renderUpcoming() {
    const list = $('#home-upcoming-list');
    const rows = upcoming();
    if (!rows.length) {
      list.replaceChildren(el('li', 'upcoming-empty', 'No hay vencimientos ni cobros en los próximos 30 días.'));
      return;
    }
    list.replaceChildren(...rows.map(row => {
      const item = el('li', 'upcoming-row is-' + row.kind);
      if (row.date && row.date === selectedDay) item.classList.add('is-highlighted');
      if (row.item.color) window.indepPalette?.paint(item, row.item.color);
      const main = el('button', 'upcoming-main');
      main.type = 'button';
      main.setAttribute('aria-label', row.name + ', ' + (row.date ? relative(row.date) : 'sin fecha') + ', ' + row.amountText + '. Marcar el día en el calendario.');
      const when = row.date ? relative(row.date) + ' · ' + row.date.slice(8, 10) + '/' + row.date.slice(5, 7) : 'Sin fecha';
      main.append(el('strong', '', row.name), el('small', row.date && row.date < model.date ? 'is-late' : '', when));
      main.addEventListener('click', () => {
        if (!row.date) return;
        miniMonth = row.date.slice(0, 7);
        selectedDay = row.date;
        renderMini();
        renderUpcoming();
      });
      item.append(main, el('span', 'upcoming-amount', row.amountText));
      if (row.action) {
        const confirm = el('button', 'upcoming-confirm');
        confirm.type = 'button';
        confirm.setAttribute('aria-label', row.actionLabel);
        confirm.title = row.kind === 'income' ? 'Marcar cobrado' : 'Confirmar pago';
        confirm.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
        const key = row.action.kind + row.action.id;
        confirm.disabled = busy.has(key);
        confirm.addEventListener('click', async () => {
          if (busy.has(key)) return;
          busy.add(key);
          confirm.disabled = true;
          try {
            const { api: target, ...command } = row.action;
            const next = await (target === 'goals' ? api.applyGoals(command) : api.applyAgenda(command));
            busy.delete(key);
            ui.accept(next);
            ui.announce(row.kind === 'income'
              ? row.name + (row.date && row.date > model.date ? ' entra en tu cuenta el ' + row.date.split('-').reverse().join('/') + '.' : ' sumado a tu cuenta.')
              : row.name + ' registrado como gasto.');
          } catch (error) {
            busy.delete(key);
            confirm.disabled = false;
            ui.announce(clean(error), true);
          }
        });
        item.append(confirm);
      }
      return item;
    }));
  }

  // —— Mini calendario con puntos: ingresos pendientes, pagos y descuentos ——
  function dayMarks(date) {
    const { agenda } = model;
    const marks = { income: [], payment: [], discount: [], shopping: [] };
    for (const row of model.goals?.upcomingInstallments ?? []) if (row.dueDate === date) marks.payment.push(row.name);
    if (model.shopping?.nextDate === date) marks.shopping.push('Compra del súper');
    for (const row of agenda.receivables) if (row.status === 'pending' && row.dueDate === date) marks.income.push(row.name);
    for (const row of agenda.subscriptions) if (row.active && row.nextDue === date) marks.payment.push(row.name);
    for (const row of agenda.reminders) if (row.active && row.nextDue === date) marks.payment.push(row.name);
    const day = weekdayOf(date);
    for (const rule of model.discounts ?? []) {
      if (rule.active && rule.weekdays.includes(day)) marks.discount.push(rule.merchant + ' ' + rule.percent + '% (' + walletNames[rule.walletId] + ')');
    }
    return marks;
  }

  function renderMini() {
    miniMonth ??= model.date.slice(0, 7);
    const [year, month] = miniMonth.split('-').map(Number);
    $('#mini-cal-title').textContent = capitalize(monthTitle.format(new Date(Date.UTC(year, month - 1, 1))).replace(' de ', ' '));
    const lead = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
    const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const cells = [];
    for (let index = 0; index < lead; index++) cells.push(el('span', 'mini-day is-blank'));
    for (let day = 1; day <= days; day++) {
      const date = miniMonth + '-' + String(day).padStart(2, '0');
      const marks = dayMarks(date);
      const cell = el('button', 'mini-day');
      cell.type = 'button';
      cell.dataset.date = date;
      if (date === model.date) {
        cell.classList.add('is-today');
        cell.setAttribute('aria-current', 'date');
      }
      cell.setAttribute('aria-pressed', String(date === selectedDay));
      const parts = [marks.income.length && marks.income.length + ' ingreso pendiente', marks.payment.length && marks.payment.length + ' pago',
        marks.discount.length && 'descuento', marks.shopping.length && 'día de compra'].filter(Boolean);
      cell.setAttribute('aria-label', capitalize(dayTitle.format(new Date(date + 'T00:00:00Z')).replace(',', '')) + (parts.length ? ', ' + parts.join(', ') : ''));
      cell.append(el('span', 'mini-num', String(day)));
      const dots = el('span', 'mini-dots');
      dots.setAttribute('aria-hidden', 'true');
      for (const kind of ['income', 'payment', 'discount', 'shopping']) if (marks[kind].length) dots.append(el('span', 'dot is-' + kind));
      cell.append(dots);
      cell.addEventListener('click', () => {
        selectedDay = selectedDay === date ? null : date;
        renderMini();
        renderUpcoming();
        $('#home-upcoming-list .is-highlighted')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      });
      cells.push(cell);
    }
    while (cells.length % 7) cells.push(el('span', 'mini-day is-blank'));
    $('#mini-cal-grid').replaceChildren(...cells);
    const note = $('#mini-cal-day');
    if (!selectedDay) {
      note.textContent = 'Tocá un día para ver qué pasa.';
      return;
    }
    const marks = dayMarks(selectedDay);
    const lines = [...marks.income.map(name => 'Cobro: ' + name), ...marks.payment.map(name => 'Pago: ' + name), ...marks.discount.map(name => 'Descuento: ' + name)];
    note.textContent = capitalize(dayTitle.format(new Date(selectedDay + 'T00:00:00Z')).replace(',', '')) + ' · ' + (lines.length ? lines.join(' · ') : 'sin eventos');
  }
  $('#mini-prev').addEventListener('click', () => {
    const [year, month] = miniMonth.split('-').map(Number);
    miniMonth = iso(year, month - 2, 1).slice(0, 7);
    renderMini();
  });
  $('#mini-next').addEventListener('click', () => {
    const [year, month] = miniMonth.split('-').map(Number);
    miniMonth = iso(year, month, 1).slice(0, 7);
    renderMini();
  });

  // —— Botón flotante: el menú se cierra al elegir ——
  for (const control of document.querySelectorAll('#fab-menu [data-operation]')) {
    control.addEventListener('click', () => $('#fab-menu').hidePopover(), { capture: true });
  }

  // —— Descuentos por billetera ——
  const dayNames = ['', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
  const form = $('#discount-form');

  function resetDiscountForm() {
    editingDiscount = null;
    form.reset();
    $('#discount-form-title').textContent = 'Nuevo descuento';
    $('#discount-submit').textContent = 'Agregar descuento';
    $('#discount-cancel-edit').hidden = true;
    $('#discount-error').hidden = true;
  }

  function renderDiscounts() {
    for (const badge of document.querySelectorAll('[data-discount-count]')) {
      const count = (model.discounts ?? []).filter(rule => rule.walletId === badge.dataset.discountCount && rule.active).length;
      badge.textContent = count ? ' · ' + count : '';
    }
    if (!$('#discount-dialog').open) return;
    const rows = (model.discounts ?? []).filter(rule => rule.walletId === discountWallet);
    const list = $('#discount-list');
    if (!rows.length) {
      list.replaceChildren(el('li', 'discount-empty', 'Todavía no cargaste descuentos para esta billetera.'));
      return;
    }
    list.replaceChildren(...rows.map(rule => {
      const item = el('li', 'discount-row');
      const info = el('div');
      info.append(el('strong', '', rule.merchant + ' · ' + rule.percent + '%'),
        el('small', '', rule.weekdays.map(day => dayNames[day]).join(', ') + ' · ' +
          (rule.capMinor ? 'tope ' + amount(rule.capMinor, currencies[rule.walletId]) + (rule.capPeriod === 'month' ? ' por mes' : ' por compra') : 'sin tope') +
          ' · ' + { ambos: 'presencial y online', presencial: 'presencial', online: 'online' }[rule.channel]));
      const actions = el('div', 'discount-actions');
      const edit = el('button', 'bare', 'Editar');
      edit.type = 'button';
      edit.addEventListener('click', () => {
        editingDiscount = rule.id;
        form.elements.merchant.value = rule.merchant;
        for (const box of form.querySelectorAll('[name="weekdays"]')) box.checked = rule.weekdays.includes(Number(box.value));
        form.elements.percent.value = rule.percent;
        form.elements.cap.value = rule.capMinor ? money.format(rule.capMinor / 100) : '';
        form.elements.capPeriod.value = rule.capPeriod;
        form.elements.channel.value = rule.channel;
        $('#discount-form-title').textContent = 'Editar · ' + rule.merchant;
        $('#discount-submit').textContent = 'Guardar cambios';
        $('#discount-cancel-edit').hidden = false;
        form.elements.merchant.focus();
      });
      const remove = el('button', 'bare is-danger', 'Quitar');
      remove.type = 'button';
      remove.addEventListener('click', async () => {
        try {
          ui.accept(await api.deleteDiscount({ id: rule.id }));
          ui.announce('Descuento de ' + rule.merchant + ' quitado.');
          if (editingDiscount === rule.id) resetDiscountForm();
        } catch (error) {
          ui.announce(clean(error), true);
        }
      });
      actions.append(edit, remove);
      item.append(info, actions);
      return item;
    }));
  }

  for (const control of document.querySelectorAll('[data-discounts]')) {
    control.addEventListener('click', () => {
      discountWallet = control.dataset.discounts;
      $('#discount-title').textContent = 'Descuentos · ' + walletNames[discountWallet];
      resetDiscountForm();
      $('#discount-dialog').showModal();
      renderDiscounts();
    });
  }
  $('#discount-cancel-edit').addEventListener('click', resetDiscountForm);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const data = new FormData(form);
    const submit = $('#discount-submit');
    submit.disabled = true;
    $('#discount-error').hidden = true;
    try {
      const next = await api.saveDiscount({
        id: editingDiscount, walletId: discountWallet, merchant: data.get('merchant'),
        weekdays: data.getAll('weekdays').map(Number), percent: Number(data.get('percent')),
        cap: data.get('cap'), capPeriod: data.get('capPeriod'), channel: data.get('channel')
      });
      ui.accept(next);
      ui.announce(editingDiscount ? 'Descuento actualizado.' : 'Descuento agregado.');
      resetDiscountForm();
    } catch (error) {
      $('#discount-error').textContent = clean(error);
      $('#discount-error').hidden = false;
    } finally {
      submit.disabled = false;
    }
  });

  window.inicioUi = {
    render(data) {
      if (!data?.state) return;
      model = data;
      renderPill();
      renderRecent();
      renderProjection();
      renderQuote();
      renderDiscounts();
      renderUpcoming();
      renderMini();
    },
    weekdayShort
  };
})();
