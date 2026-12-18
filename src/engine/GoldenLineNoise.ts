// ============================================================================
// LAYER 3A: GoldenLineNoise (Procedural Tileable Noise, LEAN Ripples & Mipmaps)
// Adapted from StarKnightt/golden-line (MIT) for Three.js r187 WebGPU / TSL.
// Zero external image files: bakes tileable fBM/Worley/normal maps and a
// 96-wave LEAN-variance ripple texture once on startup and caches them.
// ============================================================================

const NOISE_SIZE = 512;
const RIPPLE_SIZE = 256;
const RIPPLE_WAVES = 96;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function lattice(period: number, seed: number): Float32Array {
  const rand = mulberry32(seed);
  const v = new Float32Array(period * period);
  for (let i = 0; i < v.length; i++) v[i] = rand();
  return v;
}

function periodicValue(table: Float32Array, period: number, x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const x0 = ((xi % period) + period) % period;
  const y0 = ((yi % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = table[y0 * period + x0];
  const b = table[y0 * period + x1];
  const c = table[y1 * period + x0];
  const d = table[y1 * period + x1];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbmField(base: number, octaves: number, gain: number, seed: number): Float32Array {
  const tables: Float32Array[] = [];
  for (let o = 0; o < octaves; o++) tables.push(lattice(base << o, seed + o * 101));
  const out = new Float32Array(NOISE_SIZE * NOISE_SIZE);
  let minVal = 1e9;
  let maxVal = -1e9;
  for (let y = 0; y < NOISE_SIZE; y++) {
    for (let x = 0; x < NOISE_SIZE; x++) {
      let sum = 0;
      let amp = 1;
      let norm = 0;
      for (let o = 0; o < octaves; o++) {
        const period = base << o;
        sum += amp * periodicValue(tables[o], period, (x / NOISE_SIZE) * period, (y / NOISE_SIZE) * period);
        norm += amp;
        amp *= gain;
      }
      const val = sum / norm;
      out[y * NOISE_SIZE + x] = val;
      if (val < minVal) minVal = val;
      if (val > maxVal) maxVal = val;
    }
  }
  const invSpan = 1 / Math.max(1e-6, maxVal - minVal);
  for (let i = 0; i < out.length; i++) out[i] = (out[i] - minVal) * invSpan;
  return out;
}

function cellField(cells: number, seed: number): Float32Array {
  const rand = mulberry32(seed);
  const pts = new Float32Array(cells * cells * 2);
  for (let i = 0; i < pts.length; i++) pts[i] = rand();
  const out = new Float32Array(NOISE_SIZE * NOISE_SIZE);
  for (let y = 0; y < NOISE_SIZE; y++) {
    for (let x = 0; x < NOISE_SIZE; x++) {
      const px = (x / NOISE_SIZE) * cells;
      const py = (y / NOISE_SIZE) * cells;
      const ix = Math.floor(px);
      const iy = Math.floor(py);
      let best = 9;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const cx = (ix + dx + cells) % cells;
          const cy = (iy + dy + cells) % cells;
          const k = (cy * cells + cx) * 2;
          const ex = ix + dx + pts[k] - px;
          const ey = iy + dy + pts[k + 1] - py;
          const dist = ex * ex + ey * ey;
          if (dist < best) best = dist;
        }
      }
      out[y * NOISE_SIZE + x] = Math.min(1, Math.sqrt(best));
    }
  }
  return out;
}

export interface GoldenLineNoiseBundle {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  noise: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  normal: any;
}

let cachedNoiseBundle: GoldenLineNoiseBundle | null = null;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let cachedRippleTexture: any = null;

/**
 * Tileable 512x512 mipmapped noise textures (cached singleton):
 * - noise:  R broad fBM (4 cells), G medium fBM (16 cells), B fine (64 cells), A cellular Worley (24 cells)
 * - normal: RG finite-difference slope of medium field, B fine fBM, A 128-cell fine fBM
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function getGoldenLineNoiseTextures(THREE: any): GoldenLineNoiseBundle {
  if (cachedNoiseBundle) return cachedNoiseBundle;

  const makeTex = (channels: [Float32Array, Float32Array, Float32Array, Float32Array]) => {
    const data = new Uint8Array(NOISE_SIZE * NOISE_SIZE * 4);
    for (let c = 0; c < 4; c++) {
      const ch = channels[c];
      for (let i = 0; i < NOISE_SIZE * NOISE_SIZE; i++) {
        data[i * 4 + c] = Math.round(ch[i] * 255);
      }
    }
    const tex = new THREE.DataTexture(data, NOISE_SIZE, NOISE_SIZE, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    return tex;
  };

  const broad = fbmField(4, 6, 0.55, 11);
  const medium = fbmField(16, 5, 0.55, 23);
  const fine = fbmField(64, 3, 0.62, 37);
  const cells = cellField(24, 51);

  const sx = new Float32Array(NOISE_SIZE * NOISE_SIZE);
  const sy = new Float32Array(NOISE_SIZE * NOISE_SIZE);
  for (let y = 0; y < NOISE_SIZE; y++) {
    for (let x = 0; x < NOISE_SIZE; x++) {
      const i = y * NOISE_SIZE + x;
      const dx = medium[y * NOISE_SIZE + ((x + 2) % NOISE_SIZE)] - medium[y * NOISE_SIZE + ((x + NOISE_SIZE - 2) % NOISE_SIZE)];
      const dy = medium[((y + 2) % NOISE_SIZE) * NOISE_SIZE + x] - medium[((y + NOISE_SIZE - 2) % NOISE_SIZE) * NOISE_SIZE + x];
      sx[i] = Math.max(0, Math.min(1, 0.5 + dx * 2.6));
      sy[i] = Math.max(0, Math.min(1, 0.5 + dy * 2.6));
    }
  }
  const fine2 = fbmField(128, 2, 0.6, 71);

  cachedNoiseBundle = {
    noise: makeTex([broad, medium, fine, cells]),
    normal: makeTex([sx, sy, fine, fine2]),
  };
  return cachedNoiseBundle;
}

/**
 * Tileable 256x256 HalfFloat LEAN-variance wind-ripple texture (96 periodic waves):
 * R = su, G = sv, B = su^2, A = sv^2 (normalized to unit RMS slope).
 * Mipmapping preserves sub-pixel slope variance (E[s^2] - E[s]^2) for glitter & roughness.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function getGoldenLineRippleTexture(THREE: any): any {
  if (cachedRippleTexture) return cachedRippleTexture;

  const rand = mulberry32(90210);
  const su = new Float64Array(RIPPLE_SIZE * RIPPLE_SIZE);
  const sv = new Float64Array(RIPPLE_SIZE * RIPPLE_SIZE);

  for (let w = 0; w < RIPPLE_WAVES; w++) {
    const mag = 3 * Math.pow(12, rand());
    const spread = rand() < 0.25 ? (rand() - 0.5) * Math.PI * 2 : (rand() + rand() - 1) * 1.15;
    const m = Math.round(Math.cos(spread) * mag);
    const n = Math.round(Math.sin(spread) * mag);
    if (m === 0 && n === 0) continue;
    const k = Math.hypot(m, n);
    const amp = Math.pow(k, -1.5) * (0.55 + rand() * 0.9);
    const phase = rand() * Math.PI * 2;
    const ax = amp * m;
    const ay = amp * n;
    const stepRe = Math.cos((Math.PI * 2 * m) / RIPPLE_SIZE);
    const stepIm = Math.sin((Math.PI * 2 * m) / RIPPLE_SIZE);
    for (let y = 0; y < RIPPLE_SIZE; y++) {
      const start = phase + (Math.PI * 2 * n * y) / RIPPLE_SIZE;
      let re = Math.cos(start);
      let im = Math.sin(start);
      for (let x = 0; x < RIPPLE_SIZE; x++) {
        const i = y * RIPPLE_SIZE + x;
        su[i] += ax * re;
        sv[i] += ay * re;
        const next = re * stepRe - im * stepIm;
        im = re * stepIm + im * stepRe;
        re = next;
      }
    }
  }

  let energy = 0;
  for (let i = 0; i < su.length; i++) energy += su[i] * su[i] + sv[i] * sv[i];
  const scale = 1 / Math.sqrt(Math.max(1e-12, energy / su.length));

  const toHalf = THREE.DataUtils?.toHalfFloat;
  if (toHalf && THREE.HalfFloatType !== undefined) {
    const data = new Uint16Array(RIPPLE_SIZE * RIPPLE_SIZE * 4);
    for (let i = 0; i < su.length; i++) {
      const a = su[i] * scale;
      const b = sv[i] * scale;
      data[i * 4] = toHalf(a);
      data[i * 4 + 1] = toHalf(b);
      data[i * 4 + 2] = toHalf(a * a);
      data[i * 4 + 3] = toHalf(b * b);
    }
    const tex = new THREE.DataTexture(data, RIPPLE_SIZE, RIPPLE_SIZE, THREE.RGBAFormat, THREE.HalfFloatType);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = 16;
    tex.needsUpdate = true;
    cachedRippleTexture = tex;
    return tex;
  }

  const fdata = new Float32Array(RIPPLE_SIZE * RIPPLE_SIZE * 4);
  for (let i = 0; i < su.length; i++) {
    const a = su[i] * scale;
    const b = sv[i] * scale;
    fdata[i * 4] = a;
    fdata[i * 4 + 1] = b;
    fdata[i * 4 + 2] = a * a;
    fdata[i * 4 + 3] = b * b;
  }
  const tex = new THREE.DataTexture(fdata, RIPPLE_SIZE, RIPPLE_SIZE, THREE.RGBAFormat, THREE.FloatType);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  cachedRippleTexture = tex;
  return tex;
}

export interface CoverageCell {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Builds a hand-crafted mipmap chain with alpha-weighted color averaging, color
 * dilation into transparent texels, and per-cell alpha histogram rescaling so
 * alpha-tested foliage never thins out or vanishes at distance.
 */
export function makeCoverageTexture(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  THREE: any,
  rgba: Uint8Array,
  width: number,
  height: number,
  cells: CoverageCell[],
  opts: {
    levels?: number;
    cutoff?: number;
    anisotropy?: number;
    colorSpace?: string;
    wrap?: boolean;
  } = {},
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): any {
  const levels = opts.levels ?? 7;
  const cutoff = opts.cutoff ?? 0.44;
  const anisotropy = opts.anisotropy ?? 4;
  const colorSpace = opts.colorSpace ?? THREE.SRGBColorSpace;
  const wrap = opts.wrap ?? false;

  const chain: Array<{ data: Uint8Array; width: number; height: number }> = [{ data: rgba, width, height }];
  const cut = cutoff * 255;
  const target = cells.map((c) => {
    let n = 0;
    for (let y = c.y; y < c.y + c.h; y++) {
      for (let x = c.x; x < c.x + c.w; x++) {
        if (rgba[(y * width + x) * 4 + 3] > cut) n++;
      }
    }
    return n / Math.max(1, c.w * c.h);
  });

  let prev = chain[0];
  for (let l = 1; l < levels; l++) {
    const w = Math.max(1, prev.width >> 1);
    const h = Math.max(1, prev.height >> 1);
    const out = new Uint8Array(w * h * 4);
    const src = prev.data;
    const sw = prev.width;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let r = 0;
        let g = 0;
        let b = 0;
        let a = 0;
        let wsum = 0;
        let pr = 0;
        let pg = 0;
        let pb = 0;
        for (let k = 0; k < 4; k++) {
          const sx = Math.min(prev.width - 1, x * 2 + (k & 1));
          const sy = Math.min(prev.height - 1, y * 2 + (k >> 1));
          const o = (sy * sw + sx) * 4;
          const al = src[o + 3];
          r += src[o] * al;
          g += src[o + 1] * al;
          b += src[o + 2] * al;
          wsum += al;
          a += al;
          pr += src[o];
          pg += src[o + 1];
          pb += src[o + 2];
        }
        const o = (y * w + x) * 4;
        if (wsum > 0) {
          out[o] = r / wsum;
          out[o + 1] = g / wsum;
          out[o + 2] = b / wsum;
        } else {
          out[o] = pr / 4;
          out[o + 1] = pg / 4;
          out[o + 2] = pb / 4;
        }
        out[o + 3] = a / 4;
      }
    }
    const level = { data: out, width: w, height: h };
    chain.push(level);
    prev = level;
    if (w === 1 && h === 1) break;
  }

  // Dilate color into fully transparent texels from next coarser level (prevents dark fringes)
  for (let l = chain.length - 2; l >= 0; l--) {
    const lv = chain[l];
    const co = chain[l + 1];
    const d = lv.data;
    for (let y = 0; y < lv.height; y++) {
      for (let x = 0; x < lv.width; x++) {
        const o = (y * lv.width + x) * 4;
        if (d[o + 3] > 8) continue;
        const cx = Math.min(co.width - 1, x >> 1);
        const cy = Math.min(co.height - 1, y >> 1);
        const p = (cy * co.width + cx) * 4;
        d[o] = co.data[p];
        d[o + 1] = co.data[p + 1];
        d[o + 2] = co.data[p + 2];
      }
    }
  }

  // Rescale alpha per cell at each mip so foliage coverage stays solid at distance
  for (let l = 1; l < chain.length; l++) {
    const lv = chain[l];
    for (let ci = 0; ci < cells.length; ci++) {
      const c = cells[ci];
      const x0 = c.x >> l;
      const y0 = c.y >> l;
      const x1 = Math.max(x0 + 1, (c.x + c.w) >> l);
      const y1 = Math.max(y0 + 1, (c.y + c.h) >> l);
      const alphas: number[] = [];
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          alphas.push(lv.data[(y * lv.width + x) * 4 + 3]);
        }
      }
      if (!alphas.length || target[ci] <= 0) continue;
      alphas.sort((a, b) => b - a);
      const keep = Math.min(alphas.length - 1, Math.max(0, Math.round(target[ci] * alphas.length) - 1));
      const threshold = Math.max(1, alphas[keep]);
      const scale = Math.min(3.2, Math.max(1, (cut + 1) / threshold));
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const o = (y * lv.width + x) * 4 + 3;
          lv.data[o] = Math.min(255, lv.data[o] * scale);
        }
      }
    }
  }

  const tex = new THREE.DataTexture(chain[0].data, width, height, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.mipmaps = chain;
  tex.generateMipmaps = false;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = anisotropy;
  if (colorSpace !== undefined) tex.colorSpace = colorSpace;
  tex.wrapS = tex.wrapT = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}
