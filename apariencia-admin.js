(() => {
  'use strict';

  const ui = window.visualUi;
  if (!ui) return;
  const $ = id => document.getElementById(id);
  const announce = (text, error) => window.indepUi?.announce(text, error);

  // El editor completo está siempre visible: los presets son solo atajos en una fila secundaria.
  $('appearance-save-default').addEventListener('click', async event => {
    const control = event.currentTarget;
    control.disabled = true;
    try {
      const values = structuredClone(ui.current());
      delete values.sidebarCollapsed;
      await window.indep.saveVisualDefaults(values);
      ui.rememberDefaults(values);
      renderPresets();
      announce('Estética guardada como predeterminada. "Restaurar estética por defecto" vuelve a esta.');
    } catch (error) {
      announce(String(error?.message ?? error).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), true);
    } finally {
      control.disabled = false;
    }
  });

  // —— Presets: el usuario estándar elige un estilo listo sin tocar ajustes finos ——
  const presets = [
    { key: 'calibrada', name: 'Calibrada', hint: 'La estética de Indep', patch: () => ui.defaults() },
    { key: 'serena', name: 'Serena', hint: 'Una sola onda, luz suave', patch: () => ({
      enabled: true, opacity: 0.7, glowIntensity: 0.45, glowRadius: 0.2, speed: 0.3, waves: 1,
      shaderLayers: [{ id: 'pliegues', type: 'folds', enabled: true, intensity: 0.9, glow: 0.45, color: null }] }) },
    { key: 'aurora', name: 'Aurora', hint: 'Orbes difusos y partículas', patch: () => ({
      enabled: true, opacity: 0.85, glowRadius: 0.35, shaderLayers: [
        { id: 'pliegues', type: 'folds', enabled: false, intensity: 1, glow: 0.8, color: null },
        { id: 'orbe-aurora-1', type: 'orb', enabled: true, intensity: 0.8, glow: 0.5, color: '#9B6BFF', x: -0.55, y: 0.25,
          radius: 0.7, mode: 'diffuse', orbit: 0.12, speed: 0.25, direction: 1, sharpness: 0.3 },
        { id: 'orbe-aurora-2', type: 'orb', enabled: true, intensity: 0.6, glow: 0.4, color: '#3DD6F5', x: 0.6, y: -0.3,
          radius: 0.55, mode: 'diffuse', orbit: 0.1, speed: 0.2, direction: -1, sharpness: 0.3 },
        { id: 'particulas-aurora', type: 'particles', enabled: true, intensity: 0.7, glow: 0.3, color: null, x: 0, y: 0,
          count: 36, sizeMin: 0.002, sizeMax: 0.007, area: 1.2, speed: 0.35, softness: 0.6 }] }) },
    { key: 'minima', name: 'Mínima', hint: 'Fondo casi quieto', patch: () => ({
      enabled: true, opacity: 0.4, glowIntensity: 0.25, speed: 0.2, waves: 1, shaderGrain: 0.4,
      shaderLayers: [{ id: 'pliegues', type: 'folds', enabled: true, intensity: 0.8, glow: 0.25, color: null }] }) }
  ];

  function renderPresets() {
    $('preset-grid').replaceChildren(...presets.map(preset => {
      const control = document.createElement('button');
      control.type = 'button';
      control.className = 'preset-card';
      const name = document.createElement('strong');
      name.textContent = preset.key === 'calibrada' && ui.hasSavedDefaults() ? 'Guardada' : preset.name;
      const hint = document.createElement('small');
      hint.textContent = preset.key === 'calibrada' && ui.hasSavedDefaults() ? 'La estética predeterminada guardada' : preset.hint;
      control.append(name, hint);
      control.addEventListener('click', () => {
        const patch = preset.patch();
        delete patch.sidebarCollapsed;
        ui.update(patch, { immediate: true });
        renderLayers();
        announce('Estilo ' + name.textContent + ' aplicado.');
      });
      return control;
    }));
  }

  // —— Administrador de capas ——
  const typeNames = { folds: 'Pliegues calibrados', line: 'Línea / Onda', orb: 'Círculo / Orbe / Anillo', particles: 'Partículas' };
  const orbModes = [['ring', 'Aro fino'], ['diffuse', 'Círculo difuso'], ['spot', 'Foco de luz']];
  const position = [['x', 'Posición X', -1.5, 1.5, 0.001], ['y', 'Posición Y', -1.5, 1.5, 0.001]];
  // [campo, etiqueta, mínimo, máximo, paso, valor si falta]. Los campos nuevos valen 0 por defecto: la capa se ve igual que antes.
  const params = {
    line: [...position, ['angle', 'Ángulo / Inclinación (°)', -180, 180, 0.1], ['curvature', 'Curvatura', 0, 1, 0.01],
      ['amplitude', 'Amplitud de la onda', 0, 1, 0.01], ['thickness', 'Grosor', 0, 1, 0.01, 0], ['sharpness', 'Nitidez', 0, 1, 0.01],
      ['width', 'Estela luminosa', 0, 1, 0.01], ['speed', 'Velocidad', 0, 2, 0.01]],
    orb: [...position, ['tilt', 'Ángulo / Inclinación (°)', -80, 80, 0.1, 0], ['radius', 'Radio / Tamaño', 0.01, 1, 0.001],
      ['thickness', 'Grosor del aro', 0, 1, 0.01, 0], ['sharpness', 'Nitidez', 0, 1, 0.01], ['trail', 'Estela luminosa', 0, 1, 0.01, 0],
      ['orbit', 'Órbita', 0, 0.8, 0.001], ['speed', 'Velocidad', 0, 2, 0.01]],
    particles: [...position, ['tilt', 'Ángulo / Inclinación (°)', -180, 180, 0.1, 0], ['count', 'Cantidad', 1, 80, 1],
      ['sizeMin', 'Tamaño mínimo', 0.001, 0.08, 0.001], ['sizeMax', 'Tamaño máximo', 0.001, 0.08, 0.001],
      ['thickness', 'Grosor', 0, 1, 0.01, 0], ['sharpness', 'Nitidez', 0, 1, 0.01], ['trail', 'Estela luminosa', 0, 1, 0.01, 0],
      ['area', 'Área de dispersión', 0.05, 1.5, 0.01], ['speed', 'Velocidad', 0, 2, 0.01]]
  };
  // Los pliegues calibrados usan los ajustes globales de siempre.
  const foldParams = [['waves', 'Cantidad de pliegues', 1, 6, 1], ['curvature', 'Curvatura', 0, 1, 0.01], ['sharpness', 'Nitidez', 0, 1, 0.01],
    ['trail', 'Estela luminosa', 0, 1, 0.01], ['speed', 'Velocidad', 0, 2, 0.01]];
  const expanded = new Set();
  let counter = 0;

  const layers = () => structuredClone(ui.current().shaderLayers ?? []);
  const commit = (next, options) => ui.update({ shaderLayers: next }, options);
  const newId = type => type + '-' + Date.now().toString(36) + (counter++).toString(36);

  function blank(type) {
    const base = { id: newId(type), type, enabled: true, color: null };
    if (type === 'line') return { ...base, intensity: 0.9, glow: 0.4, x: 0, y: 0, angle: 25, curvature: 0.4, amplitude: 0.5, sharpness: 0.8, speed: 0.4, direction: 1, width: 0.3 };
    if (type === 'orb') return { ...base, intensity: 0.8, glow: 0.5, x: 0.35, y: 0.2, radius: 0.35, mode: 'ring', orbit: 0.08, speed: 0.3, direction: 1, sharpness: 0.8 };
    return { ...base, intensity: 0.7, glow: 0.3, x: 0, y: 0, count: 28, sizeMin: 0.003, sizeMax: 0.009, area: 1, speed: 0.4, softness: 0.6 };
  }

  function icon(path) {
    return '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="' + path + '"/></svg>';
  }

  function toolButton(label, path, handler, disabled = false) {
    const control = document.createElement('button');
    control.type = 'button';
    control.className = 'icon-button layer-tool';
    control.setAttribute('aria-label', label);
    control.title = label;
    control.innerHTML = icon(path);
    control.disabled = disabled;
    control.addEventListener('click', handler);
    return control;
  }

  // Control fino: slider para el gesto grueso + campo numérico para el ajuste milimétrico.
  function paramControl(id, label, value, min, max, step, onChange) {
    const row = document.createElement('div');
    row.className = 'layer-param';
    const name = document.createElement('label');
    name.htmlFor = id;
    name.textContent = label;
    const slider = document.createElement('input');
    slider.type = 'range';
    slider.id = id;
    Object.assign(slider, { min, max, step, value });
    const exact = document.createElement('input');
    exact.type = 'number';
    Object.assign(exact, { min, max, step, value });
    exact.inputMode = 'decimal';
    exact.setAttribute('aria-label', label + ', valor exacto');
    const apply = raw => {
      const number = Math.min(max, Math.max(min, Number(raw)));
      if (!Number.isFinite(number)) return;
      slider.value = String(number);
      exact.value = String(number);
      onChange(step >= 1 ? Math.round(number) : number);
    };
    slider.addEventListener('input', () => apply(slider.value));
    exact.addEventListener('change', () => apply(exact.value));
    row.append(name, slider, exact);
    return row;
  }

  function choiceControl(label, options, value, onChange) {
    const group = document.createElement('div');
    group.className = 'layer-choice';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', label);
    const title = document.createElement('span');
    title.className = 'layer-choice-label';
    title.textContent = label;
    group.append(title);
    for (const [key, text] of options) {
      const control = document.createElement('button');
      control.type = 'button';
      control.className = 'button';
      control.textContent = text;
      control.setAttribute('aria-pressed', String(key === value));
      control.addEventListener('click', () => {
        for (const sibling of group.querySelectorAll('button')) sibling.setAttribute('aria-pressed', String(sibling === control));
        onChange(key);
      });
      group.append(control);
    }
    return group;
  }

  function colorControl(layer, update) {
    const row = document.createElement('div');
    row.className = 'layer-color';
    const inherit = document.createElement('label');
    inherit.className = 'pantry-check';
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = !layer.color;
    inherit.append(check, document.createTextNode('Usar el color global'));
    const picker = document.createElement('input');
    picker.type = 'color';
    picker.value = (layer.color ?? ui.current().color).toLowerCase();
    picker.disabled = !layer.color;
    picker.setAttribute('aria-label', 'Color de esta capa');
    check.addEventListener('change', () => {
      picker.disabled = check.checked;
      update({ color: check.checked ? null : picker.value.toUpperCase() });
    });
    picker.addEventListener('input', () => update({ color: picker.value.toUpperCase() }));
    row.append(inherit, picker);
    return row;
  }

  function layerBody(layer, index) {
    const body = document.createElement('div');
    body.className = 'layer-body';
    const update = patch => {
      const next = layers();
      Object.assign(next[index], patch);
      if (next[index].type === 'particles' && next[index].sizeMin > next[index].sizeMax) {
        if ('sizeMin' in patch) next[index].sizeMax = next[index].sizeMin;
        else next[index].sizeMin = next[index].sizeMax;
      }
      commit(next);
      const swatch = document.querySelector('[data-layer="' + layer.id + '"] .layer-swatch');
      if (swatch && 'color' in patch) swatch.style.setProperty('--layer-color', patch.color ?? ui.current().color);
    };
    const grid = document.createElement('div');
    grid.className = 'layer-params';
    const prefix = 'layer-' + layer.id + '-';
    if (layer.type === 'folds') {
      const current = ui.current();
      for (const [key, label, min, max, step] of foldParams) {
        grid.append(paramControl(prefix + key, label, current[key], min, max, step, value => ui.update({ [key]: value })));
      }
      grid.append(paramControl(prefix + 'glow', 'Glow propio', current.glowIntensity, 0, 1, 0.01, value => {
        ui.update({ glowIntensity: value });
        update({ glow: value });
        syncSlider('shader-glow-intensity', value * 100, '%');
      }));
    } else {
      for (const [key, label, min, max, step, fallback] of params[layer.type]) {
        if (layer.type === 'particles' && key === 'sharpness') {
          // Las partículas guardan "suavidad": Nitidez es su inverso.
          grid.append(paramControl(prefix + key, label, Math.round((1 - layer.softness) * 100) / 100, 0, 1, 0.01, value => update({ softness: 1 - value })));
          continue;
        }
        grid.append(paramControl(prefix + key, label, layer[key] ?? fallback ?? min, min, max, step, value => update({ [key]: value })));
      }
      grid.append(paramControl(prefix + 'glow', 'Glow propio', layer.glow, 0, 1, 0.01, value => update({ glow: value })));
    }
    grid.append(paramControl(prefix + 'intensity', 'Intensidad', layer.intensity, 0, 2, 0.01, value => update({ intensity: value })));
    body.append(grid);
    if (layer.type === 'orb') body.append(choiceControl('Modo', orbModes, layer.mode, mode => update({ mode })));
    if (layer.type !== 'folds') {
      body.append(choiceControl('Dirección', [[1, 'Horaria / adelante'], [-1, 'Antihoraria / atrás']], layer.direction ?? 1, direction => update({ direction })));
    }
    body.append(colorControl(layer, update));
    return body;
  }

  function renderLayers() {
    const list = $('layer-list');
    if (!list) return;
    const all = layers();
    for (const button of document.querySelectorAll('[data-add-layer]')) button.disabled = all.length >= 12;
    list.replaceChildren(...all.map((layer, index) => {
      const item = document.createElement('li');
      item.className = 'layer-card' + (layer.enabled ? '' : ' is-off');
      item.dataset.layer = layer.id;
      const head = document.createElement('div');
      head.className = 'layer-head';
      const swatch = document.createElement('span');
      swatch.className = 'layer-swatch';
      swatch.setAttribute('aria-hidden', 'true');
      swatch.style.setProperty('--layer-color', layer.color ?? ui.current().color);
      const open = expanded.has(layer.id);
      const title = document.createElement('button');
      title.type = 'button';
      title.className = 'layer-title';
      title.setAttribute('aria-expanded', String(open));
      title.innerHTML = '<strong></strong><small></small>';
      title.querySelector('strong').textContent = typeNames[layer.type] + (layer.type === 'folds' ? '' : ' ' + (all.slice(0, index + 1).filter(row => row.type === layer.type).length));
      title.querySelector('small').textContent = layer.enabled ? (open ? 'Tocá para cerrar' : 'Tocá para ajustar') : 'Apagada';
      title.addEventListener('click', () => {
        if (expanded.has(layer.id)) expanded.delete(layer.id);
        else expanded.add(layer.id);
        renderLayers();
      });
      const toggle = document.createElement('input');
      toggle.type = 'checkbox';
      toggle.className = 'appearance-switch';
      toggle.setAttribute('role', 'switch');
      toggle.checked = layer.enabled;
      toggle.setAttribute('aria-label', (layer.enabled ? 'Apagar ' : 'Encender ') + typeNames[layer.type]);
      toggle.addEventListener('change', () => {
        const next = layers();
        next[index].enabled = toggle.checked;
        commit(next, { immediate: true });
        renderLayers();
      });
      const tools = document.createElement('div');
      tools.className = 'layer-tools';
      tools.append(
        toolButton('Subir', 'm6 15 6-6 6 6', () => move(index, -1), index === 0),
        toolButton('Bajar', 'm6 9 6 6 6-6', () => move(index, 1), index === all.length - 1),
        toolButton('Duplicar', 'M8 8h11v11H8zM5 16V5h11', () => duplicate(index), layer.type === 'folds' || all.length >= 12),
        toolButton('Eliminar', 'M5 7h14M10 7V4h4v3m-7 0 1 13h8l1-13', () => remove(index), layer.type === 'folds')
      );
      head.append(swatch, title, toggle, tools);
      item.append(head);
      if (open) item.append(layerBody(layer, index));
      return item;
    }));
  }

  function move(index, step) {
    const next = layers();
    const [row] = next.splice(index, 1);
    next.splice(index + step, 0, row);
    commit(next, { immediate: true });
    renderLayers();
    $('layer-list').querySelector('[data-layer="' + row.id + '"] .layer-title')?.focus();
  }

  function duplicate(index) {
    const next = layers();
    const copy = { ...structuredClone(next[index]), id: newId(next[index].type) };
    next.splice(index + 1, 0, copy);
    commit(next, { immediate: true });
    expanded.add(copy.id);
    renderLayers();
    announce('Capa duplicada.');
  }

  function remove(index) {
    const next = layers();
    const [removed] = next.splice(index, 1);
    commit(next, { immediate: true });
    expanded.delete(removed.id);
    renderLayers();
    announce(typeNames[removed.type] + ' eliminada.');
  }

  for (const button of document.querySelectorAll('[data-add-layer]')) {
    button.addEventListener('click', () => {
      const next = layers();
      if (next.length >= 12) return;
      const layer = blank(button.dataset.addLayer);
      next.push(layer);
      commit(next, { immediate: true });
      expanded.add(layer.id);
      renderLayers();
      $('layer-list').querySelector('[data-layer="' + layer.id + '"] .layer-title')?.focus();
      announce(typeNames[layer.type] + ' agregada. Ajustala debajo.');
    });
  }

  function syncSlider(id, value, suffix) {
    const input = $(id);
    if (!input) return;
    input.value = String(Math.round(value));
    const output = $(id + '-value');
    if (output) output.value = input.value + suffix;
  }

  document.addEventListener('indep:visual-loaded', () => {
    renderPresets();
    renderLayers();
  });
  renderPresets();
  renderLayers();
})();
