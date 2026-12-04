import { isDeepStrictEqual } from "node:util";

type Click = { label: string; blockID: number; oneBestSubject: boolean };
type LiftedRow = { row: number; group: number; query: string; subject: string; rawScore: string };

export function verifyGroup23Click(
  click: Click,
  reconciled: Click & { liftedGroup23Rows: LiftedRow[] },
  capturedPairs: readonly string[][],
  regionalGroup23Rows: readonly (LiftedRow & { pairId: string })[],
  regionalOnlyIds: readonly string[],
) {
  const { label, blockID, oneBestSubject } = click;
  if (
    label !== reconciled.label ||
    blockID !== reconciled.blockID ||
    oneBestSubject !== reconciled.oneBestSubject
  )
    throw new Error(`Mismatched reconciliation click identity (${label}).`);

  // The pinned sample has one physical lifted row per pair. Never select an
  // arbitrary witness if the same captured endpoints resolve to multiple rows.
  const byEndpoints = new Map(
    regionalGroup23Rows.map((row) => [JSON.stringify([row.query, row.subject]), row]),
  );
  if (byEndpoints.size !== regionalGroup23Rows.length)
    throw new Error(`Ambiguous group-23 physical rows (${label}).`);

  const capturedIds = new Set<string>();
  const physicalRows = capturedPairs.flatMap((pair) => {
    const match = byEndpoints.get(JSON.stringify(pair));
    if (!match) return [];
    const { pairId, ...row } = match;
    capturedIds.add(pairId);
    return [row];
  });
  if (!isDeepStrictEqual(physicalRows, reconciled.liftedGroup23Rows))
    throw new Error(`Mismatched captured group-23 physical rows (${label}).`);
  if (!oneBestSubject && !isDeepStrictEqual(capturedIds, new Set(regionalOnlyIds)))
    throw new Error(`Captured group-23 pairs differ from region-minus-declared pairs (${label}).`);

  return { group23Legacy: physicalRows.length, group23Canonical: byEndpoints.size };
}
