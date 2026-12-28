import { prepareDataset, validateDataset, type SyntenyDataset } from "@axonflux/synvista-core";
import {
  MCSCAN_CONVERTER_VERSION,
  convertMcscan,
  parseAnchors,
  parseBed,
  parseChromSizes,
  sha256Utf8,
  type McscanConversionResult,
  type McscanInput,
  type ParseAnchorsResult,
  type ParseBedResult,
  type ParseChromSizesResult,
} from "@axonflux/synvista-mcscan";
// @ts-expect-error internal mcscan modules are not exported
import { parseBed as internalParseBed } from "@axonflux/synvista-mcscan/dist/parsers.js";

export function verifyHostNeutralMcscanTypes(
  bedText: string,
  anchorsText: string,
  sizesText: string,
) {
  const version: string = MCSCAN_CONVERTER_VERSION;
  const digest: string = sha256Utf8(bedText);
  const bedRes: ParseBedResult = parseBed(bedText, { sourceId: "q-bed" });
  const anchorsRes: ParseAnchorsResult = parseAnchors(anchorsText, { sourceId: "seed" });
  const sizesRes: ParseChromSizesResult = parseChromSizes(sizesText, { sourceId: "sizes" });

  const input: McscanInput = {
    datasetId: "host-neutral-check",
    query: {
      bed: { id: "q-bed", kind: "synthetic", label: "q.bed", text: bedText },
      assemblyId: "aq",
      chromSizes: { id: "q-sizes", kind: "synthetic", label: "q.sizes", text: sizesText },
    },
    subject: {
      bed: { id: "s-bed", kind: "synthetic", label: "s.bed", text: bedText },
      assemblyId: "as",
    },
    seed: { id: "seed", kind: "synthetic", label: "seed.anchors", text: anchorsText },
  };
  const converted: McscanConversionResult = convertMcscan(input);
  let dataset: SyntenyDataset | null = null;
  if (converted.ok) {
    dataset = converted.dataset;
    const valid = validateDataset(dataset);
    const prep = prepareDataset(dataset);
    void valid;
    void prep;
  }

  // @ts-expect-error no DOM ambient type graph
  document;
  // @ts-expect-error no Node ambient type graph
  process;
  // @ts-expect-error no Buffer ambient type graph
  Buffer;
  // @ts-expect-error no host encoder ambient type graph
  TextEncoder;

  void internalParseBed;
  return { version, digest, bedRes, anchorsRes, sizesRes, dataset };
}
