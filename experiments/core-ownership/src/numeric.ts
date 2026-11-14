export type Backing = "ordinary" | "typed";
export type Numeric = number[] | Float64Array | Uint32Array;
export function numeric(values: number[], backing: Backing, ordinals = false): Numeric {
  if (ordinals && values.some((v) => !Number.isInteger(v) || v < 0 || v > 0xffff_fffe))
    throw new RangeError("Ordinal/offset exceeds qualified Uint32 range.");
  return backing === "ordinary"
    ? values
    : ordinals
      ? new Uint32Array(values)
      : new Float64Array(values);
}
export type Adjacency = { offsets: Numeric; ordinals: Numeric };
export function adjacency(rows: number[][], backing: Backing): Adjacency {
  const offsets = [0],
    ordinals: number[] = [];
  for (const row of rows) {
    for (const value of row) ordinals.push(value);
    offsets.push(ordinals.length);
  }
  return { offsets: numeric(offsets, backing, true), ordinals: numeric(ordinals, backing, true) };
}
export function adjacent(table: Adjacency, row: number): number[] {
  const result: number[] = [];
  for (let i = table.offsets[row]!; i < table.offsets[row + 1]!; i++)
    result.push(table.ordinals[i]!);
  return result;
}
