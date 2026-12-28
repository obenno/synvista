import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  layoutParallel,
  prepareDataset,
  type GeometryRibbon,
  type SyntenyDataset,
} from "@axonflux/synvista-core";
import {
  createRibbonHitIndex,
  decomposeRibbonToPolygons,
  distanceToRibbonBoundary,
  pickRibbon,
  windingNumber,
  type RibbonLobe,
} from "../src/geometry-math.js";

const compactDatasets = JSON.parse(
  readFileSync(resolve(process.cwd(), "fixtures/canonical/compact/datasets.json"), "utf8"),
) as Record<string, { unfiltered: SyntenyDataset; referenceFiltered: SyntenyDataset }>;

function pointInLobeTriangles(px: number, py: number, lobe: RibbonLobe): boolean {
  const lx = px - lobe.originX;
  const ly = py - lobe.originY;
  const v = lobe.localVertices;
  const idx = lobe.indices;
  for (let i = 0; i < idx.length; i += 3) {
    const i0 = idx[i]! * 2;
    const i1 = idx[i + 1]! * 2;
    const i2 = idx[i + 2]! * 2;
    const ax = v[i0]!;
    const ay = v[i0 + 1]!;
    const bx = v[i1]!;
    const by = v[i1 + 1]!;
    const cx = v[i2]!;
    const cy = v[i2 + 1]!;

    const d1 = (lx - bx) * (ay - by) - (ax - bx) * (ly - by);
    const d2 = (lx - cx) * (by - cy) - (bx - cx) * (ly - cy);
    const d3 = (lx - ax) * (cy - ay) - (cx - ax) * (ly - ay);
    const hasNeg = d1 < -1e-5 || d2 < -1e-5 || d3 < -1e-5;
    const hasPos = d1 > 1e-5 || d2 > 1e-5 || d3 > 1e-5;
    if (!(hasNeg && hasPos)) return true;
  }
  return false;
}

describe("geometry-math: corrective lobe decomposition and analytical picking", () => {
  it("splits reverse ribbon (eligible-reverse-unequal) into two non-overlapping lobes meeting at crossingPoint", () => {
    const prep = prepareDataset(compactDatasets["eligible-reverse-unequal"]!.unfiltered);
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;

    const geom = layoutParallel(prep.value, { width: 800, height: 400 });
    expect(geom.ok).toBe(true);
    if (!geom.ok || geom.value.status !== "ready") return;

    expect(geom.value.ribbons).toHaveLength(1);
    const ribbon = geom.value.ribbons[0]!;
    expect(ribbon.orientation).toBe("reverse");

    const dec = decomposeRibbonToPolygons(ribbon);
    expect(dec.crossingPoint).not.toBeNull();
    expect(dec.lobes).toHaveLength(2);
    expect(dec.outlineChains.length).toBeGreaterThanOrEqual(1);

    const [upper, lower] = dec.lobes;
    expect(upper!.indices.length).toBeGreaterThanOrEqual(3);
    expect(lower!.indices.length).toBeGreaterThanOrEqual(3);

    // Upper and lower lobes must not overlap vertically across crossingPoint.y
    const crossY = dec.crossingPoint!.y;
    for (const pt of upper!.points) {
      expect(pt.y).toBeLessThanOrEqual(crossY + 1e-6);
    }
    for (const pt of lower!.points) {
      expect(pt.y).toBeGreaterThanOrEqual(crossY - 1e-6);
    }

    // Independent witness points inside upper and lower lobes must match both windingNumber and triangulated lobes
    const c0 = ribbon.commands[0] as { type: "M"; x: number; y: number };
    const c1 = ribbon.commands[1] as { type: "C"; x: number; y: number };
    const c2 = ribbon.commands[2] as { type: "L"; x: number; y: number };
    const c3 = ribbon.commands[3] as { type: "C"; x: number; y: number };

    const upperMidX = 0.5 * (c0.x + c3.x);
    const upperMidY = c0.y + 0.15 * (crossY - c0.y);
    const lowerMidX = 0.5 * (c1.x + c2.x);
    const lowerMidY = c1.y - 0.15 * (c1.y - crossY);

    expect(windingNumber(upperMidX, upperMidY, ribbon)).not.toBe(0);
    expect(windingNumber(lowerMidX, lowerMidY, ribbon)).not.toBe(0);
    expect(pointInLobeTriangles(upperMidX, upperMidY, upper!)).toBe(true);
    expect(pointInLobeTriangles(lowerMidX, lowerMidY, lower!)).toBe(true);
    expect(pointInLobeTriangles(upperMidX, upperMidY, lower!)).toBe(false);
    expect(pointInLobeTriangles(lowerMidX, lowerMidY, upper!)).toBe(false);
  });

  it("produces one simple lobe for forward and unknown-orientation ribbons", () => {
    const prepUnk = prepareDataset(compactDatasets["eligible-zero-covariance"]!.unfiltered);
    expect(prepUnk.ok).toBe(true);
    if (!prepUnk.ok) return;

    const geom = layoutParallel(prepUnk.value, { width: 800, height: 400 });
    expect(geom.ok).toBe(true);
    if (!geom.ok || geom.value.status !== "ready") return;

    const ribbon = geom.value.ribbons[0]!;
    expect(ribbon.orientation).toBe("unknown");
    expect(ribbon.dashed).toBe(true);

    const dec = decomposeRibbonToPolygons(ribbon);
    expect(dec.crossingPoint).toBeNull();
    expect(dec.lobes).toHaveLength(1);
    expect(dec.outlineChains.length).toBeGreaterThanOrEqual(1);
  });

  it("picks last-drawn overlapping ribbon and respects 2 CSS px hit tolerance on subpixel ribbons", () => {
    const prep = prepareDataset(compactDatasets["scores-overlap"]!.unfiltered);
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;

    const geom = layoutParallel(prep.value, { width: 800, height: 400 });
    expect(geom.ok).toBe(true);
    if (!geom.ok || geom.value.status !== "ready") return;

    // Construct two overlapping ribbons in explicit draw order [first, second]
    const baseRibbon = geom.value.ribbons[0]!;
    const first: GeometryRibbon = { ...baseRibbon, blockId: "first-drawn", order: 0 };
    const second: GeometryRibbon = { ...baseRibbon, blockId: "last-drawn", order: 1 };

    const c0 = baseRibbon.commands[0] as { type: "M"; x: number; y: number };
    const c3 = baseRibbon.commands[3] as { type: "C"; x: number; y: number };
    const cx = 0.5 * (c0.x + c3.x);
    const cy = c0.y + 4;
    expect(pickRibbon([first, second], cx, cy, 2)).toBe("last-drawn");
    expect(pickRibbon([second, first], cx, cy, 2)).toBe("first-drawn");

    // Subpixel ribbon (0.2px wide) must be pickable within 2 CSS px tolerance and miss beyond 2 CSS px
    const subpixelRibbon: GeometryRibbon = {
      blockId: "subpixel-1",
      order: 0,
      orientation: "forward",
      dashed: false,
      orientationLabel: null,
      commands: [
        { type: "M", x: 100, y: 44 },
        { type: "C", x1: 100, y1: 184, x2: 100, y2: 216, x: 100, y: 356 },
        { type: "L", x: 100.2, y: 356 },
        { type: "C", x1: 100.2, y1: 216, x2: 100.2, y2: 184, x: 100.2, y: 44 },
        { type: "Z" },
      ],
      bounds: { x: 100, y: 44, width: 0.2, height: 312 },
      fillRule: "nonzero",
      opacity: 0.6,
      subpixel: true,
      displayTreatment: "subpixel-outline",
    };

    expect(distanceToRibbonBoundary(101.7, 200, subpixelRibbon)).toBeCloseTo(1.5, 2);
    expect(pickRibbon([subpixelRibbon], 101.7, 200, 2)).toBe("subpixel-1");
    expect(pickRibbon([subpixelRibbon], 102.6, 200, 2)).toBeNull();

    // RibbonHitIndex matches reverse-order picking and returns null for suspended/null geometry
    const hitIndex = createRibbonHitIndex({ ...geom.value, ribbons: [first, second] });
    expect(hitIndex.pick(cx, cy, 2)).toBe("last-drawn");
    expect(hitIndex.pick(0, 0, 2)).toBeNull();
    expect(createRibbonHitIndex(null).pick(cx, cy, 2)).toBeNull();
    const suspendedGeom = layoutParallel(prep.value, { width: 0, height: 0 });
    expect(suspendedGeom.ok).toBe(true);
    if (suspendedGeom.ok) {
      expect(createRibbonHitIndex(suspendedGeom.value).pick(cx, cy, 2)).toBeNull();
    }
  });
});
