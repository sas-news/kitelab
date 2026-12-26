/** Wind, line hum and spool clicks, all made from one noise buffer (no assets). */
export class KiteAudio {
  private readonly wind: GainNode
  private readonly hum: GainNode
  private readonly humTone: BiquadFilterNode
  private readonly noise: AudioBuffer
  private readonly bow: { tone: OscillatorNode; gain: GainNode }
  private readonly sources: AudioBufferSourceNode[] = []
  private clicks = 0
  private lastClick = 0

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

  update(windSpeed: number, tension: number, lineLength: number, bow = 0): void {
    const now = this.context.currentTime
    this.wind.gain.setTargetAtTime(Math.min(0.22, 0.0035 * windSpeed * windSpeed), now, 0.25)
    this.hum.gain.setTargetAtTime(Math.min(0.5, tension * 0.012), now, 0.08)
    this.humTone.frequency.setTargetAtTime(260 + 90 * Math.sqrt(Math.max(0, tension)), now, 0.08)
    this.bow.gain.gain.setTargetAtTime(Math.min(0.09, bow * 0.012), now, 0.12)
    this.bow.tone.frequency.setTargetAtTime(70 + 9 * bow + 4 * Math.sin(now * 5), now, 0.1)
    const clicks = Math.floor(lineLength / 0.2)
    if (clicks !== this.clicks && now - this.lastClick > 0.045) {
      this.lastClick = now
      this.click(now)
    }
    this.clicks = clicks
  }

  /** The line parting. */
  snap(): void {
    this.click(this.context.currentTime, 0.9, 900, 0.16)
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
