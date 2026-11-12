export const tasks = ["count", "inspect", "coordinates", "full-rows"];
const candidate = (id, representation, overrides = {}, reuse = false) => ({
  id,
  representation,
  reuse,
  options: {
    snapshotArrayBuilder: "control",
    resultArrayBuilder: "control",
    numericSource: "rows",
    ...overrides,
  },
  tasks: representation === "direct" ? ["count"] : [...tasks],
  notApplicable: representation === "direct" ? ["inspect", "coordinates", "full-rows"] : [],
});
export const candidates = [
  candidate("row-control", "row"),
  candidate("row-result", "row", { resultArrayBuilder: "indexed-fill" }),
  candidate("row-snapshot", "row", { snapshotArrayBuilder: "dense" }),
  candidate("row-reuse", "row", {}, true),
  candidate("compact-row", "compact", {}, true),
  candidate("compact-columns", "compact", { numericSource: "columns" }, true),
  candidate("direct-count", "direct"),
  candidate("row-dense-indexed", "row", {
    snapshotArrayBuilder: "dense",
    resultArrayBuilder: "indexed-fill",
  }),
  candidate(
    "compact-dense-indexed-columns",
    "compact",
    { snapshotArrayBuilder: "dense", resultArrayBuilder: "indexed-fill", numericSource: "columns" },
    true,
  ),
];
export const value = (result) => {
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return result.value;
};
export const output = (q, s, p) => ({
  query: new Float64Array(q * 4),
  subject: new Float64Array(s * 4),
  pairEndpoints: new Uint32Array(p * 2),
  pairGeometry: new Float64Array(p * 3),
});
export const workspace = (capacity = 64) => ({
  query: new Float64Array(capacity * 2),
  subject: new Float64Array(capacity * 2),
  pairEndpoints: new Uint32Array(capacity * 2),
});
export function select(api, prepared, candidate, request) {
  return value(
    prepared[
      candidate.representation === "compact"
        ? "selectCompact"
        : candidate.representation === "direct"
          ? "countRegions"
          : "selectRegions"
    ](request),
  );
}
export function consume(api, candidate, task, selection, scratch, buffers) {
  if (candidate.representation === "direct") return api.consumeDirectCount(selection);
  if (candidate.representation === "compact") {
    if (task === "coordinates")
      return value(api.consumeCompactCoordinates(selection, scratch, buffers));
    return value(
      api[
        {
          count: "consumeCompactCount",
          inspect: "consumeCompactInspection",
          "full-rows": "consumeCompactFullRows",
        }[task]
      ](selection),
    );
  }
  if (task === "coordinates" && candidate.reuse)
    return value(api.consumeRowCoordinatesInto(selection, buffers));
  return api[
    {
      count: "consumeCount",
      inspect: "consumeInspection",
      coordinates: "consumeCoordinates",
      "full-rows": "consumeFullRows",
    }[task]
  ](selection);
}
export const dispose = (candidate, selection) => {
  if (candidate.representation === "compact") selection.dispose();
};
