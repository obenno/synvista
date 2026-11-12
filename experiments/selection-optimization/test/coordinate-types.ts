import {
  consumeCompactCoordinates,
  consumeRowCoordinatesInto,
  Prepared,
  prepareFixture,
} from "../dist/index.js";
import type {
  CompactSelection,
  CoordinateBatch,
  CoordinateBatchReceipt,
  CoordinateOutput,
  CoordinateWorkspace,
  CoordinateReceipt,
  Selection,
} from "../dist/index.js";

function consume(selection: CompactSelection, rows: Selection): void {
  const workspace: CoordinateWorkspace = {
    query: new Float64Array(32),
    subject: new Float64Array(32),
    pairEndpoints: new Uint32Array(32),
  };
  const output: CoordinateOutput = { ...workspace, pairGeometry: new Float64Array(48) };
  const batch: CoordinateBatch = {
    query: { start: 0, count: 0, coordinates: workspace.query },
    subject: { start: 0, count: 0, coordinates: workspace.subject },
    pairs: { start: 0, count: 0, endpoints: workspace.pairEndpoints },
  };
  const result = selection.extractCoordinates(batch);
  if (result.ok) {
    const receipt: CoordinateBatchReceipt = result.value;
    // @ts-expect-error receipts are immutable, unlike caller-owned elements
    receipt.outputBytes = 0;
    // @ts-expect-error private coordinate storage is not returned
    receipt.buffer;
  }
  const completed = consumeCompactCoordinates(selection, workspace, output);
  if (completed.ok) {
    const receipt: CoordinateReceipt = completed.value;
    receipt.query[0] = -0;
    receipt.pairEndpoints[0] = 0;
  }
  consumeRowCoordinatesInto(rows, output);
  prepareFixture({}, "typescript", {
    snapshotArrayBuilder: "dense",
    resultArrayBuilder: "indexed-fill",
  });
  Prepared.prepare({}, "typescript", {
    snapshotArrayBuilder: "control",
    resultArrayBuilder: "control",
  });
  // @ts-expect-error batch ranges are numeric
  selection.extractCoordinates({ ...batch, query: { ...batch.query, start: "0" } });
  selection.extractCoordinates({
    ...batch,
    // @ts-expect-error coordinate bounds require Float64, not Float32
    query: { ...batch.query, coordinates: new Float32Array(2) },
  });
  selection.extractCoordinates({
    ...batch,
    // @ts-expect-error endpoints require Uint32, not floating coordinates
    pairs: { ...batch.pairs, endpoints: new Float64Array(2) },
  });
  // @ts-expect-error all three role batches are required for atomic validation
  selection.extractCoordinates({ query: batch.query, subject: batch.subject });
  // @ts-expect-error complete output includes pair geometry
  consumeCompactCoordinates(selection, workspace, workspace);
  // @ts-expect-error no arbitrary roles
  selection.extractCoordinates({ ...batch, other: batch.query });
}
void consume;
