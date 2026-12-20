/**
 * Mathematical Probability & Possibility Prediction Engine for 2D (00-99) and 3D (000-999).
 *
 * Implements a transparent, multi-factor statistical ensemble over the latest N historical draws:
 *  1. Dirichlet-Multinomial Bayesian Posterior:  P_bayes(k) = (c(k) + α) / (N + M·α)
 *  2. Exponentially-Decayed Recency Frequency:   P_recency(k) with configurable half-life
 *  3. Positional Marginal Independence Product:  Π_p P_p(d_p)
 *  4. 1st-Order Markov Transition Possibility:   Π_p P(d_p^(t) | d_p^(t-1)) + Brake transition
 *  5. Geometric Waiting-Time Hazard / Overdue:   F(g) = 1 - (1 - 1/M)^(g+1)
 *
 * Also computes Pearson's Chi-Square uniformity test (Wilson-Hilferty p-value approximation),
 * Shannon entropy per digit slot, Brake/Sum distribution, Parity distribution, Pattern share,
 * and unordered Set/Rumble (ပတ်လည်/Todd) family rankings.
 */

export type PredictionMode = '2d' | '3d';
export type PredictionStrategy = 'ensemble' | 'trend' | 'cold';

export interface HistoricalDraw {
  date: string;
  slot?: string; // '11:00' | '12:01' | '15:00' | '16:30' | 'top3' | 'extra3'
  number: string; // '00'-'99' or '000'-'999'
  source: 'archive' | 'live' | 'local';
}

export interface FactorBreakdown {
  bayesian: number;   // 0..1 normalized relative to max
  recency: number;    // 0..1
  positional: number; // 0..1
  markov: number;     // 0..1
  gap: number;        // 0..1
}

export interface NumberPrediction {
  number: string;
  rank: number;
  score: number;              // Composite 0..100 index
  probabilityPct: number;     // Normalized posterior probability across M numbers (%)
  edgeRatio: number;          // probabilityPct / (100 / M) -> >1 means above uniform baseline
  count: number;              // Raw appearances in sample
  expectedCount: number;      // N / M
  zScore: number;             // (count - E) / sqrt(N·p·(1-p))
  gap: number;                // Draws since last occurrence (N if never seen in window)
  overduePct: number;         // Geometric CDF: 1 - (1 - 1/M)^(gap+1) in %
  brake: number;              // Sum of digits mod 10
  lastSeenDate: string | null;
  tag: 'balanced' | 'hot' | 'cold' | 'markov';
  factors: FactorBreakdown;
  mcHits: number;             // Hits out of 10,000 Monte Carlo trials
  mcPct: number;              // Simulated hit rate %
  mcCiLowPct: number;         // Wilson 95% CI lower bound (%)
  mcCiHighPct: number;        // Wilson 95% CI upper bound (%)
}

export interface FamilyPrediction {
  key: string;                // Sorted digits e.g. '27' or '147'
  display: string;            // Representative number
  permutations: string[];     // Unique permutations in family
  permCount: number;          // 1, 2 (2D); 1, 3, 6 (3D)
  count: number;
  expectedCount: number;
  probabilityPct: number;
  theoreticalPct: number;
  gap: number;
  score: number;
}

export interface DigitStat {
  digit: string;
  count: number;
  probabilityPct: number;
  expectedPct: number;
  zScore: number;
  gap: number;
  markovNextPct: number; // P(digit | last draw's digit in same position)
}

export interface PositionStats {
  label: string;
  chiSquare: number;
  pValue: number;
  entropyBits: number;
  maxEntropyBits: number;
  lastDigit: string;
  digits: DigitStat[];
}

export interface DistributionBucket {
  key: string;
  label: string;
  count: number;
  pct: number;
  expectedPct: number;
  zScore: number;
}

export interface StatisticalSummary {
  sampleSize: number;
  spaceSize: number; // 100 or 1000
  dateFrom: string;
  dateTo: string;
  lastDraw: HistoricalDraw | null;
  uniqueSeenCount: number;
  expectedUniqueCount: number; // M * (1 - (1 - 1/M)^N)
  chiSquareOverall: number;
  dfOverall: number;
  pValueOverall: number;
  isConsistentWithRandom: boolean;
  avgGap: number;
  maxGapObserved: number;
  meanEntropyRatio: number; // H / H_max (0..1)
}

export interface PredictionWeights {
  bayesian: number;
  recency: number;
  positional: number;
  markov: number;
  gap: number;
}

export interface PredictionAnalysisResult {
  mode: PredictionMode;
  strategy: PredictionStrategy;
  weights: PredictionWeights;
  summary: StatisticalSummary;
  topNumbers: NumberPrediction[];       // Top 30 ranked numbers
  hotNumbers: NumberPrediction[];       // Top 10 by frequency + recency
  coldNumbers: NumberPrediction[];      // Top 10 overdue
  markovNumbers: NumberPrediction[];    // Top 10 by Markov transition
  topFamilies: FamilyPrediction[];      // Top 12 Reverse/Rumble/Todd groups
  positions: PositionStats[];           // Digit distribution per slot
  brakes: DistributionBucket[];         // 0B..9B sum mod 10
  parities: DistributionBucket[];       // Odd/Even classes
  patterns: DistributionBucket[];       // Unique / Double / Triple
  recentDraws: HistoricalDraw[];        // Most recent 30 draws
  simulation: {
    trials: number;
    expectedHitsPerNum: number;
    seed: number;
    elapsedMs: number;
    maxHits: number;
    distinctHitCount: number;
  };
}

export const STRATEGY_WEIGHTS: Record<PredictionStrategy, PredictionWeights> = {
  ensemble: { bayesian: 0.24, recency: 0.16, positional: 0.24, markov: 0.20, gap: 0.16 },
  trend:    { bayesian: 0.30, recency: 0.30, positional: 0.24, markov: 0.12, gap: 0.04 },
  cold:     { bayesian: 0.16, recency: 0.06, positional: 0.20, markov: 0.12, gap: 0.46 },
};

/**
 * Standard normal upper-tail survival function P(Z >= z)
 * Abramowitz & Stegun formula 26.2.17 (max error < 7.5e-8).
 */
function normalUpperTail(z: number): number {
  if (!Number.isFinite(z)) return 0.5;
  const absZ = Math.abs(z);
  const t = 1 / (1 + 0.2316419 * absZ);
  const d = 0.3989422804014327 * Math.exp(-0.5 * absZ * absZ);
  const p =
    d *
    t *
    (0.31938153 +
      t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? Math.max(0, Math.min(1, p)) : Math.max(0, Math.min(1, 1 - p));
}

/**
 * Chi-square upper-tail p-value P(X >= chi2 | df) via Wilson-Hilferty cube-root normal transform.
 */
export function chiSquarePValue(chi2: number, df: number): number {
  if (df <= 0 || chi2 <= 0) return 1;
  const k = df;
  const x = Math.pow(chi2 / k, 1 / 3);
  const mean = 1 - 2 / (9 * k);
  const sd = Math.sqrt(2 / (9 * k));
  const z = (x - mean) / sd;
  return normalUpperTail(z);
}

function getUniquePermutations(numStr: string): string[] {
  const results = new Set<string>();
  const chars = numStr.split('');
  const permute = (arr: string[], m: string[] = []) => {
    if (arr.length === 0) {
      results.add(m.join(''));
    } else {
      for (let i = 0; i < arr.length; i++) {
        const curr = arr.slice();
        const next = curr.splice(i, 1);
        permute(curr.slice(), m.concat(next));
      }
    }
  };
  permute(chars);
  return Array.from(results).sort();
}

function canonicalFamilyKey(numStr: string): string {
  return numStr.split('').sort().join('');
}

function normalizeArray01(arr: Float64Array): Float64Array {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < arr.length; i++) {
    if (arr[i] < min) min = arr[i];
    if (arr[i] > max) max = arr[i];
  }
  const span = max - min;
  const out = new Float64Array(arr.length);
  if (span <= 1e-12) {
    out.fill(0.5);
    return out;
  }
  for (let i = 0; i < arr.length; i++) {
    out[i] = (arr[i] - min) / span;
  }
  return out;
}

function digitSumMod10(numStr: string): number {
  let s = 0;
  for (let i = 0; i < numStr.length; i++) {
    s += numStr.charCodeAt(i) - 48;
  }
  return s % 10;
}

function hashSeed(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function wilson95CI(hits: number, n: number): [number, number] {
  if (n <= 0) return [0, 0];
  const z = 1.959963984540054;
  const p = hits / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n)) / denom;
  return [Math.max(0, (center - half) * 100), Math.min(100, (center + half) * 100)];
}

export const MONTE_CARLO_TRIALS = 10000;

/**
 * Main Prediction Computation Function.
 * Accepts draws in ANY order; sorts newest-first internally and takes up to `windowSize` (default 10,000).
 */
export function runProbabilityAnalysis(
  rawDraws: HistoricalDraw[],
  mode: PredictionMode,
  strategy: PredictionStrategy = 'ensemble',
  windowSize: number = 10000,
  mcTrials: number = MONTE_CARLO_TRIALS
): PredictionAnalysisResult {
  const digitsLen = mode === '2d' ? 2 : 3;
  const M = mode === '2d' ? 100 : 1000;
  const validRe = mode === '2d' ? /^\d{2}$/ : /^\d{3}$/;
  const weights = STRATEGY_WEIGHTS[strategy];

  // Strictly anchor at current date and count backwards (never include future dates)
  const now = new Date();
  const todayLocalStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  // Clean & sort newest-first, then slice latest `windowSize` counting backwards from today
  const cleaned = rawDraws
    .filter((d) => d && validRe.test(d.number) && (!d.date || d.date <= todayLocalStr))
    .sort((a, b) => {
      const cmpDate = (b.date || '').localeCompare(a.date || '');
      if (cmpDate !== 0) return cmpDate;
      return (b.slot || '').localeCompare(a.slot || '');
    })
    .slice(0, Math.max(1, windowSize));

  const N = cleaned.length;
  const lastDraw = cleaned[0] || null;
  const dateTo = cleaned[0]?.date || '';
  const dateFrom = cleaned[N - 1]?.date || '';

  // Chronological oldest -> newest for Markov transitions
  const chrono = cleaned.slice().reverse();

  // Core counts & tracking arrays
  const counts = new Float64Array(M);
  const recencyWeighted = new Float64Array(M);
  const lastSeenIdx = new Int32Array(M).fill(-1); // index in `cleaned` (0 = most recent)
  const lastSeenDate: (string | null)[] = new Array(M).fill(null);

  const halfLife = mode === '2d' ? Math.max(60, Math.min(250, N * 0.16)) : Math.max(50, Math.min(200, N * 0.18));
  const decayLambda = Math.LN2 / halfLife;
  let totalRecencyWeight = 0;

  // Position digit counts, recency, last seen, and Markov transitions
  const posCounts: number[][] = Array.from({ length: digitsLen }, () => new Array(10).fill(0));
  const posLastSeen: number[][] = Array.from({ length: digitsLen }, () => new Array(10).fill(-1));
  const posTransitions: number[][][] = Array.from({ length: digitsLen }, () =>
    Array.from({ length: 10 }, () => new Array(10).fill(0))
  );

  // Brake & parity & pattern counts
  const brakeCounts = new Array(10).fill(0);
  const brakeTransitions: number[][] = Array.from({ length: 10 }, () => new Array(10).fill(0));
  const parityMap = new Map<string, number>();
  const patternMap = new Map<string, number>();

  // Scan newest -> oldest for exact gaps & recency decay
  for (let i = 0; i < N; i++) {
    const draw = cleaned[i];
    const val = parseInt(draw.number, 10);
    const w = Math.exp(-decayLambda * i);
    counts[val] += 1;
    recencyWeighted[val] += w;
    totalRecencyWeight += w;

    if (lastSeenIdx[val] === -1) {
      lastSeenIdx[val] = i;
      lastSeenDate[val] = draw.date || null;
    }

    const s = draw.number;
    for (let p = 0; p < digitsLen; p++) {
      const dg = s.charCodeAt(p) - 48;
      posCounts[p][dg] += 1;
      if (posLastSeen[p][dg] === -1) {
        posLastSeen[p][dg] = i;
      }
    }

    brakeCounts[digitSumMod10(s)] += 1;

    if (mode === '2d') {
      const d0 = s.charCodeAt(0) - 48;
      const d1 = s.charCodeAt(1) - 48;
      const pKey = `${d0 % 2 === 0 ? 'E' : 'O'}${d1 % 2 === 0 ? 'E' : 'O'}`;
      parityMap.set(pKey, (parityMap.get(pKey) || 0) + 1);
      const patKey = d0 === d1 ? 'double' : 'unique';
      patternMap.set(patKey, (patternMap.get(patKey) || 0) + 1);
    } else {
      const d0 = s.charCodeAt(0) - 48;
      const d1 = s.charCodeAt(1) - 48;
      const d2 = s.charCodeAt(2) - 48;
      const oddCount = (d0 % 2) + (d1 % 2) + (d2 % 2);
      parityMap.set(`O${oddCount}`, (parityMap.get(`O${oddCount}`) || 0) + 1);
      const uniq = new Set([d0, d1, d2]).size;
      const patKey = uniq === 1 ? 'triple' : uniq === 2 ? 'pair' : 'unique';
      patternMap.set(patKey, (patternMap.get(patKey) || 0) + 1);
    }
  }

  // Scan oldest -> newest for Markov transitions
  for (let i = 1; i < chrono.length; i++) {
    const prev = chrono[i - 1].number;
    const curr = chrono[i].number;
    for (let p = 0; p < digitsLen; p++) {
      const a = prev.charCodeAt(p) - 48;
      const b = curr.charCodeAt(p) - 48;
      posTransitions[p][a][b] += 1;
    }
    brakeTransitions[digitSumMod10(prev)][digitSumMod10(curr)] += 1;
  }

  // Dirichlet prior pseudo-count (Empirical Bayes smoothing)
  const alphaBayes = mode === '2d' ? 2.5 : 1.5;
  const alphaPos = 2.0;
  const alphaMarkov = 3.0;
  const alphaBrake = 2.0;

  // Precompute positional marginal probabilities & Markov probabilities from last draw
  const lastStr = lastDraw?.number || (mode === '2d' ? '00' : '000');
  const lastBrake = digitSumMod10(lastStr);

  const posMarginal: number[][] = Array.from({ length: digitsLen }, (_, p) =>
    posCounts[p].map((c) => (c + alphaPos) / (N + 10 * alphaPos))
  );

  const posMarkovNext: number[][] = Array.from({ length: digitsLen }, (_, p) => {
    const prevDigit = lastStr.charCodeAt(p) - 48;
    const row = posTransitions[p][prevDigit];
    const rowSum = row.reduce((a, b) => a + b, 0);
    return row.map((c) => (c + alphaMarkov) / (rowSum + 10 * alphaMarkov));
  });

  const brakeRow = brakeTransitions[lastBrake];
  const brakeRowSum = brakeRow.reduce((a, b) => a + b, 0);
  const brakeNextProb = brakeRow.map((c) => (c + alphaBrake) / (brakeRowSum + 10 * alphaBrake));

  // Build raw probability / score arrays across all M numbers
  const rawBayes = new Float64Array(M);
  const rawRecency = new Float64Array(M);
  const rawPos = new Float64Array(M);
  const rawMarkov = new Float64Array(M);
  const rawGap = new Float64Array(M);

  const recencyPrior = 0.025 * totalRecencyWeight / M;
  const expectedPerNum = N / M;
  const sdPerNum = Math.sqrt(Math.max(1e-9, N * (1 / M) * (1 - 1 / M)));

  for (let val = 0; val < M; val++) {
    const s = String(val).padStart(digitsLen, '0');
    rawBayes[val] = (counts[val] + alphaBayes) / (N + M * alphaBayes);
    rawRecency[val] =
      (recencyWeighted[val] + recencyPrior) / (totalRecencyWeight + recencyPrior * M);

    let pPos = 1;
    let pMk = 1;
    for (let p = 0; p < digitsLen; p++) {
      const dg = s.charCodeAt(p) - 48;
      pPos *= posMarginal[p][dg];
      pMk *= posMarkovNext[p][dg];
    }
    rawPos[val] = pPos;
    // Blend positional Markov transition with brake/sum transition (80/20)
    rawMarkov[val] = 0.8 * pMk + 0.2 * (brakeNextProb[digitSumMod10(s)] / (M / 10));

    const gap = lastSeenIdx[val] === -1 ? N : lastSeenIdx[val];
    rawGap[val] = 1 - Math.pow(1 - 1 / M, gap + 1);
  }

  // Normalize each probability distribution to sum to 1 (for clean posterior probability blend)
  const normProb = (arr: Float64Array): Float64Array => {
    let sum = 0;
    for (let i = 0; i < arr.length; i++) sum += arr[i];
    const out = new Float64Array(arr.length);
    const inv = sum > 0 ? 1 / sum : 1 / arr.length;
    for (let i = 0; i < arr.length; i++) out[i] = arr[i] * inv;
    return out;
  };

  const pBayesDist = normProb(rawBayes);
  const pRecencyDist = normProb(rawRecency);
  const pPosDist = normProb(rawPos);
  const pMarkovDist = normProb(rawMarkov);
  const pGapDist = normProb(rawGap);

  const nBayes = normalizeArray01(rawBayes);
  const nRecency = normalizeArray01(rawRecency);
  const nPos = normalizeArray01(rawPos);
  const nMarkov = normalizeArray01(rawMarkov);
  const nGap = normalizeArray01(rawGap);

  // Build blended posterior distribution and run deterministic 10,000-trial Monte Carlo simulation
  const probCombinedArr = new Float64Array(M);
  const cdfArr = new Float64Array(M);
  let cdfRunning = 0;
  for (let val = 0; val < M; val++) {
    const p =
      weights.bayesian * pBayesDist[val] +
      weights.recency * pRecencyDist[val] +
      weights.positional * pPosDist[val] +
      weights.markov * pMarkovDist[val] +
      weights.gap * pGapDist[val];
    probCombinedArr[val] = p;
    cdfRunning += p;
    cdfArr[val] = cdfRunning;
  }
  if (cdfRunning > 0) {
    for (let val = 0; val < M; val++) {
      cdfArr[val] /= cdfRunning;
    }
    cdfArr[M - 1] = 1;
  }

  const mcStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const seedStr = `${mode}|${strategy}|${N}|${lastDraw?.date || ''}|${lastDraw?.number || ''}`;
  const seed = hashSeed(seedStr);
  const rng = mulberry32(seed);
  const mcCounts = new Int32Array(M);
  const safeTrials = Math.max(100, mcTrials);
  for (let t = 0; t < safeTrials; t++) {
    const u = rng();
    // Binary search CDF for O(log M) exact discrete draw
    let lo = 0;
    let hi = M - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (cdfArr[mid] < u) lo = mid + 1;
      else hi = mid;
    }
    mcCounts[lo] += 1;
  }
  const mcElapsedMs =
    Math.round(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - mcStart) * 10) / 10;

  let mcMaxHits = 0;
  let mcDistinctHitCount = 0;
  for (let val = 0; val < M; val++) {
    if (mcCounts[val] > 0) mcDistinctHitCount++;
    if (mcCounts[val] > mcMaxHits) mcMaxHits = mcCounts[val];
  }

  const uniformPct = 100 / M;
  const allPredictions: NumberPrediction[] = [];
  let maxGapObserved = 0;
  let uniqueSeenCount = 0;

  for (let val = 0; val < M; val++) {
    const s = String(val).padStart(digitsLen, '0');
    const c = counts[val];
    if (c > 0) uniqueSeenCount++;
    const gap = lastSeenIdx[val] === -1 ? N : lastSeenIdx[val];
    if (gap > maxGapObserved) maxGapObserved = gap;

    const probCombined = probCombinedArr[val];

    const score01 =
      weights.bayesian * nBayes[val] +
      weights.recency * nRecency[val] +
      weights.positional * nPos[val] +
      weights.markov * nMarkov[val] +
      weights.gap * nGap[val];

    const probPct = probCombined * 100;
    const zScore = (c - expectedPerNum) / sdPerNum;

    let tag: NumberPrediction['tag'] = 'balanced';
    if (nGap[val] >= 0.85 && nRecency[val] < 0.35) tag = 'cold';
    else if (nRecency[val] >= 0.72 && nBayes[val] >= 0.65) tag = 'hot';
    else if (nMarkov[val] >= 0.78) tag = 'markov';

    const mcHits = mcCounts[val];
    const [mcCiLowPct, mcCiHighPct] = wilson95CI(mcHits, safeTrials);

    allPredictions.push({
      number: s,
      rank: 0,
      score: Math.round(score01 * 1000) / 10,
      probabilityPct: probPct,
      edgeRatio: uniformPct > 0 ? probPct / uniformPct : 1,
      count: c,
      expectedCount: expectedPerNum,
      zScore,
      gap,
      overduePct: rawGap[val] * 100,
      brake: digitSumMod10(s),
      lastSeenDate: lastSeenDate[val],
      tag,
      factors: {
        bayesian: nBayes[val],
        recency: nRecency[val],
        positional: nPos[val],
        markov: nMarkov[val],
        gap: nGap[val],
      },
      mcHits,
      mcPct: (mcHits / safeTrials) * 100,
      mcCiLowPct,
      mcCiHighPct,
    });
  }

  const topNumbers = allPredictions
    .slice()
    .sort((a, b) => b.probabilityPct - a.probabilityPct || b.score - a.score)
    .slice(0, 30)
    .map((it, idx) => ({ ...it, rank: idx + 1 }));

  const hotNumbers = allPredictions
    .slice()
    .sort(
      (a, b) =>
        b.factors.recency * 0.6 +
        b.factors.bayesian * 0.4 -
        (a.factors.recency * 0.6 + a.factors.bayesian * 0.4)
    )
    .slice(0, 10)
    .map((it, idx) => ({ ...it, rank: idx + 1 }));

  const coldNumbers = allPredictions
    .slice()
    .sort((a, b) => b.gap - a.gap || a.count - b.count)
    .slice(0, 10)
    .map((it, idx) => ({ ...it, rank: idx + 1 }));

  const markovNumbers = allPredictions
    .slice()
    .sort((a, b) => b.factors.markov - a.factors.markov || b.probabilityPct - a.probabilityPct)
    .slice(0, 10)
    .map((it, idx) => ({ ...it, rank: idx + 1 }));

  // Unordered Family / Reverse / Rumble (ပတ်လည် / Todd) aggregation
  const familyMap = new Map<
    string,
    {
      perms: string[];
      count: number;
      probSum: number;
      minGap: number;
      scoreSum: number;
    }
  >();

  for (const pred of allPredictions) {
    const key = canonicalFamilyKey(pred.number);
    let entry = familyMap.get(key);
    if (!entry) {
      entry = { perms: [], count: 0, probSum: 0, minGap: pred.gap, scoreSum: 0 };
      familyMap.set(key, entry);
    }
    entry.perms.push(pred.number);
    entry.count += pred.count;
    entry.probSum += pred.probabilityPct;
    if (pred.gap < entry.minGap) entry.minGap = pred.gap;
    entry.scoreSum += pred.score;
  }

  const topFamilies: FamilyPrediction[] = Array.from(familyMap.entries())
    .map(([key, e]) => {
      const permCount = e.perms.length;
      const theoreticalPct = (permCount / M) * 100;
      return {
        key,
        display: e.perms[0] || key,
        permutations: getUniquePermutations(key),
        permCount,
        count: e.count,
        expectedCount: (N * permCount) / M,
        probabilityPct: e.probSum,
        theoreticalPct,
        gap: e.minGap,
        score: theoreticalPct > 0 ? Math.min(100, (e.probSum / theoreticalPct) * 50) : 50,
      };
    })
    // Rank by posterior probability edge normalized softly by size so doubles don't always sink to bottom
    .sort((a, b) => b.probabilityPct - a.probabilityPct)
    .slice(0, 12);

  // Positional digit stats + Chi-Square + Shannon Entropy
  const posLabels =
    mode === '2d'
      ? ['ထိပ်စီး (Head / 10s)', 'နောက်ပိတ် (Tail / 1s)']
      : ['ရာဂဏန်း (100s)', 'ဆယ်ဂဏန်း (10s)', 'ခုဂဏန်း (1s)'];

  const expectedDigitCount = N / 10;
  const sdDigit = Math.sqrt(Math.max(1e-9, N * 0.1 * 0.9));
  let entropyRatioSum = 0;

  const positions: PositionStats[] = Array.from({ length: digitsLen }, (_, p) => {
    let chi2 = 0;
    let entropy = 0;
    const digits: DigitStat[] = [];

    for (let d = 0; d <= 9; d++) {
      const c = posCounts[p][d];
      const pct = N > 0 ? (c / N) * 100 : 10;
      const prob = N > 0 ? c / N : 0.1;
      if (prob > 0) entropy -= prob * Math.log2(prob);
      if (expectedDigitCount > 0) {
        chi2 += Math.pow(c - expectedDigitCount, 2) / expectedDigitCount;
      }
      digits.push({
        digit: String(d),
        count: c,
        probabilityPct: pct,
        expectedPct: 10,
        zScore: (c - expectedDigitCount) / sdDigit,
        gap: posLastSeen[p][d] === -1 ? N : posLastSeen[p][d],
        markovNextPct: posMarkovNext[p][d] * 100,
      });
    }

    const maxEntropy = Math.log2(10);
    entropyRatioSum += maxEntropy > 0 ? entropy / maxEntropy : 1;

    return {
      label: posLabels[p],
      chiSquare: chi2,
      pValue: chiSquarePValue(chi2, 9),
      entropyBits: entropy,
      maxEntropyBits: maxEntropy,
      lastDigit: lastStr[p] || '0',
      digits,
    };
  });

  // Overall Chi-square uniformity test across M numbers
  let chi2Overall = 0;
  if (expectedPerNum > 0) {
    for (let val = 0; val < M; val++) {
      chi2Overall += Math.pow(counts[val] - expectedPerNum, 2) / expectedPerNum;
    }
  }
  const dfOverall = M - 1;
  const pValueOverall = chiSquarePValue(chi2Overall, dfOverall);

  // Brake / Sum mod 10 distribution
  const brakes: DistributionBucket[] = Array.from({ length: 10 }, (_, b) => {
    const c = brakeCounts[b];
    const pct = N > 0 ? (c / N) * 100 : 10;
    return {
      key: `${b}B`,
      label: `${b}B`,
      count: c,
      pct,
      expectedPct: 10,
      zScore: (c - expectedDigitCount) / sdDigit,
    };
  });

  // Parity distribution
  const parities: DistributionBucket[] =
    mode === '2d'
      ? [
          { key: 'EE', label: 'စုံစုံ (EE)', exp: 0.25 },
          { key: 'OO', label: 'မမ (OO)', exp: 0.25 },
          { key: 'EO', label: 'စုံမ (EO)', exp: 0.25 },
          { key: 'OE', label: 'မစုံ (OE)', exp: 0.25 },
        ].map((def) => {
          const c = parityMap.get(def.key) || 0;
          const sd = Math.sqrt(Math.max(1e-9, N * def.exp * (1 - def.exp)));
          return {
            key: def.key,
            label: def.label,
            count: c,
            pct: N > 0 ? (c / N) * 100 : def.exp * 100,
            expectedPct: def.exp * 100,
            zScore: (c - N * def.exp) / sd,
          };
        })
      : [
          { key: 'O0', label: 'စုံ ၃ လုံး (0 Odd)', exp: 0.125 },
          { key: 'O1', label: 'မ ၁ / စုံ ၂ (1 Odd)', exp: 0.375 },
          { key: 'O2', label: 'မ ၂ / စုံ ၁ (2 Odd)', exp: 0.375 },
          { key: 'O3', label: 'မ ၃ လုံး (3 Odd)', exp: 0.125 },
        ].map((def) => {
          const c = parityMap.get(def.key) || 0;
          const sd = Math.sqrt(Math.max(1e-9, N * def.exp * (1 - def.exp)));
          return {
            key: def.key,
            label: def.label,
            count: c,
            pct: N > 0 ? (c / N) * 100 : def.exp * 100,
            expectedPct: def.exp * 100,
            zScore: (c - N * def.exp) / sd,
          };
        });

  // Structural pattern distribution
  const patterns: DistributionBucket[] =
    mode === '2d'
      ? [
          { key: 'unique', label: 'မတူဂဏန်း (Non-double)', exp: 0.9 },
          { key: 'double', label: 'အပူး (Doubles 00-99)', exp: 0.1 },
        ].map((def) => {
          const c = patternMap.get(def.key) || 0;
          const sd = Math.sqrt(Math.max(1e-9, N * def.exp * (1 - def.exp)));
          return {
            key: def.key,
            label: def.label,
            count: c,
            pct: N > 0 ? (c / N) * 100 : def.exp * 100,
            expectedPct: def.exp * 100,
            zScore: (c - N * def.exp) / sd,
          };
        })
      : [
          { key: 'unique', label: '၃ လုံးမတူ (6-way)', exp: 0.72 },
          { key: 'pair', label: '၂ လုံးတူ (3-way Pair)', exp: 0.27 },
          { key: 'triple', label: '၃ လုံးတူ (Triple)', exp: 0.01 },
        ].map((def) => {
          const c = patternMap.get(def.key) || 0;
          const sd = Math.sqrt(Math.max(1e-9, N * def.exp * (1 - def.exp)));
          return {
            key: def.key,
            label: def.label,
            count: c,
            pct: N > 0 ? (c / N) * 100 : def.exp * 100,
            expectedPct: def.exp * 100,
            zScore: (c - N * def.exp) / sd,
          };
        });

  const expectedUniqueCount = M * (1 - Math.pow(1 - 1 / M, N));

  return {
    mode,
    strategy,
    weights,
    summary: {
      sampleSize: N,
      spaceSize: M,
      dateFrom,
      dateTo,
      lastDraw,
      uniqueSeenCount,
      expectedUniqueCount,
      chiSquareOverall: chi2Overall,
      dfOverall,
      pValueOverall,
      isConsistentWithRandom: pValueOverall >= 0.05,
      avgGap: M,
      maxGapObserved,
      meanEntropyRatio: digitsLen > 0 ? entropyRatioSum / digitsLen : 1,
    },
    topNumbers,
    hotNumbers,
    coldNumbers,
    markovNumbers,
    topFamilies,
    positions,
    brakes,
    parities,
    patterns,
    recentDraws: cleaned.slice(0, 30),
    simulation: {
      trials: safeTrials,
      expectedHitsPerNum: safeTrials / M,
      seed,
      elapsedMs: mcElapsedMs,
      maxHits: mcMaxHits,
      distinctHitCount: mcDistinctHitCount,
    },
  };
}
