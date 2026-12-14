(() => {
  'use strict';

  const vertex = `
    attribute vec2 aPosition;
    void main() { gl_Position = vec4(aPosition, 0.0, 1.0); }
  `;
  const fragment = `
    precision highp float;
    #define MAX_LAYERS 12
    uniform float uClock;            // segundos propios de las capas (no dependen de la velocidad de los pliegues)
    uniform float uFoldsOn;
    uniform float uFoldsIntensity;
    uniform float uFoldsInherit;
    uniform vec3 uFoldsColor;
    uniform int uLayerCount;
    uniform vec4 uLayerA[MAX_LAYERS]; // tipo (1 onda, 2 orbe, 3 partículas), x, y, intensidad
    uniform vec4 uLayerB[MAX_LAYERS]; // parámetros de forma
    uniform vec4 uLayerC[MAX_LAYERS]; // movimiento y glow propio (w)
    uniform vec4 uLayerD[MAX_LAYERS]; // color rgb y w = 1 si hereda el color global
    uniform vec4 uLayerE[MAX_LAYERS]; // inclinación (rad), grosor, estela luminosa, reservado — en 0 no cambia nada
    uniform vec2 uResolution; // ventana visible, en píxeles de render
    uniform vec2 uOffset;     // overscan del desenfoque: se pinta fuera de la ventana sin re-encuadrar
    uniform float uTime;
    uniform float uPhaseOffset;
    uniform bool uEnabled;
    uniform vec3 uColor;
    uniform float uOpacity;
    uniform float uLuminosity;
    uniform int uWaveCount;
    uniform float uSharpness;
    uniform float uTrail;
    uniform float uCurvature;
    uniform float uSpeed;
    uniform float uGrain;
    uniform sampler2D uTexture;
    uniform vec2 uTextureSize;
    uniform float uTextureScale;
    uniform float uTextureOpacity;
    uniform int uTextureBlendMode;
    uniform float uGlowIntensity;
    uniform float uGlowSpread;
    uniform int uColorBlendMode;
    uniform float uColorStrength;

    // Photoshop blend equations per RGB channel: base = creases of the shader, blend = texture.
    float hardLight(float base, float blend) {
      return blend <= 0.5 ? 2.0 * base * blend : 1.0 - 2.0 * (1.0 - base) * (1.0 - blend);
    }

    float blendChannel(float base, float blend, int mode) {
      if (mode == 1) return base * blend;
      if (mode == 2) return 1.0 - (1.0 - base) * (1.0 - blend);
      if (mode == 3) return hardLight(blend, base);
      if (mode == 4) {
        // Photoshop Soft Light (not the W3C/PDF variant): keeps pure black at black.
        if (blend <= 0.5) return 2.0 * base * blend + base * base * (1.0 - 2.0 * blend);
        return 2.0 * base * (1.0 - blend) + sqrt(base) * (2.0 * blend - 1.0);
      }
      if (mode == 5) return hardLight(base, blend);
      if (mode == 6) {
        if (base == 0.0) return 0.0;
        if (blend == 1.0) return 1.0;
        return min(1.0, base / (1.0 - blend));
      }
      if (mode == 7) {
        if (base == 1.0) return 1.0;
        if (blend == 0.0) return 0.0;
        return 1.0 - min(1.0, (1.0 - base) / blend);
      }
      if (mode == 8) return abs(base - blend);
      return blend;
    }

    // Fusión del color elegido con la luminancia de los pliegues (incluye el glow).
    float luma(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }

    vec3 clipColor(vec3 c) {
      float l = luma(c);
      float low = min(min(c.r, c.g), c.b);
      float high = max(max(c.r, c.g), c.b);
      if (low < 0.0) c = l + (c - l) * l / max(l - low, 1e-5);
      if (high > 1.0) c = l + (c - l) * (1.0 - l) / max(high - l, 1e-5);
      return c;
    }

    vec3 colorize(float radiance) {
      vec3 base = vec3(radiance);
      vec3 blended;
      if (uColorBlendMode == 0) {
        blended = uColor * radiance; // Tintar: comportamiento original.
      } else if (uColorBlendMode == 9) {
        blended = clipColor(uColor + (radiance - luma(uColor))); // Color (HSL): tono del color, luminancia del pliegue.
      } else {
        int mode = uColorBlendMode == 1 ? 0 : uColorBlendMode;
        blended = vec3(blendChannel(radiance, uColor.r, mode), blendChannel(radiance, uColor.g, mode),
                       blendChannel(radiance, uColor.b, mode));
      }
      return uColorStrength >= 1.0 ? blended : mix(base, blended, uColorStrength);
    }

    vec3 textureBlend(vec3 base, vec2 frag) {
      if (uTextureOpacity == 0.0) return base;

      vec2 cover = uResolution / uTextureSize;
      cover /= max(cover.x, cover.y);
      vec2 uv = (frag / uResolution - 0.5) * cover / uTextureScale + 0.5;
      // Mirror the edges in UV space so non-power-of-two images tile in WebGL 1.
      uv = 1.0 - abs(mod(uv, 2.0) - 1.0);
      vec4 texel = texture2D(uTexture, uv);
      vec3 blended = vec3(blendChannel(base.r, texel.r, uTextureBlendMode),
                          blendChannel(base.g, texel.g, uTextureBlendMode),
                          blendChannel(base.b, texel.b, uTextureBlendMode));
      return mix(base, blended, uTextureOpacity * texel.a);
    }

    float grain(vec2 point) {
      return fract(52.9829189 * fract(dot(point, vec2(0.06711056, 0.00583715))));
    }

    float fold(float distance, float width, float pixel) {
      // Nitidez 100% = filo de un píxel (calibración original); hacia 0% el borde se abre
      // hasta 0.65 de alto de pantalla (~0.008 alrededor del 87%) para una transición sedosa.
      float softness = pow(1.0 - uSharpness, 2.2);
      float edge = mix(pixel * 0.65, 0.65, softness);
      float directionalEdge = smoothstep(-edge, edge * 0.85, distance);
      float depth = clamp(distance / width, 0.0, 1.0);
      float falloff = pow(1.0 - depth, mix(5.6, 1.38, uTrail));
      float crest = 1.0 - smoothstep(edge, max(edge * 2.0, width * 0.092), distance);
      return directionalEdge * (0.77 * falloff + 0.23 * crest * (1.0 - depth));
    }

    float hash(float n) { return fract(sin(n) * 43758.5453123); }

    // Onda de luz: B = (ángulo, curvatura, amplitud, nitidez), C = (velocidad con dirección, ancho, fase, glow).
    vec2 lineLayer(vec2 p, vec4 A, vec4 B, vec4 C, vec4 E, float pixel, float aspect) {
      vec2 q = p - vec2(A.y * aspect * 0.5, A.z * 0.5);
      float c = cos(B.x);
      float s = sin(B.x);
      vec2 r = vec2(c * q.x + s * q.y, -s * q.x + c * q.y);
      float freq = mix(1.2, 7.0, B.y);
      float t = uClock * C.x * 0.6 + C.z;
      float wave = B.z * 0.32 * (sin(freq * r.x + t) + 0.3 * sin(2.3 * freq * r.x - 0.7 * t + 1.3));
      float d = abs(r.y - wave);
      float edge = mix(pixel * 0.9, 0.08, pow(1.0 - B.w, 2.0));
      float body = E.y * 0.06;
      float core = 1.0 - smoothstep(body, body + edge + C.y * 0.012, d);
      float trail = exp(-max(d - body, 0.0) / (0.01 + C.y * 0.18 + E.z * 0.25)) * (0.5 + E.z * 0.4);
      return vec2(max(core, trail), max(d - body, 0.0));
    }

    // Orbe: B = (radio, modo 1 aro / 2 difuso / 3 foco, órbita, velocidad con dirección), C.x = nitidez.
    float orbDistance(vec2 p, vec2 center, float tilt) {
      vec2 q = p - center;
      q.y /= max(cos(tilt), 0.15);
      return length(q);
    }

    vec2 orbLayer(vec2 p, vec4 A, vec4 B, vec4 C, vec4 E, float pixel, float aspect) {
      float angle = uClock * B.w * 0.5;
      vec2 base = vec2(A.y * aspect * 0.5, A.z * 0.5);
      vec2 center = base + B.z * vec2(cos(angle), sin(angle));
      float d = orbDistance(p, center, E.x);
      float r = B.x * 0.5;
      float soft = pow(1.0 - C.x, 2.0);
      // Estela: copias que se desvanecen detrás del orbe sobre su órbita.
      float tail = 0.0;
      if (E.z > 0.001 && B.z > 0.0001) {
        float back = B.w >= 0.0 ? -1.0 : 1.0;
        for (int k = 1; k <= 5; ++k) {
          float a = angle + back * float(k) * 0.16;
          float dk = orbDistance(p, base + B.z * vec2(cos(a), sin(a)), E.x);
          tail += exp(-(dk * dk) / max(r * r, 0.0004) * 3.0) * (1.0 - float(k) / 6.0);
        }
        tail *= E.z * 0.45;
      }
      if (B.y < 1.5) {
        float ring = max(abs(d - r) - E.y * 0.04, 0.0);
        return vec2(max(1.0 - smoothstep(0.0, mix(pixel * 1.2, 0.05, soft) + 0.002, ring), tail), ring);
      }
      if (B.y < 2.5) return vec2(max(exp(-(d * d) / (r * r) * mix(5.0, 1.6, soft)), tail), max(d - r, 0.0));
      return vec2(max((1.0 - smoothstep(r * mix(0.85, 0.2, soft), r, d)) * 0.85 + exp(-d / max(r, 0.01)) * 0.25, tail), max(d - r, 0.0));
    }

    // Partículas: B = (cantidad, tamaño mínimo, tamaño máximo, área), C = (velocidad, suavidad, semilla, glow).
    float particleLayer(vec2 p, vec4 A, vec4 B, vec4 C, vec4 E, float aspect) {
      float ca = cos(E.x);
      float sa = sin(E.x);
      vec2 center = vec2(A.y * aspect * 0.5, A.z * 0.5);
      float sum = 0.0;
      for (int j = 0; j < 80; ++j) {
        if (float(j) >= B.x) break;
        float n = float(j) + C.z * 17.0;
        vec2 seed = vec2(hash(n * 1.7 + 1.3), hash(n * 3.1 + 7.9));
        float drift = fract(seed.y + uClock * C.x * 0.035 * (0.6 + seed.x));
        vec2 local = (vec2(seed.x, drift) - 0.5) * B.w * vec2(aspect, 1.0);
        local.x += sin(uClock * 0.4 * C.x + n) * 0.02 * B.w;
        vec2 position = center + vec2(ca * local.x - sa * local.y, sa * local.x + ca * local.y);
        float size = mix(B.y, B.z, hash(n * 5.3 + 2.1)) * (1.0 + E.y * 2.0);
        vec2 rel = p - position;
        vec2 along = vec2(ca * rel.x + sa * rel.y, -sa * rel.x + ca * rel.y);
        along.y /= 1.0 + E.z * 6.0;
        float d = length(along);
        sum += exp(-(d * d) / (size * size) * mix(9.0, 1.2, C.y)) * (0.75 + 0.25 * sin(uClock * 1.7 + n * 2.3));
      }
      return min(sum, 1.5);
    }

    void main() {
      if (!uEnabled) {
        gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
        return;
      }

      vec2 frag = gl_FragCoord.xy - uOffset;
      vec2 p = (frag - 0.5 * uResolution) / uResolution.y;
      float aspect = uResolution.x / uResolution.y;
      float span = min(aspect, 1.48);
      float pixel = 1.25 / uResolution.y;
      float t = (uPhaseOffset + uTime * uSpeed) * 0.155;
      float y = p.y;
      float curve = uCurvature / 0.65;
      float width = span * mix(0.095, 0.34, uTrail) / float(uWaveCount);

      float light = 0.0;
      float glow = 0.0;
      for (int i = 0; i < 6; ++i) {
        if (i >= uWaveCount || uFoldsOn < 0.5) break;
        float spine;
        float turn;
        float weight;
        if (i == 0) {
          spine = (uWaveCount == 1 ? 0.12 : 0.245) * aspect - 0.34 * y
                + curve * (0.17 * sin(2.95 * y + t + 0.72) + 0.054 * sin(5.9 * y - 0.52 * t));
          turn = 1.0;
          weight = 0.71 + 0.29 * smoothstep(-0.47, 0.29, y);
        } else if (i == 1) {
          spine = 0.025 * aspect + 0.24 * y
                + curve * (-0.146 * sin(3.88 * y - 0.83 * t + 1.0) + 0.033 * sin(6.0 * y + 0.4 * t));
          turn = -1.0;
          weight = 0.42 + 0.32 * (1.0 - smoothstep(0.0, 0.5, abs(y + 0.2)));
        } else if (i == 2) {
          spine = -0.295 * aspect - 0.18 * y + 0.102 * curve * sin(3.1 * y + t * 0.68 + 0.52);
          turn = 1.0;
          weight = 0.49 * smoothstep(-0.49, -0.01, y);
        } else {
          float index = float(i - 3);
          float signum = mod(index, 2.0) > 0.5 ? -1.0 : 1.0;
          spine = (-0.13 + 0.141 * index) * aspect + signum * y * (0.38 - 0.047 * index)
                + curve * (0.156 * sin((4.1 + index * 0.76) * y + signum * t + 2.5 * index)
                           + 0.034 * sin(5.7 * y - t * 0.47 + index));
          turn = signum;
          weight = 0.40 + 0.18 * cos(2.4 * y + index);
        }
        float distance = (p.x - spine) * turn;
        light = max(light, fold(distance, width, pixel) * weight);
        // Halo volumétrico: caída exponencial a ambos lados de la cresta; se suma al cruzarse.
        glow += exp(-abs(distance) * uGlowSpread) * weight;
      }

      // Pliegues calibrados: misma cuenta de siempre cuando la capa hereda el color y su intensidad es 1.
      float folds = (light + glow * uGlowIntensity * 0.75) * uFoldsIntensity * uFoldsOn;
      float inherited = uFoldsInherit > 0.5 ? folds : 0.0;
      vec3 own = uFoldsInherit > 0.5 ? vec3(0.0) : uFoldsColor * folds;
      for (int i = 0; i < MAX_LAYERS; ++i) {
        if (i >= uLayerCount) break;
        vec4 A = uLayerA[i];
        vec4 B = uLayerB[i];
        vec4 C = uLayerC[i];
        vec4 D = uLayerD[i];
        vec4 E = uLayerE[i];
        float shape;
        float halo;
        if (A.x < 1.5) {
          vec2 result = lineLayer(p, A, B, C, E, pixel, aspect);
          shape = result.x;
          halo = exp(-result.y * uGlowSpread);
        } else if (A.x < 2.5) {
          vec2 result = orbLayer(p, A, B, C, E, pixel, aspect);
          shape = result.x;
          halo = exp(-result.y * uGlowSpread);
        } else {
          shape = particleLayer(p, A, B, C, E, aspect);
          halo = shape * 0.6;
        }
        float value = (shape + halo * C.w * 0.75) * A.w;
        if (D.w > 0.5) inherited += value;
        else own += D.rgb * value;
      }

      float radiance = inherited * uOpacity * uLuminosity;
      float dither = (grain(gl_FragCoord.xy) - 0.5) * (0.68 / 255.0 + 0.138 * uGrain);
      radiance = clamp(radiance + dither * smoothstep(0.0, 0.18, radiance), 0.0, 1.0);
      vec3 color = colorize(radiance) + own * uOpacity * uLuminosity;
      gl_FragColor = vec4(textureBlend(min(color, vec3(1.0)), frag), 1.0);
    }
  `;

  function compile(gl, type, source) {
    const handle = gl.createShader(type);
    gl.shaderSource(handle, source);
    gl.compileShader(handle);
    if (!gl.getShaderParameter(handle, gl.COMPILE_STATUS)) {
      const message = gl.getShaderInfoLog(handle);
      gl.deleteShader(handle);
      throw new Error(message);
    }
    return handle;
  }

  function createContext(canvas) {
    const options = { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' };
    // WebGL2 permite mipmaps en texturas no potencia de dos: la piedra 4K se reduce sin aliasing.
    const gl = canvas.getContext('webgl2', options) || canvas.getContext('webgl', options);
    if (!gl) throw new Error('WebGL no está disponible.');
    const vert = compile(gl, gl.VERTEX_SHADER, vertex);
    const frag = compile(gl, gl.FRAGMENT_SHADER, fragment);
    const program = gl.createProgram();
    gl.attachShader(program, vert);
    gl.attachShader(program, frag);
    gl.linkProgram(program);
    gl.deleteShader(vert);
    gl.deleteShader(frag);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));

    gl.useProgram(program);
    const uniforms = ['uResolution', 'uOffset', 'uTime', 'uPhaseOffset', 'uEnabled', 'uColor', 'uOpacity', 'uLuminosity',
      'uWaveCount', 'uSharpness', 'uTrail', 'uCurvature', 'uSpeed', 'uGrain',
      'uTexture', 'uTextureSize', 'uTextureScale', 'uTextureOpacity', 'uTextureBlendMode',
      'uGlowIntensity', 'uGlowSpread', 'uColorBlendMode', 'uColorStrength',
      'uClock', 'uFoldsOn', 'uFoldsIntensity', 'uFoldsInherit', 'uFoldsColor', 'uLayerCount',
      'uLayerA[0]', 'uLayerB[0]', 'uLayerC[0]', 'uLayerD[0]', 'uLayerE[0]'];
    const locations = Object.fromEntries(uniforms.map(name => [name, gl.getUniformLocation(program, name)]));
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, 'aPosition');
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.uniform1i(locations.uTexture, 0);
    gl.clearColor(0, 0, 0, 1);
    return { gl, locations, texture, textureSource: null, textureSize: null };
  }

  function uploadTexture(gl, texture, image) {
    const width = image.naturalWidth;
    const height = image.naturalHeight;
    // 4096 px alcanza para la escala máxima (250%) sobre el lienzo de hasta 2,5 Mpx y acota la memoria de GPU.
    const limit = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), 4096);
    const scale = Math.min(1, limit / Math.max(width, height));
    const size = [Math.max(1, Math.floor(width * scale)), Math.max(1, Math.floor(height * scale))];
    let source = image;
    if (scale < 1) {
      source = document.createElement('canvas');
      [source.width, source.height] = size;
      source.getContext('2d').drawImage(image, 0, 0, ...size);
    }
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    if (typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext) {
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      const anisotropic = gl.getExtension('EXT_texture_filter_anisotropic');
      if (anisotropic) {
        gl.texParameterf(gl.TEXTURE_2D, anisotropic.TEXTURE_MAX_ANISOTROPY_EXT,
          Math.min(8, gl.getParameter(anisotropic.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
      }
    }
    if (gl.getError() !== gl.NO_ERROR) throw new Error('No se pudo cargar la textura en WebGL.');
    return size;
  }

  const MAX_LAYERS = 12;
  // GPU de celular: misma estética, menos píxeles y partículas para que no caliente el teléfono.
  const lite = window.matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 768;
  const orbModes = { ring: 1, diffuse: 2, spot: 3 };

  function hexRgb(hex) {
    return hex.slice(1).match(/../g).map(channel => parseInt(channel, 16) / 255);
  }

  function packLayer(packed, index, layer) {
    const at = index * 4;
    const set = (target, values) => target.set(values, at);
    const tint = layer.color ? hexRgb(layer.color) : [0, 0, 0];
    set(packed.D, [...tint, layer.color ? 0 : 1]);
    // Extras opcionales (en 0 la capa se ve igual que antes).
    set(packed.E, [(layer.tilt ?? 0) * Math.PI / 180, layer.thickness ?? 0, layer.trail ?? 0, 0]);
    if (layer.type === 'line') {
      set(packed.A, [1, layer.x, layer.y, layer.intensity]);
      set(packed.B, [layer.angle * Math.PI / 180, layer.curvature, layer.amplitude, layer.sharpness]);
      set(packed.C, [layer.speed * layer.direction, layer.width, index * 1.7, layer.glow]);
    } else if (layer.type === 'orb') {
      set(packed.A, [2, layer.x, layer.y, layer.intensity]);
      set(packed.B, [layer.radius, orbModes[layer.mode], layer.orbit, layer.speed * layer.direction]);
      set(packed.C, [layer.sharpness, 0, 0, layer.glow]);
    } else {
      set(packed.A, [3, layer.x, layer.y, layer.intensity]);
      set(packed.B, [lite ? Math.min(layer.count, 28) : layer.count, layer.sizeMin, layer.sizeMax, layer.area]);
      set(packed.C, [layer.speed * (layer.direction ?? 1), layer.softness, index + 1, layer.glow]);
    }
  }

  window.makeLiquidShader = function makeLiquidShader(canvas, notifyStatus) {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const frameInterval = 1000 / 30;
    let preferences;
    let resources;
    let textureImage = null;
    let unavailable = false;
    let lost = false;
    let raf = null;
    let initFrame = null;
    let origin = null;
    let lastFrame = -Infinity;
    let phase = 0;
    let clock = 0;
    const packed = { A: new Float32Array(MAX_LAYERS * 4), B: new Float32Array(MAX_LAYERS * 4),
      C: new Float32Array(MAX_LAYERS * 4), D: new Float32Array(MAX_LAYERS * 4), E: new Float32Array(MAX_LAYERS * 4) };

    function stop(now = performance.now()) {
      if (raf !== null) cancelAnimationFrame(raf);
      raf = null;
      if (origin !== null) {
        phase += Math.max(now - origin, 0) / 1000 * preferences.speed;
        clock += Math.max(now - origin, 0) / 1000;
      }
      origin = null;
      lastFrame = -Infinity;
    }

    function draw(now) {
      const { gl, locations } = resources;
      // Tamaño de layout del lienzo: incluye el overscan cuando hay desenfoque del shader.
      const width = Math.max(1, canvas.clientWidth || window.innerWidth);
      const height = Math.max(1, canvas.clientHeight || window.innerHeight);
      const scale = Math.min(window.devicePixelRatio || 1, lite ? 1 : 1.5, Math.sqrt((lite ? 900000 : 2500000) / (width * height)));
      const renderWidth = Math.max(1, Math.round(width * scale));
      const renderHeight = Math.max(1, Math.round(height * scale));
      if (canvas.width !== renderWidth || canvas.height !== renderHeight) {
        canvas.width = renderWidth;
        canvas.height = renderHeight;
        gl.viewport(0, 0, canvas.width, canvas.height);
      }

      const rgb = preferences.color.slice(1).match(/../g).map(channel => parseInt(channel, 16) / 255);
      const overscan = Math.max(0, (width - window.innerWidth) / 2) * scale;
      gl.uniform2f(locations.uResolution, canvas.width - 2 * overscan, canvas.height - 2 * overscan);
      gl.uniform2f(locations.uOffset, overscan, overscan);
      gl.uniform1f(locations.uTime, origin === null ? 0 : Math.max(now - origin, 0) / 1000);
      gl.uniform1f(locations.uPhaseOffset, phase);
      gl.uniform1i(locations.uEnabled, preferences.enabled ? 1 : 0);
      gl.uniform3fv(locations.uColor, rgb);
      gl.uniform1f(locations.uOpacity, preferences.opacity);
      gl.uniform1f(locations.uLuminosity, preferences.luminosity);
      gl.uniform1i(locations.uWaveCount, preferences.waves);
      gl.uniform1f(locations.uSharpness, preferences.sharpness);
      gl.uniform1f(locations.uTrail, preferences.trail);
      gl.uniform1f(locations.uCurvature, preferences.curvature);
      gl.uniform1f(locations.uSpeed, preferences.speed);
      gl.uniform1f(locations.uGrain, preferences.shaderGrain);
      gl.uniform2fv(locations.uTextureSize, resources.textureSize ?? [1, 1]);
      gl.uniform1f(locations.uTextureScale, preferences.backgroundTextureScale);
      gl.uniform1f(locations.uTextureOpacity, resources.textureSize ? preferences.backgroundTexture : 0);
      gl.uniform1i(locations.uTextureBlendMode, preferences.backgroundTextureBlendMode);
      gl.uniform1f(locations.uGlowIntensity, preferences.glowIntensity);
      gl.uniform1i(locations.uColorBlendMode, preferences.colorBlendMode);
      gl.uniform1f(locations.uColorStrength, preferences.colorBlendStrength);
      // Capas: los pliegues calibrados usan sus propios uniformes; el resto se empaqueta en cuatro vec4 por capa.
      const layers = (preferences.shaderLayers ?? []).filter(layer => layer.enabled);
      const folds = layers.find(layer => layer.type === 'folds');
      gl.uniform1f(locations.uClock, origin === null ? clock : clock + Math.max(now - origin, 0) / 1000);
      gl.uniform1f(locations.uFoldsOn, folds ? 1 : 0);
      gl.uniform1f(locations.uFoldsIntensity, folds?.intensity ?? 1);
      gl.uniform1f(locations.uFoldsInherit, folds?.color ? 0 : 1);
      gl.uniform3fv(locations.uFoldsColor, hexRgb(folds?.color ?? preferences.color));
      const extra = layers.filter(layer => layer.type !== 'folds').slice(0, MAX_LAYERS);
      extra.forEach((layer, index) => packLayer(packed, index, layer));
      gl.uniform1i(locations.uLayerCount, extra.length);
      gl.uniform4fv(locations['uLayerA[0]'], packed.A);
      gl.uniform4fv(locations['uLayerB[0]'], packed.B);
      gl.uniform4fv(locations['uLayerC[0]'], packed.C);
      gl.uniform4fv(locations['uLayerD[0]'], packed.D);
      gl.uniform4fv(locations['uLayerE[0]'], packed.E);
      // Radio 0% → halo ceñido (caída 48); 100% → halo amplio (2.2). Interpolación geométrica.
      gl.uniform1f(locations.uGlowSpread, 48 * Math.pow(2.2 / 48, preferences.glowRadius));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    function frame(timestamp) {
      raf = null;
      if (timestamp - lastFrame >= frameInterval - 1) {
        lastFrame = timestamp;
        draw(timestamp);
      }
      raf = requestAnimationFrame(frame);
    }

    function update() {
      if (!preferences) return;
      const visible = preferences.opacity > 0 || preferences.backgroundTexture > 0;
      const live = preferences.enabled && visible && !document.hidden;
      if (!live || lost || unavailable) {
        stop();
        if (resources && !lost && !preferences.enabled && !canvas.hidden) {
          const { gl, locations } = resources;
          gl.uniform1i(locations.uEnabled, 0);
          gl.clear(gl.COLOR_BUFFER_BIT);
        }
        canvas.hidden = true;
        return;
      }

      if (!resources) {
        // La compilación de WebGL espera un frame: primero se pinta la interfaz y queda interactiva.
        if (initFrame === null) {
          initFrame = requestAnimationFrame(() => {
            initFrame = null;
            try {
              resources = createContext(canvas);
            } catch {
              unavailable = true;
              canvas.hidden = true;
              notifyStatus('WebGL no está disponible. El fondo queda negro.');
              return;
            }
            update();
          });
        }
        return;
      }

      if (preferences.backgroundTexture > 0 && resources.textureSource !== textureImage) {
        resources.textureSource = textureImage;
        resources.textureSize = null;
        try {
          resources.textureSize = uploadTexture(resources.gl, resources.texture, textureImage);
          notifyStatus('');
        } catch {
          notifyStatus('No se pudo cargar la textura en WebGL. El shader sigue activo.');
        }
      }

      canvas.hidden = false;
      const now = performance.now();
      const layersMove = (preferences.shaderLayers ?? []).some(layer => layer.enabled && layer.type !== 'folds' && layer.speed > 0);
      const foldsMove = preferences.speed > 0 && (preferences.shaderLayers ?? [{ type: 'folds', enabled: true }])
        .some(layer => layer.enabled && layer.type === 'folds');
      const moving = preferences.opacity > 0 && (foldsMove || layersMove) && !reduced.matches;
      if (!moving) stop(now);
      else origin ??= now;
      draw(now);
      if (moving && raf === null) raf = requestAnimationFrame(frame);
    }

    canvas.addEventListener('webglcontextlost', event => {
      event.preventDefault();
      lost = true;
      notifyStatus('El shader está pausado mientras se recupera WebGL.');
      update();
    });
    canvas.addEventListener('webglcontextrestored', () => {
      lost = false;
      resources = null;
      notifyStatus('');
      update();
    });
    document.addEventListener('visibilitychange', update);
    window.addEventListener('resize', update);
    reduced.addEventListener('change', update);

    return {
      setTexture(image) {
        textureImage = image;
        update();
      },
      apply(next) {
        if (preferences && preferences.speed !== next.speed) stop();
        preferences = next;
        update();
      }
    };
  };
})();
