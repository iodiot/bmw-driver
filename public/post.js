import * as THREE from 'three';

// The picture's last touches, in one pass over the screen after the scene:
// a bloom round what is brightest (lamps, beacons, the low sun), a
// vignette, a grade by the time of day and the weather, a little grain in
// the dark, a touch of colour fringing at the edges, and the sun's flare in
// the lens.
//
// The scene is drawn into a multisampled target exactly as it would be on
// the screen (tone-mapped, in display colours: three.js does that only for
// the screen or a headset's target, so the target is flagged as one), so
// everything looks as before until these touches. The bloom works at half
// resolution and below: a bright pass, then down a chain of ever smaller
// copies and back up, each step a few blurred samples.

const fullscreenVertex = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0., 1.);
  }
`;

// The bright parts, softly cut in above `threshold`, at half size.
const brightPass = `
  uniform sampler2D source;
  uniform vec2 texel;
  uniform float threshold;
  varying vec2 vUv;
  vec3 bright(vec3 c) {
    // (A stray NaN or infinity, unseen as one pixel, would spread through
    // the blur as a black blot.)
    if (any(isnan(c)) || any(isinf(c))) return vec3(0.);
    // (Lamps drawn far brighter than white, a reversing lamp's or a
    // dazzling headlamp's, glow no more than a white one: their whole
    // brightness in the blur swamped what was round them.)
    c = min(c, vec3(1.25));
    float peak = max(c.r, max(c.g, c.b));
    float knee = .12;
    float soft = clamp(peak - threshold + knee, 0., 2. * knee);
    soft = soft * soft / (4. * knee + 1e-4);
    return c * max(soft, peak - threshold) / max(peak, 1e-4);
  }
  void main() {
    vec3 c = bright(texture2D(source, vUv + texel * vec2(-.5, -.5)).rgb);
    c += bright(texture2D(source, vUv + texel * vec2(.5, -.5)).rgb);
    c += bright(texture2D(source, vUv + texel * vec2(-.5, .5)).rgb);
    c += bright(texture2D(source, vUv + texel * vec2(.5, .5)).rgb);
    gl_FragColor = vec4(c * .25, 1.);
  }
`;

// Dual-filter blur steps: five taps going down, eight going up.
const downPass = `
  uniform sampler2D source;
  uniform vec2 texel;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(source, vUv).rgb * 4.;
    c += texture2D(source, vUv + texel * vec2(-1., -1.)).rgb;
    c += texture2D(source, vUv + texel * vec2(1., -1.)).rgb;
    c += texture2D(source, vUv + texel * vec2(-1., 1.)).rgb;
    c += texture2D(source, vUv + texel * vec2(1., 1.)).rgb;
    gl_FragColor = vec4(c / 8., 1.);
  }
`;
const upPass = `
  uniform sampler2D source;
  uniform vec2 texel;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(source, vUv + texel * vec2(-2., 0.)).rgb;
    c += texture2D(source, vUv + texel * vec2(2., 0.)).rgb;
    c += texture2D(source, vUv + texel * vec2(0., -2.)).rgb;
    c += texture2D(source, vUv + texel * vec2(0., 2.)).rgb;
    c += texture2D(source, vUv + texel * vec2(-1., -1.)).rgb * 2.;
    c += texture2D(source, vUv + texel * vec2(1., -1.)).rgb * 2.;
    c += texture2D(source, vUv + texel * vec2(-1., 1.)).rgb * 2.;
    c += texture2D(source, vUv + texel * vec2(1., 1.)).rgb * 2.;
    gl_FragColor = vec4(c / 12., 1.);
  }
`;

const finalVertex = `
  uniform sampler2D depth;
  uniform vec2 sun;
  uniform float sunStrength;
  varying vec2 vUv;
  varying float vSunSeen;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0., 1.);
    // How much of the sun is clear of everything drawn (the sky leaves the
    // depth at its farthest): nine points round it, once per corner.
    float seen = 0.;
    if (sunStrength > 0.) {
      vec2 at = sun * .5 + .5;
      for (int i = -1; i <= 1; i++)
        for (int j = -1; j <= 1; j++)
          seen += step(.99999, texture2D(depth, at + vec2(float(i), float(j)) * .006).r);
    }
    vSunSeen = seen / 9. * sunStrength;
  }
`;

const finalFragment = `
  uniform sampler2D drops;
  uniform float lensRain;
  uniform float lensWind;
  uniform float lensSlide;
  uniform float lensClock;
  uniform sampler2D scene;
  uniform sampler2D bloom;
  uniform float bloomStrength;
  uniform vec3 tint;
  uniform float contrast;
  uniform float saturation;
  uniform float vignette;
  uniform float grain;
  uniform float fringe;
  uniform float time;
  uniform vec2 sun;
  uniform float aspect;
  uniform float warmth;
  varying vec2 vUv;
  varying float vSunSeen;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(12.9898, 78.233)) + time) * 43758.5453);
  }
  // A hexagon's (the aperture's) distance field, of radius r.
  float hexagon(vec2 p, float r) {
    p = abs(p);
    return max(dot(p, vec2(.8660254, .5)), p.y) - r;
  }

  void main() {
    vec2 centred = vUv - .5;
    float edge = dot(centred, centred);
    // A little colour fringing toward the corners.
    vec3 c = texture2D(scene, vUv).rgb;
    // (Only toward the edges, where it shows: two more reads there.)
    if (edge > .04 && fringe > 0.) {
      vec2 shift = centred * edge * fringe;
      c.r = texture2D(scene, vUv - shift).r;
      c.b = texture2D(scene, vUv + shift).b;
    }
    // Raindrops on the lens: each bends the picture behind it a little,
    // comes and dries in its turn; at speed they slide slowly down. (Both
    // clocks are kept going smoothly by the frames, so a change of speed
    // moves nothing at once.)
    if (lensRain > 0.) {
      vec2 p = vUv * vec2(aspect, 1.) * 2.4;
      p.y += lensSlide;
      vec4 d = texture2D(drops, p);
      float life = fract(d.b + lensClock);
      // (Fewer at speed: the wind blows them off.)
      float on = d.a * smoothstep(0., .05, life) * (1. - smoothstep(.4, .75, life)) *
        lensRain * (1. - .55 * lensWind) * .9;
      if (on > .01) {
        vec2 n = d.rg * 2. - 1.;
        vec3 seen = texture2D(scene, vUv - n * vec2(.022 / aspect, .022)).rgb;
        // Darker at its rim, a glint low on it.
        seen *= 1. - .35 * dot(n, n);
        seen += .18 * pow(max(0., -n.y), 4.);
        c = mix(c, seen, on);
      }
    }
    // Laid on as a screen does: the glow lightens what is dark round a
    // lamp, and what is already bright does not burn out.
    vec3 glow = min(texture2D(bloom, vUv).rgb * bloomStrength, vec3(1.));
    c = c + glow * (1. - min(c, vec3(1.)));

    // The sun's flare: a glow with faint rays round it, and ghosts of the
    // aperture along the line through the middle.
    if (vSunSeen > .001) {
      vec2 p = (vUv * 2. - 1.) * vec2(aspect, 1.);
      vec2 s = sun * vec2(aspect, 1.);
      vec2 d = p - s;
      float r = length(d);
      float rays = .5 + .5 * pow(abs(cos(atan(d.y, d.x) * 6.)), 24.);
      vec3 warm = mix(vec3(1., .96, .88), vec3(1., .78, .55), warmth);
      vec3 flare = warm * (exp(-r * 7.) * .45 + exp(-r * 30.) * .6 + exp(-r * 3.5) * rays * .08);
      const float at[5] = float[5](.42, .62, .8, 1.05, 1.3);
      const float size[5] = float[5](.035, .055, .075, .024, .08);
      const vec3 hue[5] = vec3[5](
        vec3(.3, .42, .25), vec3(.16, .26, .4), vec3(.14, .16, .18), vec3(.42, .27, .15), vec3(.1, .16, .24)
      );
      for (int i = 0; i < 5; i++) {
        vec2 ghost = s * (1. - 2. * at[i]);
        float h = i == 2
          ? abs(length(p - ghost) - size[i]) - .004
          : hexagon(p - ghost, size[i]);
        flare += hue[i] * (1. - smoothstep(-.006, .006, h)) * (i == 2 ? .5 : .35);
      }
      c += flare * vSunSeen;
    }

    // The grade: a tint, contrast round the middle grey, saturation.
    c *= tint;
    c = (c - .5) * contrast + .5;
    float grey = dot(c, vec3(.2126, .7152, .0722));
    c = mix(vec3(grey), c, saturation);
    // The vignette, then the grain (stronger in the shadows).
    c *= 1. - vignette * smoothstep(.12, .55, edge);
    c += (hash(vUv * 937.) - .5) * grain * (1.2 - grey);
    gl_FragColor = vec4(max(c, 0.), 1.);
  }
`;

// Colours headed for display are clipped to white as they are encoded, as
// the screen clips them. Drawn into the scene's target, a lamp far brighter
// than white (a reversing lamp's, unlit by tone mapping) otherwise kept its
// brightness, and the edge smoothing, averaging it with the dark round it,
// left it jagged and even overflowing into black.
{
  const encode = 'vec4 sRGBTransferOETF( in vec4 value ) {\n';
  const chunks = THREE.ShaderChunk;
  if (!chunks.colorspace_pars_fragment.includes(encode))
    throw new Error('Unexpected colorspace_pars_fragment chunk');
  if (!chunks.colorspace_pars_fragment.includes('clamp( value.rgb, 0.0, 1.0 )'))
    chunks.colorspace_pars_fragment = chunks.colorspace_pars_fragment.replace(
      encode,
      `${encode}\tvalue.rgb = clamp( value.rgb, 0.0, 1.0 );\n`
    );
}

// The drops' map, tiling: in each drop its surface's slope (red, green:
// how it bends the light), when it comes and goes (blue) and where it is
// (alpha, soft-edged).
function dropMap(size = 256, count = 70) {
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) data.set([128, 128, 0, 0], i * 4);
  let seed = 11;
  const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  for (let k = 0; k < count; k++) {
    const r = 3 + random() ** 2 * 11,
      cx = random() * size,
      cy = random() * size,
      phase = Math.round(random() * 255),
      // A little taller than wide, sagging.
      sy = 1 + random() * 0.4;
    for (let y = Math.floor(cy - r * sy - 1); y <= cy + r * sy + 1; y++)
      for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x++) {
        const dx = (x - cx) / r,
          dy = (y - cy) / (r * sy),
          q = dx * dx + dy * dy;
        if (q >= 1) continue;
        const i = ((((y % size) + size) % size) * size + (((x % size) + size) % size)) * 4;
        // Over a drop already there, the nearer centre wins.
        if (data[i + 3] > 0 && q > 0.5) continue;
        const z = Math.sqrt(1 - q);
        data[i] = Math.round(128 + 127 * dx * (1 - 0.5 * z));
        data[i + 1] = Math.round(128 + 127 * dy * (1 - 0.5 * z));
        data[i + 2] = phase;
        data[i + 3] = Math.round(255 * Math.min(1, (1 - q) * 6));
      }
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

const mipCount = 5;

export function setupPostProcessing(renderer, { samples = 4 } = {}) {
  const size = new THREE.Vector2(-1, -1);
  const depthTexture = new THREE.DepthTexture(1, 1);
  depthTexture.format = THREE.DepthStencilFormat;
  depthTexture.type = THREE.UnsignedInt248Type;
  const sceneTarget = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    samples,
    depthTexture,
    stencilBuffer: true,
  });
  sceneTarget.texture.colorSpace = THREE.SRGBColorSpace;
  // The depth is read only for the sun's flare: resolved from the
  // multisampled buffer only while the sun is in view; the stencil never.
  sceneTarget.resolveStencilBuffer = false;
  // (three.js tone-maps and encodes for display only for the screen or a
  // headset's target: as one, the scene comes out here as on screen.)
  sceneTarget.isXRRenderTarget = true;
  const mips = Array.from(
    { length: mipCount },
    () =>
      new THREE.WebGLRenderTarget(1, 1, {
        type: THREE.HalfFloatType,
        depthBuffer: false,
      })
  );
  const pass = (fragmentShader, uniforms, extra = {}) =>
    new THREE.ShaderMaterial({
      vertexShader: fullscreenVertex,
      fragmentShader,
      uniforms,
      depthTest: false,
      depthWrite: false,
      ...extra,
    });
  const bright = pass(brightPass, {
    source: { value: sceneTarget.texture },
    texel: { value: new THREE.Vector2() },
    threshold: { value: 0.85 },
  });
  const down = pass(downPass, { source: { value: null }, texel: { value: new THREE.Vector2() } });
  const up = pass(
    upPass,
    { source: { value: null }, texel: { value: new THREE.Vector2() } },
    { blending: THREE.AdditiveBlending }
  );
  const final = new THREE.ShaderMaterial({
    vertexShader: finalVertex,
    fragmentShader: finalFragment,
    uniforms: {
      scene: { value: sceneTarget.texture },
      depth: { value: depthTexture },
      bloom: { value: mips[0].texture },
      bloomStrength: { value: 0 },
      tint: { value: new THREE.Color(1, 1, 1) },
      contrast: { value: 1 },
      saturation: { value: 1 },
      vignette: { value: 0 },
      grain: { value: 0 },
      fringe: { value: 0 },
      time: { value: 0 },
      sun: { value: new THREE.Vector2() },
      sunStrength: { value: 0 },
      aspect: { value: 1 },
      warmth: { value: 0 },
      drops: { value: dropMap() },
      lensRain: { value: 0 },
      lensWind: { value: 0 },
      lensSlide: { value: 0 },
      lensClock: { value: 0 },
    },
    depthTest: false,
    depthWrite: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), final);
  quad.frustumCulled = false;
  const quadScene = new THREE.Scene();
  quadScene.add(quad);
  const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const draw = (material, target) => {
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(quadScene, quadCamera);
  };
  const sunAt = new THREE.Vector3(),
    forward = new THREE.Vector3();
  const u = final.uniforms;

  function resize() {
    const now = renderer.getDrawingBufferSize(new THREE.Vector2());
    if (now.equals(size)) return;
    size.copy(now);
    sceneTarget.setSize(size.x, size.y);
    let w = size.x,
      h = size.y;
    for (const mip of mips) {
      w = Math.max(1, Math.round(w / 2));
      h = Math.max(1, Math.round(h / 2));
      mip.setSize(w, h);
    }
    u.aspect.value = size.x / size.y;
  }

  return {
    sceneTarget,
    // `lensRain` (0–1) how many raindrops are on the lens, `lensWind` (0–1)
    // how fast they are swept off.
    // The look: `bloom` its strength (0 for none) and `threshold` (how
    // bright, in display values, a thing must be to glow), `tint`, `contrast`,
    // `saturation`, `vignette`, `grain`, `fringe`; and the sun, a direction
    // with its `sunStrength` (0–1) and `warmth` (0–1, low and red).
    set(look) {
      u.bloomStrength.value = look.bloom ?? 0;
      if (look.threshold !== undefined) bright.uniforms.threshold.value = look.threshold;
      if (look.tint) u.tint.value.copy(look.tint);
      for (const key of [
        'contrast',
        'saturation',
        'vignette',
        'grain',
        'fringe',
        'warmth',
        'lensRain',
        'lensWind',
      ])
        if (look[key] !== undefined) u[key].value = look[key];
    },
    // Draws `scene` through `camera` with these touches, onto the screen.
    render(scene, camera, { sun = null, sunStrength = 0, dt = 0 } = {}) {
      resize();
      // Where the sun is on the screen, if ahead.
      u.sunStrength.value = 0;
      if (sun && sunStrength > 0.01) {
        camera.updateMatrixWorld();
        camera.getWorldDirection(forward);
        if (forward.dot(sun) > 0.2) {
          sunAt.copy(camera.position).addScaledVector(sun, 500).project(camera);
          if (Math.abs(sunAt.x) < 1.1 && Math.abs(sunAt.y) < 1.1) {
            u.sun.value.set(sunAt.x, sunAt.y);
            u.sunStrength.value = sunStrength;
          }
        }
      }
      sceneTarget.resolveDepthBuffer = u.sunStrength.value > 0;
      renderer.setRenderTarget(sceneTarget);
      renderer.render(scene, camera);
      if (u.bloomStrength.value > 0.001) {
        bright.uniforms.texel.value.set(1 / size.x, 1 / size.y);
        draw(bright, mips[0]);
        for (let i = 1; i < mipCount; i++) {
          down.uniforms.source.value = mips[i - 1].texture;
          down.uniforms.texel.value.set(1 / mips[i - 1].width, 1 / mips[i - 1].height);
          draw(down, mips[i]);
        }
        // Back up, each step added onto the one above.
        const autoClear = renderer.autoClear;
        renderer.autoClear = false;
        for (let i = mipCount - 1; i > 0; i--) {
          up.uniforms.source.value = mips[i].texture;
          up.uniforms.texel.value.set(0.5 / mips[i].width, 0.5 / mips[i].height);
          draw(up, mips[i - 1]);
        }
        renderer.autoClear = autoClear;
      }
      u.time.value = (u.time.value + dt) % 1000;
      // (Each in whole turns of its own, so wrapping round shows no jump.)
      u.lensSlide.value = (u.lensSlide.value + dt * 0.35 * u.lensWind.value) % 1;
      u.lensClock.value = (u.lensClock.value + dt * (0.06 + 0.2 * u.lensWind.value)) % 1;
      draw(final, null);
    },
    dispose() {
      sceneTarget.dispose();
      depthTexture.dispose();
      for (const mip of mips) mip.dispose();
    },
  };
}
