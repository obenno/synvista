import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { SyntenyDataset } from "@axonflux/synvista-core";
import { createSynvistaMcpServer, type SynvistaMcpServerOptions } from "../src/index.js";

const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
const compactDatasetsPath = join(repoRoot, "fixtures/canonical/compact/datasets.json");

export async function loadCompactFixtureDataset(
  name: string = "scores-overlap",
  variant: string = "unfiltered",
): Promise<SyntenyDataset> {
  const raw = JSON.parse(await readFile(compactDatasetsPath, "utf8")) as Record<
    string,
    Record<string, SyntenyDataset>
  >;
  const dataset = raw[name]?.[variant];
  if (!dataset) {
    throw new Error(`Compact fixture dataset ${name}.${variant} not found`);
  }
  return structuredClone(dataset);
}

export function createScoredCanonicalDataset(
  overrides?: Partial<{ datasetId: string; revision: string; blockCount: number }>,
): SyntenyDataset {
  const datasetId = overrides?.datasetId ?? "mcp-scored-test";
  const revision = overrides?.revision ?? "rev-1";
  const blockCount = overrides?.blockCount ?? 3;

  const features: SyntenyDataset["features"] = [];
  const anchorPairs: SyntenyDataset["anchorPairs"] = [];
  const observations: SyntenyDataset["observations"] = [];
  const blocks: SyntenyDataset["blocks"] = [];
  const memberships: SyntenyDataset["memberships"] = [];

  for (let b = 0; b < blockCount; b++) {
    const qBase = b * 1000;
    const sBase = b * 1000;
    const q1 = `q_${b}_1`;
    const q2 = `q_${b}_2`;
    const s1 = `s_${b}_1`;
    const s2 = `s_${b}_2`;
    const sAlt = `s_${b}_alt`;

    features.push(
      {
        annotationSetId: "ann-q",
        id: q1,
        sequence: { assemblyId: "asm-q", sequenceId: "chrQ1" },
        start: qBase,
        end: qBase + 100,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "ann-q",
        id: q2,
        sequence: { assemblyId: "asm-q", sequenceId: "chrQ1" },
        start: qBase + 200,
        end: qBase + 300,
        kind: "gene",
        strand: b % 2 === 0 ? "forward" : "reverse",
      },
      {
        annotationSetId: "ann-s",
        id: s1,
        sequence: { assemblyId: "asm-s", sequenceId: "chrS1" },
        start: sBase,
        end: sBase + 100,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "ann-s",
        id: s2,
        sequence: { assemblyId: "asm-s", sequenceId: "chrS1" },
        start: sBase + 200,
        end: sBase + 300,
        kind: "gene",
        strand: b % 2 === 0 ? "forward" : "reverse",
      },
      {
        annotationSetId: "ann-s",
        id: sAlt,
        sequence: { assemblyId: "asm-s", sequenceId: "chrS1" },
        start: sBase + 350,
        end: sBase + 450,
        kind: "gene",
        strand: "forward",
      },
    );

    const p1 = `pair_${b}_1`;
    const p2 = `pair_${b}_2`;
    const pAlt = `pair_${b}_alt`;
    anchorPairs.push(
      {
        id: p1,
        query: { annotationSetId: "ann-q", featureId: q1 },
        subject: { annotationSetId: "ann-s", featureId: s1 },
      },
      {
        id: p2,
        query: { annotationSetId: "ann-q", featureId: q2 },
        subject: { annotationSetId: "ann-s", featureId: s2 },
      },
      {
        id: pAlt,
        query: { annotationSetId: "ann-q", featureId: q1 },
        subject: { annotationSetId: "ann-s", featureId: sAlt },
      },
    );

    const o1 = `obs_${b}_1`;
    const o2 = `obs_${b}_2`;
    const oAlt = `obs_${b}_alt`;
    observations.push(
      {
        id: o1,
        pairId: p1,
        sourceId: "src-1",
        sourceGroup: { sourceId: "src-1", groupId: `grp_${b}` },
        sourceRecord: `${b * 3 + 1}`,
        tags: [],
        scores: [{ raw: "250", definitionId: "bitscore", numericValue: 250 }],
      },
      {
        id: o2,
        pairId: p2,
        sourceId: "src-1",
        sourceGroup: { sourceId: "src-1", groupId: `grp_${b}` },
        sourceRecord: `${b * 3 + 2}`,
        tags: [],
        scores: [{ raw: "180", definitionId: "bitscore", numericValue: 180 }],
      },
      {
        id: oAlt,
        pairId: pAlt,
        sourceId: "src-1",
        sourceGroup: { sourceId: "src-1", groupId: `grp_${b}` },
        sourceRecord: `${b * 3 + 3}`,
        tags: ["L"],
        scores: [{ raw: "120", definitionId: "bitscore", numericValue: 120 }],
      },
    );

    const blockId = `block_${b}`;
    blocks.push({
      id: blockId,
      query: {
        sequence: { assemblyId: "asm-q", sequenceId: "chrQ1" },
        start: qBase,
        end: qBase + 300,
      },
      subject: {
        sequence: { assemblyId: "asm-s", sequenceId: "chrS1" },
        start: sBase,
        end: sBase + 450,
      },
      orientation: b % 2 === 0 ? "forward" : "reverse",
      membershipCoverage: "complete",
      sourceIds: ["src-1"],
      metrics: [
        {
          name: "query-contained-features",
          value: 2,
          description: "Query features",
          sourceIds: ["src-1"],
        },
      ],
    });

    memberships.push(
      { blockId, pairId: p1, observationIds: [o1] },
      { blockId, pairId: p2, observationIds: [o2] },
      { blockId, pairId: pAlt, observationIds: [oAlt] },
    );
  }

  return {
    schemaVersion: "0.1.0",
    datasetId,
    revision,
    coordinateSystem: "zero-based-half-open",
    comparison: {
      query: { assemblyId: "asm-q", annotationSetId: "ann-q", sequenceIds: ["chrQ1"] },
      subject: { assemblyId: "asm-s", annotationSetId: "ann-s", sequenceIds: ["chrS1"] },
    },
    assemblies: [
      { id: "asm-q", accession: null },
      { id: "asm-s", accession: null },
    ],
    sequences: [
      { assemblyId: "asm-q", id: "chrQ1", length: blockCount * 1000 + 1000 },
      { assemblyId: "asm-s", id: "chrS1", length: blockCount * 1000 + 1000 },
    ],
    annotationSets: [
      { id: "ann-q", assemblyId: "asm-q", version: null },
      { id: "ann-s", assemblyId: "asm-s", version: null },
    ],
    features,
    anchorPairs,
    observations,
    blocks,
    memberships,
    sources: [
      {
        id: "src-1",
        kind: "synthetic",
        label: "synthetic",
        uri: null,
        sha256: null,
        producer: { name: "test", version: "0.0.0" },
      },
    ],
    sourceGroups: Array.from({ length: blockCount }, (_, b) => ({
      sourceId: "src-1",
      id: `grp_${b}`,
      rawHeader: `### group ${b}`,
      ordinal: b + 1,
    })),
    sourceMappings: Array.from({ length: blockCount }, (_, b) => ({
      id: `map_${b}`,
      sourceGroup: { sourceId: "src-1", groupId: `grp_${b}` },
      blockIds: [`block_${b}`],
      basis: {
        kind: "explicit",
        observationIds: [`obs_${b}_1`, `obs_${b}_2`, `obs_${b}_alt`],
        description: "Synthetic test mapping.",
      },
    })),
    scoreDefinitions: [
      {
        id: "bitscore",
        name: "Bitscore",
        description: "Synthetic bitscore",
        units: "bits",
        direction: "higher",
      },
    ],
    provenance: {
      sourceIds: ["src-1"],
      transformations: [],
    },
  };
}

export async function createTempWorkspace(): Promise<{
  dir: string;
  writeJson: (relPath: string, data: unknown) => Promise<string>;
  writeText: (relPath: string, text: string) => Promise<string>;
  cleanup: () => Promise<void>;
}> {
  const dir = await mkdtemp(join(tmpdir(), "synvista-mcp-test-"));
  return {
    dir,
    async writeJson(relPath: string, data: unknown): Promise<string> {
      const fullPath = join(dir, relPath);
      await writeFile(fullPath, JSON.stringify(data), "utf8");
      return fullPath;
    },
    async writeText(relPath: string, text: string): Promise<string> {
      const fullPath = join(dir, relPath);
      await writeFile(fullPath, text, "utf8");
      return fullPath;
    },
    async cleanup(): Promise<void> {
      await rm(dir, { recursive: true, force: true });
    },
  };
}

export function parseErrorPayload(res: Record<string, unknown>): {
  error: { code: string; message: string };
} {
  const content = res["content"] as Array<{ type: string; text: string }> | undefined;
  const first = content?.[0];
  if (!first) {
    throw new Error(`Expected text error content, received: ${JSON.stringify(res)}`);
  }
  return JSON.parse(first.text) as { error: { code: string; message: string } };
}

export async function connectInMemoryMcp(options: SynvistaMcpServerOptions) {
  const handle = createSynvistaMcpServer(options);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "synvista-mcp-test-client", version: "0.0.0" });
  await Promise.all([handle.server.connect(serverTransport), client.connect(clientTransport)]);

  return {
    client,
    handle,
    async close(): Promise<void> {
      await Promise.all([client.close(), handle.server.close()]);
    },
  };
}
