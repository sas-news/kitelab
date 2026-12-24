import { describe, expect, it } from 'vitest';
import {
  add,
  cross,
  dot,
  integrateQuat,
  inverseRotateVector,
  length,
  multiplyQuat,
  normalize,
  quatFromAxisAngle,
  quatFromBasis,
  rotateVector,
  scale,
  slerpQuat,
  vec3,
} from '../src/index.js';

describe('Vec3 and Quat math', () => {
  it('implements right-handed vector operations', () => {
    const x = vec3(1, 0, 0);
    const y = vec3(0, 1, 0);
    expect(add(x, y)).toEqual(vec3(1, 1, 0));
    expect(scale(x, 3)).toEqual(vec3(3, 0, 0));
    expect(dot(x, y)).toBe(0);
    expect(cross(x, y)).toEqual(vec3(0, 0, 1));
    expect(length(vec3(2, 3, 6))).toBe(7);
    expect(length(normalize(vec3()))).toBe(0);
  });

  it('rotates body vectors into world and back with unit quaternions', () => {
    const rotation = quatFromAxisAngle(vec3(0, 1, 0), Math.PI / 2);
    const world = rotateVector(rotation, vec3(1, 0, 0));
    expect(world.x).toBeCloseTo(0, 12);
    expect(world.y).toBeCloseTo(0, 12);
    expect(world.z).toBeCloseTo(-1, 12);
    const body = inverseRotateVector(rotation, world);
    expect(body.x).toBeCloseTo(1, 12);
    expect(body.y).toBeCloseTo(0, 12);
    expect(body.z).toBeCloseTo(0, 12);
  });

  it('composes rotations in Hamilton-product order', () => {
    const pitch = quatFromAxisAngle(vec3(0, 1, 0), Math.PI / 2);
    const roll = quatFromAxisAngle(vec3(1, 0, 0), Math.PI / 2);
    const composed = multiplyQuat(pitch, roll);
    const sequential = rotateVector(pitch, rotateVector(roll, vec3(0, 0, 1)));
    const direct = rotateVector(composed, vec3(0, 0, 1));
    expect(direct.x).toBeCloseTo(sequential.x, 12);
    expect(direct.y).toBeCloseTo(sequential.y, 12);
    expect(direct.z).toBeCloseTo(sequential.z, 12);
  });

  it('integrates constant body rate with the exponential map', () => {
    const result = integrateQuat(
      { x: 0, y: 0, z: 0, w: 1 },
      vec3(0, Math.PI / 2, 0),
      1,
    );
    const rotated = rotateVector(result, vec3(1, 0, 0));
    expect(rotated.z).toBeCloseTo(-1, 12);
    expect(Math.hypot(result.x, result.y, result.z, result.w)).toBeCloseTo(1, 12);
  });

  it('constructs a rotation from basis images and takes the short slerp path', () => {
    const fromBasis = quatFromBasis(vec3(0, 0, -1), vec3(0, 1, 0), vec3(1, 0, 0));
    const rotated = rotateVector(fromBasis, vec3(1, 0, 0));
    expect(rotated.z).toBeCloseTo(-1, 12);

    const halfway = slerpQuat(
      { x: 0, y: 0, z: 0, w: 1 },
      quatFromAxisAngle(vec3(1, 0, 0), Math.PI),
      0.5,
    );
    const vector = rotateVector(halfway, vec3(0, 1, 0));
    expect(vector.y).toBeCloseTo(0, 12);
    expect(vector.z).toBeCloseTo(1, 12);
  });
});
