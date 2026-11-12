import type { Fixture, JsonValue } from "../src/contract.js";
const json: JsonValue = { nested: [null, "ok", 1, true] };
// @ts-expect-error functions are not recursive JSON
const badFunction: JsonValue = { nested: [() => 1] };
// @ts-expect-error undefined is not recursive JSON
const badUndefined: JsonValue = { nested: { value: undefined } };
// @ts-expect-error required nullable field must be present
const missing: Fixture["assemblies"][number] = { id: "a" };
// @ts-expect-error optional nonnullable field rejects null
const nullLabel: Fixture["assemblies"][number] = { id: "a", accession: null, label: null };
// @ts-expect-error optional field rejects explicit undefined
const undefinedLabel: Fixture["assemblies"][number] = {
  id: "a",
  accession: null,
  label: undefined,
};
// @ts-expect-error closed biological record
const extra: Fixture["assemblies"][number] = { id: "a", accession: null, other: 1 };
void [json, badFunction, badUndefined, missing, nullLabel, undefinedLabel, extra];
