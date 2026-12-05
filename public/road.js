import * as THREE from 'three';
import { seasonUniforms } from './season.js';
import { structuresGLSL, structureUniforms } from './road-structures.js';
import {
  guardrailOffset,
  laneWidth,
  obstacleReach,
  roadEdge,
  roadLanes,
  roadProfileGLSL,
} from './road-profile.js';

// The road's widths in the shader, from its lanes (three, or the route's).
const g = (n) => Number(n).toFixed(3);
const E = g(roadEdge),
  W = g(laneWidth),
  halfLane = g(laneWidth / 2);
// The distance to the nearest line between lanes, as GLSL.
const laneLineDistance = roadLanes
  .slice(0, -1)
  .map((lane) => `abs(roadLat - ${g(lane + laneWidth / 2)})`)
  .reduce((a, b) => `min(${a}, ${b})`);

// A small, tileable surface mask is sampled in world space. It stays fixed on
// the asphalt as the road mesh is recentered and is uploaded only once.
export function createRoadWetnessTexture(size = 64) {
  let seed = 4193;
  const grids = [8, 16, 32].map((width) => ({
    width,
    values: Float32Array.from({ length: width * width }, () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    }),
  }));
  function noise(u, v, { width, values }) {
    const x = u * width,
      y = v * width,
      ix = Math.floor(x),
      iy = Math.floor(y);
    const sx = (x - ix) ** 2 * (3 - 2 * (x - ix));
    const sy = (y - iy) ** 2 * (3 - 2 * (y - iy));
    const at = (a, b) => values[(b % width) * width + (a % width)];
    const a = THREE.MathUtils.lerp(at(ix, iy), at(ix + 1, iy), sx);
    const b = THREE.MathUtils.lerp(at(ix, iy + 1), at(ix + 1, iy + 1), sx);
    return THREE.MathUtils.lerp(a, b, sy);
  }
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size,
        v = (y + 0.5) / size;
      const value =
        noise(u, v, grids[0]) * 0.66 + noise(u, v, grids[1]) * 0.24 + noise(u, v, grids[2]) * 0.1;
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = Math.round(value * 255);
      data[i + 3] = 255;
    }
  const texture = new THREE.DataTexture(data, size, size);
  texture.name = 'Asphalt water film variation';
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

// Dense tyre-contact area, with progressively larger cells toward the horizon.
// A single connected surface keeps the distant asphalt present in every direction.
export function createRoadGeometry() {
  function axis(core, bands) {
    const positive = [];
    for (let p = 0; p <= core + 0.001; p += 0.2) positive.push(Number(p.toFixed(4)));
    let start = core;
    for (const [end, step] of bands) {
      for (let p = start + step; p <= end + 0.001; p += step) positive.push(Number(p.toFixed(4)));
      start = end;
    }
    return [
      ...positive
        .slice(1)
        .reverse()
        .map((p) => -p),
      ...positive,
    ];
  }
  // Dense where bumps and holes are drawn: within 60 m of the car, and the
  // mesh recentres in 30 m steps, so 80 m either side of its centre. The
  // car is within 15 m of the centre, so 20 cm cells reach 25 m past it
  // and 40 cm ones the rest: tinier cells far off, smaller than a pixel,
  // cost the GPU without showing.
  const xs = axis(40, [
    [80, 0.4],
    [120, 2],
    [240, 8],
    [600, 40],
    [1400, 100],
  ]);
  const ys = axis(8, [
    [24, 2],
    [120, 8],
    [600, 40],
    [1400, 100],
  ]);
  const width = xs.length,
    height = ys.length,
    positions = new Float32Array(width * height * 3);
  const normals = new Float32Array(positions.length),
    uvs = new Float32Array(width * height * 2);
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      const n = j * width + i;
      positions[n * 3] = xs[i];
      positions[n * 3 + 1] = ys[j];
      normals[n * 3 + 2] = 1;
      uvs[n * 2] = (xs[i] + 1400) / 2800;
      uvs[n * 2 + 1] = (ys[j] + 1400) / 2800;
    }
  const indices = new Uint32Array((width - 1) * (height - 1) * 6);
  let k = 0;
  for (let j = 0; j < height - 1; j++)
    for (let i = 0; i < width - 1; i++) {
      const a = j * width + i,
        b = a + 1,
        c = b + width,
        d = a + width;
      indices.set([a, b, c, a, c, d], k);
      k += 6;
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeBoundingBox();
  geometry.boundingBox.min.z = -0.15;
  geometry.boundingBox.max.z = 0.15;
  geometry.computeBoundingSphere();
  return geometry;
}

// `lite`: for phones, the asphalt without its parallax.
export function setupRoad(scene, { lite = false } = {}) {
  const ground = scene.getObjectByName('Asphalt ground');
  const roadCenter = { value: new THREE.Vector2() };
  const roadWetness = { value: 0 };
  const asphaltHeight = { value: new THREE.Texture() };
  // Shared with the grass blades, which take their colour from the fields.
  const fields = { grassMap: null, noiseMap: null };
  scene.fog = new THREE.Fog(new THREE.Color().setRGB(0.78, 0.88, 0.98), 100, 260);
  if (ground) {
    const wetnessTexture = createRoadWetnessTexture();
    // Photographed CC0 ground textures (Poly Haven "Leafy Grass" and "Rocks
    // Ground 02"), tiled in world space.
    const loader = new THREE.TextureLoader();
    const groundTexture = (file, srgb = true) => {
      if (typeof document === 'undefined') return new THREE.Texture();
      const texture = loader.load(new URL(`./assets/ground/${file}`, import.meta.url).href);
      texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.anisotropy = 8;
      return texture;
    };
    const grassTexture = groundTexture('grass.jpg'),
      gravelTexture = groundTexture('gravel.jpg');
    fields.grassMap = grassTexture;
    fields.noiseMap = wetnessTexture;
    ground.geometry.dispose();
    ground.geometry = createRoadGeometry();
    ground.material.map.repeat.set(2800, 2800);
    ground.material.bumpScale = 0.003;
    // Photographed CC0 asphalt (Poly Haven "Asphalt Track", 2 × 2 m): colour,
    // a normal map for the stones and pores, roughness and occlusion, and a
    // height map that shifts every map by parallax, so the aggregate keeps
    // its depth as the view moves over it. The ground mesh snaps to whole
    // tiles, so the texture stays fixed to the world.
    const asphaltTile = 2,
      asphaltRepeat = 2800 / asphaltTile;
    if (typeof document !== 'undefined') {
      const asphaltTexture = (file, srgb) => {
        const texture = groundTexture(file, srgb);
        texture.repeat.set(asphaltRepeat, asphaltRepeat);
        return texture;
      };
      const material = ground.material,
        arm = asphaltTexture('asphalt-arm.jpg', false);
      // (On a phone, copies at half the size: a quarter of the memory, on a
      // screen too small to tell.)
      material.map = asphaltTexture(lite ? 'asphalt-1k.jpg' : 'asphalt.jpg', true);
      material.bumpMap = null;
      material.normalMap = asphaltTexture(
        lite ? 'asphalt-normal-1k.jpg' : 'asphalt-normal.jpg',
        false
      );
      // Full anisotropy for the colour, where it shows; less for the
      // relief, roughness and the parallax's height, which far off fade.
      material.normalMap.anisotropy = arm.anisotropy = 4;
      material.normalScale.set(1, 1);
      material.roughnessMap = arm;
      material.aoMap = arm;
      material.aoMapIntensity = 0.7;
      asphaltHeight.value = asphaltTexture('asphalt-height.jpg', false);
      asphaltHeight.value.anisotropy = 2;
    }
    ground.geometry.computeBoundingBox();
    ground.geometry.boundingBox.min.z = -0.15;
    ground.geometry.boundingBox.max.z = 0.15;
    ground.geometry.computeBoundingSphere();
    // Paint on the asphalt itself: one depth surface, with derivative-based
    // antialiasing and a distance fade instead of coplanar strip geometry.
    ground.material.onBeforeCompile = (shader) => {
      shader.uniforms.roadCenter = roadCenter;
      shader.uniforms.roadWetness = roadWetness;
      shader.uniforms.winterCover = seasonUniforms.winterCover;
      shader.uniforms.roadWetnessMap = { value: wetnessTexture };
      shader.uniforms.grassMap = { value: grassTexture };
      shader.uniforms.gravelMap = { value: gravelTexture };
      shader.uniforms.asphaltHeight = asphaltHeight;
      shader.uniforms.asphaltUvPerMetre = { value: 1 / asphaltTile };
      Object.assign(shader.uniforms, structureUniforms);
      const visibleProfile =
        'uniform vec2 roadCenter;\n' +
        roadProfileGLSL +
        `
        // Bumps and holes are drawn within 60 m of the car; beyond that the
        // (costly) obstacle profile is not evaluated at all.
        float visibleRoadHeight(vec2 p) {
          float fade = 1. - smoothstep(35., 60., length(p - roadCenter));
          roadTouched = 0.;
          return fade > 0. ? roadHeight(p) * fade : 0.;
        }
      `;
      shader.vertexShader = 'varying vec2 vRoadXZ;\n' + visibleProfile + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        // Height and slope from three profile evaluations (forward differences),
        // reused for the displacement below.
        vec2 surfaceXZ = (modelMatrix * vec4(position, 1.)).xz;
        float surfaceHeight = visibleRoadHeight(surfaceXZ);
        // Only a point on a bump or a hole has a slope: elsewhere (most of
        // the ground) the two more evaluations are skipped.
        float dx = 0., dz = 0.;
        if (roadTouched > 0.) {
          dx = (visibleRoadHeight(surfaceXZ + vec2(.02, 0.)) - surfaceHeight) / .02;
          dz = (visibleRoadHeight(surfaceXZ + vec2(0., .02)) - surfaceHeight) / .02;
        }
        objectNormal = normalize(vec3(-dx, dz, 1.));
      `
      );
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        transformed.z += surfaceHeight;
      `
      );
      shader.vertexShader = shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvRoadXZ = (modelMatrix * vec4(transformed, 1.0)).xz;'
      );
      shader.fragmentShader =
        'varying vec2 vRoadXZ;\nuniform float roadWetness;\nuniform float winterCover;\nuniform sampler2D roadWetnessMap;\nuniform sampler2D grassMap;\nuniform sampler2D gravelMap;\nuniform sampler2D asphaltHeight;\nuniform float asphaltUvPerMetre;\n' +
        visibleProfile +
        structuresGLSL +
        `// How far toward the tile's mean the asphalt's photographs are taken
        // (0 near, 1 beyond some 75 m): at a grazing angle far off, the
        // anisotropic lookups cost dozens of reads and show only the mean.
        float asphaltFarMix = 0.;
        vec4 asphaltTexel(sampler2D t, vec2 uv, vec4 fallback, bool on, vec2 shift, vec2 dx, vec2 dy) {
          if (!on) return fallback;
          // The smallest mip: the whole tile's mean, one read.
          if (asphaltFarMix >= 1.) return textureLod(t, uv, 12.);
          vec4 near = textureGrad(t, uv + shift, dx, dy);
          return asphaltFarMix > 0. ? mix(near, textureLod(t, uv, 12.), asphaltFarMix) : near;
        }
        ` +
        shader.fragmentShader;
      // Parallax: shift texture lookups along the view direction by the
      // asphalt's height (±3 mm), so stones stand proud and pores sink.
      // Texture u runs along world x and v along world -z.
      shader.fragmentShader = shader.fragmentShader.replace(
        'void main() {',
        `void main() {
        // Where on the ground this is, first: the fields and verges skip the
        // asphalt's textures and parallax altogether.
        // Lateral position relative to the curving road centre line.
        float roadLat = vRoadXZ.y - roadCenterZ(vRoadXZ.x);
        float lateral = abs(roadLat);
        // The service lane beside the motorway: the motorway's own asphalt,
        // 4.4 m wide, with an edge line along each side.
        float branchCentre = branchOffset(vRoadXZ.x);
        float hasBranch = step(0., branchCentre);
        float branchLat = roadLat - branchCentre;
        float branchLateral = mix(1e3, abs(branchLat), hasBranch);
        // Beyond the median the oncoming carriageway mirrors ours (on the
        // route; elsewhere this changes nothing).
        float rawLat = roadLat;
        roadLat = carriageLat(roadLat);
        lateral = abs(roadLat);
        float pavedBranch = hasBranch * (1. - smoothstep(2.15, 2.25, branchLateral));
        float offRoad = smoothstep(${g(roadEdge + 0.65)}, ${g(roadEdge + 0.85)}, lateral) * (1. - tunnelFloor(vRoadXZ)) *
          (1. - pavedBranch);
        float track = 0.;
        float verge = min(smoothstep(${g(guardrailOffset)}, ${g(guardrailOffset + 0.8)}, lateral), smoothstep(2.2, 3., branchLateral));
        bool onAsphalt = offRoad < 1.;
        // The asphalt's photographs share one tiling, so one set of gradients
        // serves them all (taken outside any branch, for correct mip levels).
        vec4 asphaltArm = vec4(1.);
        vec2 parallaxShift = vec2(0.), mapDx = vec2(0.), mapDy = vec2(0.);
        #ifdef USE_MAP
          vec3 toEye = cameraPosition - vec3(vRoadXZ.x, 0., vRoadXZ.y);
          float eyeDistance = length(toEye);
          toEye /= eyeDistance;
          // Only near the camera, where the shift is visible.
          mapDx = dFdx(vMapUv);
          mapDy = dFdy(vMapUv);
          asphaltFarMix = smoothstep(45., 75., eyeDistance);
          if (eyeDistance < ${lite ? '0.' : '25.'} && onAsphalt) {
            // The height map averages .82: stones above it, pores below.
            float relief = textureGrad(asphaltHeight, vMapUv, mapDx, mapDy).r - .82;
            parallaxShift = vec2(toEye.x, -toEye.z) / max(toEye.y, .25) * relief * .006 *
              asphaltUvPerMetre * (1. - smoothstep(8., 25., eyeDistance));
          }
        #endif
      `
      );
      // Each asphalt lookup, shifted by the parallax, and only on asphalt.
      const shifted = (chunk, uv, fallback) =>
        THREE.ShaderChunk[chunk].replaceAll(
          `texture2D( ${uv.split('|')[0]}, ${uv.split('|')[1]} )`,
          `asphaltTexel( ${uv.split('|')[0]}, ${uv.split('|')[1]}, ${fallback}, onAsphalt, parallaxShift, mapDx, mapDy )`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          shifted('map_fragment', 'map|vMapUv', 'vec4(.5)').replace(
            'diffuseColor *= sampledDiffuseColor;',
            // The photo is fresh, near-black track asphalt; weathering
            // greys it and lightens the stones, without its warm tint.
            `sampledDiffuseColor.rgb = pow(sampledDiffuseColor.rgb, vec3(.6)) * 1.6;
            sampledDiffuseColor.rgb = mix(vec3(dot(sampledDiffuseColor.rgb, vec3(.3, .59, .11))),
              sampledDiffuseColor.rgb, .4);
            diffuseColor *= sampledDiffuseColor;`
          ) + '\n#include <map_fragment_road>'
        )
        .replace(
          '#include <roughnessmap_fragment>',
          // The roughness and occlusion share one photograph (green and
          // red): sampled once here, used again for the occlusion.
          shifted('roughnessmap_fragment', 'roughnessMap|vRoughnessMapUv', 'vec4(1.)').replace(
            'roughnessFactor *= texelRoughness.g;',
            'roughnessFactor *= texelRoughness.g;\n\tasphaltArm = texelRoughness;'
          ) + '\n#include <roughnessmap_fragment_road>'
        )
        .replace(
          '#include <aomap_fragment>',
          THREE.ShaderChunk.aomap_fragment.replace('texture2D( aoMap, vAoMapUv )', 'asphaltArm')
        )
        .replace(
          '#include <normal_fragment_maps>',
          shifted('normal_fragment_maps', 'normalMap|vNormalMapUv', 'vec4(.5, .5, 1., 1.)').replace(
            'mapN.xy *= normalScale;',
            // Asphalt relief only on asphalt; grass and gravel stay smooth.
            'mapN.xy *= normalScale * (1. - offRoad);'
          )
        );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment_road>',
        `
        // Roadside: asphalt to the shoulder, a gravel strip, then grass with
        // patchy colour and dry spots. Noise reuses the small tileable mask.
        float broadNoise = texture2D(roadWetnessMap, vRoadXZ / 23.).r;
        float midNoise = texture2D(roadWetnessMap, vRoadXZ / 5.3).r;
        float fineNoise = texture2D(roadWetnessMap, vRoadXZ / 1.7).r;
        // Grass at two scales and offsets hides the tile; a summer-green tint
        // and broad patches of lusher and drier grass add variation.
        // Sampled only off the asphalt (most road pixels skip it), with
        // gradients taken outside the branch for correct mip levels.
        vec3 roadside = vec3(0.);
        vec2 groundDx = dFdx(vRoadXZ), groundDy = dFdy(vRoadXZ);
        if (offRoad > 0.) {
          vec3 grassNear = textureGrad(grassMap, vRoadXZ / 2.6, groundDx / 2.6, groundDy / 2.6).rgb;
          vec3 grassFar = textureGrad(grassMap, vRoadXZ.yx / 8.7 + .31, groundDx.yx / 8.7, groundDy.yx / 8.7).rgb;
          vec3 grass = mix(grassNear, grassFar, .4) * vec3(.9, 1.12, .62);
          grass *= .78 + .44 * broadNoise;
          grass = mix(grass, grass * vec3(1.15, 1.02, .7), smoothstep(.62, .85, midNoise) * .45);
          // Gravel at two scales and orientations, with broad lighter and
          // darker stretches, so the shoulder does not repeat visibly; only
          // on the verge and the country road, not across the fields.
          vec3 gravelNear = vec3(0.), gravelFar = vec3(0.), gravel = vec3(0.);
          if (verge < 1. || track > 0.) {
            gravelNear = textureGrad(gravelMap, vRoadXZ / 1.4, groundDx / 1.4, groundDy / 1.4).rgb;
            gravelFar = textureGrad(gravelMap, vRoadXZ.yx / 3.9 + .57, groundDx.yx / 3.9, groundDy.yx / 3.9).rgb;
            gravel = mix(gravelNear, gravelFar, .45) * vec3(.82, .82, .84) * (.8 + .4 * midNoise);
          }
          roadside = mix(gravel, grass, verge);
          if (track > 0.) {
            // Two worn wheel ruts, a grassy hump between them and grass
            // creeping in at the edges, over gravel tinted to dry earth.
            vec3 dirt = mix(gravelNear, gravelFar, .6) * vec3(.78, .66, .5) * (.75 + .4 * broadNoise);
            float rut = exp(-pow((abs(branchLat) - .85) / .32, 2.));
            dirt = mix(dirt, dirt * vec3(.78, .74, .7), rut * .8);
            float hump = (1. - smoothstep(.25, .5, abs(branchLat))) * (.45 + .4 * fineNoise);
            float edge = smoothstep(1.5, 2.3, branchLateral) * (.5 + .5 * midNoise);
            dirt = mix(dirt, grass * .85, max(hump, edge));
            roadside = mix(roadside, dirt, track);
          }
        }
        // Asphalt history: polished wheel tracks in every lane, darker repair
        // patches and meandering sealed cracks.
        float onCarriageway = 1. - smoothstep(${g(roadEdge - 0.05)}, ${g(roadEdge + 0.15)}, lateral);
        float laneOffset = mod(roadLat + ${E}, ${W}) - ${halfLane};
        // The service lane beyond the motorway's asphalt: the same asphalt,
        // worn where the wheels run (no country road's patchiness now).
        float countryRoad = 0.;
        float serviceLane = pavedBranch * (1. - onCarriageway);
        float wheelTrack = max(exp(-pow((abs(laneOffset) - .82) / .3, 2.)) * onCarriageway,
          exp(-pow((abs(branchLat) - .85) / .32, 2.)) * serviceLane);
        diffuseColor.rgb *= mix(1., 1. + .18 * broadNoise + .06 * midNoise, countryRoad);
        vec2 patchCell = floor(vec2(vRoadXZ.x / 11., (roadLat + ${E}) / ${W}));
        float patchSeed = fract(sin(dot(patchCell, vec2(12.9898, 78.233))) * 43758.5453);
        vec2 patchLocal = vec2(mod(vRoadXZ.x, 11.), mod(roadLat + ${E}, ${W}));
        float patchLength = 2.5 + 5. * fract(patchSeed * 7.3);
        // Slightly irregular, softened edges; newer asphalt is only a little darker.
        float patchEdge = .06 + .1 * fineNoise;
        float repairPatch = step(.74, patchSeed) * onCarriageway *
          smoothstep(1.2, 1.2 + patchEdge, patchLocal.x) *
          (1. - smoothstep(1.2 + patchLength - patchEdge, 1.2 + patchLength, patchLocal.x)) *
          smoothstep(.35, .35 + patchEdge, patchLocal.y) *
          (1. - smoothstep(3.25 - patchEdge, 3.25, patchLocal.y));
        float crackField = abs(texture2D(roadWetnessMap, vRoadXZ / 7.).r - .5);
        float crackWidth = max(fwidth(crackField), .0015);
        float sealedCrack = (1. - smoothstep(.006, .006 + 1.5 * crackWidth, crackField)) *
          smoothstep(.55, .7, midNoise) * max(onCarriageway, serviceLane);
        diffuseColor.rgb *= 1. - .14 * wheelTrack;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * (.8 + .08 * midNoise), repairPatch);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.035), sealedCrack * .85);
        // Winter: snow over the fields and verges, rutted where the country
        // road runs; on the carriageway banked along the edges, a dusting
        // between the wheel tracks and the tracks themselves dark and wet.
        float laneSnow = 0.;
        if (winterCover > 0.) {
          vec3 snow = vec3(.86, .89, .94) * (.88 + .1 * broadNoise + .05 * fineNoise);
          float trackRuts = 0.;
          vec3 rutted = mix(snow, snow * vec3(.62, .6, .58), trackRuts * .75);
          roadside = mix(roadside, rutted, winterCover * (.9 + .1 * midNoise));
          // (Between the wheel tracks: a thin, broken film of packed snow.)
          float betweenTracks = smoothstep(.2, .55, abs(laneOffset)) * (1. - smoothstep(1.25, 1.6, abs(laneOffset)));
          // (Banked from inside the edge line out over the asphalt shoulder,
          // which had none and showed as a bare dark strip beside the snow.)
          laneSnow = winterCover *
            max(smoothstep(${g(roadEdge - 1)}, ${g(roadEdge - 0.1)}, lateral) * (1. - offRoad) * (.55 + .45 * midNoise),
                onCarriageway * betweenTracks * .22 * smoothstep(.55, .8, midNoise) * (.6 + .4 * fineNoise));
          // The service lane: snow banked along its edges, as the carriageway's.
          laneSnow = max(laneSnow, winterCover * serviceLane *
            smoothstep(1.4, 2.1, branchLateral) * (.55 + .45 * midNoise));
          diffuseColor.rgb *= 1. - .25 * winterCover * wheelTrack;
          diffuseColor.rgb = mix(diffuseColor.rgb, snow * .96, laneSnow);
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, roadside, offRoad);
        float roadAAZ = max(fwidth(roadLat), 0.002);
        float roadAAX = max(fwidth(vRoadXZ.x), 0.002);
        float laneDistance = ${laneLineDistance};
        float lanePaint = 1.0 - smoothstep(0.065 - roadAAZ, 0.065 + roadAAZ, laneDistance);
        float dashX = abs(mod(vRoadXZ.x + 4.5, 9.0) - 4.5);
        float dashPaint = 1.0 - smoothstep(1.5 - roadAAX, 1.5 + roadAAX, dashX);
        float edgeDistance = min(abs(roadLat - ${E}), abs(roadLat + ${E}));
        float edgePaint = 1.0 - smoothstep(0.075 - roadAAZ, 0.075 + roadAAZ, edgeDistance);
        // The service lane's edge lines, where it runs clear of the
        // carriageway.
        float laneEdge = 1.0 - smoothstep(0.075 - roadAAZ, 0.075 + roadAAZ, abs(branchLateral - 1.95));
        edgePaint = max(edgePaint, laneEdge * hasBranch * step(${g(roadEdge + 0.8)}, rawLat));
        // Where the service lane leaves or joins, the right edge line is
        // broken into short dashes across its mouth.
        float mouth = hasBranch * step(0., rawLat) * (1. - step(${g(roadEdge + 0.5)}, branchCentre - 2.2));
        float exitDash = 1. - smoothstep(1. - roadAAX, 1. + roadAAX, abs(mod(vRoadXZ.x + 2., 4.) - 2.));
        edgePaint *= mix(1., exitDash, mouth);

        float paintVisibility = 1.0 - smoothstep(65.0, 170.0, length(cameraPosition.xz - vRoadXZ));
        // Paint is worn unevenly and most where tyres run.
        float paintWear = (.72 + .28 * fineNoise) * (1. - .35 * wheelTrack);
        float paintMask = max(lanePaint * dashPaint, edgePaint) * paintVisibility * paintWear * (1. - laneSnow);
        // Colour comes from the full obstacle profile, not the displaced
        // height (which fades in from 60 m), so bumps and holes do not pop
        // into colour as they approach; the geometry rises smoothly under it.
        float profileDistance = length(cameraPosition.xz - vRoadXZ);
        // (Not at all beyond the carriageway, where no bump or hole lies.)
        float height = profileDistance < 160. && abs(rawLat) < ${(obstacleReach + 0.05).toFixed(2)} ? roadHeight(vRoadXZ) : 0.;
        float raised = smoothstep(.004, .018, height);
        // Yellow-black stripes, filtered by their size on screen: sharp up
        // close, softened as they shrink, and plain amber once narrower than
        // a pixel, so distant bumps do not shimmer.
        float stripePhase = (vRoadXZ.x + vRoadXZ.y * .55) * 14.;
        float stripeFootprint = fwidth(stripePhase);
        float stripe = .5 + .5 * sin(stripePhase);
        float stripeEdge = .12 + .3 * stripeFootprint;
        float yellow = smoothstep(.5 - stripeEdge, .5 + stripeEdge, stripe);
        yellow = mix(yellow, .5, smoothstep(1.2, 2.6, stripeFootprint));
        vec3 rubber = mix(vec3(.018), vec3(.72, .48, .045), yellow);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.78, 0.73), paintMask * (1. - raised));
        diffuseColor.rgb = mix(diffuseColor.rgb, rubber, raised * (1. - offRoad));
        // Potholes: broken, crumbled asphalt at the rim, then the exposed
        // stone bed, darker the deeper it lies.
        float holeDepth = smoothstep(.004, .04, -height) * (1. - offRoad);
        float holeRim = smoothstep(.0008, .004, -height) * (1. - smoothstep(.006, .02, -height)) *
          (1. - offRoad);
        if (holeRim + holeDepth > 0.) {
          vec3 bed = textureGrad(gravelMap, vRoadXZ / .8, groundDx / .8, groundDy / .8).rgb;
          bed = mix(vec3(dot(bed, vec3(.3, .59, .11))), bed, .5) * vec3(.62, .6, .57);
          diffuseColor.rgb = mix(diffuseColor.rgb, bed, holeDepth * .9);
          diffuseColor.rgb *= 1. - .45 * holeDepth;
          // The rim is broken: lighter crumbs in patches, not a ring.
          float crumbs = smoothstep(.35, .75, texture2D(roadWetnessMap, vRoadXZ / .6).r);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.18 + .012, holeRim * crumbs);
        }
      `
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <roughnessmap_fragment_road>',
        `
        float roadFilm = 0.;
        // Tyres polish their tracks slightly smoother than the rest.
        roughnessFactor = mix(roughnessFactor, .82, wheelTrack * .7);
        // Loose stones in a pothole's bed are matt; in rain it holds a puddle.
        roughnessFactor = mix(roughnessFactor, 1., holeDepth);
        float puddle = smoothstep(.012, .03, -height) * roadWetness * (1. - offRoad);
        roughnessFactor = mix(roughnessFactor, .03, puddle);
        diffuseColor.rgb *= 1. - .35 * puddle;
        if (roadWetness > .001) {
          float waterMask = texture2D(roadWetnessMap, vRoadXZ / 32.).r;
          roadFilm = smoothstep(.32, .75, waterMask);
          float unresolvedFilm = smoothstep(25., 75., length(cameraPosition.xz - vRoadXZ));
          roadFilm = mix(roadFilm, .48, unresolvedFilm) * (1. - offRoad);
          roughnessFactor = mix(.90, .60, roadFilm);
          diffuseColor.rgb *= mix(1., .9, roadFilm);
        }
      `
      );
      // Overpasses shade the road from the sun (the shadow map reaches only a
      // few metres round the car), and inside the tunnel only its lamps light
      // it, fading in over the first metres from each portal.
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <lights_fragment_begin>',
          `float tunnelLit = tunnelCover(vRoadXZ.x, roadLat);
          float structureSun = (1. - tunnelLit) * (1. - bridgeShade(vRoadXZ));
          ` +
            THREE.ShaderChunk.lights_fragment_begin.replace(
              'getDirectionalLightInfo( directionalLight, directLight );',
              'getDirectionalLightInfo( directionalLight, directLight );\ndirectLight.color *= structureSun;'
            )
        )
        .replace(
          '#include <lights_fragment_end>',
          // Sky light gives way to the lamps' (headlamps still add theirs).
          `irradiance = mix(irradiance, tunnelLamps(vRoadXZ) * PI, tunnelLit);
          iblIrradiance *= 1. - tunnelLit;
          radiance *= 1. - .85 * tunnelLit;
          #include <lights_fragment_end>`
        );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
        #ifdef USE_CLEARCOAT
          material.clearcoat *= mix(1., mix(.4, 1.35, roadFilm), roadWetness) * (1. - .85 * offRoad);
          material.clearcoatRoughness = min(1., mix(material.clearcoatRoughness,
            mix(.52, .28, roadFilm) + geometryRoughness, roadWetness));
        #endif
      `
      );
    };
    ground.material.customProgramCacheKey = () =>
      'continuous-asphalt-roadside-country-road-structures';
    ground.material.needsUpdate = true;
  }

  const wetColour = new THREE.Color(0xa3a9af);
  return {
    fields,
    setRain(enabled) {
      this.setWetness(enabled ? 1 : 0, true);
    },
    // How wet the road is (0 to 1), as rain sets in or the road dries. The
    // material rebuilds only when the clear coat comes or goes.
    setWetness(level, rebuild = false) {
      roadWetness.value = level;
      if (!ground) return;
      const material = ground.material,
        coated = material.clearcoat > 0;
      material.color.set(0xc8c8c8).lerp(wetColour, level);
      material.roughness = 1 - 0.25 * level;
      material.clearcoat = 0.55 * level;
      material.clearcoatRoughness = 0.12 + 0.28 * level;
      material.envMapIntensity = 1 + 0.05 * level;
      material.bumpScale = 0.003 - 0.0012 * level;
      // Water fills the pores: a wet road shows less relief.
      material.normalScale.setScalar(1 - 0.45 * level);
      if (rebuild || coated !== material.clearcoat > 0) material.needsUpdate = true;
    },
    update(x, z) {
      roadCenter.value.set(x, z);
      if (ground) ground.position.set(Math.round(x / 30) * 30, -0.003, Math.round(z / 10) * 10);
    },
  };
}
