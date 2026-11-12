import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { files } from "../scripts/qualification/io.mjs";
import { resumeFixture } from "./qualified-resume-fixture.mjs";

function resume(fixture) {
  return spawnSync(
    process.execPath,
    [
      "scripts/run-qualified.mjs",
      "--protocol",
      fixture.path,
      "--out",
      fixture.out,
      "--pilot-cells",
      "2",
      "--resume",
    ],
    { encoding: "utf8" },
  );
}

test("resume rejects a damaged orphan completion before earlier work and preserves every file", () => {
  const fixture = resumeFixture();
  const orphan = fixture.complete("later-damaged.attempt-1");
  writeFileSync(
    join(orphan, "result.json"),
    readFileSync(join(orphan, "result.json"), "utf8") + " ",
  );
  const before = files(fixture.out);
  const result = spawnSync(
    process.execPath,
    [
      "scripts/run-qualified.mjs",
      "--protocol",
      fixture.path,
      "--out",
      fixture.out,
      "--pilot-cells",
      "2",
      "--resume",
    ],
    { encoding: "utf8" },
  );
  assert.notEqual(result.status, 0);
  assert.equal(existsSync(join(fixture.out, "earlier-missing")), false, result.stderr);
  assert.match(result.stderr, /Resume file changed/);
  assert.equal(existsSync(join(fixture.out, "runner.lock")), false);
  assert.deepEqual(files(fixture.out), before);
  assert.equal(JSON.parse(readFileSync(join(orphan, "completed.json"))).item.id, "later-damaged");
});

test("resume rejects a damaged gapped completion before earlier work without filling the gap", () => {
  const fixture = resumeFixture();
  mkdirSync(join(fixture.out, "later-damaged"));
  writeFileSync(join(fixture.out, "later-damaged/stderr.txt"), "immutable partial base");
  const damaged = fixture.complete("later-damaged.attempt-2");
  writeFileSync(
    join(damaged, "result.json"),
    readFileSync(join(damaged, "result.json"), "utf8") + " ",
  );
  const before = files(fixture.out);
  const result = resume(fixture);
  assert.notEqual(result.status, 0);
  assert.equal(existsSync(join(fixture.out, "earlier-missing")), false, result.stderr);
  assert.match(result.stderr, /Resume file changed/);
  assert.equal(existsSync(join(fixture.out, "later-damaged.attempt-1")), false);
  assert.deepEqual(files(fixture.out), before);
});

test("resume rejects an unknown completed cell before earlier work and retains its receipt", () => {
  const fixture = resumeFixture();
  fixture.complete("unknown-cell", { ...fixture.protocol.schedule[1], id: "unknown-cell" });
  const before = files(fixture.out);
  const result = resume(fixture);
  assert.notEqual(result.status, 0);
  assert.equal(existsSync(join(fixture.out, "earlier-missing")), false, result.stderr);
  assert.match(result.stderr, /Unknown result attempt/);
  assert.deepEqual(files(fixture.out), before);
});

test("resume rejects duplicate completions even when a gap hides the later completion", () => {
  const fixture = resumeFixture();
  fixture.complete("later-damaged");
  fixture.complete("later-damaged.attempt-2");
  const before = files(fixture.out);
  const result = resume(fixture);
  assert.notEqual(result.status, 0);
  assert.equal(existsSync(join(fixture.out, "earlier-missing")), false, result.stderr);
  assert.match(result.stderr, /Multiple completed attempts|Orphan\/gapped result attempts/);
  assert.deepEqual(files(fixture.out), before);
});

test("resume rejects two contiguous completions before earlier work", () => {
  const fixture = resumeFixture();
  fixture.complete("later-damaged");
  fixture.complete("later-damaged.attempt-1");
  const before = files(fixture.out);
  const result = resume(fixture);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Multiple completed attempts/);
  assert.equal(existsSync(join(fixture.out, "earlier-missing")), false);
  assert.deepEqual(files(fixture.out), before);
});

test("a labeled pilot refuses completed IDs outside its selected schedule", () => {
  const fixture = resumeFixture();
  fixture.complete("outside-labeled-pilot", fixture.protocol.schedule[2]);
  const before = files(fixture.out);
  const result = resume(fixture);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Unknown result attempt/);
  assert.equal(existsSync(join(fixture.out, "earlier-missing")), false);
  assert.deepEqual(files(fixture.out), before);
});

test("a malformed zero-padded attempt cannot hide an existing completion", () => {
  const fixture = resumeFixture();
  fixture.complete("later-damaged.attempt-01");
  const before = files(fixture.out);
  const result = resume(fixture);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Unknown result attempt/);
  assert.equal(existsSync(join(fixture.out, "earlier-missing")), false);
  assert.deepEqual(files(fixture.out), before);
});

test("an orphan partial attempt is refused without filling its missing base", () => {
  const fixture = resumeFixture();
  mkdirSync(join(fixture.out, "later-damaged.attempt-1"));
  writeFileSync(join(fixture.out, "later-damaged.attempt-1/stderr.txt"), "partial orphan");
  const before = files(fixture.out);
  const result = resume(fixture);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Orphan\/gapped result attempts/);
  assert.equal(existsSync(join(fixture.out, "earlier-missing")), false);
  assert.deepEqual(files(fixture.out), before);
});

test("a gapped partial attempt without completion is refused without filling the gap", () => {
  const fixture = resumeFixture();
  mkdirSync(join(fixture.out, "later-damaged"));
  mkdirSync(join(fixture.out, "later-damaged.attempt-3"));
  writeFileSync(join(fixture.out, "later-damaged.attempt-3/stderr.txt"), "partial gap");
  const before = files(fixture.out);
  const result = resume(fixture);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Orphan\/gapped result attempts without completion/);
  assert.equal(existsSync(join(fixture.out, "earlier-missing")), false);
  assert.equal(existsSync(join(fixture.out, "later-damaged.attempt-1")), false);
  assert.deepEqual(files(fixture.out), before);
});

test("valid completions after contiguous partial attempts resume without executing or overwriting", () => {
  const fixture = resumeFixture();
  fixture.complete("earlier-missing", fixture.protocol.schedule[0]);
  mkdirSync(join(fixture.out, "later-damaged"));
  writeFileSync(join(fixture.out, "later-damaged/stderr.txt"), "retained failed attempt");
  fixture.complete("later-damaged.attempt-1");
  const before = files(fixture.out);
  const result = resume(fixture);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(join(fixture.out, "later-damaged.attempt-2")), false);
  assert.deepEqual(
    files(fixture.out).filter((f) => !f.path.startsWith("accepted-")),
    before,
  );
});

test("a result symlink is rejected before runtime without following or modifying its target", (t) => {
  const fixture = resumeFixture();
  const source = join(fixture.out, "../symlink-target");
  renameSync(fixture.complete("later-damaged"), source);
  symlinkSync(source, join(fixture.out, "later-damaged"));
  t.after(() => unlinkSync(join(fixture.out, "later-damaged")));
  const before = readFileSync(join(source, "completed.json"));
  const result = resume(fixture);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Unexpected result symlink/);
  assert.equal(existsSync(join(fixture.out, "earlier-missing")), false);
  assert.deepEqual(readFileSync(join(source, "completed.json")), before);
  assert.equal(existsSync(join(fixture.out, "runner.lock")), false);
});

test("a valid orphan completion is reused without creating its missing base or any runtime", () => {
  const fixture = resumeFixture();
  fixture.complete("earlier-missing", fixture.protocol.schedule[0]);
  fixture.complete("later-damaged.attempt-3");
  const before = files(fixture.out);
  const result = resume(fixture);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(join(fixture.out, "later-damaged")), false);
  assert.equal(existsSync(join(fixture.out, "later-damaged.attempt-4")), false);
  assert.deepEqual(
    files(fixture.out).filter((f) => !f.path.startsWith("accepted-")),
    before,
  );
});

test("a valid gapped completion is reused without filling intermediate attempts or running again", () => {
  const fixture = resumeFixture();
  fixture.complete("earlier-missing", fixture.protocol.schedule[0]);
  mkdirSync(join(fixture.out, "later-damaged"));
  writeFileSync(join(fixture.out, "later-damaged/stderr.txt"), "preserved base before gap");
  fixture.complete("later-damaged.attempt-3");
  const before = files(fixture.out);
  const result = resume(fixture);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(join(fixture.out, "later-damaged.attempt-1")), false);
  assert.equal(existsSync(join(fixture.out, "later-damaged.attempt-2")), false);
  assert.deepEqual(
    files(fixture.out).filter((f) => !f.path.startsWith("accepted-")),
    before,
  );
});
