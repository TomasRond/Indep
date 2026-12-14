(() => {
  'use strict';

  // Adaptación móvil (< 768 px): barra inferior, cajones deslizables, Simulador por día y accesos desde el ícono de la PWA.
  const mobile = window.matchMedia('(max-width: 767px)');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const $ = selector => document.querySelector(selector);
  const icons = {
    home: '<path d="M9.5 21h-6V10.4L12 3l8.5 7.4V21h-6"/><path d="M9.5 21v-6.6h5V21"/>',
    agenda: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M7 3v4m10-4v4"/>',
    pantry: '<path d="M3 8h18v11.5H3z"/><path d="M3 8l2-4h14l2 4"/><path d="M9 12h6"/>',
    cart: '<path d="M3 4h2.2l2.3 11.2h10.8L20.5 7H6.4"/><circle cx="9" cy="19.5" r="1.4"/><circle cx="17" cy="19.5" r="1.4"/>',
    simulator: '<rect x="3" y="4.5" width="18" height="15" rx="1.5"/><path d="M3 9.5h18"/><path d="M7 14h2m3 0h2m3 0h2"/>',
    more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>'
  };
  const items = [
    ['home', 'Inicio', 'home'], ['agenda', 'Agenda', 'agenda'], ['pantry', 'Despensa', 'pantry'],
    ['shopping', 'Compras', 'cart'], ['simulator', 'Simulador', 'simulator'], ['more', 'Más', 'more']
  ];
  const moreRoutes = [['goals', 'Objetivos'], ['history', 'Movimientos'], ['expenses', 'Gastos'], ['settings', 'Ajustes y apariencia']];
  const svg = name => '<svg viewBox="0 0 24 24" aria-hidden="true">' + icons[name] + '</svg>';

  // —— Barra inferior fija (zona del pulgar) ——
  const bar = document.createElement('nav');
  bar.className = 'bottom-nav';
  bar.setAttribute('aria-label', 'Secciones');
  bar.innerHTML = items.map(([key, label, icon]) =>
    '<button type="button" class="bottom-item" data-mobile="' + key + '">' + svg(icon) + '<span>' + label + '</span></button>').join('');
  document.body.append(bar);

  const sheet = document.createElement('dialog');
  sheet.className = 'more-sheet';
  sheet.setAttribute('aria-label', 'Más secciones');
  sheet.innerHTML = '<div class="sheet-handle" aria-hidden="true"></div><h2 class="more-title">Más</h2><div class="more-list">' +
    moreRoutes.map(([route, label]) => '<button type="button" class="more-item" data-route="' + route + '">' + label + '</button>').join('') + '</div>';
  document.body.append(sheet);

  function go(route) {
    document.querySelector('[data-view="' + route + '"]')?.click();
  }

  function openShopping() {
    go('pantry');
    window.pantryUi?.showState('list');
    activeKey = 'shopping';
    paint();
  }

  let activeKey = 'home';
  function currentRoute() {
    return document.querySelector('main > .view:not([hidden])')?.id ?? 'home';
  }

  function paint() {
    const route = currentRoute();
    if (activeKey !== 'shopping' || route !== 'pantry') activeKey = moreRoutes.some(([key]) => key === route) ? 'more' : route;
    for (const button of bar.querySelectorAll('.bottom-item')) {
      const on = button.dataset.mobile === activeKey;
      button.classList.toggle('is-active', on);
      if (on) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
  }

  bar.addEventListener('click', event => {
    const button = event.target.closest('.bottom-item');
    if (!button) return;
    navigator.vibrate?.(8);
    const key = button.dataset.mobile;
    if (key === 'more') {
      sheet.showModal();
      return;
    }
    if (key === 'shopping') {
      openShopping();
      return;
    }
    activeKey = key;
    go(key);
    paint();
  });
  sheet.addEventListener('click', event => {
    const target = event.target.closest('[data-route]');
    if (target) {
      sheet.close();
      activeKey = 'more';
      go(target.dataset.route);
      paint();
    } else if (event.target === sheet) sheet.close();
  });
  document.querySelector('.pantry-states')?.addEventListener('click', () => {
    activeKey = document.querySelector('#pantry-tab-list')?.getAttribute('aria-selected') === 'true' ? 'shopping' : 'pantry';
    paint();
  });
  document.addEventListener('click', event => { if (event.target.closest('[data-view]')) setTimeout(paint, 0); });

  // —— Cajones inferiores: cualquier diálogo se cierra deslizando hacia abajo desde su parte superior ——
  function draggable(dialog) {
    if (dialog.dataset.sheet) return;
    dialog.dataset.sheet = 'on';
    let startY = null;
    let delta = 0;
    dialog.addEventListener('pointerdown', event => {
      if (!mobile.matches || event.pointerType === 'mouse') return;
      const box = dialog.getBoundingClientRect();
      // Solo desde la franja superior (manija y título) o si el contenido ya está arriba de todo.
      if (event.clientY - box.top > 72 && dialog.scrollTop > 0) return;
      if (event.target.closest('input, select, textarea, [contenteditable], input[type="range"]')) return;
      startY = event.clientY;
      delta = 0;
    });
    dialog.addEventListener('pointermove', event => {
      if (startY === null) return;
      delta = Math.max(0, event.clientY - startY);
      if (delta > 6) dialog.style.transform = 'translateY(' + delta + 'px)';
    });
    const end = () => {
      if (startY === null) return;
      startY = null;
      dialog.style.transform = '';
      if (delta > 110) {
        dialog.querySelector('[data-close], #pantry-close, #agenda-close, .icon-button[aria-label="Cerrar"]')?.click();
        if (dialog.open) dialog.close();
      }
    };
    dialog.addEventListener('pointerup', end);
    dialog.addEventListener('pointercancel', end);
  }
  const watch = () => document.querySelectorAll('dialog').forEach(draggable);
  watch();
  new MutationObserver(watch).observe(document.body, { childList: true });

  // —— Simulador en el celular: una pestaña por día (Lun a Dom), deslizable con el dedo ——
  const days = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
  const todayIndex = (new Date().getDay() + 6) % 7 + 1;
  let simDay = todayIndex;
  const simulator = document.querySelector('#simulator');
  const tabs = document.createElement('div');
  tabs.className = 'sim-day-tabs';
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', 'Día de la semana');
  tabs.innerHTML = days.map((day, index) => '<button type="button" role="tab" data-day="' + (index + 1) + '">' + day + '</button>').join('');

  function applyDay(focus = false) {
    const grid = simulator?.querySelector('#simulator-grid');
    if (!grid) return;
    if (!tabs.isConnected) grid.before(tabs);
    grid.dataset.mobileDay = String(simDay);
    for (const tab of tabs.querySelectorAll('[data-day]')) {
      const on = Number(tab.dataset.day) === simDay;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      if (on && focus) tab.focus();
    }
  }

  tabs.addEventListener('click', event => {
    const tab = event.target.closest('[data-day]');
    if (!tab) return;
    simDay = Number(tab.dataset.day);
    applyDay();
  });
  tabs.addEventListener('keydown', event => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    simDay = (simDay - 1 + step + 7) % 7 + 1;
    applyDay(true);
  });
  // Deslizar la grilla hacia los costados cambia de día.
  let swipe = null;
  simulator?.addEventListener('pointerdown', event => {
    if (!mobile.matches || !event.target.closest('#simulator-grid') || event.pointerType === 'mouse') return;
    swipe = { x: event.clientX, y: event.clientY };
  });
  simulator?.addEventListener('pointerup', event => {
    if (!swipe) return;
    const dx = event.clientX - swipe.x;
    const dy = event.clientY - swipe.y;
    swipe = null;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
    simDay = (simDay - 1 + (dx < 0 ? 1 : -1) + 7) % 7 + 1;
    applyDay();
    if (!reduced.matches) simulator.querySelector('#simulator-grid')?.animate(
      [{ opacity: .4, transform: 'translateX(' + (dx < 0 ? 18 : -18) + 'px)' }, { opacity: 1, transform: 'none' }],
      { duration: 220, easing: 'cubic-bezier(.22,1,.36,1)' });
  });

  // —— Accesos desde el ícono instalado: ?vista=agenda|compras|objetivos y ?accion=gasto ——
  let launched = false;
  function launch() {
    if (launched) return;
    launched = true;
    const params = new URLSearchParams(location.search);
    const view = params.get('vista');
    if (view === 'compras') openShopping();
    else if (['agenda', 'pantry', 'simulator', 'goals', 'history'].includes(view)) go(view);
    if (params.get('accion') === 'gasto') setTimeout(() => window.indepUi?.openFinance('expense'), 150);
    if (params.has('vista') || params.has('accion') || params.has('origen')) history.replaceState(null, '', location.pathname);
  }

  window.mobileUi = {
    render() {
      applyDay();
      paint();
      launch();
    }
  };
  // La pastilla de Drive flota arriba a la derecha en el celular (la barra lateral no existe ahí).
  const pill = document.querySelector('#sync-pill');
  const pillHome = pill?.parentElement;
  function placePill() {
    if (!pill) return;
    if (mobile.matches) {
      pill.classList.add('is-floating');
      document.body.append(pill);
    } else {
      pill.classList.remove('is-floating');
      pillHome?.prepend(pill);
    }
  }
  placePill();
  mobile.addEventListener('change', () => {
    placePill();
    paint();
  });
})();
