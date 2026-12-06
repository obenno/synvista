import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  layoutParallel,
  prepareDataset,
  type ParallelGeometry,
  type SyntenyDataset,
} from "@synvista/core";
import {
  DEFAULT_RENDER_STYLE,
  buildRepresentativeProbes,
  compositeSourceOver,
  distanceToRibbonBoundary,
  evaluateRasterAgainstOracle,
  parseHexColor,
  pickRibbonOracle,
  windingNumber,
} from "../src/oracle.js";

function makeMinimalDataset(
  blocks: SyntenyDataset["blocks"],
  options?: { seqLength?: number | null; qEnd?: number; sEnd?: number },
): SyntenyDataset {
  const seqLength = options?.seqLength === undefined ? 1000 : options.seqLength;
  return {
    schemaVersion: "0.1.0",
    datasetId: "oracle-test",
    revision: "rev-1",
    coordinateSystem: "zero-based-half-open",
    comparison: {
      query: { assemblyId: "asm-q", annotationSetId: "ann-q", sequenceIds: ["chrQ1"] },
      subject: { assemblyId: "asm-s", annotationSetId: "ann-s", sequenceIds: ["chrS1"] },
    },
    assemblies: [
      { id: "asm-q", accession: null },
      { id: "asm-s", accession: null },
    ],
    sequences: [
      { assemblyId: "asm-q", id: "chrQ1", length: seqLength },
      { assemblyId: "asm-s", id: "chrS1", length: seqLength },
    ],
    annotationSets: [
      { id: "ann-q", assemblyId: "asm-q", version: null },
      { id: "ann-s", assemblyId: "asm-s", version: null },
    ],
    features: [],
    anchorPairs: [],
    observations: [],
    blocks,
    memberships: [],
    sources: [
      {
        id: "src-1",
        kind: "synthetic",
        label: "oracle-test",
        uri: null,
        sha256: null,
        producer: { name: "test", version: "1" },
      },
    ],
    sourceGroups: [],
    sourceMappings: [],
    scoreDefinitions: [],
    provenance: { sourceIds: ["src-1"], transformations: [] },
  };
}

function makeBlock(
  id: string,
  qStart: number,
  qEnd: number,
  sStart: number,
  sEnd: number,
  orientation: "forward" | "reverse" | "unknown",
): SyntenyDataset["blocks"][number] {
  return {
    id,
    query: { sequence: { assemblyId: "asm-q", sequenceId: "chrQ1" }, start: qStart, end: qEnd },
    subject: { sequence: { assemblyId: "asm-s", sequenceId: "chrS1" }, start: sStart, end: sEnd },
    orientation,
    membershipCoverage: "unavailable",
    sourceIds: ["src-1"],
    metrics: [],
  };
}

function renderAnalyticalReferenceBuffer(
  widthCss: number,
  heightCss: number,
  dpr: number,
  geometry: ParallelGeometry,
  options?: {
    skipLowerLobeOf?: string;
    reverseDrawOrder?: boolean;
    punchHoleAt?: { xCss: number; yCss: number; radiusCss: number };
    corruptRgbDelta?: number;
  },
): Uint8ClampedArray {
  const widthPx = Math.round(widthCss * dpr);
  const heightPx = Math.round(heightCss * dpr);
  const buf = new Uint8ClampedArray(widthPx * heightPx * 4);
  const bg = parseHexColor(DEFAULT_RENDER_STYLE.backgroundColor);
  const qTrackRgb = parseHexColor(DEFAULT_RENDER_STYLE.trackQueryFill);
  const sTrackRgb = parseHexColor(DEFAULT_RENDER_STYLE.trackSubjectFill);
  const ribbons = options?.reverseDrawOrder
    ? [...geometry.ribbons].reverse()
    : [...geometry.ribbons];

  for (let iy = 0; iy < heightPx; iy++) {
    const yCss = (iy + 0.5) / dpr;
    for (let ix = 0; ix < widthPx; ix++) {
      const xCss = (ix + 0.5) / dpr;
      let rgba: [number, number, number] = [bg[0], bg[1], bg[2]];

      for (const track of geometry.tracks) {
        if (
          xCss >= track.x &&
          xCss <= track.x + track.width &&
          yCss >= track.y &&
          yCss <= track.y + track.height
        ) {
          const tc = track.side === "query" ? qTrackRgb : sTrackRgb;
          rgba = [tc[0], tc[1], tc[2]];
        }
      }

      const midY = geometry.ribbons[0]
        ? geometry.ribbons[0].bounds.y + geometry.ribbons[0].bounds.height / 2
        : heightCss / 2;

      for (const ribbon of ribbons) {
        if (options?.skipLowerLobeOf === ribbon.blockId && yCss > midY) {
          continue;
        }
        if (windingNumber(xCss, yCss, ribbon) !== 0) {
          const fillHex =
            ribbon.orientation === "forward"
              ? DEFAULT_RENDER_STYLE.forwardFill
              : ribbon.orientation === "reverse"
                ? DEFAULT_RENDER_STYLE.reverseFill
                : DEFAULT_RENDER_STYLE.unknownFill;
          const fc = parseHexColor(fillHex);
          rgba = compositeSourceOver(rgba, fc, ribbon.opacity);
        }
      }

      if (options?.punchHoleAt) {
        const dx = xCss - options.punchHoleAt.xCss;
        const dy = yCss - options.punchHoleAt.yCss;
        if (dx * dx + dy * dy <= options.punchHoleAt.radiusCss * options.punchHoleAt.radiusCss) {
          rgba = [bg[0], bg[1], bg[2]];
        }
      }

      if (options?.corruptRgbDelta) {
        rgba = [Math.min(255, Math.max(0, rgba[0] + options.corruptRgbDelta)), rgba[1], rgba[2]];
      }

      const idx = (iy * widthPx + ix) * 4;
      buf[idx] = Math.round(rgba[0]);
      buf[idx + 1] = Math.round(rgba[1]);
      buf[idx + 2] = Math.round(rgba[2]);
      buf[idx + 3] = 255;
    }
  }
  return buf;
}

describe("analytical oracle: winding, boundary distance, and S3 picking", () => {
  it("classifies interior and exterior of a vertical forward ribbon accurately", () => {
    // Straight vertical forward ribbon: q=[200,400], s=[200,400] on length 1000
    // In 800x400 with default padding (16 horiz, 32 top/bottom, 12 trackHeight):
    // usableWidth = 768, scale = 0.768, yq = 44, ys = 356.
    // x0 = 16 + 200*0.768 = 169.6, x1 = 16 + 400*0.768 = 323.2.
    const ds = makeMinimalDataset([makeBlock("b-fwd", 200, 400, 200, 400, "forward")]);
    const prep = prepareDataset(ds);
    assert.equal(prep.ok, true);
    const geomRes = layoutParallel(prep.value, { width: 800, height: 400 });
    assert.equal(geomRes.ok, true);
    const ribbon = geomRes.value.ribbons[0]!;

    assert.notEqual(windingNumber(246, 200, ribbon), 0);
    assert.equal(windingNumber(150, 200, ribbon), 0);
    assert.equal(windingNumber(340, 200, ribbon), 0);
    assert.equal(windingNumber(246, 30, ribbon), 0);
    assert.equal(windingNumber(246, 370, ribbon), 0);

    // Distance to vertical edge at x = 169.6 from x = 168.1 (1.5 px outside):
    const distOutside = distanceToRibbonBoundary(168.1, 200, ribbon);
    assert.ok(Math.abs(distOutside - 1.5) < 1e-6, `expected ~1.5, got ${distOutside}`);

    // 2 px hit tolerance: 1.5 px outside hits, 2.5 px outside misses
    assert.equal(pickRibbonOracle(geomRes.value.ribbons, 168.1, 200, 2), "b-fwd");
    assert.equal(pickRibbonOracle(geomRes.value.ribbons, 167.1, 200, 2), null);
  });

  it("classifies both upper and lower lobes of a crossing reverse ribbon and exterior left/right", () => {
    // Symmetric reverse ribbon: q=[200,600], s=[200,600]
    // Top: (169.6, 44) to (476.8, 44); Bottom: (169.6, 356) to (476.8, 356)
    // Curves cross at exact center x = 323.2, y = 200!
    // Upper lobe at y = 100 contains x = 323.2; lower lobe at y = 300 contains x = 323.2.
    // Left/right of pinch at y = 200 (x = 220 or x = 420) are OUTSIDE!
    const ds = makeMinimalDataset([makeBlock("b-rev", 200, 600, 200, 600, "reverse")]);
    const prep = prepareDataset(ds);
    assert.equal(prep.ok, true);
    const geomRes = layoutParallel(prep.value, { width: 800, height: 400 });
    assert.equal(geomRes.ok, true);
    const ribbon = geomRes.value.ribbons[0]!;

    // Upper lobe interior
    assert.notEqual(windingNumber(323.2, 100, ribbon), 0);
    // Lower lobe interior
    assert.notEqual(windingNumber(323.2, 300, ribbon), 0);
    // Exterior left and right of the crossing pinch
    assert.equal(windingNumber(220, 200, ribbon), 0);
    assert.equal(windingNumber(420, 200, ribbon), 0);
    // Picking both lobes
    assert.equal(pickRibbonOracle(geomRes.value.ribbons, 323.2, 100, 2), "b-rev");
    assert.equal(pickRibbonOracle(geomRes.value.ribbons, 323.2, 300, 2), "b-rev");
    assert.equal(pickRibbonOracle(geomRes.value.ribbons, 220, 200, 2), null);
  });

  it("handles unknown orientation, coincident endpoints, and huge genomic offset 1-bp subpixel spans", () => {
    const hugeOffset = 2 ** 40;
    const ds = makeMinimalDataset(
      [
        makeBlock(
          "b-unk",
          hugeOffset + 100,
          hugeOffset + 1000,
          hugeOffset + 100,
          hugeOffset + 1000,
          "unknown",
        ),
        makeBlock(
          "b-tiny",
          hugeOffset + 2500,
          hugeOffset + 2501,
          hugeOffset + 2500,
          hugeOffset + 2501,
          "forward",
        ),
        makeBlock(
          "b-coinc",
          hugeOffset + 1000,
          hugeOffset + 2500,
          hugeOffset + 1000,
          hugeOffset + 2500,
          "forward",
        ),
      ],
      { seqLength: null },
    );
    const prep = prepareDataset(ds);
    assert.equal(prep.ok, true);
    const geomRes = layoutParallel(prep.value, { width: 800, height: 400 });
    assert.equal(geomRes.ok, true);

    // Data extent is 2401 bp -> scale = 768 / 2401 ~= 0.32 px/bp -> 1-bp span is subpixel!
    const tinyRibbon = geomRes.value.ribbons.find((r) => r.blockId === "b-tiny")!;
    assert.equal(tinyRibbon.subpixel, true);
    const tinyX = tinyRibbon.bounds.x + tinyRibbon.bounds.width / 2;
    assert.ok(distanceToRibbonBoundary(tinyX + 1.0, 200, tinyRibbon) <= 1.1);
  });

  it("enforces reverse drawing order (last-drawn wins) for overlapping ribbons", () => {
    // scale = 0.768, x0 = 16 + 100*0.768 = 92.8, x1_first = 16 + 700*0.768 = 553.6
    // b-second spans [200, 500] -> [169.6, 400.0]
    const ds = makeMinimalDataset([
      makeBlock("b-first", 100, 700, 100, 700, "forward"),
      makeBlock("b-second", 200, 500, 200, 500, "reverse"),
    ]);
    const prep = prepareDataset(ds);
    assert.equal(prep.ok, true);
    const geomRes = layoutParallel(prep.value, { width: 800, height: 400 });
    assert.equal(geomRes.ok, true);

    // At (280, 100), both ribbons contain the point; b-second is drawn last -> must win
    assert.equal(pickRibbonOracle(geomRes.value.ribbons, 280, 100, 2), "b-second");
    // At (480, 200), only b-first contains the point (400 < 480 < 553.6) -> b-first wins
    assert.equal(pickRibbonOracle(geomRes.value.ribbons, 480, 200, 2), "b-first");
  });
});

describe("analytical raster oracle: painter order, inverted lobes, and seam detection", () => {
  it("passes an exact analytical reference buffer and catches missing inverted lobe, wrong painter order, seam holes, and color drift", () => {
    const ds = makeMinimalDataset([
      makeBlock("b-first", 100, 700, 100, 700, "forward"),
      makeBlock("b-second", 200, 600, 200, 600, "reverse"),
    ]);
    const prep = prepareDataset(ds);
    assert.equal(prep.ok, true);
    const geomRes = layoutParallel(prep.value, { width: 200, height: 120 });
    assert.equal(geomRes.ok, true);
    const geom = geomRes.value;

    // 1. Valid buffer passes cleanly
    const goodBuf = renderAnalyticalReferenceBuffer(200, 120, 1, geom);
    const goodCheck = evaluateRasterAgainstOracle(goodBuf, 200, 120, 1, geom, DEFAULT_RENDER_STYLE);
    assert.equal(goodCheck.pass, true, JSON.stringify(goodCheck.failingSamples.slice(0, 5)));
    assert.equal(goodCheck.failedNonEdgePixels, 0);
    assert.equal(goodCheck.interiorWitnessFailures, 0);
    assert.equal(goodCheck.seamHoleCount, 0);

    // 2. Missing lower lobe of reverse ribbon MUST FAIL
    const missingLobeBuf = renderAnalyticalReferenceBuffer(200, 120, 1, geom, {
      skipLowerLobeOf: "b-second",
    });
    const missingLobeCheck = evaluateRasterAgainstOracle(
      missingLobeBuf,
      200,
      120,
      1,
      geom,
      DEFAULT_RENDER_STYLE,
    );
    assert.equal(missingLobeCheck.pass, false);
    assert.ok(missingLobeCheck.interiorWitnessFailures > 0);

    // 3. Reversed painter order (wrong alpha compositing order) MUST FAIL
    const wrongOrderBuf = renderAnalyticalReferenceBuffer(200, 120, 1, geom, {
      reverseDrawOrder: true,
    });
    const wrongOrderCheck = evaluateRasterAgainstOracle(
      wrongOrderBuf,
      200,
      120,
      1,
      geom,
      DEFAULT_RENDER_STYLE,
    );
    assert.equal(wrongOrderCheck.pass, false);
    assert.ok(wrongOrderCheck.failedNonEdgePixels > 0);
    assert.ok(wrongOrderCheck.maxChannelError > 3);

    // 4. Seam hole inside filled lobe MUST FAIL
    // Inside b-first upper region at x=35 (16 + 100*0.168 = 32.8 -> x=42 is strictly inside b-first, outside b-second)
    const holeBuf = renderAnalyticalReferenceBuffer(200, 120, 1, geom, {
      punchHoleAt: { xCss: 42, yCss: 60, radiusCss: 3 },
    });
    const holeCheck = evaluateRasterAgainstOracle(holeBuf, 200, 120, 1, geom, DEFAULT_RENDER_STYLE);
    assert.equal(holeCheck.pass, false);
    assert.ok(holeCheck.seamHoleCount > 0);

    // 5. Color error > 3/255 MUST FAIL
    const driftBuf = renderAnalyticalReferenceBuffer(200, 120, 1, geom, {
      corruptRgbDelta: 6,
    });
    const driftCheck = evaluateRasterAgainstOracle(
      driftBuf,
      200,
      120,
      1,
      geom,
      DEFAULT_RENDER_STYLE,
    );
    assert.equal(driftCheck.pass, false);
    assert.ok(driftCheck.maxChannelError >= 6);
  });

  it("generates verified interior, overlap, boundary-2px, miss, and occluded-list-only probes", () => {
    const ds = makeMinimalDataset([
      makeBlock("b-occluded", 250, 350, 250, 350, "forward"),
      makeBlock("b-cover", 100, 600, 100, 600, "forward"),
      makeBlock("b-rev", 700, 900, 700, 900, "reverse"),
    ]);
    const prep = prepareDataset(ds);
    assert.equal(prep.ok, true);
    const geomRes = layoutParallel(prep.value, { width: 800, height: 400 });
    assert.equal(geomRes.ok, true);

    const probes = buildRepresentativeProbes(geomRes.value, 42);
    const kinds = new Set(probes.map((p) => p.kind));
    assert.ok(kinds.has("interior"));
    assert.ok(kinds.has("overlap"));
    assert.ok(kinds.has("boundary-2px"));
    assert.ok(kinds.has("miss"));
    assert.ok(kinds.has("occluded-list-only"));

    for (const probe of probes) {
      const actual = pickRibbonOracle(
        geomRes.value.ribbons,
        probe.x,
        probe.y,
        geomRes.value.hitTolerance,
      );
      assert.equal(
        actual,
        probe.expectedBlockId,
        `probe ${probe.kind} at (${probe.x}, ${probe.y}) mismatch`,
      );
    }

    const occluded = probes.find((p) => p.kind === "occluded-list-only")!;
    assert.ok(occluded.blockIdsAtPoint.includes("b-occluded"));
    assert.equal(occluded.expectedBlockId, "b-cover");
  });

  it("produces 100% identical raster results with spatial AABB grid acceleration vs brute force across standard, corrupted, and non-standard geometries", () => {
    const ds = makeMinimalDataset([
      makeBlock("b-fwd-1", 50, 350, 80, 420, "forward"),
      makeBlock("b-rev-1", 150, 550, 120, 520, "reverse"),
      makeBlock("b-unk-1", 400, 750, 450, 800, "unknown"),
      makeBlock("b-rev-2", 600, 950, 580, 920, "reverse"),
      makeBlock("b-thin", 960, 961, 960, 961, "forward"),
    ]);
    const prep = prepareDataset(ds);
    assert.equal(prep.ok, true);
    const geomRes = layoutParallel(prep.value, { width: 240, height: 140 });
    assert.equal(geomRes.ok, true);
    const geom = geomRes.value;

    // DPR 2 clean buffer + 4 failure modes
    const dpr = 2;
    const widthPx = 240 * dpr;
    const heightPx = 140 * dpr;
    const buffers = [
      renderAnalyticalReferenceBuffer(240, 140, dpr, geom),
      renderAnalyticalReferenceBuffer(240, 140, dpr, geom, { skipLowerLobeOf: "b-rev-1" }),
      renderAnalyticalReferenceBuffer(240, 140, dpr, geom, { reverseDrawOrder: true }),
      renderAnalyticalReferenceBuffer(240, 140, dpr, geom, {
        punchHoleAt: { xCss: 50, yCss: 70, radiusCss: 3 },
      }),
      renderAnalyticalReferenceBuffer(240, 140, dpr, geom, { corruptRgbDelta: 8 }),
    ];

    for (const buf of buffers) {
      const accel = evaluateRasterAgainstOracle(
        buf,
        widthPx,
        heightPx,
        dpr,
        geom,
        DEFAULT_RENDER_STYLE,
        {
          useSpatialGrid: true,
        },
      );
      const brute = evaluateRasterAgainstOracle(
        buf,
        widthPx,
        heightPx,
        dpr,
        geom,
        DEFAULT_RENDER_STYLE,
        {
          useSpatialGrid: false,
        },
      );
      assert.deepEqual(accel, brute);
    }

    // Non-standard ribbon commands (M/L/L/L/Z polygon) must also match bit-for-bit
    const nonStdGeom: ParallelGeometry = {
      ...geom,
      ribbons: [
        {
          ...geom.ribbons[0]!,
          commands: [
            { type: "M", x: 40, y: 30 },
            { type: "L", x: 120, y: 30 },
            { type: "L", x: 140, y: 110 },
            { type: "L", x: 60, y: 110 },
            { type: "Z" },
          ],
          bounds: { x: 40, y: 30, width: 100, height: 80 },
        },
      ],
    };
    const nonStdBuf = renderAnalyticalReferenceBuffer(240, 140, 1, nonStdGeom);
    const nonStdAccel = evaluateRasterAgainstOracle(
      nonStdBuf,
      240,
      140,
      1,
      nonStdGeom,
      DEFAULT_RENDER_STYLE,
      { useSpatialGrid: true },
    );
    const nonStdBrute = evaluateRasterAgainstOracle(
      nonStdBuf,
      240,
      140,
      1,
      nonStdGeom,
      DEFAULT_RENDER_STYLE,
      { useSpatialGrid: false },
    );
    assert.deepEqual(nonStdAccel, nonStdBrute);
    assert.equal(nonStdAccel.pass, true);
  });

  it("accounts for subpixelOutlineWidth when evaluating subpixel track edge bands (as in full Arabidopsis reference scaffolds)", () => {
    const ds = makeMinimalDataset([makeBlock("b-fwd", 100, 400, 100, 400, "forward")]);
    const prep = prepareDataset(ds);
    assert.equal(prep.ok, true);
    const geomRes = layoutParallel(prep.value, { width: 200, height: 120 });
    assert.equal(geomRes.ok, true);
    const baseGeom = geomRes.value;
    // Append a tiny subpixel scaffold track at x=184, width=0.02 (rendered at width=subpixelOutlineWidth=1 + 1px stroke)
    const subpixelTrack = {
      ...baseGeom.tracks[baseGeom.tracks.length - 1]!,
      sequenceId: "tiny_scaffold",
      x: 184,
      width: 0.02,
      subpixel: true,
    };
    const geomWithSubpixelTrack: ParallelGeometry = {
      ...baseGeom,
      tracks: [...baseGeom.tracks, subpixelTrack],
    };

    const dpr = 2;
    const widthPx = 200 * dpr;
    const heightPx = 120 * dpr;
    const buf = renderAnalyticalReferenceBuffer(200, 120, dpr, geomWithSubpixelTrack);
    // Simulate renderer drawing 1px subpixel track stroke extending to xCss = 185.25
    const strokeRgb = parseHexColor(DEFAULT_RENDER_STYLE.trackStroke);
    const ix = Math.floor(185.25 * dpr);
    const iy = Math.floor((subpixelTrack.y + subpixelTrack.height / 2) * dpr);
    const idx = (iy * widthPx + ix) * 4;
    buf[idx] = strokeRgb[0];
    buf[idx + 1] = strokeRgb[1];
    buf[idx + 2] = strokeRgb[2];
    buf[idx + 3] = 255;

    const accel = evaluateRasterAgainstOracle(
      buf,
      widthPx,
      heightPx,
      dpr,
      geomWithSubpixelTrack,
      DEFAULT_RENDER_STYLE,
      { useSpatialGrid: true },
    );
    const brute = evaluateRasterAgainstOracle(
      buf,
      widthPx,
      heightPx,
      dpr,
      geomWithSubpixelTrack,
      DEFAULT_RENDER_STYLE,
      { useSpatialGrid: false },
    );
    assert.deepEqual(accel, brute);
    assert.equal(accel.pass, true, JSON.stringify(accel.failingSamples.slice(0, 5)));
  });

  it("enforces strict <= 0.5 CSS px contour deviation (without 0.5/dpr relaxation) and gets edgeBandSamples > 0 on main-1000", async () => {
    // 1. A ribbon shifted by 0.65 CSS px at DPR 2 MUST FAIL strict <= 0.5 CSS px tolerance!
    const ds = makeMinimalDataset([makeBlock("b-shift", 200, 600, 200, 600, "forward")]);
    const prep = prepareDataset(ds);
    assert.equal(prep.ok, true);
    const geomRes = layoutParallel(prep.value, { width: 200, height: 120 });
    assert.equal(geomRes.ok, true);
    const geom = geomRes.value;

    const dpr = 2;
    const shiftedGeom: ParallelGeometry = {
      ...geom,
      ribbons: geom.ribbons.map((r) => ({
        ...r,
        bounds: { ...r.bounds, x: r.bounds.x + 0.65 },
        commands: r.commands.map((cmd) => {
          if (cmd.type === "M" || cmd.type === "L") {
            return { ...cmd, x: cmd.x + 0.65 };
          }
          if (cmd.type === "C") {
            return { ...cmd, x1: cmd.x1 + 0.65, x2: cmd.x2 + 0.65, x: cmd.x + 0.65 };
          }
          return cmd;
        }),
      })),
    };
    const shiftedBuf = renderAnalyticalReferenceBuffer(200, 120, dpr, shiftedGeom);
    const resShift = evaluateRasterAgainstOracle(
      shiftedBuf,
      200 * dpr,
      120 * dpr,
      dpr,
      geom,
      DEFAULT_RENDER_STYLE,
    );
    assert.ok(resShift.edgeBandSamples > 0);
    assert.ok(
      resShift.maxContourDeviationPx > 0.5,
      `Expected strict contour deviation > 0.5 CSS px for 0.65px shift, got ${resShift.maxContourDeviationPx}`,
    );
    assert.equal(resShift.pass, false);

    // 2. main-1000 MUST achieve edgeBandSamples > 0
    const { buildWorkloadBundle } = await import("../src/workloads.js");
    const mainBundle = buildWorkloadBundle("main-1000");
    const mainBuf = renderAnalyticalReferenceBuffer(
      mainBundle.spec.width,
      mainBundle.spec.height,
      1,
      mainBundle.geometry,
    );
    const mainEval = evaluateRasterAgainstOracle(
      mainBuf,
      mainBundle.spec.width,
      mainBundle.spec.height,
      1,
      mainBundle.geometry,
      DEFAULT_RENDER_STYLE,
    );
    assert.ok(
      mainEval.edgeBandSamples > 0,
      `Expected edgeBandSamples > 0 on main-1000, got ${mainEval.edgeBandSamples}`,
    );
  });
});
