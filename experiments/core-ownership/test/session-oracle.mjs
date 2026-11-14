// Independent safe-sum S3 oracle for sessions and capacity scenes. Never used by core.
// Full huge-domain/numerical qualification remains in the existing literal corpus.
import { oracleSummary } from "./oracle.mjs";
export function oracleSessionLayout(data, viewport, visibleBlockIds) {
  const summary = oracleSummary(data),
    roles = ["query", "subject"];
  const rows = roles.map((side) => summary[side].filter((r) => r.displayDomain));
  const totals = rows.map((rs) =>
    rs.reduce((n, r) => n + r.displayDomain.end - r.displayDomain.start, 0),
  );
  if (!totals.every((n) => Number.isSafeInteger(n) && n > 0))
    throw new Error("Dry layout oracle requires nonempty safe-sum roles");
  const width = viewport.width - 32,
    gapCount = Math.max(...rows.map((rs) => rs.length)) - 1;
  const gap = gapCount > 0 && 12 * gapCount >= width ? width / (2 * gapCount) : 12;
  const scale = Math.min(...rows.map((rs, i) => (width - gap * (rs.length - 1)) / totals[i]));
  const tracks = [];
  for (const [i, side] of roles.entries()) {
    let offset = 0;
    for (const [j, row] of rows[i].entries()) {
      const span = row.displayDomain.end - row.displayDomain.start;
      tracks.push({
        side,
        sequence: row.sequence,
        domain: row.displayDomain,
        x: 16 + offset * scale + j * gap,
        y: side === "query" ? 32 : viewport.height - 44,
        width: span * scale,
        height: 12,
        extentBasis: row.extentBasis,
      });
      offset += span;
    }
  }
  const top = 44,
    bottom = viewport.height - 44;
  const ribbons = data.blocks.flatMap((b, order) => {
    if (!visibleBlockIds.includes(b.id)) return [];
    const x = (side, edge) => {
      const track = tracks.find(
        (t) =>
          t.side === side &&
          t.sequence.assemblyId === b[side].sequence.assemblyId &&
          t.sequence.sequenceId === b[side].sequence.sequenceId,
      );
      return track.x + (b[side][edge] - track.domain.start) * scale;
    };
    const q0 = x("query", "start"),
      q1 = x("query", "end"),
      s0 = x("subject", "start"),
      s1 = x("subject", "end");
    const [left, right] = b.orientation === "reverse" ? [s1, s0] : [s0, s1];
    return [
      {
        blockId: b.id,
        order,
        orientation: b.orientation,
        dashed: b.orientation === "unknown",
        label: b.orientation === "unknown" ? "orientation unknown" : b.orientation,
        commands: [
          ["M", q0, top],
          ["C", q0, top + (bottom - top) * 0.45, left, top + (bottom - top) * 0.55, left, bottom],
          ["L", right, bottom],
          ["C", right, top + (bottom - top) * 0.55, q1, top + (bottom - top) * 0.45, q1, top],
          ["Z"],
        ],
        bounds: {
          x: Math.min(q0, s0),
          y: top,
          width: Math.max(q1, s1) - Math.min(q0, s0),
          height: bottom - top,
        },
        fillRule: "nonzero",
        opacity: 0.6,
      },
    ];
  });
  return {
    status: "ready",
    tracks,
    ribbons,
    scale,
    effectiveGap: gap,
    emptyLabel: ribbons.length ? null : "No blocks",
    unavailable: Object.fromEntries(
      roles.map((side) => [
        side,
        summary[side].filter((r) => !r.displayDomain).map((r) => r.sequence),
      ]),
    ),
  };
}
