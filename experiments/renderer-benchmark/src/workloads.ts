import {
  layoutParallel,
  prepareDataset,
  validateDataset,
  type AnnotationFeature,
  type AnchorObservation,
  type AnchorPair,
  type Membership,
  type ParallelGeometry,
  type ReferenceSequence,
  type SyntenyBlock,
  type SyntenyDataset,
} from "@synvista/core";
import { buildRepresentativeProbes } from "./oracle.js";
import type {
  ActionTraceStep,
  DotCloudData,
  PanZoomFrame,
  ProbePoint,
  WorkloadBundle,
  WorkloadScenarioSpec,
} from "./types.js";

/**
 * Deterministic Mulberry32 PRNG returning numbers in [0, 1).
 */
export function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Pure-JS FIPS 180-4 SHA-256 (works identically in Node and browser without node:crypto)
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function sha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  const hiBits = Math.floor(bitLen / 0x100000000);
  const loBits = bitLen >>> 0;
  view.setUint32(paddedLen - 8, hiBits, false);
  view.setUint32(paddedLen - 4, loBits, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  const rotr = (x: number, n: number): number => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15]!, 7) ^ rotr(w[i - 15]!, 18) ^ (w[i - 15]! >>> 3);
      const s1 = rotr(w[i - 2]!, 17) ^ rotr(w[i - 2]!, 19) ^ (w[i - 2]! >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i]! + w[i]!) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7].map((v) => v.toString(16).padStart(8, "0")).join("");
}

export function computeDatasetSha256(dataset: SyntenyDataset): string {
  return sha256Hex(JSON.stringify(dataset));
}

export const SCENARIO_CATALOG: readonly WorkloadScenarioSpec[] = Object.freeze([
  {
    id: "main-1000",
    label: "Main S4 1,000-ribbon acceptance (40/40/20, 10 seqs/role, seeded overlap)",
    kind: "synthetic",
    seed: 20261206,
    ribbonCount: 1000,
    forwardFraction: 0.4,
    reverseFraction: 0.4,
    unknownFraction: 0.2,
    sequencesPerRole: 10,
    overlapDensity: "seeded",
    thinSpans: false,
    payloadMultiplier: 1,
    dpr: 2,
    width: 800,
    height: 400,
  },
  {
    id: "main-1000-adversarial",
    label: "Adversarial thin/high-overlap 1,000-ribbon variant",
    kind: "synthetic",
    seed: 20261207,
    ribbonCount: 1000,
    forwardFraction: 0.4,
    reverseFraction: 0.4,
    unknownFraction: 0.2,
    sequencesPerRole: 10,
    overlapDensity: "adversarial-high",
    thinSpans: true,
    payloadMultiplier: 1,
    dpr: 2,
    width: 800,
    height: 400,
  },
  {
    id: "synth-100-cross0",
    label: "Synthetic 100 ribbons, 0% reverse crossing",
    kind: "synthetic",
    seed: 10000,
    ribbonCount: 100,
    forwardFraction: 0.8,
    reverseFraction: 0.0,
    unknownFraction: 0.2,
    sequencesPerRole: 5,
    overlapDensity: "seeded",
    thinSpans: false,
    payloadMultiplier: 1,
    dpr: 2,
    width: 800,
    height: 400,
  },
  {
    id: "synth-100-cross50",
    label: "Synthetic 100 ribbons, 50% reverse crossing",
    kind: "synthetic",
    seed: 10050,
    ribbonCount: 100,
    forwardFraction: 0.4,
    reverseFraction: 0.5,
    unknownFraction: 0.1,
    sequencesPerRole: 5,
    overlapDensity: "seeded",
    thinSpans: false,
    payloadMultiplier: 1,
    dpr: 2,
    width: 800,
    height: 400,
  },
  {
    id: "synth-100-cross100",
    label: "Synthetic 100 ribbons, 100% reverse crossing",
    kind: "synthetic",
    seed: 10100,
    ribbonCount: 100,
    forwardFraction: 0.0,
    reverseFraction: 1.0,
    unknownFraction: 0.0,
    sequencesPerRole: 5,
    overlapDensity: "seeded",
    thinSpans: false,
    payloadMultiplier: 1,
    dpr: 2,
    width: 800,
    height: 400,
  },
  {
    id: "synth-1000-cross0",
    label: "Synthetic 1,000 ribbons, 0% reverse crossing",
    kind: "synthetic",
    seed: 100000,
    ribbonCount: 1000,
    forwardFraction: 0.8,
    reverseFraction: 0.0,
    unknownFraction: 0.2,
    sequencesPerRole: 10,
    overlapDensity: "seeded",
    thinSpans: false,
    payloadMultiplier: 1,
    dpr: 2,
    width: 800,
    height: 400,
  },
  {
    id: "synth-1000-cross50",
    label: "Synthetic 1,000 ribbons, 50% reverse crossing",
    kind: "synthetic",
    seed: 100050,
    ribbonCount: 1000,
    forwardFraction: 0.4,
    reverseFraction: 0.5,
    unknownFraction: 0.1,
    sequencesPerRole: 10,
    overlapDensity: "seeded",
    thinSpans: false,
    payloadMultiplier: 1,
    dpr: 2,
    width: 800,
    height: 400,
  },
  {
    id: "synth-1000-cross100",
    label: "Synthetic 1,000 ribbons, 100% reverse crossing",
    kind: "synthetic",
    seed: 100100,
    ribbonCount: 1000,
    forwardFraction: 0.0,
    reverseFraction: 1.0,
    unknownFraction: 0.0,
    sequencesPerRole: 10,
    overlapDensity: "seeded",
    thinSpans: false,
    payloadMultiplier: 1,
    dpr: 2,
    width: 800,
    height: 400,
  },
  {
    id: "synth-10000-cross0",
    label: "Synthetic 10,000 ribbons, 0% reverse crossing",
    kind: "synthetic",
    seed: 1000000,
    ribbonCount: 10000,
    forwardFraction: 0.8,
    reverseFraction: 0.0,
    unknownFraction: 0.2,
    sequencesPerRole: 10,
    overlapDensity: "seeded",
    thinSpans: false,
    payloadMultiplier: 1,
    dpr: 2,
    width: 800,
    height: 400,
  },
  {
    id: "synth-10000-cross50",
    label: "Synthetic 10,000 ribbons, 50% reverse crossing",
    kind: "synthetic",
    seed: 1000050,
    ribbonCount: 10000,
    forwardFraction: 0.4,
    reverseFraction: 0.5,
    unknownFraction: 0.1,
    sequencesPerRole: 10,
    overlapDensity: "seeded",
    thinSpans: false,
    payloadMultiplier: 1,
    dpr: 2,
    width: 800,
    height: 400,
  },
  {
    id: "synth-10000-cross100",
    label: "Synthetic 10,000 ribbons, 100% reverse crossing",
    kind: "synthetic",
    seed: 1000100,
    ribbonCount: 10000,
    forwardFraction: 0.0,
    reverseFraction: 1.0,
    unknownFraction: 0.0,
    sequencesPerRole: 10,
    overlapDensity: "seeded",
    thinSpans: false,
    payloadMultiplier: 1,
    dpr: 2,
    width: 800,
    height: 400,
  },
  {
    id: "edge-cases",
    label:
      "Edge cases: forward/reverse/unknown, coincident endpoints, 2^40 + 1-bp subpixel, unavailable extent",
    kind: "synthetic",
    seed: 424242,
    ribbonCount: 10,
    forwardFraction: 0.4,
    reverseFraction: 0.3,
    unknownFraction: 0.3,
    sequencesPerRole: 3,
    overlapDensity: "low",
    thinSpans: true,
    payloadMultiplier: 1,
    dpr: 2,
    width: 800,
    height: 400,
    includeEdgeCases: true,
  },
  {
    id: "empty-dataset",
    label: "Empty blocks dataset (valid sequences, 0 blocks)",
    kind: "synthetic",
    seed: 1,
    ribbonCount: 0,
    forwardFraction: 0,
    reverseFraction: 0,
    unknownFraction: 0,
    sequencesPerRole: 2,
    overlapDensity: "low",
    thinSpans: false,
    payloadMultiplier: 1,
    dpr: 2,
    width: 800,
    height: 400,
    emptyBlocks: true,
  },
  {
    id: "block-only-dataset",
    label: "Block-only dataset (0 features/pairs/observations, eligible blocks)",
    kind: "synthetic",
    seed: 2,
    ribbonCount: 12,
    forwardFraction: 0.5,
    reverseFraction: 0.25,
    unknownFraction: 0.25,
    sequencesPerRole: 2,
    overlapDensity: "low",
    thinSpans: false,
    payloadMultiplier: 1,
    dpr: 2,
    width: 800,
    height: 400,
    blockOnly: true,
  },
  {
    id: "payload-1x",
    label: "Fixed 1,000-ribbon geometry with 1x biological payload",
    kind: "synthetic",
    seed: 777001,
    ribbonCount: 1000,
    forwardFraction: 0.4,
    reverseFraction: 0.4,
    unknownFraction: 0.2,
    sequencesPerRole: 10,
    overlapDensity: "seeded",
    thinSpans: false,
    payloadMultiplier: 1,
    dpr: 2,
    width: 800,
    height: 400,
  },
  {
    id: "payload-10x",
    label: "Fixed 1,000-ribbon geometry with 10x biological payload",
    kind: "synthetic",
    seed: 777001,
    ribbonCount: 1000,
    forwardFraction: 0.4,
    reverseFraction: 0.4,
    unknownFraction: 0.2,
    sequencesPerRole: 10,
    overlapDensity: "seeded",
    thinSpans: false,
    payloadMultiplier: 10,
    dpr: 2,
    width: 800,
    height: 400,
  },
  {
    id: "ref-compact-eligible-reverse-unequal",
    label: "Compact reference: eligible-reverse-unequal (referenceFiltered)",
    kind: "reference-compact",
    seed: 0,
    ribbonCount: 1,
    forwardFraction: 0,
    reverseFraction: 1,
    unknownFraction: 0,
    sequencesPerRole: 1,
    overlapDensity: "low",
    thinSpans: false,
    payloadMultiplier: 1,
    dpr: 2,
    width: 800,
    height: 400,
    compactCaseId: "eligible-reverse-unequal",
    compactVariant: "referenceFiltered",
  },
  {
    id: "ref-compact-scores-overlap",
    label: "Compact reference: scores-overlap (unfiltered)",
    kind: "reference-compact",
    seed: 0,
    ribbonCount: 1,
    forwardFraction: 1,
    reverseFraction: 0,
    unknownFraction: 0,
    sequencesPerRole: 2,
    overlapDensity: "low",
    thinSpans: false,
    payloadMultiplier: 1,
    dpr: 2,
    width: 800,
    height: 400,
    compactCaseId: "scores-overlap",
    compactVariant: "unfiltered",
  },
  {
    id: "ref-compact-scope-mapping",
    label: "Compact reference: scope-mapping (unfiltered)",
    kind: "reference-compact",
    seed: 0,
    ribbonCount: 4,
    forwardFraction: 0.25,
    reverseFraction: 0,
    unknownFraction: 0.75,
    sequencesPerRole: 3,
    overlapDensity: "low",
    thinSpans: false,
    payloadMultiplier: 1,
    dpr: 2,
    width: 800,
    height: 400,
    compactCaseId: "scope-mapping",
    compactVariant: "unfiltered",
  },
  {
    id: "ref-compact-block-only",
    label: "Compact reference: block-only (unfiltered)",
    kind: "reference-compact",
    seed: 0,
    ribbonCount: 2,
    forwardFraction: 0,
    reverseFraction: 0,
    unknownFraction: 1,
    sequencesPerRole: 1,
    overlapDensity: "low",
    thinSpans: false,
    payloadMultiplier: 1,
    dpr: 2,
    width: 800,
    height: 400,
    compactCaseId: "block-only",
    compactVariant: "unfiltered",
  },
  {
    id: "ref-compact-empty-anchors",
    label: "Compact reference: empty-anchors (unfiltered)",
    kind: "reference-compact",
    seed: 0,
    ribbonCount: 0,
    forwardFraction: 0,
    reverseFraction: 0,
    unknownFraction: 0,
    sequencesPerRole: 2,
    overlapDensity: "low",
    thinSpans: false,
    payloadMultiplier: 1,
    dpr: 2,
    width: 800,
    height: 400,
    compactCaseId: "empty-anchors",
    compactVariant: "unfiltered",
  },
  {
    id: "ref-full-filtered",
    label: "Full reference A. thaliana x A. lyrata (referenceFiltered, 72 blocks)",
    kind: "reference-full",
    seed: 0,
    ribbonCount: 72,
    forwardFraction: 44 / 72,
    reverseFraction: 28 / 72,
    unknownFraction: 0,
    sequencesPerRole: 5,
    overlapDensity: "seeded",
    thinSpans: false,
    payloadMultiplier: 1,
    dpr: 2,
    width: 800,
    height: 400,
    fullVariant: "referenceFiltered",
  },
  {
    id: "ref-full-unfiltered",
    label: "Full reference A. thaliana x A. lyrata (unfiltered, 140 blocks)",
    kind: "reference-full",
    seed: 0,
    ribbonCount: 140,
    forwardFraction: 84 / 140,
    reverseFraction: 56 / 140,
    unknownFraction: 0,
    sequencesPerRole: 5,
    overlapDensity: "seeded",
    thinSpans: false,
    payloadMultiplier: 1,
    dpr: 2,
    width: 800,
    height: 400,
    fullVariant: "unfiltered",
  },
]);

export function getScenarioSpec(scenarioId: string): WorkloadScenarioSpec {
  const spec = SCENARIO_CATALOG.find((s) => s.id === scenarioId);
  if (!spec) {
    throw new Error(`Unknown workload scenario: ${scenarioId}`);
  }
  return spec;
}

function buildEdgeCasesDataset(spec: WorkloadScenarioSpec): SyntenyDataset {
  const hugeOffset = 2 ** 40;
  const srcId = "src-edge-cases";
  const querySeqIds = ["chrQ1", "chrQ_huge_offset_data_extent", "chrQ_unavailable"];
  const subjectSeqIds = ["chrS1", "chrS_huge_offset_data_extent", "chrS_unavailable"];

  const sequences: ReferenceSequence[] = [
    { assemblyId: "asm-q", id: "chrQ1", label: "Q1 (full-length 100kb)", length: 100_000 },
    {
      assemblyId: "asm-q",
      id: "chrQ_huge_offset_data_extent",
      label: "Query_Sequence_With_Very_Long_Biological_Annotation_Label_v2",
      length: null,
    },
    { assemblyId: "asm-q", id: "chrQ_unavailable", label: "Q_Unavail", length: null },
    { assemblyId: "asm-s", id: "chrS1", label: "S1 (full-length 100kb)", length: 100_000 },
    {
      assemblyId: "asm-s",
      id: "chrS_huge_offset_data_extent",
      label: "Subject_Sequence_With_Very_Long_Biological_Annotation_Label_v2",
      length: null,
    },
    { assemblyId: "asm-s", id: "chrS_unavailable", label: "S_Unavail", length: null },
  ];

  const blocks: SyntenyBlock[] = [
    // 0: occluded inner block
    {
      id: "edge-00-occluded",
      query: { sequence: { assemblyId: "asm-q", sequenceId: "chrQ1" }, start: 12_000, end: 18_000 },
      subject: {
        sequence: { assemblyId: "asm-s", sequenceId: "chrS1" },
        start: 12_000,
        end: 18_000,
      },
      orientation: "forward",
      membershipCoverage: "unavailable",
      sourceIds: [srcId],
      metrics: [],
    },
    // 1: covering forward block
    {
      id: "edge-01-forward-cover",
      query: { sequence: { assemblyId: "asm-q", sequenceId: "chrQ1" }, start: 5_000, end: 25_000 },
      subject: {
        sequence: { assemblyId: "asm-s", sequenceId: "chrS1" },
        start: 5_000,
        end: 25_000,
      },
      orientation: "forward",
      membershipCoverage: "unavailable",
      sourceIds: [srcId],
      metrics: [],
    },
    // 2: coincident endpoint at 25_000 (reverse crossing lobes)
    {
      id: "edge-02-coincident-reverse",
      query: { sequence: { assemblyId: "asm-q", sequenceId: "chrQ1" }, start: 25_000, end: 50_000 },
      subject: {
        sequence: { assemblyId: "asm-s", sequenceId: "chrS1" },
        start: 25_000,
        end: 50_000,
      },
      orientation: "reverse",
      membershipCoverage: "unavailable",
      sourceIds: [srcId],
      metrics: [],
    },
    // 3: unknown orientation envelope
    {
      id: "edge-03-unknown",
      query: { sequence: { assemblyId: "asm-q", sequenceId: "chrQ1" }, start: 52_000, end: 72_000 },
      subject: {
        sequence: { assemblyId: "asm-s", sequenceId: "chrS1" },
        start: 55_000,
        end: 75_000,
      },
      orientation: "unknown",
      membershipCoverage: "unavailable",
      sourceIds: [srcId],
      metrics: [],
    },
    // 4: cross-sequence reverse
    {
      id: "edge-04-cross-seq-reverse",
      query: { sequence: { assemblyId: "asm-q", sequenceId: "chrQ1" }, start: 75_000, end: 90_000 },
      subject: {
        sequence: { assemblyId: "asm-s", sequenceId: "chrS_huge_offset_data_extent" },
        start: hugeOffset + 1_000,
        end: hugeOffset + 15_000,
      },
      orientation: "reverse",
      membershipCoverage: "unavailable",
      sourceIds: [srcId],
      metrics: [],
    },
    // 5: 1-bp subpixel span on normal sequence
    {
      id: "edge-05-subpixel-1bp",
      query: { sequence: { assemblyId: "asm-q", sequenceId: "chrQ1" }, start: 95_000, end: 95_001 },
      subject: {
        sequence: { assemblyId: "asm-s", sequenceId: "chrS1" },
        start: 95_000,
        end: 95_001,
      },
      orientation: "forward",
      membershipCoverage: "unavailable",
      sourceIds: [srcId],
      metrics: [],
    },
    // 6: huge offset forward base anchor (establishes 50kb data extent at 2**40)
    {
      id: "edge-06-huge-forward",
      query: {
        sequence: { assemblyId: "asm-q", sequenceId: "chrQ_huge_offset_data_extent" },
        start: hugeOffset + 1_000,
        end: hugeOffset + 20_000,
      },
      subject: {
        sequence: { assemblyId: "asm-s", sequenceId: "chrS_huge_offset_data_extent" },
        start: hugeOffset + 1_000,
        end: hugeOffset + 20_000,
      },
      orientation: "forward",
      membershipCoverage: "unavailable",
      sourceIds: [srcId],
      metrics: [],
    },
    // 7: huge offset 1-bp subpixel block at 2**40 + 25_000
    {
      id: "edge-07-huge-1bp-subpixel",
      query: {
        sequence: { assemblyId: "asm-q", sequenceId: "chrQ_huge_offset_data_extent" },
        start: hugeOffset + 25_000,
        end: hugeOffset + 25_001,
      },
      subject: {
        sequence: { assemblyId: "asm-s", sequenceId: "chrS_huge_offset_data_extent" },
        start: hugeOffset + 25_000,
        end: hugeOffset + 25_001,
      },
      orientation: "unknown",
      membershipCoverage: "unavailable",
      sourceIds: [srcId],
      metrics: [],
    },
    // 8: huge offset reverse crossing block
    {
      id: "edge-08-huge-reverse",
      query: {
        sequence: { assemblyId: "asm-q", sequenceId: "chrQ_huge_offset_data_extent" },
        start: hugeOffset + 30_000,
        end: hugeOffset + 45_000,
      },
      subject: {
        sequence: { assemblyId: "asm-s", sequenceId: "chrS_huge_offset_data_extent" },
        start: hugeOffset + 30_000,
        end: hugeOffset + 45_000,
      },
      orientation: "reverse",
      membershipCoverage: "unavailable",
      sourceIds: [srcId],
      metrics: [],
    },
    // 9: huge offset unknown ending at 51_000
    {
      id: "edge-09-huge-unknown",
      query: {
        sequence: { assemblyId: "asm-q", sequenceId: "chrQ_huge_offset_data_extent" },
        start: hugeOffset + 45_000,
        end: hugeOffset + 51_000,
      },
      subject: {
        sequence: { assemblyId: "asm-s", sequenceId: "chrS_huge_offset_data_extent" },
        start: hugeOffset + 45_000,
        end: hugeOffset + 51_000,
      },
      orientation: "unknown",
      membershipCoverage: "unavailable",
      sourceIds: [srcId],
      metrics: [],
    },
  ];

  return {
    schemaVersion: "0.1.0",
    datasetId: spec.id,
    revision: `rev-seed-${spec.seed}`,
    coordinateSystem: "zero-based-half-open",
    comparison: {
      query: { assemblyId: "asm-q", annotationSetId: "ann-q", sequenceIds: querySeqIds },
      subject: { assemblyId: "asm-s", annotationSetId: "ann-s", sequenceIds: subjectSeqIds },
    },
    assemblies: [
      { id: "asm-q", label: "Query Synthetic Assembly", accession: null },
      { id: "asm-s", label: "Subject Synthetic Assembly", accession: null },
    ],
    sequences,
    annotationSets: [
      { id: "ann-q", assemblyId: "asm-q", label: "Query Annotations", version: "1.0" },
      { id: "ann-s", assemblyId: "asm-s", label: "Subject Annotations", version: "1.0" },
    ],
    features: [],
    anchorPairs: [],
    observations: [],
    blocks,
    memberships: [],
    sources: [
      {
        id: srcId,
        kind: "synthetic",
        label: spec.label,
        uri: null,
        sha256: null,
        producer: { name: "@synvista-experiment/renderer-benchmark", version: "0.0.0" },
      },
    ],
    sourceGroups: [],
    sourceMappings: [],
    scoreDefinitions: [],
    provenance: { sourceIds: [srcId], transformations: [] },
  };
}

/**
 * Deterministically builds a valid @synvista/core 0.1.0 SyntenyDataset for any synthetic scenario spec.
 */
export function buildSyntheticDataset(spec: WorkloadScenarioSpec): SyntenyDataset {
  if (spec.kind !== "synthetic") {
    throw new Error(`Scenario ${spec.id} is not synthetic (kind=${spec.kind})`);
  }
  if (spec.includeEdgeCases) {
    return buildEdgeCasesDataset(spec);
  }

  const rng = createRng(spec.seed);
  const srcId = `src-${spec.id}`;
  const seqLength = 10_000_000;
  const querySeqIds: string[] = [];
  const subjectSeqIds: string[] = [];
  const sequences: ReferenceSequence[] = [];

  for (let i = 0; i < spec.sequencesPerRole; i++) {
    const qId = `chrQ${i + 1}`;
    const sId = `chrS${i + 1}`;
    querySeqIds.push(qId);
    subjectSeqIds.push(sId);
    sequences.push({
      assemblyId: "asm-q",
      id: qId,
      label: `Query Chr ${i + 1}`,
      length: seqLength,
    });
    sequences.push({
      assemblyId: "asm-s",
      id: sId,
      label: `Subject Chr ${i + 1}`,
      length: seqLength,
    });
  }

  // Exact orientation schedule
  const n = spec.emptyBlocks ? 0 : spec.ribbonCount;
  const nForward = Math.round(n * spec.forwardFraction);
  const nReverse = Math.round(n * spec.reverseFraction);
  const nUnknown = Math.max(0, n - nForward - nReverse);

  const orientations: Array<"forward" | "reverse" | "unknown"> = [];
  for (let i = 0; i < nForward; i++) orientations.push("forward");
  for (let i = 0; i < nReverse; i++) orientations.push("reverse");
  for (let i = 0; i < nUnknown; i++) orientations.push("unknown");

  // Deterministic Fisher-Yates shuffle on orientations (keep indices 0..2 reserved for occluded + isolated probes)
  const reserveOccludedPair = n >= 4 && nForward >= 2;
  const reserveIsolated = n >= 6 && spec.overlapDensity !== "adversarial-high";
  const startShuffle = reserveOccludedPair ? (reserveIsolated ? 3 : 2) : 0;
  for (let i = orientations.length - 1; i > startShuffle; i--) {
    const j = startShuffle + Math.floor(rng() * (i - startShuffle + 1));
    const tmp = orientations[i]!;
    orientations[i] = orientations[j]!;
    orientations[j] = tmp;
  }

  const blocks: SyntenyBlock[] = [];
  const features: AnnotationFeature[] = [];
  const anchorPairs: AnchorPair[] = [];
  const observations: AnchorObservation[] = [];
  const memberships: Membership[] = [];

  // Attach biological payload for non-block-only scenes up to 1,000 ribbons (including payload-1x/10x)
  const attachFeatures = !spec.blockOnly && !spec.emptyBlocks && n <= 1000;
  const pairsPerBlock = attachFeatures ? spec.payloadMultiplier : 0;

  for (let i = 0; i < n; i++) {
    const orientation = orientations[i]!;
    const blockId = `blk-${String(i).padStart(5, "0")}`;

    let qSeqIdx: number;
    let sSeqIdx: number;
    let qStart: number;
    let qEnd: number;
    let sStart: number;
    let sEnd: number;

    if (reserveOccludedPair && i === 0) {
      // Explicitly occluded inner block on chrQ1 -> chrS1
      qSeqIdx = 0;
      sSeqIdx = 0;
      qStart = 2_000_000;
      qEnd = 3_500_000;
      sStart = 2_000_000;
      sEnd = 3_500_000;
    } else if (reserveOccludedPair && i === 1) {
      // Covering outer block immediately after blk-00000
      qSeqIdx = 0;
      sSeqIdx = 0;
      qStart = 1_000_000;
      qEnd = 4_500_000;
      sStart = 1_000_000;
      sEnd = 4_500_000;
    } else if (reserveIsolated && i === 2) {
      // Clean non-overlapping isolated ribbon at far right of last sequence for unobstructed interior/boundary probes
      qSeqIdx = spec.sequencesPerRole - 1;
      sSeqIdx = spec.sequencesPerRole - 1;
      qStart = 8_300_000;
      qEnd = 9_600_000;
      sStart = 8_300_000;
      sEnd = 9_600_000;
    } else if (spec.overlapDensity === "adversarial-high") {
      // Adversarial high-overlap, thin spans clustered in central chromosomes
      qSeqIdx = Math.floor(rng() * Math.min(3, spec.sequencesPerRole));
      sSeqIdx = Math.floor(rng() * Math.min(3, spec.sequencesPerRole));
      const span = spec.thinSpans
        ? 10_000 + Math.floor(rng() * 90_000)
        : 200_000 + Math.floor(rng() * 800_000);
      qStart = 2_000_000 + Math.floor(rng() * 4_000_000);
      qEnd = Math.min(seqLength, qStart + span);
      sStart = 2_000_000 + Math.floor(rng() * 4_000_000);
      sEnd = Math.min(seqLength, sStart + span);
    } else {
      // Seeded overlap across all sequences, leaving the far-right window on the last sequence
      // clean for unobstructed interior/boundary/miss probes
      qSeqIdx = i % spec.sequencesPerRole;
      const crossSeq = rng() < 0.35;
      sSeqIdx = crossSeq ? Math.floor(rng() * spec.sequencesPerRole) : qSeqIdx;
      const baseSpan =
        spec.overlapDensity === "low"
          ? 200_000 + Math.floor(rng() * 600_000)
          : 400_000 + Math.floor(rng() * 1_600_000);
      const qLimit =
        reserveIsolated && qSeqIdx === spec.sequencesPerRole - 1 ? 7_500_000 : seqLength - 500_000;
      const maxStart = Math.max(1, qLimit - baseSpan - 250_000);
      qStart = 250_000 + Math.floor(rng() * maxStart);
      qEnd = qStart + baseSpan;
      const sSpan = Math.max(50_000, Math.round(baseSpan * (0.7 + rng() * 0.6)));
      const sLimit =
        reserveIsolated && sSeqIdx === spec.sequencesPerRole - 1 ? 7_500_000 : seqLength - 500_000;
      const sMaxStart = Math.max(1, sLimit - sSpan - 250_000);
      sStart = 250_000 + Math.floor(rng() * sMaxStart);
      sEnd = sStart + sSpan;
    }

    const qSeqId = querySeqIds[qSeqIdx]!;
    const sSeqId = subjectSeqIds[sSeqIdx]!;

    blocks.push({
      id: blockId,
      query: { sequence: { assemblyId: "asm-q", sequenceId: qSeqId }, start: qStart, end: qEnd },
      subject: { sequence: { assemblyId: "asm-s", sequenceId: sSeqId }, start: sStart, end: sEnd },
      orientation,
      membershipCoverage: pairsPerBlock > 0 ? "complete" : "unavailable",
      sourceIds: [srcId],
      metrics: [
        { name: "synthetic-order", value: i, description: "Block order", sourceIds: [srcId] },
      ],
    });

    if (pairsPerBlock > 0) {
      const qSpan = qEnd - qStart;
      const sSpan = sEnd - sStart;
      for (let k = 0; k < pairsPerBlock; k++) {
        const qFeatId = `qf-${i}-${k}`;
        const sFeatId = `sf-${i}-${k}`;
        const pairId = `pair-${i}-${k}`;
        const obsId = `obs-${i}-${k}`;

        const qfStart = qStart + Math.floor((k * qSpan) / pairsPerBlock);
        const qfEnd = Math.min(
          qEnd,
          Math.max(qfStart + 1, qfStart + Math.floor(qSpan / (pairsPerBlock * 2))),
        );
        const sfStart = sStart + Math.floor((k * sSpan) / pairsPerBlock);
        const sfEnd = Math.min(
          sEnd,
          Math.max(sfStart + 1, sfStart + Math.floor(sSpan / (pairsPerBlock * 2))),
        );

        features.push({
          annotationSetId: "ann-q",
          id: qFeatId,
          sequence: { assemblyId: "asm-q", sequenceId: qSeqId },
          start: qfStart,
          end: qfEnd,
          kind: "gene",
          strand: "forward",
        });
        features.push({
          annotationSetId: "ann-s",
          id: sFeatId,
          sequence: { assemblyId: "asm-s", sequenceId: sSeqId },
          start: sfStart,
          end: sfEnd,
          kind: "gene",
          strand: orientation === "reverse" ? "reverse" : "forward",
        });
        anchorPairs.push({
          id: pairId,
          query: { annotationSetId: "ann-q", featureId: qFeatId },
          subject: { annotationSetId: "ann-s", featureId: sFeatId },
        });
        observations.push({
          id: obsId,
          pairId,
          sourceId: srcId,
          sourceGroup: null,
          sourceRecord: null,
          tags: [],
          scores: [],
        });
        memberships.push({
          blockId,
          pairId,
          observationIds: [obsId],
        });
      }
    }
  }

  return {
    schemaVersion: "0.1.0",
    datasetId: spec.id,
    revision: `rev-seed-${spec.seed}-m${spec.payloadMultiplier}`,
    coordinateSystem: "zero-based-half-open",
    comparison: {
      query: { assemblyId: "asm-q", annotationSetId: "ann-q", sequenceIds: querySeqIds },
      subject: { assemblyId: "asm-s", annotationSetId: "ann-s", sequenceIds: subjectSeqIds },
    },
    assemblies: [
      { id: "asm-q", label: "Query Synthetic Assembly", accession: null },
      { id: "asm-s", label: "Subject Synthetic Assembly", accession: null },
    ],
    sequences,
    annotationSets: [
      { id: "ann-q", assemblyId: "asm-q", label: "Query Annotations", version: "1.0" },
      { id: "ann-s", assemblyId: "asm-s", label: "Subject Annotations", version: "1.0" },
    ],
    features,
    anchorPairs,
    observations,
    blocks,
    memberships,
    sources: [
      {
        id: srcId,
        kind: "synthetic",
        label: spec.label,
        uri: null,
        sha256: null,
        producer: { name: "@synvista-experiment/renderer-benchmark", version: "0.0.0" },
      },
    ],
    sourceGroups: [],
    sourceMappings: [],
    scoreDefinitions: [],
    provenance: { sourceIds: [srcId], transformations: [] },
  };
}

/**
 * Pure extractor for committed compact reference fixture JSON.
 */
export function extractCompactReferenceDataset(
  allCompactCases: Record<string, Record<string, SyntenyDataset>>,
  scenarioId: string,
): SyntenyDataset {
  const spec = getScenarioSpec(scenarioId);
  if (spec.kind !== "reference-compact" || !spec.compactCaseId || !spec.compactVariant) {
    throw new Error(`Scenario ${scenarioId} is not a compact reference scenario`);
  }
  const caseObj = allCompactCases[spec.compactCaseId];
  if (!caseObj) {
    throw new Error(`Compact case ${spec.compactCaseId} not found`);
  }
  const ds = caseObj[spec.compactVariant];
  if (!ds) {
    throw new Error(`Compact variant ${spec.compactCaseId}.${spec.compactVariant} not found`);
  }
  return ds;
}

/**
 * Node-only async loader for committed compact reference fixtures.
 */
export async function loadCompactReferenceDataset(
  scenarioId: string,
  compactDatasetsJsonPath: string,
): Promise<SyntenyDataset> {
  const fs = await import("node:fs/promises");
  const raw = await fs.readFile(compactDatasetsJsonPath, "utf8");
  const parsed = JSON.parse(raw) as Record<string, Record<string, SyntenyDataset>>;
  return extractCompactReferenceDataset(parsed, scenarioId);
}

/**
 * Node-only async loader for local converted full reference datasets (never committed to Git).
 */
export async function loadFullReferenceDataset(
  scenarioId: "ref-full-filtered" | "ref-full-unfiltered",
  convertedJsonPath: string,
): Promise<SyntenyDataset> {
  const spec = getScenarioSpec(scenarioId);
  const fs = await import("node:fs/promises");
  const raw = await fs.readFile(convertedJsonPath, "utf8");
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  const variantKey = spec.fullVariant!;
  const candidate =
    "schemaVersion" in parsed
      ? parsed
      : (parsed[variantKey] ??
        (variantKey === "referenceFiltered"
          ? parsed["comparisonCutoff30"]
          : parsed["beforeCutoff"]));
  const validated = validateDataset(candidate);
  if (!validated.ok) {
    throw new Error(
      `Invalid full reference dataset for ${scenarioId}: ${JSON.stringify(validated.diagnostics.slice(0, 3))}`,
    );
  }
  return validated.value as SyntenyDataset;
}

/**
 * Builds a complete WorkloadBundle (dataset, SHA-256, prepared handle, layout geometry, verified probes).
 */
export function buildWorkloadBundle(
  scenarioId: string,
  options?: {
    readonly width?: number;
    readonly height?: number;
    readonly datasetOverride?: SyntenyDataset;
  },
): WorkloadBundle {
  const spec = getScenarioSpec(scenarioId);
  const dataset = options?.datasetOverride ?? buildSyntheticDataset(spec);
  const datasetSha256 = computeDatasetSha256(dataset);
  const prep = prepareDataset(dataset);
  if (!prep.ok) {
    throw new Error(
      `Workload ${scenarioId} failed prepareDataset: ${JSON.stringify(prep.diagnostics.slice(0, 3))}`,
    );
  }
  const width = options?.width ?? spec.width;
  const height = options?.height ?? spec.height;
  const geomRes = layoutParallel(prep.value, { width, height });
  if (!geomRes.ok) {
    throw new Error(
      `Workload ${scenarioId} failed layoutParallel: ${JSON.stringify(geomRes.diagnostics.slice(0, 3))}`,
    );
  }
  const probes = buildRepresentativeProbes(geomRes.value, spec.seed + 17);
  return {
    spec,
    dataset,
    datasetSha256,
    prepared: prep.value,
    geometry: geomRes.value,
    probes,
  };
}

/**
 * Generates a deterministic seeded S4 interaction trace covering two simultaneous charts:
 * >=200 hover transitions, >=100 pointer selections, >=100 keyboard selections, >=100 API selections,
 * plus explicit clears and no-ops, alternating charts, overlap hits, occluded list targets, and misses.
 */
export function buildInteractionTrace(
  geometry0: ParallelGeometry,
  geometry1: ParallelGeometry,
  probes0: readonly ProbePoint[],
  probes1: readonly ProbePoint[],
  seed: number,
  counts?: {
    readonly hoverCount?: number;
    readonly pointerSelectCount?: number;
    readonly keyboardSelectCount?: number;
    readonly apiSelectCount?: number;
    readonly allowDiagnosticSubMinimum?: boolean;
  },
): ActionTraceStep[] {
  const rng = createRng(seed);
  const allowSubMin = counts?.allowDiagnosticSubMinimum === true;
  const hoverCount = allowSubMin
    ? Math.max(0, counts?.hoverCount ?? 20)
    : Math.max(200, counts?.hoverCount ?? 220);
  const pointerSelectCount = allowSubMin
    ? Math.max(0, counts?.pointerSelectCount ?? 10)
    : Math.max(100, counts?.pointerSelectCount ?? 110);
  const keyboardSelectCount = allowSubMin
    ? Math.max(0, counts?.keyboardSelectCount ?? 10)
    : Math.max(100, counts?.keyboardSelectCount ?? 110);
  const apiSelectCount = allowSubMin
    ? Math.max(0, counts?.apiSelectCount ?? 10)
    : Math.max(100, counts?.apiSelectCount ?? 110);

  const geoms = [geometry0, geometry1] as const;
  const probesByChart = [probes0, probes1] as const;
  const steps: ActionTraceStep[] = [];

  const pickProbe = (
    chartIndex: 0 | 1,
    preferHit: boolean,
    prevTarget: string | null,
  ): ProbePoint | null => {
    const list = probesByChart[chartIndex];
    if (list.length === 0) return null;
    const filtered = preferHit
      ? list.filter((p) => p.expectedBlockId !== null && p.expectedBlockId !== prevTarget)
      : list.filter((p) => p.expectedBlockId === null);
    const pool = filtered.length > 0 ? filtered : list;
    return pool[Math.floor(rng() * pool.length)]!;
  };

  const pickDistinctBlockId = (chartIndex: 0 | 1, prevTarget: string | null): string | null => {
    const ribbons = geoms[chartIndex].ribbons;
    if (ribbons.length === 0) return null;
    // Include occluded list-only probes ~20% of the time when available
    const occluded = probesByChart[chartIndex].filter((p) => p.kind === "occluded-list-only");
    if (occluded.length > 0 && rng() < 0.2) {
      const occ = occluded[Math.floor(rng() * occluded.length)]!;
      const hiddenId = occ.blockIdsAtPoint.find(
        (id) => id !== occ.expectedBlockId && id !== prevTarget,
      );
      if (hiddenId) return hiddenId;
    }
    const idx = Math.floor(rng() * ribbons.length);
    const candidate = ribbons[idx]!.blockId;
    if (candidate === prevTarget && ribbons.length > 1) {
      return ribbons[(idx + 1) % ribbons.length]!.blockId;
    }
    return candidate;
  };

  const lastHover: [string | null, string | null] = [null, null];
  const lastSel: [string | null, string | null] = [null, null];

  // 1. Hover transitions (>= 200), alternating charts, mixing hits, overlaps, and misses
  for (let i = 0; i < hoverCount; i++) {
    const chartIndex: 0 | 1 = (i % 2) as 0 | 1;
    const preferHit = i % 5 !== 4;
    const probe = pickProbe(chartIndex, preferHit, lastHover[chartIndex]);
    if (probe) {
      steps.push({
        kind: "hover",
        chartIndex,
        targetBlockId: probe.expectedBlockId,
        x: probe.x,
        y: probe.y,
      });
      lastHover[chartIndex] = probe.expectedBlockId;
    } else {
      steps.push({ kind: "hover", chartIndex, targetBlockId: null, x: 4, y: 4 });
      lastHover[chartIndex] = null;
    }
  }

  // 2. Pointer selections (>= 100), alternating charts, including overlaps and empty-background clicks
  for (let i = 0; i < pointerSelectCount; i++) {
    const chartIndex: 0 | 1 = (i % 2) as 0 | 1;
    const preferHit = i % 7 !== 6;
    const probe = pickProbe(chartIndex, preferHit, lastSel[chartIndex]);
    if (probe) {
      steps.push({
        kind: "select-pointer",
        chartIndex,
        targetBlockId: probe.expectedBlockId,
        x: probe.x,
        y: probe.y,
      });
      lastSel[chartIndex] = probe.expectedBlockId;
    } else {
      steps.push({ kind: "select-pointer", chartIndex, targetBlockId: null, x: 4, y: 4 });
      lastSel[chartIndex] = null;
    }
  }

  // 3. Keyboard selections (>= 100), alternating charts, distinct IDs including occluded targets
  for (let i = 0; i < keyboardSelectCount; i++) {
    const chartIndex: 0 | 1 = (i % 2) as 0 | 1;
    const target = pickDistinctBlockId(chartIndex, lastSel[chartIndex]);
    steps.push({ kind: "select-keyboard", chartIndex, targetBlockId: target });
    lastSel[chartIndex] = target;
  }

  // 4. API selections (>= 100), alternating charts, distinct IDs including occluded targets
  for (let i = 0; i < apiSelectCount; i++) {
    const chartIndex: 0 | 1 = (i % 2) as 0 | 1;
    const target = pickDistinctBlockId(chartIndex, lastSel[chartIndex]);
    steps.push({ kind: "select-api", chartIndex, targetBlockId: target });
    lastSel[chartIndex] = target;
  }

  // 5. Explicit no-op selections, real clear vs empty no-op clear, and no-op updates
  for (let c = 0; c < 2; c++) {
    const chartIndex = c as 0 | 1;
    let current = lastSel[chartIndex];
    if (current === null) {
      current = pickDistinctBlockId(chartIndex, null);
      if (current !== null) {
        steps.push({ kind: "select-api", chartIndex, targetBlockId: current });
        lastSel[chartIndex] = current;
      }
    }
    if (current !== null) {
      steps.push({ kind: "noop-select", chartIndex, targetBlockId: current });
      steps.push({ kind: "noop-select", chartIndex, targetBlockId: current });
      // First clear mutates selection -> real clear (NOT a no-op!)
      steps.push({ kind: "clear", chartIndex, targetBlockId: null });
      lastSel[chartIndex] = null;
    }
    // Second clear on empty selection -> true no-op!
    steps.push({ kind: "noop-clear", chartIndex, targetBlockId: null });
    steps.push({ kind: "noop-update", chartIndex, targetBlockId: null });
  }

  return steps;
}

/**
 * Exploratory 100k / 1M dot cloud generator (not an alpha view; S4 later-design exploration only).
 */
export function buildDotCloud(count: 100_000 | 1_000_000, seed = 2026): DotCloudData {
  const rng = createRng(seed);
  const x = new Float32Array(count);
  const y = new Float32Array(count);
  const category = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    // Mix diagonal synteny bands with uniform background scatter
    if (rng() < 0.7) {
      const diag = rng();
      const jitter = (rng() - 0.5) * 0.04;
      const inverted = rng() < 0.4;
      x[i] = diag;
      y[i] = Math.min(1, Math.max(0, (inverted ? 1 - diag : diag) + jitter));
      category[i] = inverted ? 1 : 0;
    } else {
      x[i] = rng();
      y[i] = rng();
      category[i] = 2;
    }
  }
  return { count, seed, x, y, category };
}

/**
 * Exploratory pan/zoom trajectory generator (benchmark-only; S4 later-design exploration).
 */
export function buildPanZoomTrajectory(frames: number, seed = 3030): PanZoomFrame[] {
  const rng = createRng(seed);
  const out: PanZoomFrame[] = [];
  let tx = 0;
  let ty = 0;
  let scale = 1;
  for (let i = 0; i < frames; i++) {
    const phase = (i / Math.max(1, frames - 1)) * Math.PI * 2;
    scale = 1 + 1.5 * (0.5 - 0.5 * Math.cos(phase));
    tx = -200 * Math.sin(phase) + (rng() - 0.5) * 4;
    ty = -40 * Math.sin(phase * 0.5) + (rng() - 0.5) * 2;
    out.push({ frameIndex: i, tx, ty, scale });
  }
  return out;
}
