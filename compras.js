(() => {
  'use strict';

  // Planificador de compra mensual: reposición automática del Simulador + extras, descuentos, envío y modo changuito.
  const kit = () => window.pantryKit;
  const weekdayNames = ['', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
  const shortDay = new Intl.DateTimeFormat('es-AR', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' });
  let busy = false;
  let container = null;
  let model = null;

  async function run(command, success) {
    if (busy) return;
    busy = true;
    try {
      const next = await window.indep.applyShopping(command);
      window.indepUi.accept(next);
      if (success) window.indepUi.announce(success);
    } catch (error) {
      window.indepUi.announce(kit().failureMessage(error), true);
    } finally {
      busy = false;
    }
  }

  function configForm(opener) {
    const { field, editor, el, decimalField, scaled } = kit();
    const view = model.shopping;
    const cfg = view.config;
    const rules = (model.discounts ?? []).filter(rule => rule.active);
    const ruleLabel = rule => rule.merchant + ' · ' + rule.percent + '% · ' + rule.weekdays.map(day => weekdayNames[day]).join(', ');
    const mode = field('¿Cuándo comprás?', 'mode', { value: cfg.schedule.mode, list: [['day', 'Un día fijo del mes'], ['discount', 'El día de un descuento bancario']] });
    const day = field('Día del mes', 'day', { value: String(cfg.schedule.day), type: 'number', min: 1, max: 31 });
    const scheduleRule = field('Descuento que marca el día', 'scheduleRuleId', { value: cfg.schedule.ruleId ?? '', required: false,
      list: [['', rules.length ? 'Elegí un descuento' : 'No hay descuentos cargados'], ...rules.map(rule => [rule.id, ruleLabel(rule)])] });
    const rule = field('Descuento a aplicar en el resumen', 'ruleId', { value: cfg.ruleId ?? '', required: false,
      list: [['', 'Sin descuento'], ...rules.map(row => [row.id, ruleLabel(row)])] });
    editor('Día de compra y descuentos', opener, [
      mode, day, scheduleRule, rule,
      decimalField('Traslado o envío (ARS)', 'shipping', scaled(cfg.shippingMinor, 100), false),
      el('p', 'pantry-form-hint', 'Los descuentos de billetera se cargan desde Inicio, en cada billetera. Los productos con promo propia de Coto no suman al descuento (no son acumulables).')
    ], 'Guardar', data => ({ api: 'applyShopping', kind: 'save-config', mode: data.mode, day: Number(data.day), scheduleRuleId: data.scheduleRuleId || null,
      ruleId: data.ruleId || null, shipping: data.shipping ?? '' }), 'Planificador actualizado.', current => {
      const sync = () => {
        const discount = current.elements.mode.value === 'discount';
        day.hidden = discount;
        current.elements.day.disabled = discount;
        scheduleRule.hidden = !discount;
      };
      current.elements.mode.addEventListener('change', sync);
      sync();
    });
  }

  function extraForm(opener, extra = null) {
    const { field, editor, decimalField, scaled } = kit();
    editor(extra ? 'Editar ' + extra.name : 'Agregar a mano', opener, [
      field('Nombre', 'name', { value: extra?.name ?? '', maxLength: 120, placeholder: 'Ej.: Lavandina' }),
      field('Cantidad', 'packs', { value: String(extra?.packs ?? 1), type: 'number', min: 1, max: 999 }),
      decimalField('Precio por unidad (ARS, opcional)', 'price', extra ? scaled(extra.priceMinor, 100) : '', false)
    ], extra ? 'Guardar cambios' : 'Agregar', data => ({ api: 'applyShopping', kind: 'save-extra', id: extra?.extraId, name: data.name,
      packs: Number(data.packs), price: data.price ?? '', promo: extra?.promo ?? undefined, image: extra?.image ?? undefined }),
    extra ? 'Extra actualizado.' : 'Agregado a Extras y varios.');
  }

  function finishForm(opener) {
    const { field, editor, el, decimalField, money, scaled } = kit();
    const view = model.shopping;
    const lines = [...view.auto, ...view.extras].filter(row => row.inCart);
    if (!lines.length) {
      window.indepUi.announce('Tildá en el changuito lo que compraste.', true);
      return;
    }
    const cart = lines.reduce((sum, row) => sum + row.totalMinor, 0);
    let saved = 0;
    if (view.discount?.validOnDate) {
      const eligible = lines.filter(row => !row.promo).reduce((sum, row) => sum + row.totalMinor, 0);
      saved = Math.min(Math.round(eligible * view.discount.percent / 100), view.discount.savedMinor || Infinity);
    }
    const estimate = Math.max(0, cart - saved + view.shippingMinor);
    const pending = view.itemCount - lines.length;
    const expense = model.state.categories.filter(row => row.scope === 'expense' && !row.archived);
    const food = expense.find(row => /aliment|comida|súper|super/i.test(row.name)) ?? expense[0];
    const summary = el('ul', 'shop-finish-list');
    summary.append(...lines.map(row => {
      const li = el('li');
      li.append(el('span', '', row.packs + ' × ' + row.name), el('strong', '', money(row.totalMinor)));
      return li;
    }));
    editor('Ya hice la compra', opener, [
      summary,
      el('p', 'pantry-form-hint', 'Estimado: ' + money(cart) + (saved ? ' − ' + money(saved) + ' de descuento' : '') +
        (view.shippingMinor ? ' + ' + money(view.shippingMinor) + ' de envío' : '') + ' = ' + money(estimate) + '.'),
      decimalField('Total real pagado (ARS)', 'total', scaled(estimate, 100)),
      field('Billetera', 'walletId', { value: view.discount ? model.discounts.find(rule => rule.id === view.discount.ruleId)?.walletId ?? 'brubank' : 'brubank',
        list: model.state.wallets.map(row => [row.id, row.name + ' · ' + row.currency]) }),
      field('Categoría del gasto', 'categoryId', { value: food?.id, list: expense.map(row => [row.id, row.name]) }),
      field('Fecha', 'date', { value: model.date, type: 'date', max: model.date }),
      el('p', 'pantry-form-hint', 'Se suma al stock lo tildado y se registra un solo gasto "Por única vez", así no se duplica la comida que ya estima el Simulador.' +
        (pending > 0 ? ' Lo que no conseguiste (' + pending + ') queda para la próxima.' : ''))
    ], 'Confirmar compra', data => ({ api: 'applyShopping', kind: 'finish', total: data.total, walletId: data.walletId, categoryId: data.categoryId, date: data.date }),
    'Compra registrada: stock actualizado y gasto guardado.');
  }

  function line(row, block) {
    const { el, button, money, quantity, cotoThumb } = kit();
    const item = el('li', 'shop-line' + (row.inCart ? ' is-in-cart' : ''));
    item.dataset.key = row.key;
    if (row.color) window.indepPalette.paint(item, row.color);
    const check = el('button', 'shop-check');
    check.type = 'button';
    check.setAttribute('aria-pressed', String(row.inCart));
    check.setAttribute('aria-label', (row.inCart ? 'Sacar del changuito: ' : 'Poner en el changuito: ') + row.name);
    check.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
    check.addEventListener('click', () => {
      item.classList.toggle('is-in-cart');
      run({ kind: 'toggle-cart', key: row.key }, row.inCart ? row.name + ' vuelve a la lista.' : row.name + ' en el changuito.');
    });
    const info = el('div', 'shop-info');
    info.append(el('strong', '', row.name));
    const meta = [];
    if (row.packQtyMilli) meta.push(quantity(row.packQtyMilli, row.unit) + ' por pack');
    if (block === 'auto' && row.needQtyMilli) meta.push('El mes pide ' + quantity(row.needQtyMilli, row.unit) + ' · tenés ' + quantity(row.stockQtyMilli, row.unit));
    if (meta.length) info.append(el('small', 'pantry-meta', meta.join(' · ')));
    if (row.promo) info.append(el('span', 'variant-promo', 'Promo Coto · sin descuento de billetera'));
    const stepper = el('div', 'shop-stepper');
    const minus = button('−', () => run({ kind: 'set-packs', key: row.key, packs: Math.max(1, row.packs - 1) }), 'shop-step');
    minus.setAttribute('aria-label', 'Uno menos de ' + row.name);
    minus.disabled = row.packs <= 1;
    const plus = button('+', () => run({ kind: 'set-packs', key: row.key, packs: Math.min(999, row.packs + 1) }), 'shop-step');
    plus.setAttribute('aria-label', 'Uno más de ' + row.name);
    stepper.append(minus, el('span', 'shop-packs', row.packs + (row.packQtyMilli ? (row.packs === 1 ? ' pack' : ' packs') : ' u.')), plus);
    const total = el('div', 'shop-total');
    total.append(el('strong', '', money(row.totalMinor)));
    if (row.packs > 1) total.append(el('small', 'pantry-meta', money(row.priceMinor) + ' c/u'));
    const tail = el('div', 'shop-tail');
    tail.append(stepper, total);
    if (row.extraId) tail.append(button('Editar', event => extraForm(event.currentTarget, row), 'bare'), button('Quitar', () => run({ kind: 'delete-extra', id: row.extraId }, row.name + ' quitado.'), 'bare'));
    else if (block === 'extras') {
      tail.append(button('Quitar', async () => {
        const next = await window.indep.applyPantry({ kind: 'set-list', ids: [row.productId], onList: false });
        window.indepUi.accept(next);
        window.indepUi.announce(row.name + ' quitado de la lista.');
      }, 'bare'));
    }
    item.append(check, row.image ? cotoThumb(row.image) : el('span', 'shop-thumb-gap'), info, tail);
    return item;
  }

  function block(title, rows, kind, extraTools) {
    const { el, money } = kit();
    const section = el('section', 'shop-block');
    const head = el('header', 'shop-block-head');
    const heading = el('div');
    heading.append(el('h3', '', title), el('small', 'pantry-meta', rows.length + (rows.length === 1 ? ' renglón' : ' renglones') + ' · ' +
      money(rows.reduce((sum, row) => sum + row.totalMinor, 0))));
    head.append(heading);
    if (extraTools) head.append(extraTools);
    const list = el('ul', 'shop-list');
    list.append(...rows.map(row => line(row, kind)));
    section.append(head, rows.length ? list : el('p', 'empty', kind === 'auto'
      ? 'Con el stock actual no hace falta reponer nada de lo que consume el Simulador.' : 'Sumá productos de limpieza, higiene o compras puntuales.'));
    return section;
  }

  function render(data, target) {
    model = data;
    container = target;
    const { el, button, money } = kit();
    const view = data.shopping;
    if (!view) return;
    const head = el('div', 'shop-head');
    const countdown = el('div', 'shop-countdown');
    if (view.countdown) {
      countdown.dataset.days = String(Math.min(view.countdown.days, 3));
      countdown.append(el('strong', '', view.countdown.label), el('small', 'pantry-meta',
        shortDay.format(new Date(view.nextDate + 'T00:00:00Z')).replace(',', '') + ' · también figura en Agenda e Inicio'));
    } else {
      countdown.append(el('strong', '', 'Elegí tu día de compra'), el('small', 'pantry-meta', 'Un día fijo del mes o el día de tu descuento bancario.'));
    }
    head.append(countdown, button(view.configured ? 'Día y descuentos' : 'Configurar', event => configForm(event.currentTarget)));

    const scope = el('div', 'pantry-segments shop-scope');
    scope.setAttribute('role', 'group');
    scope.setAttribute('aria-label', 'Qué reponer del Simulador');
    for (const [key, label] of [['missing', 'Solo lo que falta'], ['month', 'Mes completo']]) {
      const option = button(label, () => run({ kind: 'save-config', scope: key }), 'button');
      option.setAttribute('aria-pressed', String(view.config.scope === key));
      scope.append(option);
    }
    const extraTools = el('div', 'shop-extra-tools');
    extraTools.append(button('+ A mano', event => extraForm(event.currentTarget), 'bare'),
      button('Buscar en Coto', event => window.indepCoto?.open({ mode: 'extra', opener: event.currentTarget }), 'bare'));

    const summary = el('aside', 'shop-summary');
    summary.setAttribute('aria-label', 'Resumen de la compra');
    const facts = el('dl', 'shop-facts');
    const fact = (label, value, className = '') => {
      const row = el('div', className);
      row.append(el('dt', '', label), el('dd', '', value));
      facts.append(row);
    };
    fact([...view.auto, ...view.extras].some(row => row.image || row.promo) ? 'Total bruto (precios de Coto y guardados)' : 'Total bruto', money(view.grossMinor));
    if (view.discount) {
      fact('Descuento ' + view.discount.merchant + ' ' + view.discount.percent + '%', '−' + money(view.discount.savedMinor), 'is-saving');
      if (view.discount.excludedCount) facts.append(el('p', 'pantry-meta shop-note', view.discount.excludedCount + ' con promo propia de Coto quedan fuera del descuento.'));
      if (!view.discount.validOnDate) facts.append(el('p', 'pantry-meta shop-note', 'Ojo: el descuento no aplica el día de compra elegido.'));
    }
    const shipping = el('label', 'shop-shipping');
    const shippingInput = el('input');
    shippingInput.inputMode = 'decimal';
    shippingInput.maxLength = 20;
    shippingInput.value = kit().scaled(view.shippingMinor, 100) || '0';
    shippingInput.addEventListener('change', () => run({ kind: 'save-config', shipping: shippingInput.value }, 'Traslado actualizado.'));
    shipping.append(el('span', '', 'Traslado / Envío'), shippingInput);
    facts.append(shipping);
    fact('Total estimado', money(view.totalMinor), 'is-total');
    const progress = el('p', 'shop-progress', view.cartCount + ' de ' + view.itemCount + ' en el changuito' + (view.cartCount ? ' · ' + money(view.cartMinor) : ''));
    const meter = el('meter', 'shop-meter');
    meter.min = 0;
    meter.max = Math.max(1, view.itemCount);
    meter.value = view.cartCount;
    meter.setAttribute('aria-label', 'Avance del changuito');
    const done = button('Ya hice la compra', event => finishForm(event.currentTarget), 'button primary shop-done');
    done.disabled = !view.cartCount;
    summary.append(facts, progress, meter, done);

    const layout = el('div', 'shop-layout');
    const blocks = el('div', 'shop-blocks');
    blocks.append(scope, block('Reposición del Simulador', view.auto, 'auto'), block('Extras y varios', view.extras, 'extras', extraTools));
    layout.append(blocks, summary);
    target.replaceChildren(head, layout);
  }

  window.shoppingUi = { render, rerender: () => container && model && render(model, container) };
})();
