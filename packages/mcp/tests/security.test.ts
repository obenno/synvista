import { spawnSync } from "node:child_process";
import { chmod, mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import {
  createFilesystemPolicy,
  readUtf8WithinPolicy,
  statAndHashWithinPolicy,
  writeUtf8WithinPolicy,
} from "../src/security.js";
import {
  connectInMemoryMcp,
  createScoredCanonicalDataset,
  createTempWorkspace,
  parseErrorPayload,
} from "./helpers.js";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) await fn();
  }
});

describe("@axonflux/synvista-mcp Slice 6: filesystem security boundaries", () => {
  test("rejects path traversal and symlink escapes outside --allow-root", async () => {
    const allowed = await createTempWorkspace();
    const outside = await createTempWorkspace();
    cleanups.push(allowed.cleanup, outside.cleanup);

    const outsideDataset = await outside.writeJson("secret.json", createScoredCanonicalDataset());
    await symlink(outsideDataset, join(allowed.dir, "escape-link.json"));
    await symlink(outside.dir, join(allowed.dir, "escape-dir"));

    const conn = await connectInMemoryMcp({ allowRoots: [allowed.dir] });
    cleanups.push(conn.close);

    // Direct absolute path outside allowRoots
    const directRes = await conn.client.callTool({
      name: "load_dataset",
      arguments: { datasetPath: outsideDataset },
    });
    expect(directRes.isError).toBe(true);
    expect(parseErrorPayload(directRes).error.code).toBe("path-not-allowed");

    // Relative path traversal outside allowRoots (existing & nonexistent)
    const traversalExisting = await conn.client.callTool({
      name: "load_dataset",
      arguments: { datasetPath: join(allowed.dir, "..", "nonexistent-outside-file.json") },
    });
    expect(traversalExisting.isError).toBe(true);
    expect(parseErrorPayload(traversalExisting).error.code).toBe("path-not-allowed");

    // Symlink file escape
    const symFileRes = await conn.client.callTool({
      name: "load_dataset",
      arguments: { datasetPath: join(allowed.dir, "escape-link.json") },
    });
    expect(symFileRes.isError).toBe(true);
    expect(parseErrorPayload(symFileRes).error.code).toBe("path-not-allowed");

    // Symlink directory escape on query tool
    const symDirRes = await conn.client.callTool({
      name: "summarize_dataset",
      arguments: { datasetPath: join(allowed.dir, "escape-dir", "secret.json") },
    });
    expect(symDirRes.isError).toBe(true);
    expect(parseErrorPayload(symDirRes).error.code).toBe("path-not-allowed");

    // Symlink escape on convert_mcscan input
    const qBed = await allowed.writeText("q.bed", "chr1\t0\t10\tq1\n");
    const sBed = await allowed.writeText("s.bed", "chr1\t0\t10\ts1\n");
    const outsideSeed = await outside.writeText("seed.anchors", "###\nq1\ts1\t100\n");
    await symlink(outsideSeed, join(allowed.dir, "seed-link.anchors"));

    const convEscape = await conn.client.callTool({
      name: "convert_mcscan",
      arguments: {
        datasetId: "esc",
        queryBedPath: qBed,
        subjectBedPath: sBed,
        seedAnchorsPath: join(allowed.dir, "seed-link.anchors"),
        queryAssemblyId: "Q",
        subjectAssemblyId: "S",
      },
    });
    expect(convEscape.isError).toBe(true);
    expect(parseErrorPayload(convEscape).error.code).toBe("path-not-allowed");
  });

  test("supports repeatable allowRoots and enforces fatal UTF-8 and maxReadBytes", async () => {
    const rootA = await createTempWorkspace();
    const rootB = await createTempWorkspace();
    const rootC = await createTempWorkspace();
    cleanups.push(rootA.cleanup, rootB.cleanup, rootC.cleanup);

    const dsA = await rootA.writeJson("a.json", createScoredCanonicalDataset({ datasetId: "A" }));
    const dsB = await rootB.writeJson("b.json", createScoredCanonicalDataset({ datasetId: "B" }));
    const dsC = await rootC.writeJson("c.json", createScoredCanonicalDataset({ datasetId: "C" }));
    const badUtf8Path = join(rootA.dir, "bad-utf8.json");
    await writeFile(badUtf8Path, Buffer.from([0x7b, 0xff, 0xfe, 0x7d]));

    const conn = await connectInMemoryMcp({
      allowRoots: [rootA.dir, rootB.dir],
      maxReadBytes: 20_000,
    });
    cleanups.push(conn.close);

    expect(
      (await conn.client.callTool({ name: "load_dataset", arguments: { datasetPath: dsA } }))
        .isError,
    ).not.toBe(true);
    expect(
      (await conn.client.callTool({ name: "load_dataset", arguments: { datasetPath: dsB } }))
        .isError,
    ).not.toBe(true);

    const resC = await conn.client.callTool({
      name: "load_dataset",
      arguments: { datasetPath: dsC },
    });
    expect(resC.isError).toBe(true);
    expect(parseErrorPayload(resC).error.code).toBe("path-not-allowed");

    const badUtf8 = await conn.client.callTool({
      name: "load_dataset",
      arguments: { datasetPath: badUtf8Path },
    });
    expect(badUtf8.isError).toBe(true);
    expect(parseErrorPayload(badUtf8).error.code).toBe("invalid-utf8");

    const bigPath = await rootA.writeText("big.json", " ".repeat(25_000));
    const tooLarge = await conn.client.callTool({
      name: "load_dataset",
      arguments: { datasetPath: bigPath },
    });
    expect(tooLarge.isError).toBe(true);
    expect(parseErrorPayload(tooLarge).error.code).toBe("file-too-large");
  });

  test("read-only mode returns bounded inline SVG and rejects conversion writes", async () => {
    const ws = await createTempWorkspace();
    cleanups.push(ws.cleanup);
    const datasetPath = await ws.writeJson("d.json", createScoredCanonicalDataset());
    const qBed = await ws.writeText("q.bed", "chr1\t0\t10\tq1\nchr1\t20\t30\tq2\n");
    const sBed = await ws.writeText("s.bed", "chr1\t0\t10\ts1\nchr1\t20\t30\ts2\n");
    const seed = await ws.writeText("seed.anchors", "###\nq1\ts1\t100\nq2\ts2\t90\n");

    const conn = await connectInMemoryMcp({ allowRoots: [ws.dir] });
    cleanups.push(conn.close);

    const { tools } = await conn.client.listTools();
    expect(tools.find((t) => t.name === "render_svg")?.annotations?.readOnlyHint).toBe(true);
    expect(tools.find((t) => t.name === "convert_mcscan")?.annotations?.readOnlyHint).toBe(true);

    const outputPath = join(ws.dir, "out.svg");
    const request = {
      name: "render_svg",
      arguments: { datasetPath, view: "parallel", outputPath, overwrite: true },
    };
    const inline = await conn.client.callTool(request);
    expect(inline.structuredContent).toMatchObject({
      mode: "inline",
      artifact: { path: null },
      svg: expect.stringContaining("<svg"),
    });
    expect(inline.structuredContent).toMatchObject({
      svg: expect.not.stringContaining("<foreignObject"),
    });
    await expect(readFile(outputPath)).rejects.toMatchObject({ code: "ENOENT" });
    await writeFile(outputPath, "preserve");
    expect((await conn.client.callTool(request)).structuredContent).toMatchObject({
      mode: "inline",
      artifact: { path: null },
    });
    const capped = await connectInMemoryMcp({ allowRoots: [ws.dir], maxInlineSvgBytes: 10 });
    cleanups.push(capped.close);
    const overLimit = await capped.client.callTool(request);
    expect(overLimit.isError).toBe(true);
    expect(parseErrorPayload(overLimit).error.code).toBe("svg-inline-limit-exceeded");
    expect(await readFile(outputPath, "utf8")).toBe("preserve");

    const mcscanWrite = await conn.client.callTool({
      name: "convert_mcscan",
      arguments: {
        datasetId: "w",
        queryBedPath: qBed,
        subjectBedPath: sBed,
        seedAnchorsPath: seed,
        queryAssemblyId: "Q",
        subjectAssemblyId: "S",
        outputPath: join(ws.dir, "out.json"),
      },
    });
    expect(mcscanWrite.isError).toBe(true);
    expect(parseErrorPayload(mcscanWrite).error.code).toBe("write-disabled");
  });

  test("enforces overwrite protection, --output-dir isolation, --allow-write scope, and symlink write-escape rejection", async () => {
    const readRoot = await createTempWorkspace();
    const outRoot = await createTempWorkspace();
    const outside = await createTempWorkspace();
    cleanups.push(readRoot.cleanup, outRoot.cleanup, outside.cleanup);

    const datasetPath = await readRoot.writeJson("d.json", createScoredCanonicalDataset());
    const existingOutside = await outside.writeText("victim.svg", "DO NOT OVERWRITE");

    // Symlink attacks inside outRoot
    await symlink(existingOutside, join(outRoot.dir, "link-existing.svg"));
    await symlink(
      join(outside.dir, "created-via-dangling.svg"),
      join(outRoot.dir, "link-dangling.svg"),
    );
    await symlink(outside.dir, join(outRoot.dir, "link-dir"));
    await symlink(join(outside.dir, "missing-subdir"), join(outRoot.dir, "dangling-dir"));

    const connOutOnly = await connectInMemoryMcp({
      allowRoots: [readRoot.dir],
      outputDir: outRoot.dir,
    });
    cleanups.push(connOutOnly.close);

    const { tools } = await connOutOnly.client.listTools();
    expect(tools.find((t) => t.name === "render_svg")?.annotations?.readOnlyHint).toBe(false);

    // First write succeeds
    const firstWrite = await connOutOnly.client.callTool({
      name: "render_svg",
      arguments: { datasetPath, view: "parallel", width: 600, height: 300, outputPath: "fig.svg" },
    });
    expect(firstWrite.isError, JSON.stringify(firstWrite.content)).not.toBe(true);
    const figPath = (firstWrite.structuredContent as { artifact: { path: string } }).artifact.path;
    const firstContent = await readFile(figPath, "utf8");
    expect(firstContent).toContain('width="600"');

    // Second write without overwrite: true is rejected
    const secondWrite = await connOutOnly.client.callTool({
      name: "render_svg",
      arguments: { datasetPath, view: "parallel", width: 900, height: 300, outputPath: "fig.svg" },
    });
    expect(secondWrite.isError).toBe(true);
    expect(parseErrorPayload(secondWrite).error.code).toBe("file-exists");
    expect(await readFile(figPath, "utf8")).toBe(firstContent);

    // Second write WITH overwrite: true replaces file
    const thirdWrite = await connOutOnly.client.callTool({
      name: "render_svg",
      arguments: {
        datasetPath,
        view: "parallel",
        width: 900,
        height: 300,
        outputPath: "fig.svg",
        overwrite: true,
      },
    });
    expect(thirdWrite.isError, JSON.stringify(thirdWrite.content)).not.toBe(true);
    expect(await readFile(figPath, "utf8")).toContain('width="900"');

    // Writing to readRoot fails when only --output-dir is configured (not --allow-write)
    const writeInReadRoot = await connOutOnly.client.callTool({
      name: "render_svg",
      arguments: { datasetPath, view: "parallel", outputPath: join(readRoot.dir, "nope.svg") },
    });
    expect(writeInReadRoot.isError).toBe(true);
    expect(parseErrorPayload(writeInReadRoot).error.code).toBe("path-not-allowed");

    // Traversal escaping outputDir rejected
    const writeTraversal = await connOutOnly.client.callTool({
      name: "render_svg",
      arguments: { datasetPath, view: "parallel", outputPath: "../escape.svg" },
    });
    expect(writeTraversal.isError).toBe(true);
    expect(parseErrorPayload(writeTraversal).error.code).toBe("path-not-allowed");

    // Symlink to existing outside file rejected even with overwrite: true
    const symExistingWrite = await connOutOnly.client.callTool({
      name: "render_svg",
      arguments: {
        datasetPath,
        view: "parallel",
        outputPath: "link-existing.svg",
        overwrite: true,
      },
    });
    expect(symExistingWrite.isError).toBe(true);
    expect(parseErrorPayload(symExistingWrite).error.code).toBe("symlink-not-allowed");
    expect(await readFile(existingOutside, "utf8")).toBe("DO NOT OVERWRITE");

    // Dangling symlink pointing outside rejected
    const symDanglingWrite = await connOutOnly.client.callTool({
      name: "render_svg",
      arguments: { datasetPath, view: "parallel", outputPath: "link-dangling.svg" },
    });
    expect(symDanglingWrite.isError).toBe(true);
    expect(parseErrorPayload(symDanglingWrite).error.code).toBe("symlink-not-allowed");

    // Symlinked parent directory pointing outside rejected
    const symParentWrite = await connOutOnly.client.callTool({
      name: "render_svg",
      arguments: { datasetPath, view: "parallel", outputPath: "link-dir/escaped.svg" },
    });
    expect(symParentWrite.isError).toBe(true);
    expect(parseErrorPayload(symParentWrite).error.code).toBe("path-not-allowed");

    // Dangling symlinked parent directory rejected
    const danglingParentWrite = await connOutOnly.client.callTool({
      name: "render_svg",
      arguments: { datasetPath, view: "parallel", outputPath: "dangling-dir/nested/escaped.svg" },
    });
    expect(danglingParentWrite.isError).toBe(true);
    expect(parseErrorPayload(danglingParentWrite).error.code).toBe("symlink-not-allowed");

    // --allow-write permits writes inside --allow-root while still rejecting outside
    await mkdir(join(readRoot.dir, "sub"), { recursive: true });
    const connAllowWrite = await connectInMemoryMcp({
      allowRoots: [readRoot.dir],
      allowWrite: true,
    });
    cleanups.push(connAllowWrite.close);

    const allowedWrite = await connAllowWrite.client.callTool({
      name: "render_svg",
      arguments: {
        datasetPath,
        view: "parallel",
        outputPath: join(readRoot.dir, "sub", "allowed.svg"),
      },
    });
    expect(allowedWrite.isError, JSON.stringify(allowedWrite.content)).not.toBe(true);

    const disallowedWrite = await connAllowWrite.client.callTool({
      name: "render_svg",
      arguments: {
        datasetPath,
        view: "parallel",
        outputPath: join(outside.dir, "blocked.svg"),
      },
    });
    expect(disallowedWrite.isError).toBe(true);
    expect(parseErrorPayload(disallowedWrite).error.code).toBe("path-not-allowed");
  });

  test("prevents outside-root existence/type/symlink oracles, catches dangling write-root errors, and blocks inside-root symlink overwrites", async () => {
    const outRoot = await createTempWorkspace();
    const outside = await createTempWorkspace();
    cleanups.push(outRoot.cleanup, outside.cleanup);

    const outsideTarget = await outside.writeText("real.txt", "OUTSIDE");
    const outsideSymlink = join(outside.dir, "sym-outside.txt");
    const outsideDangling = join(outside.dir, "dangling-outside.txt");
    await symlink(outsideTarget, outsideSymlink);
    await symlink(join(outside.dir, "nonexistent.txt"), outsideDangling);

    const insideTarget = await outRoot.writeText("inside.txt", "KEEP_ME");
    const insideSymlink = join(outRoot.dir, "inside-link.txt");
    await symlink(insideTarget, insideSymlink);

    const policy = createFilesystemPolicy({ allowRoots: [outRoot.dir], outputDir: outRoot.dir });

    // All outside-root targets (directory, symlink, dangling symlink, missing file) must return
    // uniform "path-not-allowed" with zero existence/type/symlink oracle disclosure.
    for (const outsidePath of [
      outside.dir,
      outsideSymlink,
      outsideDangling,
      join(outside.dir, "does-not-exist.txt"),
    ]) {
      const res = await writeUtf8WithinPolicy(policy, outsidePath, "hello", true);
      expect(res.ok, `expected rejection for ${outsidePath}`).toBe(false);
      if (!res.ok) {
        expect(res.code, `oracle check for ${outsidePath}`).toBe("path-not-allowed");
      }
    }

    // Overwriting an inside-root symlink pointing to an inside-root file must fail cleanly without modifying target.
    const symInsideRes = await writeUtf8WithinPolicy(policy, "inside-link.txt", "CLOBBER", true);
    expect(symInsideRes.ok).toBe(false);
    if (!symInsideRes.ok) {
      expect(symInsideRes.code).toBe("symlink-not-allowed");
    }
    expect(await readFile(insideTarget, "utf8")).toBe("KEEP_ME");

    // Misconfigured outputDir pointing through a dangling symlink must return structured PolicyError, not throw.
    const badPolicy = createFilesystemPolicy({
      allowRoots: [outRoot.dir],
      outputDir: outsideDangling,
    });
    const badRootRes = await writeUtf8WithinPolicy(badPolicy, "file.txt", "hello", false);
    expect(badRootRes.ok).toBe(false);
    if (!badRootRes.ok) {
      expect(["symlink-not-allowed", "io-error"]).toContain(badRootRes.code);
    }
  });

  test("enforces exact maxReadBytes boundaries and symlink escapes in bounded fd readers", async () => {
    const allowed = await createTempWorkspace();
    const outside = await createTempWorkspace();
    cleanups.push(allowed.cleanup, outside.cleanup);

    const exactBytes = 64;
    const exactPath = await allowed.writeText("exact.txt", "a".repeat(exactBytes));
    const overPath = await allowed.writeText("over.txt", "a".repeat(exactBytes + 1));
    const outsideTarget = await outside.writeText("outside.txt", "secret");
    const escapeLink = join(allowed.dir, "escape.txt");
    await symlink(outsideTarget, escapeLink);

    const policy = createFilesystemPolicy({
      allowRoots: [allowed.dir],
      maxReadBytes: exactBytes,
    });

    // Exact boundary succeeds for both readUtf8WithinPolicy and statAndHashWithinPolicy
    const exactRead = await readUtf8WithinPolicy(policy, exactPath);
    expect(exactRead.ok).toBe(true);
    if (exactRead.ok) {
      expect(exactRead.bytes).toBe(exactBytes);
      const exactHash = await statAndHashWithinPolicy(policy, exactRead.realPath);
      expect(exactHash.ok).toBe(true);
      if (exactHash.ok) {
        expect(exactHash.sha256).toBe(exactRead.sha256);
      }
    }

    // maxReadBytes + 1 fails cleanly with file-too-large
    const overRead = await readUtf8WithinPolicy(policy, overPath);
    expect(overRead.ok).toBe(false);
    if (!overRead.ok) {
      expect(overRead.code).toBe("file-too-large");
    }
    const overHash = await statAndHashWithinPolicy(policy, overPath);
    expect(overHash.ok).toBe(false);
    if (!overHash.ok) {
      expect(overHash.code).toBe("file-too-large");
    }

    // Symlink escaping allowRoots fails cleanly with path-not-allowed in both readers
    const symRead = await readUtf8WithinPolicy(policy, escapeLink);
    expect(symRead.ok).toBe(false);
    if (!symRead.ok) {
      expect(symRead.code).toBe("path-not-allowed");
    }
    const symHash = await statAndHashWithinPolicy(policy, escapeLink);
    expect(symHash.ok).toBe(false);
    if (!symHash.ok) {
      expect(symHash.code).toBe("path-not-allowed");
    }
  });

  test("returns uniform path-not-allowed without OS errno leaks for ENOTDIR, ELOOP, and EACCES outside permitted roots", async () => {
    const allowed = await createTempWorkspace();
    const outside = await createTempWorkspace();
    cleanups.push(allowed.cleanup, outside.cleanup);

    const outsideRegular = await outside.writeText("regular.txt", "OUTSIDE_FILE");
    const outsideEnotdir = join(outsideRegular, "child.json");

    // Symlink loop outside permitted roots (ELOOP)
    const loopA = join(outside.dir, "loop-a");
    const loopB = join(outside.dir, "loop-b");
    await symlink(loopB, loopA);
    await symlink(loopA, loopB);

    // Symlink inside allowed pointing to outside regular file, probed with child suffix (ENOTDIR)
    const symToOutsideFile = join(allowed.dir, "sym-to-outside-file");
    await symlink(outsideRegular, symToOutsideFile);

    const probes = [
      outsideEnotdir,
      loopA,
      join(loopA, "child.json"),
      join(symToOutsideFile, "child.json"),
    ];

    // Unreadable directory outside permitted roots (EACCES when non-root on POSIX)
    if (
      process.platform !== "win32" &&
      typeof process.getuid === "function" &&
      process.getuid() !== 0
    ) {
      const lockedDir = join(outside.dir, "locked");
      await mkdir(lockedDir);
      await chmod(lockedDir, 0o000);
      cleanups.push(async () => {
        await chmod(lockedDir, 0o700).catch(() => {});
      });
      probes.push(join(lockedDir, "secret.json"));
    }

    const policy = createFilesystemPolicy({
      allowRoots: [allowed.dir],
      outputDir: allowed.dir,
    });

    for (const probe of probes) {
      const readRes = await readUtf8WithinPolicy(policy, probe);
      expect(readRes.ok, `read probe ${probe}`).toBe(false);
      if (!readRes.ok) {
        expect(readRes.code, `read code for ${probe}`).toBe("path-not-allowed");
        expect(readRes.message).not.toMatch(/ENOTDIR|EACCES|ELOOP/i);
      }

      const writeRes = await writeUtf8WithinPolicy(policy, probe, "payload", true);
      expect(writeRes.ok, `write probe ${probe}`).toBe(false);
      if (!writeRes.ok) {
        expect(writeRes.code, `write code for ${probe}`).toBe("path-not-allowed");
        expect(writeRes.message).not.toMatch(/ENOTDIR|EACCES|ELOOP/i);
      }
    }

    // Missing file strictly inside allowed root still reports file-not-found
    const missingInside = await readUtf8WithinPolicy(policy, join(allowed.dir, "missing.json"));
    expect(missingInside.ok).toBe(false);
    if (!missingInside.ok) {
      expect(missingInside.code).toBe("file-not-found");
    }
  });

  test("rejects FIFOs immediately with O_NONBLOCK without hanging", async () => {
    if (process.platform === "win32") return;

    const allowed = await createTempWorkspace();
    cleanups.push(allowed.cleanup);
    const fifoPath = join(allowed.dir, "hang.fifo");
    const mk = spawnSync("mkfifo", [fifoPath], { stdio: "ignore" });
    if (mk.error || mk.status !== 0) return;

    const policy = createFilesystemPolicy({
      allowRoots: [allowed.dir],
      outputDir: allowed.dir,
    });
    const res = await readUtf8WithinPolicy(policy, fifoPath);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe("invalid-path");
      expect(res.message).toMatch(/not a regular file/i);
    }

    const writeRes = await writeUtf8WithinPolicy(policy, fifoPath, "payload", true);
    expect(writeRes.ok).toBe(false);
    if (!writeRes.ok) {
      expect(writeRes.code).toBe("invalid-path");
      expect(writeRes.message).toMatch(/not a regular file/i);
    }
  });

  test("truncates existing longer regular file cleanly when overwrite: true writes shorter content", async () => {
    const outRoot = await createTempWorkspace();
    cleanups.push(outRoot.cleanup);

    const targetPath = await outRoot.writeText(
      "shrink.txt",
      "LONG_ORIGINAL_CONTENT_WITH_TRAILING_BYTES_0123456789",
    );
    const policy = createFilesystemPolicy({
      allowRoots: [outRoot.dir],
      outputDir: outRoot.dir,
    });

    const res = await writeUtf8WithinPolicy(policy, "shrink.txt", "short", true);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.receipt.bytes).toBe(5);
    }
    expect(await readFile(targetPath, "utf8")).toBe("short");
  });
});
