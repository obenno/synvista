import type {
  AnchorEntry,
  AnchorGroup,
  BedRecord,
  McscanDiagnostic,
  McscanDiagnosticCode,
  ParseAnchorsOptions,
  ParseAnchorsResult,
  ParseBedOptions,
  ParseBedResult,
  ParseChromSizesOptions,
  ParseChromSizesResult,
  SequenceLengthEntry,
} from "./types.js";

export function splitRows(text: string): { row: number; raw: string }[] {
  return text.split(/\r\n|\n|\r/).map((raw, i) => ({ row: i + 1, raw }));
}

function parseNonNegativeSafeInt(token: string | undefined): number | null {
  if (token === undefined || !/^\d+$/.test(token)) return null;
  const value = Number(token);
  return Number.isSafeInteger(value) ? value : null;
}

function rowDiagnostic(
  severity: "error" | "warning",
  code: McscanDiagnosticCode,
  field: string,
  message: string,
  row: number,
  raw: string,
  sourceId?: string,
): McscanDiagnostic {
  return {
    severity,
    code,
    message,
    row,
    field,
    raw,
    ...(sourceId !== undefined ? { sourceId } : {}),
  };
}

export function parseBed(text: string, options?: ParseBedOptions): ParseBedResult {
  const sourceId = options?.sourceId;
  const diagnostics: McscanDiagnostic[] = [];
  const records: BedRecord[] = [];
  const known = new Set<string>();

  for (const { row, raw } of splitRows(text)) {
    if (!raw) continue;
    const fields = raw.split("\t");
    const [sequenceId, rawStart, rawEnd, id, rawScore, strandToken] = fields;
    const start = parseNonNegativeSafeInt(rawStart);
    const end = parseNonNegativeSafeInt(rawEnd);

    if (!sequenceId || !id) {
      diagnostics.push(
        rowDiagnostic(
          "error",
          "invalid-bed",
          "identity",
          "Expected BED sequence and feature IDs.",
          row,
          raw,
          sourceId,
        ),
      );
    }
    if (id !== undefined && id !== "" && known.has(id)) {
      diagnostics.push(
        rowDiagnostic(
          "error",
          "duplicate-id",
          "id",
          `Duplicate feature identity "${id}".`,
          row,
          raw,
          sourceId,
        ),
      );
    }
    if (id) known.add(id);

    if (start === null || end === null || start >= end) {
      diagnostics.push(
        rowDiagnostic(
          "error",
          "invalid-interval",
          "bounds",
          "Expected ascending nonnegative safe-integer BED bounds [start, end).",
          row,
          raw,
          sourceId,
        ),
      );
      continue;
    }
    if (!sequenceId || !id) continue;

    if (strandToken !== undefined && !["+", "-", ".", "", "?"].includes(strandToken)) {
      diagnostics.push(
        rowDiagnostic(
          "error",
          "invalid-bed",
          "strand",
          `Expected +, -, ., ?, or empty BED strand; received "${strandToken}".`,
          row,
          raw,
          sourceId,
        ),
      );
    }
    const strand = strandToken === "+" ? "forward" : strandToken === "-" ? "reverse" : "unknown";
    records.push({
      sequenceId,
      id,
      start,
      end,
      score: rawScore !== undefined ? rawScore : null,
      strand,
      row,
      raw,
    });
  }

  return {
    ok: diagnostics.every((d) => d.severity !== "error"),
    records,
    diagnostics,
  };
}

export function parseAnchors(text: string, options?: ParseAnchorsOptions): ParseAnchorsResult {
  const sourceId = options?.sourceId;
  const diagnostics: McscanDiagnostic[] = [];
  const groups: {
    ordinal: number;
    row: number;
    rawHeader: string;
    entries: AnchorEntry[];
  }[] = [];

  for (const { row, raw } of splitRows(text)) {
    if (!raw) continue;
    const fields = raw.split("\t");
    // Only a single-field line starting with ### (followed by whitespace or EOL) opens a group.
    if (fields.length === 1 && /^###(?:\s|$)/.test(raw)) {
      groups.push({ ordinal: groups.length + 1, row, rawHeader: raw, entries: [] });
      continue;
    }
    const group = groups.at(-1);
    const [queryId, subjectId, score] = fields;
    if (!group || fields.length !== 3 || !queryId || !subjectId || !score?.trim()) {
      diagnostics.push(
        rowDiagnostic(
          "error",
          "invalid-anchor",
          "anchor",
          "Expected three tab-separated fields inside a declared ### source group.",
          row,
          raw,
          sourceId,
        ),
      );
      continue;
    }
    group.entries.push({ queryId, subjectId, score, row, raw });
  }

  return {
    ok: diagnostics.every((d) => d.severity !== "error"),
    groups: groups as readonly AnchorGroup[],
    diagnostics,
  };
}

export function parseChromSizes(
  text: string,
  options?: ParseChromSizesOptions,
): ParseChromSizesResult {
  const sourceId = options?.sourceId;
  const sourceLabel = options?.sourceLabel ?? sourceId ?? "chrom.sizes";
  const diagnostics: McscanDiagnostic[] = [];
  const lengths: SequenceLengthEntry[] = [];
  const seen = new Set<string>();

  for (const { row, raw } of splitRows(text)) {
    if (!raw) continue;
    const fields = raw.split("\t");
    if (fields.length < 2) {
      diagnostics.push(
        rowDiagnostic(
          "error",
          "invalid-chrom-sizes",
          "row",
          "Expected at least two tab-separated columns (sequenceId and positive integer length).",
          row,
          raw,
          sourceId,
        ),
      );
      continue;
    }
    const [sequenceId, rawLength] = fields;
    if (!sequenceId) {
      diagnostics.push(
        rowDiagnostic(
          "error",
          "invalid-chrom-sizes",
          "sequenceId",
          "Expected a nonempty sequence ID in column 1.",
          row,
          raw,
          sourceId,
        ),
      );
      continue;
    }
    const parsedLength = parseNonNegativeSafeInt(rawLength);
    if (parsedLength === null || parsedLength <= 0) {
      diagnostics.push(
        rowDiagnostic(
          "error",
          "invalid-chrom-sizes",
          "length",
          "Expected a positive safe-integer sequence length in column 2.",
          row,
          raw,
          sourceId,
        ),
      );
      continue;
    }
    if (seen.has(sequenceId)) {
      diagnostics.push(
        rowDiagnostic(
          "error",
          "duplicate-id",
          "sequenceId",
          `Duplicate sequence length entry for "${sequenceId}".`,
          row,
          raw,
          sourceId,
        ),
      );
      continue;
    }
    seen.add(sequenceId);
    lengths.push({ sequenceId, length: parsedLength, source: sourceLabel, row });
  }

  return {
    ok: diagnostics.every((d) => d.severity !== "error"),
    lengths,
    diagnostics,
  };
}
