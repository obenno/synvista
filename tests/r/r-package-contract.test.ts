import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import {
  selectBlock,
  summarizeDataset,
  validateDataset,
  type SyntenyDataset,
} from "@axonflux/synvista-core";
import {
  createLinkRegistry,
  createSynvistaBridge,
  prepareSynvistaPayload,
  unpackSynvistaPayload,
  type SynvistaLinkDeclaration,
  type SynvistaWidgetPayload,
} from "@axonflux/synvista-shiny";
import { createHostElement } from "../../packages/shiny/tests/helpers/test-env.js";

const ROOT = process.cwd();
const R_PIXI_MANIFEST = resolve(ROOT, "r/pixi.toml");
const R_PKG_DIR = resolve(ROOT, "r");

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

interface RRunner {
  readonly command: string;
  readonly prefixArgs: readonly string[];
}

function detectRRunner(): RRunner | null {
  const override = process.env.SYNVISTA_RSCRIPT?.trim();
  if (override) {
    return { command: override, prefixArgs: [] };
  }
  const rCheck = spawnSync(
    "Rscript",
    [
      "-e",
      'quit(status = if (requireNamespace("htmlwidgets", quietly = TRUE) && requireNamespace("pkgload", quietly = TRUE)) 0L else 1L)',
    ],
    { encoding: "utf8" },
  );
  if (rCheck.status === 0) {
    return { command: "Rscript", prefixArgs: [] };
  }
  const pixiCheck = spawnSync(
    "pixi",
    ["run", "--manifest-path", R_PIXI_MANIFEST, "Rscript", "--version"],
    { cwd: ROOT, encoding: "utf8" },
  );
  if (pixiCheck.status === 0) {
    return {
      command: "pixi",
      prefixArgs: ["run", "--manifest-path", R_PIXI_MANIFEST, "Rscript"],
    };
  }
  return null;
}

const R_RUNNER = detectRRunner();
const REQUIRE_R = process.env.SYNVISTA_REQUIRE_R === "1";

function runRScript(scriptPath: string): { status: number | null; stdout: string; stderr: string } {
  if (R_RUNNER === null) {
    return { status: 1, stdout: "", stderr: "No R runner available." };
  }
  const res = spawnSync(R_RUNNER.command, [...R_RUNNER.prefixArgs, scriptPath], {
    cwd: ROOT,
    encoding: "utf8",
  });
  return { status: res.status, stdout: res.stdout, stderr: res.stderr };
}

describe("R synvista package <-> @axonflux/synvista-shiny <-> @axonflux/synvista-core wire contract", () => {
  test.skipIf(R_RUNNER === null && !REQUIRE_R)(
    "R synvista_dataset(), read_synvista_json(), widgets, links, and proxy messages unpack and validate cleanly in TypeScript",
    async () => {
      if (R_RUNNER === null) {
        throw new Error(
          "SYNVISTA_REQUIRE_R=1 is set, but no R runner with htmlwidgets and pkgload was detected.",
        );
      }
      const dir = mkdtempSync(join(tmpdir(), "synvista-r-contract-"));
      tempDirs.push(dir);

      const compactFixtures = JSON.parse(
        readFileSync(resolve(ROOT, "fixtures/canonical/compact/datasets.json"), "utf8"),
      ) as Record<string, Record<string, SyntenyDataset>>;
      const canonicalFixture = compactFixtures["eligible-reverse-unequal"]!.unfiltered!;
      const fixturePath = join(dir, "canonical.json");
      writeFileSync(fixturePath, JSON.stringify(canonicalFixture), "utf8");

      const outPath = join(dir, "contract-out.json");
      const rScriptPath = join(dir, "emit-contract.R");
      const readme = readFileSync(join(R_PKG_DIR, "README.md"), "utf8");
      const example = readme.match(/^ds <- synvista_dataset\([\s\S]*?^\)$/m)?.[0];
      expect(example).toBeDefined();

      const rCode = `
pkgload::load_all(${JSON.stringify(R_PKG_DIR)}, quiet = TRUE)

${example}

# 1. Full 12-collection dataset with 1-row tables, NAs, flat score, list-columns, metrics
assemblies <- data.frame(
  id = c("asm-q", "asm-s"),
  label = c("Query Genome", NA_character_),
  accession = c("GCA_0001", NA_character_)
)
sequences <- data.frame(
  assembly_id = c("asm-q", "asm-s"),
  id = c("chrQ1", "chrS1"),
  label = c("Q1", NA_character_),
  length = c(10000L, NA_integer_)
)
annotation_sets <- data.frame(
  id = c("ann-q", "ann-s"),
  assembly_id = c("asm-q", "asm-s"),
  label = c("Query Genes", NA_character_),
  version = c("v1", NA_character_)
)
features <- data.frame(
  annotation_set_id = c("ann-q", "ann-q", "ann-s", "ann-s"),
  id = c("qf1", "qf2", "sf1", "sf2"),
  assembly_id = c("asm-q", "asm-q", "asm-s", "asm-s"),
  sequence_id = c("chrQ1", "chrQ1", "chrS1", "chrS1"),
  start = c(100L, 500L, 200L, 700L),
  end = c(300L, 800L, 400L, 950L),
  kind = c("gene", "gene", "gene", "gene"),
  strand = c("forward", "reverse", "forward", "unknown"),
  label = c("GeneA", NA_character_, "GeneB", NA_character_)
)
anchor_pairs <- data.frame(
  id = c("p1", "p2"),
  query_feature_id = c("qf1", "qf2"),
  subject_feature_id = c("sf1", "sf2")
)
observations <- data.frame(
  id = c("o1", "o2"),
  pair_id = c("p1", "p2"),
  source_id = c("src-seed", "src-seed"),
  source_group_id = c("g1", NA_character_),
  source_record = c("row:1", "row:2"),
  score_raw = c("120.5", "95.0"),
  score_definition_id = c("bitscore", "bitscore"),
  score_numeric_value = c(120.5, 95.0)
)
observations$tags <- I(list(c("L"), character(0)))

blocks <- data.frame(
  id = "b1",
  query_sequence_id = "chrQ1",
  query_start = 100L,
  query_end = 800L,
  subject_sequence_id = "chrS1",
  subject_start = 200L,
  subject_end = 950L,
  orientation = "forward",
  membership_coverage = "complete",
  source_id = "src-seed"
)
blocks$metrics <- I(list(list(
  list(name = "anchor-count", value = 2, description = "Supporting pairs", source_ids = "src-seed")
)))

memberships <- data.frame(
  block_id = c("b1", "b1"),
  pair_id = c("p1", "p2"),
  observation_id = c("o1", "o2")
)
sources <- data.frame(
  id = "src-seed",
  kind = "file",
  label = "seed.anchors",
  uri = "file:///seed.anchors",
  sha256 = strrep("a", 64L),
  producer_name = "jcvi",
  producer_version = "1.4"
)
source_groups <- data.frame(
  source_id = "src-seed",
  id = "g1",
  raw_header = "###",
  ordinal = 1L
)
source_mappings <- data.frame(
  id = "map1",
  source_id = "src-seed",
  group_id = "g1",
  basis_kind = "explicit",
  basis_description = "Explicit mapping evidence"
)
source_mappings$block_ids <- I(list(c("b1")))
source_mappings$basis_observation_ids <- I(list(c("o1")))

score_definitions <- data.frame(
  id = "bitscore",
  name = "bitscore",
  description = "Alignment bitscore",
  units = "bits",
  direction = "higher"
)

ds_full <- synvista_dataset(
  assemblies = assemblies,
  sequences = sequences,
  annotation_sets = annotation_sets,
  features = features,
  anchor_pairs = anchor_pairs,
  observations = observations,
  blocks = blocks,
  memberships = memberships,
  sources = sources,
  source_groups = source_groups,
  source_mappings = source_mappings,
  score_definitions = score_definitions,
  dataset_id = "r-contract-full",
  revision = "r1"
)

# 2. Minimal self-comparison dataset
ds_minimal <- synvista_dataset(
  assemblies = data.frame(id = "asm-self"),
  sequences = data.frame(assembly_id = "asm-self", id = "chr1", length = 5000L),
  dataset_id = "r-contract-minimal",
  revision = "1"
)

# 3. Plural list-column variant (source_ids, observation_ids, nested scores)
obs_nested <- data.frame(id = "o1", pair_id = "p1", source_id = "src-seed")
obs_nested$scores <- I(list(list(
  list(raw = "42", definitionId = "bitscore", numericValue = 42),
  list(raw = "1e-5L", definitionId = NULL, numericValue = NULL)
)))
blk_plural <- data.frame(
  id = "b1",
  query_sequence_id = "chrQ1",
  query_start = 100L,
  query_end = 300L,
  subject_sequence_id = "chrS1",
  subject_start = 200L,
  subject_end = 400L,
  orientation = "reverse",
  membership_coverage = "partial"
)
blk_plural$source_ids <- I(list(c("src-seed")))
mem_plural <- data.frame(block_id = "b1", pair_id = "p1")
mem_plural$observation_ids <- I(list(c("o1")))

ds_plural <- synvista_dataset(
  assemblies = assemblies,
  sequences = sequences,
  annotation_sets = annotation_sets,
  features = features[c(1L, 3L), ],
  anchor_pairs = anchor_pairs[1L, ],
  observations = obs_nested,
  blocks = blk_plural,
  memberships = mem_plural,
  sources = sources,
  score_definitions = score_definitions,
  dataset_id = "r-contract-plural",
  revision = "r2"
)

# 4. Canonical JSON pass-through widget
raw_json_obj <- read_synvista_json(${JSON.stringify(fixturePath)})
widget_passthrough <- synvista_parallel(
  raw_json_obj,
  backend = "canvas",
  links = synvista_link_macro_density_micro(
    macro_id = "macro_plot",
    density_id = "dens_plot",
    micro_id = "micro_plot",
    initial_brush = list(kind = "fraction", fraction = 0.25, align = "center"),
    on_macro_deselect = "clear-brush"
  )
)

# 5. Links
link_dm <- synvista_link_density_micro("dens_plot", "micro_plot", id = "dm-link", pair_ids = "p1")
link_mdm <- synvista_link_macro_density_micro("macro_plot", "dens_plot", "micro_plot", id = "mdm-link", initial_brush = "full")

# 6. Proxy messages captured via mock session
sess <- new.env(parent = emptyenv())
sess$messages <- list()
sess$ns <- function(id) id
sess$sendCustomMessage <- function(type, message) {
  sess$messages[[length(sess$messages) + 1L]] <- list(type = type, message = message)
  invisible(NULL)
}

synvistaProxy("macro", session = sess) |>
  synvista_update(dataset = ds_full, options = list(backend = "canvas"), view = "parallel") |>
  synvista_select_block("b1") |>
  synvista_select_block(NULL)
synvistaProxy("density", session = sess) |>
  synvista_set_brush(start = 10, end = 90, silent = TRUE) |>
  synvista_clear_brush(silent = FALSE)
synvistaProxy("micro", session = sess) |>
  synvista_center_feature("ann-q", "qf1")
synvistaProxy("dotplot", session = sess) |>
  synvista_set_viewport(x_domain = c(0, 500), y_domain = c(0, 600)) |>
  synvista_reset_zoom() |>
  synvista_export(format = "svg", filename = "out.svg", download = FALSE) |>
  synvista_export(format = "png", filename = "out.png", download = FALSE)

source("docs/examples/five-views.R")
out <- list(
  examples = lapply(c(defaults, custom), function(widget) widget$x) |> unname(),
  ds_example = unclass(ds),
  ds_full = unclass(ds_full),
  ds_minimal = unclass(ds_minimal),
  ds_plural = unclass(ds_plural),
  widget_passthrough = widget_passthrough$x,
  link_dm = unclass(link_dm),
  link_mdm = unclass(link_mdm),
  proxy_messages = sess$messages
)

json_text <- htmlwidgets:::toJSON2(out)
writeLines(json_text, ${JSON.stringify(outPath)}, useBytes = TRUE)
`;

      writeFileSync(rScriptPath, rCode, "utf8");
      const run = runRScript(rScriptPath);
      expect(run.status, `Rscript failed:\nSTDOUT:\n${run.stdout}\nSTDERR:\n${run.stderr}`).toBe(0);

      const emitted = JSON.parse(readFileSync(outPath, "utf8")) as {
        examples: SynvistaWidgetPayload[];
        ds_example: unknown;
        ds_full: unknown;
        ds_minimal: unknown;
        ds_plural: unknown;
        widget_passthrough: SynvistaWidgetPayload;
        link_dm: SynvistaLinkDeclaration;
        link_mdm: SynvistaLinkDeclaration;
        proxy_messages: Array<{ type: string; message: Record<string, unknown> }>;
      };

      const views = ["parallel", "circular", "density", "micro", "dotplot"];
      expect(emitted.examples.map((x) => x.view)).toEqual([...views, ...views]);
      const standalone = createSynvistaBridge({ shiny: null });
      for (const [i, payload] of emitted.examples.entries()) {
        const widget = standalone.createWidget(createHostElement(`example-${i}`).el);
        const rendered = await widget.renderValue({
          ...payload,
          options: { ...payload.options, backend: "canvas" },
        });
        expect(rendered).toMatchObject({ ok: true, value: { state: "ready" } });
        const svg = widget.getChart()?.exportSvg();
        if (!svg?.ok) throw new Error(JSON.stringify(svg?.diagnostics));
        if (i === 5) {
          expect(svg.value.svg).toContain("#2962aa");
          expect(svg.value.svg).toContain("#b27869");
        }
        widget.dispose();
      }
      standalone.dispose();
      const preparedExample = prepareSynvistaPayload(emitted.ds_example);
      if (!preparedExample.ok) throw new Error(JSON.stringify(preparedExample.diagnostics));
      expect(selectBlock(preparedExample.value, "blk-1").ok).toBe(true);

      // 1. Full 12-collection R dataset unpacks and validates cleanly through @axonflux/synvista-core
      const unpackedFull = unpackSynvistaPayload(emitted.ds_full);
      expect(unpackedFull.ok, JSON.stringify(unpackedFull)).toBe(true);
      if (!unpackedFull.ok) return;
      const validatedFull = validateDataset(unpackedFull.value);
      expect(validatedFull.ok, JSON.stringify(validatedFull)).toBe(true);
      const preparedFull = prepareSynvistaPayload(emitted.ds_full);
      expect(preparedFull.ok, JSON.stringify(preparedFull)).toBe(true);
      if (!preparedFull.ok) return;
      const summaryFull = summarizeDataset(preparedFull.value);
      expect(summaryFull.counts.features).toBe(4);
      expect(summaryFull.counts.pairs).toBe(2);
      expect(summaryFull.counts.blocks).toBe(1);
      expect(unpackedFull.value.blocks[0]?.metrics[0]?.sourceIds).toEqual(["src-seed"]);
      expect(unpackedFull.value.assemblies[1]?.accession).toBeNull();
      expect(unpackedFull.value.sequences[1]?.length).toBeNull();
      expect(unpackedFull.value.observations[0]?.tags).toEqual(["L"]);
      expect(unpackedFull.value.observations[1]?.tags).toEqual([]);

      // 2. Minimal self-comparison dataset unpacks and validates cleanly
      const unpackedMin = unpackSynvistaPayload(emitted.ds_minimal);
      expect(unpackedMin.ok, JSON.stringify(unpackedMin)).toBe(true);
      if (!unpackedMin.ok) return;
      expect(validateDataset(unpackedMin.value).ok).toBe(true);
      expect(unpackedMin.value.comparison.query.assemblyId).toBe("asm-self");
      expect(unpackedMin.value.comparison.subject.assemblyId).toBe("asm-self");

      // 3. Plural list-column variant unpacks and validates cleanly
      const unpackedPlural = unpackSynvistaPayload(emitted.ds_plural);
      expect(unpackedPlural.ok, JSON.stringify(unpackedPlural)).toBe(true);
      if (!unpackedPlural.ok) return;
      expect(validateDataset(unpackedPlural.value).ok).toBe(true);
      expect(unpackedPlural.value.blocks[0]?.sourceIds).toEqual(["src-seed"]);
      expect(unpackedPlural.value.memberships[0]?.observationIds).toEqual(["o1"]);
      expect(unpackedPlural.value.observations[0]?.scores).toEqual([
        {
          raw: "42",
          definitionId: "bitscore",
          numericValue: 42,
        },
        {
          raw: "1e-5L",
          definitionId: null,
          numericValue: null,
        },
      ]);

      // 4. Canonical 0.1.0 JSON pass-through round-trips without loss
      expect(emitted.widget_passthrough.view).toBe("parallel");
      expect(typeof emitted.widget_passthrough.dataset).toBe("string");
      const unpackedPassthrough = unpackSynvistaPayload(emitted.widget_passthrough.dataset);
      expect(unpackedPassthrough.ok, JSON.stringify(unpackedPassthrough)).toBe(true);
      if (!unpackedPassthrough.ok) return;
      expect(unpackedPassthrough.value).toEqual(canonicalFixture);

      // 5. Declarative cross-view link declarations accepted by @axonflux/synvista-shiny link registry
      const registry = createLinkRegistry();
      expect(registry.registerLink(emitted.link_dm).ok).toBe(true);
      expect(registry.registerLink(emitted.link_mdm).ok).toBe(true);
      expect(registry.listLinks()).toHaveLength(2);
      registry.dispose();

      // 6. Mount the R payload and dispatch each captured message to its intended chart.
      const bridge = createSynvistaBridge({ shiny: null });
      try {
        const passthrough = bridge.createWidget(createHostElement("macro_plot").el);
        const mounted = await passthrough.renderValue(emitted.widget_passthrough);
        expect(mounted.ok, JSON.stringify(mounted.diagnostics)).toBe(true);
        const macro = bridge.createWidget(createHostElement("macro").el);
        for (const view of ["density", "micro", "dotplot"] as const) {
          const widget = bridge.createWidget(createHostElement(view).el);
          const result = await widget.renderValue({
            view,
            dataset: unpackedFull.value,
            options: { backend: "canvas" },
          });
          expect(result.ok, JSON.stringify(result.diagnostics)).toBe(true);
        }

        expect(emitted.proxy_messages).toHaveLength(10);
        for (const { type, message } of emitted.proxy_messages) {
          expect(type).toBe("synvista:proxy");
          const result = await bridge.handleProxyMessage(message);
          expect(
            result.ok,
            `${String(message.action)}: ${JSON.stringify(result.diagnostics)}`,
          ).toBe(true);
        }
        expect(macro.getStatus()?.datasetId).toBe("r-contract-full");

        // A caller-supplied revision still identifies one immutable snapshot.
        const pinned = macro.getDataset();
        const conflict = await macro.handleProxy({
          id: "macro",
          action: "update",
          dataset: {
            ...unpackedFull.value,
            assemblies: unpackedFull.value.assemblies.map((a) => ({ ...a, label: "Changed" })),
          },
        });
        expect(conflict).toMatchObject({
          ok: false,
          diagnostics: [{ code: "revision-fingerprint-mismatch" }],
        });
        expect(macro.getDataset()).toBe(pinned);
      } finally {
        bridge.dispose();
      }
    },
  );
});
