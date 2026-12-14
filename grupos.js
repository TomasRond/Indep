(() => {
  'use strict';

  // Grupos de consumo: gestor "Mis grupos", ubicar en la semana, guardar desde la grilla y ajuste puntual del día.
  const kit = () => window.pantryKit;
  const icons = () => kit().model().pantry.groupIcons;

  function iconPicker(selected) {
    const { el } = kit();
    const box = el('fieldset', 'group-icon-picker');
    box.append(el('legend', '', 'Ícono'));
    const grid = el('div', 'group-icon-grid');
    for (const icon of icons()) {
      const label = el('label', 'group-icon-option');
      const input = el('input');
      input.type = 'radio';
      input.name = 'icon';
      input.value = icon;
      input.checked = icon === (selected ?? icons()[0]);
      label.append(input, el('span', '', icon));
      grid.append(label);
    }
    box.append(grid);
    return box;
  }

  function itemRows(items) {
    const { el, button, scaled, units } = kit();
    const model = kit().model();
    const choices = model.pantry.products.filter(product => !product.archived);
    const box = el('fieldset', 'group-items');
    box.append(el('legend', '', 'Productos del grupo'));
    const rows = el('div', 'group-item-rows');
    const add = (item = {}) => {
      const row = el('div', 'group-item-row');
      const select = el('select');
      select.setAttribute('aria-label', 'Producto');
      select.append(...choices.map(product => new Option(product.name + ' · ' + units[product.unit][1], product.id, false, product.id === item.productId)));
      const qty = el('input');
      qty.inputMode = 'decimal';
      qty.maxLength = 12;
      qty.placeholder = 'Cantidad';
      qty.value = item.qtyMilli ? scaled(item.qtyMilli, 1000) : '';
      qty.setAttribute('aria-label', 'Cantidad');
      const remove = button('Quitar', () => row.remove(), 'bare');
      row.append(select, qty, remove);
      rows.append(row);
    };
    (items?.length ? items : [{}]).forEach(add);
    box.append(rows, button('+ Agregar producto', () => {
      if (rows.children.length >= 40) return;
      add();
      rows.lastElementChild.querySelector('select').focus();
    }, 'bare'));
    box.collect = () => [...rows.children].map(row => ({ productId: row.querySelector('select').value, quantity: row.querySelector('input').value.trim() }))
      .filter(row => row.productId && row.quantity);
    return box;
  }

  function groupForm(group, opener, back) {
    const { field, editor, el } = kit();
    const items = itemRows(group?.items);
    editor(group ? 'Editar grupo' : 'Nuevo grupo', opener, [
      field('Nombre', 'name', { value: group?.name ?? '', maxLength: 60, placeholder: 'Ej.: Desayuno de semana' }),
      iconPicker(group?.icon), window.indepPalette.picker('color', group?.color, 'Color del grupo'), items,
      el('p', 'pantry-form-hint', 'Cambiar la plantilla actualiza todos los días donde está el grupo, salvo los ajustes puntuales.')
    ], 'Guardar grupo', data => {
      const command = { kind: 'save-group', name: data.name, icon: data.icon, color: data.color ?? '', items: items.collect() };
      if (group) command.id = group.id;
      if (!command.items.length) throw new Error('Agregá al menos un producto con su cantidad.');
      return command;
    }, group ? 'Grupo actualizado.' : 'Grupo creado.');
    void back;
  }

  function manage(opener) {
    const { el, button, editor, quantity } = kit();
    const model = kit().model();
    const { groups, placements } = model.pantry.simulation;
    const products = new Map(model.pantry.products.map(product => [product.id, product]));
    const list = el('ul', 'group-manager');
    for (const group of groups) {
      const row = window.indepPalette.paint(el('li', 'group-manager-row'), group.color);
      const title = el('div', 'group-manager-title');
      title.append(el('span', 'group-icon', group.icon), el('strong', '', group.name));
      const used = placements.filter(row => row.groupId === group.id).length;
      const detail = group.items.map(item => {
        const product = products.get(item.productId);
        return product ? product.name + ' ' + quantity(item.qtyMilli, product.unit) : null;
      }).filter(Boolean).join(' · ');
      const info = el('div', 'group-manager-info');
      info.append(title, el('small', 'pantry-meta', detail), el('small', 'pantry-meta', used ? 'En ' + used + (used === 1 ? ' franja de la semana' : ' franjas de la semana') : 'Todavía no está en la semana'));
      const actions = el('div', 'group-manager-actions');
      actions.append(
        button('Editar', event => groupForm(group, event.currentTarget)),
        button('Duplicar', () => run({ kind: 'duplicate-group', id: group.id }, 'Grupo duplicado.', true), 'bare'),
        button('Eliminar', event => confirmDelete(group, used, event.currentTarget), 'bare is-danger')
      );
      row.append(info, actions);
      list.append(row);
    }
    editor('Mis grupos', opener, [
      groups.length ? list : el('p', 'empty', 'Todavía no tenés grupos. Creá uno (ej. "Desayuno") o guardá una franja de la grilla como grupo.'),
      button('+ Nuevo grupo', event => groupForm(null, event.currentTarget), 'button primary group-new')
    ], 'Listo', () => null, '');
  }

  function confirmDelete(group, used, opener) {
    const { el, editor } = kit();
    editor('Eliminar grupo', opener, [
      el('p', 'pantry-form-hint', group.name + ' se elimina' + (used ? ' y sale de ' + used + (used === 1 ? ' franja' : ' franjas') + ' de la semana' : '') +
        '. Los productos siguen en Despensa.')
    ], 'Eliminar grupo', () => ({ kind: 'delete-group', id: group.id }), 'Grupo eliminado.', () => kit().dialog.querySelector('#pantry-submit').classList.add('is-danger'));
  }

  async function run(command, success, reopen) {
    try {
      const next = await window.indep.applyPantry(command);
      window.indepUi.accept(next);
      window.indepUi.announce(success);
      if (reopen) manage(document.querySelector('#simulator-groups'));
    } catch (error) {
      window.indepUi.announce(kit().failureMessage(error), true);
    }
  }

  function place(slotId, weekday, opener) {
    const { field, editor, checkbox, weekdays, el } = kit();
    const model = kit().model();
    const slot = model.pantry.simulation.slots.find(row => row.id === slotId);
    const groups = model.pantry.simulation.groups;
    const repeat = checkbox('Ubicarlo los siete días', 'repeatDaily');
    editor('Agregar grupo · ' + weekdays[weekday - 1] + ' ' + slot.name, opener, [
      field('Grupo', 'groupId', { list: groups.map(group => [group.id, group.icon + ' ' + group.name + ' · ' + group.items.length + ' productos']) }),
      repeat, el('p', 'pantry-form-hint', 'El grupo aparece compacto en la grilla. Podés ajustarlo en un día sin tocar la plantilla.')
    ], 'Agregar grupo', data => ({ kind: 'place-group', groupId: data.groupId, slotId, weekday, repeatDaily: data.repeatDaily === 'on' }), 'Grupo agregado a la semana.');
  }

  function fromCell(slotId, weekday, opener) {
    const { field, editor, checkbox, weekdays, el } = kit();
    const model = kit().model();
    const slot = model.pantry.simulation.slots.find(row => row.id === slotId);
    const replace = checkbox('Reemplazar esos productos por el grupo en este día', 'replace');
    replace.querySelector('input').checked = true;
    editor('Guardar como grupo', opener, [
      el('p', 'pantry-form-hint', 'Se guardan los productos de ' + weekdays[weekday - 1] + ' · ' + slot.name + ' como un grupo reutilizable.'),
      field('Nombre', 'name', { value: slot.name, maxLength: 60 }), iconPicker(), window.indepPalette.picker('color', null, 'Color del grupo'), replace
    ], 'Guardar grupo', data => ({ kind: 'group-from-cell', slotId, weekday, name: data.name, icon: data.icon, color: data.color ?? '',
      replace: data.replace === 'on' }), 'Grupo guardado.');
  }

  // Ajuste puntual: cambia cantidades solo en ese día (0 = hoy no).
  function adjust(placement, opener) {
    const { el, editor, decimalField, scaled, units, weekdays } = kit();
    const model = kit().model();
    const group = model.pantry.simulation.groups.find(row => row.id === placement.groupId);
    const slot = model.pantry.simulation.slots.find(row => row.id === placement.slotId);
    const products = new Map(model.pantry.products.map(product => [product.id, product]));
    const fields = group.items.filter(item => products.has(item.productId)).map(item => {
      const product = products.get(item.productId);
      const current = placement.overrides?.[item.productId] ?? item.qtyMilli;
      const input = decimalField(product.name + ' · ' + units[product.unit][1] + ' (plantilla ' + scaled(item.qtyMilli, 1000) + ')', 'q-' + item.productId, scaled(current, 1000));
      return input;
    });
    editor(group.icon + ' ' + group.name + ' · ' + weekdays[placement.weekday - 1] + ' ' + slot.name, opener, [
      el('p', 'pantry-form-hint', 'Solo cambia este día. Poné 0 para saltear un producto. La plantilla del grupo queda igual.'), ...fields
    ], 'Guardar ajuste', data => {
      const overrides = {};
      for (const item of group.items) {
        const raw = data['q-' + item.productId];
        if (raw !== undefined) overrides[item.productId] = raw.trim() === '' ? '0' : raw;
      }
      return { kind: 'update-placement', id: placement.id, overrides };
    }, 'Ajuste del día guardado.');
  }

  window.indepGroups = { manage, place, fromCell, adjust };
})();
