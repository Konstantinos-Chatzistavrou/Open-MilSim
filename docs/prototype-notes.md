# Prototype notes

File: `reference/gemini-prototype-r187.html`

Single file Three.js r187 prototype (WebGPU, with a WebGL2 fallback). 2,300 lines and complete. The inline script passes a syntax check and `three@0.187.0` exists on npm. It has not been opened in a browser yet.

## Worth keeping

- Three layers: JSON data tables, a pure simulation core (no DOM, no Three.js), and a web adapter. The core runs headless in Node, which is how the hit test below was run. This matches the plan to carry `core/` and `data/` over to UE5.
- Fixed 60 Hz simulation tick, with the renderer only reading snapshots
- Ballistics: drag, wind, gravity, zeroing, ricochet, speed of sound delay for distant shots, supersonic crack
- Anatomical health: blood volume in mL, light and heavy bleeds, leg fracture, heart rate, suppression, timed medical use
- Mobile touch scheme and HUD: compass, scope overlay, rangefinder map

## Known problems

1. **Bullets tunnel through targets.** A bullet at 880 m/s moves 14.7 m per tick, but a hit is only tested at the end point of each step against a 0.65 m radius. Headless test, M4A1 aimed dead centre at a standing target, 400 shots per row:

   | Range | As shipped | 8 substeps per tick |
   |-------|-----------|---------------------|
   | 15 m  | 100%      | 100%                |
   | 30 m  | 0%        | 100%                |
   | 60 m  | 0%        | 100%                |

   Whether a shot hits depends on where the step happens to land. Fix: test the whole segment each tick, or substep.
2. **Dispersion is applied wrongly.** The same random value is added to the x and z components, which biases the spread diagonally, and the direction is not normalised afterwards.
3. **The UE conversion mirrors the world.** `X_ue = Z_web` should be `X_ue = -Z_web`. Three.js is right handed with -Z forward, UE is left handed with +X forward, so the current mapping flips handedness.
4. **The arms zone can never be hit.** The hit zone is chosen by height only (head, thorax, stomach, legs).
5. **Drag uses a single G1 ballistic coefficient scalar**, not a G1 drag table. Fine for a prototype, not Arma level.
6. **Death costs no gear.** On death only the raid loot is lost. Weapons and armor are never lost, so there is no extraction risk.

## Conflicts with the design goals

- Hostile AI fireteams (10 to 18 per sector) are PvE
- Credits, a market and a talent tree with perks such as +12% muzzle velocity and -15% recoil are vertical progression
- Armor tiers are bought with credits (IIIA up to IV)
- Single player and client side only, so none of it tests the multiplayer assumptions
