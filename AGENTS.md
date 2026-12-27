# Kingdom Strategy PvP — Agent Guidelines

## Workspace Hygiene Rules
- **Edit source files directly** (`js/*.js`, `index.html`, `style.css`) using file editing tools.
- **Never** leave one-off helper scripts (`fix_*.py`, `patch_*.py`, `print_func*.py`, `scratch_*`, `*.bak`, or `diff_*`) inside the project directory. Use Antigravity's conversation scratch folder if a temporary script is ever needed.
- **Always use UTF-8 without BOM** when reading or writing files so UI emojis (`🪙`, `🌾`, `🗼`, `🔨`, etc.) are never corrupted into `?` or mojibake.

## Module Map (`js/` load order in `index.html`)
All scripts load as classic `<script>` tags sharing the browser global lexical scope. `init()` is bootstrapped at the bottom of `js/13-walls-defenses.js` after every script has parsed. Any new module must be included in `index.html` **before** `js/13-walls-defenses.js` (or keep the bootstrap last).

0. `js/00-rng.js` — Deterministic `cyrb128` + `sfc32` seeded PRNG (`GameRNG`) with separated streams (`terrain`, `deposits`, `forest`, `sim`, `names`, `vfx`), seed resolution, and state snapshot/checksum helpers.
0b. `js/00b-icons.js` — Shared vector SVG icon registry, DOM `[data-icon]` hydration, SVG cursor data-URI helper, and 2D canvas icon renderer.
1. `js/01-config.js` — `WEAPONS`, `ARMORS`, `BASE_STATS`, `BUILDING_TYPES`, `WORKSHOP_PRODS`, unit/siege costs, `window.onerror`, `startMusic()`, name generator, item emojis.
2. `js/02-terrain-grid.js` — Spatial hash grids (`unitGrid`, `buildingGrid`, `spatialGrid`), global economy/selection/camera/wall/repair state, symmetric `MOUNTAINS`, `TERRAIN_HEIGHT_MAP`, `getTerrainHeight()`, `getFloorHeight()`.
3. `js/03-init-world.js` — Menu/settings listeners, `init()`, `restartGame()`, `buildTerrain()`, deposit sparks, procedural trees, `createInitialBases()`.
4. `js/04-entities-meshes.js` — `createEntity()`, shared geometry/material caches, procedural 3D meshes, weapon meshes, `applyEquipmentStats()`.
5. `js/05-camera-pathfinding.js` — Camera controls, `pathGrid`/`clearanceGrid`/`regionGrid`/flowfields, `BinaryHeap`, A* pathfinding, terrain raycasting.
6. `js/06-movement-spawning.js` — `handleSpawning()`, `handlePeasantWander()`, chained wall helpers, 2.5D unit movement & push collision resolution, interception math.
7. `js/07-combat-projectiles.js` — `handleCombat()`, siege combat, `spawnProjectile()`, `updateProjectiles()`, splash radius queries.
8. `js/08-economy-training.js` — `processSoldierQueue()`, `updateEconomyWorkers()`, harvesting/workshops/loadhouses/wagons, unit training & disbanding.
9. `js/09-input-placement.js` — Building placement & ghosts, mouse/selection/right-drag/rally/control-group listeners, keyboard hotkeys, `handleCameraMovement()`.
10. `js/10-ai.js` — `runAI()`, `spawnHardBotUnit()`, `runHardModeAI()`.
11. `js/11-ui-hud.js` — `getLedger()`, `forceUpdateUI()`, `updateSelectionHUD()`, `Zzz` toggles, unit category filters, `drawMinimap()`, game-over handling.
12. `js/12-game-loop.js` — `gameLoop()`, food/luxury/starvation/homelessness, Spy disguise, Assassin stealth, healthbars, `dealDamage()`, `triggerDeath()`, market & auto-trade.
12b. `js/12b-commands.js` — Serializable PvP command queue and deterministic command executors (`PvpCommands`).
12c. `js/12c-pvp-network.js` — 6-character room-code WebRTC P2P networking (PeerJS + `BroadcastChannel` + manual SDP fallback), lobby controller (`PvpNetwork`), and 20 Hz turn lockstep (`PvpLockstep`).
12d. `js/12d-wall-construction.js` — Topology-aware fortification construction scheduler (clusters, chamfer depth, blocker DAG, 2D umbrella tickets, priority yielding, manual construct/cancel/reset/flowfield safeguards) and zero-lag incremental `pathGrid`/`clearanceGrid`/local-BFS `regionGrid`/`_losObstacleSAT` updates with neighbor-mesh coalescing.
13. `js/13-walls-defenses.js` — `getWallPoints()`, towers, ramps, gatehouses, `updateDefenses()`, and the `DOMContentLoaded` / `setTimeout(init, 1)` bootstrap.

## Important Codebase Invariants
- **Tower Tiles**: `tower_tile` entities delegate health, damage (`dealDamage`), selection, and repair (`getParentTowerIfTile`) to their parent `tower` via `parentId`.
- **Entity Removal**: Never splice `entities` mid-iteration inside `gameLoop`; mark `isDead = true` / `state = "dead"` so end-of-frame cleanup removes them safely.
- **Three.js Static Matrices**: Completed static buildings disable `matrixAutoUpdate` once `isStaticMatrixApplied` is set; call `updateMatrixWorld(true)` if moving or modifying static meshes.
- **PvP Architecture Direction**: Separate **faction ownership** (`entity.faction`: `"red"` vs `"blue"`) from **local viewer** (`localFaction`), avoid reading `.mesh` flags inside simulation logic, and move toward a fixed simulation tick + deterministic command queue.

## Verification
Run the project check script after every code or HTML edit and fix all reported issues before finishing:
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/check.ps1
```
