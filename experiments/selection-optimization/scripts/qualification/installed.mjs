import assert from "node:assert/strict";
import { constants, copyFileSync, cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { root, command, files, read, sha, verifyArtifact, write } from "./io.mjs";

export async function qualify(args) {
  if (args[0] === "--verify") {
    verifyArtifact(resolve(args[1]));
    console.log("Installed artifact verified");
    return;
  }
  assert.equal(args[0], "--out", "Use --out NEW_DIRECTORY");
  const out = resolve(args[1]);
  let retained;
  if (args.length > 2) {
    assert.equal(args[2], "--tarball");
    assert.equal(args[4], "--sha256");
    assert.equal(args.length, 6);
    assert(/^[a-f0-9]{64}$/.test(args[5]), "Retained tarball SHA256 required");
    retained = resolve(args[3]);
    assert.equal(sha(readFileSync(retained)), args[5], "Retained tarball hash mismatch");
  }
  mkdirSync(out, { recursive: false });
  const pack = retained
    ? {
        filename: basename(retained),
        files: JSON.parse(
          command(out, "retained-members", "python3", [
            "-c",
            "import json,sys,tarfile; t=tarfile.open(sys.argv[1]); m=t.getmembers(); assert all(x.isfile() and x.name.startswith('package/') and '..' not in x.name.split('/') for x in m); assert len({x.name for x in m})==len(m); print(json.dumps([{'path':x.name.removeprefix('package/'),'size':x.size} for x in m]))",
            retained,
          ]),
        ),
      }
    : JSON.parse(command(out, "pack", "npm", ["pack", "--json", "--pack-destination", out]))[0];
  const tarball = join(out, pack.filename),
    consumer = join(out, "consumer");
  if (retained) {
    copyFileSync(retained, tarball, constants.COPYFILE_EXCL);
    assert.equal(sha(readFileSync(tarball)), args[5]);
    write(join(out, "retained-tarball.json"), {
      source: retained,
      tarball,
      sha256: args[5],
      repacked: false,
      rule: "All installed members equal retained tarball; executable/declaration/Wasm/contract/package bytes also equal workspace. Only historical README may differ.",
    });
  }
  mkdirSync(consumer);
  write(join(out, "pack-listing.json"), pack);
  write(join(consumer, "package.json"), {
    name: "so08-independent-consumer",
    private: true,
    type: "module",
  });
  command(
    out,
    "install",
    "npm",
    ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", tarball],
    consumer,
  );
  const installed = join(consumer, "node_modules/@synvista-experiment/selection-optimization");
  const members = files(installed);
  assert.deepEqual(members.map((f) => f.path).sort(), pack.files.map((f) => f.path).sort());
  for (const member of members) {
    if (!retained || member.path !== "README.md")
      assert.equal(sha(readFileSync(join(root, member.path))), member.sha256, member.path);
    const bytes = command(out, `member-${member.path.replaceAll("/", "_")}`, "python3", [
      "-c",
      "import tarfile,sys,hashlib; print(hashlib.sha256(tarfile.open(sys.argv[1]).extractfile('package/'+sys.argv[2]).read()).hexdigest())",
      tarball,
      member.path,
    ]);
    assert.equal(bytes.trim(), member.sha256);
  }
  const importer = `import * as api from "@synvista-experiment/selection-optimization";\nexport { api };\nexport const entry = import.meta.resolve("@synvista-experiment/selection-optimization");\nexport const wasm = import.meta.resolve("@synvista-experiment/selection-optimization/kernel.wasm");\n`;
  writeFileSync(join(consumer, "measurement-import.mjs"), importer, { flag: "wx" });
  writeFileSync(
    join(consumer, "closed-exports.mjs"),
    `import assert from "node:assert/strict";\nimport * as api from "@synvista-experiment/selection-optimization";\nassert.equal('NumericColumns' in api,false);\nfor (const path of ['dist/input.js','dist/compact.js','dist/numeric-columns.js','dist/kernel.js']) await assert.rejects(import('@synvista-experiment/selection-optimization/'+path), {code:'ERR_PACKAGE_PATH_NOT_EXPORTED'});\nconsole.log(import.meta.resolve('@synvista-experiment/selection-optimization'));\n`,
    { flag: "wx" },
  );
  command(out, "closed-exports", process.execPath, ["closed-exports.mjs"], consumer);
  const tests = [
    "numeric-source",
    "coordinates",
    "coordinate-consumer",
    "coordinate-parity",
    "completed",
    "compact",
    "compact-parity",
    "compact-snapshot",
    "result-compact",
    "result-arrays",
    "snapshot",
    "request-mode",
    "counts",
    "count-coordinate",
    "count-numeric",
  ];
  for (const dir of ["test", "bench"]) mkdirSync(join(consumer, dir));
  for (const f of files(join(root, "bench")))
    copyFileSync(join(root, "bench", f.path), join(consumer, "bench", f.path));
  copyFileSync(
    join(root, "test/completed-fixture.mjs"),
    join(consumer, "test/completed-fixture.mjs"),
  );
  const rewrite = (source) =>
    source
      .replaceAll('"../dist/index.js"', '"@synvista-experiment/selection-optimization"')
      .replaceAll(
        'new URL("../dist/kernel.wasm", import.meta.url)',
        'new URL(import.meta.resolve("@synvista-experiment/selection-optimization/kernel.wasm"))',
      );
  for (const name of tests)
    writeFileSync(
      join(consumer, "test", `${name}.test.mjs`),
      rewrite(readFileSync(join(root, "test", `${name}.test.mjs`), "utf8")),
      { flag: "wx" },
    );
  command(
    out,
    "installed-behavior",
    process.execPath,
    ["--test", ...tests.map((n) => `test/${n}.test.mjs`)],
    consumer,
  );
  const served = join(out, "served");
  mkdirSync(served);
  mkdirSync(join(served, "pkg"));
  cpSync(join(installed, "dist"), join(served, "pkg/dist"), {
    recursive: true,
    errorOnExist: true,
  });
  cpSync(join(consumer, "bench"), join(served, "bench"), { recursive: true, errorOnExist: true });
  mkdirSync(join(served, "test"));
  copyFileSync(
    join(root, "test/completed-fixture.mjs"),
    join(served, "test/completed-fixture.mjs"),
  );
  const adaptations = [];
  for (const name of tests) {
    const source = readFileSync(join(root, "test", `${name}.test.mjs`), "utf8");
    const browser = source
      .replace(
        'import assert from "node:assert/strict";',
        'import assert, { test, runInNewContext } from "../bench/browser-test-host.mjs";',
      )
      .replace('import test from "node:test";\n', "")
      .replace('import { readFileSync } from "node:fs";\n', "")
      .replace('import { runInNewContext } from "node:vm";\n', "")
      .replaceAll('"../dist/index.js"', '"../pkg/dist/index.js"')
      .replace(
        'new WebAssembly.Module(readFileSync(new URL("../dist/kernel.wasm", import.meta.url)))',
        'await WebAssembly.compile(await (await fetch("/pkg/dist/kernel.wasm")).arrayBuffer())',
      );
    assert(!browser.includes("node:"), `Unadapted host import ${name}`);
    writeFileSync(join(served, "test", `${name}.test.mjs`), browser, { flag: "wx" });
    adaptations.push({
      name,
      sourceSha256: sha(source),
      browserSha256: sha(browser),
      changes:
        "Only host imports, Wasm read/compile and installed module URL; assertions and expectations unchanged. VM foreign realm uses iframe. Browser host implements exact Object.is/deep enumerable and typed element assertions.",
    });
  }
  writeFileSync(
    join(served, "index.html"),
    "<!doctype html><title>SO08 installed qualification</title><body></body>",
    { flag: "wx" },
  );
  write(join(out, "browser-adaptations.json"), adaptations);
  const artifact = {
    tarball,
    tarballSha256: sha(readFileSync(tarball)),
    consumer,
    installed,
    served,
    members,
    measurementImportSha256: sha(importer),
    harness: files(served).filter((f) => !f.path.startsWith("pkg/")),
    tests,
  };
  write(join(out, "artifact.json"), artifact);
  verifyArtifact(out);
  command(
    out,
    "installed-harness",
    process.execPath,
    [
      "--input-type=module",
      "-e",
      'import assert from "node:assert/strict"; import { summarize } from "./bench/qualified-workload.mjs"; await import("./bench/qualified-gather.mjs"); assert.deepEqual(summarize([1,2,3,4,5,6,7,100]), {n:8,min:1,median:4.5,p95:100,max:100}); console.log("Installed consumer harness: arithmetic median and nearest-rank p95 verified");',
    ],
    consumer,
  );
  await (await import("./types.mjs")).checkTypes(out, consumer);
  const browser = await (await import("./browser.mjs")).qualifyBrowsers(out, artifact);
  write(join(out, "accepted.json"), {
    artifactSha256: sha(readFileSync(join(out, "artifact.json"))),
    tarballSha256: artifact.tarballSha256,
    node: true,
    ...browser,
    scope:
      "Installed behavior/declarations/HTTP-byte qualification, not final performance. Required engines must all pass.",
  });
  console.log(JSON.stringify({ qualified: true, out, tarballSha256: artifact.tarballSha256 }));
}
