// ============================================================================
// LAYER 3A: PhysicalSkySystem (Phase 6 — TSL Rayleigh/Mie Sky & Cloud Deck)
// Standalone WebGPU r187 atmospheric sky dome driven by UDynamicWeatherSubsystem.
// Safe fallback: returns null if MeshBasicNodeMaterial / three/tsl is unavailable.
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
      uniform,
      float,
      vec3,
      normalize,
      dot,
      max,
      pow,
      sin,
      cos,
      mix,
      clamp,
      smoothstep,
    } = TSL;

    const uSunDir = uniform(new THREE.Vector3(0.35, 0.55, -0.75).normalize());
    const uTime = uniform(0);
    const uCloudCover = uniform(0.35);
    const uStormDark = uniform(0.0);
    const uLightning = uniform(0.0);
    const uWindX = uniform(0.4);
    const uWindZ = uniform(0.2);

    const viewDir = normalize(positionLocal);
    const upY = clamp(viewDir.y, 0.0, 1.0);
    const sunElev = clamp(uSunDir.y, -0.1, 1.0);

    // Ascending smoothstep edges keep the generated GLSL well-defined.
    const goldenFactor = float(1.0).sub(smoothstep(0.04, 0.38, sunElev));
    const nightFactor = float(1.0).sub(smoothstep(-0.06, 0.08, sunElev));

    const dayZenith = vec3(0.14, 0.34, 0.68);
    const goldenZenith = vec3(0.16, 0.24, 0.46);
    const nightZenith = vec3(0.015, 0.025, 0.055);
    const zenithCol = mix(mix(dayZenith, goldenZenith, goldenFactor), nightZenith, nightFactor);

    const dayHorizon = vec3(0.62, 0.76, 0.89);
    const goldenHorizon = vec3(0.95, 0.56, 0.30);
    const nightHorizon = vec3(0.04, 0.06, 0.11);
    const horizonCol = mix(mix(dayHorizon, goldenHorizon, goldenFactor), nightHorizon, nightFactor);

    const horizonBlend = pow(float(1.0).sub(upY), 3.2);
    const rayleighSky = mix(zenithCol, horizonCol, horizonBlend);

    // Mie forward scattering halo + crisp solar disc.
    const sunDot = max(dot(viewDir, uSunDir), 0.0);
    const mieHalo = pow(sunDot, 12.0).mul(0.38).add(pow(sunDot, 96.0).mul(0.65));
    const sunDisc = smoothstep(0.9992, 0.99985, sunDot).mul(3.2);
    const sunColor = mix(vec3(1.0, 0.96, 0.88), vec3(1.0, 0.58, 0.26), goldenFactor);
    const sunVisibility = float(1.0).sub(uCloudCover.mul(0.82)).mul(float(1.0).sub(nightFactor));
    const skyWithSun = rayleighSky.add(sunColor.mul(mieHalo.add(sunDisc)).mul(sunVisibility));

    // Procedural drifting cloud deck projected onto the upper hemisphere.
    const cloudPlane = viewDir.xz.div(max(upY.add(0.12), 0.12));
    const cx = cloudPlane.x.mul(0.95).add(uTime.mul(uWindX).mul(0.035));
    const cz = cloudPlane.y.mul(0.95).add(uTime.mul(uWindZ).mul(0.035));

    const n1 = sin(cx.mul(1.7)).mul(cos(cz.mul(1.5)));
    const n2 = sin(cx.mul(3.4).add(cz.mul(2.9)).add(uTime.mul(0.05))).mul(0.5);
    const n3 = cos(cx.mul(6.8).sub(cz.mul(6.1))).mul(0.25);
    const cloudField = clamp(n1.add(n2).add(n3).mul(0.38).add(0.5), 0.0, 1.0);

    const cloudThresh = float(0.88).sub(uCloudCover.mul(0.66));
    const cloudDensity = smoothstep(cloudThresh, cloudThresh.add(0.26), cloudField)
      .mul(smoothstep(0.02, 0.22, upY));

    const cloudLit = mix(vec3(0.94, 0.96, 0.98), vec3(0.96, 0.68, 0.48), goldenFactor)
      .mul(float(1.0).sub(uStormDark.mul(0.58)))
      .mul(float(1.0).sub(nightFactor.mul(0.88)));
    const cloudShadow = vec3(0.28, 0.32, 0.38)
      .mul(float(1.0).sub(uStormDark.mul(0.45)))
      .mul(float(1.0).sub(nightFactor.mul(0.85)));
    const cloudBaseCol = mix(cloudShadow, cloudLit, clamp(cloudField.add(sunDot.mul(0.35)), 0.0, 1.0));
    const cloudFinalCol = cloudBaseCol.add(vec3(0.75, 0.85, 1.0).mul(uLightning.mul(1.35)));

    const groundCol = vec3(0.16, 0.18, 0.16).mul(float(1.0).sub(nightFactor.mul(0.8)));
    const upperSky = mix(skyWithSun, cloudFinalCol, cloudDensity.mul(0.92));
    const finalSky = mix(groundCol, upperSky, smoothstep(-0.06, 0.02, viewDir.y));

    const geo = new THREE.SphereGeometry(radius, 32, 20);
    const mat = new THREE.MeshBasicNodeMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    mat.colorNode = finalSky;

    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = -10;

    let elapsedS = 0;

    const update = (
      snapshot: SimSnapshot,
      dt: number,
      scene?: { fog?: { color?: { setRGB: (r: number, g: number, b: number) => void } } },
    ) => {
      elapsedS += dt;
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

      uTime.value = elapsedS;
      uCloudCover.value = weather.cloudCover;
      uStormDark.value = Math.min(1, weather.rainMmPerHr / 14 + weather.cloudCover * 0.35);
      uLightning.value = weather.lightningFlash01;

      const windRad = (weather.windDirectionDeg + 180) * DEG_TO_RAD;
      uWindX.value = Math.sin(windRad) * Math.max(0.5, weather.windSpeedMps * 0.15);
      uWindZ.value = -Math.cos(windRad) * Math.max(0.5, weather.windSpeedMps * 0.15);

      // Match fog to the live horizon palette and modulate it for storms/lightning.
      if (scene?.fog?.color) {
        const g = Math.max(0, Math.min(1, (22 - weather.sunElevationDeg) / 18));
        const storm = Math.min(1, weather.cloudCover * 0.6 + weather.rainMmPerHr * 0.03);
        const flash = weather.lightningFlash01 * 0.35;
        const r = Math.min(1, (0.62 + g * 0.28) * (1 - storm * 0.32) + flash);
        const gr = Math.min(1, (0.74 - g * 0.16) * (1 - storm * 0.30) + flash);
        const b = Math.min(1, (0.86 - g * 0.42) * (1 - storm * 0.25) + flash);
        scene.fog.color.setRGB(r, gr, b);
      }
    };

    const dispose = () => {
      geo.dispose?.();
      mat.dispose?.();
    };

    return { mesh, update, dispose };
  } catch {
    return null;
  }
}
