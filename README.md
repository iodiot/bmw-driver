# BMW M5 F10

![BMW M5 F10 driving into a tunnel at night, oncoming traffic on the left](docs/media/driving-demo.gif)

A real-time driving simulation of a BMW M5 F10 in the browser, built on plain Three.js and WebGL2.

- Live: https://iodiot.github.io/bmw-driver/
- Dnipro – Zaporizhzhia on the N-08: https://iodiot.github.io/bmw-driver/?zp

## Features

- **Endless motorway**: a dual carriageway with oncoming traffic, procedural bends and hills, bridges, a tunnel, service areas with a fuel station and a village. It is different on every visit.
- **Real route**: the N-08 from Dnipro to Zaporizhzhia, rebuilt from OpenStreetMap and SRTM data. It has the real bends, heights, villages, buildings, fuel stations and two police checkpoints, shelterbelts between the fields, and a card at the end with the time, speeds, fuel and fines.
- **Vehicle physics**: tyre slip and grip, per-wheel suspension loads, a seven-speed M DCT, DSC, brakes that heat up, and dents and scratches where the car hits something.
- **Traffic**: Logans, Octavias, Camrys, Passats and Sprinters (real models, recoloured per car, with turning wheels, lamps and Ukrainian plates) among made-up hatchbacks, SUVs, estates, people carriers and pickups, on an intelligent-driver model with lane changes, cars in a hurry flashing their way past, police chases and pull-overs by a National Police Octavia. Vehicles are instanced meshes, so all the traffic takes a few dozen draw calls.
- **Autopilot**: lane keeping, curve-speed planning, overtaking, slowing through checkpoints and stopping to refuel when the tank runs low (it starts with a random amount).
- **World**: time of day, rain, snow, fog and storms, headlight light patterns, projected sun shadows, a road-ahead minimap and door mirrors.
- **Picture**: bloom, a grade by time of day and weather, vignette, night grain, a sun lens flare, eyes adapting in the tunnel and a view that widens with speed, all in one pass of about 1 ms.
- **Sound**: a recorded V8, recorded crashes, guardrail scrapes, thunder and indicator, synthesised road and wind noise, passing cars with their Doppler shift, the gearbox clicking in the cabin, and live Ukrainian radio. A gamepad rumbles over bumps and in hits.
- **Capture**: a photo, or a 10 s, 30 s or one-minute video with sound.

## Run

Requires Node.js 20 or later.

```sh
npm ci --ignore-scripts
npm start
```

Open http://127.0.0.1:52259/. Use `npm start -- --port 0` for any free port.

## Test and build

```sh
npm test               # unit tests (node:test)
npm run build          # static site in dist/
npm run format:check   # Prettier
npm run bench -- --label before    # performance, with npm start running
npm run bench -- --compare before after
```

`npm run bench` drives six fixed scenes (day, night, rainy night, cockpit, a returning visitor at night, the real route) in headless Chrome and saves frame times, JavaScript time per frame and draw calls to `bench/<label>.json`; `--compare` lists two runs side by side.

`npm run build` writes the deployable site to `dist/`, including the `zp/` link page. To rebuild the route data from `tools/route-n08/`, run `python3 tools/routes/build.py n08`.

## Controls

- **W / S** or arrows: accelerate and brake. **A / D**: steer. **Space** or **Shift**: handbrake. The car drives itself until you press a driving key.
- **C**: camera (chase, driver's seat, bonnet).
- **Q / E**: turn signals. **H**: high-beam assistant.
- **M**: sound. **N**: next radio station.
- **P**: photo. **V / L**: 10 s or 30 s video.
- **R**: restart. **Esc**: pause.
- Touch and gamepad are supported.

URL options: `?at=1900` (start position in metres), `?time=22` (hour), `?weather=rain|storm|fog`, `?season=winter`, `?fuel=40` (litres at the start), `?post=0` (no post-processing), `?fps=0` (no 60 FPS cap; `?fps=30` sets another), `?paused=1`, `?models=0` (no traffic models), `?showroom` (every traffic vehicle in turn, the camera circling it as it drives and runs through its lamps: `[` `]` switch, `L` steps the lamps, `K` repaints, `O` stops the camera).

## Layout

- `public/`: the app (ES modules, no framework). `viewer.js` wires the scene together.
- `public/assets/`: the car model, textures, audio and route data.
- `tests/`: unit tests for physics, traffic, road geometry and the UI logic.
- `tools/`: dev server, build, and route data builder.

## Credits

The BMW and traffic models, textures, sounds, map data and icons are credited in [public/assets/ATTRIBUTION.md](public/assets/ATTRIBUTION.md).
