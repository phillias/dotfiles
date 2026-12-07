/**
 * Take sound sync: line a delivered take's picture up with the song.
 *
 * A song scene is rendered from a slice of the song, and the take comes back with that sound
 * and a picture whose mouths follow it. Occasionally the returned sound jumps inside the take
 * (it repeats about a second, or skips about half a second) while the picture stays continuous
 * and follows the jump. Assembly replaces the take's sound with the song, so from the jump on
 * the mouths run early or late by the jump.
 *
 * This module measures the take's own sound against the song window by window, and when the
 * offset is not constant at zero, plans a picture retiming: each film moment shows the take
 * frame whose sound is that moment of the song. A repeat drops the repeated frames, a skip
 * holds a frame. Pure functions over mono PCM; no I/O. Shared by native assembly (Node) and
 * browser assembly.
 */

/** Retained verbatim for already-accepted native v2 assembly requests. */
export const TAKE_SOUND_SYNC_V1_VERSION = "take-sound-retime-v1";
/** Current planner: detects a repair that would become a visible hold or jump. */
export const TAKE_SOUND_SYNC_VERSION = "take-sound-retime-v2";
/** Analysis sample rate. Both lanes resample to this before measuring. */
export const TAKE_SOUND_SAMPLE_RATE = 8000;
/** Two 24 fps frames. A larger discontinuity is visible and must not be silently rendered. */
export const TAKE_SOUND_MAX_VISUAL_DISCONTINUITY_MS = 80;
/** A take that sits further off the song than the planner repairs (`offset-too-large`) counts as damaged when that lag covers at least this share of its scene. */
export const TAKE_SOUND_UNSUPPORTED_COVERAGE = 0.8;

const WINDOW_SECONDS = 1.0;
const HOP_SECONDS = 0.25;
const SEARCH_SECONDS = 1.6;
/** A window counts when its normalized correlation reaches this. Some delivered takes carry
 * the song louder or mixed and sit at 0.3-0.5 while aligned to the millisecond. */
const MIN_CORRELATION = 0.35;
/** Windows whose lag agrees within this belong to one run. */
const RUN_TOLERANCE_MS = 60;
/** A run needs this many windows (about 1.5 s of take) to be trusted. */
const MIN_RUN_WINDOWS = 3;
/** Offsets within this are left alone: a healthy take reads 0 or about +21 ms, and under two
 * frames is below what a viewer resolves. Retiming smaller offsets only risks a wrong edit. */
const IN_SYNC_MS = 80;
/** A window's best match must beat its best match elsewhere (outside PEAK_EXCLUSION_MS) by this
 * much. Repetitive music matches itself a bar away; such a window says nothing about the lag. */
const MIN_PEAK_MARGIN = 0.08;
const PEAK_EXCLUSION_MS = 80;
/** Never retime by more than this; a larger offset is not a jump this module understands. */
const MAX_LAG_MS = 1500;
/** Trusted runs must cover this share of the scene before anything is changed. */
const MIN_COVERAGE = 0.4;

/** @param {number} n */
function nextPow2(n) {
  let size = 1;
  while (size < n) size *= 2;
  return size;
}

/** cos and sin of 2*pi*k/n for k < n/2, computed directly (never by recurrence) and shared by every transform of that size. */
const twiddleTables = new Map();
/** @param {number} n */
function twiddles(n) {
  let table = twiddleTables.get(n);
  if (!table) {
    const half = n >> 1;
    const cos = new Float64Array(half);
    const sin = new Float64Array(half);
    for (let k = 0; k < half; k += 1) {
      const angle = 2 * Math.PI * k / n;
      cos[k] = Math.cos(angle);
      sin[k] = Math.sin(angle);
    }
    table = { cos, sin };
    twiddleTables.set(n, table);
  }
  return table;
}

/**
 * In-place iterative radix-2 FFT. Two stages are done per sweep over the data (the same butterflies in the same order, so the
 * result is bit for bit that of one stage at a time): the transform is memory bound, and this halves the passes over it.
 * @param {Float64Array} re @param {Float64Array} im @param {boolean} inverse
 */
function fft(re, im, inverse) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  // The two-point stage needs no multiplication.
  for (let a = 0; a < n; a += 2) {
    const b = a + 1;
    const xr = re[b]; const xi = im[b];
    re[b] = re[a] - xr; im[b] = im[a] - xi;
    re[a] += xr; im[a] += xi;
  }
  const { cos, sin } = twiddles(n);
  const sign = inverse ? 1 : -1;
  let len = 4;
  for (; len * 2 <= n; len *= 4) {
    // Stages `len` and `2 * len` together: four points a block apart go through both before the next four are read.
    const half = len >> 1;
    const full = len << 1;
    const stride = n / len;
    const outer = n / full;
    for (let start = 0; start < n; start += full) {
      for (let k = 0; k < half; k += 1) {
        const w1r = cos[k * stride]; const w1i = sign * sin[k * stride];
        const w2r = cos[k * outer]; const w2i = sign * sin[k * outer];
        const w3r = cos[(k + half) * outer]; const w3i = sign * sin[(k + half) * outer];
        const i0 = start + k; const i1 = i0 + half; const i2 = i0 + len; const i3 = i2 + half;
        let xr = re[i1] * w1r - im[i1] * w1i; let xi = re[i1] * w1i + im[i1] * w1r;
        const a0r = re[i0] + xr; const a0i = im[i0] + xi; const a1r = re[i0] - xr; const a1i = im[i0] - xi;
        xr = re[i3] * w1r - im[i3] * w1i; xi = re[i3] * w1i + im[i3] * w1r;
        const b0r = re[i2] + xr; const b0i = im[i2] + xi; const b1r = re[i2] - xr; const b1i = im[i2] - xi;
        xr = b0r * w2r - b0i * w2i; xi = b0r * w2i + b0i * w2r;
        re[i0] = a0r + xr; im[i0] = a0i + xi; re[i2] = a0r - xr; im[i2] = a0i - xi;
        xr = b1r * w3r - b1i * w3i; xi = b1r * w3i + b1i * w3r;
        re[i1] = a1r + xr; im[i1] = a1i + xi; re[i3] = a1r - xr; im[i3] = a1i - xi;
      }
    }
  }
  // A size that is an odd power of two leaves one stage over.
  if (len <= n) {
    const half = len >> 1;
    const stride = n / len;
    for (let start = 0; start < n; start += len) {
      for (let k = 0, w = 0; k < half; k += 1, w += stride) {
        const wr = cos[w];
        const wi = sign * sin[w];
        const a = start + k;
        const b = a + half;
        const xr = re[b] * wr - im[b] * wi;
        const xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr; im[b] = im[a] - xi;
        re[a] += xr; im[a] += xi;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i += 1) { re[i] /= n; im[i] /= n; }
}

/**
 * Mix channels to mono and resample to TAKE_SOUND_SAMPLE_RATE (box filter, then linear
 * interpolation). Good enough for correlation; not for listening.
 * @param {ArrayLike<number>[]} channels
 * @param {number} sampleRate
 * @returns {Float32Array}
 */
export function analysisSamples(channels, sampleRate) {
  if (!channels.length) return new Float32Array(0);
  const length = channels[0].length;
  const mono = new Float32Array(length);
  for (const channel of channels) for (let i = 0; i < length; i += 1) mono[i] += channel[i] / channels.length;
  if (sampleRate === TAKE_SOUND_SAMPLE_RATE) return mono;
  const ratio = sampleRate / TAKE_SOUND_SAMPLE_RATE;
  const width = Math.max(1, Math.round(ratio));
  const smoothed = new Float32Array(length);
  let sum = 0;
  for (let i = 0; i < length; i += 1) {
    sum += mono[i];
    if (i >= width) sum -= mono[i - width];
    smoothed[i] = sum / Math.min(i + 1, width);
  }
  const outLength = Math.floor(length / ratio);
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i += 1) {
    const position = i * ratio + (width - 1) / 2;
    const index = Math.min(length - 1, Math.floor(position));
    const fraction = Math.min(1, position - index);
    out[i] = smoothed[index] * (1 - fraction) + smoothed[Math.min(length - 1, index + 1)] * fraction;
  }
  return out;
}

/** The longest transform one stretch of song is correlated through: 8 s of audio at the analysis rate, which holds a window's whole search range, its length, and room for several neighbours. */
const MAX_CORRELATION_TRANSFORM = 1 << 16;

/**
 * The take's lag against the song in 1 s windows every 0.25 s.
 * lagMs = where the take's sound at take time t really is in the song, minus where it should be.
 *
 * Each window is correlated against the song only where it can match (its expected place plus or minus SEARCH_SECONDS), by
 * FFT. Neighbouring windows share one transform of that stretch of song, and two windows share each forward and each inverse
 * transform (two real signals ride one complex FFT), so a take costs about one 65,536-point transform per window where
 * correlating every window against the song around the whole take cost two of 131,072 or more (a 15 s take, 262,144). The
 * sums are the same, to floating-point rounding.
 * @param {Float32Array} take analysis samples of the delivered take
 * @param {Float32Array} song analysis samples of the whole song
 * @param {number} sceneStartSeconds where the take's window starts in the song
 * @returns {{ t: number, lagMs: number, r: number, margin: number }[]}
 */
export function takeSoundLagTrack(take, song, sceneStartSeconds) {
  const rate = TAKE_SOUND_SAMPLE_RATE;
  const window = Math.round(WINDOW_SECONDS * rate);
  const takeSeconds = take.length / rate;
  const lo = Math.max(0, Math.floor((sceneStartSeconds - SEARCH_SECONDS) * rate));
  const hi = Math.min(song.length, Math.ceil((sceneStartSeconds + takeSeconds + SEARCH_SECONDS) * rate));
  if (hi - lo <= window || take.length < window) return [];
  const ref = song.subarray(lo, hi);
  const sums = new Float64Array(ref.length + 1);
  const squares = new Float64Array(ref.length + 1);
  for (let i = 0; i < ref.length; i += 1) {
    sums[i + 1] = sums[i] + ref[i];
    squares[i + 1] = squares[i] + ref[i] * ref[i];
  }
  // The windows with something to measure, and the lags (positions in `ref`) each one searches.
  /** @type {{ t: number, start: number, mean: number, energy: number, from: number, to: number }[]} */
  const jobs = [];
  let widest = 0;
  for (let t = 0; t + WINDOW_SECONDS <= takeSeconds + 1e-9; t += HOP_SECONDS) {
    const start = Math.round(t * rate);
    let mean = 0;
    for (let j = 0; j < window; j += 1) mean += take[start + j] ?? 0;
    mean /= window;
    let energy = 0;
    for (let j = 0; j < window; j += 1) {
      const value = (take[start + j] ?? 0) - mean;
      energy += value * value;
    }
    if (energy < 1e-6) continue;
    const expected = (sceneStartSeconds + t) * rate - lo;
    const from = Math.max(0, Math.floor(expected - SEARCH_SECONDS * rate));
    const to = Math.min(ref.length - window, Math.ceil(expected + SEARCH_SECONDS * rate));
    if (to < from) continue;
    jobs.push({ t, start, mean, energy, from, to });
    widest = Math.max(widest, to - from + 1);
  }
  // Consecutive windows search neighbouring stretches of `ref`; one transform of the stretch that covers a run of them serves all.
  /** @type {{ from: number, to: number, size: number, jobs: typeof jobs }[]} */
  const groups = [];
  for (const job of jobs) {
    const group = groups[groups.length - 1];
    if (group) {
      const from = Math.min(group.from, job.from);
      const to = Math.max(group.to, job.to);
      const size = nextPow2(to - from + window);
      if (size <= MAX_CORRELATION_TRANSFORM) { group.from = from; group.to = to; group.size = size; group.jobs.push(job); continue; }
    }
    groups.push({ from: job.from, to: job.to, size: nextPow2(job.to - job.from + window), jobs: [job] });
  }
  const largest = groups.reduce((size, group) => Math.max(size, group.size), 0);
  const refRe = new Float64Array(largest); const refIm = new Float64Array(largest);
  const pairRe = new Float64Array(largest); const pairIm = new Float64Array(largest);
  const productRe = new Float64Array(largest); const productIm = new Float64Array(largest);
  const scores = new Float64Array(widest);
  const exclusion = Math.round(PEAK_EXCLUSION_MS / 1000 * rate);
  const out = [];
  /** The window's best lag from its correlation sums (`correlation[k - base]` for position k in `ref`). */
  const measure = (job, correlation, base) => {
    const { t, energy, from, to } = job;
    const count = to - from + 1;
    const norm = Math.sqrt(energy);
    let best = -2; let bestK = -1;
    for (let k = from; k <= to; k += 1) {
      const s = sums[k + window] - sums[k];
      const s2 = squares[k + window] - squares[k];
      const denominator = Math.sqrt(Math.max(s2 - s * s / window, 1e-12)) * norm;
      const r = correlation[k - base] / denominator;
      scores[k - from] = r;
      if (r > best) { best = r; bestK = k; }
    }
    if (bestK < 0) return;
    let runnerUp = -2;
    for (let k = from; k <= to; k += 1) if (Math.abs(k - bestK) > exclusion && scores[k - from] > runnerUp) runnerUp = scores[k - from];
    let offset = 0;
    const i = bestK - from;
    if (i > 0 && i < count - 1) {
      const a = scores[i - 1]; const b = scores[i]; const c = scores[i + 1];
      const d = a - 2 * b + c;
      if (d !== 0) offset = Math.max(-0.5, Math.min(0.5, 0.5 * (a - c) / d));
    }
    const lagMs = ((lo + bestK + offset) / rate - (sceneStartSeconds + t)) * 1000;
    out.push({ t: Math.round(t * 1000) / 1000, lagMs: Math.round(lagMs * 10) / 10, r: Math.round(best * 1000) / 1000, margin: Math.round((best - runnerUp) * 1000) / 1000 });
  };
  for (const group of groups) {
    const { size } = group;
    const referenceRe = refRe.subarray(0, size); const referenceIm = refIm.subarray(0, size);
    referenceRe.fill(0); referenceIm.fill(0);
    referenceRe.set(ref.subarray(group.from, group.to + window));
    fft(referenceRe, referenceIm, false);
    const re = pairRe.subarray(0, size); const im = pairIm.subarray(0, size);
    const wRe = productRe.subarray(0, size); const wIm = productIm.subarray(0, size);
    for (let index = 0; index < group.jobs.length; index += 2) {
      const first = group.jobs[index]; const second = group.jobs[index + 1];
      re.fill(0); im.fill(0);
      for (let j = 0; j < window; j += 1) {
        re[j] = (take[first.start + j] ?? 0) - first.mean;
        if (second) im[j] = (take[second.start + j] ?? 0) - second.mean;
      }
      fft(re, im, false);
      // Split the packed spectrum into the two windows' own, correlate each with the song's (REF * conj(SEG)), and pack the two
      // real results the same way for one inverse transform: the real part is the first window's sums, the imaginary part the second's.
      for (let k = 0; k < size; k += 1) {
        const mirror = (size - k) & (size - 1);
        const zr = re[k]; const zi = im[k]; const mr = re[mirror]; const mi = im[mirror];
        const ar = (zr + mr) / 2; const ai = (zi - mi) / 2;
        const br = (zi + mi) / 2; const bi = (mr - zr) / 2;
        const rr = referenceRe[k]; const ri = referenceIm[k];
        const firstRe = rr * ar + ri * ai; const firstIm = ri * ar - rr * ai;
        const secondRe = rr * br + ri * bi; const secondIm = ri * br - rr * bi;
        wRe[k] = firstRe - secondIm; wIm[k] = firstIm + secondRe;
      }
      fft(wRe, wIm, true);
      measure(first, wRe, group.from);
      if (second) measure(second, wIm, group.from);
    }
  }
  return out;
}

/** @param {number[]} values */
function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * Runs of near-constant lag among trusted windows.
 * @param {{ t: number, lagMs: number, r: number, margin: number }[]} track
 */
function lagRuns(track) {
  /** @type {{ t0: number, t1: number, lags: number[], lagMs: number }[]} */
  const runs = [];
  for (const point of track) {
    if (point.r < MIN_CORRELATION || point.margin < MIN_PEAK_MARGIN) continue;
    const last = runs[runs.length - 1];
    if (last && Math.abs(point.lagMs - last.lagMs) <= RUN_TOLERANCE_MS && point.t - last.t1 <= WINDOW_SECONDS + 0.01) {
      last.t1 = point.t;
      last.lags.push(point.lagMs);
      last.lagMs = median(last.lags);
    } else {
      runs.push({ t0: point.t, t1: point.t, lags: [point.lagMs], lagMs: point.lagMs });
    }
  }
  return runs.filter((run) => run.lags.length >= MIN_RUN_WINDOWS);
}

/**
 * Score of the take's short window at time t against the song at a fixed lag.
 * @param {Float32Array} take @param {Float32Array} song @param {number} sceneStartSeconds
 * @param {number} t @param {number} lagMs @param {number} length samples
 */
function fixedLagScore(take, song, sceneStartSeconds, t, lagMs, length) {
  const rate = TAKE_SOUND_SAMPLE_RATE;
  const a = Math.round(t * rate);
  const b = Math.round((sceneStartSeconds + t + lagMs / 1000) * rate);
  if (a < 0 || b < 0 || a + length > take.length || b + length > song.length) return 0;
  let ma = 0; let mb = 0;
  for (let j = 0; j < length; j += 1) { ma += take[a + j]; mb += song[b + j]; }
  ma /= length; mb /= length;
  let num = 0; let ea = 0; let eb = 0;
  for (let j = 0; j < length; j += 1) {
    const x = take[a + j] - ma; const y = song[b + j] - mb;
    num += x * y; ea += x * x; eb += y * y;
  }
  return ea > 0 && eb > 0 ? num / Math.sqrt(ea * eb) : 0;
}

/**
 * Where, between two runs, the sound switches from one lag to the other: the change point that
 * best separates short windows preferring each lag.
 */
function refineBoundary(take, song, sceneStartSeconds, from, to, lagA, lagB) {
  // 20 ms blocks: how well the take matches the song at each lag, block by block. The switch is
  // the split that best separates blocks agreeing with A (before) from blocks agreeing with B.
  const block = Math.round(0.02 * TAKE_SOUND_SAMPLE_RATE);
  const points = [];
  for (let t = from; t + 0.02 <= to; t += 0.02) {
    points.push({ t, d: fixedLagScore(take, song, sceneStartSeconds, t, lagA, block) - fixedLagScore(take, song, sceneStartSeconds, t, lagB, block) });
  }
  if (!points.length) return (from + to) / 2;
  const total = points.reduce((sum, point) => sum + point.d, 0);
  let before = 0; let best = -Infinity; let split = 0;
  for (let i = 0; i <= points.length; i += 1) {
    const score = before - (total - before);
    if (score > best) { best = score; split = i; }
    if (i < points.length) before += points[i].d;
  }
  return split >= points.length ? points[points.length - 1].t + 0.02 : points[split].t;
}

/**
 * @typedef {{ takeStart: number, takeEnd: number, lagMs: number }} TakeSoundSegment
 * @typedef {{
 *   version: string,
 *   verdict: "in-sync" | "retimed" | "unverified",
 *   reason?: string,
 *   segments: TakeSoundSegment[],
 *   maxAbsLagMs: number,
 *   coverage: number,
 *   visualDiscontinuity?: { maxHoldMs: number, maxSkipMs: number },
 * }} TakeSoundPlan
 */

/**
 * Measure the visible temporal discontinuities introduced by the hard v1 frame map. A gap in
 * film coverage clones one take frame; an overlap skips a run of take frames. A positive first
 * start or an early final end similarly freezes the first or last frame. Negative first starts
 * only choose a later source frame at the scene cut and do not interrupt motion inside the scene.
 * @param {TakeSoundSegment[]} segments
 * @param {number} sceneSeconds
 */
export function takeSoundVisualDiscontinuity(segments, sceneSeconds) {
  if (!segments.length || !(sceneSeconds > 0)) return { maxHoldMs: 0, maxSkipMs: 0 };
  const spans = segments.map((segment) => ({
    start: segment.takeStart + segment.lagMs / 1000,
    end: segment.takeEnd + segment.lagMs / 1000,
  }));
  let maxHoldSeconds = Math.max(0, spans[0].start);
  let maxSkipSeconds = 0;
  for (let index = 1; index < spans.length; index += 1) {
    const discontinuity = spans[index].start - spans[index - 1].end;
    if (discontinuity > 0) maxHoldSeconds = Math.max(maxHoldSeconds, discontinuity);
    else maxSkipSeconds = Math.max(maxSkipSeconds, -discontinuity);
  }
  maxHoldSeconds = Math.max(maxHoldSeconds, sceneSeconds - spans.at(-1).end);
  return {
    maxHoldMs: Math.max(0, Math.round(maxHoldSeconds * 1000)),
    maxSkipMs: Math.max(0, Math.round(maxSkipSeconds * 1000)),
  };
}

/**
 * Preserve the delivered moving picture when v1's sync repair would manufacture a visible
 * freeze or jump. The caller can fail closed with the scene id; already-accepted v2 jobs do not
 * call this guard and therefore retain their immutable rendering semantics.
 * @param {TakeSoundPlan} plan
 * @param {number} sceneSeconds
 * @returns {TakeSoundPlan}
 */
export function guardVisibleTakeSoundDiscontinuity(plan, sceneSeconds) {
  if (plan.verdict !== "retimed") return plan;
  const visualDiscontinuity = takeSoundVisualDiscontinuity(plan.segments, sceneSeconds);
  if (Math.max(visualDiscontinuity.maxHoldMs, visualDiscontinuity.maxSkipMs) <= TAKE_SOUND_MAX_VISUAL_DISCONTINUITY_MS) return plan;
  return { ...plan, verdict: "unverified", reason: "visible-discontinuity", visualDiscontinuity };
}

/**
 * Whether a scene's measured plan is one no repair can hide: the retiming would hold or skip the picture past 80 ms
 * (`visible-discontinuity`), or the take sits more than 1.5 s off the song over most of the scene (`offset-too-large`, at least
 * `TAKE_SOUND_UNSUPPORTED_COVERAGE` covered). Native policies v3 and v4 refuse the whole film for such a scene; v5 and v6 render
 * the take exactly as delivered, as the browser does, and the film's public view names the scene.
 * @param {{ verdict?: unknown, reason?: unknown, coverage?: unknown } | null | undefined} plan
 */
export function takeSoundDeliveredAsIs(plan) {
  return plan?.verdict === "unverified" && (plan.reason === "visible-discontinuity" ||
    (plan.reason === "offset-too-large" && typeof plan.coverage === "number" && plan.coverage >= TAKE_SOUND_UNSUPPORTED_COVERAGE));
}

/**
 * Whether a scene's report says the take performs a line out of place (`movedLine`, from `takeSoundMovedLine`): the
 * film's public view names the scene beside the ones `takeSoundDeliveredAsIs` names.
 * @param {{ movedLine?: unknown } | null | undefined} scene
 */
export function takeSoundLineMoved(scene) {
  const moved = scene?.movedLine;
  return Boolean(moved) && typeof moved === "object" && Number.isFinite(moved.atMs) && Number.isFinite(moved.offsetMs);
}

/** One second-order filter section, run forward over `samples` in place. */
function biquad(samples, b0, b1, b2, a1, a2) {
  let x1 = 0; let x2 = 0; let y1 = 0; let y2 = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const x = samples[i];
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    samples[i] = y;
  }
}

const SHAPE_FRAME_SAMPLES = 80;
const SHAPE_FRAMES_PER_SECOND = TAKE_SOUND_SAMPLE_RATE / SHAPE_FRAME_SAMPLES;

/**
 * The loudness contour of a stretch of sound: speech band (300 Hz to 3 kHz), the natural log of the level of each 10 ms.
 * It is the shape of what is said, whoever says it: a line the video service performed again in its own voice has the
 * contour of the line it was given, where its waveform has nothing in common with it. Frames outside `samples` are NaN.
 * @param {Float32Array} samples analysis samples @param {number} from first sample @param {number} frames
 */
export function soundShape(samples, from, frames) {
  const out = new Float64Array(frames).fill(NaN);
  const lo = Math.max(0, from); const hi = Math.min(samples.length, from + frames * SHAPE_FRAME_SAMPLES);
  if (hi - lo < SHAPE_FRAME_SAMPLES) return out;
  const band = Float64Array.from(samples.subarray(lo, hi));
  // Butterworth sections at 8 kHz: high-pass 300 Hz, low-pass 3 kHz.
  const section = (frequency, high) => {
    const w = 2 * Math.PI * frequency / TAKE_SOUND_SAMPLE_RATE; const cos = Math.cos(w); const alpha = Math.sin(w) / Math.SQRT2; const a0 = 1 + alpha;
    return high ? [(1 + cos) / 2 / a0, -(1 + cos) / a0, (1 + cos) / 2 / a0, -2 * cos / a0, (1 - alpha) / a0]
      : [(1 - cos) / 2 / a0, (1 - cos) / a0, (1 - cos) / 2 / a0, -2 * cos / a0, (1 - alpha) / a0];
  };
  biquad(band, ...section(300, true)); biquad(band, ...section(3000, false));
  for (let frame = 0; frame < frames; frame += 1) {
    const a = from + frame * SHAPE_FRAME_SAMPLES - lo;
    if (a < 0 || a + SHAPE_FRAME_SAMPLES > band.length) continue;
    let energy = 0;
    for (let i = a; i < a + SHAPE_FRAME_SAMPLES; i += 1) energy += band[i] * band[i];
    out[frame] = Math.log(Math.sqrt(energy / SHAPE_FRAME_SAMPLES) + 1e-4);
  }
  return out;
}

/** Correlation of `n` contour frames; -2 when either stretch runs outside its sound. */
function shapeCorrelation(a, ai, b, bi, n) {
  let ma = 0; let mb = 0;
  for (let i = 0; i < n; i += 1) { const x = a[ai + i]; const y = b[bi + i]; if (Number.isNaN(x) || Number.isNaN(y)) return -2; ma += x; mb += y; }
  ma /= n; mb /= n;
  let p = 0; let ea = 0; let eb = 0;
  for (let i = 0; i < n; i += 1) { const x = a[ai + i] - ma; const y = b[bi + i] - mb; p += x * y; ea += x * x; eb += y * y; }
  return ea > 0 && eb > 0 ? p / Math.sqrt(ea * eb) : 0;
}

/** A moved line is looked for this far either side of its place. */
const MOVED_SEARCH_SECONDS = 3;
const MOVED_WINDOW_SECONDS = 2;
const MOVED_HOP_SECONDS = 0.5;
/** The song's stretch must have a contour to find: a held note or quiet has too little (standard deviation of the log level). */
const MOVED_MIN_CONTOUR = 0.3;
/** Found elsewhere at least this well, at least this far away, and at least this much better than in place. */
const MOVED_MIN_CORRELATION = 0.75;
const MOVED_MIN_OFFSET_MS = 300;
const MOVED_MIN_GAIN = 0.2;
/** In place means within this of no offset. */
const MOVED_IN_PLACE_MS = 150;
/** This many windows in a row must say so. */
const MOVED_MIN_WINDOWS = 2;

/**
 * Whether the take says part of the song somewhere other than where the song has it: a line the video service performed
 * late or early. `planTakeSoundRetime` cannot see this. It follows waveforms 1.6 s either way and calls a take in sync
 * when the stretches it could follow sit in place, so a line performed 2.6 s late beside an exact first few seconds was
 * "in sync" ("Neon Debt", Nov 13, 2026, shot 2). This reads the speech-band loudness contour instead and looks 3 s either
 * way: two 2 s stretches of the song in a row that are found in the take at 0.75 or better 0.3 s or more away, the same
 * distance away (within 150 ms), and at least 0.2 worse in place. It is meant for a take the waveform check calls in
 * sync, and the renderer asks it only then: a take it retimed is measured as delivered, not as rendered, and a take whose
 * sound is not the song's can match by chance. Measured on the speaking takes of the finished films the waveform check
 * calls in sync (210 takes, Nov 13, 2026): it named all 6 with a line clearly out of place and 1 of the 193 with every
 * line in place. It changes nothing in the picture or the sound; it is a fact for the report.
 * @param {{ take: Float32Array, song: Float32Array, sceneStartSeconds: number, sceneSeconds: number }} input
 * @returns {{ atMs: number, offsetMs: number } | null} where in the scene the first such stretch starts, and how far the take is from it (positive: late)
 */
export function takeSoundMovedLine({ take, song, sceneStartSeconds, sceneSeconds }) {
  const fps = SHAPE_FRAMES_PER_SECOND;
  const takeFrames = Math.floor(take.length / SHAPE_FRAME_SAMPLES);
  const frames = Math.min(takeFrames, Math.round(sceneSeconds * fps));
  const search = MOVED_SEARCH_SECONDS * fps; const width = MOVED_WINDOW_SECONDS * fps; const near = Math.round(MOVED_IN_PLACE_MS / 1000 * fps);
  if (!(frames >= width)) return null;
  const takeShape = soundShape(take, 0, takeFrames);
  const songShape = soundShape(song, Math.round(sceneStartSeconds * TAKE_SOUND_SAMPLE_RATE) - search * SHAPE_FRAME_SAMPLES, frames + 2 * search);
  let run = 0; let first = null;
  for (let a = 0; a + width <= frames; a += MOVED_HOP_SECONDS * fps) {
    let mean = 0; let spread = 0; let whole = true;
    for (let i = 0; i < width; i += 1) { const v = songShape[a + search + i]; if (Number.isNaN(v)) { whole = false; break; } mean += v; }
    let hit = false; let offset = 0;
    if (whole) {
      mean /= width;
      for (let i = 0; i < width; i += 1) spread += (songShape[a + search + i] - mean) ** 2;
      if (Math.sqrt(spread / width) >= MOVED_MIN_CONTOUR) {
        let inPlace = -2; let best = -2;
        for (let k = -search; k <= search; k += 1) {
          if (a + k < 0 || a + k + width > takeFrames) continue;
          const r = shapeCorrelation(takeShape, a + k, songShape, a + search, width);
          if (Math.abs(k) <= near) inPlace = Math.max(inPlace, r);
          if (r > best) { best = r; offset = k; }
        }
        hit = best >= MOVED_MIN_CORRELATION && Math.abs(offset) / fps * 1000 >= MOVED_MIN_OFFSET_MS && inPlace <= best - MOVED_MIN_GAIN;
      }
    }
    const found = { atMs: Math.round(a / fps * 1000), offsetMs: Math.round(offset / fps * 1000) };
    // the stretches in a row must be found the same distance away: one moved line, not two chance matches
    if (!hit) { run = 0; first = null; continue; }
    if (first && Math.abs(found.offsetMs - first.offsetMs) > MOVED_IN_PLACE_MS) { run = 1; first = found; continue; }
    run += 1;
    first ??= found;
    if (run >= MOVED_MIN_WINDOWS) return first;
  }
  return null;
}

/**
 * Measure a take against its song window and plan the retiming.
 * "retimed" carries the segments to apply; "in-sync" and "unverified" change nothing.
 * @param {{ take: Float32Array, song: Float32Array, sceneStartSeconds: number, sceneSeconds: number }} input
 * @returns {TakeSoundPlan}
 */
export function planTakeSoundRetime({ take, song, sceneStartSeconds, sceneSeconds, version = TAKE_SOUND_SYNC_VERSION }) {
  const base = { version, segments: [], maxAbsLagMs: 0, coverage: 0 };
  const rate = TAKE_SOUND_SAMPLE_RATE;
  const takeSeconds = take.length / rate;
  if (!(takeSeconds >= WINDOW_SECONDS) || !(sceneSeconds > 0)) return { ...base, verdict: "unverified", reason: "no-sound" };
  const track = takeSoundLagTrack(take, song, sceneStartSeconds);
  const runs = lagRuns(track).filter((run) => run.t0 < sceneSeconds);
  if (!runs.length) return { ...base, verdict: "unverified", reason: "not-the-song" };
  const covered = runs.reduce((sum, run) => sum + Math.min(sceneSeconds, run.t1 + WINDOW_SECONDS) - run.t0, 0);
  const coverage = Math.min(1, covered / sceneSeconds);
  const maxAbsLagMs = Math.max(...runs.map((run) => Math.abs(run.lagMs)));
  const measured = { ...base, coverage: Math.round(coverage * 100) / 100, maxAbsLagMs: Math.round(maxAbsLagMs) };
  if (maxAbsLagMs <= IN_SYNC_MS) return { ...measured, verdict: "in-sync" };
  if (coverage < MIN_COVERAGE) return { ...measured, verdict: "unverified", reason: "too-little-matched" };
  if (maxAbsLagMs > MAX_LAG_MS) return { ...measured, verdict: "unverified", reason: "offset-too-large" };
  // Merge neighbouring runs that agree; keep a list of distinct lags in take order.
  /** @type {{ t0: number, t1: number, lagMs: number }[]} */
  const merged = [];
  for (const run of runs) {
    const last = merged[merged.length - 1];
    if (last && Math.abs(last.lagMs - run.lagMs) <= IN_SYNC_MS) last.t1 = run.t1;
    else merged.push({ t0: run.t0, t1: run.t1, lagMs: run.lagMs });
  }
  /** @type {TakeSoundSegment[]} */
  const segments = merged.map((run) => ({ takeStart: run.t0, takeEnd: run.t1 + WINDOW_SECONDS, lagMs: Math.round(run.lagMs * 10) / 10 }));
  for (let i = 0; i < segments.length - 1; i += 1) {
    const a = segments[i]; const b = segments[i + 1];
    // The switch lies after a's last fully agreeing window began and before b's first ended.
    const from = Math.max(0, merged[i].t1);
    const to = Math.max(from, merged[i + 1].t0 + WINDOW_SECONDS);
    const boundary = refineBoundary(take, song, sceneStartSeconds, from, to, a.lagMs, b.lagMs);
    a.takeEnd = boundary;
    b.takeStart = boundary;
  }
  segments[0].takeStart = 0;
  segments[segments.length - 1].takeEnd = takeSeconds;
  for (const segment of segments) {
    segment.takeStart = Math.round(segment.takeStart * 1000) / 1000;
    segment.takeEnd = Math.round(segment.takeEnd * 1000) / 1000;
  }
  // A single constant segment within tolerance is in sync; anything else is a retiming.
  if (segments.length === 1 && Math.abs(segments[0].lagMs) <= IN_SYNC_MS) return { ...measured, verdict: "in-sync" };
  return { ...measured, verdict: "retimed", segments };
}

/**
 * The take time to show at scene-local film time T. The latest segment whose film span covers T
 * wins (drops a repeat); a gap holds the last time shown (covers a skip).
 * @param {TakeSoundSegment[]} segments
 * @param {number} local seconds into the scene
 * @param {number} takeSeconds
 */
export function retimedTakeTime(segments, local, takeSeconds) {
  if (!segments.length) return local;
  let pick = null;
  let held = segments[0].takeStart;
  for (const segment of segments) {
    const lag = segment.lagMs / 1000;
    const filmStart = segment.takeStart + lag;
    const filmEnd = segment.takeEnd + lag;
    if (filmStart <= local && local < filmEnd) pick = local - lag;
    else if (filmEnd <= local) held = Math.max(held, segment.takeEnd - 0.001);
  }
  const time = pick ?? held;
  return Math.max(0, Math.min(Math.max(0, takeSeconds - 0.001), time));
}

/**
 * Take frame index for every output frame of a scene's visible part.
 * @param {TakeSoundSegment[]} segments
 * @param {{ frames: number, frameRate: number, takeFrames: number }} grid
 * @returns {number[]}
 */
export function retimedFrameIndexes(segments, { frames, frameRate, takeFrames }) {
  const takeSeconds = takeFrames / frameRate;
  return Array.from({ length: frames }, (_, n) =>
    Math.max(0, Math.min(takeFrames - 1, Math.round(retimedTakeTime(segments, n / frameRate, takeSeconds) * frameRate))));
}

/**
 * Collapse a per-frame index list into runs: consecutive frames (`count` frames from `from`)
 * or a held frame (`hold`).
 * @param {number[]} indexes
 * @returns {{ from: number, count: number, hold: boolean }[]}
 */
export function frameRuns(indexes) {
  /** @type {{ from: number, count: number, hold: boolean }[]} */
  const runs = [];
  for (const index of indexes) {
    const last = runs[runs.length - 1];
    if (last && !last.hold && index === last.from + last.count) last.count += 1;
    else if (last && last.count === 1 && !last.hold && index === last.from) { last.hold = true; last.count += 1; }
    else if (last && last.hold && index === last.from) last.count += 1;
    else runs.push({ from: index, count: 1, hold: false });
  }
  return runs;
}

/**
 * The take frame a scene starts on when its take starts `inPointMs` in: the nearest frame, the rule the film's own frame
 * grid uses. Native assembly (the output frame rate) and browser assembly (the take's own frame rate) both call this, so
 * both lanes show the same first frame of a take that starts partway in.
 * @param {number} inPointMs
 * @param {number} framesPerSecond
 */
export function takeInPointFrameIndex(inPointMs, framesPerSecond) {
  return Math.round(inPointMs * framesPerSecond / 1000);
}

/**
 * Why a take measured at an in-point is refused: the sound measured there says it is NOT the song where the scene starts (or
 * its picture would jump). A take with nothing to measure (silent, periodic, too quiet, or no window reaching the correlation
 * bar: planner reason not-the-song) is not contradicted by that: the recorded window that made the in-point is the evidence,
 * and the same take renders as delivered without one. One table for both lanes: the renderer refuses on it and the browser
 * falls back to the whole take on it, so neither can accept what the other refuses.
 */
const IN_POINT_SOUND_CONTRADICTIONS = Object.freeze({ "too-little-matched": true, "offset-too-large": true, "visible-discontinuity": true });

/**
 * Whether a take plan measured at a scene's in-point contradicts that in-point.
 * @param {{ verdict?: string, reason?: string } | null | undefined} plan
 */
export function takeSoundContradictsInPoint(plan) {
  return plan?.verdict === "unverified" && typeof plan.reason === "string" && Object.hasOwn(IN_POINT_SOUND_CONTRADICTIONS, plan.reason);
}

/**
 * Whether a take's own sound is measured against the song at all, and so retimed onto it and refused when it contradicts its in-point. A take that
 * starts partway in is a claim that its sound is the song where the scene starts, and holding it to that is for a scene whose mouths follow the song:
 * a picture whose mouths run off the song is the damage the check exists to stop. A scene whose mouths do not follow the song (`mouthsClosed`: mouth
 * performance Resting, lyrics ignored, offscreen narration or an instrumental window, the prompt's own verdict `mouthMovementDisabled` in
 * app/director-prompts.ts) has no mouth to run off it, and its in-point is the picture its customer chose and previewed (a clip reused as a visual
 * insert records the window it was placed at, never the one its sound was made for): it plays from that in-point as saved, and the take's sound neither
 * refuses it nor moves its picture. A take that does not start partway in is measured whatever its scene's mouths do. The browser assembler reads it from
 * the clip's `mouthsClosed`, and the native renderer reads the same field from the scene manifest under encoding policy `native-assembly-avc-v11` (see
 * assemble-master.mjs `planTakeSoundSync`).
 * @param {{ startsPartwayIn: boolean, mouthsClosed?: boolean }} scene `mouthsClosed` counts only as `true`: left out, it says the mouths follow the song
 */
export function takeSoundMeasured({ startsPartwayIn, mouthsClosed }) {
  return !(startsPartwayIn && mouthsClosed === true);
}
