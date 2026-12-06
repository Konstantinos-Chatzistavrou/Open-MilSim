# Open-MilSim design (working draft)

Status: concept. Nothing here is locked except the goals.

## Goals

- Arma 3 level realism on everything except progression
- HUNGER style persistent progression
- Friendly to newcomers: no progression gap like the one in extraction shooters
- No PvE if possible. Undecided between no PvE and a story mode
- A hit like Arma or Escape from Tarkov, with concurrent players never dropping below 3K

## Working direction

These are directions to test, not decisions.

- Horizontal progression: qualifications and roles, not armor or ammo tiers
- Free standard issue kit every deployment, so a veteran and a rookie start with the same gear
- Separate rookie matchmaking pool for the first 10 to 15 hours
- Small matches (12 to 24 players) so a thin population still works
- A persistent war front that carries across matches, instead of an authored story
- Boot camp tutorial
- Game master tool in the style of Arma's Zeus
- No AI filler. AI quality is the most common Arma complaint
- Plan for 200 to 300 concurrent players. A 3K floor comes from content cadence and creator marketing, not from design alone

## Benchmarks

- Arma 3 and Arma Reforger: the realism target and the newcomer barrier to beat
- HUNGER (Good Fun Corp): PvPvE extraction RPG with no-wipe persistent progression
- Gray Zone Warfare: peaked around 11K concurrent and fell to about 3.2K within three months, so a 3K floor is hard to hold even for a hit
- Hell Let Loose and Squad: proof that team based realistic shooters hold a large audience

## Open questions

- Platform: Reforger mod, standalone UE 5.8 build, or web first
- PvE: none, or story mode
- Hosting cost: free plans and donations do not cover server authoritative PvP
- Cheating: an open source client makes anti-cheat much harder
- Open Grid reuse: can `packages/vehicle-physics` and the shared `core/` carry over
- Name: do not ship a title that contains "Hunger". HUNGER is an existing game from Good Fun Corp
