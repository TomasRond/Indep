const api = window.indep;
const $ = selector => document.querySelector(selector);
const all = selector => [...document.querySelectorAll(selector)];
const money = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rates = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const timestamp = new Intl.DateTimeFormat('es-AR', {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Argentina/Buenos_Aires'
});
const typeNames = { income: 'Ingreso', expense: 'Gasto', adjustment: 'Ajuste', transfer: 'Transferencia' };
const walletNames = { brubank: 'Brubank', arc: 'ARC' };
const currencies = { brubank: 'ARS', arc: 'USD' };
const financeForm = $('#finance-form');
const financeDialog = $('#finance-dialog');
const quoteForm = $('#mep-form');
const backupDialog = $('#backup-dialog');
let model;
let route = 'home';
let operation;
let lastWallet = 'brubank';
let editingId = null;
let alertTimer;
let refreshing = false;

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const motionTimers = new WeakMap();

function updateAmount(selector, value) {
  const element = $(selector);
  const before = element.textContent;
  if (before === value) return;
  element.textContent = value;
  if (before === '?' || !element.getClientRects().length || reducedMotion.matches) return;
  element.getAnimations().forEach(animation => animation.cancel());
  element.animate([
    { transform: 'translateY(6px)', opacity: .57 },
    { transform: 'translateY(0)', opacity: 1 }
  ], { duration: 285, easing: 'cubic-bezier(.18,.72,.25,1)' });
}

document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button || !button.querySelector('.animated-icon') || reducedMotion.matches) return;
  button.dataset.pulse = '';
  button.querySelectorAll('.animated-icon *').forEach(part => {
    part.getAnimations().forEach(animation => { animation.currentTime = 0; });
  });
  window.clearTimeout(motionTimers.get(button));
  motionTimers.set(button, window.setTimeout(() => { delete button.dataset.pulse; }, 625));
}, true);


function announce(message, error = false) {
  const status = $('#status');
  window.clearTimeout(alertTimer);
  status.dataset.error = String(error);
  status.textContent = message;
  alertTimer = window.setTimeout(() => { status.textContent = ''; }, error ? 9000 : 4200);
}

function message(error) {
  return String(error?.message ?? error).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}

function formatted(amount, currency, signed = false) {
  const sign = signed && amount > 0 ? '+' : '';
  return sign + money.format(amount / 100) + ' ' + currency;
}

function showRoute(next, focus = false) {
  const changed = route !== next;
  route = next;
  const active = Boolean(model?.state);
  all('.view').forEach(section => { section.hidden = !active || section.id !== route; });
  all('[data-view]').forEach(button => {
    button.disabled = !active;
    if (button.dataset.view === route) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  if (focus && active) {
    window.scrollTo(0, 0);
    $('#main').scrollTo(0, 0);
    $('#' + route + '-title').focus({ preventScroll: true });
    if (changed && !reducedMotion.matches) {
      const view = $('#' + route);
      view.getAnimations().forEach(animation => animation.cancel());
      view.animate([{ opacity: .55, transform: 'translateX(8px)' }, { opacity: 1, transform: 'translateX(0)' }],
        { duration: 245, easing: 'cubic-bezier(.18,.72,.25,1)' });
    }
  }
}

function updateQuoteFields() {
  const manual = quoteForm.elements.mode.value === 'manual';
  $('#manual-group').hidden = !manual;
  quoteForm.elements.rate.required = manual;
}

function fillSettings() {
  const { mep } = model.state.settings;
  quoteForm.elements.mode.value = mep.mode;
  const rate = mep.manualRate4 ?? model.quote.buyRate4;
  quoteForm.elements.rate.value = rate ? rates.format(rate / 10000) : '';
  updateQuoteFields();
}

function showQuote() {
  const { quote } = model;
  $('.mep').dataset.source = quote.source;
  const labels = { missing: 'Sin cotización', live: 'DolarApi', manual: 'Manual', cache: 'Último dato guardado' };
  $('#quote-source').textContent = labels[quote.source];
  $('#quote-values').textContent = quote.buyRate4
    ? 'Compra ' + rates.format(quote.buyRate4 / 10000) + ' · Venta ' + rates.format(quote.sellRate4 / 10000)
    : 'Podés ingresar un valor manual en Ajustes.';
  $('#quote-date').textContent = quote.updatedAt ? timestamp.format(new Date(quote.updatedAt)) : '';
}

function transactions() {
  const { state } = model;
  return [...state.movements, ...state.transfers.map(row => ({ ...row, type: 'transfer' }))].sort((a, b) =>
    b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
}

function dateLabel(date) {
  const [year, month, day] = date.split('-');
  return day + '/' + month + '/' + year;
}

function renderRows(container, rows, empty) {
  if (!rows.length) {
    const paragraph = document.createElement('p');
    paragraph.className = 'empty';
    paragraph.textContent = empty;
    container.replaceChildren(paragraph);
    return;
  }
  const wrapper = document.createElement('div');
  wrapper.className = 'table-wrap';
  const table = document.createElement('table');
  const head = table.createTHead().insertRow();
  for (const label of ['Fecha', 'Movimiento', 'Billetera', 'Importe', 'Acciones']) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.textContent = label;
    head.append(cell);
  }
  const body = table.createTBody();
  const categories = new Map(model.state.categories.map(category => [category.id, category.name]));
  for (const row of rows) {
    const transfer = row.type === 'transfer';
    const tr = body.insertRow();
    tr.insertCell().textContent = dateLabel(row.date);
    const description = tr.insertCell();
    description.textContent = typeNames[row.type] + (row.categoryId ? ' · ' + categories.get(row.categoryId) : '');
    const extras = [window.indepNotes?.plain(row.note) ?? row.note, row.recurring ? 'Fijo · se repite todos los meses' : '',
      row.discount ? 'Ahorro ' + money.format(row.discount.savedMinor / 100) + ' ' + currencies[row.walletId] + ' en ' + row.discount.merchant : '']
      .filter(Boolean);
    if (extras.length) {
      const note = document.createElement('span');
      note.className = 'note';
      note.textContent = extras.join(' · ');
      description.append(note);
    }
    tr.insertCell().textContent = transfer
      ? walletNames[row.fromWalletId] + ' → ' + walletNames[row.toWalletId] : walletNames[row.walletId];
    const amount = tr.insertCell();
    amount.className = 'row-amount';
    amount.textContent = transfer
      ? formatted(-row.debitMinor, currencies[row.fromWalletId]) + ' / ' + formatted(row.creditMinor, currencies[row.toWalletId], true)
      : formatted(row.type === 'expense' ? -row.amountMinor : row.amountMinor, currencies[row.walletId], true);
    const actions = tr.insertCell();
    actions.className = 'row-actions';
    if (row.type !== 'adjustment') {
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'bare';
      edit.textContent = 'Editar';
      edit.setAttribute('aria-label', 'Editar ' + typeNames[row.type].toLowerCase() + ' del ' + dateLabel(row.date));
      edit.addEventListener('click', () => editTransaction(row));
      actions.append(edit);
    }
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'bare is-danger';
    remove.textContent = 'Eliminar';
    remove.setAttribute('aria-label', 'Eliminar ' + typeNames[row.type].toLowerCase() + ' del ' + dateLabel(row.date));
    remove.addEventListener('click', () => deleteTransaction(row, remove));
    actions.append(remove);
  }
  wrapper.append(table);
  container.replaceChildren(wrapper);
}

function renderHistory(rows = transactions()) {
  const type = $('#filter-type').value;
  const wallet = $('#filter-wallet').value;
  const category = $('#filter-category').value;
  const from = $('#filter-from').value;
  const to = $('#filter-to').value;
  const filtered = rows.filter(row =>
    (!type || row.type === type) && (!wallet || [row.walletId, row.fromWalletId, row.toWalletId].includes(wallet)) &&
    (!category || category === row.categoryId) && (!from || from <= row.date) && (!to || to >= row.date));
  renderRows($('#history-rows'), filtered, 'No hay movimientos para estos filtros.');
}


function render(next, refreshSettings = false) {
  model = next;
  $('#loading').hidden = true;
  $('#main').setAttribute('aria-busy', 'false');
  $('#version').textContent = 'v' + model.version;
  $('#about-version').textContent = 'Indep v' + model.version;
  $('#data-path').textContent = model.dataPath;
  $('#recovery').hidden = Boolean(model.state);
  showRoute(route);
  if (!model.state) {
    $('#recovery-message').textContent = model.startupProblem ||
      'El archivo principal falta o no se pudo validar. Podés recuperar la última copia sana o importar un respaldo.';
    $('#recover').hidden = !model.recovery;
    $('#recovery-import').hidden = !model.recovery;
    return;
  }
  updateAmount('#balance-brubank', formatted(model.balances.brubank, 'ARS'));
  updateAmount('#balance-arc', formatted(model.balances.arc, 'USD'));
  $('#arc-equivalent').textContent = model.arcEquivalent === null
    ? 'Equivalente en pesos no disponible' : '≈ $ ' + money.format(model.arcEquivalent / 100) + ' ARS';
  const total = model.consolidated ?? model.balances.brubank;
  updateAmount('#consolidated', '$ ' + money.format(total / 100));
  $('#total-caption').textContent = model.consolidated === null
    ? (model.quote.buyRate4 ? 'Subtotal en ARS. El consolidado excede el máximo admitido.' : 'Subtotal en ARS. Falta cotización para sumar ARC.')
    : 'Equivalente en pesos argentinos (ARS)';
  showQuote();
  if (refreshSettings) {
    window.visualUi.load(model.state.settings.configuracionVisual, model.state.settings.esteticaPorDefecto);
    fillSettings();
    const filter = $('#filter-category');
    const selected = filter.value;
    filter.replaceChildren(new Option('Todas', ''), ...model.state.categories.filter(row => row.scope !== 'pantry').map(row => new Option(row.name, row.id)));
    filter.value = model.state.categories.some(row => row.id === selected) ? selected : '';
  }
  const rows = transactions();
  renderHistory(rows);
  window.inicioUi?.render(model);
  window.agendaUi?.render(model);
  window.pantryUi?.render(model);
  window.goalsUi?.render(model);
  window.syncUi?.render(model);
  window.mobileUi?.render(model);
}

async function requestQuote(userAction = false) {
  if (refreshing || !model?.state) return;
  refreshing = true;
  const widget = $('.mep');
  widget.dataset.loading = 'true';
  widget.setAttribute('aria-busy', 'true');
  $('#refresh').setAttribute('aria-busy', 'true');
  try {
    await Promise.all([api.refreshMep(), new Promise(resolve => window.setTimeout(resolve, 720))]);
    render(await api.state());
    if (userAction) {
      const fetched = model.state.settings.cotizaciones?.fetchedAt;
      const synced = model.quote.source === 'live' || (fetched && Date.now() - Date.parse(fetched) < 60000);
      announce(synced ? 'Cotización actualizada.' : 'No se pudo actualizar. ' +
        (model.quote.source === 'missing' ? 'Podés ingresar un valor manual.' : 'Se muestra el último dato guardado.'), !synced);
    }
  } catch (error) {
    announce(message(error), true);
  } finally {
    refreshing = false;
    delete widget.dataset.loading;
    widget.removeAttribute('aria-busy');
    $('#refresh').removeAttribute('aria-busy');
  }
}

function transferDirection() {
  const from = financeForm.elements.fromWalletId.value;
  const to = from === 'arc' ? 'brubank' : 'arc';
  $('#transfer-to').value = walletNames[to] + ' · ' + currencies[to];
  $('#debit-label').textContent = 'Importe que sale · ' + currencies[from];
  $('#credit-label').textContent = 'Importe que entra · ' + currencies[to];
  const rate = from === 'arc' ? model.quote.buyRate4 : model.quote.sellRate4;
  $('#transfer-hint').textContent = rate
    ? 'MEP de referencia: ' + rates.format(rate / 10000) + ' ARS/USD. Ingresá los dos importes reales.'
    : 'Ingresá los dos importes de la operación real.';
  return to;
}

function openFinance(kind, wallet) {
  operation = kind;
  editingId = null;
  for (const id of ['#wallet-group', '#category-group', '#recurrence-group']) $(id).classList.remove('is-locked');
  $('#finance-linked-hint')?.remove();
  $('#save-operation').textContent = 'Guardar';
  const transfer = kind === 'transfer';
  const adjustment = kind === 'adjustment';
  financeForm.reset();
  const fields = financeForm.elements;
  fields.walletId.value = wallet || lastWallet;
  fields.categoryId.replaceChildren(new Option('Elegí una categoría', ''),
    ...model.state.categories.filter(row => row.scope === kind && !row.archived).map(row => new Option(row.name, row.id)));
  fields.date.value = model.date;
  fields.date.max = model.date;
  $('#category-group').hidden = adjustment;
  $('#wallet-group').hidden = adjustment;
  $('#date-group').hidden = adjustment;
  $('#regular-fields').hidden = transfer;
  $('#transfer-fields').hidden = !transfer;
  fields.amount.required = !transfer;
  fields.categoryId.required = !adjustment && !transfer;
  fields.debit.required = transfer;
  fields.credit.required = transfer;
  fields.date.required = !adjustment;
  $('#amount-label').textContent = (adjustment ? 'Saldo real de hoy' : 'Monto') + ' · ' + currencies[fields.walletId.value];
  $('#operation-title').textContent = {
    expense: 'Agregar gasto', income: 'Agregar ingreso',
    adjustment: 'Ajustar saldo real · ' + walletNames[wallet],
    transfer: 'Mover / Convertir entre cuentas'
  }[kind];
  if (adjustment) fields.amount.value = money.format(model.balances[wallet] / 100);
  if (transfer) transferDirection();
  $('#recurrence-group').hidden = transfer || adjustment;
  noteEditor.setValue('');
  updateDiscounts();
  $('#finance-error').hidden = true;
  financeDialog.showModal();
  const first = transfer ? fields.debit : fields.amount;
  first.focus();
  first.select();
}

// —— Editar y eliminar movimientos ——
const linkedNames = { subscription: 'una suscripción de la Agenda', reminder: 'un recordatorio de la Agenda', receivable: 'un cobro de la Agenda', restock: 'una compra de Despensa' };

function editTransaction(row) {
  const fields = financeForm.elements;
  if (row.type === 'transfer') {
    openFinance('transfer');
    fields.fromWalletId.value = row.fromWalletId;
    transferDirection();
    fields.debit.value = money.format(row.debitMinor / 100);
    fields.credit.value = money.format(row.creditMinor / 100);
  } else {
    openFinance(row.type, row.walletId);
    if (!fields.categoryId.querySelector('option[value="' + CSS.escape(row.categoryId) + '"]')) {
      const category = model.state.categories.find(item => item.id === row.categoryId);
      if (category) fields.categoryId.append(new Option(category.name, category.id));
    }
    fields.categoryId.value = row.categoryId;
    fields.amount.value = money.format((row.discount ? row.discount.fullMinor : row.amountMinor) / 100);
    fields.recurring.value = row.recurring ? 'monthly' : '';
  }
  fields.date.value = row.date;
  noteEditor.setValue(row.note ?? '');
  editingId = row.id;
  $('#operation-title').textContent = 'Editar ' + typeNames[row.type].toLowerCase();
  $('#save-operation').textContent = 'Guardar cambios';
  const linked = row.type !== 'transfer' && row.sourceType && row.sourceType !== 'manual';
  if (linked) {
    // La billetera y la categoría vienen de su origen; se editan importe, fecha y nota.
    for (const id of ['#wallet-group', '#category-group', '#recurrence-group']) $(id).classList.add('is-locked');
    $('#discount-group').hidden = true;
    const hint = document.createElement('p');
    hint.id = 'finance-linked-hint';
    hint.className = 'finance-linked-hint';
    hint.textContent = 'Viene de ' + linkedNames[row.sourceType] + '. Al guardar, también se actualiza ahí.';
    $('#regular-fields').prepend(hint);
  } else if (row.type === 'expense') {
    updateDiscounts();
    if (row.discount) {
      const option = financeForm.querySelector('input[name="discountRuleId"][value="' + CSS.escape(row.discount.ruleId) + '"]');
      if (option) option.checked = true;
      previewDiscount();
    }
  }
}

const confirmDialog = document.createElement('dialog');
confirmDialog.className = 'confirm-dialog';
confirmDialog.setAttribute('aria-labelledby', 'confirm-title');
confirmDialog.innerHTML = '<form method="dialog"><h2 id="confirm-title"></h2><p id="confirm-text"></p><footer class="dialog-actions">' +
  '<button type="submit" value="no" class="button">Cancelar</button><button type="submit" value="yes" class="button primary is-danger" id="confirm-yes"></button></footer></form>';
document.body.append(confirmDialog);

// Confirmación reutilizable (Movimientos, Agenda, Despensa).
function confirmAction(title, text, action = 'Eliminar') {
  return new Promise(resolve => {
    const opener = document.activeElement;
    $('#confirm-title').textContent = title;
    $('#confirm-text').textContent = text;
    $('#confirm-yes').textContent = action;
    confirmDialog.returnValue = '';
    confirmDialog.addEventListener('close', () => {
      if (opener?.isConnected) opener.focus();
      resolve(confirmDialog.returnValue === 'yes');
    }, { once: true });
    confirmDialog.showModal();
    confirmDialog.querySelector('[value="no"]').focus();
  });
}

async function deleteTransaction(row) {
  const what = row.type === 'transfer' ? 'la transferencia' : 'el ' + typeNames[row.type].toLowerCase();
  const amount = row.type === 'transfer' ? formatted(row.debitMinor, currencies[row.fromWalletId])
    : formatted(row.amountMinor, currencies[row.walletId]);
  const effects = {
    subscription: ' El pago de la suscripción vuelve a quedar pendiente.',
    receivable: ' El cobro vuelve a quedar pendiente en la Agenda.',
    restock: ' El stock comprado se conserva en Despensa.',
    reminder: ''
  };
  const extra = row.sourceType && effects[row.sourceType] !== undefined ? effects[row.sourceType] : '';
  const ok = await confirmAction('Eliminar movimiento', 'Se elimina ' + what + ' del ' + dateLabel(row.date) + ' por ' + amount +
    '. El saldo se recalcula.' + extra);
  if (!ok) return;
  try {
    render(await api.finance({ kind: 'delete', id: row.id }));
    announce('Movimiento eliminado.');
  } catch (error) {
    announce(message(error), true);
  }
}

// Notas con formato en ingresos, gastos y movimientos entre cuentas.
const noteEditor = window.indepNotes.editor('note', '', 'Nota (opcional)');
$('#finance-note').append(noteEditor);

// Descuentos de la billetera para el día elegido: se ofrecen al cargar un gasto, con vista previa del ahorro.
function discountRules() {
  const fields = financeForm.elements;
  if (operation !== 'expense' || !fields.date.value) return [];
  const weekday = (new Date(fields.date.value + 'T00:00:00Z').getUTCDay() + 6) % 7 + 1;
  return (model.discounts ?? []).filter(rule => rule.active && rule.walletId === fields.walletId.value && rule.weekdays.includes(weekday));
}

function discountSaving(rule, amountMinor) {
  let saved = Math.round(amountMinor * rule.percent / 100);
  if (rule.capMinor !== null) {
    const month = financeForm.elements.date.value.slice(0, 7);
    const used = rule.capPeriod === 'month' ? model.state.movements.reduce((sum, row) =>
      row.discount?.ruleId === rule.id && row.date.slice(0, 7) === month ? sum + row.discount.savedMinor : sum, 0) : 0;
    saved = Math.min(saved, Math.max(0, rule.capMinor - used));
  }
  return Math.max(0, Math.min(saved, amountMinor - 1));
}

function updateDiscounts() {
  const rules = discountRules();
  const group = $('#discount-group');
  group.hidden = !rules.length;
  const options = $('#discount-options');
  const selected = financeForm.elements.discountRuleId?.value ?? '';
  if (!rules.length) {
    options.replaceChildren();
    $('#discount-preview').textContent = '';
    return;
  }
  const currency = currencies[financeForm.elements.walletId.value];
  const choice = (value, text) => {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'discountRuleId';
    input.value = value;
    input.checked = value === selected || (!value && !rules.some(rule => rule.id === selected));
    label.append(input, document.createTextNode(text));
    return label;
  };
  options.replaceChildren(choice('', 'Sin descuento'), ...rules.map(rule => choice(rule.id, rule.merchant + ' · ' + rule.percent + '%' +
    (rule.capMinor ? ' (tope ' + money.format(rule.capMinor / 100) + ' ' + currency + (rule.capPeriod === 'month' ? ' por mes)' : ' por compra)') : ''))));
  previewDiscount();
}

function previewDiscount() {
  const preview = $('#discount-preview');
  const ruleId = financeForm.elements.discountRuleId?.value;
  const rule = discountRules().find(row => row.id === ruleId);
  let amountMinor = NaN;
  try {
    const raw = financeForm.elements.amount.value.trim();
    amountMinor = Math.round(Number(raw.replace(/\./g, '').replace(',', '.')) * 100);
  } catch {
    amountMinor = NaN;
  }
  if (!rule) {
    preview.textContent = 'Ingresá el precio total; si elegís un descuento, se guarda lo que pagaste de verdad.';
    return;
  }
  if (!Number.isFinite(amountMinor) || amountMinor <= 0) {
    preview.textContent = 'Ingresá el precio total para ver cuánto ahorrás.';
    return;
  }
  const saved = discountSaving(rule, amountMinor);
  const currency = currencies[financeForm.elements.walletId.value];
  preview.textContent = 'Pagás ' + money.format((amountMinor - saved) / 100) + ' ' + currency + ' · ahorrás ' + money.format(saved / 100) + ' ' + currency + '.';
}

financeForm.addEventListener('input', event => {
  if (['amount', 'discountRuleId'].includes(event.target.name)) previewDiscount();
});
financeForm.addEventListener('change', event => {
  if (['walletId', 'date'].includes(event.target.name)) updateDiscounts();
  if (event.target.name === 'discountRuleId') previewDiscount();
});
// Cotizaciones al día: se actualizan solas cada 10 minutos (con caché local si no hay internet).
window.setInterval(() => { if (model?.state) void requestQuote(); }, 10 * 60 * 1000);
// Débitos y acreditaciones automáticas: se revisan al volver a la app y cada 30 minutos (por si cambia el día).
async function syncAutomatic() {
  if (!model?.state || document.querySelector('dialog[open]')) return;
  try {
    render(await api.state());
  } catch {
    // Se reintenta en la próxima revisión.
  }
}
window.setInterval(syncAutomatic, 30 * 60 * 1000);
window.addEventListener('focus', () => { if (model?.date && model.date !== new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Argentina/Buenos_Aires' })) void syncAutomatic(); });

function dialogError(selector, error) {
  const area = $(selector);
  area.textContent = message(error);
  area.hidden = false;
}

function showChangelog(text) {
  const content = $('#changelog-content');
  content.replaceChildren();
  let list;
  for (const line of text.split(/\r?\n/)) {
    const heading = /^(#{2,3}) (.+)$/.exec(line);
    if (heading) {
      const node = document.createElement(heading[1].length === 2 ? 'h3' : 'h4');
      node.textContent = heading[2];
      content.append(node);
      list = null;
    } else if (line.startsWith('- ')) {
      if (!list) {
        list = document.createElement('ul');
        content.append(list);
      }
      const item = document.createElement('li');
      item.textContent = line.slice(2);
      list.append(item);
    }
  }
  $('#changelog-dialog').showModal();
}

async function restore(action) {
  const result = await action();
  if (!result.changed) return;
  if (backupDialog.open) backupDialog.close();
  render(result.view, true);
  announce('Respaldo restaurado.');
  await requestQuote();
}

all('[data-view]').forEach(button => button.addEventListener('click', () => showRoute(button.dataset.view, true)));
all('[data-jump]').forEach(button => button.addEventListener('click', () => showRoute(button.dataset.jump, true)));
all('[data-operation]').forEach(button => button.addEventListener('click', () => openFinance(button.dataset.operation, button.dataset.wallet)));
all('[data-dismiss]').forEach(button => button.addEventListener('click', () => button.closest('dialog').close()));
all('.filters input, .filters select').forEach(input => input.addEventListener('change', () => renderHistory()));
$('#refresh').addEventListener('click', () => void requestQuote(true));
financeForm.elements.fromWalletId.addEventListener('change', () => {
  financeForm.elements.debit.value = '';
  financeForm.elements.credit.value = '';
  transferDirection();
});
financeForm.elements.walletId.addEventListener('change', event => {
  $('#amount-label').textContent = 'Monto · ' + currencies[event.target.value];
});
financeForm.addEventListener('submit', async event => {
  event.preventDefault();
  const button = $('#save-operation');
  if (button.disabled) return;
  button.disabled = true;
  $('#finance-error').hidden = true;
  const data = Object.fromEntries(new FormData(financeForm));
  data.kind = operation;
  data.recurring = (operation === 'income' || operation === 'expense') && data.recurring === 'monthly';
  data.discountRuleId = operation === 'expense' && data.discountRuleId ? data.discountRuleId : null;
  if (operation === 'transfer') data.toWalletId = transferDirection();
  if (editingId) data.id = editingId;
  try {
    const next = await api.finance(data);
    if (!editingId && (operation === 'income' || operation === 'expense')) lastWallet = data.walletId;
    const edited = Boolean(editingId);
    financeDialog.close();
    render(next);
    announce(edited ? 'Movimiento actualizado.' : 'Movimiento guardado.');
  } catch (error) {
    dialogError('#finance-error', error);
  } finally {
    button.disabled = false;
  }
});
quoteForm.elements.mode.addEventListener('change', updateQuoteFields);
quoteForm.addEventListener('submit', async event => {
  event.preventDefault();
  const button = quoteForm.querySelector('button');
  button.disabled = true;
  try {
    render(await api.setMep(Object.fromEntries(new FormData(quoteForm))), true);
    announce('Cotización guardada.');
    await requestQuote();
  } catch (error) {
    announce(message(error), true);
  } finally {
    button.disabled = false;
  }
});

const backupDates = new Intl.DateTimeFormat('es-AR', { dateStyle: 'short', timeStyle: 'short' });
let lastBackupFile = null;

async function loadBackups() {
  const list = $('#backup-list');
  list.replaceChildren(Object.assign(document.createElement('li'), { className: 'backup-empty', textContent: 'Buscando copias…' }));
  try {
    const rows = await api.listBackups();
    if (!rows.length) {
      list.replaceChildren(Object.assign(document.createElement('li'), { className: 'backup-empty', textContent: 'Todavía no hay copias guardadas.' }));
      return;
    }
    list.replaceChildren(...rows.map(row => {
      const item = document.createElement('li');
      item.className = 'backup-row';
      const info = document.createElement('div');
      const title = document.createElement('strong');
      title.textContent = backupDates.format(new Date(row.updatedAt));
      const detail = document.createElement('small');
      detail.textContent = row.source + ' · ' + row.movements + (row.movements === 1 ? ' movimiento' : ' movimientos') + ' · ' +
        row.products + (row.products === 1 ? ' producto' : ' productos');
      info.append(title, detail);
      const action = document.createElement('button');
      action.type = 'button';
      action.className = 'button';
      action.textContent = 'Restaurar';
      action.setAttribute('aria-label', 'Restaurar la copia del ' + title.textContent);
      action.addEventListener('click', () => restore(() => api.restoreBackup(row.id)).catch(error => dialogError('#backup-error', error)));
      item.append(info, action);
      return item;
    }));
  } catch (error) {
    dialogError('#backup-error', error);
  }
}

$('#backup-show').addEventListener('click', () => { if (lastBackupFile) api.showBackup(lastBackupFile); });
$('#backup-open').addEventListener('click', () => {
  $('#backup-error').hidden = true;
  $('#backup-saved').hidden = true;
  backupDialog.showModal();
  void loadBackups();
});
$('#export').addEventListener('click', async event => {
  const button = event.currentTarget;
  button.disabled = true;
  $('#backup-error').hidden = true;
  try {
    const saved = await api.backupNow();
    if (saved) {
      lastBackupFile = saved.file;
      $('#backup-saved-text').textContent = 'Copia guardada en Documentos › Indep respaldos.';
      $('#backup-saved').hidden = false;
      announce('Copia de seguridad guardada.');
      void loadBackups();
    }
  } catch (error) {
    dialogError('#backup-error', error);
  } finally {
    button.disabled = false;
  }
});
$('#import').addEventListener('click', async event => {
  const button = event.currentTarget;
  button.disabled = true;
  $('#backup-error').hidden = true;
  try {
    await restore(api.importBackup);
  } catch (error) {
    dialogError('#backup-error', error);
  } finally {
    button.disabled = false;
  }
});
$('#recovery-import').addEventListener('click', () => restore(api.importBackup).catch(error => announce(message(error), true)));
$('#recover').addEventListener('click', () => restore(api.recover).catch(error => announce(message(error), true)));
$('#changelog-open').addEventListener('click', async () => {
  try {
    showChangelog(await api.changelog());
  } catch (error) {
    announce(message(error), true);
  }
});


const calendarTitle = new Intl.DateTimeFormat('es-AR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const calendarDate = new Intl.DateTimeFormat('es-AR', { dateStyle: 'full', timeZone: 'UTC' });

function calendarButton(label, className, accessibleName) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  if (label) button.textContent = label;
  if (accessibleName) button.setAttribute('aria-label', accessibleName);
  return button;
}

function mountCalendar(field) {
  const input = field.querySelector('input');
  const caption = field.querySelector('label').textContent.trim();
  const panel = document.createElement('div');
  panel.className = 'calendar';
  panel.id = input.id + '-calendar';
  panel.setAttribute('popover', 'auto');
  panel.setAttribute('role', 'group');
  panel.setAttribute('aria-label', 'Calendario: ' + caption);
  const trigger = calendarButton('', 'icon-button date-trigger', 'Abrir calendario: ' + caption);
  trigger.setAttribute('popovertarget', panel.id);
  const calendarIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  calendarIcon.setAttribute('class', 'icon');
  calendarIcon.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(calendarIcon.namespaceURI, 'use');
  use.setAttribute('href', 'assets/iconos.svg#calendar');
  calendarIcon.append(use);
  trigger.append(calendarIcon);

  const head = document.createElement('div');
  head.className = 'calendar-head';
  const previous = calendarButton('?', 'icon-button', 'Mes anterior');
  const title = document.createElement('span');
  title.className = 'calendar-month';
  title.setAttribute('aria-live', 'polite');
  const next = calendarButton('?', 'icon-button', 'Mes siguiente');
  head.append(previous, title, next);
  const grid = document.createElement('div');
  grid.className = 'calendar-grid';
  panel.append(head, grid);
  field.append(trigger, panel);
  let year;
  let month;

  function drawMonth() {
    const start = new Date(Date.UTC(year, month, 1));
    const finalDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const offset = (start.getUTCDay() + 6) % 7;
    title.textContent = calendarTitle.format(start);
    next.disabled = Boolean(input.max && new Date(Date.UTC(year, month + 1, 1)).toISOString().slice(0, 10) > input.max);
    previous.disabled = year <= 100;
    grid.replaceChildren();
    for (const weekday of ['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'S?', 'Do']) {
      const label = document.createElement('span');
      label.className = 'calendar-weekday';
      label.textContent = weekday;
      grid.append(label);
    }
    for (let i = 0; i < offset; i++) grid.append(document.createElement('span'));
    for (let day = 1; day <= finalDay; day++) {
      const date = new Date(Date.UTC(year, month, day));
      const dateKey = date.toISOString().slice(0, 10);
      const button = calendarButton(String(day), 'calendar-day', calendarDate.format(date));
      button.disabled = Boolean((input.max && dateKey > input.max) || (input.min && dateKey < input.min));
      button.setAttribute('aria-pressed', String(input.value === dateKey));
      button.addEventListener('click', () => {
        input.value = dateKey;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        panel.hidePopover();
        trigger.focus();
      });
      grid.append(button);
    }
  }

  function shiftMonth(direction) {
    const date = new Date(Date.UTC(year, month + direction, 1));
    year = date.getUTCFullYear();
    month = date.getUTCMonth();
    drawMonth();
    if (direction > 0 && next.disabled) previous.focus();
    if (direction < 0 && previous.disabled) next.focus();
  }

  panel.addEventListener('beforetoggle', event => {
    if (event.newState !== 'open') return;
    const date = new Date((input.value || model.date) + 'T12:00:00Z');
    year = date.getUTCFullYear();
    month = date.getUTCMonth();
    drawMonth();
  });
  panel.addEventListener('toggle', event => {
    if (event.newState === 'open') {
      (grid.querySelector('[aria-pressed="true"]:enabled') || grid.querySelector('button:enabled') || previous).focus();
    }
  });
  grid.addEventListener('keydown', event => {
    const offset = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
    if (!offset || !event.target.matches('.calendar-day')) return;
    const days = [...grid.querySelectorAll('button')];
    const target = days[days.indexOf(event.target) + offset];
    if (target && !target.disabled) target.focus();
    event.preventDefault();
  });
  previous.addEventListener('click', () => shiftMonth(-1));
  next.addEventListener('click', () => shiftMonth(1));
}

function mountDates(root = document) {
  root.querySelectorAll('.date-field').forEach(field => {
    if (!field.querySelector('.date-trigger')) mountCalendar(field);
  });
}

window.indepUi = { accept: render, announce, mountDates, openFinance, showRoute, requestQuote, confirm: confirmAction, editTransaction };
mountDates();

$('#arc-equivalent-toggle').addEventListener('click', event => {
  const toggle = event.currentTarget;
  const equivalent = $('#arc-equivalent');
  equivalent.hidden = !equivalent.hidden;
  toggle.setAttribute('aria-expanded', String(!equivalent.hidden));
});

async function refreshDate() {
  if (!model?.state || financeDialog.open || backupDialog.open) return;
  try {
    const updated = await api.state();
    if (updated.date !== model.date || updated.state?.updatedAt !== model.state.updatedAt) render(updated);
  } catch (error) {
    announce(message(error), true);
  }
}

const localDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires', dateStyle: 'short' });
window.addEventListener('focus', refreshDate);
window.setInterval(() => {
  if (model?.state && localDate.format(new Date()) !== model.date) void refreshDate();
}, 30 * 1000);
window.setInterval(() => void requestQuote(), 15 * 60 * 1000);
api.state().then(state => {
  render(state, true);
  return requestQuote();
}).catch(error => {
  $('#loading-label').textContent = 'Indep no pudo abrir la interfaz. ' + message(error);
  $('#main').setAttribute('aria-busy', 'false');
});
