import { expect, test } from "vitest";
import { verifyGroup23Click } from "../../tools/fixtures/group23-click.ts";

const off = { label: "unranked", blockID: 7, oneBestSubject: false };
const on = { ...off, label: "ranked", oneBestSubject: true };
const first = { row: 3, group: 23, query: "q", subject: "left", rawScore: "07L" };
const second = { row: 8, group: 23, query: "q", subject: "right", rawScore: "9" };
const canonical = [
  { ...first, pairId: "A" },
  { ...second, pairId: "B" },
];
const actual = [
  ["declared", "s"],
  ["q", "right"],
  ["q", "left"],
];
const unranked = { ...off, liftedGroup23Rows: [second, first] };
const ranked = { ...on, liftedGroup23Rows: [second] };

test("verifies physical witnesses in native click order, with and without ranking", () => {
  expect(verifyGroup23Click(off, unranked, actual, canonical, ["A", "B"])).toEqual({
    group23Legacy: 2,
    group23Canonical: 2,
  });
  expect(verifyGroup23Click(on, ranked, actual.slice(0, 2), canonical, ["A", "B"])).toEqual({
    group23Legacy: 1,
    group23Canonical: 2,
  });
});

test.each([
  ["removed endpoint pair", first],
  ["different physical row", { ...second, row: first.row }],
  ["different raw score", { ...second, rawScore: first.rawScore }],
  ["different group", { ...second, group: 22 }],
])("rejects a same-count witness substitution: %s", (_difference, witness) => {
  const swapped = { ...ranked, liftedGroup23Rows: [witness] };
  expect(() => verifyGroup23Click(on, swapped, actual.slice(0, 2), canonical, ["A", "B"])).toThrow(
    /physical rows/,
  );
});

test("rejects ambiguous source rows for captured endpoints", () => {
  const duplicate = { ...second, pairId: "B", row: 11 };
  expect(() =>
    verifyGroup23Click(on, ranked, actual.slice(0, 2), [...canonical, duplicate], []),
  ).toThrow(/Ambiguous group-23 physical rows/);
});

test("rejects a same-size region-minus-declared set with another pair identity", () => {
  expect(() => verifyGroup23Click(off, unranked, actual, canonical, ["A", "declared"])).toThrow(
    /region-minus-declared/,
  );
});

test("binds even an empty witness list to its click", () => {
  const empty = { ...on, liftedGroup23Rows: [] };
  expect(() => verifyGroup23Click(off, empty, [], [], [])).toThrow(/click identity/);
});
