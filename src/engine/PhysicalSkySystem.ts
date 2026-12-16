// ============================================================================
// LAYER 3A: PhysicalSkySystem (Photorealistic Poly Haven Sky + Dynamic Sun/Storm)
// Blends real 2K Poly Haven CC0 photographic sky dome (autumn_field_puresky)
// with dynamic solar Mie scattering, golden-hour color grading, storm clouds,
// and lightning flashes driven live by UDynamicWeatherSubsystem.
// ============================================================================

import type { SimSnapshot } from '../core/types';

const DEG_TO_RAD = Math.PI / 180;

export interface PhysicalSkyHandle {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mesh: any;
  update: (snapshot: SimSnapshot, dt: number, scene?: { fog?: { color?: { setRGB: (r: number, g: number, b: number) => void } } }) => void;
  dispose: () => void;
}

export async function createPhysicalSkyDome(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  THREE: any,
  radius = 1100,
): Promise<PhysicalSkyHandle | null> {
  if (!THREE?.MeshBasicNodeMaterial) return null;

  try {
    const TSL = await import('three/tsl');
    const {
      positionLocal,
      uv,
      uniform,
      float,
      vec3,
      normalize,
      dot,
      max,
      pow,
      mix,
      clamp,
      smoothstep,
      texture,
    } = TSL;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let skyPhotoTex: any = null;
    if (typeof window !== 'undefined' && THREE.TextureLoader) {
      const loader = new THREE.TextureLoader();
      const loaded = loader.load('/textures/pbr/sky_daylight_dome.jpg');
      if (THREE.SRGBColorSpace !== undefined) loaded.colorSpace = THREE.SRGBColorSpace;
      loaded.wrapS = THREE.RepeatWrapping;
      loaded.wrapT = THREE.ClampToEdgeWrapping;
      skyPhotoTex = loaded;
    }

    const uSunDir = uniform(new THREE.Vector3(0.45, 0.36, -0.82).normalize());
    const uCloudCover = uniform(0.32);
    const uStormDark = uniform(0.0);
    const uLightning = uniform(0.0);

    const viewDir = normalize(positionLocal);
    const upY = clamp(viewDir.y, 0.0, 1.0);
    const sunElev = clamp(uSunDir.y, -0.1, 1.0);

    const goldenFactor = float(1.0).sub(smoothstep(0.06, 0.42, sunElev));
    const nightFactor = float(1.0).sub(smoothstep(-0.06, 0.08, sunElev));

    // Real photographic equirectangular cloudscape + sky scattering
    let baseSky;
    if (skyPhotoTex) {
      const photoCol = texture(skyPhotoTex, uv()).rgb;
      const goldenTint = mix(vec3(1.0, 0.99, 0.97), vec3(1.16, 0.91, 0.72), goldenFactor.mul(0.75));
      const stormTint = mix(vec3(1.0, 1.0, 1.0), vec3(0.42, 0.47, 0.54), uStormDark.mul(0.82));
      const nightTint = mix(vec3(1.0, 1.0, 1.0), vec3(0.05, 0.08, 0.16), nightFactor);
      baseSky = photoCol.mul(goldenTint).mul(stormTint).mul(nightTint);
    } else {
      const dayZenith = vec3(0.11, 0.28, 0.58);
      const goldenHorizon = vec3(0.92, 0.62, 0.38);
      const dayHorizon = vec3(0.64, 0.74, 0.84);
      const horizonCol = mix(dayHorizon, goldenHorizon, goldenFactor);
      baseSky = mix(dayZenith, horizonCol, pow(float(1.0).sub(upY), 3.0));
    }

    // Crisp solar disc + Mie forward atmospheric scattering halo
    const sunDot = max(dot(viewDir, uSunDir), 0.0);
    const mieHalo = pow(sunDot, 10.0).mul(0.28).add(pow(sunDot, 72.0).mul(0.65));
    const sunDisc = smoothstep(0.9991, 0.99982, sunDot).mul(3.6);
    const sunColor = mix(vec3(1.0, 0.95, 0.85), vec3(1.0, 0.62, 0.28), goldenFactor);
    const sunVisibility = float(1.0).sub(uCloudCover.mul(0.72)).mul(float(1.0).sub(nightFactor));
    const skyWithSun = baseSky.add(sunColor.mul(mieHalo.add(sunDisc)).mul(sunVisibility));

    // Atmospheric horizon mist band & lightning flash
    const horizonMist = mix(vec3(0.68, 0.73, 0.78), vec3(0.86, 0.68, 0.50), goldenFactor)
      .mul(float(1.0).sub(uStormDark.mul(0.42)))
      .mul(float(1.0).sub(nightFactor.mul(0.86)));
    const mistBlend = pow(float(1.0).sub(upY), 6.5).mul(0.55);
    const upperSky = mix(skyWithSun, horizonMist, mistBlend).add(vec3(0.75, 0.85, 1.0).mul(uLightning.mul(1.2)));

    const groundCol = vec3(0.14, 0.15, 0.13).mul(float(1.0).sub(nightFactor.mul(0.82)));
    const finalSky = mix(groundCol, upperSky, smoothstep(-0.04, 0.02, viewDir.y));

    const geo = new THREE.SphereGeometry(radius, 40, 24);
    const mat = new THREE.MeshBasicNodeMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    mat.colorNode = finalSky;

    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = -10;

    const update = (
      snapshot: SimSnapshot,
      _dt: number,
      scene?: { fog?: { color?: { setRGB: (r: number, g: number, b: number) => void } } },
    ) => {
      const { weather, player } = snapshot;
      mesh.position.set(player.position.x, player.position.y, player.position.z);

      const elevRad = weather.sunElevationDeg * DEG_TO_RAD;
      const azRad = weather.sunAzimuthDeg * DEG_TO_RAD;
      uSunDir.value
        .set(
          Math.cos(elevRad) * Math.sin(azRad),
          Math.sin(elevRad),
          -Math.cos(elevRad) * Math.cos(azRad),
        )
        .normalize();

      uCloudCover.value = weather.cloudCover;
      uStormDark.value = Math.min(1, weather.rainMmPerHr / 14 + weather.cloudCover * 0.35);
      uLightning.value = weather.lightningFlash01;

      if (scene?.fog?.color) {
        const g = Math.max(0, Math.min(1, (28 - weather.sunElevationDeg) / 22));
        const storm = Math.min(1, weather.cloudCover * 0.55 + weather.rainMmPerHr * 0.03);
        const flash = weather.lightningFlash01 * 0.35;
        const r = Math.min(1, (0.58 + g * 0.24) * (1 - storm * 0.34) + flash);
        const gr = Math.min(1, (0.64 + g * 0.02) * (1 - storm * 0.32) + flash);
        const b = Math.min(1, (0.72 - g * 0.24) * (1 - storm * 0.26) + flash);
        scene.fog.color.setRGB(r, gr, b);
      }
    };

    const dispose = () => {
      geo.dispose?.();
      mat.dispose?.();
      skyPhotoTex?.dispose?.();
    };

    return { mesh, update, dispose };
  } catch {
    return null;
  }
}
