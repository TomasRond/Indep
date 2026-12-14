(() => {
  'use strict';

  // Asistente matemático local (JS puro, sin internet) y resumen en texto plano para pegar en cualquier IA.
  const kit = () => window.pantryKit;
  const stepMilli = { units: 1000, servings: 1000, g: 100000, kg: 100, ml: 200000, l: 200 };
  const unitBase = { g: 1, kg: 1000, ml: 1, l: 1000 };

  function nutrientsPer(product, qtyMilli) {
    const info = product.nutrition;
    if (!info) return null;
    const quantity = qtyMilli / 1000;
    let factor = quantity;
    if (info.basis === 'per100') {
      factor = unitBase[product.unit] ? quantity * unitBase[product.unit] / 100 : quantity * (product.unitGramsMilli ?? 0) / 1000 / 100;
    }
    const read = key => (info[key + '10'] ?? 0) / 10 * factor;
    return { kcal: read('kcal'), protein: read('protein'), carbs: read('carbs'), fat: read('fat') };
  }

  /*
   * Optimizador codicioso: día por día suma porciones que cierran la brecha de calorías y proteínas
   * al menor costo. Lo que ya está en stock cuesta $0 hasta agotarlo (si se prioriza el stock).
   * El presupuesto tope es semanal y se respeta siempre.
   */
  function optimize({ budgetMinor, kcalTarget, proteinTarget, preferStock }) {
    const model = kit().model();
    const slots = model.pantry.simulation.slots.toSorted((a, b) => a.time.localeCompare(b.time));
    const candidates = model.pantry.products.filter(product => !product.archived && product.nutrition && (product.nutrition.kcal10 ?? 0) > 0)
      .map(product => {
        const portion = product.portions?.[0];
        const step = portion ? Math.max(1, Math.round(portion.amountMilli / (kit().smallFactor[product.unit] ?? 1))) : stepMilli[product.unit];
        const per = nutrientsPer(product, step);
        return { product, step, per, cost: product.packPriceArsMinor * step / product.packQtyMilli, stock: preferStock ? product.stockQtyMilli : 0 };
      }).filter(row => row.per && row.per.kcal > 0);
    if (!candidates.length || !slots.length) return { error: 'Cargá la nutrición de algunos productos en Despensa y al menos una franja.' };
    let spent = 0;
    const plan = new Map();
    const days = [];
    const weekUse = new Map();
    for (let weekday = 1; weekday <= 7; weekday++) {
      const day = { weekday, kcal: 0, protein: 0, carbs: 0, fat: 0, cost: 0, items: [] };
      const dayUse = new Map();
      for (let guard = 0; guard < 40 && day.kcal < kcalTarget * 0.97; guard++) {
        let best = null;
        for (const row of candidates) {
          const free = row.stock >= row.step;
          const cost = free ? 0 : row.cost;
          if (spent + cost > budgetMinor) continue;
          if (day.kcal + row.per.kcal > kcalTarget * 1.08) continue;
          const kcalGain = Math.min(row.per.kcal, kcalTarget - day.kcal) / kcalTarget;
          const proteinGain = proteinTarget > 0 ? Math.min(row.per.protein, Math.max(0, proteinTarget - day.protein)) / proteinTarget : 0;
          const variety = 1 + (dayUse.get(row.product.id) ?? 0) * 0.9 + (weekUse.get(row.product.id) ?? 0) * 0.08;
          const score = (kcalGain + proteinGain * 1.4) / ((cost / 100 + 1) * variety);
          if (!best || score > best.score) best = { row, score, cost };
        }
        if (!best || best.score <= 0) break;
        const { row, cost } = best;
        if (cost === 0) row.stock -= row.step;
        spent += cost;
        const slot = slots[(dayUse.size + guard) % slots.length];
        const key = weekday + '|' + slot.id + '|' + row.product.id;
        plan.set(key, { weekday, slotId: slot.id, productId: row.product.id, qtyMilli: (plan.get(key)?.qtyMilli ?? 0) + row.step });
        dayUse.set(row.product.id, (dayUse.get(row.product.id) ?? 0) + 1);
        weekUse.set(row.product.id, (weekUse.get(row.product.id) ?? 0) + 1);
        for (const keyName of ['kcal', 'protein', 'carbs', 'fat']) day[keyName] += row.per[keyName];
        day.cost += cost;
      }
      days.push(day);
    }
    const entries = [...plan.values()];
    for (const entry of entries) days[entry.weekday - 1].items.push(entry);
    return { entries, days, spent, fromStock: candidates.filter(row => preferStock && row.stock < row.product.stockQtyMilli).map(row => row.product.name) };
  }

  function open(opener) {
    const { el, editor, decimalField, checkbox, field, money, quantity, weekdays, readNumber } = kit();
    const model = kit().model();
    const average = model.pantry.projection.nutrition.tracked ? model.pantry.projection.nutrition.average : null;
    const preview = el('div', 'assistant-preview');
    preview.setAttribute('aria-live', 'polite');
    const prefer = checkbox('Priorizar lo que ya tengo en casa', 'preferStock');
    prefer.querySelector('input').checked = true;
    const mode = field('Al aplicar', 'replace', { value: 'add', list: [['add', 'Sumar a la semana actual'], ['replace', 'Reemplazar los productos sueltos de la semana']] });
    let proposal = null;
    const products = new Map(model.pantry.products.map(product => [product.id, product]));
    const slots = new Map(model.pantry.simulation.slots.map(slot => [slot.id, slot]));
    function update() {
      const form = kit().form;
      const budget = readNumber(form.elements.budget.value);
      const kcal = readNumber(form.elements.kcal.value);
      const protein = readNumber(form.elements.protein.value);
      if (!(budget >= 0) || !(kcal > 0)) {
        preview.replaceChildren(el('p', 'pantry-form-hint', 'Ingresá un presupuesto semanal y una meta de calorías por día.'));
        proposal = null;
        return;
      }
      proposal = optimize({ budgetMinor: Math.round(budget * 100), kcalTarget: kcal, proteinTarget: protein > 0 ? protein : 0,
        preferStock: form.elements.preferStock.checked });
      if (proposal.error) {
        preview.replaceChildren(el('p', 'pantry-form-hint', proposal.error));
        proposal = null;
        return;
      }
      const totals = el('p', 'assistant-total', 'Compra nueva estimada: ' + money(Math.round(proposal.spent)) + ' de ' + money(Math.round(budget * 100)) + ' por semana');
      const list = el('ul', 'assistant-days');
      list.append(...proposal.days.map(day => {
        const item = el('li', day.kcal < kcal * 0.9 ? 'is-short' : '');
        const box = el('details');
        const summary = el('summary');
        summary.append(el('strong', '', weekdays[day.weekday - 1]), el('span', '', Math.round(day.kcal) + ' kcal · ' + Math.round(day.protein) + ' g prot. · ' + money(Math.round(day.cost))));
        const rows = el('ul', 'assistant-items');
        rows.append(...day.items.map(entry => el('li', '', slots.get(entry.slotId).name + ': ' + products.get(entry.productId).name + ' ' +
          quantity(entry.qtyMilli, products.get(entry.productId).unit))));
        box.append(summary, rows);
        item.append(box);
        return item;
      }));
      const notes = [];
      if (proposal.days.some(day => day.kcal < kcal * 0.9)) notes.push('Algunos días no llegan a la meta con ese presupuesto o con los productos que tienen nutrición cargada.');
      preview.replaceChildren(totals, list, ...notes.map(text => el('p', 'pantry-form-hint', text)));
    }
    editor('Asistente para armar la semana', opener, [
      el('p', 'pantry-form-hint', 'Calcula en tu compu, sin internet: usa tu stock, los precios guardados (incluidos los de Coto) y la nutrición de cada producto.'),
      decimalField('Presupuesto tope por semana (ARS)', 'budget', '30000', true),
      decimalField('Meta de calorías por día', 'kcal', average ? String(Math.round(average.kcal) || 2000) : '2000', true),
      decimalField('Meta de proteínas por día (g, opcional)', 'protein', average ? String(Math.round(average.protein) || 90) : '90', false),
      prefer, mode, preview
    ], 'Aplicar a la semana', data => {
      if (!proposal?.entries.length) throw new Error('No hay una propuesta para aplicar. Revisá las metas y el presupuesto.');
      return { kind: 'apply-plan', entries: proposal.entries, replace: data.replace === 'replace' };
    }, 'Semana armada por el asistente.', current => {
      current.oninput = update;
      update();
    });
  }

  // —— Resumen para IA ——
  function summaryText(mode) {
    const { money, quantity, weekdays } = kit();
    const model = kit().model();
    const pantry = model.pantry;
    const products = new Map(pantry.products.map(product => [product.id, product]));
    const slots = pantry.simulation.slots.toSorted((a, b) => a.time.localeCompare(b.time));
    const lines = [];
    const add = (...text) => lines.push(...text);
    const nutritionLine = product => {
      const info = product.nutrition;
      if (!info) return 'sin datos';
      const base = info.basis === 'per100' ? (['ml', 'l'].includes(product.unit) ? 'por 100 ml' : 'por 100 g') : 'por 1 unidad';
      const value = key => info[key + '10'] === null ? '?' : (info[key + '10'] / 10).toLocaleString('es-AR');
      return value('kcal') + ' kcal, P ' + value('protein') + ' g, C ' + value('carbs') + ' g, G ' + value('fat') + ' g ' + base;
    };
    add('RESUMEN DE INDEP · ' + model.date.split('-').reverse().join('/'));
    add('Modo: ' + { audit: 'Auditoría integral', stock: 'Solo stock para recetas', nutrition: 'Solo nutrición' }[mode], '');
    if (mode === 'audit' || mode === 'stock') {
      add('== STOCK EN CASA ==');
      const stock = pantry.products.filter(product => product.state === 'stock' || (product.state === 'list' && product.stockQtyMilli > 0));
      for (const product of stock) add('- ' + product.name + (product.brand ? ' (' + product.brand + ')' : '') + ': ' + quantity(product.stockQtyMilli, product.unit) +
        (mode === 'audit' ? ' · pack ' + quantity(product.packQtyMilli, product.unit) + ' a ' + money(product.packPriceArsMinor) : ''));
      if (!stock.length) add('- (sin stock cargado)');
      add('');
    }
    if (mode === 'stock') {
      add('Pedido: proponé recetas simples usando solo lo que tengo en stock. Indicá cantidades aproximadas y qué faltaría como opcional.');
      return lines.join('\n');
    }
    if (mode === 'audit') {
      const reference = pantry.products.filter(product => product.state === 'reference');
      if (reference.length) {
        add('== PRODUCTOS PARA PROBAR (sin stock) ==');
        for (const product of reference) add('- ' + product.name + ': pack ' + quantity(product.packQtyMilli, product.unit) + ' a ' + money(product.packPriceArsMinor));
        add('');
      }
      add('== SEMANA DEL SIMULADOR ==');
      for (let weekday = 1; weekday <= 7; weekday++) {
        const rows = [];
        for (const slot of slots) {
          const items = [];
          for (const entry of pantry.simulation.entries) {
            if (entry.weekday === weekday && entry.slotId === slot.id && entry.active !== false && products.has(entry.productId)) {
              items.push(products.get(entry.productId).name + ' ' + quantity(entry.qtyMilli, products.get(entry.productId).unit));
            }
          }
          for (const placement of pantry.simulation.placements) {
            if (placement.weekday !== weekday || placement.slotId !== slot.id || placement.active === false) continue;
            const group = pantry.simulation.groups.find(row => row.id === placement.groupId);
            if (group) items.push('[' + group.name + '] ' + group.items.map(item => {
              const product = products.get(item.productId);
              const qty = placement.overrides?.[item.productId] ?? item.qtyMilli;
              return product && qty ? product.name + ' ' + quantity(qty, product.unit) : null;
            }).filter(Boolean).join(', '));
          }
          if (items.length) rows.push('  ' + slot.name + ' (' + slot.time + '): ' + items.join('; '));
        }
        add(weekdays[weekday - 1] + ':', ...(rows.length ? rows : ['  (nada)']));
      }
      if (pantry.simulation.muted.length) add('Silenciados (no cuentan): ' + pantry.simulation.muted.map(id => products.get(id)?.name).filter(Boolean).join(', '));
      add('', '== PROYECCIÓN ECONÓMICA ==');
      add('- Próximos 7 días: consumo ' + money(pantry.projection.week.costConsumedArsMinor) + ', reponer ' + money(pantry.projection.week.replenishmentArsMinor));
      add('- Próximo mes: consumo ' + money(pantry.projection.month.costConsumedArsMinor) + ', reponer ' + money(pantry.projection.month.replenishmentArsMinor));
      if (model.shopping?.itemCount) add('- Lista de compras: ' + model.shopping.itemCount + ' renglones, total estimado ' + money(model.shopping.totalMinor));
      add('');
    }
    add('== NUTRICIÓN ==');
    const nutrition = pantry.projection.nutrition;
    if (nutrition.tracked) {
      add('- Promedio diario: ' + Math.round(nutrition.average.kcal) + ' kcal, P ' + Math.round(nutrition.average.protein) + ' g, C ' +
        Math.round(nutrition.average.carbs) + ' g, G ' + Math.round(nutrition.average.fat) + ' g');
      for (const day of nutrition.days) add('- ' + day.date.split('-').reverse().join('/') + ': ' + Math.round(day.kcal) + ' kcal, P ' + Math.round(day.protein) + ' g');
      if (nutrition.missingProducts.length) add('- Sin datos nutricionales: ' + nutrition.missingProducts.join(', '));
    } else add('- Todavía no hay productos con nutrición cargada.');
    if (mode === 'nutrition') {
      add('', 'Valores por producto:');
      for (const product of pantry.products.filter(row => !row.archived && row.nutrition)) add('- ' + product.name + ': ' + nutritionLine(product));
      add('', 'Pedido: analizá si la semana está equilibrada y sugerí ajustes concretos de cantidades.');
    } else {
      add('', 'Pedido: auditá mi plan semanal de comida. Señalá gastos que se pueden bajar, desequilibrios nutricionales y cambios de marca o cantidad convenientes.');
    }
    return lines.join('\n');
  }

  function share(opener) {
    const { el, editor, field, button } = kit();
    const preview = el('textarea', 'assistant-share');
    preview.readOnly = true;
    preview.rows = 12;
    preview.setAttribute('aria-label', 'Vista previa del resumen');
    const status = el('p', 'pantry-form-hint');
    status.setAttribute('aria-live', 'polite');
    const modeField = field('Qué incluir', 'mode', { value: 'audit', list: [['audit', 'Auditoría integral'], ['stock', 'Solo stock para recetas'], ['nutrition', 'Solo nutrición']] });
    const nativeShare = button('Compartir', async () => {
      const text = preview.value;
      try {
        if (navigator.share && (!navigator.canShare || navigator.canShare({ text }))) {
          await navigator.share({ title: 'Resumen de Indep', text });
          status.textContent = 'Compartido.';
          return;
        }
      } catch (error) {
        if (error?.name === 'AbortError') return;
      }
      await window.indep.copyText(text);
      status.textContent = 'Este equipo no tiene menú para compartir: lo copié al portapapeles.';
    }, 'button');
    editor('Resumen para IA', opener, [
      el('p', 'pantry-form-hint', 'Texto plano y ordenado para pegar en cualquier asistente de IA. No sale nada de tu compu hasta que lo pegues.'),
      modeField, preview, nativeShare, status
    ], 'Copiar resumen para IA', () => {
      window.indep.copyText(preview.value).then(() => window.indepUi.announce('Resumen copiado al portapapeles.'));
      return null;
    }, '', current => {
      const refresh = () => { preview.value = summaryText(current.elements.mode.value); };
      current.elements.mode.addEventListener('change', refresh);
      refresh();
    });
  }

  window.indepAssistant = { open, share, optimize, summaryText };
})();
