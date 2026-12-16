# Open-MilSim License & Third-Party Attributions

## Codebase License

All original source code in **Open-MilSim** is licensed under the **Apache License, Version 2.0** (see [`LICENSE`](./LICENSE)).

## Geospatial & Environmental Open Data

- **Map Buildings, Roads & Landuse**: © OpenStreetMap contributors — licensed under **ODbL 1.0** (`https://www.openstreetmap.org/copyright`)
- **Elevation Data**: Copernicus Digital Elevation Model (GLO-30 / GLO-90) — licensed under **CC-BY 4.0**
- **Satellite Imagery**: Sentinel-2 cloudless by EOX IT Services GmbH — licensed under **CC-BY 4.0** (`https://s2maps.eu`)

## Audio Assets

- Gunfire, foley, footstep, and weather audio clips in `public/audio/` are **CC0 Public Domain** (see `src/data/DT_AudioAssets.json`) or procedurally synthesized via Web Audio API.

## 3D Weapon, Optic & Target Models (Sketchfab CC0 & CC-BY 4.0 Registry)

Open-MilSim ships with procedural PBR weapon rigs out of the box and supports optional photorealistic `.glb` drop-ins via `public/models/<assetId>.glb` (`pnpm run assets:fetch`). Every cataloged model below is strictly **CC0 Public Domain** or **CC Attribution (CC-BY 4.0)**:

| Asset ID | Display Name | Original Model | Author | License | Source |
| --- | --- | --- | --- | --- | --- |
| `wpn_ar_c4a` | C4-A Tactical Carbine | Colt M4A1 Carbine | 8sianDude | CC Attribution | [Sketchfab](https://sketchfab.com/3d-models/none-fa4a73faf4234e5db4066335074a7655) |
| `wpn_ar_k76m` | K-76M Stamped Rifle | AKM Assault Rifle | Game Ready Model | kennethtzh | CC Attribution | [Sketchfab](https://sketchfab.com/3d-models/none-8b6ce77441f8446786e0680d61d327db) |
| `wpn_ar_k545m` | K-545M Modernized | AK-74M Assault Rifle | FJH | CC Attribution | [Sketchfab](https://sketchfab.com/3d-models/none-9084c3bae8224d338103997bc3101480) |
| `wpn_ar_p416d` | P416-D Piston Carbine | HK 416 A7 (free download) | r4m | CC Attribution | [Sketchfab](https://sketchfab.com/3d-models/none-a16768f0ffa24737a4fe324a411cfbd9) |
| `wpn_ar_st77` | ST-77 Bullpup | Steyr Aug | quick_loop | CC Attribution | [Sketchfab](https://sketchfab.com/3d-models/none-5d6189495ac4406f82eca848bbb6fa95) |
| `wpn_ar_frf1` | FR-F1 Bullpup | Famas Redesign | Naudaff3D | CC Attribution | [Sketchfab](https://sketchfab.com/3d-models/none-4be0df81963e4c829737e267c0d46eaa) |
| `wpn_br_xm68` | XM-68 Spearhead | low-poly SIG MCX Spear Assaulter | D_U | CC Attribution | [Sketchfab](https://sketchfab.com/3d-models/none-81cc4beeaa9342bebd3bea7dff8f79f2) |
| `wpn_br_mk17h` | MK-17H Heavy Battle Rifle | [XYZ School] SCAR-H Draft | barvipov | CC Attribution | [Sketchfab](https://sketchfab.com/3d-models/none-a284ef38413048c79dad43ce4819048e) |
| `wpn_br_l1762` | L1-762 Metric Rifle | FN FAL | The Unknown... | CC Attribution | [Sketchfab](https://sketchfab.com/3d-models/none-7f548d1f79f7418fad852f3d7293ec2c) |
| `wpn_dmr_drg63` | DRG-63 Marksman | SVD (Dragunov) *Updated* | WillyG99 | CC Attribution | [Sketchfab](https://sketchfab.com/3d-models/none-d4a9412275aa4974b146ad8ce9dc5fc2) |
| `wpn_dmr_m110s` | M110-S Precision DMR | low-poly M110 SASS | D_U | CC Attribution | [Sketchfab](https://sketchfab.com/3d-models/none-3253ae4c38a540ff9ed5f948886ad722) |
| `wpn_dmr_v939` | V-939 Integral Suppressed | Special Sniper Rifle VSS Vintorez | Arms Museum | CC0 Public Domain | [Sketchfab](https://sketchfab.com/3d-models/none-4d5d8c1b7b79429abfa4816f18330089) |
| `wpn_bolt_m24f` | M24-F Field Bolt | M24 Sniper Rifle - Custom Scope | M37_R | CC Attribution | [Sketchfab](https://sketchfab.com/3d-models/none-84b72eaf37a54ecb945017e3955455a0) |
| `wpn_bolt_l115m` | L115-M Arctic Bolt | ArcticWarfareMagnum(AWM) | Lolik123654 | CC Attribution | [Sketchfab](https://sketchfab.com/3d-models/none-5e985383734243a5bc453db86e01eb6f) |
| `wpn_bolt_sv338` | SV-338 Chassis Rifle | SV-98 Sniper Rifle | SpatialNeglect | CC Attribution | [Sketchfab](https://sketchfab.com/3d-models/none-9167543c8cee476a9c027dd9e6f5aee4) |
| `wpn_amr_50` | AMR-50 Anti-Materiel | Barrett M82 .50 BMG sniper rifle. | Aid | CC Attribution | [Sketchfab](https://sketchfab.com/3d-models/none-69d12bfd535248838e245afb66f94836) |
| `wpn_smg_rd9` | RD-9 Roller-Delayed SMG | HK MP5 SMG | Daniel Zamary | CC Attribution | [Sketchfab](https://sketchfab.com/3d-models/none-fad0226e1dcf4af180f707a5509d3a4e) |
| `wpn_smg_pdw46` | PDW-46 Personal Defense | Low Poly MP7A2 | samanthacford | CC Attribution | [Sketchfab](https://sketchfab.com/3d-models/none-1c279385747d413dbcddebe1a24151e8) |
| `wpn_smg_bp57` | BP-57 Top-Feed PDW | FN P90 Tactical Model | MojoLeeDa | CC Attribution | [Sketchfab](https://sketchfab.com/3d-models/none-380f4250f2f6453ebd7c4efb1eb42e08) |
| `wpn_smg_kr45` | KR-45 Recoil-Mitigated SMG | Kriss Vector  (FREE MODEL) | javadbayat | CC Attribution | [Sketchfab](https://sketchfab.com/3d-models/none-1b7df7e6c61544ac8d55201f953c32af) |
| `wpn_smg_vz901` | VZ-901 Sub-Carbine | PP-19-01 Vityaz | suspensy | CC Attribution | [Sketchfab](https://sketchfab.com/3d-models/none-287f3860179e4c5ca8e7d9590b3a631b) |
| `wpn_lmg_saw556` | SAW-556 Belt-Fed | M249 SAW (Squad Automatic Weapon) | blarg | CC Attribution | [Sketchfab](https://sketchfab.com/3d-models/none-915f5352a2184558bd2da1dcbaa5e1fa) |
| `wpn_lmg_gpmg762` | GPMG-762R General Purpose | Low-Poly PKM | TastyTony | CC Attribution | [Sketchfab](https://sketchfab.com/3d-models/none-626082c669c740efa06e03c63b7bc2d9) |
| `wpn_shot_m1014g` | M1014-G Gas Semi Shotgun | Shotgun Benelli M4 | drollShark | CC Attribution | [Sketchfab](https://sketchfab.com/3d-models/none-e0d23db5a8b64ff2980875834b425c4b) |
| `wpn_shot_p870t` | P870-T Pump Trench | Remington 870 Tactical Shotgun | Johan Pindeville | CC Attribution | [Sketchfab](https://sketchfab.com/3d-models/none-7c8a8f89d3464573bea6bf06082677a1) |
| `wpn_shot_k12g` | K-12G Box-Fed Shotgun | KOMRAD 12 SAIGA 12 | Danya | CC Attribution | [Sketchfab](https://sketchfab.com/3d-models/none-2bd3f94f5ba34188a7dfb02fe45445c1) |
| `wpn_pist_p9x` | P-9X Polymer 9mm | G17 9mm Pistol | 3dvachevsky | CC Attribution | [Sketchfab](https://sketchfab.com/3d-models/none-b4136758508c486cadcd96c74d7882b8) |
| `wpn_pist_m1911` | M1911-A1 Gov .45 | Aria's Colt Government Model 1911 | 8sianDude | CC Attribution | [Sketchfab](https://sketchfab.com/3d-models/none-553ec0da88d4448eb0bda7346fa5357b) |
| `wpn_pist_m9fs` | M9-FS Open-Slide 9mm | Beretta M9 | emran.bayati | CC Attribution | [Sketchfab](https://sketchfab.com/3d-models/none-d1200d9aa28f466484f7d3fdd7724e76) |
| `wpn_pist_t33` | T-33 Steel 7.62 | TT33 Tokarev Pistol | White-Horse | CC Attribution | [Sketchfab](https://sketchfab.com/3d-models/none-e96197a0a9ed46b6aa74757b6ff4c2da) |
| `wpn_lnch_gl40` | GL-40 Break-Action | M79 Grenade Launcher | denis1.eremin | CC Attribution | [Sketchfab](https://sketchfab.com/3d-models/none-f1309916894a45e3ae6eb24f17f728d4) |
| `wpn_lnch_at7` | AT-7 Recoilless Launcher | RPG 7 ( Free Model ) | javadbayat | CC Attribution | [Sketchfab](https://sketchfab.com/3d-models/none-99c0af8a1803490a86edc48cd3bfc700) |
| `optic_holo_1x` | 1x Holographic Weapon Sight | EoTech EXPS3-0 Holographic Weapon Sight Lowpoly | valterjherson1 | CC Attribution | [Sketchfab](https://sketchfab.com/3d-models/none-45e4fcdfb1b34756ab9e866564a12f66) |
| `optic_prism_4x` | 4x FFP Prism Combat Optic | ACOG Scope | GC_3D_ART | CC Attribution | [Sketchfab](https://sketchfab.com/3d-models/none-286f48a9123c4f05be81147c85f8d0d7) |
| `optic_ffp_scope` | Long-Range Precision Rifle Scope | PKS-07 | ISUS | CC Attribution | [Sketchfab](https://sketchfab.com/3d-models/none-1791a86478854ff8af13e0f5a9b32ac9) |
| `target_steel_ipsc` | AR500 Tactical IPSC Steel Silhouette | Shooting Target Set | HippoStance | CC Attribution | [Sketchfab](https://sketchfab.com/3d-models/none-ba8282fc05e044a187f556ef14c3ee26) |
| `target_steel_gong` | AR500 Reactive Hanging Steel Gong | Steel Targets Pack | kino | CC Attribution | [Sketchfab](https://sketchfab.com/3d-models/none-9ef775068616406aa38bf431e58db342) |

---

## Photogrammetry Environment PBR Textures, HDRI Sky & 3D Props (Poly Haven — CC0 1.0 Public Domain)

All photogrammetry terrain PBR textures, HDRI environment sky, and proving ground environment props are sourced from [Poly Haven](https://polyhaven.com/) under **CC0 1.0 Universal (Public Domain)**:

- **HDRI Sky & IBL**: `autumn_field_puresky` (2K HDRI + equirectangular sky dome) — Poly Haven (CC0)
- **PBR Material Maps (1K Diffuse / Normal / Roughness)**: `aerial_grass_rock`, `aerial_rocks_02`, `gravel`, `brushed_concrete`, `aerial_asphalt_01`, `brown_mud_02`, `bark_brown_01`, `rusty_metal_02`, `plastered_wall_02` — Poly Haven (CC0)
- **Photogrammetry 3D Props (glTF)**: `concrete_road_barrier`, `old_military_crate`, `ammo_box`, `Barrel_01`, `boulder_01`, `shrub_01` — Poly Haven (CC0)
