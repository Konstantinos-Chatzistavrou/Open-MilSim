# Open-MilSim

Private. Concept stage. No playable build yet.

A realistic military simulation with persistent progression that does not punish newcomers.

- Arma 3 level realism on everything except progression
- HUNGER style persistent progression, without the gear gap that kills new players in extraction shooters
- Built for people who do not like PvE

## Docs

- [docs/design.md](docs/design.md): goals, working direction, open questions

## Reference prototype

`reference/gemini-prototype-excerpt.html` is a partial export of a Gemini generated Three.js (WebGPU) prototype called "Operation Hunger: Frontier".

It does not run as is. The export only contains the changed sections, and the 23 places where code was left out are marked `<!-- ... existing code ... -->`. The `<style>` and `<script>` tags, `gameLoop`, `buildRaidWorld` and the audio code are all missing.

Worth keeping from it:

- Mobile touch scheme: left stick with sprint lock, right-half look zone, drag-to-aim fire button, lean and stance buttons
- HUD layout: compass strip, vitals, tactical map and pack overlays
- Quality tiers (pixel ratio and view distance) and persistent settings

Not a base for the game, because it is built around things this project does not want:

- AI patrol contracts ("Eliminate Patrols")
- A loot value economy and skill points (vertical progression)
- A procedural 400 m x 400 m map with 20 minute raids
