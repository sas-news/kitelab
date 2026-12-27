import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import {
  Color, CylinderGeometry, InstancedBufferAttribute, DynamicDrawUsage, InstancedMesh, Matrix4, MeshBasicMaterial, Quaternion, Vector3,
} from 'three'
import { ROPE_PIECES } from '@kitelab/kpe'
import { useDim } from '../graphics'
import { LINE_LOOKS } from '../kites'
import type { FlightView } from '../rig'

const UP = new Vector3(0, 1, 0)
const SLACK = new Color('#ffffff')
const TIGHT = new Color('#ff6a2d')
/** The colour of a line without its pattern, redder the nearer it is to snapping. */
export function tint(out: Color, line: number, strain: number, dim: number): Color {
  const { twist, colors } = LINE_LOOKS[line] ?? LINE_LOOKS[1]
  if (twist > 0) out.copy(SLACK)
  else out.set(colors[0])
  return out.lerp(TIGHT, Math.min(1, Math.max(0, (strain - 0.35) / 0.5))).multiplyScalar(dim)
}
const PLAIN = 80
/** More of them where the line is wound together with another: per knot, and at most this many knots. */
const PER_KNOT = 26, KNOTS = 3
const PIECES = PLAIN + PER_KNOT * KNOTS
/** How far the drawn line is to be moved at one spot, metres. */
interface Pin { at: number; x: number; y: number; z: number }
const LOOSE_END: Pin = { at: 0, x: 0, y: 0, z: 0 }, FAR_END: Pin = { at: 1, x: 0, y: 0, z: 0 }
/** Room for the slack behind three hands. */
const SLACK_PIECES = ROPE_PIECES * 3

/** `aRun`: how far along the line this piece starts, and how long it is. */
export const RUN = 'aRun'
/**
 * As thick as it is, so it thins out with distance. What would be finer than a pixel, through
 * whichever lens is drawing, is drawn a pixel wide but fainter instead: it neither breaks up nor
 * looks like a rope from afar, and the thick line stays the plainest to see.
 */
export function createThread(line: number, twisted = false): MeshBasicMaterial {
  const { radius, colors, twist } = LINE_LOOKS[line] ?? LINE_LOOKS[1], material = new MeshBasicMaterial({ transparent: true }), pattern = twisted && twist > 0
  if (!pattern) material.color.set(colors[0]).lerp(new Color(colors[1]), 0.5)
  material.customProgramCacheKey = () => `thread${line}${pattern}`
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
      float away = distance(cameraPosition, (modelMatrix * instanceMatrix * vec4(0.0, position.y, 0.0, 1.0)).xyz);
      float least = away * 0.0009 / projectionMatrix[1][1];
      vFaint = clamp(sqrt(${radius.toFixed(5)} / least), 0.6, 1.0);
      transformed.xz *= max(${radius.toFixed(5)}, least);${pattern ? `
      vRun = ${RUN}.x + (position.y + 0.5) * ${RUN}.y; vRound = atan(position.x, position.z) / 6.2832; vAway = away * 0.0025 / projectionMatrix[1][1];` : ''}`)
    shader.vertexShader = `varying float vFaint;\n${shader.vertexShader}`
    shader.fragmentShader = `varying float vFaint;\n${shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vFaint;')}`
    if (!pattern) return
    shader.vertexShader = `attribute vec2 ${RUN}; varying float vRun; varying float vRound; varying float vAway;\n${shader.vertexShader}`
    const [a, b] = colors.map((c) => { const { r, g, b: blue } = new Color(c); return `vec3(${[r, g, blue].map((v) => v.toFixed(4)).join()})` })
    // Two strands laid round each other; far away, where they would only flicker, longer bands take their place.
    shader.fragmentShader = `varying float vRun; varying float vRound; varying float vAway;\n${shader.fragmentShader.replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
      float pitch = ${(twist / 100).toFixed(3)} * exp2(ceil(max(0.0, log2(vAway * 8.0 / ${(twist / 100).toFixed(3)}))));
      float strand = smoothstep(0.42, 0.58, abs(fract(vRun / pitch + vRound) * 2.0 - 1.0));
      diffuseColor.rgb *= mix(${a}, ${b}, strand);`)}`
  }
  return material
}

const touch = { depth: 0, nx: 0, ny: 0, nz: 0 }
/**
 * The line: a smooth curve through the simulated nodes, cut finely near the
 * hand where it is seen up close, and shivering in the wind. The shiver is
 * drawn only; sag and bow come from the simulation.
 */
export function KiteLine({ view, line }: { view: FlightView; line: number }) {
  const mesh = useMemo(() => {
    const { twist } = LINE_LOOKS[line]!, m = new InstancedMesh(new CylinderGeometry(1, 1, 1, twist > 0 ? 7 : 4, 1, true), createThread(line, true), PIECES + SLACK_PIECES)
    m.geometry.setAttribute(RUN, new InstancedBufferAttribute(new Float32Array((PIECES + SLACK_PIECES) * 2), 2).setUsage(DynamicDrawUsage))
    m.instanceMatrix.setUsage(DynamicDrawUsage)
    m.frustumCulled = false
    return m
  }, [line])
  const temp = useMemo(() => ({
    a: new Vector3(), b: new Vector3(), dir: new Vector3(), mid: new Vector3(), scale: new Vector3(),
    side: new Vector3(), q: new Quaternion(), m: new Matrix4(),
    air: { x: 0, y: 0, z: 0 }, spots: new Float32Array(PIECES), pins: [] as Pin[], away: new Vector3(),
  }), [])
  const dim = useDim()
  useEffect(() => () => { mesh.geometry.dispose(); (mesh.material as MeshBasicMaterial).dispose(); mesh.dispose() }, [mesh])

  useFrame(() => {
    const { a, b, dir, mid, scale, side, q, m, air } = temp
    const n = view.render.nodes, last = n.length / 3 - 1
    // The hand end is drawn at the reel itself, even while the simulated hand catches up.
    const at = (i: number, k: number) => (i <= 0 && !view.cut
      ? view.start.getComponent(k) : n[Math.min(last, Math.max(0, i)) * 3 + k]!)
    view.wind.sample(view.start.x, view.start.y + 2, view.start.z, view.time, air)
    const shiver = 0.018 * Math.min(1.5, Math.hypot(air.x, air.z) / 5) / (1 + view.tension / 25)
    side.set(n[last * 3 + 2]! - view.start.z, 0, view.start.x - n[last * 3]!).normalize()

    // Measured from the reel, so that the pattern runs out with the line.
    const run = mesh.geometry.getAttribute(RUN), behind = view.out - view.flying
    let along = behind - view.out
    a.set(at(0, 0), at(0, 1), at(0, 2))
    // Where to look along the line, 0 to 1. Quadratic: centimetres at the hand, metres near the kite.
    const knots = view.knots.slice(0, KNOTS), { spots, pins, away } = temp
    let count = 0
    for (let i = 0; i < PLAIN; i += 1) spots[count++] = ((i + 1) / PLAIN) ** 2
    const curve = (u: number, out: Vector3) => {
      const j = Math.min(last - 1, Math.floor(u * last)), t = u * last - j
      for (let k = 0; k < 3; k += 1) {
        const p1 = at(j, k), p2 = at(j + 1, k)
        const p0 = j > 0 ? at(j - 1, k) : 2 * p1 - p2, p3 = j < last - 1 ? at(j + 2, k) : 2 * p2 - p1
        out.setComponent(k, p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0))))
      }
      return out
    }
    pins.length = 0
    for (const { ends } of knots) {
      const [low, high] = ends
      for (let i = 0; i < PER_KNOT; i += 1) spots[count++] = low.along + (high.along - low.along) * i / (PER_KNOT - 1)
      for (const end of ends) { curve(end.along, away); pins.push({ at: end.along, x: (end.x - away.x) * end.grip, y: (end.y - away.y) * end.grip, z: (end.z - away.z) * end.grip }) }
    }
    if (knots.length > 0) { spots.subarray(0, count).sort(); pins.sort((p, r) => p.at - r.at) }
    let pinned = 0
    for (let i = 0; i < count; i += 1) {
      const u = spots[i]! * last
      curve(spots[i]!, b)
      const s = u * view.flying / last
      // Pieces longer than the ripple cannot show it; it would turn into a zigzag.
      const span = (spots[i]! - (spots[i - 1] ?? 0)) * view.flying
      const swing = shiver / (1 + (span / 0.35) ** 4) * Math.min(1, s * 0.8, (view.flying - s) * 0.8)
      b.addScaledVector(side, swing * (Math.sin(s * 2.3 - view.time * 23) + Math.sin(s * 0.9 + view.time * 15)))
      b.y = Math.max(0.01, b.y + swing * Math.sin(s * 1.7 + view.time * 19))
      // The smooth curve cuts corners that the line itself lies round.
      if (view.wind.solid?.(b.x, b.y, b.z, touch) && touch.depth < 3) { b.x += touch.nx * (touch.depth + 0.03); b.y += touch.ny * (touch.depth + 0.03); b.z += touch.nz * (touch.depth + 0.03) }
      if (pins.length > 0) {
        // Held at the pins, the line runs straight from one to the next, and so shows the bend there.
        while (pinned < pins.length && pins[pinned]!.at < spots[i]!) pinned += 1
        const from = pins[pinned - 1] ?? LOOSE_END, to = pins[pinned] ?? FAR_END, t = (spots[i]! - from.at) / Math.max(1e-6, to.at - from.at)
        b.x += from.x + (to.x - from.x) * t; b.y += from.y + (to.y - from.y) * t; b.z += from.z + (to.z - from.z) * t
        for (const { ends: [low, high], coils, side, u: across, v: over } of knots) {
          const part = (spots[i]! - low.along) / Math.max(1e-6, high.along - low.along)
          if (part <= 0 || part >= 1) continue
          // Round each other, a little wider with distance or it could not be seen.
          const wide = (0.006 + 0.0011 * b.distanceTo(view.start)) * Math.min(1, part * 6, (1 - part) * 6) * low.grip * side, angle = part * coils * Math.PI * 2
          b.addScaledVector(across, Math.cos(angle) * wide).addScaledVector(over, Math.sin(angle) * wide)
        }
      }
      dir.subVectors(b, a)
      const length = Math.max(1e-6, dir.length())
      mid.addVectors(a, b).multiplyScalar(0.5)
      q.setFromUnitVectors(UP, dir.multiplyScalar(1 / length))
      m.compose(mid, q, scale.set(1, length, 1))
      mesh.setMatrixAt(i, m)
      run.setXY(i, along, length)
      along += length
      a.copy(b)
    }
    let used = count
    along = -view.out
    const piece = (x: number, y: number, z: number) => {
      b.set(x, Math.max(0.01, y), z)
      dir.subVectors(b, a)
      const length = Math.max(1e-6, dir.length())
      mid.addVectors(a, b).multiplyScalar(0.5)
      q.setFromUnitVectors(UP, dir.multiplyScalar(1 / length))
      if (used < PIECES + SLACK_PIECES) { mesh.setMatrixAt(used, m.compose(mid, q, scale.set(1, length, 1))); run.setXY(used, along, length) }
      along += length
      used += 1
      a.copy(b)
    }
    if (view.slackLines) {
      for (const rope of view.slackLines) {
        a.fromArray(rope)
        for (let k = 3; k < rope.length; k += 3) piece(rope[k]!, rope[k + 1]!, rope[k + 2]!)
      }
    } else if (behind > 0.001) {
      // Another player's: only its ends and length are known, so hang it between them.
      const span = view.tip.distanceTo(view.start), sag = Math.min(4, Math.sqrt(0.375 * span * Math.max(0, behind - span)))
      a.copy(view.tip)
      for (let k = 1; k <= 24; k += 1) {
        const t = k / 24
        b.lerpVectors(view.tip, view.start, t)
        piece(b.x, b.y - 4 * sag * t * (1 - t), b.z)
      }
    }
    mesh.count = Math.min(used, PIECES + SLACK_PIECES)
    mesh.instanceMatrix.needsUpdate = true
    run.needsUpdate = true
    tint((mesh.material as MeshBasicMaterial).color, line, view.strain, dim)
  })

  return <primitive object={mesh} />
}
