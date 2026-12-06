# Prototype notes

File: `reference/gemini-prototype-r187.html` (the "Ballistics and Physiology" version)

Single file Three.js r187 prototype, 2,596 lines and complete. It replaces the earlier simpler version, which is still in the git history. The inline script passes a syntax check and `three@0.187.0` exists on npm. It has not been opened in a browser yet. The simulation core was run headless in Node for the results below.

## Worth keeping

- Three layers: JSON data tables, a pure simulation core (no DOM, no Three.js), and a web adapter. This matches the plan to carry `core/` and `data/` over to UE5.
- Fixed 60 Hz simulation tick, with the renderer only reading snapshots
- Ballistics: RK4 integration, G1 and G7 drag tables, humidity and pressure based air density, wind shear, Coriolis, Miller gyroscopic stability, spin drift, SAAMI free recoil, barrel heating, a live range card (DOPE) generator. The drag equation itself is correct (`a = pi/8 * rho * Cd / BC_SI * v^2`).
- Physiology: Pandolf load carriage energy cost, ATLS hemorrhagic shock classes, blood volume in mL, arterial and venous bleeds, leg fracture, heart rate, timed medical use
- Mobile touch scheme and HUD: compass, scope overlay, rangefinder map

Sample range card from the headless run (ISA, 100 m zero): 7.62 M80 is 629 m/s and 42 cm low at 300 m, 503 m/s and 185 cm low at 500 m. These look plausible but have not been checked against a published table.

## Known problems

1. **Bullets still tunnel through targets.** Integration is better (RK4) but a hit is still only tested at the end point of each step against a 0.65 m radius. At 950 m/s a bullet moves about 16 m per tick. Headless test, M4A1 aimed dead centre at a standing target, 400 shots per row:

   | Range  | One step per tick | 8 substeps per tick |
   |--------|-------------------|---------------------|
   | 15 m   | 0%                | 0%                  |
   | 30 m   | 0%                | 24%                 |
   | 60 m   | 100%              | 100%                |
   | 100 m  | 0%                | 91%                 |

   Whether a shot hits depends on where a step happens to land. An earlier note here said substepping fixes this. That was wrong: even 8 substeps move the bullet about 2 m each, which is more than the 1.3 m target width. The fix is to test the line segment between the old and new position against the target every step.
2. **The built in "peer reviewed benchmark" suite fails 2 of 9 checks and mostly proves nothing.**
   - Miller stability for M855 in a 1:7 twist: 2.50 against the 1.98 it expects (26% off)
   - SAAMI recoil energy for M80 in a 4.8 kg rifle: 15.9 J against 17.5 J (9.3% off, tolerance is 8%)
   - Most of the passes (Pandolf, spin drift, ATLS, speed of sound) compare a formula with a hand evaluation of the same formula
   - The only independent check is M80 velocity at 300 m: 629 m/s against 646 m/s (2.6% off)

   Real validation needs outside data, such as published range tables or a ballistics calculator.
3. **Muzzle velocity ignores barrel length.** `barrelLengthM` is in the data but never used. The 368 mm M4A1 fires M855 at 950 m/s, which is closer to a 20 inch rifle.
4. **Dispersion is applied wrongly.** The same random value is added to the x and z components, which biases the spread diagonally, and the direction is not normalised afterwards.
5. **The UE conversion still mirrors the world.** `X_ue = Z_web` should be `X_ue = -Z_web`. Three.js is right handed with -Z forward, UE is left handed with +X forward, so the current mapping flips handedness.
6. **The arms zone can never be hit.** The hit zone is chosen by height only (head, thorax, abdomen, legs).
7. **The zero is recomputed with RK4 on every shot** (up to about 1,300 acceleration evaluations). It should be cached per weapon, ammo and zero distance.

## Conflicts with the design goals

- Hostile AI fireteams (10 to 18 per sector) are PvE
- Credits, a market tab and 16 talents are vertical progression. Some are pure perks (recoil, faster reload, loot credit value) and others are physiological (load, metabolism).
- Single player and client side only, so none of it tests the multiplayer assumptions
