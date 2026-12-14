(() => {
  'use strict';

  // 24 colores con saturación alta y luminancia media-alta, pensados para leerse sobre vidrio oscuro.
  const colors = [
    ['Rojo', '#FF4D5E'], ['Coral', '#FF7A66'], ['Naranja', '#FF9447'], ['Ámbar', '#FFB627'],
    ['Dorado', '#E9C84A'], ['Lima', '#B5E550'], ['Verde', '#5BD67A'], ['Esmeralda', '#23C483'],
    ['Menta', '#5FE3C0'], ['Turquesa', '#22C7C7'], ['Cian', '#3DD6F5'], ['Celeste', '#6BB8FF'],
    ['Cobalto', '#3D7BFF'], ['Índigo', '#6A6CFF'], ['Violeta', '#9B6BFF'], ['Púrpura', '#C25BF5'],
    ['Magenta', '#F04FD8'], ['Rosa', '#FF6FA8'], ['Frambuesa', '#E8457F'], ['Terracota', '#D9734E'],
    ['Arena', '#D8BE8C'], ['Gris frío', '#9AA7B8'], ['Gris cálido', '#B5A898'], ['Plata', '#D5D9E2']
  ].map(([name, hex]) => ({ name, hex }));
  const valid = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
  let pickers = 0;

  function rgb(hex) {
    const value = parseInt(hex.slice(1), 16);
    return [value >> 16 & 255, value >> 8 & 255, value & 255].join(' ');
  }

  function paint(element, hex) {
    if (valid(hex)) {
      element.style.setProperty('--tag-rgb', rgb(hex));
      element.dataset.tagged = 'true';
    } else {
      element.style.removeProperty('--tag-rgb');
      delete element.dataset.tagged;
    }
    return element;
  }

  function nameOf(hex) {
    return colors.find(color => color.hex === hex?.toUpperCase())?.name ?? (valid(hex) ? 'Color libre ' + hex.toUpperCase() : 'Sin color');
  }

  // Selector: grupo de radios (24 muestras + sin color + libre). Envía el HEX en el campo `name`.
  function picker(name, value, legendText = 'Color') {
    const id = 'palette-' + ++pickers;
    const current = valid(value) ? value.toUpperCase() : '';
    const inPalette = colors.some(color => color.hex === current);
    const box = document.createElement('fieldset');
    box.className = 'palette-picker';
    const legend = document.createElement('legend');
    legend.textContent = legendText;
    const status = document.createElement('span');
    status.className = 'palette-current';
    legend.append(status);
    const grid = document.createElement('div');
    grid.className = 'palette-swatches';

    function swatch(label, hex, className) {
      const wrap = document.createElement('label');
      wrap.className = 'palette-swatch' + (className ? ' ' + className : '');
      wrap.title = label;
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = name;
      input.value = hex;
      input.checked = hex === current || (hex === '' && !current);
      input.setAttribute('aria-label', label);
      const chip = document.createElement('span');
      chip.className = 'palette-chip';
      chip.setAttribute('aria-hidden', 'true');
      if (hex) chip.style.setProperty('--tag-rgb', rgb(hex));
      wrap.append(input, chip);
      return { wrap, input, chip };
    }

    grid.append(swatch('Sin color', '', 'is-none').wrap, ...colors.map(color => swatch(color.name, color.hex).wrap));
    const custom = swatch('Color libre', inPalette ? '' : current, 'is-custom');
    custom.input.checked = Boolean(current) && !inPalette;
    if (!custom.input.value) custom.input.disabled = true;
    const free = document.createElement('label');
    free.className = 'palette-free';
    free.htmlFor = id;
    free.textContent = 'Libre';
    const freeInput = document.createElement('input');
    freeInput.type = 'color';
    freeInput.id = id;
    freeInput.value = (current || '#9B6BFF').toLowerCase();
    freeInput.setAttribute('aria-label', 'Elegir un color libre');
    freeInput.addEventListener('input', () => {
      const hex = freeInput.value.toUpperCase();
      custom.input.disabled = false;
      custom.input.value = hex;
      custom.chip.style.setProperty('--tag-rgb', rgb(hex));
      custom.input.checked = true;
      custom.input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    if (current && !inPalette) custom.chip.style.setProperty('--tag-rgb', rgb(current));
    grid.append(custom.wrap);
    const tools = document.createElement('div');
    tools.className = 'palette-tools';
    tools.append(free, freeInput);

    function describe() {
      const checked = box.querySelector('input[type="radio"]:checked');
      status.textContent = ' · ' + nameOf(checked?.value);
    }
    box.addEventListener('change', describe);
    box.append(legend, grid, tools);
    describe();
    return box;
  }

  window.indepPalette = { colors, rgb, paint, picker, nameOf, valid };
})();
