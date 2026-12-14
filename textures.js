(() => {
  'use strict';

  const controls = 'input:not([type="hidden"]), select';

  function wrapField(input) {
    if (!input.parentElement || input.parentElement.classList.contains('texture-field')) return;
    const shell = document.createElement('span');
    shell.className = 'texture-field';
    shell.dataset.kind = ['checkbox', 'radio', 'range', 'color'].includes(input.type) ? input.type : 'field';
    const focused = input === document.activeElement;
    input.before(shell);
    shell.append(input);
    if (focused) input.focus({ preventScroll: true });
  }

  function wrapFields(root) {
    if (root.matches?.(controls)) wrapField(root);
    root.querySelectorAll?.(controls).forEach(wrapField);
  }

  wrapFields(document);
  new MutationObserver(records => {
    for (const record of records) {
      for (const node of record.addedNodes) wrapFields(node);
    }
  }).observe(document.body, { childList: true, subtree: true });

  window.makeTextureLayers = function makeTextureLayers(notifyStatus, setShaderTexture) {
    const root = document.documentElement;
    const grainMix = document.getElementById('glass-grain-mix');
    const tintFlood = document.getElementById('glass-tint-flood');
    const tintBlend = document.getElementById('glass-tint-blend');
    const baseTextureWidth = 1400;
    const grainStrength = 1;
    let requested;
    let requestNumber = 0;

    async function select(asset) {
      const ticket = ++requestNumber;
      requested = asset;
      try {
        // Copia de 2048 px servida por indep-asset:// (se decodifica en milisegundos y se comparte con CSS).
        const { url, missing } = await window.indep.textureInfo(asset);
        const image = new Image();
        image.crossOrigin = 'anonymous';
        image.decoding = 'async';
        image.src = url;
        await image.decode();
        if (ticket !== requestNumber) return false;
        root.style.setProperty('--texture-image', 'url("' + url + '")');
        setShaderTexture(image);
        notifyStatus(missing ? 'La textura personalizada ya no está disponible. Se está usando la textura de piedra.' : '');
        return !missing;
      } catch (error) {
        if (ticket === requestNumber) {
          requested = undefined;
          notifyStatus('No se pudo abrir la textura.');
          throw error;
        }
        return false;
      }
    }

    return {
      select,
      apply(preferences) {
        root.style.setProperty('--ui-texture-opacity', preferences.textureEnabled ? preferences.textureOpacity : 0);
        // Tamaño físico fijo: la veta tiene el mismo grano en un botón chico y en una tarjeta ancha.
        root.style.setProperty('--ui-texture-size', Math.round(preferences.textureScale * baseTextureWidth) + 'px');
        root.style.setProperty('--ui-texture-blend', preferences.textureBlendMode);
        root.style.setProperty('--ui-texture-contrast', preferences.textureContrast);
        const grain = preferences.windowGrain;
        grainMix.setAttribute('k2', String(grain * grainStrength));
        grainMix.setAttribute('k4', String(-grain * grainStrength / 2));
        // Tinte del vidrio con modo propio: en Normal sigue siendo el fondo del elemento (aspecto original).
        const tinted = preferences.glassBlendMode !== 'normal';
        root.dataset.glassBlend = preferences.glassBlendMode;
        tintFlood.setAttribute('flood-color', preferences.glassBg);
        tintFlood.setAttribute('flood-opacity', String(Math.max(preferences.glassOpacity, preferences.surfaceFloor ?? 0)));
        tintBlend.setAttribute('mode', preferences.glassBlendMode);
        const surface = [tinted && 'url(#glass-tint)', grain > 0 && 'url(#glass-grain)'].filter(Boolean).join(' ');
        root.style.setProperty('--ui-grain', surface || 'saturate(1)');
        root.style.setProperty('--ui-tint-grain', surface || 'none');
        root.style.setProperty('--ui-grain-only', grain > 0 ? 'url(#glass-grain)' : 'none');
        if (preferences.textureAsset !== requested) void select(preferences.textureAsset).catch(() => {});
      }
    };
  };
})();
