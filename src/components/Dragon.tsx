import type { KiteDesign } from '@kitelab/kpe'
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import {
  BoxGeometry, BufferAttribute, BufferGeometry, CatmullRomCurve3, CircleGeometry, Color, ConeGeometry, CylinderGeometry, DoubleSide, DynamicDrawUsage, InstancedMesh, Matrix4, type Material, MeshLambertMaterial, type MeshMatcapMaterial,
  Quaternion, RingGeometry, SphereGeometry, TubeGeometry, Vector3,
} from 'three'
import { useDim, useNight } from '../graphics'
import { goldMetal } from '../gold'
import { GOLDEN, ON_GOLD, repaint } from '../kites'
import type { FlightView } from '../rig'
import { createStrand, type Strand, stepStrand } from '../strand'
import { inOne } from './Train'

type Part = { shape: BufferGeometry; color: string }
const GREEN = '#1f9e95', DEEP = '#14606e', GOLD = '#f7b733', RED = '#e0432f', PAPER = '#fdf8ec', INK = '#1d2226'
/** Metres between two discs of the body, for the usual size; how large the first is, and how small the last. */
const EVERY = 0.42, WIDE = 0.27, LAST = 0.5
const inks = (scheme: number) => (color: string) => `#${repaint(parseInt(color.slice(1), 16), scheme === GOLDEN ? ON_GOLD : scheme).toString(16).padStart(6, '0')}`
const cone = (r: number, h: number, sides = 6) => new ConeGeometry(r, h, sides).translate(0, h / 2, 0)

/** The head in the kite's axes, looking the way the line comes from; the sail is its mane. */
export function createHead(scheme: number): BufferGeometry {
  const ink = inks(scheme), parts: Part[] = [], add = (shape: BufferGeometry, color: string) => { parts.push({ shape, color: ink(color) }) }
  const ball = (r: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) => new SphereGeometry(r, 12, 9).scale(sx, sy, sz).translate(x, y, z)
  add(ball(0.2, 0, 0.04, 0.1, 1.05, 0.9, 0.95), GREEN)
  // The upper jaw, with a nose at its end, and the lower one hanging open below a red mouth.
  add(ball(0.15, 0, -0.01, 0.31, 1, 0.62, 1.5), GREEN)
  add(ball(0.075, 0, 0.045, 0.48, 1.25, 0.8, 0.8), GOLD)
  add(new BoxGeometry(0.2, 0.03, 0.34).translate(0, -0.085, 0.3), RED)
  add(new BoxGeometry(0.19, 0.035, 0.32).rotateX(0.38).translate(0, -0.2, 0.25), DEEP)
  add(new BoxGeometry(0.1, 0.018, 0.3).rotateX(0.3).translate(0, -0.158, 0.3), RED)
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i += 1) add(cone(0.018, i === 3 ? 0.075 : 0.045, 5).rotateX(Math.PI).translate(side * 0.088, -0.09, 0.2 + i * 0.075), PAPER)
    add(cone(0.016, 0.05, 5).translate(side * 0.08, -0.215, 0.34), PAPER)
    add(ball(0.055, side * 0.115, 0.125, 0.235), PAPER)
    add(ball(0.03, side * 0.125, 0.13, 0.28), INK)
    add(ball(0.05, side * 0.115, 0.185, 0.22, 1.5, 0.45, 1).rotateZ(side * 0.05), GOLD)
    add(ball(0.022, side * 0.045, 0.075, 0.535), INK)
    // Antlers, whiskers, ears.
    const branch = new CatmullRomCurve3([new Vector3(side * 0.09, 0.18, 0.06), new Vector3(side * 0.17, 0.38, -0.02), new Vector3(side * 0.26, 0.52, -0.16), new Vector3(side * 0.25, 0.66, -0.28)])
    add(new TubeGeometry(branch, 8, 0.021, 6), GOLD)
    add(cone(0.02, 0.17, 5).rotateZ(-side * 0.9).translate(side * 0.17, 0.38, -0.02), GOLD)
    const whisker = new CatmullRomCurve3([new Vector3(side * 0.12, 0.02, 0.44), new Vector3(side * 0.36, 0.1, 0.5), new Vector3(side * 0.56, -0.08, 0.4), new Vector3(side * 0.74, -0.02, 0.22)])
    add(new TubeGeometry(whisker, 12, 0.009, 5), RED)
    add(cone(0.05, 0.2, 4).scale(1, 1, 0.4).rotateZ(-side * 1.15).translate(side * 0.17, 0.12, 0.05), DEEP)
  }
  for (let i = 0; i < 5; i += 1) add(cone(0.022, 0.16 - Math.abs(i - 2) * 0.025, 4).rotateX(Math.PI - 0.3).translate((i - 2) * 0.035, -0.225, 0.28), RED)
  return inOne(parts)
}

/** One disc of the body, facing along it: rings, a rod across it, and a plume at either end that keeps it upright. */
function createDisc(scheme: number): BufferGeometry {
  const ink = inks(scheme), r = WIDE, parts: Part[] = [
    { shape: new CircleGeometry(r * 0.45, 14), color: ink(GOLD) }, { shape: new RingGeometry(r * 0.45, r * 0.84, 18), color: ink(GREEN) }, { shape: new RingGeometry(r * 0.84, r, 18), color: ink(RED) },
    { shape: new CylinderGeometry(0.006, 0.006, r * 3.8, 4).rotateZ(Math.PI / 2), color: '#6b4a2f' },
    // A crest on its back.
    { shape: cone(0.05, 0.15, 4).scale(0.35, 1, 1).translate(0, r * 0.96, 0), color: ink(GOLD) },
  ]
  for (const side of [-1, 1]) parts.push({ shape: cone(0.045, 0.2, 5).scale(1, 1, 0.4).rotateZ(-side * 1.75).translate(side * r * 1.88, 0, 0), color: ink(PAPER) })
  return inOne(parts)
}

const across = new Vector3(), up = new Vector3(), along = new Vector3(), axes = new Matrix4(), turn = new Quaternion(), size = new Vector3()
/** Discs on their strings, wherever the strand has them. */
function createBody(design: KiteDesign) {
  const segment = EVERY * design.size, count = Math.max(2, Math.round(design.tail * design.size / segment))
  const discs = new InstancedMesh(createDisc(design.color), design.color === GOLDEN ? goldMetal() : new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }), count)
  discs.instanceMatrix.setUsage(DynamicDrawUsage); discs.frustumCulled = false
  const cords = new BufferGeometry(), ends = new BufferAttribute(new Float32Array(count * 3 * 6), 3).setUsage(DynamicDrawUsage)
  cords.setAttribute('position', ends)
  return { segment, count, discs, cords, ends, strand: createStrand(count + 1) }
}
type Body = ReturnType<typeof createBody>
/** `side` is the kite's own right, so that the discs do not roll over where the body turns back. */
function lay({ count, discs, ends, strand }: Body, { points }: Strand, scale: number, side: Vector3): void {
  const spots = [[0, WIDE], [-WIDE * 0.9, 0], [WIDE * 0.9, 0]] as const, was = new Matrix4(), spot = new Vector3()
  for (let i = 0; i < count; i += 1) {
    const at = strand.points[i + 1]!, k = (1 - (1 - LAST) * i / count) * scale
    along.subVectors(points[i]!, points[Math.min(count, i + 2)]!).normalize()
    across.copy(side).addScaledVector(along, -side.dot(along)).normalize()
    up.crossVectors(along, across)
    axes.compose(at, turn.setFromRotationMatrix(axes.makeBasis(across, up, along)), size.setScalar(k))
    discs.setMatrixAt(i, axes)
    spots.forEach(([x, y], n) => {
      if (i === 0) spot.copy(points[0]!)
      else spot.set(x, y, 0).applyMatrix4(was)
      ends.setXYZ((i * 3 + n) * 2, spot.x, spot.y, spot.z)
      spot.set(x, y, 0).applyMatrix4(axes)
      ends.setXYZ((i * 3 + n) * 2 + 1, spot.x, spot.y, spot.z)
    })
    was.copy(axes)
  }
  discs.instanceMatrix.needsUpdate = true
  ends.needsUpdate = true
}

function useBody(design: KiteDesign): Body {
  const body = useMemo(() => createBody(design), [design]), lit = useNight() && design.lights, dim = useDim()
  useEffect(() => () => { body.discs.geometry.dispose(); (body.discs.material as Material).dispose(); body.discs.dispose(); body.cords.dispose() }, [body])
  // At night the lamps in its head shine through all of it.
  useEffect(() => {
    const { material } = body.discs
    if (material instanceof MeshLambertMaterial) material.emissive.set(lit ? '#5a3a1c' : '#000000')
    else (material as MeshMatcapMaterial).color.setScalar(lit ? 0.75 : dim)
  }, [body, dim, lit])
  return body
}
function Drawn({ body }: { body: Body }) {
  const dim = useDim()
  return <><primitive object={body.discs} /><lineSegments geometry={body.cords} frustumCulled={false}><lineBasicMaterial color={new Color(dim, dim, dim)} /></lineSegments></>
}

/** 龍の胴: every disc has a little lift of its own, so the whole of it streams out nearly level and waves slowly. */
export function DragonBody({ view, design }: { view: FlightView; design: KiteDesign }) {
  const body = useBody(design), side = useMemo(() => new Vector3(), [])
  useFrame((_, delta) => {
    stepStrand(body.strand, view, [0, -0.05 * design.size, -0.08 * design.size], body.segment, delta, Math.ceil(6 * body.count / 15), 0.3, 1.5, 0.55)
    lay(body, body.strand, design.size, side.set(1, 0, 0).applyQuaternion(view.render.quaternion as never))
  })
  return <Drawn body={body} />
}

/** The same on the board, coiling below the head. */
export function DragonSample({ design }: { design: KiteDesign }) {
  const body = useBody(design), side = useMemo(() => new Vector3(1, 0, 0), [])
  useFrame(({ clock }) => {
    const { points } = body.strand
    points.forEach((p, i) => { const u = i * 0.55, r = Math.min(1, i / 3) * 0.55; p.set(Math.sin(u - clock.elapsedTime) * r, -0.1 - i * Math.min(0.16, 2.1 / body.count), -0.25 + Math.cos(u - clock.elapsedTime) * r * 0.5) })
    lay(body, body.strand, design.size, side)
  })
  return <Drawn body={body} />
}
