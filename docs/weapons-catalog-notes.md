# Weapons catalog notes

`reference/modules/weapons_catalog.js` is a data table generated with Gemini: 17 ammo types and 31 weapons (ballistic coefficients, muzzle velocity at a reference barrel length, rate of fire, magazine, mass, accuracy, audio and mesh profile names). It is reference material and is not wired into any game code.

What was checked: the file parses as an ES module, every weapon points at an ammo type that exists, every ammo type is used, and no supersonic flag contradicts its muzzle velocity. The numbers themselves are not verified against published data.

## Known problems

- **The renaming is incomplete.** Display names are neutral, but the internal IDs are not. 14 weapon IDs still carry trademark style names (`hk416`, `aug`, `famas`, `mcx`, `scarh`, `sr25`, `mp5`, `mp7`, `p90`, `vec`, `saiga`, `g19`, `870`, `awm`). Several mesh IDs do too (`scar_tan`, `bullpup_aug`, `smg_mp5`, `svd_long`, `vss_integral`), and so do the ammo IDs `338_lapua` and `57x28_ss190`. The table below says IDs were stripped. They were not.
- **Some new names are very close to the originals**, for example G-19X against the Glock 19X and M4-A against the M4A1. Changing a name is not the same as clearing it. Not legal advice: have a lawyer check before anything ships, and remember that how the guns look matters as much as what they are called.
- **Muzzle velocity needs a barrel length model.** Each ammo type quotes its velocity at `refBarrelMm`, but 5 weapons have barrels more than 25% away from that reference (AUG type, FAMAS type, MP5 type, PP-19 type, M249 type). The prototype ignores barrel length today, so these weapons would all fire at the reference velocity until the engine models it.
- **The table lists a weapon that is not in the code.** `wpn_sniper_dvl` (SV-338 Chassis Rifle) is in the renaming table but has no entry in `weapons_catalog.js`, so the code has 31 weapons and the table has 32 rows.
- **The paste was cut off.** The audio module stops at its comment header and the other two modules never arrived, so only the catalog is here.

## Renaming reference (as pasted)

| Safe In-Game ID & Name | Real-World Counterpart | What Changed & Why |
|---|---|---|
| wpn_carbine_m4a — M4-A Tactical Carbine | Colt M4A1 | Removed "Colt" and commercial "AR-15" trademark; genericized markings. |
| wpn_rifle_akm76 — K-76M Stamped Rifle | Izhmash AKM | Replaced "Kalashnikov/AK-47" commercial mark with caliber/pattern code. |
| wpn_rifle_ak74m — K-545M Modernized | AK-74M | Dropped trademarked brand prefix; kept 5.45×39mm Soviet geometry/ballistics. |
| wpn_rifle_hk416 — P416-D Piston Carbine | Heckler & Koch HK416 | Removed "HK" trademark and H&K copyrighted bullet selector pictograms. |
| wpn_br_scarh — MK-17H Heavy Battle Rifle | FN SCAR-H | Replaced commercial "FN SCAR" name with neutral military-style designation. |
| wpn_br_fal — L1-762 Metric Rifle | FN FAL | Removed "FN" manufacturer mark; used generic metric pattern code. |
| wpn_rifle_aug — ST-77 Bullpup | Steyr AUG A3 | Removed "Steyr" and "AUG" trademarks. |
| wpn_rifle_famas — FR-F1 Bullpup | FAMAS F1 | Removed MAS/Nexter commercial branding. |
| wpn_rifle_mcx — XM-68 Spearhead | SIG MCX Spear (XM7) | Removed "SIG Sauer" and "MCX Spear" trademarks. |
| wpn_dmr_svd — DRG-63 Marksman | Dragunov SVD | Replaced trademarked designer/brand name with neutral pattern code. |
| wpn_dmr_sr25 — M110-S Precision DMR | KAC SR-25 / M110 | Removed "Knight's Armament" and "SR-25" marks. |
| wpn_dmr_vss — V-939 Integral Suppressed | VSS Vintorez | Replaced "Vintorez" trademark; retained subsonic 9×39mm integral baffle physics. |
| wpn_sniper_awm — L115-M Arctic Bolt | Accuracy International AWM | Removed "Accuracy International" and "AWM" trademarks. |
| wpn_sniper_m24 — M24-R700 Field Bolt | Remington M24 / R700 | Removed "Remington" brand stamp. |
| wpn_sniper_m82 — AMR-50 Anti-Materiel | Barrett M82A1 | Removed "Barrett" trademark. |
| wpn_sniper_dvl — SV-338 Chassis Rifle | Lobaev / Sako TRG-42 | Genericized chassis rifle name; no brand markings. |
| wpn_smg_mp5 — RD-9 Roller-Delayed SMG | H&K MP5A3 | Removed "HK/MP5" and copyrighted H&K selector icons. |
| wpn_smg_mp7 — PDW-46 Personal Defense | H&K MP7A1 | Removed "HK/MP7" marks. |
| wpn_smg_p90 — BP-57 Top-Feed PDW | FN P90 | Removed "FN/P90" commercial trademarks. |
| wpn_smg_vec — KR-45 Recoil-Mitigated SMG | KRISS Vector | Removed "KRISS" and "Vector" trademarks. |
| wpn_smg_pp19 — VZ-901 Sub-Carbine | PP-19-01 Vityaz | Removed "Kalashnikov/Vityaz" brand marks. |
| wpn_lmg_m249 — SAW-556 Belt-Fed | FN Minimi / M249 | Removed "FN Minimi" commercial name. |
| wpn_lmg_pkm — GPMG-762R General Purpose | PKM | Neutralized to NATO/generic GPMG code. |
| wpn_shot_m4 — M1014-G Gas Semi Shotgun | Benelli M4 | Removed "Benelli" commercial brand. |
| wpn_shot_870 — P870-T Pump Trench | Remington 870 | Removed "Remington" trademark. |
| wpn_shot_saiga — K-12G Box-Fed Shotgun | Saiga-12 | Removed "Saiga/Izhmash" marks. |
| wpn_pist_g19 — G-19X Polymer 9mm | Glock 19 | Removed "Glock" trademark and slide font/logo. |
| wpn_pist_1911 — M1911-A1 Gov .45 | Colt M1911A1 | Removed "Colt" trademark; kept generic military pattern. |
| wpn_pist_m9 — M9-FS Open-Slide 9mm | Beretta 92FS | Removed "Beretta" trademark. |
| wpn_pist_tt33 — T-33 Steel 7.62 | Tokarev TT-33 | Removed designer/factory stamps. |
| wpn_lnch_m79 — GL-40 Break-Action | M79 40mm | Generic military launcher code. |
| wpn_lnch_rpg7 — AT-7 Recoilless Launcher | RPG-7V2 | Genericized anti-armor launcher code. |
