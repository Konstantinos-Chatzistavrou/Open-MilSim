// ============================================================================
// LAYER 1 (UE 5.8 PORTABLE DATA TABLE): weapons_catalog.js
// Pure JSON-serializable ballistic, ergonomic, & acoustic definitions.
// ============================================================================

export const AMMO_CATALOG = {
  "556x45_m855a1": {
    name: "5.56×45mm EPR (62gr)", caliberMm: 5.56, massKg: 0.00402,
    bcG7: 0.151, bcG1: 0.304, muzzleVelRefMs: 910, refBarrelMm: 368,
    penNIJ: "RF1", armorPenMmRHA: 9.5, baseDamage: 54, bleedChance: 0.42,
    supersonic: true, tracerColor: 0xffaa44
  },
  "545x39_7n6": {
    name: "5.45×39mm Steel Core (53gr)", caliberMm: 5.45, massKg: 0.00343,
    bcG7: 0.168, bcG1: 0.329, muzzleVelRefMs: 880, refBarrelMm: 415,
    penNIJ: "RF1", armorPenMmRHA: 8.8, baseDamage: 51, bleedChance: 0.48,
    supersonic: true, tracerColor: 0x66ff66
  },
  "762x39_m43": {
    name: "7.62×39mm PS (123gr)", caliberMm: 7.62, massKg: 0.00797,
    bcG7: 0.138, bcG1: 0.275, muzzleVelRefMs: 715, refBarrelMm: 415,
    penNIJ: "RF1", armorPenMmRHA: 8.0, baseDamage: 68, bleedChance: 0.55,
    supersonic: true, tracerColor: 0x77ff55
  },
  "762x51_m80": {
    name: "7.62×51mm Ball (147gr)", caliberMm: 7.62, massKg: 0.00953,
    bcG7: 0.200, bcG1: 0.393, muzzleVelRefMs: 838, refBarrelMm: 508,
    penNIJ: "RF2", armorPenMmRHA: 12.0, baseDamage: 84, bleedChance: 0.65,
    supersonic: true, tracerColor: 0xff6633
  },
  "762x54r_7n1": {
    name: "7.62×54mmR Sniper (151gr)", caliberMm: 7.62, massKg: 0.00980,
    bcG7: 0.211, bcG1: 0.415, muzzleVelRefMs: 830, refBarrelMm: 620,
    penNIJ: "RF2", armorPenMmRHA: 13.0, baseDamage: 88, bleedChance: 0.68,
    supersonic: true, tracerColor: 0x66ff66
  },
  "68x51_fury": {
    name: "6.8×51mm High-Pressure (135gr)", caliberMm: 6.8, massKg: 0.00875,
    bcG7: 0.245, bcG1: 0.480, muzzleVelRefMs: 915, refBarrelMm: 330,
    penNIJ: "RF3", armorPenMmRHA: 16.5, baseDamage: 86, bleedChance: 0.64,
    supersonic: true, tracerColor: 0xffbb55
  },
  "9x39_sp6": {
    name: "9×39mm AP Subsonic (250gr)", caliberMm: 9.0, massKg: 0.01620,
    bcG7: 0.140, bcG1: 0.280, muzzleVelRefMs: 295, refBarrelMm: 200,
    penNIJ: "RF1", armorPenMmRHA: 9.2, baseDamage: 72, bleedChance: 0.60,
    supersonic: false, tracerColor: 0x000000
  },
  "338_lapua": {
    name: ".338 Long-Range Magnum (250gr)", caliberMm: 8.58, massKg: 0.01620,
    bcG7: 0.336, bcG1: 0.662, muzzleVelRefMs: 905, refBarrelMm: 686,
    penNIJ: "RF3", armorPenMmRHA: 19.0, baseDamage: 118, bleedChance: 0.85,
    supersonic: true, tracerColor: 0xffcc66
  },
  "50_bmg_m33": {
    name: "12.7×99mm Ball (660gr)", caliberMm: 12.7, massKg: 0.04280,
    bcG7: 0.340, bcG1: 0.670, muzzleVelRefMs: 853, refBarrelMm: 737,
    penNIJ: "RF3+", armorPenMmRHA: 25.0, baseDamage: 195, bleedChance: 0.98,
    supersonic: true, tracerColor: 0xff3322
  },
  "9x19_nato": {
    name: "9×19mm Parabellum (124gr)", caliberMm: 9.0, massKg: 0.00804,
    bcG7: 0.075, bcG1: 0.145, muzzleVelRefMs: 365, refBarrelMm: 125,
    penNIJ: "HG1", armorPenMmRHA: 2.2, baseDamage: 36, bleedChance: 0.30,
    supersonic: true, tracerColor: 0xffee88
  },
  "45_acp": {
    name: ".45 Auto FMJ (230gr)", caliberMm: 11.43, massKg: 0.01490,
    bcG7: 0.098, bcG1: 0.195, muzzleVelRefMs: 255, refBarrelMm: 127,
    penNIJ: "HG1", armorPenMmRHA: 1.8, baseDamage: 46, bleedChance: 0.44,
    supersonic: false, tracerColor: 0x000000
  },
  "46x30_ap": {
    name: "4.6×30mm Penetrator (31gr)", caliberMm: 4.6, massKg: 0.00200,
    bcG7: 0.088, bcG1: 0.171, muzzleVelRefMs: 735, refBarrelMm: 180,
    penNIJ: "HG2", armorPenMmRHA: 5.5, baseDamage: 33, bleedChance: 0.28,
    supersonic: true, tracerColor: 0xffdd77
  },
  "57x28_ss190": {
    name: "5.7×28mm AP (31gr)", caliberMm: 5.7, massKg: 0.00202,
    bcG7: 0.095, bcG1: 0.185, muzzleVelRefMs: 715, refBarrelMm: 263,
    penNIJ: "HG2", armorPenMmRHA: 6.0, baseDamage: 35, bleedChance: 0.32,
    supersonic: true, tracerColor: 0xffdd77
  },
  "762x25_pst": {
    name: "7.62×25mm Steel Core (85gr)", caliberMm: 7.62, massKg: 0.00550,
    bcG7: 0.072, bcG1: 0.140, muzzleVelRefMs: 430, refBarrelMm: 116,
    penNIJ: "HG2", armorPenMmRHA: 4.2, baseDamage: 40, bleedChance: 0.34,
    supersonic: true, tracerColor: 0xffcc66
  },
  "12g_00buck": {
    name: "12 Gauge 00 Buck (8 pellets)", caliberMm: 8.38, massKg: 0.00349,
    bcG7: 0.045, bcG1: 0.090, muzzleVelRefMs: 404, refBarrelMm: 470,
    pellets: 8, spreadMOA: 34.0, penNIJ: "HG1", armorPenMmRHA: 1.5,
    baseDamage: 24, bleedChance: 0.26, supersonic: true, tracerColor: 0x000000
  },
  "40x46_he": {
    name: "40×46mm M406 HE Frag", caliberMm: 40.0, massKg: 0.230,
    bcG7: 0.110, bcG1: 0.210, muzzleVelRefMs: 76, refBarrelMm: 356,
    explosiveRadiusM: 6.5, penNIJ: "FRAG", armorPenMmRHA: 3.0,
    baseDamage: 165, bleedChance: 0.90, supersonic: false, tracerColor: 0xffaa00
  },
  "pg7v_heat": {
    name: "85mm Shaped-Charge Rocket", caliberMm: 85.0, massKg: 2.200,
    bcG7: 0.150, bcG1: 0.290, muzzleVelRefMs: 115, boostVelMs: 295, refBarrelMm: 950,
    explosiveRadiusM: 7.5, penNIJ: "AT", armorPenMmRHA: 260.0,
    baseDamage: 280, bleedChance: 0.95, supersonic: false, tracerColor: 0xff5511
  }
};

export const WEAPONS_CATALOG = {
  // === ASSAULT RIFLES & CARBINES ===
  wpn_carbine_m4a: {
    name: "M4-A Tactical Carbine", class: "AR", ammo: "556x45_m855a1",
    rpm: 800, magSize: 30, massKg: 3.01, barrelMm: 368, twistIn: 7.0,
    hobM: 0.066, moa: 2.1, modes: ["SEMI", "AUTO"], suppressed: false,
    audioProfile: "rifle_556_carbine", meshStyle: "ar_platform", reloadSec: 2.3
  },
  wpn_rifle_akm76: {
    name: "K-76M Stamped Rifle", class: "AR", ammo: "762x39_m43",
    rpm: 600, magSize: 30, massKg: 3.30, barrelMm: 415, twistIn: 9.45,
    hobM: 0.048, moa: 3.4, modes: ["SEMI", "AUTO"], suppressed: false,
    audioProfile: "rifle_762x39_ak", meshStyle: "ak_wood", reloadSec: 2.6
  },
  wpn_rifle_ak74m: {
    name: "K-545M Modernized", class: "AR", ammo: "545x39_7n6",
    rpm: 650, magSize: 30, massKg: 3.40, barrelMm: 415, twistIn: 7.87,
    hobM: 0.048, moa: 2.4, modes: ["SEMI", "AUTO"], suppressed: false,
    audioProfile: "rifle_545_ak", meshStyle: "ak_poly", reloadSec: 2.5
  },
  wpn_rifle_hk416: {
    name: "P416-D Piston Carbine", class: "AR", ammo: "556x45_m855a1",
    rpm: 850, magSize: 30, massKg: 3.49, barrelMm: 368, twistIn: 7.0,
    hobM: 0.071, moa: 1.6, modes: ["SEMI", "AUTO"], suppressed: false,
    audioProfile: "rifle_556_piston", meshStyle: "ar_quadrail", reloadSec: 2.2
  },
  wpn_rifle_aug: {
    name: "ST-77 Bullpup", class: "AR", ammo: "556x45_m855a1",
    rpm: 700, magSize: 30, massKg: 3.60, barrelMm: 508, twistIn: 9.0,
    hobM: 0.074, moa: 1.8, modes: ["SEMI", "AUTO"], suppressed: false,
    audioProfile: "rifle_556_long", meshStyle: "bullpup_aug", reloadSec: 2.9
  },
  wpn_rifle_famas: {
    name: "FR-F1 Bullpup", class: "AR", ammo: "556x45_m855a1",
    rpm: 1000, magSize: 25, massKg: 3.61, barrelMm: 488, twistIn: 12.0,
    hobM: 0.088, moa: 2.3, modes: ["SEMI", "BURST", "AUTO"], suppressed: false,
    audioProfile: "rifle_556_fast", meshStyle: "bullpup_carry", reloadSec: 2.8
  },
  wpn_rifle_mcx: {
    name: "XM-68 Spearhead", class: "BR", ammo: "68x51_fury",
    rpm: 750, magSize: 20, massKg: 3.80, barrelMm: 330, twistIn: 7.0,
    hobM: 0.072, moa: 1.4, modes: ["SEMI", "AUTO"], suppressed: true,
    audioProfile: "rifle_68_suppressed", meshStyle: "ar_tan_suppressed", reloadSec: 2.4
  },

  // === BATTLE RIFLES ===
  wpn_br_scarh: {
    name: "MK-17H Heavy Battle Rifle", class: "BR", ammo: "762x51_m80",
    rpm: 625, magSize: 20, massKg: 3.58, barrelMm: 406, twistIn: 12.0,
    hobM: 0.070, moa: 1.5, modes: ["SEMI", "AUTO"], suppressed: false,
    audioProfile: "rifle_762nato_heavy", meshStyle: "scar_tan", reloadSec: 2.6
  },
  wpn_br_fal: {
    name: "L1-762 Metric Rifle", class: "BR", ammo: "762x51_m80",
    rpm: 650, magSize: 20, massKg: 4.30, barrelMm: 533, twistIn: 12.0,
    hobM: 0.055, moa: 2.0, modes: ["SEMI", "AUTO"], suppressed: false,
    audioProfile: "rifle_762nato_long", meshStyle: "fal_classic", reloadSec: 2.9
  },

  // === DMRs & BOLT-ACTION SNIPERS ===
  wpn_dmr_svd: {
    name: "DRG-63 Marksman", class: "DMR", ammo: "762x54r_7n1",
    rpm: 280, magSize: 10, massKg: 4.30, barrelMm: 620, twistIn: 9.45,
    hobM: 0.068, moa: 1.3, modes: ["SEMI"], suppressed: false,
    audioProfile: "dmr_762r_crack", meshStyle: "svd_long", reloadSec: 2.7, opticZoom: 4.0
  },
  wpn_dmr_sr25: {
    name: "M110-S Precision DMR", class: "DMR", ammo: "762x51_m80",
    rpm: 320, magSize: 20, massKg: 4.88, barrelMm: 508, twistIn: 11.25,
    hobM: 0.068, moa: 0.85, modes: ["SEMI"], suppressed: true,
    audioProfile: "dmr_762_suppressed", meshStyle: "ar10_dmr", reloadSec: 2.6, opticZoom: 8.0
  },
  wpn_dmr_vss: {
    name: "V-939 Integral Suppressed", class: "DMR", ammo: "9x39_sp6",
    rpm: 850, magSize: 10, massKg: 2.60, barrelMm: 200, twistIn: 8.3,
    hobM: 0.064, moa: 1.9, modes: ["SEMI", "AUTO"], suppressed: true,
    audioProfile: "vss_subsonic_thump", meshStyle: "vss_integral", reloadSec: 2.5, opticZoom: 4.0
  },
  wpn_sniper_m24: {
    name: "M24-R700 Field Bolt", class: "SNIPER", ammo: "762x51_m80",
    rpm: 40, magSize: 5, massKg: 5.40, barrelMm: 610, twistIn: 11.25,
    hobM: 0.052, moa: 0.65, modes: ["BOLT"], suppressed: false,
    audioProfile: "bolt_762_boom", meshStyle: "bolt_classic", reloadSec: 3.4, opticZoom: 10.0
  },
  wpn_sniper_awm: {
    name: "L115-M Arctic Bolt", class: "SNIPER", ammo: "338_lapua",
    rpm: 36, magSize: 5, massKg: 6.50, barrelMm: 686, twistIn: 10.0,
    hobM: 0.058, moa: 0.50, modes: ["BOLT"], suppressed: false,
    audioProfile: "bolt_338_cannon", meshStyle: "bolt_chassis_od", reloadSec: 3.6, opticZoom: 12.0
  },
  wpn_sniper_m82: {
    name: "AMR-50 Anti-Materiel", class: "SNIPER", ammo: "50_bmg_m33",
    rpm: 85, magSize: 10, massKg: 13.50, barrelMm: 737, twistIn: 15.0,
    hobM: 0.082, moa: 1.1, modes: ["SEMI"], suppressed: false,
    audioProfile: "amr_50bmg_thunder", meshStyle: "amr_heavy", reloadSec: 4.4, opticZoom: 12.0
  },

  // === SMGs & PDWs ===
  wpn_smg_mp5: {
    name: "RD-9 Roller-Delayed SMG", class: "SMG", ammo: "9x19_nato",
    rpm: 800, magSize: 30, massKg: 2.54, barrelMm: 225, twistIn: 9.8,
    hobM: 0.058, moa: 3.2, modes: ["SEMI", "BURST", "AUTO"], suppressed: false,
    audioProfile: "smg_9mm_roller", meshStyle: "smg_mp5", reloadSec: 2.1
  },
  wpn_smg_mp7: {
    name: "PDW-46 Personal Defense", class: "SMG", ammo: "46x30_ap",
    rpm: 950, magSize: 40, massKg: 1.90, barrelMm: 180, twistIn: 6.3,
    hobM: 0.062, moa: 3.0, modes: ["SEMI", "AUTO"], suppressed: true,
    audioProfile: "pdw_46_suppressed", meshStyle: "pdw_compact", reloadSec: 1.9
  },
  wpn_smg_p90: {
    name: "BP-57 Top-Feed PDW", class: "SMG", ammo: "57x28_ss190",
    rpm: 900, magSize: 50, massKg: 2.60, barrelMm: 263, twistIn: 9.0,
    hobM: 0.078, moa: 2.8, modes: ["SEMI", "AUTO"], suppressed: false,
    audioProfile: "pdw_57_zip", meshStyle: "pdw_topmag", reloadSec: 2.7
  },
  wpn_smg_vec: {
    name: "KR-45 Recoil-Mitigated SMG", class: "SMG", ammo: "45_acp",
    rpm: 1200, magSize: 25, massKg: 2.70, barrelMm: 140, twistIn: 16.0,
    hobM: 0.085, moa: 3.8, modes: ["SEMI", "AUTO"], suppressed: true,
    audioProfile: "smg_45_brrrt", meshStyle: "smg_angled", reloadSec: 2.0
  },
  wpn_smg_pp19: {
    name: "VZ-901 Sub-Carbine", class: "SMG", ammo: "9x19_nato",
    rpm: 750, magSize: 30, massKg: 2.90, barrelMm: 237, twistIn: 9.8,
    hobM: 0.048, moa: 3.4, modes: ["SEMI", "AUTO"], suppressed: false,
    audioProfile: "smg_9mm_steel", meshStyle: "ak_smg", reloadSec: 2.2
  },

  // === LMGs & MMGs ===
  wpn_lmg_m249: {
    name: "SAW-556 Belt-Fed", class: "LMG", ammo: "556x45_m855a1",
    rpm: 800, magSize: 100, massKg: 7.50, barrelMm: 465, twistIn: 7.0,
    hobM: 0.068, moa: 3.5, modes: ["AUTO"], suppressed: false,
    audioProfile: "lmg_556_belt", meshStyle: "lmg_box", reloadSec: 5.2
  },
  wpn_lmg_pkm: {
    name: "GPMG-762R General Purpose", class: "LMG", ammo: "762x54r_7n1",
    rpm: 650, magSize: 100, massKg: 7.50, barrelMm: 605, twistIn: 9.45,
    hobM: 0.062, moa: 3.8, modes: ["AUTO"], suppressed: false,
    audioProfile: "mmg_762r_thunder", meshStyle: "lmg_east", reloadSec: 5.8
  },

  // === SHOTGUNS ===
  wpn_shot_m4: {
    name: "M1014-G Gas Semi Shotgun", class: "SHOTGUN", ammo: "12g_00buck",
    rpm: 220, magSize: 7, massKg: 3.82, barrelMm: 470, twistIn: 0,
    hobM: 0.036, moa: 34.0, modes: ["SEMI"], suppressed: false,
    audioProfile: "shotgun_12g_gas", meshStyle: "shotgun_tactical", reloadSec: 3.2
  },
  wpn_shot_870: {
    name: "P870-T Pump Trench", class: "SHOTGUN", ammo: "12g_00buck",
    rpm: 75, magSize: 6, massKg: 3.40, barrelMm: 457, twistIn: 0,
    hobM: 0.032, moa: 36.0, modes: ["PUMP"], suppressed: false,
    audioProfile: "shotgun_12g_pump", meshStyle: "shotgun_pump", reloadSec: 3.4
  },
  wpn_shot_saiga: {
    name: "K-12G Box-Fed Shotgun", class: "SHOTGUN", ammo: "12g_00buck",
    rpm: 280, magSize: 8, massKg: 3.60, barrelMm: 430, twistIn: 0,
    hobM: 0.048, moa: 38.0, modes: ["SEMI"], suppressed: false,
    audioProfile: "shotgun_12g_box", meshStyle: "ak_shotgun", reloadSec: 2.8
  },

  // === SIDEARMS ===
  wpn_pist_g19: {
    name: "G-19X Polymer 9mm", class: "PISTOL", ammo: "9x19_nato",
    rpm: 420, magSize: 15, massKg: 0.67, barrelMm: 102, twistIn: 9.84,
    hobM: 0.024, moa: 5.0, modes: ["SEMI"], suppressed: false,
    audioProfile: "pistol_9mm_snap", meshStyle: "pistol_poly", reloadSec: 1.5
  },
  wpn_pist_1911: {
    name: "M1911-A1 Gov .45", class: "PISTOL", ammo: "45_acp",
    rpm: 360, magSize: 7, massKg: 1.10, barrelMm: 127, twistIn: 16.0,
    hobM: 0.028, moa: 4.2, modes: ["SEMI"], suppressed: false,
    audioProfile: "pistol_45_punch", meshStyle: "pistol_steel", reloadSec: 1.7
  },
  wpn_pist_m9: {
    name: "M9-FS Open-Slide 9mm", class: "PISTOL", ammo: "9x19_nato",
    rpm: 400, magSize: 15, massKg: 0.97, barrelMm: 125, twistIn: 9.84,
    hobM: 0.026, moa: 4.5, modes: ["SEMI"], suppressed: false,
    audioProfile: "pistol_9mm_open", meshStyle: "pistol_steel", reloadSec: 1.6
  },
  wpn_pist_tt33: {
    name: "T-33 Steel 7.62", class: "PISTOL", ammo: "762x25_pst",
    rpm: 380, magSize: 8, massKg: 0.85, barrelMm: 116, twistIn: 9.45,
    hobM: 0.024, moa: 5.5, modes: ["SEMI"], suppressed: false,
    audioProfile: "pistol_762_sharp", meshStyle: "pistol_slim", reloadSec: 1.7
  },

  // === LAUNCHERS ===
  wpn_lnch_m79: {
    name: "GL-40 Break-Action", class: "LAUNCHER", ammo: "40x46_he",
    rpm: 24, magSize: 1, massKg: 2.70, barrelMm: 356, twistIn: 48.0,
    hobM: 0.050, moa: 12.0, modes: ["SINGLE"], suppressed: false,
    audioProfile: "launcher_40mm_thump", meshStyle: "launcher_break", reloadSec: 2.9
  },
  wpn_lnch_rpg7: {
    name: "AT-7 Recoilless Launcher", class: "LAUNCHER", ammo: "pg7v_heat",
    rpm: 15, magSize: 1, massKg: 6.30, barrelMm: 950, twistIn: 0,
    hobM: 0.090, moa: 16.0, modes: ["SINGLE"], suppressed: false,
    audioProfile: "launcher_rocket_whoosh", meshStyle: "launcher_tube", reloadSec: 4.5
  }
};
