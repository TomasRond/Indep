(() => {
  'use strict';

  const agenda = document.querySelector('#agenda');
  const expenses = document.querySelector('#expenses');
  if (!agenda || !expenses) return;

  const types = {
    subscription: { tab: 'Suscripciones', add: 'Nueva suscripción', singular: 'suscripción' },
    reminder: { tab: 'Recordatorios', add: 'Nuevo recordatorio', singular: 'recordatorio' },
    receivable: { tab: 'Cobros', add: 'Nuevo cobro', singular: 'cobro' }
  };
  const collections = { subscription: 'subscriptions', reminder: 'reminders', receivable: 'receivables' };
  const frequency = { monthly: 'Mensual', yearly: 'Anual' };
  const formatMoney = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const formatDecimal = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 4, useGrouping: false });
  const formatRate = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 4 });
  const months = new Intl.DateTimeFormat('es-AR', { month: 'long', timeZone: 'UTC' });
  const svgNS = 'http://www.w3.org/2000/svg';

  const kindLabels = { subscription: 'Suscripción', reminder: 'Recordatorio', receivable: 'Cobro', installment: 'Cuota', shopping: 'Compra' };
  const kindOrder = { receivable: 0, subscription: 1, reminder: 2, installment: 3, shopping: 4 };
  const filterLabels = [['all', 'Todos'], ['subscription', 'Suscripciones'], ['reminder', 'Recordatorios'], ['receivable', 'Cobros'], ['installment', 'Cuotas']];
  const weekdayLong = new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const pad = value => String(value).padStart(2, '0');
  const isoOf = (year, month0, day) => new Date(Date.UTC(year, month0, day)).toISOString().slice(0, 10);
  const shiftDays = (date, days) => isoOf(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10) + days);
  const daysBetween = (from, to) => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000);
  const monthEnd = ym => isoOf(+ym.slice(0, 4), +ym.slice(5, 7), 0);
  const clampDay = (ym, day) => ym + '-' + pad(Math.min(day, +monthEnd(ym).slice(8)));
  const shiftMonth = (ym, months) => isoOf(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + months, 1).slice(0, 7);
  const capitalize = text => text.charAt(0).toUpperCase() + text.slice(1);
  const monthName = ym => capitalize(months.format(new Date(ym + '-01T00:00:00Z'))) + ' ' + ym.slice(0, 4);
  const dayName = date => capitalize(weekdayLong.format(new Date(date + 'T00:00:00Z')).replace(',', ''));
  const shortDate = date => date.slice(8, 10) + '/' + date.slice(5, 7);
  const plusIcon = '<svg class="icon animated-icon" data-icon="plus" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2"/><path class="glyph-plus" d="M12 8v8m-4-4h8"/></svg>';
  const chevron = path => '<svg class="icon fc-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="' + path + '"/></svg>';

  let filter = 'all';
  let viewMonth = null;
  let selectedDate = null;
  let showMonth = false;
  let activePeriod = '1m';
  let model;
  let submitCommand;
  let dialogOpener;
  let submitting = false;

  agenda.innerHTML = [
    '<header class="view-header agenda-header"><h1 id="agenda-title" tabindex="-1">Agenda</h1>',
    '  <button type="button" id="agenda-add" class="button primary" popovertarget="agenda-add-menu">' + plusIcon + 'Nuevo evento</button></header>',
    '<div id="agenda-add-menu" class="agenda-menu" popover aria-label="Tipo de evento">',
    '  <p class="agenda-menu-caption" id="agenda-menu-caption"></p>',
    '  <button type="button" data-new="subscription">Suscripción</button>',
    '  <button type="button" data-new="reminder">Recordatorio</button>',
    '  <button type="button" data-new="receivable">Cobro</button>',
    '</div>',
    '<dl class="fc-telemetry agenda-summary" aria-label="Resumen del mes">',
    '  <div><dt>Gastos del mes</dt><dd id="fc-debits"></dd></div>',
    '  <div><dt>Ingresos pendientes</dt><dd id="fc-credits"></dd></div>',
    '  <div><dt>Próximo evento</dt><dd id="fc-next-event"></dd></div>',
    '</dl>',
    '<div id="agenda-filters" class="agenda-filters" role="group" aria-label="Filtrar eventos del mes"></div>',
    '<div class="fc-layout">',
    '  <section class="fc-calendar" aria-labelledby="fc-month">',
    '    <header class="fc-head">',
    '      <div class="fc-nav">',
    '        <button type="button" class="icon-button fc-step" id="fc-prev" aria-label="Mes anterior">' + chevron('m14 5-7 7 7 7') + '</button>',
    '        <h2 id="fc-month" aria-live="polite"></h2>',
    '        <button type="button" class="icon-button fc-step" id="fc-next" aria-label="Mes siguiente">' + chevron('m10 5 7 7-7 7') + '</button>',
    '      </div>',
    '      <button type="button" class="button fc-today" id="fc-today">Hoy</button>',
    '    </header>',
    '    <div class="fc-weekdays" aria-hidden="true"><span>Lun</span><span>Mar</span><span>Mié</span><span>Jue</span><span>Vie</span><span>Sáb</span><span>Dom</span></div>',
    '    <div id="fc-grid" class="fc-grid" role="group" aria-labelledby="fc-month"></div>',
    '  </section>',
    '  <aside class="fc-side" aria-label="Resumen del mes">',
    '    <div class="fc-list-head">',
    '      <h2 id="fc-list-title"></h2>',
    '      <label class="shader-switch fc-month-toggle"><span>Ver todo el mes</span><input id="fc-all" class="appearance-switch" type="checkbox" role="switch"></label>',
    '    </div>',
    '    <button type="button" class="bare fc-add-day" id="fc-add-day">' + plusIcon + 'Agregar en este día</button>',
    '    <ul id="fc-events" class="fc-events" aria-labelledby="fc-list-title"></ul>',
    '    <p id="fc-undated" class="fc-undated" hidden></p>',
    '  </aside>',
    '</div>'
  ].join('');
  expenses.innerHTML = [
    '<header class="view-header"><h1 id="expenses-title" tabindex="-1">Gastos</h1></header>',
    '<div class="expenses-heading"><div><p id="expenses-dates" class="expense-meta"></p>',
    '  <p id="expenses-total" class="expenses-total"></p></div>',
    '  <label>Período<select id="expenses-period"></select></label></div>',
    '<p id="expenses-unpriced-summary" class="expenses-notice" hidden></p>',
    '<div id="expenses-graph" class="expenses-graph"></div>',
    '<div class="expenses-breakdown">',
    '  <section aria-labelledby="expenses-categories-title"><h2 id="expenses-categories-title">Por categoría</h2><div id="expenses-categories"></div></section>',
    '  <section aria-labelledby="expenses-series-title"><h2 id="expenses-series-title">Evolución</h2><div id="expenses-series"></div></section>',
    '</div>',
    '<section id="expenses-unpriced" class="expenses-unpriced" aria-labelledby="expenses-unpriced-title" hidden>',
    '  <h2 id="expenses-unpriced-title">Gastos en USD sin cotización</h2><div id="expenses-unpriced-items"></div></section>'
  ].join('');

  const dialog = document.createElement('dialog');
  dialog.id = 'agenda-dialog';
  dialog.className = 'agenda-dialog';
  dialog.setAttribute('aria-labelledby', 'agenda-dialog-title');
  dialog.innerHTML = [
    '<header class="dialog-header"><h2 id="agenda-dialog-title"></h2>',
    '  <button type="button" class="icon-button" id="agenda-close" aria-label="Cerrar">',
    '    <svg class="icon" aria-hidden="true"><use href="assets/iconos.svg#close"></use></svg></button></header>',
    '<form id="agenda-form"><div id="agenda-fields"></div>',
    '  <p id="agenda-error" class="form-error" role="alert" hidden></p>',
    '  <footer class="dialog-actions"><button type="button" id="agenda-cancel" class="button">Cancelar</button>',
    '  <button type="submit" id="agenda-submit" class="button primary">Guardar</button></footer>',
    '</form>'
  ].join('');
  document.body.append(dialog);

  function element(tag, className, text) {
    const item = document.createElement(tag);
    if (className) item.className = className;
    if (text !== undefined) item.textContent = text;
    return item;
  }

  function button(label, action, style = 'button') {
    const control = element('button', style, label);
    control.type = 'button';
    control.addEventListener('click', action);
    return control;
  }

  function money(amount, currency = 'ARS') {
    return amount === null || amount === undefined ? 'Cotización pendiente' : formatMoney.format(amount / 100) + ' ' + currency;
  }

  function dateLabel(date) {
    if (!date) return 'Sin fecha';
    const [year, month, day] = date.split('-');
    return day + '/' + month + '/' + year;
  }

  function decimalText(value, factor = 100) {
    return value === null || value === undefined ? '' : formatDecimal.format(value / factor);
  }

  function cleanMessage(error) {
    return String(error?.message ?? error).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  }

  function wallet(id) {
    return model.state.wallets.find(row => row.id === id);
  }

  function empty(label) {
    return element('p', 'empty', label);
  }

  function sectionItem(title, detail, status, statusType, actions, preview) {
    const row = element('li', 'agenda-row');
    const content = element('div', 'agenda-row-main');
    const caption = element('div', 'agenda-row-caption');
    caption.append(element('h3', '', title));
    if (status) caption.append(element('span', 'agenda-state' + (statusType ? ' ' + statusType : ''), status));
    content.append(caption, element('p', 'agenda-row-detail', detail));
    if (preview) content.append(preview);
    const controls = element('div', 'agenda-row-actions');
    controls.append(...actions);
    row.append(content, controls);
    return row;
  }

  function monthEvents(ym) {
    const first = ym + '-01';
    const last = monthEnd(ym);
    const inMonth = date => Boolean(date) && date >= first && date <= last;
    const { subscriptions, subscriptionPayments, reminders, receivables } = model.agenda;
    const events = [];
    for (const item of subscriptions) {
      for (const paid of subscriptionPayments) {
        if (paid.subscriptionId === item.id && inMonth(paid.dueDate)) {
          events.push({ kind: 'subscription', date: paid.dueDate, item, paid, amount: paid.paidMinor, currency: wallet(paid.walletId)?.currency });
        }
      }
      if (!item.active || !item.nextDue) continue;
      const date = clampDay(ym, item.dayOfMonth);
      const yearly = item.frequency === 'yearly';
      if ((!yearly || +ym.slice(5) === item.monthOfYear) && date >= item.nextDue) {
        events.push({ kind: 'subscription', date, item, next: date === item.nextDue, amount: item.estimatedMinor,
          currency: item.estimateCurrency ?? wallet(item.walletId)?.currency });
      }
    }
    for (const item of reminders) {
      if (!item.active || !item.nextDue || item.nextDue > last) continue;
      let date = item.nextDue;
      if (date < first) date = shiftDays(date, Math.ceil(daysBetween(date, first) / item.intervalDays) * item.intervalDays);
      for (let guard = 0; date <= last && guard < 62; guard++, date = shiftDays(date, item.intervalDays)) {
        events.push({ kind: 'reminder', date, item, next: date === item.nextDue, amount: item.estimatedMinor, currency: wallet(item.walletId)?.currency });
      }
    }
    for (const item of receivables) {
      const currency = wallet(item.walletId)?.currency;
      if (item.status === 'pending' && inMonth(item.dueDate)) {
        events.push({ kind: 'receivable', date: item.dueDate, item, pending: true, amount: item.amountMinor, currency });
      } else if (item.status === 'received' && inMonth(item.effectiveDate)) {
        events.push({ kind: 'receivable', date: item.effectiveDate, item, pending: false, amount: item.amountMinor, currency });
      }
    }
    for (const item of model.goals?.installments ?? []) {
      if (inMonth(item.dueDate)) {
        events.push({ kind: 'installment', date: item.dueDate, item: { ...item, color: null }, paid: item.paid, next: !item.paid,
          amount: item.amountMinor, currency: wallet(item.walletId)?.currency });
      }
    }
    if (model.shopping?.nextDate && inMonth(model.shopping.nextDate)) {
      events.push({ kind: 'shopping', date: model.shopping.nextDate, item: { id: 'shopping', name: 'Compra del súper', color: null },
        amount: model.shopping.totalMinor || null, currency: 'ARS', estimate: true });
    }
    return events.sort((a, b) => a.date.localeCompare(b.date) || kindOrder[a.kind] - kindOrder[b.kind] || a.item.name.localeCompare(b.item.name));
  }

  function totals(list) {
    const sum = {};
    let missing = false;
    for (const event of list) {
      if (event.amount === null || event.amount === undefined) missing = true;
      else sum[event.currency] = (sum[event.currency] ?? 0) + event.amount;
    }
    return { sum, missing };
  }

  function figures(target, { sum, missing }, emptyText) {
    const lines = ['ARS', 'USD'].filter(currency => sum[currency]).map(currency => element('span', 'fc-figure', money(sum[currency], currency)));
    target.replaceChildren(...(lines.length ? lines : [element('span', 'fc-figure is-quiet', emptyText)]));
    if (missing) target.append(element('small', 'fc-note', 'Hay importes sin cotización.'));
  }

  function relative(date) {
    const days = daysBetween(model.date, date);
    return days === 0 ? 'Hoy' : days === 1 ? 'Mañana' : 'En ' + days + ' días';
  }

  function upcomingEvent() {
    const { subscriptions, reminders, receivables } = model.agenda;
    const today = model.date;
    return [
      ...subscriptions.filter(item => item.active && item.nextDue >= today).map(item => ({ item, date: item.nextDue })),
      ...reminders.filter(item => item.active && item.nextDue >= today).map(item => ({ item, date: item.nextDue })),
      ...receivables.filter(item => item.status === 'pending' && item.dueDate >= today).map(item => ({ item, date: item.dueDate }))
    ].sort((a, b) => a.date.localeCompare(b.date))[0];
  }

  function eventStatus(event) {
    const { kind, item, date } = event;
    const timing = date < model.date ? 'Vencido' : date === model.date ? 'Hoy' : '';
    if (kind === 'subscription') return event.paid ? ['Pagado', 'is-complete'] : event.next && timing ? [timing, 'is-due'] : null;
    if (kind === 'reminder') return event.next && item.due ? [timing || 'Para comprar', 'is-due'] : null;
    if (kind === 'installment') return event.paid ? ['Pagada', 'is-complete'] : timing ? [timing, 'is-due'] : null;
    if (kind === 'shopping') return [model.shopping.countdown?.label ?? 'Compra', timing ? 'is-due' : ''];
    if (!event.pending) return item.credited ? ['Ingresado', 'is-complete'] : ['Entra en tu cuenta pronto', ''];
    return timing ? [timing, 'is-due'] : ['Pendiente', ''];
  }

  function eventMeta(event) {
    const { kind, item } = event;
    const account = wallet(event.paid?.walletId ?? item.walletId)?.name;
    if (kind === 'subscription') return [shortDate(event.date), frequency[item.frequency], account].join(' · ');
    if (kind === 'reminder') return [shortDate(event.date), 'Cada ' + item.intervalDays + ' días', account].join(' · ');
    if (kind === 'installment') return [shortDate(event.date), 'Cuota ' + item.number + ' de ' + item.count, account].join(' · ');
    if (kind === 'shopping') return [shortDate(event.date), (model.shopping.itemCount || 0) + ' en la lista', 'Total estimado con descuentos'].join(' · ');
    return [shortDate(event.date), account, window.indepNotes?.plain(item.note)].filter(Boolean).join(' · ');
  }

  function eventActions(event) {
    const { kind, item } = event;
    const actions = [];
    if (kind === 'subscription' && event.next) actions.push(button('Ver gasto', click => showPayment(item, click.currentTarget)));
    if (kind === 'reminder' && event.next && item.due) actions.push(button('Comprado', click => showReminderPurchase(item, click.currentTarget)));
    if (kind === 'receivable' && event.pending) actions.push(button('Marcar cobrado', click => showReceipt(item, click.currentTarget)));
    if (kind === 'installment') {
      if (!event.paid && event.date <= model.date) actions.push(button('Pagar cuota', click => payInstallment(item, click.currentTarget)));
      return actions;
    }
    if (kind === 'shopping') {
      actions.push(button('Ver lista', () => {
        window.indepUi.showRoute('pantry', true);
        window.pantryUi?.showState('list');
      }));
      return actions;
    }
    actions.push(button('Editar', click => showEntry(kind, item, click.currentTarget), 'bare'));
    actions.push(button('Eliminar', () => removeEntry(kind, item), 'bare is-danger'));
    return actions;
  }

  function eventCard(event) {
    const row = window.indepPalette.paint(element('li', 'fc-event is-' + event.kind), event.item.color);
    row.dataset.eventKey = event.kind + ':' + event.item.id + ':' + event.date;
    const mark = element('span', 'fc-dot');
    mark.setAttribute('aria-hidden', 'true');
    const main = element('div', 'fc-event-main');
    const top = element('div', 'fc-event-top');
    top.append(element('h3', '', event.item.name));
    const status = eventStatus(event);
    if (status) top.append(element('span', 'agenda-state' + (status[1] ? ' ' + status[1] : ''), status[0]));
    main.append(top, element('p', 'fc-event-meta', kindLabels[event.kind] + ' · ' + eventMeta(event)));
    if (event.kind === 'subscription') {
      main.append(element('p', 'fc-event-breakdown', 'Base ' + money(event.item.amountMinor, event.item.currency) + ' + ' +
        formatDecimal.format(event.item.taxBps / 100) + '% de impuestos'));
    }
    const side = element('div', 'fc-event-side');
    side.append(element('strong', 'fc-amount', (event.kind === 'receivable' ? '+' : '−') + ' ' + money(event.amount, event.currency)));
    const actions = element('div', 'fc-event-actions');
    actions.append(...eventActions(event));
    side.append(actions);
    row.append(mark, main, side);
    return row;
  }

  function renderGrid(events) {
    const grid = agenda.querySelector('#fc-grid');
    const keepFocus = grid.contains(document.activeElement);
    const lead = (new Date(viewMonth + '-01T00:00:00Z').getUTCDay() + 6) % 7;
    const days = +monthEnd(viewMonth).slice(8);
    const byDay = new Map();
    for (const event of events) byDay.set(event.date, [...(byDay.get(event.date) ?? []), event]);
    const cells = [];
    const blank = () => {
      const cell = element('span', 'fc-cell is-blank');
      cell.setAttribute('aria-hidden', 'true');
      return cell;
    };
    for (let index = 0; index < lead; index++) cells.push(blank());
    for (let day = 1; day <= days; day++) {
      const date = viewMonth + '-' + pad(day);
      const dayEvents = byDay.get(date) ?? [];
      const cell = element('button', 'fc-cell');
      cell.type = 'button';
      cell.dataset.date = date;
      cell.tabIndex = date === selectedDate ? 0 : -1;
      cell.setAttribute('aria-pressed', String(date === selectedDate));
      if (date === model.date) {
        cell.classList.add('is-today');
        cell.setAttribute('aria-current', 'date');
      }
      const count = dayEvents.length;
      cell.setAttribute('aria-label', dayName(date) + (date === model.date ? ', hoy' : '') +
        (count ? ', ' + count + (count === 1 ? ' evento' : ' eventos') : ''));
      const marks = element('span', 'fc-marks');
      marks.setAttribute('aria-hidden', 'true');
      for (const event of dayEvents.slice(0, 2)) marks.append(window.indepPalette.paint(element('span', 'fc-pill is-' + event.kind, event.item.name), event.item.color));
      if (count > 2) marks.append(element('span', 'fc-more', '+' + (count - 2)));
      const weekday = (new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7 + 1;
      const deals = (model.discounts ?? []).filter(rule => rule.active && rule.weekdays.includes(weekday));
      cell.append(element('span', 'fc-num', String(day)), marks);
      if (deals.length) {
        const badge = element('span', 'fc-deal', '%');
        badge.setAttribute('aria-hidden', 'true');
        badge.title = deals.map(rule => rule.merchant + ' ' + rule.percent + '%').join(' · ');
        cell.append(badge);
        cell.setAttribute('aria-label', cell.getAttribute('aria-label') + ', descuento en ' + deals.map(rule => rule.merchant).join(' y '));
      }
      cells.push(cell);
    }
    while (cells.length % 7) cells.push(blank());
    grid.replaceChildren(...cells);
    if (keepFocus) grid.querySelector('[tabindex="0"]')?.focus({ preventScroll: true });
  }

  function renderAgenda() {
    if (!model?.agenda) return;
    viewMonth ??= model.date.slice(0, 7);
    if (!selectedDate || selectedDate.slice(0, 7) !== viewMonth) {
      selectedDate = model.date.slice(0, 7) === viewMonth ? model.date : viewMonth + '-01';
    }
    const all = monthEvents(viewMonth);
    const visible = filter === 'all' ? all : all.filter(event => event.kind === filter);
    agenda.querySelector('#fc-month').textContent = monthName(viewMonth);
    agenda.querySelector('#fc-today').disabled = viewMonth === model.date.slice(0, 7) && selectedDate === model.date;

    const filters = agenda.querySelector('#agenda-filters');
    const keepFilter = filters.contains(document.activeElement) ? document.activeElement.dataset.filter : null;
    filters.replaceChildren(...filterLabels.map(([key, label]) => {
      const count = key === 'all' ? all.length : all.filter(event => event.kind === key).length;
      const control = button(label, () => {
        filter = key;
        renderAgenda();
      }, 'agenda-tab');
      control.dataset.filter = key;
      control.setAttribute('aria-pressed', String(filter === key));
      const badge = element('span', 'agenda-count', String(count));
      badge.setAttribute('aria-label', count + (count === 1 ? ' evento' : ' eventos'));
      control.append(badge);
      return control;
    }));
    if (keepFilter) filters.querySelector('[data-filter="' + keepFilter + '"]')?.focus({ preventScroll: true });

    renderGrid(visible);
    figures(agenda.querySelector('#fc-debits'), totals(all.filter(event => event.kind !== 'receivable')), 'Sin gastos');
    figures(agenda.querySelector('#fc-credits'), totals(all.filter(event => event.kind === 'receivable' && event.pending)), 'Nada pendiente');
    const next = upcomingEvent();
    const nextTarget = agenda.querySelector('#fc-next-event');
    if (next) {
      nextTarget.replaceChildren(element('span', 'fc-figure', relative(next.date)), element('small', 'fc-note', next.item.name + ' · ' + shortDate(next.date)));
    } else {
      nextTarget.replaceChildren(element('span', 'fc-figure is-quiet', 'Sin eventos próximos'));
    }

    agenda.querySelector('#fc-all').checked = showMonth;
    agenda.querySelector('#fc-add-day').hidden = showMonth;
    agenda.querySelector('#fc-list-title').textContent = showMonth ? 'Todo ' + monthName(viewMonth).toLowerCase() : dayName(selectedDate);
    const shown = showMonth ? visible : visible.filter(event => event.date === selectedDate);
    const list = agenda.querySelector('#fc-events');
    const focused = document.activeElement;
    const focusedRow = list.contains(focused) ? focused.closest('[data-event-key]') : null;
    const focusedIndex = focusedRow ? [...focusedRow.querySelectorAll('button')].indexOf(focused) : -1;
    list.replaceChildren(...(shown.length ? shown.map(eventCard)
      : [element('li', 'fc-empty', showMonth ? 'Sin eventos en este mes.' : 'Sin eventos este día.')]));
    if (focusedRow) {
      const match = [...list.children].find(row => row.dataset.eventKey === focusedRow.dataset.eventKey);
      match?.querySelectorAll('button')[focusedIndex]?.focus({ preventScroll: true });
    }
    const undated = model.agenda.receivables.filter(item => item.status === 'pending' && !item.dueDate).length;
    const note = agenda.querySelector('#fc-undated');
    note.hidden = !undated || (filter !== 'all' && filter !== 'receivable');
    note.textContent = undated + (undated === 1 ? ' cobro pendiente sin fecha.' : ' cobros pendientes sin fecha.') + ' Se gestionan desde Pendiente, en Inicio.';
  }

  function selectDate(date, focus = false) {
    selectedDate = date;
    viewMonth = date.slice(0, 7);
    showMonth = false;
    renderAgenda();
    if (focus) agenda.querySelector('.fc-cell[data-date="' + date + '"]')?.focus();
  }

  function moveMonth(step) {
    viewMonth = shiftMonth(viewMonth, step);
    selectedDate = null;
    renderAgenda();
  }

  agenda.querySelector('#fc-prev').addEventListener('click', () => moveMonth(-1));
  agenda.querySelector('#fc-next').addEventListener('click', () => moveMonth(1));
  agenda.querySelector('#fc-today').addEventListener('click', () => selectDate(model.date, true));
  agenda.querySelector('#fc-all').addEventListener('change', event => {
    showMonth = event.target.checked;
    renderAgenda();
  });
  const grid = agenda.querySelector('#fc-grid');
  grid.addEventListener('click', event => {
    const cell = event.target.closest('.fc-cell[data-date]');
    if (cell) selectDate(cell.dataset.date);
  });
  grid.addEventListener('keydown', event => {
    const steps = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (!event.target.matches('.fc-cell') || !(event.key in steps || event.key === 'Home' || event.key === 'End')) return;
    event.preventDefault();
    const date = event.key === 'Home' ? viewMonth + '-01' : event.key === 'End' ? monthEnd(viewMonth)
      : shiftDays(event.target.dataset.date, steps[event.key]);
    selectDate(date, true);
  });

  const addMenu = agenda.querySelector('#agenda-add-menu');
  addMenu.addEventListener('toggle', event => {
    if (event.newState !== 'open') return;
    agenda.querySelector('#agenda-menu-caption').textContent = 'Para el ' + dayName(selectedDate ?? model.date).toLowerCase();
    addMenu.querySelector('button')?.focus();
  });
  addMenu.addEventListener('click', event => {
    const choice = event.target.closest('[data-new]');
    if (!choice) return;
    addMenu.hidePopover();
    showEntry(choice.dataset.new, null, agenda.querySelector('#agenda-add'), selectedDate);
  });
  agenda.querySelector('#fc-add-day').addEventListener('click', () => {
    addMenu.showPopover({ source: agenda.querySelector('#agenda-add') });
  });

  function optionList(items, selected) {
    return items.map(([value, label]) => new Option(label, value, false, String(value) === String(selected)));
  }

  function field(labelText, name, options = {}) {
    const { value = '', type = 'text', required = true, list, min, max, maxLength, placeholder, inputMode } = options;
    const wrap = element(list || type !== 'date' ? 'label' : 'div', type === 'date' ? 'date-field' : '');
    let input;
    if (list) {
      input = element('select');
      input.append(...optionList(list, value));
    } else {
      input = element('input');
      input.type = type;
      input.value = value;
      if (min !== undefined) input.min = min;
      if (max !== undefined) input.max = max;
      if (maxLength) input.maxLength = maxLength;
      if (placeholder) input.placeholder = placeholder;
      if (inputMode) input.inputMode = inputMode;
    }
    input.name = name;
    input.required = required;
    if (type === 'date') {
      input.id = 'agenda-' + name;
      const label = element('label', '', labelText);
      label.htmlFor = input.id;
      wrap.append(label, input);
    } else {
      wrap.append(document.createTextNode(labelText), input);
    }
    return wrap;
  }

  function amountField(label, name, value, required = true) {
    return field(label, name, { value, required, maxLength: 30, inputMode: 'decimal', placeholder: '0,00' });
  }

  function walletOptions() {
    return model.state.wallets.map(item => [item.id, item.name + ' · ' + item.currency]);
  }

  function categoryOptions(scope, previous) {
    return model.state.categories.filter(item => item.scope === scope && (!item.archived || item.id === previous))
      .map(item => [item.id, item.name]);
  }

  function editor(title, opener, fields, actionText, buildCommand, success, afterSetup) {
    const pane = dialog.querySelector('#agenda-fields');
    dialogOpener = opener;
    submitCommand = buildCommand ? { buildCommand, success } : null;
    dialog.querySelector('#agenda-dialog-title').textContent = title;
    const confirm = dialog.querySelector('#agenda-submit');
    confirm.textContent = actionText;
    confirm.hidden = !buildCommand;
    dialog.querySelector('#agenda-cancel').textContent = buildCommand ? 'Cancelar' : 'Cerrar';
    dialog.querySelector('#agenda-error').hidden = true;
    pane.replaceChildren(...fields);
    window.indepUi.mountDates(pane);
    afterSetup?.(dialog.querySelector('form'));
    dialog.showModal();
    pane.querySelector('input, select, button')?.focus();
  }

  function showEntry(kind, item, opener, prefill = null) {
    const data = { ...(item ?? {}) };
    const day = prefill ?? model.date;
    if (!item && prefill) {
      if (kind === 'subscription') data.startDate = prefill > model.date ? prefill : model.date;
      if (kind === 'receivable') data.dueDate = prefill;
      if (kind === 'reminder') {
        data.lastPurchaseOn = prefill <= model.date ? prefill : model.date;
        if (prefill > model.date) data.intervalDays = daysBetween(model.date, prefill);
      }
    }
    const common = [
      field('Nombre', 'name', { value: data.name ?? '', maxLength: 120 }),
      field('Billetera', 'walletId', { value: data.walletId, list: walletOptions() }),
      field('Categoría', 'categoryId', { value: data.categoryId, list: categoryOptions(kind === 'receivable' ? 'income' : 'expense', data.categoryId) }),
      window.indepPalette.picker('color', data.color, 'Color en el calendario')
    ];
    let fields;
    let setup;
    if (kind === 'subscription') {
      const monthOptions = Array.from({ length: 12 }, (_, month) => [month + 1, months.format(new Date(Date.UTC(2026, month, 1)))]);
      const monthField = field('Mes de pago', 'monthOfYear', { value: data.monthOfYear ?? Number(day.slice(5, 7)), list: monthOptions });
      const preview = element('p', 'agenda-form-preview');
      preview.setAttribute('aria-live', 'polite');
      fields = [
        ...common,
        field('Moneda del servicio', 'currency', { value: data.currency ?? 'ARS', list: [['ARS', 'Pesos (ARS)'], ['USD', 'Dólares (USD)']] }),
        amountField('Importe base', 'amount', decimalText(data.amountMinor)),
        amountField('Impuestos (%)', 'tax', decimalText(data.taxBps ?? 0)),
        field('Frecuencia', 'frequency', { value: data.frequency ?? 'monthly', list: Object.entries(frequency) }),
        field('Día de pago', 'dayOfMonth', { value: data.dayOfMonth ?? Number(day.slice(-2)), type: 'number', min: 1, max: 31 }),
        monthField,
        field('Desde', 'startDate', { value: data.startDate ?? model.date, type: 'date' }),
        field('Estado', 'active', { value: data.active ?? true, list: [['true', 'Activa'], ['false', 'Pausada']] }),
        preview
      ];
      setup = form => {
        function update() {
          monthField.hidden = form.elements.frequency.value !== 'yearly';
          const account = wallet(form.elements.walletId.value);
          const source = form.elements.currency.value;
          const amount = readPreviewDecimal(form.elements.amount.value);
          const tax = readPreviewDecimal(form.elements.tax.value || '0');
          const charge = source === account?.currency ? 1 : source === 'USD'
            ? model.quote.sellRate4 / 10000 : 10000 / model.quote.buyRate4;
          if (!Number.isFinite(amount) || amount <= 0 || tax < 0 || !Number.isFinite(tax)) {
            preview.textContent = 'Ingresá el importe base para ver cuánto vas a pagar.';
          } else if (!charge || !Number.isFinite(charge)) {
            preview.textContent = 'Para calcular el pago hace falta la cotización del dólar.';
          } else {
            preview.textContent = 'Pago estimado en ' + account.name + ' · ' + money(Math.round(amount * charge * (1 + tax / 100) * 100), account.currency);
          }
        }
        form.oninput = update;
        update();
      };
    } else if (kind === 'reminder') {
      fields = [
        ...common, amountField('Importe estimado', 'amount', decimalText(data.estimatedMinor)),
        field('Repetir cada (días)', 'intervalDays', { value: data.intervalDays ?? 30, type: 'number', min: 1, max: 36500 }),
        field('Última compra', 'lastPurchaseOn', { value: data.lastPurchaseOn ?? model.date, type: 'date', max: model.date }),
        field('Estado', 'active', { value: data.active ?? true, list: [['true', 'Activo'], ['false', 'Pausado']] })
      ];
    } else {
      fields = [
        ...common, amountField('Importe a cobrar', 'amount', decimalText(data.amountMinor)),
        clearableDate(field('Fecha acordada (opcional)', 'dueDate', { value: data.dueDate ?? '', type: 'date', required: false })),
        window.indepNotes.editor('note', data.note ?? '', 'Nota (opcional)')
      ];
    }
    if (kind === 'receivable' && item?.status === 'received') {
      fields.unshift(element('p', 'agenda-form-preview', 'Ya está cobrado: se guardan el nombre, la nota y el color. El importe se corrige editando el ingreso en Movimientos.'));
    }
    editor(item ? 'Editar ' + types[kind].singular : types[kind].add, opener, fields, 'Guardar', values => {
      const command = { ...values, kind: 'save-' + kind };
      if (item) command.id = item.id;
      if (kind !== 'receivable') command.active = values.active === 'true';
      return command;
    }, 'Cambios guardados.', setup);
  }

  // Botón para dejar un cobro sin fecha definida.
  function clearableDate(wrap) {
    const input = wrap.querySelector('input');
    const clear = button('Quitar fecha', () => {
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      input.focus();
    }, 'bare date-clear');
    clear.setAttribute('aria-label', 'Quitar la fecha y dejar el cobro sin fecha');
    wrap.append(clear);
    return wrap;
  }

  function readPreviewDecimal(value) {
    const trimmed = value.trim();
    if (!trimmed) return NaN;
    const grouped = /^-?\d{1,3}(?:\.\d{3})+$/.test(trimmed);
    const canonical = trimmed.includes(',') || grouped ? trimmed.replaceAll('.', '').replace(',', '.') : trimmed;
    return Number(canonical);
  }

  function showPayment(item, opener) {
    const account = wallet(item.walletId);
    const estimate = item.estimatedMinor;
    const detail = element('p', 'agenda-form-preview',
      'Pago previsto para el ' + dateLabel(item.nextDue) + ' en ' + account.name + '. Base de ' + money(item.amountMinor, item.currency) +
      ' con ' + formatDecimal.format(item.taxBps / 100) + '% de impuestos.' +
      (item.estimateRate4 ? ' MEP aplicado: ' + formatRate.format(item.estimateRate4 / 10000) + ' ARS/USD.' : ''));
    const estimateLine = element('p', 'agenda-form-preview', 'Estimado · ' + money(estimate, account.currency));
    if (item.nextDue > model.date) {
      editor(item.name, opener, [detail, estimateLine], 'Cerrar');
      return;
    }
    editor(item.name, opener, [
      detail, estimateLine,
      amountField('Importe que pagaste · ' + account.currency, 'amount', decimalText(estimate), estimate === null),
      field('Fecha en que se pagó', 'paidOn', { value: model.date, type: 'date', min: item.nextDue, max: model.date })
    ], 'Confirmar pago', values => ({ ...values, kind: 'pay-subscription', id: item.id, dueDate: item.nextDue }), 'Gasto registrado.');
  }

  // Eliminar un evento: lo ya pagado o cobrado queda en Movimientos como movimiento común.
  async function removeEntry(kind, item) {
    const done = kind === 'subscription' ? model.agenda.subscriptionPayments.some(row => row.subscriptionId === item.id)
      : kind === 'reminder' ? model.state.movements.some(row => row.sourceType === 'reminder' && row.sourceId === item.id)
      : item.status === 'received';
    const ok = await window.indepUi.confirm('Eliminar ' + types[kind].singular, item.name + ' se elimina de la Agenda.' +
      (done ? ' Lo que ya se registró queda en Movimientos (si querés borrarlo también, eliminalo ahí).' : ''));
    if (!ok) return;
    try {
      window.indepUi.accept(await window.indep.applyAgenda({ kind: 'delete-' + kind, id: item.id }));
      window.indepUi.announce(item.name + ' eliminado de la Agenda.');
    } catch (error) {
      window.indepUi.announce(cleanMessage(error), true);
    }
  }

  function payInstallment(item, opener) {
    editor('Pagar ' + item.name, opener, [
      element('p', 'agenda-form-preview', 'Se registra un gasto puntual en ' + (wallet(item.walletId)?.name ?? 'la billetera') + '. Podés ajustar el importe real.'),
      amountField('Importe pagado', 'amount', decimalText(item.amountMinor))
    ], 'Confirmar pago', values => ({ api: 'applyGoals', kind: 'pay-installment', id: item.id, amount: values.amount }), 'Cuota pagada.');
  }

  function showReminderPurchase(item, opener) {
    const account = wallet(item.walletId);
    const detail = element('p', 'agenda-form-preview', 'Se reinicia el período de ' + item.intervalDays + ' días a partir de la fecha de esta compra.');
    editor(item.name, opener, [
      detail, amountField('Importe real · ' + account?.currency, 'amount', decimalText(item.estimatedMinor)),
      field('Fecha de compra', 'date', { value: model.date, type: 'date', min: item.lastPurchaseOn, max: model.date })
    ], 'Registrar compra', values => ({ ...values, kind: 'confirm-reminder', id: item.id, dueDate: item.nextDue }), 'Compra registrada.');
  }

  function showReceipt(item, opener) {
    const account = wallet(item.walletId);
    const futureDate = item.dueDate && item.dueDate > model.date;
    const detail = element('p', 'agenda-form-preview',
      'Importe ' + money(item.amountMinor, account?.currency) + ' en ' + account?.name + '. ' +
      (futureDate ? 'Entra en tu cuenta el ' + dateLabel(item.dueDate) + '.' : 'Entra en tu cuenta al confirmar.'));
    editor(item.name, opener, [detail], 'Confirmar ingreso', () => ({ kind: 'confirm-receivable', id: item.id }), 'Cobro actualizado.');
  }

  function showExpenseRate(item, opener) {
    const detail = element('p', 'agenda-form-preview', dateLabel(item.date) + ' · ' + money(item.amountMinor, 'USD'));
    editor('Cotización histórica del gasto', opener, [
      detail, amountField('ARS por USD', 'rate', '')
    ], 'Guardar cotización', values => ({ kind: 'set-expense-rate', id: item.id, rate: values.rate }), 'Cotización aplicada.');
  }

  const form = dialog.querySelector('form');
  const save = dialog.querySelector('#agenda-submit');
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!submitCommand || submitting) return;
    submitting = true;
    save.disabled = true;
    const error = dialog.querySelector('#agenda-error');
    error.hidden = true;
    const { buildCommand, success } = submitCommand;
    try {
      const values = Object.fromEntries(new FormData(form));
      const { api: target, ...built } = buildCommand(values);
      const update = await (target === 'applyGoals' ? window.indep.applyGoals(built) : window.indep.applyAgenda(built));
      dialog.close();
      window.indepUi.accept(update);
      window.indepUi.announce(success);
    } catch (failure) {
      error.textContent = cleanMessage(failure);
      error.hidden = false;
    } finally {
      submitting = false;
      save.disabled = false;
    }
  });
  dialog.addEventListener('cancel', event => { if (submitting) event.preventDefault(); });
  dialog.addEventListener('close', () => {
    form.oninput = null;
    if (dialogOpener?.matches('input[type="checkbox"]')) dialogOpener.checked = false;
    if (dialogOpener?.isConnected) dialogOpener.focus();
    dialogOpener = null;
  });
  for (const id of ['agenda-close', 'agenda-cancel']) {
    dialog.querySelector('#' + id).addEventListener('click', () => { if (!submitting) dialog.close(); });
  }

  function makeTable(first, rows) {
    if (!rows.length) return empty('Sin gastos registrados para este período.');
    const table = element('table');
    const head = table.createTHead().insertRow();
    for (const name of [first, 'Importe']) {
      const th = element('th', '', name);
      th.scope = 'col';
      head.append(th);
    }
    const body = table.createTBody();
    rows.forEach(row => {
      const tr = body.insertRow();
      tr.insertCell().textContent = row.name ?? row.label;
      const amount = tr.insertCell();
      amount.className = 'row-amount';
      amount.textContent = money(row.totalMinor);
    });
    const wrap = element('div', 'table-wrap');
    wrap.append(table);
    return wrap;
  }

  function svgElement(tag, attrs) {
    const node = document.createElementNS(svgNS, tag);
    Object.entries(attrs).forEach(([name, value]) => node.setAttribute(name, value));
    return node;
  }

  function makeChart(period) {
    const figure = element('figure', 'expenses-figure');
    const series = period.series;
    const top = 12;
    const bottom = 117;
    const width = 900;
    const side = 12;
    const height = bottom - top;
    const chart = svgElement('svg', { viewBox: '0 0 900 121', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    const peak = series.reduce((max, point) => Math.max(max, point.totalMinor), 1);
    const step = (width - 2 * side) / Math.max(series.length, 1);
    const barWidth = Math.min(61, step * .65);
    for (const y of [top, top + height / 2, bottom]) {
      chart.append(svgElement('line', { x1: side, x2: width - side, y1: y, y2: y, class: 'expenses-gridline' }));
    }
    series.forEach((point, index) => {
      const barHeight = point.totalMinor / peak * height;
      if (barHeight <= 0) return;
      const x = side + index * step + (step - barWidth) / 2;
      const rect = svgElement('rect', { x, y: bottom - barHeight, width: barWidth, height: barHeight, class: 'expense-bar' });
      const tip = svgElement('title', {});
      tip.textContent = point.label + ' · ' + money(point.totalMinor);
      rect.append(tip);
      chart.append(rect);
    });
    const caption = element('figcaption', 'expenses-chart-caption');
    caption.append(element('span', '', dateLabel(period.startDate)), element('span', '', dateLabel(period.endDate)));
    figure.append(chart, caption);
    return figure;
  }

  function renderExpenses() {
    const periods = Array.isArray(model?.expenses) ? model.expenses : [];
    const select = expenses.querySelector('#expenses-period');
    if (!periods.length) return;
    const period = periods.find(item => item.key === activePeriod) ?? periods[0];
    activePeriod = period.key;
    const existing = [...select.options];
    if (existing.length !== periods.length || existing.some((option, index) => option.value !== periods[index].key)) {
      select.replaceChildren(...optionList(periods.map(item => [item.key, item.label]), activePeriod));
    }
    select.value = activePeriod;
    expenses.querySelector('#expenses-total').textContent = money(period.totalMinor);
    expenses.querySelector('#expenses-dates').textContent = dateLabel(period.startDate) + ' — ' + dateLabel(period.endDate);
    const unpriced = expenses.querySelector('#expenses-unpriced-summary');
    unpriced.hidden = !period.usdUnpricedMinor;
    unpriced.textContent = 'Además, ' + money(period.usdUnpricedMinor, 'USD') + ' con equivalente en pesos pendiente.';
    expenses.querySelector('#expenses-graph').replaceChildren(makeChart(period));
    expenses.querySelector('#expenses-categories').replaceChildren(makeTable('Categoría', period.categories));
    const values = period.series.filter(point => point.totalMinor > 0);
    expenses.querySelector('#expenses-series').replaceChildren(makeTable('Período', values));
    const unpricedItems = period.unpriced ?? [];
    expenses.querySelector('#expenses-unpriced').hidden = unpricedItems.length === 0;
    const unpricedList = element('ul', 'agenda-list');
    unpricedList.append(...unpricedItems.map(item =>
      sectionItem(item.categoryName, dateLabel(item.date) + ' · ' + money(item.amountMinor, 'USD'), '', '', [
        button('Completar cotización', event => showExpenseRate(item, event.currentTarget))
      ])));
    expenses.querySelector('#expenses-unpriced-items').replaceChildren(unpricedList);
  }

  expenses.querySelector('#expenses-period').addEventListener('change', event => {
    activePeriod = event.target.value;
    renderExpenses();
  });

  const pendingDialog = document.createElement('dialog');
  pendingDialog.id = 'pending-dialog';
  pendingDialog.className = 'pending-dialog';
  pendingDialog.setAttribute('aria-labelledby', 'pending-title');
  pendingDialog.innerHTML = [
    '<header class="dialog-header"><h2 id="pending-title">Cobros pendientes</h2>',
    '  <button type="button" class="icon-button" id="pending-close" aria-label="Cerrar">',
    '    <svg class="icon" aria-hidden="true"><use href="assets/iconos.svg#close"></use></svg></button></header>',
    '<section class="pending-block" aria-labelledby="pending-list-title">',
    '  <h3 id="pending-list-title" class="pending-heading">Por cobrar <span id="pending-total" class="pending-total"></span></h3>',
    '  <ul id="pending-list" class="pending-list"></ul>',
    '</section>',
    '<section class="pending-block pending-compose" aria-labelledby="pending-form-title">',
    '  <h3 id="pending-form-title" class="pending-heading">Nuevo pendiente</h3>',
    '  <form id="pending-form" class="pending-form" novalidate>',
    '    <label class="pending-wide">Nombre<input name="name" maxlength="100" autocomplete="off" required placeholder="Ej.: Honorarios diciembre…"></label>',
    '    <label>Importe<input name="amount" inputmode="decimal" maxlength="30" autocomplete="off" required placeholder="0,00"></label>',
    '    <fieldset class="pending-currency"><legend>Moneda</legend>',
    '      <label><input type="radio" name="currency" value="ARS" checked>ARS</label>',
    '      <label><input type="radio" name="currency" value="USD">USD</label></fieldset>',
    '    <label>Billetera<select name="walletId" required></select></label>',
    '    <div class="date-field" id="pending-date-field"><label for="pending-dueDate">Fecha estimada (opcional)</label><input id="pending-dueDate" name="dueDate" type="date"></div>',
    '    <div class="pending-wide" id="pending-note"></div>',
    '    <label class="pending-wide">Categoría<select name="categoryId" required></select></label>',
    '    <p id="pending-error" class="form-error pending-wide" role="alert" hidden></p>',
    '    <footer class="dialog-actions pending-wide">',
    '      <button type="button" class="button" id="pending-cancel-edit" hidden>Cancelar edición</button>',
    '      <button type="submit" class="button primary" id="pending-submit">Agregar pendiente</button>',
    '    </footer>',
    '  </form>',
    '</section>'
  ].join('');
  document.body.append(pendingDialog);
  window.indepUi.mountDates(pendingDialog);

  const pendingForm = pendingDialog.querySelector('#pending-form');
  clearableDate(pendingDialog.querySelector('#pending-date-field'));
  const pendingNote = window.indepNotes.editor('note', '', 'Nota (opcional)');
  pendingDialog.querySelector('#pending-note').append(pendingNote);
  const pendingSubmit = pendingDialog.querySelector('#pending-submit');
  const pendingError = pendingDialog.querySelector('#pending-error');
  const confirmTimers = new Map();
  let editingId = null;
  let pendingBusy = false;
  let pendingOpener = null;

  function pendingRows() {
    return (model?.agenda?.receivables ?? []).filter(item => item.status === 'pending')
      .sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || a.name.localeCompare(b.name));
  }

  function fillWallets(currency, selected) {
    const select = pendingForm.elements.walletId;
    const options = model.state.wallets.filter(item => item.currency === currency).map(item => [item.id, item.name]);
    select.replaceChildren(...optionList(options, selected ?? options[0]?.[0]));
  }

  function fillCategories(selected) {
    const options = categoryOptions('income', selected);
    const fallback = options.find(([, name]) => name === 'Trabajo')?.[0] ?? options[0]?.[0];
    pendingForm.elements.categoryId.replaceChildren(...optionList(options, selected ?? fallback));
  }

  function resetPendingForm() {
    editingId = null;
    pendingForm.reset();
    pendingNote.setValue('');
    fillWallets('ARS');
    fillCategories();
    pendingDialog.querySelector('#pending-form-title').textContent = 'Nuevo pendiente';
    pendingSubmit.textContent = 'Agregar pendiente';
    pendingDialog.querySelector('#pending-cancel-edit').hidden = true;
    pendingError.hidden = true;
  }

  function editPending(item) {
    const currency = wallet(item.walletId)?.currency ?? 'ARS';
    editingId = item.id;
    pendingForm.elements.name.value = item.name;
    pendingForm.elements.amount.value = decimalText(item.amountMinor);
    pendingForm.elements.currency.value = currency;
    fillWallets(currency, item.walletId);
    fillCategories(item.categoryId);
    pendingForm.elements.dueDate.value = item.dueDate ?? '';
    pendingNote.setValue(item.note ?? '');
    pendingForm.elements.dueDate.dispatchEvent(new Event('change', { bubbles: true }));
    pendingDialog.querySelector('#pending-form-title').textContent = 'Editar · ' + item.name;
    pendingSubmit.textContent = 'Guardar cambios';
    pendingDialog.querySelector('#pending-cancel-edit').hidden = false;
    pendingError.hidden = true;
    pendingForm.elements.name.focus();
  }

  async function runPending(command, success) {
    if (pendingBusy) return false;
    pendingBusy = true;
    pendingSubmit.disabled = true;
    pendingError.hidden = true;
    try {
      const update = await window.indep.applyAgenda(command);
      window.indepUi.accept(update);
      window.indepUi.announce(success);
      return true;
    } catch (failure) {
      pendingError.textContent = cleanMessage(failure);
      pendingError.hidden = false;
      return false;
    } finally {
      pendingBusy = false;
      pendingSubmit.disabled = false;
    }
  }

  function settleButton(control, item) {
    const account = wallet(item.walletId);
    control.addEventListener('click', async () => {
      if (control.dataset.confirm !== 'true') {
        control.dataset.confirm = 'true';
        control.textContent = 'Confirmar cobro';
        window.clearTimeout(confirmTimers.get(item.id));
        confirmTimers.set(item.id, window.setTimeout(() => {
          if (!control.isConnected) return;
          delete control.dataset.confirm;
          control.textContent = 'Marcar cobrado';
        }, 4000));
        return;
      }
      window.clearTimeout(confirmTimers.get(item.id));
      control.disabled = true;
      const later = item.dueDate && item.dueDate > model.date;
      const done = await runPending({ kind: 'confirm-receivable', id: item.id },
        later ? item.name + ' entra en ' + account?.name + ' el ' + dateLabel(item.dueDate) + '.'
          : item.name + ' sumado a ' + account?.name + '.');
      if (!done && control.isConnected) control.disabled = false;
      if (editingId === item.id) resetPendingForm();
      pendingDialog.querySelector('#pending-list button, #pending-form input')?.focus();
    });
  }

  function renderPending() {
    const rows = pendingRows();
    const count = document.getElementById('pending-count');
    if (count) {
      count.textContent = rows.length ? String(rows.length) : '';
      count.hidden = !rows.length;
    }
    if (!pendingDialog.open) return;
    const sums = totals(rows.map(item => ({ amount: item.amountMinor, currency: wallet(item.walletId)?.currency })));
    pendingDialog.querySelector('#pending-total').textContent = ['ARS', 'USD'].filter(currency => sums.sum[currency])
      .map(currency => money(sums.sum[currency], currency)).join(' · ');
    const list = pendingDialog.querySelector('#pending-list');
    const focusedId = list.contains(document.activeElement) ? document.activeElement.closest('[data-pending]')?.dataset.pending : null;
    if (!rows.length) {
      list.replaceChildren(element('li', 'fc-empty', 'No hay cobros pendientes.'));
    } else {
      list.replaceChildren(...rows.map(item => {
        const account = wallet(item.walletId);
        const row = element('li', 'pending-item');
        row.dataset.pending = item.id;
        const main = element('div', 'pending-main');
        const top = element('div', 'fc-event-top');
        top.append(element('h4', '', item.name));
        if (item.dueDate && item.dueDate <= model.date) top.append(element('span', 'agenda-state is-due', item.dueDate < model.date ? 'Vencido' : 'Hoy'));
        main.append(top, element('p', 'fc-event-meta',
          (item.dueDate ? dateLabel(item.dueDate) + ' · ' + relative(item.dueDate) : 'Sin fecha') + ' · ' + (account?.name ?? '')));
        if (item.note) {
          const note = element('div', 'note-view');
          note.append(window.indepNotes.render(item.note));
          main.append(note);
        }
        const side = element('div', 'fc-event-side');
        side.append(element('strong', 'fc-amount', '+ ' + money(item.amountMinor, account?.currency)));
        const actions = element('div', 'fc-event-actions');
        const settle = element('button', 'button', 'Marcar cobrado');
        settle.type = 'button';
        settle.setAttribute('aria-describedby', 'pending-hint');
        settleButton(settle, item);
        actions.append(settle, button('Editar', () => editPending(item), 'bare'), button('Eliminar', () => removeEntry('receivable', item), 'bare is-danger'));
        side.append(actions);
        row.append(main, side);
        return row;
      }));
    }
    if (focusedId) list.querySelector('[data-pending="' + focusedId + '"] button')?.focus({ preventScroll: true });
    if (editingId && !rows.some(item => item.id === editingId)) resetPendingForm();
  }

  const hint = element('p', 'sr-only', 'Pedirá confirmación con un segundo clic.');
  hint.id = 'pending-hint';
  pendingDialog.append(hint);

  pendingForm.addEventListener('change', event => {
    if (event.target.name === 'currency') fillWallets(event.target.value);
    if (event.target.name === 'walletId') pendingForm.elements.currency.value = wallet(event.target.value)?.currency ?? 'ARS';
  });
  pendingForm.addEventListener('submit', async event => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(pendingForm));
    const command = {
      kind: 'save-receivable', name: values.name, amount: values.amount, walletId: values.walletId,
      categoryId: values.categoryId, dueDate: values.dueDate || null, note: values.note || null
    };
    const previous = editingId && model.agenda.receivables.find(item => item.id === editingId);
    if (previous) command.id = previous.id;
    const done = await runPending(command, previous ? 'Pendiente actualizado.' : 'Pendiente agregado.');
    if (done) {
      resetPendingForm();
      pendingForm.elements.name.focus();
    } else {
      pendingForm.querySelector('[name="' + (/importe/i.test(pendingError.textContent) ? 'amount' : 'name') + '"]')?.focus();
    }
  });
  pendingDialog.querySelector('#pending-cancel-edit').addEventListener('click', () => {
    resetPendingForm();
    pendingForm.elements.name.focus();
  });
  pendingDialog.querySelector('#pending-close').addEventListener('click', () => { if (!pendingBusy) pendingDialog.close(); });
  pendingDialog.addEventListener('cancel', event => { if (pendingBusy) event.preventDefault(); });
  pendingDialog.addEventListener('close', () => {
    if (pendingOpener?.isConnected) pendingOpener.focus();
    pendingOpener = null;
  });

  function openPending(opener) {
    if (!model?.state) return;
    pendingOpener = opener;
    resetPendingForm();
    pendingDialog.showModal();
    renderPending();
    (pendingDialog.querySelector('#pending-list button') ?? pendingForm.elements.name).focus();
  }
  document.getElementById('pending-open')?.addEventListener('click', event => openPending(event.currentTarget));

  window.agendaUi = {
    render(data) {
      model = data;
      renderAgenda();
      renderPending();
      renderExpenses();
    },
    openPending
  };
})();
