(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const toggle = $('sidebar-toggle');
  const enabled = $('shader-enabled');
  const picker = $('shader-color');
  const hex = $('shader-hex');
  const opacity = $('shader-opacity');
  const luminosity = $('shader-luminosity');
  const glassColor = $('glass-color');
  const glassTints = [...document.querySelectorAll('[data-glass-tint]')];
  const glassSliders = [
    { key: 'glassOpacity', input: $('glass-opacity-input'), output: $('glass-opacity-value'), scale: 100, suffix: '%' },
    { key: 'glassBlur', input: $('glass-blur-input'), output: $('glass-blur-value'), scale: 1, suffix: ' px' },
    { key: 'glassBorderOpacity', input: $('glass-border-input'), output: $('glass-border-value'), scale: 100, suffix: '%' }
  ];
  const moreSliders = [
    ['shaderGrain', 'shader-grain', 100, '%'],
    ['textureOpacity', 'texture-opacity', 100, '%'],
    ['textureContrast', 'texture-contrast', 100, '%'],
    ['textureScale', 'texture-scale', 100, '%'],
    ['windowGrain', 'texture-grain', 100, '%'],
    ['backgroundTexture', 'texture-background', 100, '%'],
    ['backgroundTextureScale', 'shader-texture-scale', 100, '%'],
    ['shaderBlur', 'shader-blur', 1, ' px'],
    ['glowRadius', 'shader-glow-radius', 100, '%'],
    ['glowIntensity', 'shader-glow-intensity', 100, '%'],
    ['colorBlendStrength', 'shader-color-strength', 100, '%'],
    ['surfaceFloor', 'surface-floor', 100, '%'],
    ['surfaceBlur', 'surface-blur', 1, ' px']
  ].map(([key, id, scale, suffix]) => ({ key, input: $(id), output: $(id + '-value'), scale, suffix }));
  const textureEnabled = $('texture-enabled');
  const texturePick = $('texture-pick');
  const glassBlend = $('glass-texture-blend');
  const shaderBlend = $('shader-texture-blend');
  const glassBlendModes = new Set([...glassBlend.options].map(option => option.value));
  const defaultTextureLabel = 'Piedra oscura · 5.600 × 3.789';
  const defaults = Object.freeze({
    enabled: true, color: '#9F9FFE', opacity: 0.88, luminosity: 1, sidebarCollapsed: false,
    glassBg: '#08080A', glassOpacity: 0.1, glassBlur: 0, glassBorderOpacity: 0.02,
    waves: 2, sharpness: 1, trail: 1, curvature: 1, speed: 0.5, shaderGrain: 1,
    textureEnabled: true, textureAsset: null, textureName: null, textureOpacity: 0.02, textureScale: 0.2,
    textureBlendMode: 'normal', textureContrast: 0.5, windowGrain: 0.11,
    backgroundTexture: 0.85, backgroundTextureBlendMode: 3, backgroundTextureScale: 0.2,
    shaderBlur: 0, glowIntensity: 0.8, glowRadius: 0.1,
    // Fusión de color: neutra por defecto (Tintar en el shader, Normal en el vidrio) = aspecto actual.
    colorBlendMode: 7, colorBlendStrength: 0.63, glassBlendMode: 'normal',
    // Dark Glass: piso de legibilidad sobre el vidrio calibrado (no reemplaza sus valores guardados).
    surfaceFloor: 0.58, surfaceBlur: 14,
    // La estética calibrada es una sola capa: los pliegues de siempre, con el color global.
    shaderLayers: [{ id: 'pliegues', type: 'folds', enabled: true, intensity: 1, glow: 0.8, color: null }]
  });
  const shader = window.makeLiquidShader($('liquid-background'), message => {
    const status = $('shader-status');
    status.textContent = message;
    status.hidden = !message;
  });

  const textures = window.makeTextureLayers(message => {
    const status = $('texture-status');
    status.textContent = message;
    status.hidden = !message;
  }, shader.setTexture);
  let preferences = { ...defaults };
  let ready = false;
  let timer;
  let pending = {};
  let writesInProgress = 0;

  function normalizeColor(value) {
    if (typeof value !== 'string' || !/^#?[0-9a-f]{6}$/i.test(value.trim())) return null;
    return '#' + value.trim().replace(/^#/, '').toUpperCase();
  }

  function bounded(value, min, max, fallback) {
    return Number.isFinite(value) && value >= min && value <= max ? value : fallback;
  }

  let savedDefaults = null;

  function validLayers(value) {
    return Array.isArray(value) && value.length <= 12 && value.every(layer => layer && typeof layer.id === 'string' &&
      ['folds', 'line', 'orb', 'particles'].includes(layer.type) && typeof layer.enabled === 'boolean');
  }

  function load(saved, defaultsSaved) {
    ready = true;
    savedDefaults = defaultsSaved && typeof defaultsSaved === 'object' ? defaultsSaved : null;
    if (writesInProgress || Object.keys(pending).length) return;
    const asset = typeof saved?.textureAsset === 'string' && /^[a-f0-9]{64}\.(jpg|png|webp)$/.test(saved.textureAsset)
      ? saved.textureAsset : null;
    preferences = {
      enabled: typeof saved?.enabled === 'boolean' ? saved.enabled : defaults.enabled,
      color: normalizeColor(saved?.color) ?? defaults.color,
      opacity: bounded(saved?.opacity, 0, 1, defaults.opacity),
      luminosity: bounded(saved?.luminosity, 0, 1.5, defaults.luminosity),
      sidebarCollapsed: saved?.sidebarCollapsed === true,
      glassBg: normalizeColor(saved?.glassBg) ?? defaults.glassBg,
      glassOpacity: bounded(saved?.glassOpacity, 0, 1, defaults.glassOpacity),
      glassBlur: bounded(saved?.glassBlur, 0, 40, defaults.glassBlur),
      glassBorderOpacity: bounded(saved?.glassBorderOpacity, 0, 1, defaults.glassBorderOpacity),
      waves: Number.isInteger(saved?.waves) ? bounded(saved.waves, 1, 6, defaults.waves) : defaults.waves,
      sharpness: bounded(saved?.sharpness, 0, 1, defaults.sharpness),
      trail: bounded(saved?.trail, 0, 1, defaults.trail),
      curvature: bounded(saved?.curvature, 0, 1, defaults.curvature),
      speed: bounded(saved?.speed, 0, 2, defaults.speed),
      shaderGrain: bounded(saved?.shaderGrain, 0, 1, defaults.shaderGrain),
      textureEnabled: typeof saved?.textureEnabled === 'boolean' ? saved.textureEnabled : defaults.textureEnabled,
      textureAsset: asset,
      textureName: asset && typeof saved?.textureName === 'string' ? saved.textureName : null,
      textureOpacity: bounded(saved?.textureOpacity, 0, 1, defaults.textureOpacity),
      textureScale: bounded(saved?.textureScale, 0.2, 2.5, defaults.textureScale),
      textureBlendMode: glassBlendModes.has(saved?.textureBlendMode) ? saved.textureBlendMode : defaults.textureBlendMode,
      textureContrast: bounded(saved?.textureContrast, 0.5, 2, defaults.textureContrast),
      windowGrain: bounded(saved?.windowGrain, 0, 1, defaults.windowGrain),
      backgroundTexture: bounded(saved?.backgroundTexture, 0, 1, defaults.backgroundTexture),
      backgroundTextureBlendMode: Number.isInteger(saved?.backgroundTextureBlendMode)
        ? bounded(saved.backgroundTextureBlendMode, 0, 8, defaults.backgroundTextureBlendMode)
        : defaults.backgroundTextureBlendMode,
      backgroundTextureScale: bounded(saved?.backgroundTextureScale, 0.2, 2.5, defaults.backgroundTextureScale),
      shaderBlur: bounded(saved?.shaderBlur, 0, 50, defaults.shaderBlur),
      glowIntensity: bounded(saved?.glowIntensity, 0, 1, defaults.glowIntensity),
      glowRadius: bounded(saved?.glowRadius, 0, 1, defaults.glowRadius),
      colorBlendMode: Number.isInteger(saved?.colorBlendMode) ? bounded(saved.colorBlendMode, 0, 9, defaults.colorBlendMode) : defaults.colorBlendMode,
      colorBlendStrength: bounded(saved?.colorBlendStrength, 0, 1, defaults.colorBlendStrength),
      glassBlendMode: glassBlendModes.has(saved?.glassBlendMode) ? saved.glassBlendMode : defaults.glassBlendMode,
      surfaceFloor: bounded(saved?.surfaceFloor, 0, 0.9, defaults.surfaceFloor),
      surfaceBlur: bounded(saved?.surfaceBlur, 0, 40, defaults.surfaceBlur),
      shaderLayers: validLayers(saved?.shaderLayers) ? structuredClone(saved.shaderLayers) : structuredClone(defaults.shaderLayers)
    };
    paint();
    document.dispatchEvent(new CustomEvent('indep:visual-loaded'));
  }

  function glassTone(color, alpha) {
    const linear = color.slice(1).match(/../g).map(part => {
      const channel = parseInt(part, 16) / 255 * alpha + 0.065 * (1 - alpha);
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    const [r, g, b] = linear;
    return (r * 0.2126 + g * 0.7152 + b * 0.0722) >= 0.19 ? 'light' : 'dark';
  }

  function paintGlass() {
    const { glassBg, glassOpacity, glassBlur, glassBorderOpacity } = preferences;
    const root = document.documentElement;
    root.style.setProperty('--glass-bg', glassBg);
    root.style.setProperty('--glass-opacity', glassOpacity);
    root.style.setProperty('--glass-blur', glassBlur + 'px');
    root.style.setProperty('--glass-border-opacity', glassBorderOpacity);
    root.dataset.glassTone = glassTone(glassBg, Math.max(glassOpacity, preferences.surfaceFloor));
    // En celulares el desenfoque del lienzo se limita a 12 px (el filtro es caro para la GPU móvil).
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    root.style.setProperty('--shader-blur', (coarse ? Math.min(preferences.shaderBlur, 12) : preferences.shaderBlur) + 'px');
    root.style.setProperty('--surface-floor', preferences.surfaceFloor);
    root.style.setProperty('--surface-blur', preferences.surfaceBlur + 'px');
    glassColor.value = glassBg;
    $('glass-hex').value = glassBg;
    for (const tint of glassTints) tint.setAttribute('aria-pressed', String(tint.dataset.glassTint === glassBg));
    for (const slider of [...glassSliders, ...moreSliders]) {
      slider.input.value = String(Math.round(preferences[slider.key] * slider.scale));
      slider.output.value = slider.input.value + slider.suffix;
    }
  }

  function paint(keepHex = false) {
    const { sidebarCollapsed, enabled: active, color, opacity: alpha, luminosity: light } = preferences;
    document.body.dataset.sidebar = sidebarCollapsed ? 'compact' : 'full';
    const action = sidebarCollapsed ? 'Expandir barra lateral' : 'Contraer barra lateral';
    toggle.setAttribute('aria-expanded', String(!sidebarCollapsed));
    toggle.setAttribute('aria-label', action);
    toggle.title = action;
    enabled.checked = active;
    picker.value = color;
    if (!keepHex) {
      hex.value = color;
      hex.removeAttribute('aria-invalid');
    }
    opacity.value = String(Math.round(alpha * 100));
    luminosity.value = String(Math.round(light * 100));
    $('opacity-value').value = opacity.value + '%';
    $('luminosity-value').value = luminosity.value + '%';
    paintGlass();
    textureEnabled.checked = preferences.textureEnabled;
    glassBlend.value = preferences.textureBlendMode;
    shaderBlend.value = String(preferences.backgroundTextureBlendMode);
    $('shader-color-blend').value = String(preferences.colorBlendMode);
    $('glass-color-blend').value = preferences.glassBlendMode;
    $('texture-file').textContent = preferences.textureAsset
      ? preferences.textureName || 'Textura personalizada' : defaultTextureLabel;
    shader.apply(preferences);
    textures.apply(preferences);
  }

  function flush() {
    window.clearTimeout(timer);
    if (!ready || !Object.keys(pending).length) return;
    const changes = pending;
    pending = {};
    writesInProgress++;
    window.indep.setVisual(changes).catch(() => {
      window.indepUi?.announce('No se pudo guardar la apariencia.', true);
    }).finally(() => { writesInProgress--; });
  }

  function change(patch, { immediate = false, keepHex = false } = {}) {
    preferences = { ...preferences, ...patch };
    paint(keepHex);
    if (!ready) return;
    Object.assign(pending, patch);
    window.clearTimeout(timer);
    if (immediate) flush();
    else timer = window.setTimeout(flush, 210);
  }

  // Sin title nativo: con la barra expandida el texto ya está visible; contraída, tooltip de cristal.
  const navTooltip = document.createElement('div');
  navTooltip.className = 'nav-tooltip';
  navTooltip.popover = 'manual';
  navTooltip.setAttribute('aria-hidden', 'true');
  document.body.append(navTooltip);

  function hideNavTooltip() {
    if (navTooltip.matches(':popover-open')) navTooltip.hidePopover();
  }

  function showNavTooltip(item) {
    if (!preferences.sidebarCollapsed) return;
    navTooltip.textContent = item.querySelector('.nav-label').textContent.trim();
    if (!navTooltip.matches(':popover-open')) navTooltip.showPopover();
    const anchor = item.getBoundingClientRect();
    navTooltip.style.left = Math.round(anchor.right + 12) + 'px';
    navTooltip.style.top = Math.round(anchor.top + (anchor.height - navTooltip.offsetHeight) / 2) + 'px';
  }

  for (const item of document.querySelectorAll('.nav-item')) {
    item.removeAttribute('title');
    item.addEventListener('pointerenter', () => showNavTooltip(item));
    item.addEventListener('pointerleave', hideNavTooltip);
    item.addEventListener('focus', () => { if (item.matches(':focus-visible')) showNavTooltip(item); });
    item.addEventListener('blur', hideNavTooltip);
    item.addEventListener('click', hideNavTooltip);
  }
  document.addEventListener('keydown', event => { if (event.key === 'Escape') hideNavTooltip(); });
  $('main-navigation').addEventListener('scroll', hideNavTooltip, { passive: true });
  toggle.addEventListener('click', hideNavTooltip);
  toggle.addEventListener('click', () => change({ sidebarCollapsed: !preferences.sidebarCollapsed }, { immediate: true }));
  enabled.addEventListener('change', () => change({ enabled: enabled.checked }, { immediate: true }));
  picker.addEventListener('input', () => change({ color: picker.value.toUpperCase() }));
  picker.addEventListener('change', flush);
  $('shader-white').addEventListener('click', () => change({ color: defaults.color }, { immediate: true }));

  hex.addEventListener('input', () => {
    const color = normalizeColor(hex.value);
    if (color) {
      hex.removeAttribute('aria-invalid');
      change({ color }, { keepHex: true });
    } else hex.setAttribute('aria-invalid', 'true');
  });
  hex.addEventListener('blur', () => {
    paint();
    flush();
  });
  hex.addEventListener('keydown', event => {
    if (event.key === 'Enter') hex.blur();
  });

  opacity.addEventListener('input', () => change({ opacity: Number(opacity.value) / 100 }));
  luminosity.addEventListener('input', () => change({ luminosity: Number(luminosity.value) / 100 }));
  opacity.addEventListener('change', flush);
  luminosity.addEventListener('change', flush);

  for (const tint of glassTints) {
    tint.addEventListener('click', () => change({ glassBg: tint.dataset.glassTint }, { immediate: true }));
  }
  glassColor.addEventListener('input', () => change({ glassBg: glassColor.value.toUpperCase() }));
  glassColor.addEventListener('change', flush);
  for (const slider of [...glassSliders, ...moreSliders]) {
    slider.input.addEventListener('input', () => change({ [slider.key]: Number(slider.input.value) / slider.scale }));
    slider.input.addEventListener('change', flush);
  }

  textureEnabled.addEventListener('change', () => change({ textureEnabled: textureEnabled.checked }, { immediate: true }));
  glassBlend.addEventListener('change', () => change({ textureBlendMode: glassBlend.value }, { immediate: true }));
  shaderBlend.addEventListener('change', () => change({ backgroundTextureBlendMode: Number(shaderBlend.value) }, { immediate: true }));
  $('shader-color-blend').addEventListener('change', event => change({ colorBlendMode: Number(event.target.value) }, { immediate: true }));
  $('glass-color-blend').addEventListener('change', event => change({ glassBlendMode: event.target.value }, { immediate: true }));
  const restoreTexture = $('texture-restore');
  const resetAppearance = $('appearance-reset');

  texturePick.addEventListener('click', async () => {
    texturePick.disabled = true;
    restoreTexture.disabled = true;
    resetAppearance.disabled = true;
    try {
      const result = await window.indep.pickTexture();
      if (!result || !await textures.select(result.asset)) return;
      change({ textureAsset: result.asset, textureName: result.name, textureEnabled: true }, { immediate: true });
    } catch (error) {
      const status = $('texture-status');
      status.textContent = String(error.message ?? error).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
      status.hidden = false;
    } finally {
      texturePick.disabled = false;
      restoreTexture.disabled = false;
      resetAppearance.disabled = false;
    }
  });
  restoreTexture.addEventListener('click', () => change({ textureAsset: null, textureName: null }, { immediate: true }));
  // Restaura la estética guardada en modo admin; si no hay, la de fábrica. La barra lateral queda como está.
  function factoryOrSaved() {
    return { ...structuredClone(defaults), ...(savedDefaults ? structuredClone(savedDefaults) : {}) };
  }
  resetAppearance.addEventListener('click', () => {
    change({ ...factoryOrSaved(), sidebarCollapsed: preferences.sidebarCollapsed }, { immediate: true });
    document.dispatchEvent(new CustomEvent('indep:visual-loaded'));
    window.indepUi?.announce('Estética por defecto restaurada.');
  });

  window.visualUi = {
    load,
    current: () => preferences,
    update: (patch, options) => change(patch, options),
    defaults: () => factoryOrSaved(),
    factory: () => structuredClone(defaults),
    hasSavedDefaults: () => Boolean(savedDefaults),
    rememberDefaults: values => { savedDefaults = structuredClone(values); }
  };
})();
