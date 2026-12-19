// Microphone-side automatic gain control.
//
// The structure follows WebRTC AGC2: a bounded adaptive digital gain driven by
// a short-time level, a minimum-statistics noise floor that only noise-like
// windows may update, and a per-sample output limiter. It never looks at future
// samples, so it adds no buffering or scheduling delay.
//
// After speech ends, positive gain releases toward unity so room tone is not
// left amplified. Digital silence cannot pull the noise floor to -inf.

const TARGET_DBFS = -20;
const MAX_BOOST_DB = 30;
const MAX_CUT_DB = 12;
const PEAK_CEILING_DBFS = -3;
const PEAK_CEILING = Math.pow(10, PEAK_CEILING_DBFS / 20);
const NOISE_CAP_DBFS = -50;
const NOISE_INITIAL_DBFS = -84;
const MIN_NOISE_FLOOR_DBFS = NOISE_INITIAL_DBFS;
const CONTROL_SECONDS = 0.01;
const NOISE_PERIOD_SECONDS = 5;
const SPEECH_MARGIN_DB = 6;
const SPEECH_WINDOWS = 3;
const HANGOVER_WINDOWS = 30; // ~320 ms at 48 kHz / 512-sample control
const BOOST_DB_PER_SECOND = 12;
const CUT_DB_PER_SECOND = 60;
const IDLE_RELEASE_DB_PER_SECOND = 16; // post-speech boost release (not a hard gate)
const RELEASE_DB_PER_SECOND = 120;
const ATTACK_INTERPOLATION_POWER = 8;
const SPEECH_FLATNESS = 0.35;
const ANALYSIS_SIZE = 256;
const MIN_ANALYSIS_SIZE = 128;
const SILENCE_DBFS = -80;
const SOFT_KNEE = 0.6 * PEAK_CEILING;

function dbToGain(db) {
  return Math.pow(10, db / 20);
}

// A continuous soft-knee limiter: unity below the knee, asymptotic to the
// ceiling above it. It replaces WebRTC's hard clamp so the first samples of a
// transient cannot wrap or hard-clip while the gain curve catches up.
function softLimit(sample) {
  const magnitude = sample < 0 ? -sample : sample;
  if (magnitude <= SOFT_KNEE) return sample;
  const limited = SOFT_KNEE + (PEAK_CEILING - SOFT_KNEE) *
    Math.tanh((magnitude - SOFT_KNEE) / (PEAK_CEILING - SOFT_KNEE));
  return sample < 0 ? -limited : limited;
}

class WebSpeakMicAgcProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    const rate = sampleRate > 0 ? sampleRate : 48000;
    // Align the nominal 10 ms control window to whole 128-sample render
    // quanta. 48 kHz therefore uses 512 samples (10.67 ms), not 480.
    this.controlSamples = Math.max(128, Math.ceil(rate * CONTROL_SECONDS / 128) * 128);
    this.windowSeconds = this.controlSamples / rate;
    this.periodWindows = Math.max(1, Math.round(NOISE_PERIOD_SECONDS / this.windowSeconds));
    this.fftSize = this.controlSamples >= ANALYSIS_SIZE ? ANALYSIS_SIZE : MIN_ANALYSIS_SIZE;
    this.analysis = new Float32Array(this.fftSize);
    this.fftReal = new Float32Array(this.fftSize);
    this.fftImag = new Float32Array(this.fftSize);
    this.hann = new Float32Array(this.fftSize);
    this.bitReversal = new Uint16Array(this.fftSize);
    const bits = Math.log2(this.fftSize);
    for (let index = 0; index < this.fftSize; index++) {
      this.hann[index] = 0.5 - 0.5 * Math.cos(2 * Math.PI * index / (this.fftSize - 1));
      let value = index;
      let reversed = 0;
      for (let bit = 0; bit < bits; bit++) {
        reversed = (reversed << 1) | (value & 1);
        value >>= 1;
      }
      this.bitReversal[index] = reversed;
    }
    this.enabled = true;
    this.port.onmessage = (event) => {
      const data = event.data;
      if (data && data.type === "enabled") {
        this.enabled = Boolean(data.value);
        this.reset();
      } else if (data && data.type === "reset") {
        this.reset();
      }
    };
    this.reset();
  }

  reset() {
    // Disabling must not leak a gain or a noise floor into the next session.
    this.gainDb = 0;
    this.lastGain = 1;
    this.speechWindows = 0;
    this.hangoverRemaining = 0;
    this.lastNoiseLike = true;
    this.lastLevelDb = SILENCE_DBFS;
    this.windowSamples = 0;
    this.windowSumSq = 0;
    this.noiseFloorDb = NOISE_INITIAL_DBFS;
    this.preliminaryNoiseDb = Infinity;
    this.noiseWindowCount = 0;
    this.firstNoisePeriod = true;
    this.analysis.fill(0);
  }

  appendAnalysis(samples) {
    const size = this.fftSize;
    if (samples.length >= size) {
      this.analysis.set(samples.subarray(samples.length - size));
      return;
    }
    this.analysis.copyWithin(0, samples.length);
    this.analysis.set(samples, size - samples.length);
  }

  fft() {
    const real = this.fftReal;
    const imag = this.fftImag;
    const size = this.fftSize;
    for (let index = 0; index < size; index++) {
      const reversed = this.bitReversal[index];
      if (reversed > index) {
        let swap = real[index]; real[index] = real[reversed]; real[reversed] = swap;
        swap = imag[index]; imag[index] = imag[reversed]; imag[reversed] = swap;
      }
    }
    for (let length = 2; length <= size; length <<= 1) {
      const angle = -2 * Math.PI / length;
      const stepReal = Math.cos(angle);
      const stepImag = Math.sin(angle);
      const half = length >> 1;
      for (let start = 0; start < size; start += length) {
        let twiddleReal = 1;
        let twiddleImag = 0;
        for (let offset = 0; offset < half; offset++) {
          const even = start + offset;
          const odd = even + half;
          const oddReal = real[odd] * twiddleReal - imag[odd] * twiddleImag;
          const oddImag = real[odd] * twiddleImag + imag[odd] * twiddleReal;
          real[odd] = real[even] - oddReal;
          imag[odd] = imag[even] - oddImag;
          real[even] += oddReal;
          imag[even] += oddImag;
          const nextReal = twiddleReal * stepReal - twiddleImag * stepImag;
          twiddleImag = twiddleReal * stepImag + twiddleImag * stepReal;
          twiddleReal = nextReal;
        }
      }
    }
  }

  spectralFlatness() {
    const size = this.fftSize;
    for (let index = 0; index < size; index++) {
      this.fftReal[index] = this.analysis[index] * this.hann[index];
      this.fftImag[index] = 0;
    }
    this.fft();
    const maxBin = Math.min(32, size / 2 - 1);
    let logSum = 0;
    let sum = 0;
    for (let bin = 1; bin <= maxBin; bin++) {
      const power = this.fftReal[bin] * this.fftReal[bin] +
        this.fftImag[bin] * this.fftImag[bin] + 1e-20;
      logSum += Math.log(power);
      sum += power;
    }
    if (!maxBin || sum <= 0) return 1;
    return Math.exp(logSum / maxBin) / (sum / maxBin);
  }

  updateNoiseFloor(db, flatness) {
    // Silence is always noise-like; a broadband spectrum is noise-like. A
    // tonal or voiced window is speech-like and must not lift the floor.
    const noiseLike = db <= SILENCE_DBFS || flatness >= SPEECH_FLATNESS;
    this.lastNoiseLike = noiseLike;
    this.lastLevelDb = db;
    if (noiseLike) {
      // Digital silence must not drag the floor to -inf; that would open the
      // full +30 dB boost budget and leave later room tone amplified.
      const observed = Math.max(db, MIN_NOISE_FLOOR_DBFS);
      this.preliminaryNoiseDb = Math.min(this.preliminaryNoiseDb, observed);
      // During the first observation period, follow the minimum immediately:
      // these windows are already known to be noise, so this converges without
      // waiting five seconds. Speech never enters this branch.
      if (this.firstNoisePeriod) this.noiseFloorDb = this.preliminaryNoiseDb;
    }
    const speechLike = !noiseLike && db > this.noiseFloorDb + SPEECH_MARGIN_DB;
    if (speechLike) this.speechWindows++;
    else this.speechWindows = 0;

    this.noiseWindowCount++;
    if (this.noiseWindowCount >= this.periodWindows) {
      if (this.preliminaryNoiseDb !== Infinity) {
        if (!this.firstNoisePeriod) {
          // WebRTC's SmoothNoiseFloorEstimate: follow a falling floor
          // immediately, let a rising floor in with a half-weight attack.
          this.noiseFloorDb = this.noiseFloorDb < this.preliminaryNoiseDb
            ? 0.5 * this.preliminaryNoiseDb + 0.5 * this.noiseFloorDb
            : this.preliminaryNoiseDb;
        } else {
          this.noiseFloorDb = this.preliminaryNoiseDb;
        }
        this.firstNoisePeriod = false;
      }
      this.noiseFloorDb = Math.max(this.noiseFloorDb, MIN_NOISE_FLOOR_DBFS);
      this.preliminaryNoiseDb = Infinity;
      this.noiseWindowCount = 0;
    }
    return speechLike;
  }

  floorForCap() {
    // Committed floor, clamped. Audible noise in the current window can tighten
    // the boost cap immediately without waiting for the 5 s period to close.
    let floor = Math.max(this.noiseFloorDb, MIN_NOISE_FLOOR_DBFS);
    if (this.lastNoiseLike && this.lastLevelDb > SILENCE_DBFS) {
      floor = Math.max(floor, this.lastLevelDb);
    }
    if (this.preliminaryNoiseDb !== Infinity) {
      floor = Math.max(floor, this.preliminaryNoiseDb);
    }
    return floor;
  }

  updateControl(samples) {
    if (!samples) return;
    const rms = Math.sqrt(this.windowSumSq / samples);
    const db = 20 * Math.log10(Math.max(rms, 1e-9));
    const flatness = this.spectralFlatness();
    const speechLike = this.updateNoiseFloor(db, flatness);

    if (speechLike) this.hangoverRemaining = HANGOVER_WINDOWS;
    else if (this.hangoverRemaining > 0) this.hangoverRemaining--;
    const holdSpeech = speechLike || this.hangoverRemaining > 0;

    const floor = this.floorForCap();
    let target;
    if (holdSpeech) {
      target = Math.max(-MAX_CUT_DB, Math.min(MAX_BOOST_DB, TARGET_DBFS - db));
      // Noise limit only restricts boost: a noisy room must not make the speaker
      // quieter than they already are.
      target = Math.min(target, Math.max(0, NOISE_CAP_DBFS - floor));
      // A single click or door slam must not start a boost ramp.
      if (target > this.gainDb && this.speechWindows < SPEECH_WINDOWS) target = this.gainDb;
    } else {
      // After hangover, release toward unity. Do not chase TARGET_DBFS on
      // noise-only windows — that is what left 底噪 amplified.
      target = 0;
    }

    const maxRise = BOOST_DB_PER_SECOND * this.windowSeconds;
    const maxFall = (holdSpeech ? CUT_DB_PER_SECOND : IDLE_RELEASE_DB_PER_SECOND) * this.windowSeconds;
    if (target > this.gainDb) this.gainDb = Math.min(target, this.gainDb + maxRise);
    else this.gainDb = Math.max(target, this.gainDb - maxFall);
  }

  process(inputs, outputs) {
    const input = inputs[0] && inputs[0][0];
    const output = outputs[0] && outputs[0][0];
    if (!output) return true;
    if (!input) {
      output.fill(0);
      return true;
    }
    const length = Math.min(input.length, output.length);

    if (!this.enabled) {
      for (let index = 0; index < length; index++) output[index] = input[index];
      this.gainDb = 0;
      this.lastGain = 1;
      return true;
    }

    let sumSq = 0;
    let peak = 0;
    for (let index = 0; index < length; index++) {
      const sample = input[index];
      sumSq += sample * sample;
      const magnitude = sample < 0 ? -sample : sample;
      if (magnitude > peak) peak = magnitude;
    }
    // A single invalid sample would otherwise leave the gain and every
    // subsequent block NaN. Keep the last valid analysis and skip this block.
    if (!Number.isFinite(sumSq)) {
      output.fill(0);
      return true;
    }
    this.appendAnalysis(length === input.length ? input : input.subarray(0, length));
    this.windowSumSq += sumSq;
    this.windowSamples += length;
    if (this.windowSamples >= this.controlSamples) {
      this.updateControl(this.windowSamples);
      this.windowSamples = 0;
      this.windowSumSq = 0;
    }

    // The peak ceiling is evaluated on this block's own peak. The first sample
    // starts at the previous block's last gain (no block-boundary step); the
    // soft-knee limiter catches the transient while the curve catches up.
    const cap = peak > 0 ? PEAK_CEILING / peak : Infinity;
    const target = Math.min(dbToGain(this.gainDb), cap);
    let endGain = target;
    const attack = target < this.lastGain;
    if (!attack) {
      const rate = sampleRate > 0 ? sampleRate : 48000;
      const maxRelease = dbToGain(RELEASE_DB_PER_SECOND * (length / rate));
      endGain = Math.min(target, this.lastGain * maxRelease);
    }
    const denominator = Math.max(1, length - 1);
    this.lastStartGain = this.lastGain;
    for (let index = 0; index < length; index++) {
      const t = index / denominator;
      const gain = attack
        ? Math.pow(1 - t, ATTACK_INTERPOLATION_POWER) * (this.lastGain - endGain) + endGain
        : this.lastGain + (endGain - this.lastGain) * t;
      output[index] = softLimit(input[index] * gain);
    }
    this.lastGain = endGain;
    return true;
  }
}

registerProcessor("webspeak-mic-agc", WebSpeakMicAgcProcessor);
