# Open-MilSim

Private. Concept stage. No game build yet.

A realistic military simulation with persistent progression that does not punish newcomers.

- Arma 3 level realism on everything except progression
- HUNGER style persistent progression, without the gear gap that kills new players in extraction shooters
- Built for people who do not like PvE

## Docs

- [docs/design.md](docs/design.md): goals, working direction, open questions
- [docs/prototype-notes.md](docs/prototype-notes.md): what to keep from the prototype, known bugs, and where it conflicts with the design
- [docs/weapons-catalog-notes.md](docs/weapons-catalog-notes.md): what is in the weapons data table and what is wrong with it

## Reference prototype

`reference/gemini-prototype-r187.html` is a complete single file Three.js r187 prototype generated with Gemini (title "Operation Hunger: Frontier", ballistics and physiology version). Open it in a browser to try it. Earlier versions are in the git history.

Worth keeping from it:

- The three layer split: data tables, a pure simulation core, a web adapter
- Ballistics (RK4, G1 and G7 drag, wind, Coriolis, spin drift), physiology (load carriage, blood loss, shock) and the mobile touch controls

Not a base for the game, because it is built around things this project does not want: AI hostiles, a credit economy and a talent tree. Details and known bugs are in the notes.

## Reference modules

`reference/modules/weapons_catalog.js` is a plain data table of 17 ammo types and 31 weapons, also generated with Gemini. It is not used by anything yet. The audio module that came with it was cut off in the paste, so it is not here.
