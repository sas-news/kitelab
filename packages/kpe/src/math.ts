/**
 * Small, dependency-free vector/quaternion math.
 *
 * World axes are right-handed: +x east, +y up, +z south. Body axes are
 * right-handed: +x forward, +y right, +z down. Quaternions rotate body
 * vectors into world vectors and are stored as {x, y, z, w}.
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export function vec3(x = 0, y = 0, z = 0): Vec3 {
  return { x, y, z };
}

export function quat(x = 0, y = 0, z = 0, w = 1): Quat {
  return { x, y, z, w };
}

export function cloneVec(v: Vec3): Vec3 {
  return vec3(v.x, v.y, v.z);
}

export function cloneQuat(q: Quat): Quat {
  return quat(q.x, q.y, q.z, q.w);
}

export function add(a: Vec3, b: Vec3): Vec3 {
  return vec3(a.x + b.x, a.y + b.y, a.z + b.z);
}

export function sum(...vectors: Vec3[]): Vec3 {
  let result = vec3();
  for (const vector of vectors) result = add(result, vector);
  return result;
}

export function sub(a: Vec3, b: Vec3): Vec3 {
  return vec3(a.x - b.x, a.y - b.y, a.z - b.z);
}

export function neg(v: Vec3): Vec3 {
  return vec3(-v.x, -v.y, -v.z);
}

export function scale(v: Vec3, scalar: number): Vec3 {
  return vec3(v.x * scalar, v.y * scalar, v.z * scalar);
}

export function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function cross(a: Vec3, b: Vec3): Vec3 {
  return vec3(
    a.y * b.z - a.z * b.y,
    a.z * b.x - a.x * b.z,
    a.x * b.y - a.y * b.x,
  );
}

export function lengthSquared(v: Vec3): number {
  return dot(v, v);
}

export function length(v: Vec3): number {
  return Math.sqrt(lengthSquared(v));
}

export function distance(a: Vec3, b: Vec3): number {
  return length(sub(a, b));
}

export function normalize(v: Vec3): Vec3 {
  const magnitude = length(v);
  return magnitude > 1e-12 ? scale(v, 1 / magnitude) : vec3();
}

export function normalizeOr(v: Vec3, fallback: Vec3): Vec3 {
  const magnitude = length(v);
  return magnitude > 1e-12 ? scale(v, 1 / magnitude) : cloneVec(fallback);
}

export function lerpVec(a: Vec3, b: Vec3, t: number): Vec3 {
  return vec3(
    a.x + (b.x - a.x) * t,
    a.y + (b.y - a.y) * t,
    a.z + (b.z - a.z) * t,
  );
}

export function identityQuat(): Quat {
  return quat();
}

export function normalizeQuat(q: Quat): Quat {
  const magnitude = Math.hypot(q.x, q.y, q.z, q.w);
  return magnitude > 1e-12
    ? quat(q.x / magnitude, q.y / magnitude, q.z / magnitude, q.w / magnitude)
    : identityQuat();
}

export function conjugateQuat(q: Quat): Quat {
  return quat(-q.x, -q.y, -q.z, q.w);
}

/** Hamilton product a * b; applying the result applies b, then a. */
export function multiplyQuat(a: Quat, b: Quat): Quat {
  return quat(
    a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  );
}

/** Rotate a vector by a unit quaternion. */
export function rotateVector(q: Quat, v: Vec3): Vec3 {
  const qv = vec3(q.x, q.y, q.z);
  const t = scale(cross(qv, v), 2);
  return add(add(v, scale(t, q.w)), cross(qv, t));
}

/** Rotate a world vector into the body frame using the inverse rotation. */
export function inverseRotateVector(q: Quat, v: Vec3): Vec3 {
  return rotateVector(conjugateQuat(q), v);
}

export function quatFromAxisAngle(axis: Vec3, radians: number): Quat {
  const unit = normalize(axis);
  if (lengthSquared(unit) === 0) return identityQuat();
  const half = radians * 0.5;
  const sine = Math.sin(half);
  return normalizeQuat(quat(unit.x * sine, unit.y * sine, unit.z * sine, Math.cos(half)));
}

/** Integrate constant body-frame angular velocity with the quaternion exponential map. */
export function integrateQuat(q: Quat, angularVelocityBody: Vec3, dt: number): Quat {
  const rate = length(angularVelocityBody);
  if (rate < 1e-12) return normalizeQuat(q);
  const delta = quatFromAxisAngle(angularVelocityBody, rate * dt);
  return normalizeQuat(multiplyQuat(q, delta));
}

export function dotQuat(a: Quat, b: Quat): number {
  return a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
}

export function lerpQuat(a: Quat, b: Quat, t: number): Quat {
  return normalizeQuat(quat(
    a.x + (b.x - a.x) * t,
    a.y + (b.y - a.y) * t,
    a.z + (b.z - a.z) * t,
    a.w + (b.w - a.w) * t,
  ));
}

export function slerpQuat(a: Quat, b: Quat, t: number): Quat {
  const qa = normalizeQuat(a);
  let qb = normalizeQuat(b);
  let cosine = dotQuat(qa, qb);
  if (cosine < 0) {
    qb = negQuat(qb);
    cosine = -cosine;
  }
  if (cosine > 0.9995) return lerpQuat(qa, qb, t);
  const theta = Math.acos(Math.min(1, Math.max(-1, cosine)));
  const sine = Math.sin(theta);
  const aWeight = Math.sin((1 - t) * theta) / sine;
  const bWeight = Math.sin(t * theta) / sine;
  return normalizeQuat(quat(
    qa.x * aWeight + qb.x * bWeight,
    qa.y * aWeight + qb.y * bWeight,
    qa.z * aWeight + qb.z * bWeight,
    qa.w * aWeight + qb.w * bWeight,
  ));
}

function negQuat(q: Quat): Quat {
  return quat(-q.x, -q.y, -q.z, -q.w);
}

/** Construct a body-to-world rotation from world-space images of the body axes. */
export function quatFromBasis(bodyXWorld: Vec3, bodyYWorld: Vec3, bodyZWorld: Vec3): Quat {
  const m00 = bodyXWorld.x;
  const m01 = bodyYWorld.x;
  const m02 = bodyZWorld.x;
  const m10 = bodyXWorld.y;
  const m11 = bodyYWorld.y;
  const m12 = bodyZWorld.y;
  const m20 = bodyXWorld.z;
  const m21 = bodyYWorld.z;
  const m22 = bodyZWorld.z;
  const trace = m00 + m11 + m22;

  if (trace > 0) {
    const s = 2 * Math.sqrt(trace + 1);
    return normalizeQuat(quat((m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4));
  }
  if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    return normalizeQuat(quat(s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s));
  }
  if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    return normalizeQuat(quat((m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s));
  }
  const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
  return normalizeQuat(quat((m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s));
}

export function finiteVec(v: Vec3): boolean {
  return Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
}

export function finiteQuat(q: Quat): boolean {
  return Number.isFinite(q.x) && Number.isFinite(q.y) && Number.isFinite(q.z) && Number.isFinite(q.w);
}
