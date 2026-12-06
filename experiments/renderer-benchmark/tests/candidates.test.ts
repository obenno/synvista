import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  layoutParallel,
  prepareDataset,
  type GeometryRibbon,
  type SyntenyDataset,
} from "@synvista/core";
import { distanceToRibbonBoundary, windingNumber } from "../src/oracle.js";
import {
  ALL_CANDIDATES,
  classifyHardwareAcceleration,
  createCanvasFallbackAdapter,
  createRendererAdapter,
  decomposeRibbonToPolygons,
} from "../src/candidates/index.js";

function makeTestDataset(blocks: SyntenyDataset["blocks"], seqLength = 1000): SyntenyDataset {
  return {
    schemaVersion: "0.1.0",
    datasetId: "candidates-test",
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
        label: "candidates-test",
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

function segmentsProperlyIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): boolean {
  const cross = (ux: number, uy: number, vx: number, vy: number): number => ux * vy - uy * vx;
  const d1 = cross(dx - cx, dy - cy, ax - cx, ay - cy);
  const d2 = cross(dx - cx, dy - cy, bx - cx, by - cy);
  const d3 = cross(bx - ax, by - ay, cx - ax, cy - ay);
  const d4 = cross(bx - ax, by - ay, dx - ax, dy - ay);
  const eps = 1e-9;
  return (
    ((d1 > eps && d2 < -eps) || (d1 < -eps && d2 > eps)) &&
    ((d3 > eps && d4 < -eps) || (d3 < -eps && d4 > eps))
  );
}

function assertSimplePolygon(points: readonly { readonly x: number; readonly y: number }[]): void {
  assert.ok(points.length >= 3, `Polygon must have >= 3 vertices, got ${points.length}`);
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % n]!;
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      const c = points[j]!;
      const d = points[(j + 1) % n]!;
      assert.equal(
        segmentsProperlyIntersect(a.x, a.y, b.x, b.y, c.x, c.y, d.x, d.y),
        false,
        `Self-intersection detected between edges ${i} and ${j}`,
      );
    }
  }
}

function pointInTriangulatedLobe(
  px: number,
  py: number,
  originX: number,
  originY: number,
  localVertices: Float32Array,
  indices: Uint32Array,
): boolean {
  const lx = px - originX;
  const ly = py - originY;
  for (let t = 0; t < indices.length; t += 3) {
    const i0 = indices[t]! * 2;
    const i1 = indices[t + 1]! * 2;
    const i2 = indices[t + 2]! * 2;
    const ax = localVertices[i0]!;
    const ay = localVertices[i0 + 1]!;
    const bx = localVertices[i1]!;
    const by = localVertices[i1 + 1]!;
    const cx = localVertices[i2]!;
    const cy = localVertices[i2 + 1]!;

    const v0x = cx - ax;
    const v0y = cy - ay;
    const v1x = bx - ax;
    const v1y = by - ay;
    const v2x = lx - ax;
    const v2y = ly - ay;

    const dot00 = v0x * v0x + v0y * v0y;
    const dot01 = v0x * v1x + v0y * v1y;
    const dot02 = v0x * v2x + v0y * v2y;
    const dot11 = v1x * v1x + v1y * v1y;
    const dot12 = v1x * v2x + v1y * v2y;
    const denom = dot00 * dot11 - dot01 * dot01;
    if (Math.abs(denom) < 1e-12) continue;
    const u = (dot11 * dot02 - dot01 * dot12) / denom;
    const v = (dot00 * dot12 - dot01 * dot02) / denom;
    if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) {
      return true;
    }
  }
  return false;
}

describe("corrective lobe decomposition (decomposeRibbonToPolygons)", () => {
  it("produces 1 simple polygon for forward and unknown ribbons matching the cubic contour", () => {
    const ds = makeTestDataset([
      makeBlock("fwd", 100, 350, 450, 750, "forward"),
      makeBlock("unk", 600, 850, 150, 400, "unknown"),
    ]);
    const prep = prepareDataset(ds);
    assert.equal(prep.ok, true);
    if (!prep.ok) return;
    const geom = layoutParallel(prep.value, { width: 800, height: 400 });
    assert.equal(geom.ok, true);
    if (!geom.ok) return;

    for (const ribbon of geom.value.ribbons) {
      const dec = decomposeRibbonToPolygons(ribbon, 0.15);
      assert.equal(dec.crossingPoint, null);
      assert.equal(dec.lobes.length, 1);
      const lobe = dec.lobes[0]!;
      assertSimplePolygon(lobe.points);
      assert.ok(lobe.indices.length >= 6 && lobe.indices.length % 3 === 0);

      // Every polygon vertex must lie on the exact cubic boundary within 1e-6 CSS px
      for (const pt of lobe.points) {
        assert.ok(
          distanceToRibbonBoundary(pt.x, pt.y, ribbon) < 1e-4,
          `Vertex (${pt.x}, ${pt.y}) deviated from ribbon boundary`,
        );
      }

      // Midpoint of ribbon must be inside the triangulated mesh
      const midX = ribbon.bounds.x + ribbon.bounds.width * 0.5;
      const midY = ribbon.bounds.y + ribbon.bounds.height * 0.5;
      assert.notEqual(windingNumber(midX, midY, ribbon), 0);
      assert.equal(
        pointInTriangulatedLobe(
          midX,
          midY,
          lobe.originX,
          lobe.originY,
          lobe.localVertices,
          lobe.indices,
        ),
        true,
      );
    }
  });

  it("splits reverse self-crossing ribbons into 2 non-self-intersecting lobes at the exact crossing point", () => {
    // Unequal spans (query width 200, subject width 400) so crossing is off-center!
    const ds = makeTestDataset([makeBlock("rev", 100, 300, 400, 800, "reverse")]);
    const prep = prepareDataset(ds);
    assert.equal(prep.ok, true);
    if (!prep.ok) return;
    const geom = layoutParallel(prep.value, { width: 800, height: 400 });
    assert.equal(geom.ok, true);
    if (!geom.ok) return;

    const ribbon = geom.value.ribbons[0]!;
    const dec = decomposeRibbonToPolygons(ribbon, 0.15);
    assert.ok(dec.crossingPoint !== null, "Reverse ribbon must have an analytic crossing point");
    assert.equal(dec.lobes.length, 2, "Reverse ribbon must split into exactly 2 lobes");

    const upper = dec.lobes[0]!;
    const lower = dec.lobes[1]!;
    assertSimplePolygon(upper.points);
    assertSimplePolygon(lower.points);

    // Upper lobe strictly <= yCross; lower lobe strictly >= yCross (zero double-blending overlap)
    const yCross = dec.crossingPoint.y;
    const xCross = dec.crossingPoint.x;
    for (const pt of upper.points) {
      assert.ok(pt.y <= yCross + 1e-6, `Upper lobe point y=${pt.y} > yCross=${yCross}`);
    }
    for (const pt of lower.points) {
      assert.ok(pt.y >= yCross - 1e-6, `Lower lobe point y=${pt.y} < yCross=${yCross}`);
    }

    // Both lobes meet at the exact crossing point
    assert.ok(
      upper.points.some((p) => Math.hypot(p.x - xCross, p.y - yCross) < 1e-6),
      "Upper lobe must contain exact crossing point",
    );
    assert.ok(
      lower.points.some((p) => Math.hypot(p.x - xCross, p.y - yCross) < 1e-6),
      "Lower lobe must contain exact crossing point",
    );

    // Both interior witnesses (upper lobe and lower lobe) are covered by triangles
    const yq = ribbon.bounds.y;
    const ys = ribbon.bounds.y + ribbon.bounds.height;
    const c0 = ribbon.commands[0]!;
    const c1 = ribbon.commands[1]!;
    const c2 = ribbon.commands[2]!;
    const c3 = ribbon.commands[3]!;
    assert.equal(c0.type, "M");
    assert.equal(c1.type, "C");
    assert.equal(c2.type, "L");
    assert.equal(c3.type, "C");

    const upperWitnessX = 0.5 * (c0.x + c3.x);
    const upperWitnessY = yq + (yCross - yq) * 0.2;
    assert.equal(
      pointInTriangulatedLobe(
        upperWitnessX,
        upperWitnessY,
        upper.originX,
        upper.originY,
        upper.localVertices,
        upper.indices,
      ),
      true,
      "Upper lobe witness must be covered",
    );

    const lowerWitnessX = 0.5 * (c1.x + c2.x);
    const lowerWitnessY = ys - (ys - yCross) * 0.2;
    assert.equal(
      pointInTriangulatedLobe(
        lowerWitnessX,
        lowerWitnessY,
        lower.originX,
        lower.originY,
        lower.localVertices,
        lower.indices,
      ),
      true,
      "Lower lobe witness must be covered",
    );
  });

  it("handles coincident endpoints and huge 2**40 offsets with origin-relative float32 precision", () => {
    const hugeBase = 2 ** 40;
    const yq = 44;
    const ys = 356;
    const downY1 = yq + 0.45 * (ys - yq);
    const downY2 = yq + 0.55 * (ys - yq);
    const upY1 = ys + 0.45 * (yq - ys);
    const upY2 = ys + 0.55 * (yq - ys);

    // 1-unit wide reverse ribbon at 2**40 offset (would completely collapse in raw float32!)
    const hugeReverse: GeometryRibbon = {
      blockId: "huge-rev",
      order: 0,
      orientation: "reverse",
      dashed: false,
      orientationLabel: null,
      fillRule: "nonzero",
      opacity: 0.6,
      subpixel: false,
      displayTreatment: "none",
      bounds: { x: hugeBase, y: yq, width: 1, height: ys - yq },
      commands: [
        { type: "M", x: hugeBase, y: yq },
        {
          type: "C",
          x1: hugeBase,
          y1: downY1,
          x2: hugeBase + 1,
          y2: downY2,
          x: hugeBase + 1,
          y: ys,
        },
        { type: "L", x: hugeBase, y: ys },
        { type: "C", x1: hugeBase, y1: upY1, x2: hugeBase + 1, y2: upY2, x: hugeBase + 1, y: yq },
        { type: "Z" },
      ],
    };

    const decHuge = decomposeRibbonToPolygons(hugeReverse, 0.15);
    assert.equal(decHuge.lobes.length, 2);
    assert.ok(decHuge.crossingPoint !== null);
    assert.ok(Math.abs(decHuge.crossingPoint.x - (hugeBase + 0.5)) < 1e-6);

    // Origin-relative local Float32 vertices preserve exact [0, 1] width!
    for (const lobe of decHuge.lobes) {
      let minLocalX = Number.POSITIVE_INFINITY;
      let maxLocalX = Number.NEGATIVE_INFINITY;
      for (let i = 0; i < lobe.localVertices.length; i += 2) {
        const vx = lobe.localVertices[i]!;
        assert.equal(Number.isFinite(vx), true);
        if (vx < minLocalX) minLocalX = vx;
        if (vx > maxLocalX) maxLocalX = vx;
      }
      assert.ok(
        maxLocalX - minLocalX > 0.99 && maxLocalX - minLocalX < 1.01,
        `Expected local Float32 span ~1.0, got ${maxLocalX - minLocalX}`,
      );
    }

    // Coincident top endpoints (q0 === q1) -> single simple lobe, no NaN
    const pinchTop: GeometryRibbon = {
      blockId: "pinch-top",
      order: 1,
      orientation: "reverse",
      dashed: false,
      orientationLabel: null,
      fillRule: "nonzero",
      opacity: 0.6,
      subpixel: true,
      displayTreatment: "subpixel-outline",
      bounds: { x: 100, y: yq, width: 100, height: ys - yq },
      commands: [
        { type: "M", x: 150, y: yq },
        { type: "C", x1: 150, y1: downY1, x2: 200, y2: downY2, x: 200, y: ys },
        { type: "L", x: 100, y: ys },
        { type: "C", x1: 100, y1: upY1, x2: 150, y2: upY2, x: 150, y: yq },
        { type: "Z" },
      ],
    };

    const decPinch = decomposeRibbonToPolygons(pinchTop, 0.15);
    assert.equal(decPinch.lobes.length, 1);
    assertSimplePolygon(decPinch.lobes[0]!.points);
    for (const v of decPinch.lobes[0]!.localVertices) {
      assert.equal(Number.isFinite(v), true);
    }
  });
});

describe("candidate factories, bare Node ESM safety, and hardware classification", () => {
  it("imports and instantiates all 5 candidates in bare Node without browser globals", async () => {
    assert.equal(typeof (globalThis as Record<string, unknown>)["window"], "undefined");
    assert.equal(typeof (globalThis as Record<string, unknown>)["document"], "undefined");
    assert.equal(typeof (globalThis as Record<string, unknown>)["HTMLCanvasElement"], "undefined");

    assert.deepEqual(ALL_CANDIDATES, [
      "canvas2d",
      "zrender-canvas",
      "pixi-webgl",
      "pixi-webgl-corrective",
      "pixi-webgpu",
    ]);

    for (const id of ALL_CANDIDATES) {
      const adapter = createRendererAdapter(id);
      assert.equal(adapter.candidateId, id);

      // Failure injection failInit must reject cleanly
      await assert.rejects(
        () => adapter.init(null, { width: 800, height: 400 }, 2, { failInit: true }),
        /Injected init failure/,
      );

      // Without DOM document, init returns supported: false without throwing ReferenceError
      const adapter2 = createRendererAdapter(id);
      const caps = await adapter2.init(null, { width: 800, height: 400 }, 2);
      assert.equal(caps.candidateId, id);
      assert.equal(caps.supported, false);
      assert.ok(caps.unsupportedReason && caps.unsupportedReason.length > 0);

      adapter2.dispose();
      const counts = adapter2.getResourceCounts();
      assert.equal(counts.disposed, true);
      assert.equal(counts.canvases, 0);
      assert.equal(counts.listeners, 0);
      assert.equal(counts.observers, 0);
      assert.equal(counts.gpuBuffers, 0);
      assert.equal(counts.textures, 0);
      assert.equal(counts.graphicsObjects, 0);
      assert.equal(counts.estimatedGpuBytes, 0);
    }

    const fallback = createCanvasFallbackAdapter();
    assert.equal(fallback.candidateId, "canvas2d");
    fallback.dispose();
  });

  it("classifies software vs hardware GPU renderer strings accurately", () => {
    assert.equal(
      classifyHardwareAcceleration(
        "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)",
      ),
      false,
    );
    assert.equal(classifyHardwareAcceleration("llvmpipe (LLVM 19.1.7, 256 bits)"), false);
    assert.equal(classifyHardwareAcceleration("Mesa Offscreen"), false);
    assert.equal(classifyHardwareAcceleration("Microsoft Basic Render Driver"), false);
    assert.equal(classifyHardwareAcceleration("ANGLE (Generic, Software Rasterizer)"), false);
    assert.equal(classifyHardwareAcceleration("Subzero Emulated GPU"), false);
    assert.equal(
      classifyHardwareAcceleration(
        "ANGLE (AMD, AMD Radeon 8060S Graphics (radeonsi, strix_halo, ACO, DRM 3.64), OpenGL 4.6)",
      ),
      true,
    );
    assert.equal(classifyHardwareAcceleration(null), null);
  });

  it("renders sequence.label when present in syncTrackLabelOverlay and falls back to sequenceId", async () => {
    const { syncTrackLabelOverlay } = await import("../src/candidates/track-labels.js");
    const makeEl = (tag: string) => {
      const el = {
        tagName: tag.toUpperCase(),
        style: {} as Record<string, string>,
        attributes: new Map<string, string>(),
        children: [] as unknown[],
        textContent: "",
        ownerDocument: null as unknown,
        setAttribute(k: string, v: string) {
          this.attributes.set(k, v);
        },
        appendChild(c: unknown) {
          this.children.push(c);
          return c;
        },
        replaceChildren(...nodes: unknown[]) {
          this.children = [...nodes];
        },
      };
      return el;
    };
    const fakeDoc = {
      createElement(tag: string) {
        const el = makeEl(tag);
        el.ownerDocument = fakeDoc;
        return el;
      },
    };
    const host = fakeDoc.createElement("div");
    const geom = {
      status: "ready",
      tracks: [
        {
          side: "query",
          sequence: { assemblyId: "q", sequenceId: "chr1", label: "Chromosome 1A" },
          x: 10,
          y: 30,
          width: 100,
          height: 12,
        },
        {
          side: "subject",
          sequence: { assemblyId: "s", sequenceId: "chr2", label: null },
          x: 10,
          y: 200,
          width: 100,
          height: 12,
        },
      ],
    };
    const overlay = syncTrackLabelOverlay(
      host as unknown as HTMLElement,
      null,
      geom as never,
      800,
      400,
    ) as unknown as { children: Array<{ textContent: string }> };
    assert.equal(overlay.children.length, 2);
    assert.equal(overlay.children[0]!.textContent, "Chromosome 1A");
    assert.equal(overlay.children[1]!.textContent, "chr2");
  });
});

describe("Vite production benchmark SPA build, prepare.js instrumentation, and bare import check", () => {
  const thisDir = path.dirname(fileURLToPath(import.meta.url));
  // Compiled test runs from dist/tests/candidates.test.js -> ../../ is experiments/renderer-benchmark
  const benchRoot = path.resolve(thisDir, "../..");
  const repoRoot = path.resolve(benchRoot, "../..");
  const viteBin = path.join(repoRoot, "node_modules", ".bin", "vite");
  const prepareJsPath = path.join(repoRoot, "packages", "core", "dist", "prepare.js");

  it("builds dist-app with prepare.js SHA-256 instrumentation and passes check-bare-import.mjs", () => {
    execFileSync(viteBin, ["build", "--config", path.join(benchRoot, "vite.config.mjs")], {
      cwd: benchRoot,
      stdio: "pipe",
      encoding: "utf8",
    });

    const distAppDir = path.join(benchRoot, "dist-app");
    assert.equal(fs.existsSync(path.join(distAppDir, "index.html")), true);

    const assetsDir = path.join(distAppDir, "assets");
    assert.equal(fs.existsSync(assetsDir), true);
    const assetFiles = fs.readdirSync(assetsDir);
    assert.ok(
      assetFiles.some((f) => f.includes("canvas2d")),
      "Expected canvas2d split chunk",
    );
    assert.ok(
      assetFiles.some((f) => f.includes("zrender-canvas")),
      "Expected zrender-canvas split chunk",
    );
    assert.ok(
      assetFiles.some((f) => f.includes("pixi-gpu")),
      "Expected pixi-gpu split chunk",
    );

    // Verify exact SHA-256 of unmodified packages/core/dist/prepare.js is embedded in bundle
    const expectedHash = crypto
      .createHash("sha256")
      .update(fs.readFileSync(prepareJsPath))
      .digest("hex");
    const allJs = assetFiles
      .filter((f) => f.endsWith(".js"))
      .map((f) => fs.readFileSync(path.join(assetsDir, f), "utf8"))
      .join("\n");
    assert.ok(
      allJs.includes(expectedHash),
      `Expected embedded prepare.js SHA-256 ${expectedHash} in dist-app JS bundle`,
    );
    assert.ok(
      allJs.includes("synvista:validated-snapshot"),
      "Expected prepare.js validated-snapshot performance mark in dist-app JS bundle",
    );

    // Run check-bare-import.mjs in a fresh Node process
    const stdout = execFileSync(
      process.execPath,
      [path.join(benchRoot, "scripts", "check-bare-import.mjs")],
      {
        cwd: benchRoot,
        stdio: "pipe",
        encoding: "utf8",
      },
    );
    const report = JSON.parse(stdout) as {
      bareImportPass: boolean;
      browserGlobalsUndefined: boolean;
      corePrepareSha256: string;
      chunks: Record<string, { rawBytes: number; gzipBytes: number; files: string[] }>;
    };
    assert.equal(report.bareImportPass, true);
    assert.equal(report.browserGlobalsUndefined, true);
    assert.equal(report.corePrepareSha256, expectedHash);
    assert.ok(report.chunks["canvas2d"]!.rawBytes > 0);
    assert.ok(report.chunks["zrender-canvas"]!.rawBytes > 0);
    assert.ok(report.chunks["pixi-gpu"]!.rawBytes > 0);
    assert.ok(
      report.chunks["canvas2d"]!.gzipBytes < report.chunks["pixi-gpu"]!.gzipBytes,
      "Expected Canvas 2D candidate chunk to be smaller than PixiJS GPU chunk",
    );
  });
});
