(() => {
  'use strict';

  const pantry = document.querySelector('#pantry');
  const simulator = document.querySelector('#simulator');
  if (!pantry || !simulator) return;

  const units = { units: ['Unidades', 'un.'], g: ['Gramos', 'g'], kg: ['Kilogramos', 'kg'], ml: ['Mililitros', 'ml'], l: ['Litros', 'l'], servings: ['Porciones', 'porc.'] };
  const weekdays = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
  const moneyFormat = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const quantityFormat = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 3 });
  const entryFormat = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 3, useGrouping: false });
  const dayFormat = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 });
  let model;
  let operation;
  let opener;
  let busy = false;
  let previousPantry;
  const pendingConsumption = new Set();

  const searchIcon = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>';
  pantry.innerHTML = [
    '<header class="view-header"><h1 id="pantry-title" tabindex="-1">Despensa</h1><div class="actions">',
    '  <button type="button" class="button" id="pantry-coto">' + searchIcon + 'Buscar en Coto</button>',
    '  <button type="button" class="button primary" id="pantry-new-product"><svg class="icon animated-icon" data-icon="plus" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2"/><path class="glyph-plus" d="M12 8v8m-4-4h8"/></svg>Nuevo producto</button></div></header>',
    '<dl class="pantry-telemetry" aria-label="Resumen de despensa">',
    '  <div><dt>Stock valorizado</dt><dd id="pantry-value">—</dd></div>',
    '  <div><dt>Estado de stock</dt><dd id="pantry-low-count">—</dd><small>Productos en nivel bajo o crítico</small></div>',
    '  <div><dt>Reposición estimada</dt><dd id="pantry-restock-value">—</dd></div>',
    '</dl>',
    '<div class="pantry-states" role="tablist" aria-label="Estado de los productos">',
    '  <button type="button" role="tab" class="pantry-state" id="pantry-tab-stock" data-state="stock" aria-selected="true">Tengo <span class="pantry-count" data-count="stock"></span></button>',
    '  <button type="button" role="tab" class="pantry-state" id="pantry-tab-reference" data-state="reference" aria-selected="false" tabindex="-1">Para probar <span class="pantry-count" data-count="reference"></span></button>',
    '  <button type="button" role="tab" class="pantry-state" id="pantry-tab-list" data-state="list" aria-selected="false" tabindex="-1">Voy a comprar <span class="pantry-count" data-count="list"></span></button>',
    '  <button type="button" role="tab" class="pantry-state" id="pantry-tab-archived" data-state="archived" aria-selected="false" tabindex="-1">Archivados <span class="pantry-count" data-count="archived"></span></button>',
    '</div>',
    '<p class="pantry-state-hint" id="pantry-state-hint"></p>',
    '<div class="pantry-toolbar" id="pantry-toolbar">',
    '  <label class="pantry-search">Buscar<input type="search" id="pantry-search" placeholder="Nombre, marca o ingrediente" autocomplete="off" maxlength="60"></label>',
    '  <label>Categoría<select id="pantry-category-filter"><option value="">Todas</option></select></label>',
    '  <button type="button" class="button" id="pantry-select-mode" aria-pressed="false">Seleccionar</button>',
    '  <button type="button" class="bare" id="pantry-open-simulator">Ir al Simulador <svg class="icon" aria-hidden="true"><use href="assets/iconos.svg#right"></use></svg></button>',
    '</div>',
    '<div id="pantry-stock" class="pantry-list" role="tabpanel" aria-labelledby="pantry-tab-stock"></div>',
    '<div id="pantry-shopping" class="pantry-shopping" role="tabpanel" aria-labelledby="pantry-tab-list" hidden></div>',
    '<div id="pantry-selection" class="pantry-selection" role="toolbar" aria-label="Acciones para los productos seleccionados" hidden></div>'
  ].join('');
  simulator.innerHTML = [
    '<header class="view-header"><h1 id="simulator-title" tabindex="-1">Simulador</h1><div class="actions">',
    '  <button type="button" class="button" id="simulator-groups">Mis grupos</button>',
    '  <button type="button" class="button" id="simulator-assistant">Asistente</button>',
    '  <button type="button" class="button" id="simulator-share">Resumen para IA</button>',
    '  <button type="button" class="button primary" id="simulator-new-slot">Nueva franja</button></div></header>',
    '<div id="simulator-live" class="simulator-live" aria-label="Proyección en vivo"></div>',
    '<section class="simulator-week" aria-labelledby="simulator-week-title"><div class="section-header">',
    '  <h2 id="simulator-week-title">Semana de consumo</h2></div>',
    '  <div id="simulator-grid"></div></section>',
    '<section class="simulator-projection" aria-labelledby="simulator-projection-title">',
    '  <div class="section-header"><h2 id="simulator-projection-title">Proyección de consumo y reposición</h2>',
    '  <div class="projection-tabs" role="tablist" aria-label="Tipo de proyección">',
    '    <button type="button" class="agenda-tab" role="tab" id="projection-tab-money" data-projection-tab="money" aria-controls="simulator-money" aria-selected="true">Económica</button>',
    '    <button type="button" class="agenda-tab" role="tab" id="projection-tab-nutrition" data-projection-tab="nutrition" aria-controls="simulator-nutrition" aria-selected="false" tabindex="-1">Nutricional</button>',
    '  </div></div>',
    '  <div id="simulator-money" role="tabpanel" aria-labelledby="projection-tab-money"><div id="simulator-summary" class="simulator-summary"></div><div id="simulator-products"></div></div>',
    '  <div id="simulator-nutrition" class="simulator-nutrition" role="tabpanel" aria-labelledby="projection-tab-nutrition" hidden></div></section>'
  ].join('');

  const dialog = document.createElement('dialog');
  dialog.id = 'pantry-dialog';
  dialog.className = 'pantry-dialog';
  dialog.setAttribute('aria-labelledby', 'pantry-dialog-title');
  dialog.innerHTML = [
    '<header class="dialog-header"><h2 id="pantry-dialog-title"></h2><button type="button" class="icon-button" id="pantry-close" aria-label="Cerrar">',
    '  <svg class="icon" aria-hidden="true"><use href="assets/iconos.svg#close"></use></svg></button></header>',
    '<form id="pantry-form"><div id="pantry-fields"></div><p id="pantry-error" class="form-error" role="alert" hidden></p>',
    '  <footer class="dialog-actions"><button type="button" class="button" id="pantry-cancel">Cancelar</button>',
    '  <button type="submit" id="pantry-submit" class="button primary">Guardar</button></footer></form>'
  ].join('');
  document.body.append(dialog);
  const form = dialog.querySelector('form');
  const submit = dialog.querySelector('#pantry-submit');

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function button(text, handler, className = 'button') {
    const control = el('button', className, text);
    control.type = 'button';
    control.addEventListener('click', handler);
    return control;
  }

  function money(minor, currency = 'ARS') {
    if (minor == null) return '—';
    return moneyFormat.format(minor / 100) + ' ' + currency;
  }

  function quantity(milli, unit) {
    return quantityFormat.format(milli / 1000) + ' ' + units[unit][1];
  }

  function scaled(value, divisor) {
    return value == null ? '' : entryFormat.format(value / divisor);
  }

  function dateLabel(iso) {
    if (!iso) return '—';
    const [year, month, day] = iso.split('-');
    return day + '/' + month + '/' + year;
  }

  function categoryName(id) {
    return model.state.categories.find(item => item.id === id)?.name || 'Sin categoría';
  }

  function account(id) {
    return model.state.wallets.find(item => item.id === id);
  }

  function field(text, name, options = {}) {
    const { value = '', type = 'text', list, required = true, step, min, max, inputMode, maxLength, placeholder } = options;
    const wrapper = el(type === 'date' ? 'div' : 'label', type === 'date' ? 'date-field' : '');
    let input;
    if (list) {
      input = el('select');
      input.append(...list.map(([key, label]) => new Option(label, key, false, key === value)));
    } else {
      input = el('input');
      input.type = type;
      input.value = value;
      if (step !== undefined) input.step = step;
      if (min !== undefined) input.min = min;
      if (max !== undefined) input.max = max;
      if (inputMode) input.inputMode = inputMode;
      if (maxLength) input.maxLength = maxLength;
      if (placeholder) input.placeholder = placeholder;
    }
    input.name = name;
    input.required = required;
    if (type === 'date') {
      input.id = 'pantry-' + name;
      const label = el('label', '', text);
      label.htmlFor = input.id;
      wrapper.append(label, input);
    } else {
      wrapper.append(document.createTextNode(text), input);
    }
    return wrapper;
  }

  function decimalField(text, name, value = '', required = true) {
    return field(text, name, { value, required, inputMode: 'decimal', maxLength: 30, placeholder: '0,00' });
  }

  function checkbox(text, name) {
    const wrap = el('label', 'pantry-check');
    const input = el('input');
    input.type = 'checkbox';
    input.name = name;
    wrap.append(input, document.createTextNode(text));
    return wrap;
  }

  function editor(title, source, fields, label, command, success, setup) {
    operation = { command, success };
    opener = source;
    dialog.querySelector('#pantry-dialog-title').textContent = title;
    dialog.querySelector('#pantry-error').hidden = true;
    submit.textContent = label;
    submit.classList.remove('is-danger');
    const pane = dialog.querySelector('#pantry-fields');
    pane.replaceChildren(...fields);
    window.indepUi.mountDates(pane);
    setup?.(form);
    dialog.showModal();
    pane.querySelector('input:enabled, select:enabled')?.focus();
  }

  const unitLabel = { units: 'unidad', servings: 'porción', g: 'g', kg: 'kg', ml: 'ml', l: 'litro' };
  const smallUnit = { g: 'g', kg: 'g', ml: 'ml', l: 'ml', units: 'u.', servings: 'porc.' };
  const smallFactor = { g: 1, kg: 1000, ml: 1, l: 1000, units: 1, servings: 1 };
  const shortDate = iso => iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(2, 4) : '';
  const historySource = { manual: 'A mano', coto: 'Coto', compra: 'Compra' };

  function ingredientList() {
    const list = el('datalist');
    list.id = 'pantry-ingredients';
    const names = [...new Set(model.pantry.products.map(product => product.ingredientName))].sort((a, b) => a.localeCompare(b, 'es-AR'));
    list.append(...names.map(name => new Option(name)));
    return list;
  }

  function portionEditor(product) {
    const box = el('fieldset', 'pantry-portions');
    box.append(el('legend', '', 'Porciones rápidas "a ojo" (opcional)'));
    const rows = el('div', 'pantry-portion-rows');
    const hint = el('p', 'pantry-form-hint', 'Ej.: 1 mate = 40 g · 1 chorro = 10 ml. Aparecen como atajos al cargar consumos.');
    const add = (portion = {}) => {
      const row = el('div', 'pantry-portion-row');
      row.dataset.id = portion.id ?? '';
      const name = el('input');
      name.type = 'text';
      name.maxLength = 30;
      name.placeholder = 'Nombre (ej. 1 mate)';
      name.value = portion.name ?? '';
      name.setAttribute('aria-label', 'Nombre de la porción');
      name.dataset.portion = 'name';
      const amount = el('input');
      amount.inputMode = 'decimal';
      amount.maxLength = 12;
      amount.placeholder = 'Cantidad';
      amount.value = portion.amountMilli ? scaled(portion.amountMilli, 1000) : '';
      amount.setAttribute('aria-label', 'Cantidad de la porción');
      amount.dataset.portion = 'amount';
      const unit = el('span', 'pantry-meta pantry-portion-unit', smallUnit[product?.unit ?? 'g']);
      const remove = button('Quitar', () => row.remove(), 'bare');
      remove.setAttribute('aria-label', 'Quitar porción');
      row.append(name, amount, unit, remove);
      rows.append(row);
    };
    (product?.portions ?? []).forEach(add);
    const more = button('+ Agregar porción', () => {
      if (rows.children.length >= 12) return;
      add();
      rows.lastElementChild.querySelector('input').focus();
    }, 'bare');
    box.append(rows, more, hint);
    box.collect = () => [...rows.children].map(row => ({
      id: row.dataset.id || undefined,
      name: row.querySelector('[data-portion="name"]').value.trim(),
      amount: row.querySelector('[data-portion="amount"]').value.trim()
    })).filter(row => row.name || row.amount).map(row => {
      const unit = box.dataset.unit ?? 'g';
      const amount = Number(row.amount.replace(/\./g, '').replace(',', '.'));
      return { id: row.id, name: row.name, amountMilli: Number.isFinite(amount) ? Math.round(amount * 1000) : NaN, unit };
    });
    box.setUnit = unit => {
      box.dataset.unit = unit;
      for (const label of box.querySelectorAll('.pantry-portion-unit')) label.textContent = smallUnit[unit];
    };
    return box;
  }

  function priceHistory(product) {
    const rows = (product?.priceHistory ?? []).slice(-8).reverse();
    if (!rows.length) return null;
    const box = el('details', 'pantry-history');
    box.append(el('summary', '', 'Historial de precios (' + product.priceHistory.length + ')'));
    const list = el('ol', 'pantry-history-list');
    for (const row of rows) {
      const item = el('li');
      item.append(el('span', '', shortDate(row.date)), el('strong', '', money(row.priceMinor)), el('small', 'pantry-meta', historySource[row.source]));
      list.append(item);
    }
    box.append(list, el('p', 'pantry-form-hint', 'Los precios anteriores se conservan: cada cambio suma una línea.'));
    return box;
  }

  function productForm(item, source, prefill = null) {
    const values = item ?? prefill ?? {};
    const productCategories = model.state.categories.filter(row => row.scope === 'pantry' && (!row.archived || row.id === values.categoryId));
    const options = [['', 'Elegí una categoría'], ...productCategories.map(row => [row.id, row.name]), ['new', 'Nueva categoría']];
    const category = field('Categoría', 'categoryId', { value: values.categoryId || (productCategories.length ? '' : 'new'), list: options });
    const categoryNameField = field('Nombre de categoría', 'categoryName', { maxLength: 100 });
    const nutrition = values.nutrition ?? null;
    const nutritionBox = el('details', 'pantry-nutrition');
    nutritionBox.open = Boolean(nutrition) || Boolean(prefill?.nutrition);
    const basisField = field('Valores', 'nutritionBasis', { value: nutrition?.basis ?? 'per100', list: [['per100', 'Por 100 g'], ['unit', 'Por 1 unidad']] });
    const nutrientGrid = el('div', 'pantry-nutrition-grid');
    nutrientGrid.append(
      field('Calorías (kcal)', 'nutritionKcal', { value: scaled(nutrition?.kcal10, 10), required: false, inputMode: 'decimal', maxLength: 12, placeholder: '0' }),
      field('Proteínas (g)', 'nutritionProtein', { value: scaled(nutrition?.protein10, 10), required: false, inputMode: 'decimal', maxLength: 12, placeholder: '0' }),
      field('Carbohidratos (g)', 'nutritionCarbs', { value: scaled(nutrition?.carbs10, 10), required: false, inputMode: 'decimal', maxLength: 12, placeholder: '0' }),
      field('Grasas (g)', 'nutritionFat', { value: scaled(nutrition?.fat10, 10), required: false, inputMode: 'decimal', maxLength: 12, placeholder: '0' })
    );
    const eanField = field('Código de barras (EAN)', 'ean', { value: values.ean ?? '', required: false, inputMode: 'numeric', maxLength: 14, placeholder: 'Opcional' });
    const offStatus = el('p', 'pantry-form-hint pantry-off-status');
    offStatus.setAttribute('aria-live', 'polite');
    const offButton = button('Completar con Open Food Facts', () => lookupNutrition(), 'button pantry-off');
    const eanRow = el('div', 'pantry-ean-row');
    eanRow.append(eanField, offButton);
    nutritionBox.append(el('summary', '', 'Información nutricional (opcional)'), eanRow, offStatus, basisField, nutrientGrid);

    const ingredient = field('Ingrediente base (opcional)', 'ingredient', { value: values.ingredient ?? '', required: false, maxLength: 60, placeholder: 'Ej.: Arroz' });
    ingredient.querySelector('input').setAttribute('list', 'pantry-ingredients');
    const brand = field('Marca (opcional)', 'brand', { value: values.brand ?? '', required: false, maxLength: 60 });
    const unitGrams = decimalField('Peso de 1 unidad en gramos (opcional)', 'unitGrams', scaled(values.unitGramsMilli, 1000), false);
    const subPack = decimalField('Cada sub-paquete trae (opcional)', 'subPackQty', scaled(values.subPackQtyMilli, 1000), false);
    const unitPreview = el('p', 'pantry-form-hint pantry-unit-preview');
    unitPreview.setAttribute('aria-live', 'polite');
    const portions = portionEditor(values);
    const variantRow = el('div', 'pantry-form-pair');
    variantRow.append(ingredient, brand);
    const packRow = el('div', 'pantry-form-pair');
    packRow.append(decimalField('Cantidad total del pack', 'packQty', scaled(values.packQtyMilli, 1000)),
      decimalField('Precio total del pack (ARS)', 'packPrice', scaled(values.packPriceArsMinor, 100)));
    const fields = [
      ingredientList(), field('Producto', 'name', { value: values.name ?? '', maxLength: 100 }), variantRow, category, categoryNameField,
      field('Unidad de medida', 'unit', { value: values.unit ?? 'units', list: Object.entries(units).map(([key, [name]]) => [key, name]) }),
      packRow, unitPreview, subPack, unitGrams
    ];
    if (!item) fields.push(decimalField('Stock que ya tenés (opcional)', 'initialQty', '', false));
    if (values.coto) {
      const link = el('div', 'pantry-coto-link');
      if (values.coto.image) link.append(cotoThumb(values.coto.image));
      const text = el('div');
      text.append(el('strong', '', 'Coto: ' + values.coto.name), el('small', 'pantry-meta', money(values.coto.listMinor) +
        (values.coto.promo ? ' · ' + values.coto.promo : '') + ' · ' + shortDate(values.coto.updatedAt.slice(0, 10))));
      link.append(text);
      fields.push(link);
    }
    fields.push(window.indepPalette.picker('color', values.color, 'Color del producto'), portions, nutritionBox);
    const history = priceHistory(item);
    if (history) fields.push(history);
    if (!item && prefill?.coto) fields.push(el('p', 'pantry-form-hint', 'Se guarda el precio de Coto en el historial del producto.'));

    async function lookupNutrition() {
      const code = form.elements.ean.value.trim();
      if (!/^\d{8,14}$/.test(code)) {
        offStatus.textContent = 'Ingresá un código de barras de 8 a 14 números.';
        return;
      }
      offButton.disabled = true;
      offStatus.textContent = 'Buscando en Open Food Facts…';
      try {
        const found = await window.indep.offLookup(code);
        if (!found.found) {
          offStatus.textContent = 'Open Food Facts no tiene ese producto. Podés cargar los valores a mano.';
          return;
        }
        const set = (name, value) => { if (value !== null && value !== undefined) form.elements[name].value = String(value).replace('.', ','); };
        set('nutritionKcal', found.nutrition.kcal);
        set('nutritionProtein', found.nutrition.protein);
        set('nutritionCarbs', found.nutrition.carbs);
        set('nutritionFat', found.nutrition.fat);
        if ([...form.elements.nutritionBasis.options].some(option => option.value === 'per100')) form.elements.nutritionBasis.value = 'per100';
        if (!form.elements.name.value.trim() && found.name) form.elements.name.value = found.name;
        if (!form.elements.brand.value.trim() && found.brand) form.elements.brand.value = found.brand;
        offStatus.textContent = 'Listo: valores por 100 g/ml de ' + (found.name || 'ese producto') + '. Revisalos antes de guardar.';
      } catch (error) {
        offStatus.textContent = failureMessage(error);
      } finally {
        offButton.disabled = false;
      }
    }

    editor(item ? 'Editar producto' : 'Nuevo producto', source, fields, 'Guardar producto', data => {
      const command = { kind: 'save-product', ...data, portions: portions.collect().map(row => ({ id: row.id, name: row.name, amountMilli: row.amountMilli * 1 })) };
      for (const row of command.portions) {
        if (!Number.isFinite(row.amountMilli) || row.amountMilli <= 0) throw new Error('Ingresá una cantidad mayor a cero para cada porción.');
      }
      if (item) command.id = item.id;
      if (data.categoryId === 'new') delete command.categoryId;
      else delete command.categoryName;
      command.color = data.color ?? '';
      if (!['units', 'servings'].includes(data.unit)) delete command.unitGrams;
      if (prefill?.coto && !item) {
        command.coto = prefill.coto;
        command.priceSource = 'coto';
      }
      return command;
    }, 'Producto guardado.', current => {
      function update() {
        const fresh = current.elements.categoryId.value === 'new';
        categoryNameField.hidden = !fresh;
        current.elements.categoryName.disabled = !fresh;
      }
      function updateBasis() {
        const unit = current.elements.unit.value;
        const metric = ['g', 'kg', 'ml', 'l'].includes(unit);
        const bridged = !metric && readNumber(current.elements.unitGrams.value) > 0;
        const select = current.elements.nutritionBasis;
        const previous = select.value;
        const per100 = unit === 'ml' || unit === 'l' ? 'Por 100 ml' : 'Por 100 g';
        select.replaceChildren(...(metric || bridged ? [new Option(per100, 'per100'), new Option('Por 1 ' + unitLabel[unit], 'unit')]
          : [new Option('Por 1 ' + unitLabel[unit], 'unit')]));
        select.value = (metric || bridged) && previous === 'per100' ? 'per100' : (metric || bridged) && !item && !nutrition ? 'per100' : select.options[select.options.length - 1].value;
        if ((metric || bridged) && previous === 'per100') select.value = 'per100';
      }
      function preview() {
        const unit = current.elements.unit.value;
        unitGrams.hidden = !['units', 'servings'].includes(unit);
        subPack.firstChild.textContent = 'Cada sub-paquete trae (' + units[unit][1] + ', opcional)';
        portions.setUnit(unit);
        const qty = readNumber(current.elements.packQty.value);
        const price = readNumber(current.elements.packPrice.value);
        const grams = readNumber(current.elements.unitGrams.value);
        const sub = readNumber(current.elements.subPackQty.value);
        const parts = [];
        if (qty > 0 && price > 0) {
          parts.push('Precio unitario: ' + money(Math.round(price * 100 / qty)) + ' por ' + unitLabel[unit]);
          const base = normalizedPrice({ unit, packQtyMilli: qty * 1000, packPriceArsMinor: price * 100, unitGramsMilli: grams > 0 ? grams * 1000 : null });
          if (base.perKgMinor) parts.push(money(Math.round(base.perKgMinor)) + ' por kg');
          else if (base.label !== unitLabel[unit]) parts.push(money(Math.round(base.minor)) + ' por ' + base.label);
        }
        if (qty > 0 && sub > 0 && sub <= qty) parts.push('Trae ' + quantityFormat.format(qty / sub) + ' sub-paquetes');
        if (qty > 0 && grams > 0 && ['units', 'servings'].includes(unit)) parts.push('Peso total ≈ ' + quantityFormat.format(qty * grams / 1000) + ' kg');
        unitPreview.textContent = parts.join(' · ');
        unitPreview.hidden = !parts.length;
      }
      current.elements.categoryId.addEventListener('change', update);
      update();
      updateBasis();
      preview();
      current.addEventListener('input', event => {
        if (['packQty', 'packPrice', 'unitGrams', 'subPackQty'].includes(event.target.name)) preview();
        if (event.target.name === 'unitGrams') updateBasis();
      });
      let previousUnit = current.elements.unit.value;
      const metric = { g: ['mass', 1], kg: ['mass', 1000], ml: ['volume', 1], l: ['volume', 1000] };
      current.elements.unit.addEventListener('change', () => {
        const selected = current.elements.unit.value;
        const from = metric[previousUnit];
        const to = metric[selected];
        previousUnit = selected;
        if (from && to && from[0] === to[0]) {
          for (const input of [current.elements.packQty, current.elements.subPackQty]) {
            const raw = input.value.trim();
            if (!raw || !/^\d+(?:[.,]\d+)?$/.test(raw)) continue;
            const converted = Number(raw.replace(',', '.')) * from[1] / to[1];
            if (Number.isFinite(converted)) input.value = String(converted).replace('.', ',');
          }
        }
        updateBasis();
        preview();
      });
    });
  }

  function readNumber(raw) {
    const text = String(raw ?? '').trim();
    if (!text) return NaN;
    const normalized = /,/.test(text) ? text.replace(/\./g, '').replace(',', '.') : /^\d{1,3}(\.\d{3})+$/.test(text) ? text.replace(/\./g, '') : text;
    const value = Number(normalized);
    return Number.isFinite(value) ? value : NaN;
  }

  // Precio normalizado: $/kg, $/litro o $/unidad (con el puente unidades ↔ gramos cuando hay peso por unidad).
  function normalizedPrice(product) {
    const qty = product.packQtyMilli / 1000;
    const dims = { g: ['kg', 1 / 1000], kg: ['kg', 1], ml: ['litro', 1 / 1000], l: ['litro', 1], units: ['unidad', 1], servings: ['porción', 1] };
    const [label, factor] = dims[product.unit];
    const result = { label, minor: product.packPriceArsMinor / (qty * factor), perKgMinor: null };
    if (label === 'kg') result.perKgMinor = result.minor;
    else if (['units', 'servings'].includes(product.unit) && product.unitGramsMilli) {
      result.perKgMinor = product.packPriceArsMinor / (qty * product.unitGramsMilli / 1000 / 1000);
    }
    return result;
  }

  function cotoThumb(image) {
    const img = el('img', 'coto-thumb');
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    // Escritorio: miniatura servida desde la caché local. Web/PWA: directo desde Coto.
    img.src = window.indep.platform === 'web' ? image : 'indep-asset://coto/?u=' + encodeURIComponent(image);
    img.addEventListener('error', () => img.replaceWith(el('span', 'coto-thumb is-empty')), { once: true });
    return img;
  }

  function confirmArchive(product, source) {
    const restoring = product.archived;
    editor(restoring ? 'Restaurar producto' : 'Archivar producto', source, [
      el('p', 'pantry-form-hint', restoring
        ? product.name + ' vuelve al stock real y queda disponible para el simulador.'
        : product.name + ' se oculta del stock activo y del simulador. El historial y las cantidades reales se conservan.')
    ], restoring ? 'Restaurar' : 'Archivar', () => ({
      kind: 'archive-product', id: product.id, archived: !restoring
    }), restoring ? 'Producto restaurado.' : 'Producto archivado.');
  }

  function stockForm(product, source) {
    editor('Ajustar stock real', source, [
      el('p', 'pantry-form-hint', product.name + ' · Stock registrado ' + quantity(product.stockQtyMilli, product.unit)),
      decimalField('Cantidad real · ' + units[product.unit][1], 'quantity', scaled(product.stockQtyMilli, 1000)),
      field('Fecha', 'date', { value: model.date, type: 'date', max: model.date })
    ], 'Ajustar stock', data => ({ ...data, kind: 'adjust-stock', id: product.id }), 'Stock actualizado.');
  }

  function restockForm(product, source) {
    const restockRequestId = crypto.randomUUID();
    const record = checkbox('Registrar como gasto', 'recordExpense');
    const update = checkbox('Actualizar el precio del pack', 'updatePrice');
    const walletField = field('Billetera del gasto', 'walletId', { value: 'brubank',
      list: model.state.wallets.map(item => [item.id, item.name + ' · ' + item.currency]) });
    const expenseCategories = model.state.categories.filter(item => item.scope === 'expense' && !item.archived);
    const category = field('Categoría del gasto', 'categoryId', { list: expenseCategories.map(item => [item.id, item.name]) });
    const note = field('Nota del gasto (opcional)', 'note', { required: false, maxLength: 240 });
    const amount = decimalField('Total pagado', 'total', '', false);
    const hint = el('p', 'pantry-form-hint');
    hint.setAttribute('aria-live', 'polite');
    editor('Reponer ' + product.name, source, [
      el('p', 'pantry-form-hint', 'Cada pack trae ' + quantity(product.packQtyMilli, product.unit) + ' y cuesta ' + money(product.packPriceArsMinor) + '.'),
      field('Packs comprados', 'packCount', { value: product.restockPackCount || 1, type: 'number', min: 1 }),
      field('Fecha de compra', 'date', { value: model.date, type: 'date', max: model.date }),
      record, update, walletField, category, amount, note, hint
    ], 'Registrar reposición', data => ({
      ...data, kind: 'restock', id: product.id,
      recordExpense: data.recordExpense === 'on', updatePrice: data.updatePrice === 'on',
      requestId: restockRequestId
    }), 'Reposición registrada.', current => {
      function refresh() {
        const recording = current.elements.recordExpense.checked;
        const updating = current.elements.updatePrice.checked;
        const currency = recording ? account(current.elements.walletId.value)?.currency : 'ARS';
        for (const part of [walletField, category, note]) {
          part.hidden = !recording;
          part.querySelector('input, select').disabled = !recording;
        }
        amount.hidden = !recording && !updating;
        current.elements.total.disabled = amount.hidden;
        current.elements.total.required = currency === 'USD';
        amount.firstChild.textContent = 'Total pagado · ' + currency;
        const packs = Number(current.elements.packCount.value);
        const validPacks = Number.isSafeInteger(packs) && packs > 0;
        const estimate = validPacks ? 'Se suman ' + quantity(packs * product.packQtyMilli, product.unit) + ' al stock.' : 'Indicá cuántos packs compraste.';
        const suggestion = recording || updating
          ? (currency === 'USD' ? 'Ingresá el importe real en USD.' : 'Si dejás el monto vacío, se toma el precio vigente.')
          : '';
        hint.textContent = [estimate, suggestion].filter(Boolean).join(' ');
        current.elements.total.placeholder = currency === 'ARS' && validPacks ? scaled(packs * product.packPriceArsMinor, 100) : '0,00';
      }
      current.oninput = refresh;
      refresh();
    });
  }

  function makeTable(headers, rows, className = '') {
    const wrap = el('div', 'table-wrap pantry-table-wrap ' + className);
    const table = el('table');
    const head = table.createTHead().insertRow();
    for (const label of headers) {
      const th = el('th', '', label);
      th.scope = 'col';
      head.append(th);
    }
    const body = table.createTBody();
    rows.forEach(row => {
      const tr = body.insertRow();
      row.forEach(value => {
        const td = tr.insertCell();
        if (value instanceof Node) td.append(value);
        else td.textContent = value;
      });
    });
    wrap.append(table);
    return wrap;
  }

  const stateHints = {
    stock: 'Lo que tenés en casa. Tocá ••• para ajustar, editar o pasarlo a la lista.',
    reference: 'Sin stock, con precio y nutrición: sirven para probar en el Simulador.',
    list: '',
    archived: 'Ocultos del Simulador. Podés restaurarlos o eliminarlos para siempre.'
  };
  const selected = new Set();
  let pantryState = 'stock';
  let selecting = false;
  let pantrySearch = '';

  function stockBreakdown(product) {
    const stock = product.stockQtyMilli;
    if (!stock) return '';
    const sub = product.subPackQtyMilli;
    if (sub && stock >= sub) {
      const packs = Math.floor(stock / sub);
      const rest = stock - packs * sub;
      return packs + (packs === 1 ? ' paquete' : ' paquetes') + (rest ? ' + ' + quantity(rest, product.unit) : '');
    }
    if (stock >= product.packQtyMilli && product.packQtyMilli > 1000) {
      const packs = Math.floor(stock / product.packQtyMilli);
      const rest = stock - packs * product.packQtyMilli;
      return packs + (packs === 1 ? ' pack' : ' packs') + (rest ? ' + ' + quantity(rest, product.unit) : '');
    }
    return '';
  }

  function inSimulator(product) {
    const sim = model.pantry.simulation;
    const entries = sim.entries.filter(row => row.productId === product.id).length;
    const groups = sim.groups.filter(group => group.items.some(item => item.productId === product.id)).length;
    return { entries, groups, any: entries + groups > 0 };
  }

  function productMenu(product, x, y, returnFocus) {
    const items = [];
    if (product.archived) {
      items.push(menuItem('Restaurar', () => confirmArchive(product, returnFocus)));
    } else {
      items.push(menuItem('Ajustar stock', () => stockForm(product, returnFocus)), menuItem('Editar', () => productForm(product, returnFocus)));
      items.push(menuItem(product.onList ? 'Quitar de "Voy a comprar"' : 'Agregar a "Voy a comprar"', () =>
        runPantry({ kind: 'set-list', ids: [product.id], onList: !product.onList }, product.onList ? 'Quitado de la lista.' : 'Agregado a "Voy a comprar".')));
      items.push(menuItem('Precio de Coto', () => window.indepCoto?.open({ mode: 'link', product, opener: returnFocus })));
      items.push(menuItem('Archivar', () => confirmArchive(product, returnFocus)));
    }
    items.push(menuItem('Eliminar definitivamente', () => confirmDelete([product], returnFocus), { danger: true }));
    openMenu(items, x, y, returnFocus);
  }

  async function runPantry(command, success) {
    try {
      const next = await window.indep.applyPantry(command);
      window.indepUi.accept(next);
      if (success) window.indepUi.announce(success);
      return true;
    } catch (error) {
      window.indepUi.announce(failureMessage(error), true);
      return false;
    }
  }

  function confirmDelete(products, source) {
    const names = products.map(product => product.name);
    const used = products.filter(product => inSimulator(product).any);
    const parts = [el('p', 'pantry-form-hint', (products.length === 1 ? names[0] + ' se borra' : products.length + ' productos se borran') +
      ' para siempre: stock, historial de precios y consumos. Los gastos que ya registraste se conservan.')];
    if (products.length > 1) parts.push(el('p', 'pantry-delete-names', names.slice(0, 12).join(' · ') + (names.length > 12 ? ' y ' + (names.length - 12) + ' más' : '')));
    if (used.length) {
      const warning = el('p', 'pantry-delete-warning', 'Atención: ' + used.map(product => product.name).join(', ') +
        (used.length === 1 ? ' está' : ' están') + ' en el Simulador. Se quitan de la semana y de tus grupos.');
      warning.setAttribute('role', 'note');
      parts.push(warning);
    }
    editor(products.length === 1 ? 'Eliminar producto' : 'Eliminar ' + products.length + ' productos', source, parts, 'Eliminar definitivamente',
      () => ({ kind: 'delete-products', ids: products.map(product => product.id) }),
      products.length === 1 ? 'Producto eliminado.' : products.length + ' productos eliminados.', () => {
        submit.classList.add('is-danger');
        clearSelection();
      });
  }

  function groupAsVariants(products, source) {
    const suggestion = products.find(product => product.ingredient)?.ingredient ?? products[0].name.split(' ')[0];
    editor('Agrupar como variantes', source, [
      el('p', 'pantry-form-hint', 'Las marcas o presentaciones quedan juntas bajo un ingrediente, con el stock sumado y el comparador de precios.'),
      ingredientList(),
      (() => {
        const wrap = field('Ingrediente base', 'ingredient', { value: suggestion, maxLength: 60 });
        wrap.querySelector('input').setAttribute('list', 'pantry-ingredients');
        return wrap;
      })()
    ], 'Agrupar', data => ({ kind: 'set-ingredient', ids: products.map(product => product.id), ingredient: data.ingredient }),
    'Variantes agrupadas.', () => clearSelection());
  }

  function compareDialog(products, source) {
    const bases = products.map(product => ({ product, price: normalizedPrice(product) }));
    const perKg = bases.every(row => row.price.perKgMinor);
    const basis = perKg ? 'kg' : bases[0].price.label;
    const comparable = perKg || bases.every(row => row.price.label === basis);
    const value = row => perKg ? row.price.perKgMinor : row.price.minor;
    const best = comparable ? bases.reduce((min, row) => value(row) < value(min) ? row : min, bases[0]) : null;
    const table = el('ul', 'compare-list');
    const budget = decimalField('¿Cuánto rinde este monto? (ARS)', 'budget', '', false);
    const render = () => {
      const amount = readNumber(form.elements.budget?.value);
      table.replaceChildren(...bases.toSorted((a, b) => value(a) - value(b)).map(row => {
        const item = el('li', 'compare-row' + (row === best ? ' is-best' : ''));
        const name = el('div', 'compare-name');
        name.append(el('strong', '', row.product.name), el('small', 'pantry-meta', [row.product.brand, quantity(row.product.packQtyMilli, row.product.unit) + ' · ' + money(row.product.packPriceArsMinor)].filter(Boolean).join(' · ')));
        const price = el('div', 'compare-price');
        price.append(el('strong', '', money(Math.round(value(row))) + ' / ' + (perKg ? 'kg' : row.price.label)));
        if (row === best) price.append(el('span', 'compare-badge', 'Más conveniente'));
        else if (best) price.append(el('small', 'pantry-meta', '+' + Math.round((value(row) / value(best) - 1) * 100) + '% que la mejor'));
        if (amount > 0) {
          const qtyMilli = amount * 100 / row.product.packPriceArsMinor * row.product.packQtyMilli;
          const packs = Math.floor(amount * 100 / row.product.packPriceArsMinor);
          price.append(el('small', 'compare-yield', 'Con ' + money(amount * 100) + ': ' + quantity(Math.round(qtyMilli), row.product.unit) +
            ' (' + packs + (packs === 1 ? ' pack entero)' : ' packs enteros)')));
        }
        item.append(name, price);
        return item;
      }));
    };
    editor('Comparar ' + products[0].ingredientName, source, [
      el('p', 'pantry-form-hint', comparable ? 'Precio normalizado por ' + basis + '. La opción más conveniente queda resaltada.'
        : 'Estas variantes se miden distinto: cargá el peso por unidad para compararlas por kg.'),
      table, budget
    ], 'Listo', () => null, '', current => {
      current.oninput = render;
      render();
    });
  }

  function variantRow(product) {
    const row = el('li', 'variant-row');
    row.dataset.id = product.id;
    row.dataset.level = product.state === 'stock' || product.state === 'list' ? product.stockLevel ?? 'ok' : 'none';
    if (selected.has(product.id)) row.classList.add('is-selected');
    const check = el('input', 'variant-check');
    check.type = 'checkbox';
    check.checked = selected.has(product.id);
    check.setAttribute('aria-label', 'Seleccionar ' + product.name);
    check.addEventListener('change', () => toggleSelected(product.id, check.checked));
    const visual = product.coto?.image ? cotoThumb(product.coto.image) : window.indepPalette.paint(el('span', 'pantry-color-dot variant-dot'), product.color);
    const main = el('div', 'variant-main');
    const name = el('strong', 'variant-name', product.name);
    const meta = [product.brand, product.categoryName].filter(Boolean).join(' · ');
    main.append(name, el('small', 'pantry-meta', meta || 'Sin marca'));
    if (product.coto?.promo) main.append(el('span', 'variant-promo', 'Promo Coto: ' + product.coto.promo.split(' · ')[0]));
    if (product.muted) main.append(el('span', 'variant-flag', 'Silenciado en el Simulador'));

    const stock = el('div', 'variant-stock pantry-stock-cell');
    stock.dataset.level = product.stockLevel ?? 'ok';
    stock.append(el('strong', '', quantity(product.stockQtyMilli, product.unit)));
    const breakdown = stockBreakdown(product);
    if (breakdown) stock.append(el('small', 'pantry-meta', breakdown));
    if (!product.archived) {
      const days = product.autonomyDays;
      stock.append(el('small', 'pantry-meta', days === null ? 'Sin consumo asignado' : days > 0 && days < 1 ? 'Rinde menos de 1 día'
        : 'Rinde ' + dayFormat.format(Math.floor(days * 10) / 10) + (days === 1 ? ' día' : ' días')));
      if (product.stockLevel && product.stockLevel !== 'ok' && product.state === 'stock') {
        stock.append(el('span', 'pantry-stock-state', product.stockLevel === 'critical' ? 'Crítico' : 'Bajo'));
      }
    }
    const price = el('div', 'variant-price');
    const normalized = normalizedPrice(product);
    price.append(el('strong', '', money(product.packPriceArsMinor)), el('small', 'pantry-meta', quantity(product.packQtyMilli, product.unit) + ' por pack'),
      el('small', 'pantry-meta', money(Math.round(normalized.perKgMinor ?? normalized.minor)) + ' / ' + (normalized.perKgMinor ? 'kg' : normalized.label)));

    const actions = el('div', 'variant-actions');
    if (product.archived) {
      actions.append(button('Editar', event => productForm(product, event.currentTarget)), button('Restaurar', event => confirmArchive(product, event.currentTarget)));
    } else {
      actions.append(button('Editar', event => productForm(product, event.currentTarget)));
      actions.append(button('Reponer', event => restockForm(product, event.currentTarget)));
      const quickQty = product.quickConsumptionQtyMilli;
      if (quickQty) {
        const quick = button('−' + quantity(quickQty, product.unit), event => consumeNow(product, event.currentTarget), 'button pantry-consume');
        quick.disabled = pendingConsumption.has(product.id);
        quick.dataset.consumeProduct = product.id;
        quick.setAttribute('aria-label', 'Descontar ' + quantity(quickQty, product.unit) + ' de ' + product.name);
        actions.append(quick);
      }
    }
    const more = el('button', 'icon-button variant-more');
    more.type = 'button';
    more.setAttribute('aria-label', 'Más acciones para ' + product.name);
    more.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12h.01M12 12h.01M18 12h.01"/></svg>';
    more.addEventListener('click', event => {
      event.stopPropagation();
      const box = more.getBoundingClientRect();
      productMenu(product, box.left - 180, box.bottom + 4, more);
    });
    actions.append(more);
    row.append(check, visual, main, stock, price, actions);
    row.addEventListener('click', event => {
      if (event.target.closest('button, input, a, select')) return;
      if (selecting || event.ctrlKey || event.metaKey || event.shiftKey) {
        event.preventDefault();
        toggleSelected(product.id, !selected.has(product.id));
      }
    });
    longPress(row, () => toggleSelected(product.id, true), 'button, input');
    row.addEventListener('contextmenu', event => {
      if (event.target.closest('input')) return;
      event.preventDefault();
      productMenu(product, event.clientX, event.clientY, more);
    });
    return row;
  }

  function toggleSelected(id, on) {
    if (on) selected.add(id);
    else selected.delete(id);
    selecting = selected.size > 0 || selecting;
    renderPantryRows();
  }

  function clearSelection() {
    selected.clear();
    selecting = false;
    renderPantryRows();
  }

  function renderSelectionBar() {
    const bar = pantry.querySelector('#pantry-selection');
    const toggle = pantry.querySelector('#pantry-select-mode');
    toggle.setAttribute('aria-pressed', String(selecting));
    toggle.textContent = selecting ? 'Listo' : 'Seleccionar';
    pantry.classList.toggle('is-selecting', selecting);
    const products = model.pantry.products.filter(product => selected.has(product.id));
    bar.hidden = !selecting;
    if (!selecting) return;
    const count = el('strong', 'pantry-selection-count', products.length ? products.length + (products.length === 1 ? ' seleccionado' : ' seleccionados') : 'Tocá productos para elegirlos');
    const actions = [];
    if (products.length) {
      const onList = products.every(product => product.onList);
      actions.push(button(onList ? 'Quitar de la lista' : 'Voy a comprar', () =>
        runPantry({ kind: 'set-list', ids: products.map(product => product.id), onList: !onList }, onList ? 'Quitados de la lista.' : 'Agregados a "Voy a comprar".').then(clearSelection)));
      if (products.length > 1) actions.push(button('Agrupar como variantes', event => groupAsVariants(products, event.currentTarget)));
      const archived = products.every(product => product.archived);
      actions.push(button(archived ? 'Restaurar' : 'Archivar', async () => {
        for (const product of products) await window.indep.applyPantry({ kind: 'archive-product', id: product.id, archived: !archived }).catch(() => {});
        window.indepUi.accept(await window.indep.state());
        window.indepUi.announce(archived ? 'Productos restaurados.' : 'Productos archivados.');
        clearSelection();
      }));
      actions.push(button('Eliminar definitivamente', event => confirmDelete(products, event.currentTarget), 'button is-danger'));
    }
    actions.push(button('Cancelar', clearSelection, 'bare'));
    bar.replaceChildren(count, ...actions);
  }

  function renderPantryRows() {
    const list = pantry.querySelector('#pantry-stock');
    const shopping = pantry.querySelector('#pantry-shopping');
    const isList = pantryState === 'list';
    shopping.hidden = !isList;
    pantry.querySelector('#pantry-state-hint').textContent = stateHints[pantryState];
    pantry.querySelector('#pantry-state-hint').hidden = !stateHints[pantryState];
    if (isList) window.shoppingUi?.render(model, shopping);
    const category = pantry.querySelector('#pantry-category-filter').value;
    const query = pantrySearch.trim().toLocaleLowerCase('es-AR');
    const matches = product => (!category || product.categoryId === category) &&
      (!query || [product.name, product.brand, product.ingredientName].some(text => text?.toLocaleLowerCase('es-AR').includes(query)));
    const rows = model.pantry.products.filter(product => product.state === pantryState && matches(product));
    const byIngredient = new Map();
    for (const product of rows) {
      const key = product.ingredientName.toLocaleLowerCase('es-AR');
      if (!byIngredient.has(key)) byIngredient.set(key, []);
      byIngredient.get(key).push(product);
    }
    const all = model.pantry.products.filter(product => !product.archived);
    const cards = [...byIngredient.values()].sort((a, b) => a[0].ingredientName.localeCompare(b[0].ingredientName, 'es-AR')).map(variants => {
      const name = variants[0].ingredientName;
      const family = all.filter(product => product.ingredientName.toLocaleLowerCase('es-AR') === name.toLocaleLowerCase('es-AR'));
      const card = el('article', 'ingredient-card');
      const head = el('header', 'ingredient-head');
      const title = el('div', 'ingredient-title');
      title.append(el('h3', '', name));
      if (family.length > 1) title.append(el('span', 'ingredient-count', family.length + ' variantes'));
      const dims = new Set(family.map(product => ({ g: 'mass', kg: 'mass', ml: 'volume', l: 'volume' })[product.unit] ?? product.unit));
      if (family.length > 1 && dims.size === 1) {
        const unit = family[0].unit;
        const factor = { g: 1, kg: 1000, ml: 1, l: 1000 }[unit] ?? 1;
        const totalSmall = family.reduce((sum, product) => sum + product.stockQtyMilli * ({ g: 1, kg: 1000, ml: 1, l: 1000 }[product.unit] ?? 1), 0);
        const totalUnit = ['g', 'kg'].includes(unit) ? (totalSmall >= 1000000 ? 'kg' : 'g') : ['ml', 'l'].includes(unit) ? (totalSmall >= 1000000 ? 'l' : 'ml') : unit;
        const shown = totalSmall / ({ g: 1, kg: 1000, ml: 1, l: 1000 }[totalUnit] ?? 1);
        void factor;
        title.append(el('span', 'ingredient-total', 'Total en casa: ' + quantity(Math.round(shown), totalUnit)));
      }
      head.append(title);
      if (family.length > 1) head.append(button('Comparar', event => compareDialog(family, event.currentTarget), 'button ingredient-compare'));
      const listNode = el('ul', 'variant-list');
      listNode.append(...variants.sort((a, b) => a.name.localeCompare(b.name, 'es-AR')).map(variantRow));
      card.append(head, listNode);
      return card;
    });
    const empty = {
      stock: 'No hay productos con stock. Cargá uno nuevo o buscá en Coto.',
      reference: 'No hay productos para probar. Los productos sin stock aparecen acá.',
      list: '', archived: 'No hay productos archivados.'
    };
    list.hidden = isList && !cards.length;
    list.replaceChildren(...(cards.length ? cards : isList ? [] : [el('p', 'empty', query || category ? 'No hay productos con ese filtro.' : empty[pantryState])]));
    if (isList && cards.length) list.prepend(el('h2', 'pantry-list-title', 'Marcados para comprar'));
    renderSelectionBar();
  }

  function showPantryState(state, focus = false) {
    pantryState = state;
    for (const tab of pantry.querySelectorAll('[data-state]')) {
      const on = tab.dataset.state === state;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      if (on && focus) tab.focus();
    }
    pantry.querySelector('#pantry-stock').setAttribute('aria-labelledby', 'pantry-tab-' + state);
    renderPantryRows();
  }

  async function consumeNow(product, control) {
    if (pendingConsumption.has(product.id)) return;
    pendingConsumption.add(product.id);
    control.disabled = true;
    try {
      const next = await window.indep.applyPantry({ kind: 'consume-stock', id: product.id });
      pendingConsumption.delete(product.id);
      window.indepUi.accept(next);
      window.indepUi.announce('Consumo descontado de ' + product.name + '.');
      pantry.querySelector('[data-consume-product="' + CSS.escape(product.id) + '"]')?.focus();
    } catch (error) {
      pendingConsumption.delete(product.id);
      control.disabled = false;
      window.indepUi.announce(failureMessage(error), true);
    }
  }

  function renderPantry() {
    const { products: items, dashboard, counts } = model.pantry;
    pantry.querySelector('#pantry-value').textContent = money(dashboard.stockValueArsMinor);
    const lowCount = pantry.querySelector('#pantry-low-count');
    lowCount.textContent = dashboard.lowStockCount;
    lowCount.dataset.attention = String(dashboard.lowStockCount > 0);
    pantry.querySelector('#pantry-restock-value').textContent = money(dashboard.restockArsMinor);
    for (const badge of pantry.querySelectorAll('[data-count]')) {
      const key = badge.dataset.count;
      badge.textContent = key === 'list' ? String(counts.list + (model.shopping?.itemCount ? 0 : 0)) : String(counts[key]);
    }
    const category = pantry.querySelector('#pantry-category-filter');
    const previous = category.value;
    const usedCategories = new Map(items.map(product => [product.categoryId, categoryName(product.categoryId)]));
    const sorted = [...usedCategories].sort(([, a], [, b]) => a.localeCompare(b, 'es-AR'));
    category.replaceChildren(new Option('Todas', ''), ...sorted.map(([id, name]) => new Option(name, id)));
    category.value = usedCategories.has(previous) ? previous : '';
    for (const id of [...selected]) if (!items.some(product => product.id === id)) selected.delete(id);
    renderPantryRows();
  }

  function slotForm(slot, source) {
    editor(slot ? 'Editar franja' : 'Nueva franja', source, [
      field('Nombre', 'name', { value: slot?.name ?? '', maxLength: 80 }),
      field('Horario', 'time', { value: slot?.time ?? '12:00', type: 'time' })
    ], 'Guardar franja', data => ({ ...data, kind: 'save-slot', ...(slot ? { id: slot.id } : {}) }), 'Franja guardada.');
  }

  function confirmDeleteSlot(slot, source) {
    editor('Eliminar franja', source, [
      el('p', 'pantry-form-hint', 'Se elimina ' + slot.name + ' (' + slot.time + ') y su consumo de los siete días del borrador.')
    ], 'Eliminar franja', () => ({ kind: 'delete-slot', id: slot.id }), 'Franja eliminada.');
  }

  // —— Simulador: selección, portapapeles interno, menú contextual y herramientas rápidas ——
  const simStepMilli = { units: 1000, servings: 1000, g: 10000, ml: 10000, kg: 100, l: 100 };
  let selectedEntry = null;
  let activeCell = null;
  let clipboard = null;
  let lastDeleted = null;
  let simBusy = false;

  const menu = el('div', 'sim-menu');
  menu.id = 'sim-menu';
  menu.popover = 'auto';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Acciones del simulador');
  document.body.append(menu);
  let menuReturn = null;

  function entryById(id) {
    return model.pantry.simulation.entries.find(entry => entry.id === id) ?? null;
  }

  function productById(id) {
    return model.pantry.products.find(product => product.id === id);
  }

  function slotById(id) {
    return model.pantry.simulation.slots.find(slot => slot.id === id);
  }

  function nutritionText(product, qtyMilli) {
    const info = product?.nutrition;
    if (!info) return '';
    const factor = info.basis === 'per100' ? qtyMilli / 1000 * ({ kg: 1000, l: 1000 }[product.unit] ?? 1) / 100 : qtyMilli / 1000;
    const part = (value, suffix) => value === null ? null : quantityFormat.format(Math.round(value / 10 * factor * 10) / 10) + suffix;
    return [part(info.kcal10, ' kcal'), part(info.protein10, ' g prot.'), part(info.carbs10, ' g carb.'), part(info.fat10, ' g grasas')]
      .filter(Boolean).join(' · ');
  }

  async function runSimulation(command, success) {
    if (simBusy) return false;
    simBusy = true;
    try {
      const next = await window.indep.applyPantry(command);
      window.indepUi.accept(next);
      if (success) window.indepUi.announce(success);
      return true;
    } catch (error) {
      window.indepUi.announce(failureMessage(error), true);
      return false;
    } finally {
      simBusy = false;
    }
  }

  function consumptionForm(slot, weekday, item, source) {
    const choices = model.pantry.products.filter(product => !product.archived);
    const initial = item?.productId ?? choices[0]?.id;
    const productField = field('Producto', 'productId', { value: initial,
      list: choices.map(product => [product.id, product.name + ' · ' + units[product.unit][1]]) });
    const qty = decimalField('Cantidad', 'quantity', scaled(item?.qtyMilli, 1000));
    const dayField = field('Día', 'weekday', { value: String(weekday), list: weekdays.map((name, index) => [String(index + 1), name]) });
    const slots = model.pantry.simulation.slots.toSorted((a, b) => a.time.localeCompare(b.time));
    const slotField = field('Franja', 'slotId', { value: slot.id, list: slots.map(row => [row.id, row.name + ' · ' + row.time]) });
    const placement = el('div', 'simulator-placement');
    placement.append(dayField, slotField);
    const nutrition = el('p', 'pantry-form-hint simulator-nutrition-hint');
    nutrition.setAttribute('aria-live', 'polite');
    const portionChips = el('div', 'portion-chips');
    portionChips.setAttribute('role', 'group');
    portionChips.setAttribute('aria-label', 'Porciones rápidas');
    const fields = [productField, qty, portionChips, placement];
    if (item) {
      const active = checkbox('Incluir en la simulación', 'active');
      active.querySelector('input').checked = item.active !== false;
      fields.push(active);
    } else {
      const repeat = checkbox('Aplicar a los siete días', 'repeatDaily');
      repeat.classList.add('simulator-repeat');
      fields.push(repeat);
    }
    fields.push(nutrition, el('p', 'pantry-form-hint', item ? 'Con cantidad cero se quita el consumo. Si ya existe el mismo producto en ese día y franja, las cantidades se suman.'
      : 'Si ese producto ya está en el día y la franja, la cantidad se suma.'));
    editor(item ? 'Editar consumo' : weekdays[weekday - 1] + ' · ' + slot.name + ' ' + slot.time, source, fields,
      item ? 'Guardar cambios' : 'Agregar consumo', data => {
        if (item) {
          return { kind: 'update-consumption', id: item.id, productId: data.productId, quantity: data.quantity,
            weekday: Number(data.weekday), slotId: data.slotId, active: data.active === 'on' };
        }
        if (data.repeatDaily === 'on') {
          return { kind: 'set-consumption', productId: data.productId, quantity: data.quantity, slotId: data.slotId,
            weekday: Number(data.weekday), repeatDaily: true };
        }
        return { kind: 'add-consumption', productId: data.productId, quantity: data.quantity, slotId: data.slotId, weekday: Number(data.weekday) };
      }, item ? 'Consumo actualizado.' : 'Consumo agregado.', current => {
        let lastProduct = null;
        function update() {
          const selected = choices.find(product => product.id === current.elements.productId.value);
          if (!selected) return;
          qty.firstChild.textContent = 'Cantidad · ' + units[selected.unit][1];
          if (lastProduct !== selected.id) {
            lastProduct = selected.id;
            portionChips.replaceChildren(...(selected.portions ?? []).map(portion => {
              const amount = portion.amountMilli / smallFactor[selected.unit];
              const chip = button(portion.name + ' · ' + quantityFormat.format(portion.amountMilli / 1000) + ' ' + smallUnit[selected.unit], () => {
                const current = readNumber(form.elements.quantity.value);
                const next = (Number.isFinite(current) ? current : 0) + amount / 1000;
                form.elements.quantity.value = entryFormat.format(Math.round(next * 1000) / 1000);
                form.elements.quantity.dispatchEvent(new Event('input', { bubbles: true }));
              }, 'portion-chip');
              chip.setAttribute('aria-label', 'Sumar ' + portion.name);
              return chip;
            }));
            portionChips.hidden = !portionChips.children.length;
          }
          const raw = current.elements.quantity.value.trim();
          const amount = raw ? Number(raw.replace(/\./g, '').replace(',', '.')) : NaN;
          const text = Number.isFinite(amount) && amount > 0 ? nutritionText(selected, amount * 1000) : '';
          nutrition.textContent = selected.nutrition ? (text ? 'Aporte estimado · ' + text : 'Ingresá la cantidad para ver el aporte nutricional.') : '';
          nutrition.hidden = !selected.nutrition;
        }
        current.oninput = update;
        update();
      });
  }

  function selectEntry(id, { focus = false } = {}) {
    selectedEntry = id;
    const entry = id && entryById(id);
    if (entry) activeCell = { slotId: entry.slotId, weekday: entry.weekday };
    for (const node of simulator.querySelectorAll('.sim-item')) {
      const selected = node.dataset.entry === id;
      node.classList.toggle('is-selected', selected);
      node.querySelector('.sim-main').setAttribute('aria-pressed', String(selected));
    }
    for (const cell of simulator.querySelectorAll('.simulator-cell')) {
      cell.classList.toggle('is-active', Boolean(activeCell) && cell.dataset.slot === activeCell.slotId && Number(cell.dataset.weekday) === activeCell.weekday);
    }
    if (focus && id) simulator.querySelector('.sim-item[data-entry="' + CSS.escape(id) + '"] .sim-main')?.focus();
  }

  function setActiveCell(slotId, weekday) {
    activeCell = { slotId, weekday };
    selectEntry(null);
  }

  function copyEntry(entry, mode) {
    const product = productById(entry.productId);
    clipboard = { mode, sourceId: entry.id, productId: entry.productId, qtyMilli: entry.qtyMilli, active: entry.active !== false };
    for (const node of simulator.querySelectorAll('.sim-item')) node.classList.toggle('is-cut', mode === 'cut' && node.dataset.entry === entry.id);
    window.indepUi.announce((mode === 'cut' ? 'Cortado ' : 'Copiado ') + product.name + '. Elegí un día y pegá con Ctrl+V.');
  }

  async function pasteInto(slotId, weekday) {
    if (!clipboard) return;
    const product = productById(clipboard.productId);
    const slot = slotById(slotId);
    if (!product || product.archived || !slot) {
      window.indepUi.announce('El producto copiado ya no está disponible.', true);
      return;
    }
    const where = weekdays[weekday - 1] + ' · ' + slot.name;
    if (clipboard.mode === 'cut' && entryById(clipboard.sourceId)) {
      const done = await runSimulation({ kind: 'update-consumption', id: clipboard.sourceId, productId: clipboard.productId,
        qtyMilli: clipboard.qtyMilli, slotId, weekday, active: clipboard.active }, product.name + ' movido a ' + where + '.');
      if (done) clipboard = null;
    } else {
      await runSimulation({ kind: 'add-consumption', productId: clipboard.productId, qtyMilli: clipboard.qtyMilli, slotId, weekday,
        active: clipboard.active }, product.name + ' pegado en ' + where + '.');
    }
  }

  async function duplicateEntry(entry) {
    const product = productById(entry.productId);
    const slots = model.pantry.simulation.slots.toSorted((a, b) => a.time.localeCompare(b.time));
    const start = slots.findIndex(slot => slot.id === entry.slotId);
    const ordered = [...slots.slice(start + 1), ...slots.slice(0, start)];
    const free = ordered.find(slot => !model.pantry.simulation.entries.some(row =>
      row.weekday === entry.weekday && row.slotId === slot.id && row.productId === entry.productId));
    if (!free) {
      window.indepUi.announce('No queda otra franja libre ese día para duplicar ' + product.name + '.', true);
      return;
    }
    await runSimulation({ kind: 'add-consumption', productId: entry.productId, qtyMilli: entry.qtyMilli, slotId: free.id,
      weekday: entry.weekday, active: entry.active !== false }, product.name + ' duplicado en ' + free.name + '.');
  }

  async function toggleEntry(entry) {
    const product = productById(entry.productId);
    const active = entry.active === false;
    await runSimulation({ kind: 'toggle-consumption', id: entry.id, active },
      product.name + (active ? ' vuelve a la simulación.' : ' apagado: no cuenta en la proyección.'));
  }

  async function deleteEntry(entry) {
    const product = productById(entry.productId);
    lastDeleted = { productId: entry.productId, qtyMilli: entry.qtyMilli, slotId: entry.slotId, weekday: entry.weekday, active: entry.active !== false };
    const done = await runSimulation({ kind: 'delete-consumption', id: entry.id }, product.name + ' eliminado. Ctrl+Z para deshacer.');
    if (done && selectedEntry === entry.id) selectedEntry = null;
  }

  async function undoDelete() {
    if (!lastDeleted) return;
    const restore = lastDeleted;
    lastDeleted = null;
    await runSimulation({ kind: 'add-consumption', ...restore }, 'Consumo restaurado.');
  }

  async function stepDown(entry) {
    const product = productById(entry.productId);
    const step = simStepMilli[product.unit];
    const next = Math.max(0, entry.qtyMilli - step);
    if (next === 0) {
      await deleteEntry(entry);
      return;
    }
    await runSimulation({ kind: 'update-consumption', id: entry.id, qtyMilli: next }, product.name + ': ' + quantity(next, product.unit));
  }

  function menuItem(label, action, { shortcut, disabled = false, danger = false } = {}) {
    const item = el('button', 'sim-menu-item' + (danger ? ' is-danger' : ''));
    item.type = 'button';
    item.setAttribute('role', 'menuitem');
    item.append(el('span', '', label));
    if (shortcut) item.append(el('kbd', '', shortcut));
    if (disabled) item.setAttribute('aria-disabled', 'true');
    item.addEventListener('click', () => {
      if (disabled) return;
      menu.hidePopover();
      action();
    });
    return item;
  }

  function openMenu(items, x, y, returnFocus) {
    menu.replaceChildren(...items);
    menuReturn = returnFocus;
    menu.style.left = '0px';
    menu.style.top = '0px';
    if (!menu.matches(':popover-open')) menu.showPopover();
    const box = menu.getBoundingClientRect();
    menu.style.left = Math.round(Math.min(x, window.innerWidth - box.width - 8)) + 'px';
    menu.style.top = Math.round(Math.min(y, window.innerHeight - box.height - 8)) + 'px';
    menu.querySelector('[role="menuitem"]:not([aria-disabled="true"])')?.focus();
  }

  function entryMenu(entry, x, y, returnFocus) {
    const off = entry.active === false;
    const slot = slotById(entry.slotId);
    openMenu([
      menuItem('Editar', () => consumptionForm(slot, entry.weekday, entry, returnFocus), { shortcut: 'Enter' }),
      menuItem('Copiar', () => copyEntry(entry, 'copy'), { shortcut: 'Ctrl+C' }),
      menuItem('Cortar', () => copyEntry(entry, 'cut'), { shortcut: 'Ctrl+X' }),
      menuItem('Duplicar en este día', () => duplicateEntry(entry)),
      menuItem(off ? 'Encender en simulación' : 'Apagar en simulación', () => toggleEntry(entry)),
      menuItem('Eliminar', () => deleteEntry(entry), { shortcut: 'Supr', danger: true })
    ], x, y, returnFocus);
  }

  function cellMenu(slotId, weekday, x, y, returnFocus) {
    const product = clipboard && productById(clipboard.productId);
    const hasItems = model.pantry.simulation.entries.some(row => row.slotId === slotId && row.weekday === weekday && row.active !== false);
    openMenu([
      menuItem(product ? 'Pegar ' + product.name : 'Pegar', () => pasteInto(slotId, weekday), { shortcut: 'Ctrl+V', disabled: !clipboard }),
      menuItem('+ Agregar producto aquí', () => consumptionForm(slotById(slotId), weekday, null, returnFocus)),
      menuItem('+ Agregar grupo aquí', () => window.indepGroups?.place(slotId, weekday, returnFocus), { disabled: !model.pantry.simulation.groups.length }),
      menuItem('Guardar como grupo', () => window.indepGroups?.fromCell(slotId, weekday, returnFocus), { disabled: !hasItems })
    ], x, y, returnFocus);
  }

  menu.addEventListener('keydown', event => {
    const items = [...menu.querySelectorAll('[role="menuitem"]:not([aria-disabled="true"])')];
    const index = items.indexOf(document.activeElement);
    const next = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: items.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    items[(next + items.length) % items.length]?.focus();
  });
  menu.addEventListener('toggle', event => {
    if (event.newState === 'closed' && menuReturn?.isConnected && menu.contains(document.activeElement) === false && document.activeElement === document.body) {
      menuReturn.focus();
    }
  });
  window.addEventListener('blur', () => { if (menu.matches(':popover-open')) menu.hidePopover(); });
  simulator.addEventListener('scroll', () => { if (menu.matches(':popover-open')) menu.hidePopover(); }, true);

  // Mantener presionado en pantalla táctil abre el mismo menú que el clic derecho.
  function longPress(element, open, ignore = null) {
    let timer = null;
    const cancel = () => {
      window.clearTimeout(timer);
      timer = null;
    };
    element.addEventListener('pointerdown', event => {
      if (event.pointerType !== 'touch' || (ignore && event.target.closest(ignore))) return;
      cancel();
      timer = window.setTimeout(() => {
        timer = null;
        navigator.vibrate?.(12);
        open(event.clientX, event.clientY);
      }, 550);
    });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave', 'pointermove']) {
      element.addEventListener(type, event => { if (type !== 'pointermove' || Math.abs(event.movementX) + Math.abs(event.movementY) > 6) cancel(); });
    }
  }

  function simItem(item, product, slot, day) {
    const off = item.active === false;
    const node = el('div', 'sim-item');
    node.dataset.entry = item.id;
    if (off) node.classList.add('is-off');
    if (clipboard?.mode === 'cut' && clipboard.sourceId === item.id) node.classList.add('is-cut');
    if (!off) window.indepPalette.paint(node, product.color);
    const main = el('button', 'simulator-entry sim-main');
    main.type = 'button';
    main.setAttribute('aria-pressed', 'false');
    main.setAttribute('aria-label', product.name + ', ' + quantity(item.qtyMilli, product.unit) + ', ' + day + ' ' + slot.time +
      (off ? ', apagado' : '') + '. Enter para editar, menú contextual para más acciones.');
    main.append(el('span', 'sim-name', product.name), el('small', 'pantry-meta', quantity(item.qtyMilli, product.unit)));
    const tools = el('span', 'sim-tools');
    const eye = el('button', 'sim-tool sim-eye');
    eye.type = 'button';
    eye.setAttribute('aria-pressed', String(off));
    eye.setAttribute('aria-label', (off ? 'Encender ' : 'Apagar ') + product.name + ' en la simulación');
    eye.title = off ? 'Encender' : 'Apagar';
    eye.innerHTML = off
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18M10.6 6.2A9.9 9.9 0 0 1 12 6c5 0 8.5 4.2 9.5 6-.4.8-1.3 2.1-2.6 3.3M6.5 7.6C4.6 8.9 3.1 10.8 2.5 12c1 1.8 4.5 6 9.5 6 1.6 0 3-.4 4.3-1"/></svg>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12c1-1.8 4.5-6 9.5-6s8.5 4.2 9.5 6c-1 1.8-4.5 6-9.5 6s-8.5-4.2-9.5-6z"/><circle cx="12" cy="12" r="2.6"/></svg>';
    eye.addEventListener('click', event => {
      event.stopPropagation();
      toggleEntry(item);
    });
    const minus = el('button', 'sim-tool sim-minus');
    minus.type = 'button';
    const step = simStepMilli[product.unit];
    minus.setAttribute('aria-label', item.qtyMilli > step ? 'Restar ' + quantity(step, product.unit) + ' de ' + product.name : 'Quitar ' + product.name);
    minus.title = item.qtyMilli > step ? '−' + quantity(step, product.unit) : 'Quitar';
    minus.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12h12"/></svg>';
    minus.addEventListener('click', event => {
      event.stopPropagation();
      stepDown(item);
    });
    const more = el('button', 'sim-tool sim-more');
    more.type = 'button';
    more.setAttribute('aria-label', 'Más acciones para ' + product.name);
    more.title = 'Más acciones';
    more.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12h.01M12 12h.01M18 12h.01"/></svg>';
    more.addEventListener('click', event => {
      event.stopPropagation();
      selectEntry(item.id);
      const box = more.getBoundingClientRect();
      entryMenu(item, box.left, box.bottom + 4, main);
    });
    tools.append(eye, minus, more);
    longPress(node, (x, y) => {
      selectEntry(item.id);
      entryMenu(item, x, y, main);
    });
    main.addEventListener('click', () => selectEntry(item.id));
    main.addEventListener('dblclick', () => consumptionForm(slot, item.weekday, item, main));
    main.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === 'F2') {
        event.preventDefault();
        selectEntry(item.id);
        consumptionForm(slot, item.weekday, item, main);
      }
    });
    node.addEventListener('contextmenu', event => {
      event.preventDefault();
      selectEntry(item.id);
      entryMenu(item, event.clientX, event.clientY, main);
    });
    node.append(main, tools);
    return node;
  }

  function renderCalendar(products, simulation) {
    const container = simulator.querySelector('#simulator-grid');
    const choices = products.filter(product => !product.archived);
    const keepFocus = container.contains(document.activeElement);
    if (!choices.length || !simulation.slots.length) {
      const message = el('div', 'empty simulator-blank', !choices.length
        ? 'Cargá un producto en Despensa para asignar consumos.' : 'Creá una franja para empezar a planificar la semana.');
      if (!choices.length) message.append(button('Ir a Despensa', () => document.querySelector('[data-view=pantry]')?.click(), 'bare'));
      if (!simulation.slots.length) {
        container.replaceChildren(message);
        return;
      }
      container.replaceChildren(message);
    } else {
      container.replaceChildren();
    }

    const productsById = new Map(choices.map(product => [product.id, product]));
    const cells = new Map();
    for (const item of simulation.entries) {
      if (!productsById.has(item.productId)) continue;
      const key = item.slotId + '|' + item.weekday;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(item);
    }
    const groupsById = new Map(simulation.groups.map(group => [group.id, group]));
    const placementsByCell = new Map();
    for (const placement of simulation.placements) {
      const key = placement.slotId + '|' + placement.weekday;
      if (!placementsByCell.has(key)) placementsByCell.set(key, []);
      placementsByCell.get(key).push(placement);
    }
    if (selectedEntry && !simulation.entries.some(entry => entry.id === selectedEntry)) selectedEntry = null;
    if (clipboard?.mode === 'cut' && !simulation.entries.some(entry => entry.id === clipboard.sourceId)) clipboard = null;
    const slotsByTime = simulation.slots.toSorted((a, b) => a.time.localeCompare(b.time));
    const table = makeTable(['Franja', ...weekdays], slotsByTime.map(slot => {
      const header = el('div', 'simulator-slot-cell');
      header.append(el('strong', '', slot.name), el('span', 'pantry-meta', slot.time));
      const more = el('button', 'icon-button slot-more');
      more.type = 'button';
      more.setAttribute('aria-label', 'Acciones de la franja ' + slot.name);
      more.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12h.01M12 12h.01M18 12h.01"/></svg>';
      more.addEventListener('click', () => {
        const box = more.getBoundingClientRect();
        openMenu([
          menuItem('Editar franja', () => slotForm(slot, more)),
          menuItem('Eliminar franja', () => confirmDeleteSlot(slot, more), { danger: true })
        ], box.left, box.bottom + 4, more);
      });
      header.append(more);
      return [header, ...weekdays.map((day, index) => {
        const weekday = index + 1;
        const cell = el('div', 'simulator-cell');
        cell.dataset.slot = slot.id;
        cell.dataset.weekday = String(weekday);
        const entries = (cells.get(slot.id + '|' + weekday) ?? [])
          .toSorted((a, b) => productsById.get(a.productId).name.localeCompare(productsById.get(b.productId).name, 'es-AR'));
        for (const placement of placementsByCell.get(slot.id + '|' + weekday) ?? []) {
          const group = groupsById.get(placement.groupId);
          if (group) cell.append(groupChip(placement, group, productsById, slot, day));
        }
        for (const item of entries) cell.append(simItem(item, productsById.get(item.productId), slot, day));
        const add = button('+ Agregar', event => {
          const box = event.currentTarget.getBoundingClientRect();
          setActiveCell(slot.id, weekday);
          cellMenu(slot.id, weekday, box.left, box.bottom + 4, event.currentTarget);
        }, 'bare simulator-cell-add');
        add.setAttribute('aria-label', 'Agregar consumo: ' + day + ', ' + slot.name + ' ' + slot.time);
        add.addEventListener('focus', () => setActiveCell(slot.id, weekday));
        cell.append(add);
        cell.addEventListener('click', event => {
          if (event.target === cell) setActiveCell(slot.id, weekday);
        });
        longPress(cell, (x, y) => {
          setActiveCell(slot.id, weekday);
          cellMenu(slot.id, weekday, x, y, add);
        }, '.sim-item');
        cell.addEventListener('contextmenu', event => {
          if (event.target.closest('.sim-item')) return;
          event.preventDefault();
          setActiveCell(slot.id, weekday);
          cellMenu(slot.id, weekday, event.clientX, event.clientY, add);
        });
        return cell;
      })];
    }), 'simulator-scroll');
    table.setAttribute('tabindex', '0');
    table.setAttribute('role', 'region');
    table.setAttribute('aria-label', 'Calendario semanal de consumo. Atajos: Ctrl+C, Ctrl+X, Ctrl+V, Supr y Ctrl+Z.');
    container.append(table);
    selectEntry(selectedEntry, { focus: keepFocus && Boolean(selectedEntry) });
  }

  simulator.addEventListener('keydown', event => {
    if (!event.target.closest('#simulator-grid') || event.target.matches('input, select, textarea')) return;
    const entry = selectedEntry && entryById(selectedEntry);
    const ctrl = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    const focusedItem = event.target.closest('.sim-item');
    if ((event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))) {
      event.preventDefault();
      const box = event.target.getBoundingClientRect();
      if (focusedItem) {
        const target = entryById(focusedItem.dataset.entry);
        selectEntry(target.id);
        entryMenu(target, box.left + 8, box.bottom + 4, focusedItem.querySelector('.sim-main'));
      } else {
        const cell = event.target.closest('.simulator-cell');
        if (cell) cellMenu(cell.dataset.slot, Number(cell.dataset.weekday), box.left + 8, box.bottom + 4, event.target);
      }
      return;
    }
    if (ctrl && key === 'c' && entry) {
      event.preventDefault();
      copyEntry(entry, 'copy');
    } else if (ctrl && key === 'x' && entry) {
      event.preventDefault();
      copyEntry(entry, 'cut');
    } else if (ctrl && key === 'v' && clipboard && activeCell) {
      event.preventDefault();
      pasteInto(activeCell.slotId, activeCell.weekday);
    } else if (ctrl && key === 'z' && lastDeleted) {
      event.preventDefault();
      undoDelete();
    } else if ((event.key === 'Delete' || event.key === 'Backspace') && entry && focusedItem) {
      event.preventDefault();
      deleteEntry(entry);
    } else if (event.key === 'Escape' && (selectedEntry || clipboard?.mode === 'cut')) {
      clipboard = clipboard?.mode === 'cut' ? null : clipboard;
      for (const node of simulator.querySelectorAll('.sim-item.is-cut')) node.classList.remove('is-cut');
      selectEntry(null);
    }
  });

  function projectionPeriod(label, summary) {
    const section = el('article', 'simulator-period');
    const meta = el('div', 'simulator-period-heading');
    meta.append(el('h3', '', label), el('span', 'pantry-meta', dateLabel(summary.startDate) + ' — ' + dateLabel(summary.endDate)));
    const totals = el('dl', 'simulator-totals');
    totals.append(
      el('dt', '', 'Costo de lo consumido'), el('dd', '', money(summary.costConsumedArsMinor)),
      el('dt', '', 'Compra de reposición'), el('dd', '', money(summary.replenishmentArsMinor))
    );
    section.append(meta, totals);
    return section;
  }

  function projectedConsumption(period, product) {
    const cell = el('div', 'pantry-quantity-cell');
    cell.append(el('strong', '', quantity(period.qtyMilli, product.unit)),
      el('small', 'pantry-meta', money(period.costConsumedArsMinor)));
    if (period.packsToBuy) {
      const packLabel = period.packsToBuy === 1 ? ' pack' : ' packs';
      cell.append(el('small', 'pantry-meta', 'Comprar ' + period.packsToBuy + packLabel + ' · ' + money(period.replenishmentArsMinor)));
    }
    return cell;
  }

  let projectionTab = 'money';
  const nutritionFormat = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
  const macroFormat = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 1 });
  const shortDay = new Intl.DateTimeFormat('es-AR', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' });

  function renderNutrition(nutrition) {
    const panel = simulator.querySelector('#simulator-nutrition');
    if (!nutrition?.tracked) {
      const empty = el('p', 'empty', 'Cargá la información nutricional de tus productos en Despensa (Editar producto) para ver la proyección.');
      panel.replaceChildren(empty);
      return;
    }
    const kcal = value => nutritionFormat.format(value) + ' kcal';
    const grams = value => macroFormat.format(value) + ' g';
    const totals = el('dl', 'simulator-nutrition-totals');
    const stat = (label, main, detail) => {
      const box = el('div');
      box.append(el('dt', '', label), el('dd', '', main));
      if (detail) box.append(el('small', 'pantry-meta', detail));
      return box;
    };
    totals.append(
      stat('Acumulado 7 días', kcal(nutrition.total.kcal),
        'P ' + grams(nutrition.total.protein) + ' · C ' + grams(nutrition.total.carbs) + ' · G ' + grams(nutrition.total.fat)),
      stat('Promedio diario', kcal(nutrition.average.kcal),
        'P ' + grams(nutrition.average.protein) + ' · C ' + grams(nutrition.average.carbs) + ' · G ' + grams(nutrition.average.fat))
    );
    const rows = nutrition.days.map(day => [
      shortDay.format(new Date(day.date + 'T00:00:00Z')).replace(',', '').split(' ')[0] + ' ' + day.date.slice(8, 10) + '/' + day.date.slice(5, 7),
      kcal(day.kcal), grams(day.protein), grams(day.carbs), grams(day.fat)
    ]);
    const table = makeTable(['Día', 'Calorías', 'Proteínas', 'Carbohidratos', 'Grasas'], rows, 'simulator-nutrition-table');
    const parts = [totals, table];
    if (nutrition.missingProducts.length) {
      parts.push(el('p', 'pantry-form-hint', 'Sin información nutricional: ' + nutrition.missingProducts.join(', ') + '. No suman en esta proyección.'));
    }
    panel.replaceChildren(...parts);
  }

  function showProjectionTab(key, focus = false) {
    projectionTab = key;
    for (const tab of simulator.querySelectorAll('[data-projection-tab]')) {
      const selected = tab.dataset.projectionTab === key;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      if (selected && focus) tab.focus();
    }
    simulator.querySelector('#simulator-money').hidden = key !== 'money';
    simulator.querySelector('#simulator-nutrition').hidden = key !== 'nutrition';
  }

  let lastLive = null;
  const signed = (value, format) => (value > 0 ? '+' : value < 0 ? '−' : '±') + format(Math.abs(value));

  function renderLive(projection) {
    const live = simulator.querySelector('#simulator-live');
    const month = projection.month.costConsumedArsMinor;
    const week = projection.week.costConsumedArsMinor;
    const kcal = projection.nutrition.tracked ? projection.nutrition.average.kcal : null;
    const protein = projection.nutrition.tracked ? projection.nutrition.average.protein : null;
    const delta = lastLive ? { month: month - lastLive.month, kcal: kcal !== null && lastLive.kcal !== null ? kcal - lastLive.kcal : 0 } : null;
    const card = (label, value, detail, change, changeText) => {
      const box = el('div', 'live-card');
      box.append(el('span', 'live-label', label), el('strong', 'live-value', value));
      if (detail) box.append(el('small', 'pantry-meta', detail));
      if (change) {
        const badge = el('span', 'live-delta ' + (change > 0 ? 'is-up' : 'is-down'), changeText);
        badge.setAttribute('aria-hidden', 'true');
        box.append(badge);
      }
      return box;
    };
    const economic = card('Económica · próximo mes', money(month), 'Semana ' + money(week) + ' · reponer ' + money(projection.month.replenishmentArsMinor),
      delta && delta.month, delta && signed(delta.month, value => moneyFormat.format(value / 100)));
    const nutritional = kcal === null
      ? card('Nutricional · promedio diario', 'Sin datos', 'Cargá la nutrición en Despensa')
      : card('Nutricional · promedio diario', nutritionFormat.format(kcal) + ' kcal', 'Proteínas ' + macroFormat.format(protein) + ' g · Carbohidratos ' +
        macroFormat.format(projection.nutrition.average.carbs) + ' g · Grasas ' + macroFormat.format(projection.nutrition.average.fat) + ' g',
      delta && Math.round(delta.kcal), delta && signed(Math.round(delta.kcal), value => nutritionFormat.format(value) + ' kcal'));
    live.replaceChildren(economic, nutritional);
    if (delta && (delta.month || Math.round(delta.kcal))) {
      window.indepUi.announce('Proyección: ' + signed(delta.month, value => moneyFormat.format(value / 100)) + ' ARS por mes' +
        (Math.round(delta.kcal) ? ', ' + signed(Math.round(delta.kcal), value => nutritionFormat.format(value)) + ' kcal por día.' : '.'));
    }
    lastLive = { month, kcal };
  }

  function productAccordion(product, estimate) {
    const box = el('details', 'projection-item' + (estimate.muted ? ' is-muted' : ''));
    box.dataset.product = product.id;
    if (openProjection.has(product.id)) box.open = true;
    box.addEventListener('toggle', () => {
      if (box.open) openProjection.add(product.id);
      else openProjection.delete(product.id);
    });
    const summary = el('summary', 'projection-summary');
    const name = el('span', 'projection-name');
    name.append(window.indepPalette.paint(el('span', 'pantry-color-dot'), product.color), document.createTextNode(product.name));
    const monthly = el('span', 'projection-figure', estimate.muted ? 'Silenciado' : money(estimate.month.costConsumedArsMinor) + ' / mes');
    summary.append(name, monthly);
    const body = el('div', 'projection-body');
    const depletion = estimate.depletion;
    const facts = el('dl', 'projection-facts');
    const fact = (label, value) => facts.append(el('dt', '', label), el('dd', '', value));
    fact('Consumo mensual', quantity(estimate.month.qtyMilli, product.unit));
    fact('Consumo semanal', quantity(estimate.week.qtyMilli, product.unit) + ' · ' + money(estimate.week.costConsumedArsMinor));
    fact('Duración de un pack', estimate.packDurationDays === null ? 'Sin consumo previsto' : dayFormat.format(estimate.packDurationDays) + ' días');
    fact('Reposición estimada', depletion ? (depletion.insufficient ? 'Antes del ' : '') + dateLabel(depletion.date) + ' · ' + depletion.slotName + ' ' + depletion.time : '—');
    if (estimate.month.packsToBuy) fact('Comprar en el mes', estimate.month.packsToBuy + (estimate.month.packsToBuy === 1 ? ' pack' : ' packs') + ' · ' + money(estimate.month.replenishmentArsMinor));
    const tools = el('div', 'projection-tools');
    const mute = el('label', 'shader-switch projection-mute');
    const toggle = el('input', 'appearance-switch');
    toggle.type = 'checkbox';
    toggle.setAttribute('role', 'switch');
    toggle.checked = !estimate.muted;
    toggle.addEventListener('change', () => runSimulation({ kind: 'mute-product', productId: product.id, muted: !toggle.checked },
      product.name + (toggle.checked ? ' vuelve a contar en la proyección.' : ' silenciado en toda la semana.')));
    mute.append(el('span', '', 'Cuenta en la proyección'), toggle);
    tools.append(mute);
    const variants = model.pantry.products.filter(row => !row.archived && row.id !== product.id &&
      row.ingredientName.toLocaleLowerCase('es-AR') === product.ingredientName.toLocaleLowerCase('es-AR'));
    if (variants.length) {
      const swap = el('label', 'projection-swap');
      const select = el('select');
      select.append(new Option('Cambiar a otra marca o variante…', ''), ...variants.map(row => {
        const price = normalizedPrice(row);
        return new Option(row.name + ' · ' + money(Math.round(price.perKgMinor ?? price.minor)) + '/' + (price.perKgMinor ? 'kg' : price.label), row.id);
      }));
      select.addEventListener('change', () => {
        if (!select.value) return;
        const target = variants.find(row => row.id === select.value);
        runSimulation({ kind: 'swap-variant', from: product.id, to: select.value }, 'Todos los consumos de ' + product.name + ' pasan a ' + target.name + '.');
      });
      swap.append(el('span', '', 'Marca o variante'), select);
      tools.append(swap);
    }
    body.append(facts, tools);
    box.append(summary, body);
    return box;
  }

  const openProjection = new Set();

  function renderProjection(products, projection) {
    if (!projection) return;
    renderNutrition(projection.nutrition);
    renderLive(projection);
    simulator.querySelector('#simulator-summary').replaceChildren(
      projectionPeriod('Próximos 7 días', projection.week),
      projectionPeriod('Próximo mes', projection.month)
    );
    const productById = new Map(products.map(product => [product.id, product]));
    const items = projection.products.filter(entry => entry.week.qtyMilli > 0 || entry.month.qtyMilli > 0 || entry.muted)
      .map(entry => [productById.get(entry.productId), entry]).filter(([product]) => product)
      .sort(([a, x], [b, y]) => Number(x.muted) - Number(y.muted) || y.month.costConsumedArsMinor - x.month.costConsumedArsMinor);
    const list = el('div', 'projection-list');
    list.append(...items.map(([product, entry]) => productAccordion(product, entry)));
    simulator.querySelector('#simulator-products').replaceChildren(items.length ? list
      : el('p', 'empty', 'Asigná productos y cantidades en la semana para ver sus proyecciones.'));
  }

  // Grupos ubicados en la grilla: vista compacta desplegable, silenciar y ajuste puntual del día.
  function groupChip(placement, group, productsById, slot, day) {
    const off = placement.active === false;
    const chip = el('details', 'group-chip' + (off ? ' is-off' : ''));
    if (!off) window.indepPalette.paint(chip, group.color);
    chip.dataset.placement = placement.id;
    if (openGroups.has(placement.id)) chip.open = true;
    chip.addEventListener('toggle', () => {
      if (chip.open) openGroups.add(placement.id);
      else openGroups.delete(placement.id);
    });
    const summary = el('summary', 'group-chip-head');
    const adjusted = placement.overrides && Object.keys(placement.overrides).length;
    summary.append(el('span', 'group-icon', group.icon), el('span', 'group-name', group.name));
    if (adjusted) summary.append(el('span', 'group-adjusted', 'ajustado'));
    summary.setAttribute('aria-label', group.name + ', grupo de ' + group.items.length + ' productos, ' + day + ' ' + slot.time + (off ? ', apagado' : '') + (adjusted ? ', con ajustes del día' : ''));
    const list = el('ul', 'group-chip-items');
    for (const item of group.items) {
      const product = productsById.get(item.productId);
      if (!product) continue;
      const qtyMilli = placement.overrides?.[item.productId] ?? item.qtyMilli;
      const li = el('li', qtyMilli === 0 ? 'is-skipped' : '');
      li.append(el('span', '', product.name), el('small', 'pantry-meta', qtyMilli === 0 ? 'Hoy no' : quantity(qtyMilli, product.unit)));
      list.append(li);
    }
    const tools = el('div', 'group-chip-tools');
    tools.append(
      button(off ? 'Encender' : 'Apagar', () => runSimulation({ kind: 'update-placement', id: placement.id, active: off },
        group.name + (off ? ' vuelve a la simulación.' : ' apagado este día.')), 'bare'),
      button('Ajustar este día', event => window.indepGroups?.adjust(placement, event.currentTarget), 'bare'),
      button('Quitar', () => runSimulation({ kind: 'delete-placement', id: placement.id }, group.name + ' quitado de ' + day + '.'), 'bare')
    );
    chip.append(summary, list, tools);
    return chip;
  }

  const openGroups = new Set();

  function failureMessage(error) {
    return String(error?.message ?? error).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!operation || busy) return;
    busy = true;
    submit.disabled = true;
    const error = dialog.querySelector('#pantry-error');
    error.hidden = true;
    const { command, success } = operation;
    try {
      const values = Object.fromEntries(new FormData(form));
      const built = command(values);
      if (built === null) {
        dialog.close();
        return;
      }
      const api = built.api ?? 'applyPantry';
      delete built.api;
      const next = await window.indep[api](built);
      dialog.close();
      window.indepUi.accept(next);
      if (success) window.indepUi.announce(success);
    } catch (failure) {
      error.textContent = failureMessage(failure);
      error.hidden = false;
    } finally {
      busy = false;
      submit.disabled = false;
    }
  });
  dialog.addEventListener('close', () => {
    form.oninput = null;
    if (opener?.isConnected) opener.focus();
    opener = null;
  });
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  for (const id of ['pantry-close', 'pantry-cancel']) {
    dialog.querySelector('#' + id).addEventListener('click', () => { if (!busy) dialog.close(); });
  }
  const stateTabs = pantry.querySelector('.pantry-states');
  stateTabs.addEventListener('click', event => {
    const tab = event.target.closest('[data-state]');
    if (tab) showPantryState(tab.dataset.state);
  });
  stateTabs.addEventListener('keydown', event => {
    const order = ['stock', 'reference', 'list', 'archived'];
    const index = order.indexOf(pantryState);
    const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: 3 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    showPantryState(order[(next + 4) % 4], true);
  });
  pantry.querySelector('#pantry-search').addEventListener('input', event => {
    pantrySearch = event.target.value;
    renderPantryRows();
  });
  pantry.querySelector('#pantry-select-mode').addEventListener('click', () => {
    if (selecting) clearSelection();
    else {
      selecting = true;
      renderPantryRows();
    }
  });
  pantry.addEventListener('keydown', event => {
    if (event.key === 'Escape' && selecting && !dialog.open) clearSelection();
  });
  pantry.querySelector('#pantry-coto').addEventListener('click', event => window.indepCoto?.open({ mode: 'browse', opener: event.currentTarget }));
  pantry.querySelector('#pantry-category-filter').addEventListener('change', () => renderPantryRows());
  pantry.querySelector('#pantry-open-simulator').addEventListener('click', () =>
    document.querySelector('[data-view="simulator"]').click());
  pantry.querySelector('#pantry-new-product').addEventListener('click', event => productForm(null, event.currentTarget));
  simulator.querySelector('#simulator-new-slot').addEventListener('click', event => slotForm(null, event.currentTarget));
  simulator.querySelector('#simulator-groups').addEventListener('click', event => window.indepGroups?.manage(event.currentTarget));
  simulator.querySelector('#simulator-assistant').addEventListener('click', event => window.indepAssistant?.open(event.currentTarget));
  simulator.querySelector('#simulator-share').addEventListener('click', event => window.indepAssistant?.share(event.currentTarget));
  const projectionTabs = simulator.querySelector('.projection-tabs');
  projectionTabs.addEventListener('click', event => {
    const tab = event.target.closest('[data-projection-tab]');
    if (tab) showProjectionTab(tab.dataset.projectionTab);
  });
  projectionTabs.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    showProjectionTab(projectionTab === 'money' ? 'nutrition' : 'money', true);
  });

  window.pantryKit = {
    el, button, field, decimalField, checkbox, editor, money, quantity, scaled, units, weekdays, failureMessage,
    openMenu, menuItem, longPress, runPantry, readNumber, normalizedPrice, cotoThumb, smallFactor, smallUnit,
    quantityFormat, entryFormat, moneyFormat, model: () => model, dialog, form
  };

  window.pantryUi = {
    newProductFrom(prefill, opener) {
      productForm(null, opener, prefill);
    },
    showState(state) {
      showPantryState(state);
    },
    render(data) {
      if (!data?.state || !data.pantry) return;
      model = data;
      const signature = JSON.stringify([data.pantry, data.shopping, data.discounts]);
      if (signature === previousPantry) return;
      previousPantry = signature;
      renderPantry();
      renderCalendar(model.pantry.products, model.pantry.simulation);
      renderProjection(model.pantry.products, model.pantry.projection);
    }
  };
})();
