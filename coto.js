(() => {
  'use strict';

  // Buscador de Coto Digital. La consulta corre en el proceso local (sin CORS) y queda en caché.
  const kit = () => window.pantryKit;
  const sizeLabel = content => {
    if (!content) return null;
    if (content.unit === 'units') return content.qty + ' u.';
    const big = content.qty >= 1000;
    const value = big ? content.qty / 1000 : content.qty;
    return kit().quantityFormat.format(value) + ' ' + (content.unit === 'g' ? (big ? 'kg' : 'g') : (big ? 'l' : 'ml'));
  };

  function cotoData(item) {
    return { id: item.id, name: item.name, image: item.image, listMinor: item.listMinor, promo: item.promo, updatedAt: new Date().toISOString() };
  }

  function prefillFrom(item) {
    const content = item.content;
    const unit = !content ? 'units' : content.unit === 'g' ? (content.qty >= 1000 ? 'kg' : 'g') : content.unit === 'ml' ? (content.qty >= 1000 ? 'l' : 'ml') : 'units';
    const qty = !content ? 1 : ['kg', 'l'].includes(unit) ? content.qty / 1000 : content.qty;
    return {
      name: item.name.slice(0, 100), brand: item.brand ? item.brand.slice(0, 60) : '', ingredient: item.category ? item.category.slice(0, 60) : '',
      unit, packQtyMilli: Math.round(qty * 1000), packPriceArsMinor: item.listMinor, ean: item.ean ?? '', coto: cotoData(item)
    };
  }

  function open({ mode = 'browse', product = null, opener = null, onExtra = null } = {}) {
    const { el, button, editor, money, failureMessage, cotoThumb } = kit();
    let results = [];
    let size = '';
    let sort = 'relevance';
    const search = el('div', 'coto-search');
    const input = el('input');
    input.type = 'search';
    input.maxLength = 80;
    input.placeholder = 'Ej.: arroz, yerba, leche';
    input.value = product ? (product.ingredientName ?? product.name) : '';
    input.setAttribute('aria-label', 'Buscar en Coto Digital');
    const go = button('Buscar', () => run(), 'button primary');
    search.append(input, go);
    const status = el('p', 'pantry-form-hint coto-status');
    status.setAttribute('aria-live', 'polite');
    const tools = el('div', 'coto-tools');
    const sizes = el('div', 'coto-sizes');
    sizes.setAttribute('role', 'group');
    sizes.setAttribute('aria-label', 'Filtrar por tamaño');
    // Orden a la vista (sin menús escondidos): más baratos primero, por kg/litro, más caros y solo con promo.
    let promoOnly = false;
    const order = el('div', 'coto-order');
    order.setAttribute('role', 'group');
    order.setAttribute('aria-label', 'Ordenar resultados');
    const sortButtons = [['relevance', 'Relevancia'], ['price', 'Más baratos'], ['base', 'Más baratos por kg/litro'], ['priceDesc', 'Más caros']]
      .map(([key, label]) => {
        const chip = button(label, () => {
          sort = key;
          for (const node of sortButtons) node.setAttribute('aria-pressed', String(node === chip));
          render();
        }, 'coto-chip coto-sort');
        chip.setAttribute('aria-pressed', String(key === sort));
        return chip;
      });
    const promo = button('Solo con promo', () => {
      promoOnly = !promoOnly;
      promo.setAttribute('aria-pressed', String(promoOnly));
      render();
    }, 'coto-chip coto-promo');
    promo.setAttribute('aria-pressed', 'false');
    order.append(...sortButtons, promo);
    tools.append(order, sizes);
    tools.hidden = true;
    const list = el('ul', 'coto-results');
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter') {
        event.preventDefault();
        run();
      }
    });

    async function act(item, action) {
      try {
        if (action === 'create') {
          window.pantryUi.newProductFrom(prefillFrom(item), opener);
          return;
        }
        let next;
        if (action === 'extra') {
          next = await window.indep.applyShopping({ kind: 'save-extra', name: item.name.slice(0, 120), packs: 1, priceMinor: item.listMinor,
            promo: item.promo ?? undefined, image: item.image ?? undefined });
        } else {
          next = await window.indep.applyPantry({ kind: 'coto-price', id: product.id, coto: cotoData(item), updatePrice: action === 'price' });
        }
        window.indepUi.accept(next);
        window.indepUi.announce(action === 'extra' ? item.name + ' agregado a Extras y varios.' : action === 'price'
          ? 'Precio de ' + product.name + ' actualizado desde Coto. El anterior queda en el historial.' : product.name + ' vinculado con Coto.');
        if (action !== 'extra') kit().dialog.close();
        onExtra?.();
      } catch (error) {
        status.textContent = failureMessage(error);
      }
    }

    function render() {
      const visible = results.filter(item => (!size || sizeLabel(item.content) === size) && (!promoOnly || item.promo));
      const sorted = sort === 'price' ? visible.toSorted((a, b) => a.listMinor - b.listMinor)
        : sort === 'priceDesc' ? visible.toSorted((a, b) => b.listMinor - a.listMinor)
        : sort === 'base' ? visible.toSorted((a, b) => Number(a.perBaseUnit === 'unidad') - Number(b.perBaseUnit === 'unidad') ||
          (a.perBaseMinor ?? Infinity) - (b.perBaseMinor ?? Infinity)) : visible;
      const weighed = sorted.filter(item => item.perBaseMinor && item.perBaseUnit !== 'unidad');
      const best = (weighed.length ? weighed : sorted.filter(item => item.perBaseMinor)).reduce((min, item) => !min || item.perBaseMinor < min.perBaseMinor ? item : min, null);
      list.replaceChildren(...sorted.map(item => {
        const row = el('li', 'coto-row' + (item === best ? ' is-best' : ''));
        row.append(item.image ? cotoThumb(item.image) : el('span', 'coto-thumb is-empty'));
        const info = el('div', 'coto-info');
        info.append(el('strong', '', item.name));
        const meta = [item.brand, sizeLabel(item.content)].filter(Boolean).join(' · ');
        if (meta) info.append(el('small', 'pantry-meta', meta));
        if (item.promo) info.append(el('span', 'variant-promo', item.promo));
        const price = el('div', 'coto-price');
        price.append(el('strong', '', money(item.listMinor)));
        if (item.perBaseMinor) price.append(el('small', 'pantry-meta', money(item.perBaseMinor) + ' / ' + item.perBaseUnit));
        if (item === best) price.append(el('span', 'compare-badge', 'Mejor $/' + item.perBaseUnit));
        const actions = el('div', 'coto-actions');
        if (mode === 'link') {
          actions.append(button('Usar este precio', () => act(item, 'price'), 'button primary'), button('Solo vincular', () => act(item, 'link'), 'bare'));
        } else if (mode === 'extra') {
          actions.append(button('Agregar a extras', () => act(item, 'extra'), 'button primary'));
        } else {
          actions.append(button('Crear producto', () => act(item, 'create'), 'button primary'), button('A extras', () => act(item, 'extra'), 'bare'));
        }
        row.append(info, price, actions);
        return row;
      }));
      if (!sorted.length && results.length) list.append(el('li', 'empty', 'No hay resultados con esos filtros.'));
    }

    function renderSizes() {
      const labels = [...new Set(results.map(item => sizeLabel(item.content)).filter(Boolean))].slice(0, 12);
      sizes.replaceChildren(...['', ...labels].map(label => {
        const chip = button(label || 'Todos', () => {
          size = label;
          for (const node of sizes.children) node.setAttribute('aria-pressed', String(node === chip));
          render();
        }, 'coto-chip');
        chip.setAttribute('aria-pressed', String(label === size));
        return chip;
      }));
    }

    async function run() {
      const term = input.value.trim();
      if (term.length < 2) {
        status.textContent = 'Escribí al menos 2 letras.';
        return;
      }
      go.disabled = true;
      status.textContent = 'Buscando en Coto Digital…';
      try {
        const found = await window.indep.cotoSearch(term);
        results = found.items;
        size = '';
        const minutes = Math.max(0, Math.round((Date.now() - found.savedAt) / 60000));
        status.textContent = results.length + (results.length === 1 ? ' resultado' : ' resultados') +
          (found.source === 'live' ? ' · precios de hoy' : found.source === 'stale' ? ' · sin conexión: precios guardados hace ' + minutes + ' min'
            : ' · guardados hace ' + minutes + ' min');
        tools.hidden = !results.length;
        renderSizes();
        render();
      } catch (error) {
        status.textContent = failureMessage(error);
      } finally {
        go.disabled = false;
      }
    }

    const title = mode === 'link' ? 'Precio de Coto · ' + product.name : mode === 'extra' ? 'Agregar desde Coto' : 'Buscar en Coto Digital';
    editor(title, opener, [search, status, tools, list], 'Cerrar', () => null, '', current => {
      current.closest('dialog').classList.add('is-wide');
      current.closest('dialog').addEventListener('close', () => current.closest('dialog').classList.remove('is-wide'), { once: true });
      input.focus();
      if (input.value) run();
    });
  }

  window.indepCoto = { open, prefillFrom };
})();
