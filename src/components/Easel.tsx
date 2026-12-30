import { useFrame, useThree } from '@react-three/fiber'
import { Interactable, useInstanceEvent } from '@xrift/world-components'
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { type Group, Matrix4, type Mesh, type Object3D, type PerspectiveCamera, Plane, type Ray, Raycaster, Vector3 } from 'three'
import { type Art, artOf, BLANK, CELLS, copyOf, createArtTexture, fill, flood, INKS, isArt, keepArt, markOfArt, nameOfShape, onSail, stroke } from '../art'
import { COLORS } from '../constants'
import { type Keeper, SLOTS } from '../deeds'
import { EASEL } from '../lobby'
import { KITES } from '@kitelab/kpe'
import { aimRay } from '../platform/crosshair'
import { detectFlatDevice } from '../platform/device'
import type { Side } from '../platform/hands'
import { freeMouse } from '../platform/mouse'
import { pointers } from '../platform/pointer'
import { forEyesOnly } from '../platform/view'
import { announce, dress, type Rig } from '../rig'
import { Frame, Words } from './Frame'
import { BoardButton } from './SignBoard'
import { Surface } from './Surface'

const GREY = '#59656d', GREEN = '#4d7f52', PURPLE = '#8a3b7a', SIDES = ['left', 'right'] as const
/** The largest a sail is drawn, and its middle. */
const TALL = 1.12, WIDE = 1.12, MIDDLE = [-0.52, 1.42] as const, REACH = 3.8, BACK = 30
type Hold = Side | 'crosshair' | 'finger' | 'mouse'
/** The board, and how far one may walk off while painting by the mouse, metres. */
const BOARD = { width: 2.3, from: 0.62, to: 2.2 } as const, STROLL = 0.8
/** So far before the eyes it is held then, metres, and fills this much of the picture. */
const AWAY = 0.6, FILL = 0.96
type Cell = readonly [number, number]

/** お絵かき台: paint the sail of the kite one has, cell by cell, and it is on the kite at a press. */
export function Easel({ rig, keeper }: { rig: Rig; keeper: Keeper }) {
  const { gl, camera: eye } = useThree(), { shape, color } = rig.chosen.design
  const [slot, setSlot] = useState(0), [ink, setInk] = useState(3), [brush, setBrush] = useState(1), [mirror, setMirror] = useState(true), [filling, setFilling] = useState(false)
  const [art, setArt] = useState<Art>(() => keeper.save.arts[0] ?? copyOf(shape, color))
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  const s = useRef({ art, before: [] as Art[], touched: false, look: { ink, brush, mirror, filling } }).current
  s.look = { ink, brush, mirror, filling }
  const show = useCallback((next: Art) => { s.art = next; setArt(next) }, [s])

  // What was kept arrives after the board has been set up; until something is painted it follows, as it does the kite that is chosen.
  const kept = keeper.save.arts[slot] ?? null
  useEffect(() => { if (!s.touched) show(kept ?? copyOf(shape, color)) }, [kept, slot, shape, color, s, show])
  const keep = useCallback(() => { keeper.change({ arts: keeper.save.arts.map((a, i) => (i === slot ? s.art : a)) }) }, [keeper, s, slot])
  const remember = useCallback(() => { s.before.push(s.art); if (s.before.length > BACK) s.before.shift(); s.touched = true }, [s])

  const half = Math.max(...KITES[shape].wings.map((w) => w.x[1])), high = KITES[shape].noseY - KITES[shape].tailY
  const scale = Math.min(WIDE / (2 * half), TALL / high), width = half * 2 * scale, height = high * scale
  const inside = useMemo(() => Array.from({ length: CELLS * CELLS }, (_, i) => onSail(shape, i % CELLS, Math.floor(i / CELLS))), [shape])
  const texture = useMemo(() => createArtTexture(BLANK), [])
  useEffect(() => () => texture.dispose(), [texture])
  useEffect(() => {
    const data = texture.image.data as Uint8Array
    fill(data, art)
    // Faint where there is no cloth, with a weave of its own.
    inside.forEach((on, i) => { if (!on) for (let k = 0; k < 3; k += 1) data[i * 4 + k] = ((i + Math.floor(i / CELLS)) % 2 ? 222 : 212) + (data[i * 4 + k]! - 217) * 0.1 })
    texture.needsUpdate = true
  }, [art, inside, texture])

  const face = useRef<Group>(null)
  const t = useMemo(() => ({ caster: new Raycaster(), plane: new Plane(), hit: new Vector3(), normal: new Vector3(), hold: null as Hold | null, last: null as Cell | null, pressed: null as { hold: Hold; at: Cell } | null, asked: false, presses: pointers.count, from: new Vector3(), pose: new Matrix4(), start: null as Cell | null, finger: -1, down: { left: true, right: true } }), [])
  useEffect(() => pointers.watch(), [])
  // With a mouse one paints by the mouse: at a click on the picture the board comes up square before the eyes, for this player only, and the view stands still until it is put back.
  const [mousing, setMousing] = useState(false), tip = useRef<Group>(null), square = useRef<Mesh>(null)
  const stage = useRef<Group>(null)
  const lend = useCallback((at: Cell | null) => {
    if ((at !== null) === freeMouse.on) return
    if (at) { freeMouse.start(); t.from.copy(rig.eye) } else { freeMouse.stop(); stage.current?.matrix.identity(); if (stage.current) stage.current.matrixWorldNeedsUpdate = true }
    t.start = at
    setMousing(at !== null)
  }, [rig, t])
  useEffect(() => (mousing ? forEyesOnly(stage.current) : undefined), [mousing])
  /** The whole of it square before the eyes, as large as there is room. */
  const bring = useCallback((camera: PerspectiveCamera) => {
    const node = stage.current, board = node?.children[0]
    if (!node?.parent || !board) return
    const tall = 2 * AWAY * Math.tan(camera.getEffectiveFOV() * Math.PI / 360) * FILL, high = BOARD.to - BOARD.from
    const k = Math.min(tall / high, tall * camera.aspect / BOARD.width)
    board.updateMatrix()
    camera.updateWorldMatrix(true, false)
    t.pose.makeTranslation(0, -(BOARD.from + BOARD.to) / 2 * k, -AWAY).scale(t.hit.setScalar(k))
    node.matrix.copy(node.parent.matrixWorld).invert().multiply(camera.matrixWorld).multiply(t.pose).multiply(t.pose.copy(board.matrix).invert())
    node.matrixWorldNeedsUpdate = true
    node.updateWorldMatrix(false, true)
  }, [t])
  useEffect(() => () => freeMouse.stop(), [])
  /** Which cell this ray meets; once a stroke has begun it goes along the edge when it strays. */
  const meet = useCallback((ray: Ray, held: boolean): Cell | null => {
    const node = face.current
    if (!node) return null
    node.updateWorldMatrix(true, false)
    t.normal.set(0, 0, 1).transformDirection(node.matrixWorld)
    t.plane.setFromNormalAndCoplanarPoint(t.normal, node.getWorldPosition(t.hit))
    if (ray.direction.dot(t.normal) > -0.05 || !ray.intersectPlane(t.plane, t.hit)) return null
    const far = ray.origin.distanceTo(t.hit)
    node.worldToLocal(t.hit)
    const x = Math.floor((t.hit.x / width + 0.5) * CELLS), y = Math.floor((t.hit.y / height + 0.5) * CELLS)
    if (!held && (far > REACH || x < 0 || y < 0 || x >= CELLS || y >= CELLS)) return null
    return [Math.max(-4, Math.min(CELLS + 3, x)), Math.max(-4, Math.min(CELLS + 3, y))]
  }, [height, t, width])
  const press = useCallback(() => {
    t.asked = true
    t.pressed = null
    if (rig.inVR || freeMouse.on) return
    const at = meet(aimRay(eye as PerspectiveCamera, t.caster.ray), false)
    if (at && pointers.locked && document.pointerLockElement) { lend(at); return }
    if (at) { t.pressed = { hold: 'crosshair', at }; return }
    if (pointers.id === null) return
    pointers.cast(t.caster, eye, gl.domElement)
    const touched = meet(t.caster.ray, false)
    if (touched) t.pressed = { hold: 'finger', at: touched }
  }, [eye, gl, lend, meet, rig, t])

  useFrame(({ camera }) => {
    const paint = (from: Cell, to: Cell) => { const { look } = s; show(stroke(s.art, from, to, look.ink, look.brush, look.mirror)); t.last = to }
    const begin = (hold: Hold, at: Cell) => {
      remember()
      if (s.look.filling) { show(flood(s.art, at, s.look.ink, s.look.mirror)); keep(); return }
      t.hold = hold; paint(at, at)
    }
    if (rig.inVR) {
      for (const side of SIDES) {
        const hand = rig.hands[side], was = t.down[side]
        t.down[side] = hand.trigger > (was ? 0.3 : 0.55)
        const free = hand.tracked && !rig.flights.some((f) => f.held && f.hand === side) && !rig.inHand.some((h) => h.hand === side)
        if (!free || t.hold !== null || !t.down[side] || was) continue
        const at = meet(hand.ray, false)
        if (at) begin(side, at)
      }
    } else if (freeMouse.on) {
      const down = pointers.count !== t.presses && t.start === null
      bring(camera as PerspectiveCamera)
      if (t.start && face.current) {
        // The mouse goes on from the place that was pressed.
        const [x, y] = t.start, { x: right, y: up } = face.current.localToWorld(t.hit.set(((x + 0.5) / CELLS - 0.5) * width, ((y + 0.5) / CELLS - 0.5) * height, 0)).project(camera)
        freeMouse.at.set(right, up)
        t.start = null
      }
      freeMouse.cast(t.caster, camera)
      const at = meet(t.caster.ray, t.hold !== null), node = face.current
      if (node) {
        // Where it is on the board, from the middle of its foot.
        const x = t.hit.x + MIDDLE[0], y = t.hit.y + MIDDLE[1]
        const off = Math.abs(x) > BOARD.width / 2 || y < BOARD.from || y > BOARD.to
        tip.current?.position.set(t.hit.x, t.hit.y, 0.05)
        if (square.current) { square.current.visible = at !== null; if (at) { const mid = s.look.brush === 2 ? 1 : 0.5; square.current.position.set(((at[0] + mid) / CELLS - 0.5) * width, ((at[1] + mid) / CELLS - 0.5) * height, 0.01) } }
        if (t.hold === null && ((down && off) || document.pointerLockElement === null || rig.eye.distanceTo(t.from) > STROLL)) lend(null)
        else if (t.hold === null && down) {
          if (at) { t.finger = pointers.id ?? -1; begin('mouse', at) }
          else if (node.parent) {
            let hit: Object3D | null = t.caster.intersectObject(node.parent, true).find(({ object }) => { let o: Object3D | null = object; while (o && typeof o.userData.id !== 'string') o = o.parent; return o !== null })?.object ?? null
            while (hit && typeof hit.userData.id !== 'string') hit = hit.parent
            if (hit) act(hit.userData.id as string)
          }
        }
      }
    } else if (!t.pressed && t.hold === null && pointers.count !== t.presses && pointers.locked && pointers.id !== null && !rig.held && !rig.tool && !rig.carrying) {
      // The platform tells of a click only once it is over.
      const at = meet(aimRay(camera as PerspectiveCamera, t.caster.ray), false)
      if (at) lend(at)
    } else if (t.hold === null && t.pressed) { t.finger = pointers.id ?? -1; begin(t.pressed.hold, t.pressed.at) }
    t.asked = false
    t.pressed = null
    t.presses = pointers.count
    if (t.hold === null) return
    const { hold } = t, side = hold === 'left' || hold === 'right' ? hold : null
    if (side ? !rig.inVR || !rig.hands[side].tracked || !t.down[side] : rig.inVR || pointers.id === null || pointers.id !== t.finger) { t.hold = null; keep(); return }
    if (hold === 'finger') pointers.cast(t.caster, camera, gl.domElement)
    if (hold === 'mouse') freeMouse.cast(t.caster, camera)
    const at = meet(side ? rig.hands[side].ray : hold === 'finger' || hold === 'mouse' ? t.caster.ray : aimRay(camera as PerspectiveCamera, t.caster.ray), true)
    if (at && t.last && (at[0] !== t.last[0] || at[1] !== t.last[1])) paint(t.last, at)
  })

  // Pictures go to the others only when somebody asks for one, and just once.
  const seen = useRef({ asked: new Map<number, number>(), sent: new Map<number, number>(), since: 0 }).current
  const send = useInstanceEvent<string>('kitelab-paint', ({ payload }) => {
    if (isArt(payload) && seen.asked.has(markOfArt(payload))) { keepArt(payload); rig.refresh() }
  })
  const ask = useInstanceEvent<number>('kitelab-paint-ask', ({ payload }) => {
    const now = performance.now() / 1000, wanted = typeof payload === 'number' ? artOf(payload) : undefined
    if (!wanted || !rig.flights.some((f) => f.design.paint === payload) || now - (seen.sent.get(payload) ?? -9) < 2) return
    seen.sent.set(payload, now)
    send(wanted)
  })
  useFrame((_, delta) => {
    if ((seen.since += delta) < 0.7) return
    seen.since = 0
    const now = performance.now() / 1000
    for (const { design: { paint } } of rig.peers.values()) {
      if (paint === 0 || artOf(paint) !== undefined || now - (seen.asked.get(paint) ?? -9) < 5) continue
      seen.asked.set(paint, now)
      ask(paint)
    }
  })

  const act = useCallback((name: string) => {
    const id = name.replace('kitelab-paint-', '')
    if (id === 'close') lend(null)
    else if (id.startsWith('ink')) setInk(Number(id.slice(3)))
    else if (id.startsWith('slot')) { const n = Number(id.slice(4)); if (s.touched) keep(); s.touched = false; s.before.length = 0; setSlot(n) }
    else if (id === 'brush') setBrush((b) => (b % 3) + 1)
    else if (id === 'mirror') setMirror((m) => !m)
    else if (id === 'fill') setFilling((f) => !f)
    else if (id === 'undo') { const last = s.before.pop(); if (last) { show(last); keep() } }
    else if (id === 'blank') { remember(); show(BLANK); keep() }
    else if (id === 'copy') { remember(); show(copyOf(rig.chosen.design.shape, rig.chosen.design.color)); keep() }
    else if (id === 'apply') {
      const mark = keepArt(s.art)
      keep(); s.touched = true
      rig.painted.add(mark)
      dress(rig.chosen, { paint: mark })
      announce(rig, '絵を凧にはりました', 4)
      rig.refresh(); redraw()
    }
  }, [keep, lend, remember, rig, s, show])
  const tool = (id: string, label: string, hint: string, tint: string, at: [number, number], size: [number, number] = [0.4, 0.115]) => <BoardButton key={id} id={`kitelab-paint-${id}`} label={label} hint={hint} color={tint} at={at} size={size} onPress={act} />
  const byMouse = !rig.inVR && detectFlatDevice() === 'desktop'
  const on = rig.chosen.design.paint !== 0 && rig.chosen.design.paint === markOfArt(art)
  return (
    <group ref={stage} matrixAutoUpdate={false}><Frame stand={EASEL} {...BOARD}>
      <Words size={0.09} at={[MIDDLE[0], 2.1]} color={COLORS.red}>凧に絵をかく</Words>
      <group ref={face} position={[MIDDLE[0], MIDDLE[1], 0.03]}>
        <Interactable id="kitelab-paint-canvas" onInteract={press} interactionText={byMouse ? 'マウスで描く' : filling ? 'ぬりつぶす' : '押したまま動かして描く'}>
          <mesh scale={[width, height, 1]}><planeGeometry /><meshBasicMaterial map={texture} toneMapped={false} /></mesh>
        </Interactable>
        <mesh position={[0, 0, -0.012]} scale={[width + 0.03, height + 0.03, 1]}><planeGeometry /><meshBasicMaterial color="#8a8f94" /></mesh>
        {mousing && <>
          <mesh ref={square} scale={[width / CELLS * brush, height / CELLS * brush, 1]} visible={false} renderOrder={9}><planeGeometry /><meshBasicMaterial color={INKS[ink]} transparent opacity={0.8} toneMapped={false} /></mesh>
          <group ref={tip}>
            <mesh renderOrder={10}><circleGeometry args={[0.014, 20]} /><meshBasicMaterial color="#ffffff" depthTest={false} transparent toneMapped={false} /></mesh>
            <mesh renderOrder={11}><circleGeometry args={[0.009, 20]} /><meshBasicMaterial color={COLORS.red} depthTest={false} transparent toneMapped={false} /></mesh>
          </group>
        </>}
      </group>
      <Words size={0.04} at={[MIDDLE[0], 0.8]} color={GREY}>{`${nameOfShape(shape)}（どの形にもはれます）`}</Words>
      <Words size={0.036} at={[MIDDLE[0], 0.72]} color={mousing ? COLORS.red : GREY}>{mousing ? '板の外を押しても、とじます' : byMouse ? '絵を押すと、大きく出てマウスで描けます' : '押したまま動かすと、線になります'}</Words>

      {INKS.map((c, i) => {
        const at = [0.27 + (i % 4) * 0.135, 2.02 - Math.floor(i / 4) * 0.135] as const
        return (
          <group key={c} position={[at[0], at[1], 0.02]}>
            {ink === i && <mesh position={[0, 0, -0.012]}><planeGeometry args={[0.135, 0.135]} /><meshBasicMaterial color={COLORS.red} toneMapped={false} /></mesh>}
            <Interactable id={`kitelab-paint-ink${i}`} onInteract={act} interactionText="この色で描く"><mesh><boxGeometry args={[0.112, 0.112, 0.02]} /><meshBasicMaterial color={c} toneMapped={false} /></mesh></Interactable>
          </group>
        )
      })}
      <mesh position={[0.945, 1.89, 0.004]}><boxGeometry args={[0.26, 0.26, 0.012]} /><Surface color="#ebe3cd" kind="paper" glow={0.3} /></mesh>
      <mesh position={[0.945, 1.89, 0.02]}><planeGeometry args={[0.06 * brush, 0.06 * brush]} /><meshBasicMaterial color={INKS[ink]} toneMapped={false} /></mesh>
      {tool('brush', `太さ ${brush}`, '筆の太さを変える', COLORS.navy, [0.945, 1.675], [0.27, 0.115])}
      {tool('mirror', mirror ? '左右対称' : '片側だけ', '左右いっしょに描くか', mirror ? GREEN : GREY, [0.42, 1.44], [0.44, 0.115])}
      {tool('fill', filling ? 'ぬりつぶし' : '筆', '筆とぬりつぶしを切りかえる', filling ? PURPLE : COLORS.navy, [0.88, 1.44], [0.42, 0.115])}
      {tool('undo', '戻す', 'ひとつ前にもどす', GREY, [0.29, 1.305], [0.27, 0.115])}
      {tool('copy', '元の柄', '凧のもとの柄から始める', GREY, [0.58, 1.305], [0.27, 0.115])}
      {tool('blank', '白紙', 'まっ白にする', GREY, [0.87, 1.305], [0.27, 0.115])}
      <Words size={0.042} at={[0.17, 1.17]} color={GREY} left>絵は3枚まで残せます</Words>
      {Array.from({ length: SLOTS }, (_, i) => tool(`slot${i}`, `${i + 1}枚め`, `${i + 1}枚めの絵`, slot === i ? GREEN : GREY, [0.29 + i * 0.29, 1.07], [0.27, 0.115]))}
      {tool('apply', on ? 'はってあります' : 'この絵を凧にはる', 'いまの凧にはる', on ? GREEN : COLORS.red, [0.58, 0.86], [0.85, 0.18])}
      {mousing && tool('close', 'とじる', '絵をかくのをおえる', GREY, [0.58, 0.695], [0.85, 0.1])}
    </Frame></group>
  )
}
