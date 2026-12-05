// Performance benchmark: drives the demo in headless Chrome over a few fixed
// scenes and records how long frames take, so a change can be compared with
// what came before.
//
//   npm start                                  (in another terminal)
//   npm run bench -- --label before            writes bench/before.json
//   npm run bench -- --compare before after    prints the two side by side
//
// Options: --url (default http://127.0.0.1:52259/), --seconds per scene (8),
// --only day,night (a subset of the scenes), --chrome (path to Chrome).
//
// A laptop warming up over a run slows later scenes by 10–20%, so two runs
// made one after the other compare unfairly. For a fair A/B, serve the old
// version too (a git worktree on another port) and pass it as --base: each
// scene is then measured on both, in turn, and both results are saved
// (`<label>-base.json` and `<label>.json`) and compared.
//
//   npm run bench -- --base http://127.0.0.1:52261/ --label after
//
// Each scene is measured twice, in two browsers:
//  - paced: the display's 60 Hz, as a player sees it. Frame pacing (how
//    many frames ran late) and the JavaScript time of each frame, draw calls
//    per frame;
//  - flat out: no vsync and the demo's frame cap off (?fps=0), so the frame
//    rate shows how much work a frame is, GPU included.
// Math.random is seeded, so traffic and weather play out the same each run.
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? fallback : args[i + 1];
};

const scenes = [
  { name: 'day', query: 'at=1200&time=13' },
  { name: 'night', query: 'at=1200&time=22.5' },
  { name: 'rain-night', query: 'at=1200&time=22.5&weather=rain' },
  { name: 'cockpit', query: 'at=1200&time=13', keys: ['KeyC'] },
  // Back the next day: the time last played (night) is remembered, and the
  // day comes on after loading.
  { name: 'night-to-day', query: 'at=1200&time=13', stored: { time: 22.5 } },
  // The real road, with its villages' buildings.
  { name: 'route', query: 'route=n08&at=1200&time=13' },
];

const metrics = [
  ['flatFps', 'flat-out FPS', 1, 'higher'],
  ['flatMs', 'flat-out ms/frame', 2, 'lower'],
  ['flat99', 'flat-out worst 1% ms', 1, 'lower'],
  ['pacedHz', 'paced FPS', 1, 'higher'],
  ['late', 'paced late frames %', 1, 'lower'],
  ['js50', 'JS ms/frame median', 2, 'lower'],
  ['js90', 'JS ms/frame 90%', 2, 'lower'],
  ['js99', 'JS ms/frame 99%', 2, 'lower'],
  ['draws', 'draw calls/frame', 0, 'lower'],
  ['compiles', 'shaders compiled in play', 0, 'lower'],
  ['heapMb', 'JS heap MB', 0, 'lower'],
  ['loadS', 'load s', 1, 'lower'],
];

if (args.includes('--compare')) {
  const [a, b] = args.slice(args.indexOf('--compare') + 1);
  const read = (label) => JSON.parse(readFileSync(join(root, 'bench', `${label}.json`), 'utf8'));
  compare(read(a), read(b));
  process.exit(0);
}

const url = option('url', 'http://127.0.0.1:52259/');
const seconds = Number(option('seconds', 8));
const only = option('only', '')?.split(',').filter(Boolean);
const label = option('label', new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-'));
const chromePath = option(
  'chrome',
  process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    : 'google-chrome'
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The page's own instrumentation, in place before its scripts run.
const instrument = `
  {
    // Each scene from scratch: no settings remembered from the last.
    try {
      localStorage.clear();
      // (#stored=…: settings as a returning visitor's browser keeps them.)
      const stored = location.hash.match(/stored=(.*)/);
      if (stored) localStorage.setItem('bmw-driver:settings', decodeURIComponent(stored[1]));
    } catch {}
    let seed = 20261205;
    Math.random = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    window.__bench = { frames: [], links: 0, draws: 0, start: performance.now() };
    const b = window.__bench;
    const proto = WebGL2RenderingContext.prototype;
    const link = proto.linkProgram;
    proto.linkProgram = function (p) { b.links++; return link.call(this, p); };
    for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) {
      const draw = proto[name];
      proto[name] = function (...a) { b.draws++; return draw.apply(this, a); };
    }
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => raf((t) => {
      const draws = b.draws, from = performance.now();
      cb(t);
      b.frames.push([t, performance.now() - from, b.draws - draws]);
    });
  }
`;

async function launch(flat) {
  const port = 9300 + Math.floor(Math.random() * 600);
  const dir = mkdtempSync(join(tmpdir(), 'bench-chrome-'));
  const chrome = spawn(
    chromePath,
    [
      '--headless=new',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${dir}`,
      '--use-angle=metal',
      '--enable-gpu',
      '--ignore-gpu-blocklist',
      '--mute-audio',
      '--window-size=1600,900',
      '--no-first-run',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      ...(flat ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : []),
      'about:blank',
    ],
    { stdio: 'ignore' }
  );
  let page;
  for (let i = 0; i < 75 && !page; i++) {
    await sleep(200);
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      page = list.find((t) => t.type === 'page');
    } catch {}
  }
  if (!page) throw new Error('Chrome did not start: try --chrome <path>.');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  let id = 0;
  const pending = new Map();
  const errors = [];
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m);
      pending.delete(m.id);
    } else if (m.method === 'Runtime.exceptionThrown')
      errors.push(
        m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text
      );
  });
  const send = (method, params = {}) =>
    new Promise((r) => {
      const i = ++id;
      pending.set(i, r);
      ws.send(JSON.stringify({ id: i, method, params }));
    });
  const evaluate = async (expression) =>
    (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result
      ?.result?.value;
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1600,
    height: 900,
    deviceScaleFactor: 2,
    mobile: false,
  });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: instrument });
  return {
    send,
    evaluate,
    errors,
    close() {
      ws.close();
      chrome.kill();
      setTimeout(() => rmSync(dir, { recursive: true, force: true }), 500);
    },
  };
}

const percentile = (values, p) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? NaN;
};

async function run(browser, scene, flat, url) {
  const query = scene.query + (flat ? '&fps=0' : '');
  const hash = scene.stored ? `#stored=${encodeURIComponent(JSON.stringify(scene.stored))}` : '';
  // (The url may carry options of its own: ?models=0 for the base, say.)
  await browser.send('Page.navigate', {
    url: `${url}${url.includes('?') ? '&' : '?'}${query}${hash}`,
  });
  const begun = Date.now();
  let loadS = NaN;
  while (Date.now() - begun < 90000) {
    await sleep(200);
    const state = await browser.evaluate(
      `document.body?.dataset.error ? 'error' : document.querySelector('#status.done') ? 'done' : ''`
    );
    if (state === 'error') throw new Error(await browser.evaluate('document.body.dataset.error'));
    if (state === 'done') {
      loadS = (Date.now() - begun) / 1000;
      // (Each one compiled from here on stalls a frame while driving.)
      await browser.evaluate('__bench.linksAt = __bench.links');
      break;
    }
  }
  for (const code of scene.keys ?? [])
    await browser.evaluate(
      `dispatchEvent(new KeyboardEvent('keydown', { code: '${code}', bubbles: true })),
       dispatchEvent(new KeyboardEvent('keyup', { code: '${code}', bubbles: true }))`
    );
  // Settle: shaders warm, the camera arrives, the loading screen is gone.
  await sleep(3000);
  await browser.evaluate('__bench.frames.length = 0');
  const from = Date.now();
  await sleep(seconds * 1000);
  const wall = (Date.now() - from) / 1000;
  const data = await browser.evaluate(`({
    frames: __bench.frames.slice(),
    compiles: __bench.links - __bench.linksAt,
    heap: performance.memory?.usedJSHeapSize ?? 0,
    driving: document.body.dataset.autopilot,
  })`);
  // Ticks that drew nothing (skipped by a frame cap) are left out.
  const frames = data.frames.filter((f) => f[2] > 0);
  const intervals = frames.slice(1).map((f, i) => f[0] - frames[i][0]);
  // (Left running, the page would take the GPU from the other browser's.)
  await browser.send('Page.navigate', { url: 'about:blank' });
  return { frames, intervals, wall, loadS, compiles: data.compiles, heap: data.heap };
}

function compare(a, b) {
  console.log(`\n${a.label}  →  ${b.label}\n`);
  for (const scene of Object.keys(b.scenes)) {
    if (!a.scenes[scene]) continue;
    console.log(scene);
    for (const [key, name, digits, better] of metrics) {
      const x = a.scenes[scene][key],
        y = b.scenes[scene][key];
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const change = x === 0 ? (y === 0 ? 0 : Infinity) : ((y - x) / x) * 100;
      const good = better === 'higher' ? change > 2 : change < -2;
      const bad = better === 'higher' ? change < -2 : change > 2;
      const mark = good ? '  better' : bad ? '  worse' : '';
      console.log(
        `  ${name.padEnd(24)} ${x.toFixed(digits).padStart(8)} → ${y.toFixed(digits).padStart(8)}` +
          `  ${(change >= 0 ? '+' : '') + change.toFixed(0)}%${mark}`
      );
    }
  }
}

const base = option('base', null);
const runs = [
  ...(base ? [{ url: base, label: option('base-label', `${label}-base`) }] : []),
  { url, label },
].map((r) => ({
  ...r,
  result: {
    label: r.label,
    date: new Date().toISOString(),
    url: r.url,
    seconds,
    viewport: '1600×900 @2x',
    scenes: {},
  },
}));
const paced = await launch(false),
  flat = await launch(true);
try {
  for (const scene of scenes) {
    if (only?.length && !only.includes(scene.name)) continue;
    for (const { url, label, result } of runs) {
      process.stdout.write(`${scene.name}${runs.length > 1 ? ` (${label})` : ''}… `);
      const p = await run(paced, scene, false, url);
      const f = await run(flat, scene, true, url);
      const js = p.frames.map((x) => x[1]);
      const budget = 1000 / 60;
      const s = (result.scenes[scene.name] = {
        flatFps: f.frames.length / f.wall,
        flatMs: (f.wall * 1000) / f.frames.length,
        flat99: percentile(f.intervals, 0.99),
        pacedHz: p.frames.length / p.wall,
        // A frame is late when it came more than half a frame after the last.
        late: (100 * p.intervals.filter((x) => x > budget * 1.5).length) / p.intervals.length,
        js50: percentile(js, 0.5),
        js90: percentile(js, 0.9),
        js99: percentile(js, 0.99),
        draws: percentile(
          p.frames.map((x) => x[2]),
          0.5
        ),
        compiles: p.compiles,
        heapMb: p.heap / 1048576,
        loadS: p.loadS,
      });
      console.log(
        `${s.flatFps.toFixed(0)} FPS flat out, JS ${s.js50.toFixed(2)} ms, ${s.draws} draws, ` +
          `${s.late.toFixed(1)}% late, ${s.compiles} compiled in play`
      );
    }
  }
} finally {
  const errors = [...paced.errors, ...flat.errors];
  if (errors.length) console.log('Page errors:\n' + errors.slice(0, 5).join('\n'));
  paced.close();
  flat.close();
}
mkdirSync(join(root, 'bench'), { recursive: true });
for (const { label, result } of runs) {
  writeFileSync(join(root, 'bench', `${label}.json`), JSON.stringify(result, null, 2) + '\n');
  console.log(`Saved bench/${label}.json`);
}
if (runs.length > 1) compare(runs[0].result, runs[1].result);
process.exit(0);
