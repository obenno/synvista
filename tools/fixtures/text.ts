import type { SequenceRef, SourceArtifact } from "../../packages/core/src/index.js";

export type TextArtifact = Omit<SourceArtifact, "sha256"> & {
  sha256: string;
  text: string;
  attribution: string;
};

export type ConversionDiagnostic = {
  severity: "error" | "warning" | "info";
  code: string;
  message: string;
  sourceId?: string;
  row?: number;
  field?: string;
  raw?: string;
  groupId?: string;
  blockIds?: string[];
  sequencePair?: { query: SequenceRef; subject: SequenceRef };
};

// Prefix + JSON tuple: delimiters in user-supplied identifiers can't collide.
export const fixtureId = (kind: string, ...parts: (string | number)[]) =>
  `${kind}:${JSON.stringify(parts)}`;

export function sourceRecord({ text: _text, attribution: _attribution, ...source }: TextArtifact) {
  return { ...source, id: fixtureId("source", source.id, source.sha256) };
}

export function rows(text: string) {
  return text.split(/\r\n|\n|\r/).map((raw, i) => ({ row: i + 1, raw }));
}

function coordinate(token: string | undefined) {
  if (token === undefined || !/^\d+$/.test(token)) return null;
  const value = Number(token);
  return Number.isSafeInteger(value) ? value : null;
}

export function readBed(artifact: TextArtifact, diagnostics: ConversionDiagnostic[]) {
  const sourceId = sourceRecord(artifact).id;
  const known = new Set<string>();
  return rows(artifact.text).flatMap(({ row, raw }) => {
    if (!raw) return [];
    const [sequenceId, rawStart, rawEnd, id, , token] = raw.split("\t");
    const issue = (code: string, field: string, message: string) =>
      diagnostics.push({ severity: "error", code, message, sourceId, row, field, raw });
    const start = coordinate(rawStart);
    const end = coordinate(rawEnd);
    if (!sequenceId || !id)
      issue("invalid-bed", "identity", "Expected BED sequence and feature IDs.");
    if (id !== undefined && known.has(id))
      issue("duplicate-id", "id", "Duplicate feature identity.");
    if (id) known.add(id);
    if (start === null || end === null || start >= end) {
      issue(
        "invalid-interval",
        "bounds",
        "Expected ascending nonnegative safe-integer BED bounds.",
      );
      return [];
    }
    if (!sequenceId || !id) return [];
    if (token !== undefined && !["+", "-", ".", "", "?"].includes(token))
      issue("invalid-bed", "strand", "Expected +, -, or unknown BED strand.");
    const strand = token === "+" ? "forward" : token === "-" ? "reverse" : "unknown";
    return [{ sequenceId, id, start, end, strand, row, raw } as const];
  });
}

export function readAnchors(artifact: TextArtifact, diagnostics: ConversionDiagnostic[]) {
  const sourceId = sourceRecord(artifact).id;
  const groups: {
    ordinal: number;
    row: number;
    rawHeader: string;
    entries: { queryId: string; subjectId: string; score: string; row: number; raw: string }[];
  }[] = [];
  for (const { row, raw } of rows(artifact.text)) {
    if (!raw) continue;
    const fields = raw.split("\t");
    // Only a single-field line can be a separator; tabs delimit physical records.
    if (fields.length === 1 && /^###(?:\s|$)/.test(raw)) {
      groups.push({ ordinal: groups.length + 1, row, rawHeader: raw, entries: [] });
      continue;
    }
    const group = groups.at(-1);
    const [queryId, subjectId, score] = fields;
    if (!group || fields.length !== 3 || !queryId || !subjectId || !score?.trim()) {
      diagnostics.push({
        severity: "error",
        code: "invalid-anchor",
        sourceId,
        row,
        raw,
        field: "anchor",
        message: "Expected three tab-separated fields inside a declared ### source group.",
      });
      continue;
    }
    group.entries.push({ queryId, subjectId, score, row, raw });
  }
  return groups;
}
