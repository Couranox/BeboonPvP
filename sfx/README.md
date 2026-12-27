# Moddable Sound Effects (`sfx/`)

Kingdom Strategy Pro ships with a **hybrid Web Audio SFX engine** ([01b-sfx.js](../js/01b-sfx.js)):

- Every sound effect works out of the box using built-in procedural Web Audio synthesizers (zero external files required).
- You can replace any individual sound effect—or build an entire sound pack—by dropping `.mp3`, `.ogg`, or `.wav` files into `sfx/` and registering them in `sfx/manifest.js` (or `sfx/manifest.json` when hosted over HTTP/HTTPS).
- All audio is strictly **presentation-only** and uses its own local PRNG. Swapping sound packs never changes gameplay, physics, or PvP lockstep determinism.

## Quick Start

1. Copy your audio file(s) into `sfx/` (for example `sfx/bow_twang.ogg` or `sfx/pack/sword1.mp3`).
2. Edit `sfx/manifest.js`:
   ```js
   window.SFX_MANIFEST = {
       basePath: "sfx/",
       sounds: {
           // 1. Single file
           "bow_shoot": "bow_twang.ogg",

           // 2. Multiple random variants
           "melee_clash": ["pack/sword1.mp3", "pack/sword2.mp3"],

           // 3. Full tuning config
           "siege_impact": {
               files: ["boom.wav"],
               volume: 1.1,
               pitchMin: 0.9,
               pitchMax: 1.05,
               cooldownMs: 120,
               maxVoices: 3,
               maxDist: 120
           }
       }
   };
   ```
3. Reload the game. Any sound ID not listed—or any file that fails to load—falls back cleanly to the built-in synth.

> **Why both `manifest.js` and `manifest.json`?**
> `sfx/manifest.js` works when double-clicking `index.html` locally over `file://` (no CORS issues) as well as over HTTP/HTTPS. When served over HTTP/HTTPS, `sfx/manifest.json` is also fetched and merged on top if present.

## All 24 Sound IDs

| ID | Category | Spatial | Default Max Dist | Description |
| --- | --- | :---: | :---: | --- |
| `ui_click` | UI | No | — | Menu / HUD button click |
| `ui_error` | UI | No | — | Invalid placement or missing resource |
| `order_move` | UI / Order | No | — | Move / rally / construct order issued |
| `order_attack` | UI / Order | No | — | Attack / fight-move / attack-ground order |
| `coin` | UI / Economy | No | — | Manual market buy or sell |
| `wave_horn` | Alert | No | — | Enemy AI attack wave horn |
| `victory` | Game Over | No | — | Victory fanfare |
| `defeat` | Game Over | No | — | Defeat chord |
| `build_place` | Building | Yes | 90 | Blueprint or wall plan placed |
| `build_complete` | Building | Yes | 85 | Building or fortification completed |
| `building_collapse` | Building | Yes | 110 | Structure destroyed |
| `unit_trained` | Training | Yes | 95 | Soldier or mercenary finished training |
| `siege_trained` | Training | Yes | 95 | Siege engine rolled out of Siege Shop |
| `chop_wood` | Economy | Yes | 42 | Close-up woodcutter axe chop |
| `mine_hit` | Economy | Yes | 42 | Close-up miner pickaxe clink |
| `melee_clash` | Combat | Yes | 65 | Light/medium melee hit |
| `melee_heavy` | Combat | Yes | 68 | Heavy melee hit (axe/mace/halberd/etc.) |
| `bow_shoot` | Combat | Yes | 68 | Short bow, longbow, or sling release |
| `crossbow_shoot` | Combat | Yes | 72 | Crossbow or ballista bolt release |
| `arrow_hit` | Combat | Yes | 60 | Non-explosive projectile hit |
| `unit_death` | Combat | Yes | 55 | Subtle unit fall cue |
| `siege_launch` | Siege | Yes | 95 | Catapult, trebuchet, or mangonel launch |
| `siege_impact` | Siege | Yes | 115 | Explosive siege boulder impact |
| `ram_hit` | Siege | Yes | 90 | Battering ram thud against structure |

## Runtime Modding API (`window.SFX`)

You can inspect, test, or dynamically swap sound packs from the browser console or future mod scripts:

- `SFX.listSounds()` — returns an array of all 24 sound IDs and their active config/override status.
- `SFX.test(id)` — plays a sound immediately (bypasses pause and distance culling).
- `SFX.registerOverride(id, entry)` — registers or replaces a custom sound entry at runtime.
- `SFX.loadManifest(manifestObjOrUrl)` — merges a manifest object or fetches a JSON manifest URL.
- `SFX.setVolume(v)` / `SFX.getVolume()` — sets or reads master SFX volume (`0`–`1`, persisted in `localStorage`).
- `SFX.play(id, opts)` / `SFX.playAt(id, x, z, opts)` — triggers a sound programmatically.
