import {
  ConstantWind,
  KiteSimulation,
  ProfileWind,
  createDefaultKiteConfig,
  identityQuat,
  vec3,
  type KiteConfig,
} from '@kitelab/kpe'

export interface SelfTestResult {
  id: string
  title: string
  passed: boolean
  details: string
}

export interface SelfTestReport {
  passed: number
  total: number
  durationMs: number
  results: SelfTestResult[]
  scope: 'numerical smoke tests only; not real-world validation'
}

function isolatedConfig(): KiteConfig {
  const config = createDefaultKiteConfig()
  config.mass = 1
  config.inertia = vec3(1, 1, 1)
  config.area = 0
  config.tailArea = 0
  config.tailDragCoefficient = 0
  config.linearDamping = 0
  config.gravity = 9.81
  config.bridleOffset = vec3()
  config.centerOfPressureOffset = vec3()
  config.tailOffset = vec3()
  config.lineGuideOffset = 0
  config.trimOffset = 0
  config.anchor = vec3()
  config.groundHeight = -100
  config.groundClearance = 0
  config.initialState = {
    position: vec3(0, 10, 0),
    quaternion: identityQuat(),
    velocity: vec3(),
    angularVelocity: vec3(),
  }
  config.tether = {
    segmentCount: 4,
    massPerMeter: 0.01,
    diameter: 0,
    dragCoefficient: 0,
    initialLength: 100,
    minLength: 1,
    maxLength: 200,
    maxReelSpeed: 100,
    compliance: 0,
    groundFriction: 0,
  }
  config.coefficients.angularDamping = vec3()
  config.coefficients.cmAlpha = 0
  config.coefficients.cmPitchDamping = 0
  config.coefficients.cnBeta = 0
  config.coefficients.cnYawDamping = 0
  config.coefficients.clBeta = 0
  config.coefficients.clRollDamping = 0
  return config
}

function close(actual: number, expected: number, tolerance: number, label: string): void {
  if (Math.abs(actual - expected) > tolerance) {
    throw new Error(`${label}: expected ${expected}, got ${actual}`)
  }
}

function truth(condition: boolean, message: string): void {
  if (!condition) throw new Error(message)
}

/** Browser-runnable numerical smoke tests. No real-world accuracy is implied. */
export function runKiteLabSelfTests(): SelfTestReport {
  const started = performance.now()
  const results: SelfTestResult[] = []
  const test = (id: string, title: string, run: () => string): void => {
    try {
      results.push({ id, title, passed: true, details: run() })
    } catch (error) {
      results.push({
        id,
        title,
        passed: false,
        details: error instanceof Error ? error.message : String(error),
      })
    }
  }

  test('gravity', '重力の数値積分', () => {
    const config = isolatedConfig()
    const dt = 0.01
    const simulation = new KiteSimulation({ config, wind: new ConstantWind(), fixedDt: dt, solverSubsteps: 1 })
    for (let i = 0; i < 10; i += 1) simulation.stepFixed()
    const snapshot = simulation.getSnapshot()
    const expectedY = 10 - config.gravity * dt * dt * 10 * 11 / 2
    close(snapshot.velocity.y, -config.gravity * 10 * dt, 1e-9, 'velocity')
    close(snapshot.position.y, expectedY, 1e-9, 'position')
    return `v=${snapshot.velocity.y.toFixed(6)}, y=${snapshot.position.y.toFixed(6)}`
  })

  test('zero-wind', '無風では空力がゼロ', () => {
    const config = isolatedConfig()
    config.gravity = 0
    config.area = 1
    const simulation = new KiteSimulation({ config, wind: new ConstantWind() })
    simulation.stepFixed()
    const snapshot = simulation.getSnapshot()
    close(snapshot.airSpeed, 0, 1e-12, 'air speed')
    close(snapshot.forces.aerodynamic.x, 0, 1e-12, 'aero x')
    close(snapshot.forces.aerodynamic.y, 0, 1e-12, 'aero y')
    close(snapshot.forces.aerodynamic.z, 0, 1e-12, 'aero z')
    return 'airSpeed=0, aerodynamicForce=0'
  })

  test('slack', 'たるんだ糸は圧縮しない', () => {
    const config = isolatedConfig()
    config.gravity = 0
    config.tether.segmentCount = 1
    config.tether.initialLength = 10
    config.initialState.position = vec3(5, 0, 0)
    const simulation = new KiteSimulation({ config, wind: new ConstantWind(), fixedDt: 0.01, solverSubsteps: 1 })
    simulation.stepFixed()
    const snapshot = simulation.getSnapshot()
    close(snapshot.tension, 0, 1e-12, 'tension')
    close(snapshot.position.x, 5, 1e-9, 'position')
    return 'tension=0, no compression'
  })

  test('taut', '張った糸の解析インパルス', () => {
    const config = isolatedConfig()
    config.gravity = 0
    config.mass = 2
    config.tether.segmentCount = 1
    config.tether.initialLength = 10
    config.initialState.position = vec3(10, 0, 0)
    config.initialState.velocity = vec3(3, 0, 0)
    const simulation = new KiteSimulation({
      config,
      wind: new ConstantWind(),
      fixedDt: 0.01,
      solverSubsteps: 1,
      solverIterations: 1,
    })
    simulation.stepFixed()
    const snapshot = simulation.getSnapshot()
    close(snapshot.position.x, 10, 1e-9, 'position')
    close(snapshot.velocity.x, 0, 1e-9, 'velocity')
    close(snapshot.tension, 600, 1e-6, 'tension')
    return 'T=600 N, corrected velocity=0'
  })

  test('wind-shear', '高度による風速変化', () => {
    const wind = new ProfileWind({
      baseSpeed: 10,
      direction: vec3(-1, 0, 0),
      referenceHeight: 10,
      shearExponent: 0.5,
      veerRadiansPerMeter: 0,
      gustAmplitude: 0,
      gustPeriodSeconds: 0,
      turbulenceIntensity: 0,
    })
    const sample = wind.sample(vec3(0, 40, 0), 0)
    close(sample.x, -20, 1e-9, 'wind x')
    return `40 m: ${sample.x.toFixed(3)} m/s`
  })

  test('reel-limits', 'reel速度と糸長の上下限', () => {
    const config = isolatedConfig()
    config.gravity = 0
    config.initialState.position = vec3(0, 1, 0)
    config.tether.initialLength = 10
    config.tether.minLength = 8
    config.tether.maxLength = 12
    config.tether.maxReelSpeed = 2
    const simulation = new KiteSimulation({ config, wind: new ConstantWind(), fixedDt: 0.1 })
    simulation.setInput({ reelSpeed: 99 })
    close(simulation.getSnapshot().input.reelSpeed, 2, 1e-12, 'speed clamp')
    simulation.stepFixed()
    close(simulation.getSnapshot().restLength, 10.2, 1e-9, 'payout')
    simulation.setInput({ reelSpeed: -99 })
    for (let i = 0; i < 20; i += 1) simulation.stepFixed()
    close(simulation.getSnapshot().restLength, 8, 1e-9, 'minimum')
    simulation.setInput({ reelSpeed: 99 })
    for (let i = 0; i < 20; i += 1) simulation.stepFixed()
    close(simulation.getSnapshot().restLength, 12, 1e-9, 'maximum')
    return '2 m/s clamp, length 8–12 m'
  })

  test('determinism', '同じseedで完全再現', () => {
    const options = { wind: new ProfileWind({ turbulenceSeed: 42 }), fixedDt: 1 / 120 }
    const first = new KiteSimulation(options)
    const second = new KiteSimulation(options)
    for (const simulation of [first, second]) {
      for (let i = 0; i < 60; i += 1) {
        simulation.setInput({ reelSpeed: 0.2 * Math.sin(i * 0.1), brake: (i % 20) / 100 })
        simulation.stepFixed()
      }
    }
    truth(JSON.stringify(first.getSnapshot()) === JSON.stringify(second.getSnapshot()), 'snapshots differ')
    first.reset()
    truth(JSON.stringify(first.getSnapshot()) !== JSON.stringify(second.getSnapshot()), 'reset did not change state')
    return '60 steps identical; reset confirmed'
  })

  test('max-frame', '長いframeの追いつきを制限', () => {
    const simulation = new KiteSimulation({
      config: isolatedConfig(),
      wind: new ConstantWind(),
      fixedDt: 1 / 120,
      maxFrameSeconds: 0.1,
    })
    const steps = simulation.advance(5)
    truth(steps === 12, `expected 12 steps, got ${steps}`)
    close(simulation.time, 0.1, 1e-9, 'time')
    return '5 s input -> 12 steps / 0.1 s'
  })

  test('ground', '凧の地面接触', () => {
    const config = isolatedConfig()
    config.groundHeight = 0
    config.groundClearance = 0.1
    config.initialState.position = vec3(0, 0.05, 0)
    const simulation = new KiteSimulation({ config, wind: new ConstantWind(), fixedDt: 0.01, solverSubsteps: 1 })
    for (let i = 0; i < 60; i += 1) simulation.stepFixed()
    const snapshot = simulation.getSnapshot()
    close(snapshot.position.y, 0.1, 1e-9, 'clearance')
    truth(snapshot.velocity.y >= 0, 'downward velocity through ground')
    return 'clearance=0.1 m, no bounce'
  })

  test('default-stability', '既定構成の5秒安定性', () => {
    const simulation = new KiteSimulation({ wind: new ProfileWind({ turbulenceSeed: 1 }) })
    simulation.setInput({ reelSpeed: 0.05, brake: 0.1 })
    for (let i = 0; i < 600; i += 1) simulation.stepFixed()
    const snapshot = simulation.getSnapshot()
    truth(Number.isFinite(snapshot.position.x + snapshot.position.y + snapshot.position.z), 'non-finite position')
    truth(snapshot.position.y > 1, `altitude too low: ${snapshot.position.y}`)
    truth(snapshot.tension >= 0 && Number.isFinite(snapshot.tension), 'invalid tension')
    return `altitude=${snapshot.position.y.toFixed(2)} m, T=${snapshot.tension.toFixed(2)} N`
  })

  return {
    passed: results.filter((result) => result.passed).length,
    total: results.length,
    durationMs: performance.now() - started,
    results,
    scope: 'numerical smoke tests only; not real-world validation',
  }
}
