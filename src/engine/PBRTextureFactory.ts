// ============================================================================
// LAYER 3A: PBRTextureFactory (Procedural Canvas PBR Diffuse/Bump/Roughness)
// Generates deterministic, cached, high-detail procedural CanvasTextures for
// weapons (anodized gunmetal, blued steel, stippled polymer, walnut wood,
// FDE Tan & OD Green Cerakote), proving ground architecture (concrete pad,
// gravel corridor, weathered AR500 steel), and atmospheric sky dome.
// Compatible with both Three.js r187 WebGPU and WebGL2 backends.
// ============================================================================

export type PBRSurfacePreset =
  | 'gunmetal_anodized'
  | 'blued_steel'
  | 'stippled_polymer'
  | 'rail_grooves'
  | 'walnut_wood'
  | 'cerakote_fde'
  | 'cerakote_od'
  | 'cerakote_alpine'
  | 'cerakote_multicam'
  | 'brass_casing'
  | 'concrete_pad'
  | 'gravel_corridor'
  | 'ar500_steel_gong'
  | 'ar500_steel_ipsc';

export interface PBRTextureSet {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  map: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  bumpMap: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  roughnessMap: any;
  bumpScale: number;
  roughness: number;
  metalness: number;
}

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

export class PBRTextureFactory {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private THREE: any;
  private textureCache = new Map<string, PBRTextureSet>();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private skyCache = new Map<string, any>();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private materialCache = new Map<string, any>();

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  constructor(THREE: any) {
    this.THREE = THREE;
  }

  public getTextureSet(preset: PBRSurfacePreset, repeatX = 1, repeatY = 1): PBRTextureSet | null {
    if (typeof document === 'undefined') return null;
    const cacheKey = `${preset}:${repeatX}x${repeatY}`;
    const existing = this.textureCache.get(cacheKey);
    if (existing) return existing;

    const generated = this.generatePreset(preset, repeatX, repeatY);
    if (generated) {
      this.textureCache.set(cacheKey, generated);
    }
    return generated;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  public createMaterial(preset: PBRSurfacePreset, overrides: Record<string, any> = {}): any {
    const repeatX = typeof overrides.repeatX === 'number' ? overrides.repeatX : 1;
    const repeatY = typeof overrides.repeatY === 'number' ? overrides.repeatY : 1;
    const cacheKey = `${preset}:${repeatX}x${repeatY}:${JSON.stringify(overrides)}`;
    const cached = this.materialCache.get(cacheKey);
    if (cached) return cached;

    const THREE = this.THREE;
    const texSet = this.getTextureSet(preset, repeatX, repeatY);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const matParams: Record<string, any> = {
      roughness: texSet?.roughness ?? 0.55,
      metalness: texSet?.metalness ?? 0.35,
    };

    if (texSet) {
      matParams.map = texSet.map;
      matParams.bumpMap = texSet.bumpMap;
      matParams.bumpScale = texSet.bumpScale;
      matParams.roughnessMap = texSet.roughnessMap;
    }

    for (const [k, v] of Object.entries(overrides)) {
      if (k !== 'repeatX' && k !== 'repeatY') {
        matParams[k] = v;
      }
    }

    const mat = new THREE.MeshStandardMaterial(matParams);
    this.materialCache.set(cacheKey, mat);
    return mat;
  }

  /**
   * Procedural atmospheric sky dome canvas texture:
   * Horizon haze -> mid-sky scattering -> zenith gradient + soft solar halo
   * and subtle high-altitude cirrus bands tuned per proving sector.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  public createSkyDomeTexture(skyHex: string, fogHex: string, sectorId = 'thessalia_range'): any {
    if (typeof document === 'undefined') return null;
    const key = `${sectorId}:${skyHex}:${fogHex}`;
    const cached = this.skyCache.get(key);
    if (cached) return cached;

    const THREE = this.THREE;
    const w = 1024;
    const h = 512;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const baseCol = new THREE.Color(skyHex);
    const fogCol = new THREE.Color(fogHex);
    const zenithCol = baseCol.clone().multiplyScalar(0.52);
    const horizonCol = fogCol.clone().lerp(new THREE.Color(0xdbe7f0), sectorId === 'boreal_bog' ? 0.14 : 0.28);
    const nadirCol = fogCol.clone().multiplyScalar(0.45);

    const toCss = (c: { r: number; g: number; b: number }) =>
      `rgb(${clampByte(c.r * 255)}, ${clampByte(c.g * 255)}, ${clampByte(c.b * 255)})`;

    // Vertical atmospheric gradient
    const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
    skyGrad.addColorStop(0.0, toCss(zenithCol));
    skyGrad.addColorStop(0.32, toCss(baseCol));
    skyGrad.addColorStop(0.50, toCss(horizonCol));
    skyGrad.addColorStop(0.58, toCss(fogCol));
    skyGrad.addColorStop(1.0, toCss(nadirCol));
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtle horizon atmospheric glow band
    const bandGrad = ctx.createLinearGradient(0, h * 0.42, 0, h * 0.56);
    bandGrad.addColorStop(0.0, 'rgba(255, 248, 235, 0)');
    bandGrad.addColorStop(0.52, sectorId === 'boreal_bog' ? 'rgba(180, 205, 215, 0.22)' : 'rgba(255, 240, 214, 0.28)');
    bandGrad.addColorStop(1.0, 'rgba(255, 248, 235, 0)');
    ctx.fillStyle = bandGrad;
    ctx.fillRect(0, h * 0.42, w, h * 0.14);

    // Sun glow disk + Mie scattering halo aligned with directional light azimuth
    const sunX = w * 0.68;
    const sunY = sectorId === 'boreal_bog' ? h * 0.38 : h * 0.26;
    const halo = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 170);
    if (sectorId === 'boreal_bog') {
      halo.addColorStop(0.0, 'rgba(232, 244, 255, 0.82)');
      halo.addColorStop(0.18, 'rgba(190, 214, 232, 0.34)');
      halo.addColorStop(0.55, 'rgba(148, 178, 198, 0.10)');
      halo.addColorStop(1.0, 'rgba(148, 178, 198, 0)');
    } else {
      halo.addColorStop(0.0, 'rgba(255, 252, 238, 0.96)');
      halo.addColorStop(0.14, 'rgba(255, 238, 196, 0.46)');
      halo.addColorStop(0.48, 'rgba(255, 224, 176, 0.14)');
      halo.addColorStop(1.0, 'rgba(255, 224, 176, 0)');
    }
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, w, h);

    // Soft seeded high-altitude cloud wisps
    const rng = createSeededRng(sectorId.length * 9137 + 42);
    const cloudCount = sectorId === 'thessalia_range' ? 28 : 44;
    for (let i = 0; i < cloudCount; i++) {
      const cx = rng() * w;
      const cy = h * (0.14 + rng() * 0.31);
      const rx = 55 + rng() * 140;
      const ry = 6 + rng() * 18;
      const alpha = (sectorId === 'boreal_bog' ? 0.14 : 0.10) * (0.5 + rng() * 0.7);
      const cg = ctx.createRadialGradient(cx, cy, 2, cx, cy, rx);
      cg.addColorStop(0, `rgba(238, 245, 252, ${alpha.toFixed(3)})`);
      cg.addColorStop(1, 'rgba(238, 245, 252, 0)');
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1, ry / rx);
      ctx.translate(-cx, -cy);
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.arc(cx, cy, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    const tex = new THREE.CanvasTexture(canvas);
    if (THREE.SRGBColorSpace !== undefined) {
      tex.colorSpace = THREE.SRGBColorSpace;
    }
    tex.needsUpdate = true;
    this.skyCache.set(key, tex);
    return tex;
  }

  private createCanvasPair(size: number): {
    diffCanvas: HTMLCanvasElement;
    diffCtx: CanvasRenderingContext2D;
    bumpCanvas: HTMLCanvasElement;
    bumpCtx: CanvasRenderingContext2D;
    roughCanvas: HTMLCanvasElement;
    roughCtx: CanvasRenderingContext2D;
  } | null {
    const diffCanvas = document.createElement('canvas');
    const bumpCanvas = document.createElement('canvas');
    const roughCanvas = document.createElement('canvas');
    diffCanvas.width = bumpCanvas.width = roughCanvas.width = size;
    diffCanvas.height = bumpCanvas.height = roughCanvas.height = size;
    const diffCtx = diffCanvas.getContext('2d');
    const bumpCtx = bumpCanvas.getContext('2d');
    const roughCtx = roughCanvas.getContext('2d');
    if (!diffCtx || !bumpCtx || !roughCtx) return null;
    return { diffCanvas, diffCtx, bumpCanvas, bumpCtx, roughCanvas, roughCtx };
  }

  private finalizeTextures(
    diffCanvas: HTMLCanvasElement,
    bumpCanvas: HTMLCanvasElement,
    roughCanvas: HTMLCanvasElement,
    repeatX: number,
    repeatY: number,
    bumpScale: number,
    roughness: number,
    metalness: number,
  ): PBRTextureSet {
    const THREE = this.THREE;
    const map = new THREE.CanvasTexture(diffCanvas);
    const bumpMap = new THREE.CanvasTexture(bumpCanvas);
    const roughnessMap = new THREE.CanvasTexture(roughCanvas);

    if (THREE.SRGBColorSpace !== undefined) {
      map.colorSpace = THREE.SRGBColorSpace;
    }

    for (const tex of [map, bumpMap, roughnessMap]) {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeatX, repeatY);
      tex.needsUpdate = true;
    }

    return { map, bumpMap, roughnessMap, bumpScale, roughness, metalness };
  }

  private generatePreset(preset: PBRSurfacePreset, repeatX: number, repeatY: number): PBRTextureSet | null {
    const size = preset.startsWith('ar500') || preset === 'concrete_pad' || preset === 'gravel_corridor' ? 512 : 256;
    const pair = this.createCanvasPair(size);
    if (!pair) return null;
    const { diffCanvas, diffCtx, bumpCanvas, bumpCtx, roughCanvas, roughCtx } = pair;

    switch (preset) {
      case 'gunmetal_anodized': {
        // Hard-coat Type III anodized aluminum receiver with micro-machining grain & subtle edge wear
        const rng = createSeededRng(1041);
        diffCtx.fillStyle = '#252b34';
        diffCtx.fillRect(0, 0, size, size);
        bumpCtx.fillStyle = '#808080';
        bumpCtx.fillRect(0, 0, size, size);
        roughCtx.fillStyle = '#7c7c7c';
        roughCtx.fillRect(0, 0, size, size);

        // Micro-machining horizontal CNC toolpath lines
        for (let y = 0; y < size; y += 2) {
          const v = 34 + Math.floor(rng() * 14);
          diffCtx.fillStyle = `rgba(${v}, ${v + 5}, ${v + 12}, 0.35)`;
          diffCtx.fillRect(0, y, size, 1);
          const bv = 116 + Math.floor(rng() * 24);
          bumpCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
          bumpCtx.fillRect(0, y, size, 1);
        }

        // Bead-blast micro-speckle
        for (let i = 0; i < 4200; i++) {
          const x = Math.floor(rng() * size);
          const y = Math.floor(rng() * size);
          const delta = rng() > 0.5 ? 255 : 0;
          diffCtx.fillStyle = `rgba(${delta},${delta},${delta},0.035)`;
          diffCtx.fillRect(x, y, 2, 2);
          const rVal = 100 + Math.floor(rng() * 55);
          roughCtx.fillStyle = `rgb(${rVal},${rVal},${rVal})`;
          roughCtx.fillRect(x, y, 2, 2);
        }

        // Subtle metallic edge-wear scuffs
        diffCtx.strokeStyle = 'rgba(138, 152, 170, 0.24)';
        roughCtx.strokeStyle = 'rgb(65, 65, 65)';
        diffCtx.lineWidth = 3;
        roughCtx.lineWidth = 4;
        diffCtx.strokeRect(2, 2, size - 4, size - 4);
        roughCtx.strokeRect(2, 2, size - 4, size - 4);

        for (let i = 0; i < 24; i++) {
          const sx = rng() * size;
          const sy = rng() * size;
          const len = 8 + rng() * 34;
          const ang = (rng() - 0.5) * 0.45;
          diffCtx.strokeStyle = `rgba(145, 158, 175, ${(0.06 + rng() * 0.12).toFixed(2)})`;
          diffCtx.lineWidth = 1;
          diffCtx.beginPath();
          diffCtx.moveTo(sx, sy);
          diffCtx.lineTo(sx + Math.cos(ang) * len, sy + Math.sin(ang) * len);
          diffCtx.stroke();
        }
        return this.finalizeTextures(diffCanvas, bumpCanvas, roughCanvas, repeatX, repeatY, 0.008, 0.46, 0.72);
      }

      case 'cerakote_alpine': {
        const rng = createSeededRng(7321);
        diffCtx.fillStyle = '#d8dee4';
        diffCtx.fillRect(0, 0, size, size);
        bumpCtx.fillStyle = '#808080';
        bumpCtx.fillRect(0, 0, size, size);
        roughCtx.fillStyle = '#b8b8b8';
        roughCtx.fillRect(0, 0, size, size);
        const alpinePatches = ['#c4ccd4', '#adb8c2', '#e6ebf0', '#8f9ba6'];
        for (let i = 0; i < 34; i++) {
          diffCtx.fillStyle = alpinePatches[Math.floor(rng() * alpinePatches.length)];
          diffCtx.beginPath();
          const px = rng() * size;
          const py = rng() * size;
          diffCtx.ellipse(px, py, 14 + rng() * 34, 8 + rng() * 18, rng() * Math.PI, 0, Math.PI * 2);
          diffCtx.fill();
        }
        for (let i = 0; i < 2400; i++) {
          const x = Math.floor(rng() * size);
          const y = Math.floor(rng() * size);
          const d = rng() > 0.5 ? 255 : 120;
          diffCtx.fillStyle = `rgba(${d},${d},${d},0.05)`;
          diffCtx.fillRect(x, y, 2, 2);
        }
        return this.finalizeTextures(diffCanvas, bumpCanvas, roughCanvas, repeatX, repeatY, 0.006, 0.72, 0.14);
      }

      case 'cerakote_multicam': {
        const rng = createSeededRng(8493);
        diffCtx.fillStyle = '#7c765a';
        diffCtx.fillRect(0, 0, size, size);
        bumpCtx.fillStyle = '#808080';
        bumpCtx.fillRect(0, 0, size, size);
        roughCtx.fillStyle = '#bcbbbb';
        roughCtx.fillRect(0, 0, size, size);
        const camoColors = ['#535d42', '#9c8f6e', '#3e4234', '#b6ab8b', '#665b44'];
        for (let i = 0; i < 46; i++) {
          diffCtx.fillStyle = camoColors[Math.floor(rng() * camoColors.length)];
          diffCtx.beginPath();
          const px = rng() * size;
          const py = rng() * size;
          diffCtx.ellipse(px, py, 12 + rng() * 36, 7 + rng() * 20, rng() * Math.PI, 0, Math.PI * 2);
          diffCtx.fill();
        }
        for (let i = 0; i < 2800; i++) {
          const x = Math.floor(rng() * size);
          const y = Math.floor(rng() * size);
          diffCtx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.045)';
          diffCtx.fillRect(x, y, 2, 2);
        }
        return this.finalizeTextures(diffCanvas, bumpCanvas, roughCanvas, repeatX, repeatY, 0.007, 0.74, 0.12);
      }

      case 'blued_steel': {
        // Brushed cold-hammer-forged blued barrel steel
        const rng = createSeededRng(2083);
        const grad = diffCtx.createLinearGradient(0, 0, size, 0);
        grad.addColorStop(0, '#12161c');
        grad.addColorStop(0.5, '#1d242e');
        grad.addColorStop(1, '#11151b');
        diffCtx.fillStyle = grad;
        diffCtx.fillRect(0, 0, size, size);
        bumpCtx.fillStyle = '#808080';
        bumpCtx.fillRect(0, 0, size, size);
        roughCtx.fillStyle = '#525252';
        roughCtx.fillRect(0, 0, size, size);

        // Longitudinal brushed grain streaks
        for (let i = 0; i < 650; i++) {
          const y = rng() * size;
          const b = 18 + Math.floor(rng() * 34);
          diffCtx.fillStyle = `rgba(${b}, ${b + 7}, ${b + 16}, 0.25)`;
          diffCtx.fillRect(0, y, size, 1);
          const bv = 105 + Math.floor(rng() * 46);
          bumpCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
          bumpCtx.fillRect(0, y, size, 1);
          const rv = 64 + Math.floor(rng() * 42);
          roughCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
          roughCtx.fillRect(0, y, size, 1);
        }
        return this.finalizeTextures(diffCanvas, bumpCanvas, roughCanvas, repeatX, repeatY, 0.006, 0.30, 0.88);
      }

      case 'stippled_polymer': {
        // High-grip stippled glass-filled nylon polymer
        const rng = createSeededRng(3097);
        diffCtx.fillStyle = '#1b2026';
        diffCtx.fillRect(0, 0, size, size);
        bumpCtx.fillStyle = '#686868';
        bumpCtx.fillRect(0, 0, size, size);
        roughCtx.fillStyle = '#d4d4d4';
        roughCtx.fillRect(0, 0, size, size);

        const cell = 6;
        for (let y = 0; y < size; y += cell) {
          for (let x = 0; x < size; x += cell) {
            const ox = (y / cell) % 2 === 0 ? 0 : cell * 0.5;
            const px = (x + ox + (rng() - 0.5) * 1.4) % size;
            const py = y + (rng() - 0.5) * 1.4;
            const shade = 20 + Math.floor(rng() * 18);
            diffCtx.fillStyle = `rgb(${shade},${shade + 2},${shade + 5})`;
            diffCtx.beginPath();
            diffCtx.arc(px, py, 2.0, 0, Math.PI * 2);
            diffCtx.fill();

            const bVal = 155 + Math.floor(rng() * 85);
            bumpCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
            bumpCtx.beginPath();
            bumpCtx.arc(px, py, 1.8, 0, Math.PI * 2);
            bumpCtx.fill();

            const rVal = 190 + Math.floor(rng() * 55);
            roughCtx.fillStyle = `rgb(${rVal},${rVal},${rVal})`;
            roughCtx.fillRect(px - 1, py - 1, 3, 3);
          }
        }
        return this.finalizeTextures(diffCanvas, bumpCanvas, roughCanvas, repeatX, repeatY, 0.018, 0.84, 0.08);
      }

      case 'rail_grooves': {
        // MIL-STD-1913 Picatinny rail cross-slots & recessed bevels
        diffCtx.fillStyle = '#242b33';
        diffCtx.fillRect(0, 0, size, size);
        bumpCtx.fillStyle = '#d8d8d8';
        bumpCtx.fillRect(0, 0, size, size);
        roughCtx.fillStyle = '#707070';
        roughCtx.fillRect(0, 0, size, size);

        const slotPitch = 16;
        for (let y = 0; y < size; y += slotPitch) {
          // Deep recoil lug slot
          diffCtx.fillStyle = '#11151a';
          diffCtx.fillRect(0, y, size, 6);
          bumpCtx.fillStyle = '#282828';
          bumpCtx.fillRect(0, y, size, 6);
          roughCtx.fillStyle = '#b4b4b4';
          roughCtx.fillRect(0, y, size, 6);

          // Machined lug chamfer highlight
          diffCtx.fillStyle = '#3b4552';
          diffCtx.fillRect(0, y + 6, size, 2);
          bumpCtx.fillStyle = '#f0f0f0';
          bumpCtx.fillRect(0, y + 6, size, 2);
          roughCtx.fillStyle = '#505050';
          roughCtx.fillRect(0, y + 6, size, 2);
        }
        // Center relief channel
        diffCtx.fillStyle = 'rgba(12, 16, 20, 0.55)';
        diffCtx.fillRect(size * 0.44, 0, size * 0.12, size);
        bumpCtx.fillStyle = '#404040';
        bumpCtx.fillRect(size * 0.44, 0, size * 0.12, size);
        return this.finalizeTextures(diffCanvas, bumpCanvas, roughCanvas, repeatX, repeatY, 0.022, 0.44, 0.68);
      }

      case 'walnut_wood': {
        // Hand-oiled military walnut stock & laminate handguard wood grain
        const rng = createSeededRng(4177);
        diffCtx.fillStyle = '#5f371e';
        diffCtx.fillRect(0, 0, size, size);
        bumpCtx.fillStyle = '#808080';
        bumpCtx.fillRect(0, 0, size, size);
        roughCtx.fillStyle = '#a4a4a4';
        roughCtx.fillRect(0, 0, size, size);

        for (let y = 0; y < size; y++) {
          for (let x = 0; x < size; x += 4) {
            const wave =
              Math.sin((y * 0.14) + Math.sin(x * 0.032) * 3.8) * 0.5 +
              Math.sin((y * 0.42) + x * 0.015) * 0.3 +
              (rng() - 0.5) * 0.25;
            const r = clampByte(96 + wave * 34);
            const g = clampByte(55 + wave * 22);
            const b = clampByte(28 + wave * 12);
            diffCtx.fillStyle = `rgb(${r},${g},${b})`;
            diffCtx.fillRect(x, y, 4, 1);

            const bv = clampByte(128 + wave * 42);
            bumpCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
            bumpCtx.fillRect(x, y, 4, 1);

            const rv = clampByte(150 - wave * 30);
            roughCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
            roughCtx.fillRect(x, y, 4, 1);
          }
        }
        // Subtle laminate dark pores
        for (let i = 0; i < 240; i++) {
          const x = rng() * size;
          const y = rng() * size;
          diffCtx.fillStyle = 'rgba(32, 16, 8, 0.36)';
          diffCtx.fillRect(x, y, 8 + rng() * 24, 1);
        }
        return this.finalizeTextures(diffCanvas, bumpCanvas, roughCanvas, repeatX, repeatY, 0.014, 0.64, 0.06);
      }

      case 'cerakote_fde':
      case 'cerakote_od': {
        // Matte ceramic-polymer Cerakote H-Series finish (FDE Tan / OD Green)
        const isFde = preset === 'cerakote_fde';
        const rng = createSeededRng(isFde ? 5119 : 6199);
        const baseR = isFde ? 148 : 67;
        const baseG = isFde ? 127 : 83;
        const baseB = isFde ? 96 : 58;

        diffCtx.fillStyle = `rgb(${baseR},${baseG},${baseB})`;
        diffCtx.fillRect(0, 0, size, size);
        bumpCtx.fillStyle = '#808080';
        bumpCtx.fillRect(0, 0, size, size);
        roughCtx.fillStyle = '#9e9e9e';
        roughCtx.fillRect(0, 0, size, size);

        // Fine ceramic-coat satin micro-texture
        for (let i = 0; i < 6500; i++) {
          const x = Math.floor(rng() * size);
          const y = Math.floor(rng() * size);
          const d = Math.floor((rng() - 0.5) * 18);
          diffCtx.fillStyle = `rgb(${clampByte(baseR + d)},${clampByte(baseG + d)},${clampByte(baseB + d)})`;
          diffCtx.fillRect(x, y, 2, 2);

          const bv = 114 + Math.floor(rng() * 28);
          bumpCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
          bumpCtx.fillRect(x, y, 2, 2);

          const rv = 142 + Math.floor(rng() * 44);
          roughCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
          roughCtx.fillRect(x, y, 2, 2);
        }

        // Subtle tactical wear lines exposing darker anodized substrate
        for (let i = 0; i < 18; i++) {
          const sx = rng() * size;
          const sy = rng() * size;
          diffCtx.strokeStyle = 'rgba(34, 38, 44, 0.22)';
          diffCtx.lineWidth = 1.2;
          diffCtx.beginPath();
          diffCtx.moveTo(sx, sy);
          diffCtx.lineTo(sx + (rng() - 0.5) * 28, sy + (rng() - 0.5) * 14);
          diffCtx.stroke();
        }
        return this.finalizeTextures(diffCanvas, bumpCanvas, roughCanvas, repeatX, repeatY, 0.009, 0.62, 0.28);
      }

      case 'brass_casing': {
        const rng = createSeededRng(7013);
        const grad = diffCtx.createLinearGradient(0, 0, size, 0);
        grad.addColorStop(0, '#c29332');
        grad.addColorStop(0.5, '#e6bf5a');
        grad.addColorStop(1, '#b68528');
        diffCtx.fillStyle = grad;
        diffCtx.fillRect(0, 0, size, size);
        bumpCtx.fillStyle = '#808080';
        bumpCtx.fillRect(0, 0, size, size);
        roughCtx.fillStyle = '#484848';
        roughCtx.fillRect(0, 0, size, size);

        for (let i = 0; i < 200; i++) {
          const y = rng() * size;
          diffCtx.fillStyle = 'rgba(255, 240, 190, 0.14)';
          diffCtx.fillRect(0, y, size, 1);
        }
        return this.finalizeTextures(diffCanvas, bumpCanvas, roughCanvas, repeatX, repeatY, 0.004, 0.26, 0.90);
      }

      case 'concrete_pad': {
        // Weathered poured concrete firing-line pad with expansion joints, aggregate, and powder staining
        const rng = createSeededRng(8111);
        diffCtx.fillStyle = '#6c7074';
        diffCtx.fillRect(0, 0, size, size);
        bumpCtx.fillStyle = '#808080';
        bumpCtx.fillRect(0, 0, size, size);
        roughCtx.fillStyle = '#dcdcdc';
        roughCtx.fillRect(0, 0, size, size);

        // Mottled moisture/concrete aggregate
        for (let i = 0; i < 9000; i++) {
          const x = rng() * size;
          const y = rng() * size;
          const sz = 1 + rng() * 4;
          const v = 86 + Math.floor(rng() * 48);
          diffCtx.fillStyle = `rgba(${v},${v + 2},${v + 3},0.34)`;
          diffCtx.fillRect(x, y, sz, sz);
          const bv = 90 + Math.floor(rng() * 76);
          bumpCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
          bumpCtx.fillRect(x, y, sz, sz);
        }

        // Expansion joint seams
        diffCtx.strokeStyle = 'rgba(28, 30, 34, 0.72)';
        bumpCtx.strokeStyle = '#181818';
        diffCtx.lineWidth = 4;
        bumpCtx.lineWidth = 5;
        for (const p of [0, size * 0.5]) {
          diffCtx.beginPath();
          diffCtx.moveTo(p, 0);
          diffCtx.lineTo(p, size);
          diffCtx.moveTo(0, p);
          diffCtx.lineTo(size, p);
          diffCtx.stroke();

          bumpCtx.beginPath();
          bumpCtx.moveTo(p, 0);
          bumpCtx.lineTo(p, size);
          bumpCtx.moveTo(0, p);
          bumpCtx.lineTo(size, p);
          bumpCtx.stroke();
        }

        // Subtle safety-yellow firing line stripe edge
        diffCtx.fillStyle = 'rgba(218, 165, 32, 0.22)';
        diffCtx.fillRect(0, 12, size, 10);

        return this.finalizeTextures(diffCanvas, bumpCanvas, roughCanvas, repeatX, repeatY, 0.028, 0.90, 0.04);
      }

      case 'gravel_corridor': {
        // Compacted crushed-stone range corridor & earthen berm gravel
        const rng = createSeededRng(9203);
        diffCtx.fillStyle = '#5b5346';
        diffCtx.fillRect(0, 0, size, size);
        bumpCtx.fillStyle = '#707070';
        bumpCtx.fillRect(0, 0, size, size);
        roughCtx.fillStyle = '#ebebeb';
        roughCtx.fillRect(0, 0, size, size);

        for (let i = 0; i < 6500; i++) {
          const x = rng() * size;
          const y = rng() * size;
          const r = 1.5 + rng() * 4.5;
          const tone = 68 + Math.floor(rng() * 68);
          diffCtx.fillStyle = `rgb(${tone + 6},${tone + 1},${Math.max(20, tone - 10)})`;
          diffCtx.beginPath();
          diffCtx.arc(x, y, r, 0, Math.PI * 2);
          diffCtx.fill();

          const bv = 60 + Math.floor(rng() * 175);
          bumpCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
          bumpCtx.beginPath();
          bumpCtx.arc(x, y, r * 0.85, 0, Math.PI * 2);
          bumpCtx.fill();
        }
        return this.finalizeTextures(diffCanvas, bumpCanvas, roughCanvas, repeatX, repeatY, 0.045, 0.96, 0.02);
      }

      case 'ar500_steel_gong':
      case 'ar500_steel_ipsc': {
        // Weathered AR500 ballistic steel plate with painted bullseye/A-zone & lead splash pockmarks
        const isGong = preset === 'ar500_steel_gong';
        const rng = createSeededRng(isGong ? 10301 : 11411);

        // Painted base coat (high-vis amber for gong, tactical white-gray for IPSC)
        diffCtx.fillStyle = isGong ? '#e59a16' : '#dfe5ec';
        diffCtx.fillRect(0, 0, size, size);
        bumpCtx.fillStyle = '#888888';
        bumpCtx.fillRect(0, 0, size, size);
        roughCtx.fillStyle = '#929292';
        roughCtx.fillRect(0, 0, size, size);

        // Painted bullseye rings or IPSC A-Zone silhouette stencil
        const cx = size * 0.5;
        const cy = size * 0.5;
        if (isGong) {
          diffCtx.strokeStyle = '#18181b';
          diffCtx.lineWidth = 14;
          diffCtx.beginPath();
          diffCtx.arc(cx, cy, size * 0.34, 0, Math.PI * 2);
          diffCtx.stroke();

          diffCtx.fillStyle = '#dc2626';
          diffCtx.beginPath();
          diffCtx.arc(cx, cy, size * 0.14, 0, Math.PI * 2);
          diffCtx.fill();
        } else {
          // IPSC scoring rings + crimson A-zone center
          diffCtx.strokeStyle = '#64748b';
          diffCtx.lineWidth = 5;
          diffCtx.strokeRect(size * 0.14, size * 0.12, size * 0.72, size * 0.76);
          diffCtx.strokeStyle = '#b91c1c';
          diffCtx.lineWidth = 6;
          diffCtx.strokeRect(size * 0.34, size * 0.28, size * 0.32, size * 0.42);
          diffCtx.fillStyle = 'rgba(220, 38, 38, 0.18)';
          diffCtx.fillRect(size * 0.34, size * 0.28, size * 0.32, size * 0.42);
        }

        // Weathered bare-steel paint chipping & lead splash impact pockmarks
        const pockCount = 42;
        for (let i = 0; i < pockCount; i++) {
          // Cluster impacts near center mass
          const angle = rng() * Math.PI * 2;
          const dist = Math.pow(rng(), 0.65) * size * 0.36;
          const px = cx + Math.cos(angle) * dist;
          const py = cy + Math.sin(angle) * dist;
          const rad = 4 + rng() * 14;

          // Soot halo
          const soot = diffCtx.createRadialGradient(px, py, rad * 0.2, px, py, rad * 1.9);
          soot.addColorStop(0, 'rgba(24, 28, 34, 0.85)');
          soot.addColorStop(0.55, 'rgba(65, 72, 82, 0.45)');
          soot.addColorStop(1, 'rgba(65, 72, 82, 0)');
          diffCtx.fillStyle = soot;
          diffCtx.beginPath();
          diffCtx.arc(px, py, rad * 1.9, 0, Math.PI * 2);
          diffCtx.fill();

          // Exposed shiny bare AR500 steel crater
          diffCtx.fillStyle = '#9ca6b2';
          diffCtx.beginPath();
          diffCtx.arc(px, py, rad * 0.55, 0, Math.PI * 2);
          diffCtx.fill();

          // Dimple in bump map & lower roughness (shiny exposed steel)
          bumpCtx.fillStyle = '#242424';
          bumpCtx.beginPath();
          bumpCtx.arc(px, py, rad * 0.6, 0, Math.PI * 2);
          bumpCtx.fill();

          roughCtx.fillStyle = '#303030';
          roughCtx.beginPath();
          roughCtx.arc(px, py, rad * 0.75, 0, Math.PI * 2);
          roughCtx.fill();
        }

        // Edge rust / weather streaks
        diffCtx.strokeStyle = 'rgba(110, 62, 32, 0.32)';
        diffCtx.lineWidth = 10;
        diffCtx.strokeRect(4, 4, size - 8, size - 8);

        return this.finalizeTextures(diffCanvas, bumpCanvas, roughCanvas, repeatX, repeatY, 0.025, 0.44, 0.74);
      }
    }
  }

  public dispose(): void {
    for (const set of this.textureCache.values()) {
      set.map?.dispose?.();
      set.bumpMap?.dispose?.();
      set.roughnessMap?.dispose?.();
    }
    this.textureCache.clear();
    for (const tex of this.skyCache.values()) {
      tex?.dispose?.();
    }
    this.skyCache.clear();
    for (const mat of this.materialCache.values()) {
      mat?.dispose?.();
    }
    this.materialCache.clear();
  }
}
