import { KiteSimulation } from './simulation.js';
import { ProfileWind } from './wind.js';

/** Deterministic smoke benchmark; not a real-world physics or device validation. */
const fixedSteps = Math.max(1, Math.floor(Number(process.env.KPE_BENCHMARK_STEPS ?? 1200)));
const simulation = new KiteSimulation({
  wind: new ProfileWind({ turbulenceSeed: 1 }),
});
simulation.setInput({ reelSpeed: 0.05, brake: 0.1, lineGuide: 0, trim: 0 });
let minAltitudeAfterFiveSeconds = Number.POSITIVE_INFINITY;
let maxTensionAfterFiveSeconds = 0;
let maxAngularSpeedAfterFiveSeconds = 0;
const start = performance.now();
for (let i = 0; i < fixedSteps; i += 1) {
  simulation.stepFixed();
  // Sample diagnostics four times per simulated second without timing deep clones
  // of the complete snapshot on every physics step.
  if ((i + 1) % 30 === 0) {
    const sample = simulation.getSnapshot();
    if (sample.time >= 5) {
      minAltitudeAfterFiveSeconds = Math.min(minAltitudeAfterFiveSeconds, sample.position.y);
      maxTensionAfterFiveSeconds = Math.max(maxTensionAfterFiveSeconds, sample.tension);
      maxAngularSpeedAfterFiveSeconds = Math.max(
        maxAngularSpeedAfterFiveSeconds,
        Math.hypot(
          sample.angularVelocity.x,
          sample.angularVelocity.y,
          sample.angularVelocity.z,
        ),
      );
    }
  }
}
const elapsedMs = performance.now() - start;
const snapshot = simulation.getSnapshot();
console.log(JSON.stringify({
  fixedSteps,
  diagnosticSampleSteps: 30,
  simulatedSeconds: snapshot.time,
  elapsedMs,
  stepsPerSecond: fixedSteps * 1000 / elapsedMs,
  realtimeFactor: snapshot.time * 1000 / elapsedMs,
  minAltitudeAfterFiveSeconds,
  maxTensionAfterFiveSeconds,
  maxAngularSpeedAfterFiveSeconds,
  position: snapshot.position,
  tension: snapshot.tension,
}));
