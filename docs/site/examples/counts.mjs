import { readFileSync } from "node:fs";
import { prepareDataset, selectBlock, selectRegions } from "@synvista/core";

function checked(result) {
  if (!result.ok) throw Error(JSON.stringify(result.diagnostics));
  return result.value;
}
const input = JSON.parse(readFileSync("reference-scores.json", "utf8"));
const ds = checked(prepareDataset(input));
const declared = checked(selectBlock(ds, input.blocks[0].id));
const { query, subject } = declared.block;
const contained = checked(
  selectRegions(ds, {
    query,
    subject,
    queryMode: "contained",
    subjectMode: "contained",
  }),
);
console.log("Declared", declared.pairs.length, declared.observations.length);
console.log("Contained", contained.pairs.length, contained.observations.length);
