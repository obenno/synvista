import { expect, it } from "vitest";
import {
  createParallelChart,
  createCircularChart,
  createDensityChart,
  createMicroChart,
  createDotplotChart,
  SHINYSYN_CHART_STYLE,
} from "../src/index.js";
import { createFakeContainer, FakeDocument, loadCompactDatasets } from "./helpers/fake-dom.js";

const dataset = loadCompactDatasets()["scope-mapping"]!.unfiltered;
function host() {
  const { container } = createFakeContainer(new FakeDocument(), { width: 800, height: 400 });
  return container as unknown as HTMLElement;
}

it("rejects a misplaced color before committing a revision and preserves the preset on retry", async () => {
  const result = await createParallelChart(host(), {
    dataset,
    label: "Block comparison",
    backend: "canvas",
    ...SHINYSYN_CHART_STYLE,
  });
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  const chart = result.value;
  const id = dataset.blocks[0]!.id;
  expect(chart.selectBlock(id).ok).toBe(true);
  const before = chart.getStatus();
  const next = { ...dataset, revision: "next" };
  const failure = await chart.update({
    dataset: next,
    // @ts-expect-error Untyped callers need the same correction as TypeScript users.
    colors: { forwardFill: "red" },
  });
  expect(failure).toMatchObject({
    ok: false,
    diagnostics: [
      {
        code: "invalid-option",
        path: ["colors"],
        message: expect.stringContaining("options.colors"),
      },
    ],
  });
  expect(chart.getStatus()).toEqual(before);
  expect(chart.getSelection()?.blockId).toBe(id);
  const retry = await chart.update({
    dataset: next,
    options: { colors: { trackQueryFill: "#2962aa" } },
  });
  expect(retry.ok).toBe(true);
  expect(chart.getSelection()).toMatchObject({ blockId: id, revision: "next" });
  const svg = chart.exportSvg();
  if (!svg.ok) throw new Error(JSON.stringify(svg.diagnostics));
  expect(svg.value.svg).toContain("#2962aa");
  expect(svg.value.svg).toContain("#b27869");
  chart.dispose();
});

const base = { dataset, label: "Comparison", backend: "canvas" as const };
it("gives a usable creation or brush remedy for double-wrapped mount-only settings", async () => {
  const result = await createDensityChart(host(), base);
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  const chart = result.value;
  const initialBrush = { start: dataset.blocks[0]!.query.start, end: dataset.blocks[0]!.query.end };
  for (const [key, value, remedy] of [
    ["backend", "canvas", /creation/],
    ["initialBrush", initialBrush, /setBrushWindow/],
  ] as const) {
    const input: object = { options: { options: { [key]: value } } };
    expect(await chart.update({ ...input })).toMatchObject({
      ok: false,
      diagnostics: [{ path: ["options", "options", key], message: expect.stringMatching(remedy) }],
    });
  }
  expect(chart.setBrushWindow(initialBrush).ok).toBe(true);
  chart.dispose();
  const retry = await createDensityChart(host(), { ...base, initialBrush });
  expect(retry.ok).toBe(true);
  if (retry.ok) retry.value.dispose();
});
it("gives an actionable block, interval and revision error without changing selection", async () => {
  for (const create of [createParallelChart, createCircularChart]) {
    const result = await create(host(), base);
    if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
    const chart = result.value;
    expect(chart.selectBlock(dataset.blocks[0]!.id).ok).toBe(true);
    const selected = chart.getSelection();
    const missing = chart.selectBlock("missing");
    expect(missing).toMatchObject({
      ok: false,
      diagnostics: [{ path: ["blockId"], message: expect.stringMatching(/choose.*block/i) }],
    });
    const bad = structuredClone(dataset);
    bad.blocks[0]!.query.end = bad.blocks[0]!.query.start;
    const invalid = await chart.update({ dataset: bad });
    expect(invalid.ok).toBe(false);
    expect(invalid.diagnostics).toContainEqual(
      expect.objectContaining({
        path: ["blocks", 0, "query", "end"],
        message: expect.stringContaining("start < end"),
      }),
    );
    const changed = structuredClone(dataset);
    changed.blocks[0]!.orientation = "reverse";
    const conflict = await chart.update({ dataset: changed });
    expect(conflict).toMatchObject({
      ok: false,
      diagnostics: [
        { path: ["dataset", "revision"], message: expect.stringContaining("new revision") },
      ],
    });
    expect(chart.getSelection()).toEqual(selected);
    expect((await chart.update({ dataset: { ...changed, revision: "fixed" } })).ok).toBe(true);
    expect(chart.getSelection()?.revision).toBe("fixed");
    chart.dispose();
  }
});
it("explains both levels of the create and update envelopes", async () => {
  const wrong = { ...base, options: { colors: { forwardFill: "#abc" } } };
  expect(await createParallelChart(host(), wrong)).toMatchObject({
    ok: false,
    diagnostics: [
      {
        path: ["options", "colors"],
        message: expect.stringMatching(/colors.*alongside dataset/),
      },
    ],
  });
  const result = await createParallelChart(host(), base);
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  const chart = result.value;
  for (const [input, path, remedy] of [
    [{ options: { options: wrong.options } }, ["options", "options", "colors"], "options.colors"],
    [{ options: { dataset } }, ["options", "dataset"], "top level"],
    [{ backend: "auto" }, ["backend"], "creation"],
  ] as const) {
    const untyped: object = input;
    expect(await chart.update({ ...untyped, dataset })).toMatchObject({
      ok: false,
      diagnostics: [{ path, message: expect.stringContaining(remedy) }],
    });
  }
  chart.dispose();
});
it.each([
  ["arcAllocation", "half-circle", () => createCircularChart(host(), base)],
  ["displayMode", "bars", () => createDensityChart(host(), base)],
  [
    "scaleMode",
    "shared",
    () => createMicroChart(host(), { ...base, queryRegion: dataset.blocks[0]!.query }),
  ],
  ["colorBy", "orientation", () => createDotplotChart(host(), base)],
] as const)("directs a misplaced %s to the view's update options", async (field, value, mount) => {
  const result = await mount();
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  const chart = result.value;
  const before = chart.getStatus();
  const bad = await chart.update({ [field]: value, options: { label: "Pending" } });
  expect(bad).toMatchObject({
    ok: false,
    diagnostics: [{ path: [field], message: expect.stringContaining(`options.${field}`) }],
  });
  expect(chart.getStatus()).toEqual(before);
  expect((await chart.update({ options: { [field]: value } })).ok).toBe(true);
  chart.dispose();
});
