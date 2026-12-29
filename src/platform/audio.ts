/** What is to be heard of one reel. `out`: line off it, metres; `strain`: 1 is where the line parts; `jolt`: of a tug, 0 to 1; `bow`: the hummer at the kite; `left`: in that hand, and a little lower, to tell two apart. */
export interface ReelVoice { tag: number; tension: number; out: number; strain: number; jolt: number; bow: number; left: boolean }
/** Metres of line to a click of the ratchet. */
const CLICK = 0.2

/**
 * The wind to be heard with a kite so far off in air that rushes at it: in the lee of a wall it is
 * still round the ears, but the kite above is not silent.
 */
export const windHeard = (round: number, rush: number, away: number): number => Math.max(round, rush * Math.sqrt(0.5 / (1 + away / 100)))

/** Wind, line hum and spool clicks, all made from one noise buffer (no assets). */
export class KiteAudio {
  private readonly wind: GainNode
  private readonly hum: GainNode
  private readonly humTone: BiquadFilterNode
  private readonly noise: AudioBuffer
  private readonly bow: { tone: OscillatorNode; gain: GainNode }
  private readonly sources: AudioBufferSourceNode[] = []
  private readonly reels = new Map<number, { clicks: number; clicked: number; creaks: number; thumps: number }>()

  constructor(private readonly context: AudioContext, private readonly output: AudioNode) {
    this.noise = context.createBuffer(1, context.sampleRate * 3, context.sampleRate)
    const data = this.noise.getChannelData(0)
    let seed = 1
    for (let i = 0; i < data.length; i += 1) {
      seed = (Math.imul(seed, 48271) >>> 0) % 0x7fffffff
      data[i] = (seed / 0x7fffffff) * 2 - 1
    }
    this.wind = this.voice('lowpass', 420, 0.4).gain
    const hum = this.voice('bandpass', 500, 14)
    this.hum = hum.gain
    this.humTone = hum.filter
    // The band of an うなり: a rough low buzz.
    const tone = context.createOscillator(), soft = context.createBiquadFilter(), gain = context.createGain()
    tone.type = 'sawtooth'
    tone.frequency.value = 90
    soft.type = 'lowpass'
    soft.frequency.value = 700
    gain.gain.value = 0
    tone.connect(soft).connect(gain).connect(output)
    tone.start()
    this.bow = { tone, gain }
  }

  /** `air`: how hard the air blows round the ears and rushes at the kite, m/s. Every reel at work has a voice of its own. */
  update(air: number, reels: readonly ReelVoice[]): void {
    const now = this.context.currentTime
    let tension = 0, bow = 0
    for (const reel of reels) {
      const { strain, jolt } = reel, t = this.reels.get(reel.tag) ?? { clicks: Math.floor(reel.out / CLICK), clicked: 0, creaks: 0, thumps: 0 }
      this.reels.set(reel.tag, t)
      tension = Math.hypot(tension, reel.tension)
      bow = Math.max(bow, reel.bow)
      // The line creaks before it parts, and a tug thumps in the reel.
      if (strain > 0.5 && now > t.creaks) { t.creaks = now + 0.09 + Math.random() * 0.5 * (1.15 - Math.min(1, strain)); this.click(now, 0.12 + 0.4 * Math.min(1, strain), 240 + Math.random() * 260, 0.09) }
      if (jolt > 0.35 && now > t.thumps) { t.thumps = now + 0.35; this.click(now, 0.7 * Math.min(1, jolt), 110, 0.16) }
      const clicks = Math.floor(reel.out / CLICK)
      if (clicks !== t.clicks && now - t.clicked > 0.045) { t.clicked = now; this.click(now, 0.25, reel.left ? 2250 : 2600) }
      t.clicks = clicks
    }
    for (const tag of this.reels.keys()) if (!reels.some((r) => r.tag === tag)) this.reels.delete(tag)
    this.wind.gain.setTargetAtTime(Math.min(0.22, 0.0035 * air * air), now, 0.5)
    this.hum.gain.setTargetAtTime(Math.min(0.5, tension * 0.012), now, 0.08)
    this.humTone.frequency.setTargetAtTime(260 + 90 * Math.sqrt(Math.max(0, tension)), now, 0.08)
    this.bow.gain.gain.setTargetAtTime(Math.min(0.09, bow * 0.012), now, 0.12)
    this.bow.tone.frequency.setTargetAtTime(70 + 9 * bow + 4 * Math.sin(now * 5), now, 0.1)
  }

  /** The line parting. */
  snap(): void {
    this.click(this.context.currentTime, 0.9, 900, 0.16)
  }

  /** Something has been done for the first time: four notes up, as on a small set of bells. */
  cheer(): void {
    const start = this.context.currentTime + 0.02
    ;[523.25, 659.25, 783.99, 1046.5].forEach((pitch, i) => {
      for (const [times, level] of [[1, 0.2], [2.76, 0.05]] as const) {
        const tone = this.context.createOscillator(), gain = this.context.createGain(), at = start + i * 0.11, long = i === 3 ? 1.3 : 0.5
        tone.frequency.value = pitch * times
        gain.gain.setValueAtTime(0.0001, at)
        gain.gain.exponentialRampToValueAtTime(level, at + 0.012)
        gain.gain.exponentialRampToValueAtTime(0.0001, at + long / times)
        tone.connect(gain).connect(this.output)
        tone.onended = () => gain.disconnect()
        tone.start(at); tone.stop(at + long)
      }
    })
  }

  /** A camera's mirror: up and down again. */
  shutter(): void {
    const now = this.context.currentTime
    this.click(now, 0.5, 3200, 0.02)
    this.click(now + 0.07, 0.35, 1900, 0.03)
  }

  dispose(): void {
    for (const source of this.sources) { source.stop(); source.disconnect() }
    this.bow.tone.stop()
    this.bow.gain.disconnect()
    this.wind.disconnect()
    this.hum.disconnect()
  }

  private click(now: number, level = 0.25, pitch = 2600, length = 0.03): void {
    const source = this.context.createBufferSource()
    source.buffer = this.noise
    const filter = this.context.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.value = pitch
    filter.Q.value = 2
    const gain = this.context.createGain()
    gain.gain.setValueAtTime(level, now)
    gain.gain.exponentialRampToValueAtTime(0.001, now + length)
    source.connect(filter).connect(gain).connect(this.output)
    source.onended = () => gain.disconnect()
    source.start(now, (now * 7) % 2, length + 0.01)
  }

  private voice(type: BiquadFilterType, frequency: number, q: number) {
    const source = this.context.createBufferSource()
    source.buffer = this.noise
    source.loop = true
    const filter = this.context.createBiquadFilter()
    filter.type = type
    filter.frequency.value = frequency
    filter.Q.value = q
    const gain = this.context.createGain()
    gain.gain.value = 0
    source.connect(filter).connect(gain).connect(this.output)
    source.start()
    this.sources.push(source)
    return { gain, filter }
  }
}
