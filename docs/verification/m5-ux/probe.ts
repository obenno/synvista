// Browser replay for #71. Only the shipped demo data and public entry points.
import { createDotplotChart, createParallelChart } from "@synvista/browser";
import { prepareDataset, selectBlock, selectRegions, summarizeDataset } from "@synvista/core";
import { getDemoSceneById } from "../../../demo/src/scenes.ts";

const scene = (id: string) => structuredClone(getDemoSceneById(id)!.dataset);
function value<T>(r: { ok: true; value: T } | { ok: false; diagnostics: unknown }): T {
  if (!r.ok) throw Error(JSON.stringify(r.diagnostics));
  return r.value;
}

function check(condition: boolean, task: string) {
  if (!condition) throw Error(task);
}

const small = scene("synthetic-mixed");
const prepared = value(prepareDataset(small));
const reverse = "syn-block-reverse";
const selection = value(selectBlock(prepared, reverse));
check(summarizeDataset(prepared).counts.pairs === 5, "mixed summary");
check(selection.pairs.map((p) => p.id).join() === "pair-rev-1,pair-rev-2", "reverse support");
const scores = scene("reference-scores");
const overlap = value(prepareDataset(scores));
const { id, query, subject } = scores.blocks[0]!;
const declared = value(selectBlock(overlap, id));
const region = value(selectRegions(overlap, { query, subject }));
check(declared.pairs.length === 8 && region.pairs.length === 7, "support versus containment");
check(
  declared.pairs.some((p) => p.query.featureId === "qTiny") &&
    !region.pairs.some((p) => p.query.featureId === "qTiny"),
  "excluded endpoint",
);

export async function recovery(host: HTMLElement) {
  const chart = value(
    await createParallelChart(host, { dataset: prepared, label: "Reverse support" }),
  );
  try {
    value(chart.selectBlock(reverse));
    const bad = await chart.update({ options: { colors: { forwardFill: "red" } } });
    check(!bad.ok && chart.getSelection()?.blockId === reverse, "reject invalid color atomically");
    value(await chart.update({ options: { colors: { forwardFill: "#2962aa" } } }));
    check(
      chart.getSelection()?.blockId === reverse && value(chart.exportSvg()).svg.includes("#2962aa"),
      "selection and fill after correction",
    );
    return bad.diagnostics;
  } finally {
    chart.dispose();
  }
}

function synthetic(datasetId: string, description: string) {
  const data = scene("synthetic-mixed");
  data.datasetId = datasetId;
  data.provenance.transformations.push({
    name: datasetId,
    description,
    version: "1",
    inputSourceIds: data.provenance.sourceIds,
    options: {},
  });
  return data;
}

export function crowded() {
  const data = synthetic(
    "overlap-500",
    "Lengthen labels and overlay 500 copies of the reverse block without membership evidence.",
  );
  for (const track of data.sequences)
    track.label = "Synthetic assembly / scaffold / alternate locus / " + track.id;
  for (let i = 0; i < 500; i++) {
    data.blocks.push({ ...data.blocks[1]!, id: `copy-${i}`, membershipCoverage: "unavailable" });
  }
  return value(prepareDataset(data));
}

function dense() {
  const d = synthetic(
    "dots-100k",
    "Replace all features and relationships with 100k synthetic pairs on two million-base sequences.",
  );
  d.features = [];
  d.anchorPairs = [];
  d.observations = [];
  d.blocks = [];
  d.memberships = [];
  for (const seq of d.sequences) if (seq.length) seq.length = 1_000_000;
  for (let i = 0; i < 100_000; i++) {
    const x = i * 10,
      y = (i * 70) % 1_000_000;
    d.features.push(
      { ...small.features[0]!, id: `q${i}`, start: x, end: x + 8 },
      { ...small.features[5]!, id: `s${i}`, start: y, end: y + 8 },
    );
    d.anchorPairs.push({
      id: `p${i}`,
      query: { annotationSetId: "syn-query-genes", featureId: `q${i}` },
      subject: { annotationSetId: "syn-subject-genes", featureId: `s${i}` },
    });
  }
  return value(prepareDataset(d));
}

const paint = () =>
  new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );

export async function stress(host: HTMLElement, width: number) {
  const blocks = crowded(),
    dots = dense(),
    results = [];
  for (const backend of ["auto", "canvas"] as const) {
    const opts = { width, height: 360, backend, label: "Synthetic stress" };
    const t = performance.now();
    const parallel = value(await createParallelChart(host, { ...opts, dataset: blocks }));
    await paint();
    const overlapMs = performance.now() - t;
    const overlapStatus = parallel.getStatus();
    parallel.dispose();
    const start = performance.now();
    const chart = value(await createDotplotChart(host, { ...opts, dataset: dots }));
    try {
      await paint();
      const firstMs = performance.now() - start;
      check(
        overlapStatus.state === "ready" &&
          overlapStatus.width === width &&
          chart.getStatus().activeBackend === overlapStatus.activeBackend,
        "matched size and backend",
      );
      check(chart.getStatus().visiblePairCount === 100_000, "full extent");
      const guard = chart.exportSvg();
      check(!guard.ok && guard.diagnostics[0]?.code === "resource-limit", "vector guard");
      const image = await createImageBitmap(value(await chart.exportPng({ scale: 2 })).blob);
      check(image.width === width * 2 && image.height === 720, "PNG fallback");
      image.close();
      const domain = { start: 0, end: 100_000 };
      const zoom = performance.now();
      value(chart.setViewport({ xDomain: domain, yDomain: domain }));
      await paint();
      const zoomMs = performance.now() - zoom;
      const ids = value(chart.getVisiblePairIds(1500));
      check(
        ids.totalVisible === 1429 &&
          ids.pairIds.includes("p1428") &&
          !ids.pairIds.includes("p1429"),
        "zoom endpoint",
      );
      check(value(chart.exportSvg()).emittedPoints === 1429, "zoom SVG");
      value(chart.resetZoom());
      check(chart.getStatus().visiblePairCount === 100_000, "reset");
      results.push({ width, active: chart.getStatus().activeBackend, overlapMs, firstMs, zoomMs });
    } finally {
      chart.dispose();
    }
  }
  return results;
}
