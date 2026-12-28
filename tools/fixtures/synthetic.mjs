import {
  prepareDataset,
  selectBlock,
  selectRegions,
  summarizeDataset,
} from "@axonflux/synvista-core";
import { endpoints, synthetic, value } from "./ledger.mjs";
import { sha256 } from "../../scripts/fixtures/files.mjs";

const inputPath = "fixtures/canonical/synthetic-inputs.json";
const attribution = "Self-authored SynVista T05 synthetic evidence (repository MIT license).";

function artifact(caseId, field, bytes) {
  return {
    id: `${caseId}/${field}`,
    kind: "synthetic",
    label: field,
    uri: `${inputPath}#${caseId}/${field}`,
    sha256: sha256(bytes),
    producer: { name: null, version: null },
    attribution,
  };
}

function textCase(id, config, queryRole, subjectRole) {
  const source = (field) => ({ ...artifact(id, field, config[field]), text: config[field] });
  const seed = source("seed");
  const lifted = source("lifted");
  return {
    datasetId: id,
    revision: "t05-synthetic-v1",
    query: { bed: source("query"), ...queryRole },
    subject: { bed: source("subject"), ...subjectRole },
    seed,
    lifted: [lifted],
    evidenceAccount: {
      available: [seed, lifted].map(({ id }) => ({ artifactId: id, scope: "all" })),
      expectedMissing: config.expectedMissing ?? [],
    },
  };
}

function blockOnly(config, inputHash) {
  const id = "block-only";
  const source = artifact(id, id, JSON.stringify(config));
  const { attribution: _attribution, ...origin } = source;
  const { query, subject, evidenceAccount, blockCoverage } = config;
  const options = { sourceInputSha256: inputHash, evidenceAccount, blockCoverage };
  const sides = [query, subject];
  const block = { query, subject, orientation: "unknown", sourceIds: [source.id], metrics: [] };
  const unfiltered = {
    schemaVersion: "0.1.0",
    datasetId: id,
    revision: `t05-synthetic-v1:${inputHash}`,
    coordinateSystem: "zero-based-half-open",
    comparison: Object.fromEntries(
      Object.entries({ query, subject }).map(([role, { sequence }]) => [
        role,
        {
          assemblyId: sequence.assemblyId,
          annotationSetId: `${sequence.assemblyId}-annotation`,
          sequenceIds: [sequence.sequenceId],
        },
      ]),
    ),
    assemblies: sides.map(({ sequence }) => ({ id: sequence.assemblyId, accession: null })),
    annotationSets: sides.map(({ sequence }) => ({
      id: `${sequence.assemblyId}-annotation`,
      assemblyId: sequence.assemblyId,
      version: null,
    })),
    sequences: sides.map(({ sequence }) => ({
      id: sequence.sequenceId,
      assemblyId: sequence.assemblyId,
      length: null,
    })),
    features: [],
    anchorPairs: [],
    observations: [],
    memberships: [],
    scoreDefinitions: [],
    blocks: blockCoverage.map((coverage) => ({ ...block, ...coverage })),
    sources: [origin],
    sourceGroups: [],
    sourceMappings: [],
    provenance: {
      sourceIds: [source.id],
      transformations: [
        {
          name: "explicit-synthetic-blocks",
          version: "1.0.0",
          inputSourceIds: [source.id],
          options,
          description:
            "Preserve supplied intervals and two distinct evidence accounts; no BED/anchor inference.",
        },
      ],
    },
  };
  return {
    dataset: unfiltered,
    report: { options, sourceArtifacts: [source], outcome: "supplied-canonical", diagnostics: [] },
  };
}

export function syntheticCases(inputs, inputHash, derive, validate) {
  const scope = derive(
    textCase(
      "scope-mapping",
      inputs["scope-mapping"],
      { assemblyId: "synthetic-q", annotationSetId: "synthetic-q-annotation" },
      { assemblyId: "synthetic-s", annotationSetId: "synthetic-s-annotation" },
    ),
  );
  const self = derive(
    textCase(
      "different-annotations-self",
      inputs["different-annotations-self"],
      { assemblyId: "fixture-self", annotationSetId: "genes", featureKind: "gene" },
      { assemblyId: "fixture-self", annotationSetId: "transcripts", featureKind: "transcript" },
    ),
  );
  const supplied = blockOnly(inputs["block-only"], inputHash);
  const blockDataset = validate(supplied.dataset, "block-only");
  const scopeDataset = scope.datasets.unfiltered;
  const prepared = value(prepareDataset(scopeDataset));
  const [first] = scopeDataset.blocks;
  const declared = value(selectBlock(prepared, first.id));
  const regional = value(selectRegions(prepared, { query: first.query, subject: first.subject }));
  const declaredIds = new Set(declared.pairs.map(({ id }) => id));
  const regionalIds = new Set(regional.pairs.map(({ id }) => id));
  const blockSummary = summarizeDataset(value(prepareDataset(blockDataset)));

  return {
    datasets: {
      "scope-mapping": scope.datasets,
      "different-annotations-self": self.datasets,
      "block-only": { unfiltered: blockDataset },
    },
    diagnostics: {
      "scope-mapping": scope.report,
      "different-annotations-self": self.report,
      "block-only": supplied.report,
    },
    entries: {
      "block-versus-region": synthetic(
        "block-versus-region",
        {
          caseId: "scope-mapping",
          block: 0,
          declared: declared.pairs.map(endpoints),
          regional: regional.pairs.map(endpoints),
          regionalOnly: regional.pairs.filter(({ id }) => !declaredIds.has(id)).map(endpoints),
          declaredOnly: declared.pairs.filter(({ id }) => !regionalIds.has(id)).map(endpoints),
        },
        "Both endpoints can be in bounds without source-group support for this block. The full-run ledger carries the actual block 22 comparison.",
      ),
      "localized-evidence": synthetic(
        "localized-evidence",
        {
          caseId: "scope-mapping",
          partitions: scope.report.partitions.map(
            ({ seedOrdinal, querySequenceId, subjectSequenceId }) => [
              seedOrdinal,
              querySequenceId,
              subjectSequenceId,
            ],
          ),
          coverage: scopeDataset.blocks.map(({ membershipCoverage }) => membershipCoverage),
          unassignedObservations: scope.report.unassignedObservationIds.length,
        },
        "Shifted separators, split partitions, ambiguous shared evidence, unassignable rows and scoped missing sources are separate conditions.",
      ),
      "different-annotations-self": synthetic(
        "different-annotations-self",
        {
          caseId: "different-annotations-self",
          comparison: self.datasets.unfiltered.comparison,
          pair: {
            query: self.datasets.unfiltered.anchorPairs[0].query,
            subject: self.datasets.unfiltered.anchorPairs[0].subject,
          },
        },
        "One assembly can play both roles with independently qualified annotation identities and kinds.",
      ),
      "block-only": synthetic(
        "block-only",
        {
          caseId: "block-only",
          query: blockSummary.query,
          subject: blockSummary.subject,
          coverage: blockSummary.coverageCounts,
        },
        "Explicitly supplied spans can supply data extents without BED records. Unavailable is distinct from a complete empty evidence account.",
      ),
    },
  };
}
