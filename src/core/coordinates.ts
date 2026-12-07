// ============================================================================
// LAYER 2: COORDINATE CONVERSION (Web RH Y-Up Meters <-> UE 5.8 LH Z-Up cm)
// Fixes Bug #5 from prototype-notes.md:
//   Three.js is Right-Handed: +X = Right (East), +Y = Up, -Z = Forward (North)
//   UE 5.8 is Left-Handed:    +X = Forward (North), +Y = Right (East), +Z = Up
//   Therefore: X_ue = -Z_web * 100, Y_ue = X_web * 100, Z_ue = Y_web * 100
//   Jacobian determinant = -1, preserving unmirrored handedness between RH & LH.
// ============================================================================

import type { UE58RotatorDeg, UE58Transform, UE58VectorCm, Vec3 } from './types';

const METERS_TO_CM = 100;
const RAD_TO_DEG = 180 / Math.PI;
const DEG_TO_RAD = Math.PI / 180;

export function toUE58Position(pos: Vec3): UE58VectorCm {
  return {
    X: Number((-pos.z * METERS_TO_CM).toFixed(2)),
    Y: Number((pos.x * METERS_TO_CM).toFixed(2)),
    Z: Number((pos.y * METERS_TO_CM).toFixed(2)),
  };
}

export function fromUE58Position(uePos: UE58VectorCm): Vec3 {
  return {
    x: uePos.Y / METERS_TO_CM,
    y: uePos.Z / METERS_TO_CM,
    z: -uePos.X / METERS_TO_CM,
  };
}

export function toUE58Velocity(velMs: Vec3): UE58VectorCm {
  return {
    X: -velMs.z * METERS_TO_CM,
    Y: velMs.x * METERS_TO_CM,
    Z: velMs.y * METERS_TO_CM,
  };
}

/**
 * Web yaw = 0 faces -Z (North); positive yaw turns left (CCW around +Y).
 * UE 5.8 Yaw = 0 faces +X (North); positive Yaw turns right (CW around +Z when viewed from above).
 * Thus Yaw_ue = -yaw_web (in degrees).
 */
export function toUE58Rotation(yawRad: number, pitchRad: number, rollRad = 0): UE58RotatorDeg {
  return {
    Pitch: Number((pitchRad * RAD_TO_DEG).toFixed(2)),
    Yaw: Number((-yawRad * RAD_TO_DEG).toFixed(2)),
    Roll: Number((rollRad * RAD_TO_DEG).toFixed(2)),
  };
}

export function fromUE58Rotation(rot: UE58RotatorDeg): { yawRad: number; pitchRad: number; rollRad: number } {
  return {
    yawRad: -rot.Yaw * DEG_TO_RAD,
    pitchRad: rot.Pitch * DEG_TO_RAD,
    rollRad: rot.Roll * DEG_TO_RAD,
  };
}

export function toUE58Transform(pos: Vec3, yawRad: number, pitchRad: number, rollRad = 0): UE58Transform {
  return {
    Location_cm: toUE58Position(pos),
    Rotation_deg: toUE58Rotation(yawRad, pitchRad, rollRad),
  };
}

/**
 * Returns the 3x3 linear basis transformation determinant (meters->meters, without unit scale).
 * Must be -1 for an orientation-preserving RH -> LH change of basis.
 */
export function coordinateChangeDeterminant(): number {
  // Basis images of (e_x, e_y, e_z) in UE space:
  // e_x (Right)   -> (0, 1, 0)
  // e_y (Up)      -> (0, 0, 1)
  // e_z (Back)    -> (-1, 0, 0)
  // det([[0, 0, -1], [1, 0, 0], [0, 1, 0]]) = -1
  const m = [
    [0, 0, -1],
    [1, 0, 0],
    [0, 1, 0],
  ];
  return (
    m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) -
    m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) +
    m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0])
  );
}
