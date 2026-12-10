import {
  selectBlock as coreSelectBlock,
  summarizeDataset,
  type BlockSelection,
  type ParallelGeometry,
  type PreparedDataset,
  type SequenceSummary,
} from "@synvista/core";
import type {
  ActiveBackend,
  BrowserDiagnostic,
  ChartLifecycleState,
  SelectionReason,
} from "./types.js";
import { qualifiedSequenceKey } from "./validation.js";

const FOCUS_STYLE_ATTR = "data-synvista-focus-styles";

function ensureScopedFocusStyles(doc: Document): void {
  const head = doc.head;
  if (!head || typeof head.querySelector !== "function") return;
  if (head.querySelector(`[${FOCUS_STYLE_ATTR}]`)) return;
  const styleEl = doc.createElement("style");
  styleEl.setAttribute(FOCUS_STYLE_ATTR, "1");
  styleEl.textContent = [
    "[data-synvista-instance] [data-role='block-list']:focus-visible,",
    "[data-synvista-instance] [data-role='clear-selection']:focus-visible {",
    "  outline: 2px solid #2563eb;",
    "  outline-offset: 2px;",
    "}",
  ].join("\n");
  head.appendChild(styleEl);
}

function formatExtentSummary(
  seq: SequenceSummary,
  sequenceLabels: Readonly<Record<string, string>>,
): string {
  const qualKey = qualifiedSequenceKey(seq.sequence.assemblyId, seq.sequence.sequenceId);
  const rawMapped = Object.hasOwn(sequenceLabels, qualKey)
    ? sequenceLabels[qualKey]
    : Object.hasOwn(sequenceLabels, seq.sequence.sequenceId)
      ? sequenceLabels[seq.sequence.sequenceId]
      : undefined;
  const mapped = typeof rawMapped === "string" && rawMapped.length > 0 ? rawMapped : undefined;
  const displayName =
    mapped && mapped !== seq.sequence.sequenceId
      ? `${mapped} (${seq.sequence.sequenceId})`
      : seq.sequence.sequenceId;

  if (seq.extentBasis === "full-length" && seq.displayDomain !== null) {
    return `${displayName}: full-length [${seq.displayDomain.start}, ${seq.displayDomain.end})`;
  }
  if (seq.extentBasis === "data-extent" && seq.displayDomain !== null) {
    return `${displayName}: data-extent [${seq.displayDomain.start}, ${seq.displayDomain.end})`;
  }
  return `${displayName}: unavailable extent`;
}

function formatSemanticSummaryText(
  prepared: PreparedDataset,
  geometry: ParallelGeometry,
  sequenceLabels: Readonly<Record<string, string>>,
): string {
  const summary = summarizeDataset(prepared);
  const queryParts = summary.query.map((s) => formatExtentSummary(s, sequenceLabels));
  const subjectParts = summary.subject.map((s) => formatExtentSummary(s, sequenceLabels));

  const lines: string[] = [
    "Coordinates: zero-based half-open [start, end).",
    `Query sequences (${summary.query.length}): ${queryParts.length > 0 ? queryParts.join("; ") : "none"}`,
    `Subject sequences (${summary.subject.length}): ${subjectParts.length > 0 ? subjectParts.join("; ") : "none"}`,
  ];

  if (summary.orientationCounts.unknown > 0) {
    lines.push(
      `Unknown-orientation blocks (${summary.orientationCounts.unknown}): orientation unknown (dashed envelope connects spans without claiming forward correspondence).`,
    );
  }
  if (geometry.emptyLabel !== null) {
    lines.push(`Empty state: ${geometry.emptyLabel}`);
  }
  return lines.join("\n");
}

export function formatBlockOptionLabel(detail: BlockSelection, isSubpixel: boolean): string {
  const b = detail.block;
  const orientText = b.orientation === "unknown" ? "orientation unknown" : b.orientation;
  const subpixelSuffix = isSubpixel ? " | display treatment: subpixel-outline" : "";
  return (
    `${b.id} | ` +
    `Q ${b.query.sequence.sequenceId}:[${b.query.start}, ${b.query.end}) ` +
    `-> S ${b.subject.sequence.sequenceId}:[${b.subject.start}, ${b.subject.end}) ` +
    `0-based half-open | ${orientText} | coverage: ${b.membershipCoverage}${subpixelSuffix}`
  );
}

export function formatBlockDetailsText(detail: BlockSelection | null, isSubpixel: boolean): string {
  if (!detail) {
    return "No block selected. Coordinates are zero-based half-open [start, end).";
  }
  const b = detail.block;
  const orientText = b.orientation === "unknown" ? "orientation unknown" : b.orientation;
  const lines = [
    `Dataset: ${detail.datasetId} (revision ${detail.revision})`,
    `Block: ${b.id}`,
    `Query (zero-based half-open): ${b.query.sequence.assemblyId}:${b.query.sequence.sequenceId} [${b.query.start}, ${b.query.end})`,
    `Subject (zero-based half-open): ${b.subject.sequence.assemblyId}:${b.subject.sequence.sequenceId} [${b.subject.start}, ${b.subject.end})`,
    `Orientation: ${orientText}`,
    `Membership coverage: ${detail.membershipCoverage}`,
    `Memberships: ${detail.memberships.length}, Pairs: ${detail.pairs.length}, Observations: ${detail.observations.length}`,
    `Features: ${detail.queryFeatures.length} query, ${detail.subjectFeatures.length} subject`,
  ];
  if (isSubpixel) {
    lines.push("Display treatment: subpixel-outline (genomic bounds exact)");
  }
  return lines.join("\n");
}

export interface MountedChartDom {
  readonly root: HTMLElement;
  readonly canvasHost: HTMLElement;
  readonly summaryEl: HTMLElement;
  readonly listLabel: HTMLElement;
  readonly selectEl: HTMLSelectElement;
  readonly clearBtn: HTMLButtonElement;
  readonly detailsEl: HTMLElement;
  readonly statusEl: HTMLElement;
  updateLabels(label: string): void;
  syncSummary(
    prepared: PreparedDataset,
    geometry: ParallelGeometry,
    sequenceLabels: Readonly<Record<string, string>>,
  ): void;
  syncBlockList(
    prepared: PreparedDataset,
    geometry: ParallelGeometry,
    eligibleBlockOrder: readonly string[],
    selectedBlockId: string | null,
    forceRebuild?: boolean,
    selectionChangeReason?: SelectionReason | null,
  ): void;
  syncSelection(
    prepared: PreparedDataset,
    geometry: ParallelGeometry,
    selectedBlockId: string | null,
  ): void;
  syncStatus(params: {
    readonly label: string;
    readonly state: ChartLifecycleState;
    readonly activeBackend: ActiveBackend;
    readonly eligibleBlockCount: number;
    readonly emptyLabel: "No blocks" | "No available extents" | null;
    readonly diagnostics: readonly BrowserDiagnostic[];
    readonly announcement?: string | null;
  }): void;
  destroy(): void;
}

export interface DomInteractionCallbacks {
  readonly onPointerMove: (clientX: number, clientY: number) => void;
  readonly onPointerLeave: () => void;
  readonly onCanvasClick: (clientX: number, clientY: number) => void;
  readonly onSelectChange: (blockId: string) => void;
  readonly onClear: (reason: "pointer" | "keyboard") => void;
}

export function mountChartDom(
  container: HTMLElement,
  instanceId: string,
  initialLabel: string,
  callbacks: DomInteractionCallbacks,
): MountedChartDom {
  const doc = container.ownerDocument;
  ensureScopedFocusStyles(doc);

  const root = doc.createElement("div");
  root.setAttribute("data-synvista-instance", instanceId);
  root.setAttribute("role", "region");
  root.setAttribute("aria-label", initialLabel);

  const canvasHost = doc.createElement("div");
  canvasHost.id = `${instanceId}-canvas-host`;
  canvasHost.setAttribute("id", `${instanceId}-canvas-host`);
  canvasHost.setAttribute("data-role", "canvas-host");
  canvasHost.style.position = "relative";

  const summaryEl = doc.createElement("div");
  summaryEl.id = `${instanceId}-summary`;
  summaryEl.setAttribute("id", `${instanceId}-summary`);
  summaryEl.setAttribute("data-role", "semantic-summary");

  const listLabel = doc.createElement("label");
  listLabel.id = `${instanceId}-block-list-label`;
  listLabel.setAttribute("id", `${instanceId}-block-list-label`);
  listLabel.setAttribute("for", `${instanceId}-block-list`);
  listLabel.textContent = `${initialLabel} eligible blocks (zero-based half-open)`;

  const selectEl = doc.createElement("select") as HTMLSelectElement;
  selectEl.id = `${instanceId}-block-list`;
  selectEl.setAttribute("id", `${instanceId}-block-list`);
  selectEl.setAttribute("data-role", "block-list");
  selectEl.setAttribute("aria-label", `${initialLabel} block list`);
  selectEl.size = 6;

  const clearBtn = doc.createElement("button") as HTMLButtonElement;
  clearBtn.id = `${instanceId}-clear`;
  clearBtn.setAttribute("id", `${instanceId}-clear`);
  clearBtn.setAttribute("data-role", "clear-selection");
  clearBtn.setAttribute("aria-label", `Clear selection for ${initialLabel}`);
  clearBtn.type = "button";
  clearBtn.textContent = "Clear selection";

  const detailsEl = doc.createElement("section");
  detailsEl.id = `${instanceId}-details`;
  detailsEl.setAttribute("id", `${instanceId}-details`);
  detailsEl.setAttribute("data-role", "details");
  detailsEl.setAttribute("aria-label", `${initialLabel} selection details`);
  detailsEl.setAttribute("aria-live", "polite");

  const statusEl = doc.createElement("div");
  statusEl.id = `${instanceId}-status`;
  statusEl.setAttribute("id", `${instanceId}-status`);
  statusEl.setAttribute("data-role", "status");
  statusEl.setAttribute("role", "status");
  statusEl.setAttribute("aria-label", `${initialLabel} status`);
  statusEl.setAttribute("aria-live", "polite");

  root.appendChild(canvasHost);
  root.appendChild(summaryEl);
  root.appendChild(listLabel);
  root.appendChild(selectEl);
  root.appendChild(clearBtn);
  root.appendChild(detailsEl);
  root.appendChild(statusEl);
  container.appendChild(root);

  const onPointerMoveDom = (ev: Event): void => {
    const pe = ev as { clientX?: number; clientY?: number };
    if (typeof pe.clientX === "number" && typeof pe.clientY === "number") {
      callbacks.onPointerMove(pe.clientX, pe.clientY);
    }
  };
  const onPointerLeaveDom = (): void => {
    callbacks.onPointerLeave();
  };
  const onCanvasClickDom = (ev: Event): void => {
    const pe = ev as { clientX?: number; clientY?: number };
    if (typeof pe.clientX === "number" && typeof pe.clientY === "number") {
      callbacks.onCanvasClick(pe.clientX, pe.clientY);
    }
  };
  const onSelectChangeDom = (): void => {
    callbacks.onSelectChange(selectEl.value);
  };
  const onSelectKeyDownDom = (ev: Event): void => {
    const kev = ev as KeyboardEvent;
    if (kev.key === "Escape") {
      kev.preventDefault?.();
      callbacks.onClear("keyboard");
    } else if (kev.key === "Enter" || kev.key === " ") {
      callbacks.onSelectChange(selectEl.value);
    }
  };
  const onClearKeyDownDom = (ev: Event): void => {
    const kev = ev as KeyboardEvent;
    if (kev.key === "Escape") {
      kev.preventDefault?.();
      callbacks.onClear("keyboard");
    }
  };
  const onClearClickDom = (ev: Event): void => {
    const detail = (ev as { detail?: unknown }).detail;
    const reason: "pointer" | "keyboard" =
      typeof detail === "number" && detail > 0 ? "pointer" : "keyboard";
    callbacks.onClear(reason);
  };

  canvasHost.addEventListener("pointermove", onPointerMoveDom);
  canvasHost.addEventListener("pointerleave", onPointerLeaveDom);
  canvasHost.addEventListener("click", onCanvasClickDom);
  selectEl.addEventListener("change", onSelectChangeDom);
  selectEl.addEventListener("keydown", onSelectKeyDownDom);
  clearBtn.addEventListener("keydown", onClearKeyDownDom);
  clearBtn.addEventListener("click", onClearClickDom);

  let lastBlockListSignature: string | null = null;
  let optionByBlockId = new Map<string, HTMLOptionElement>();
  let emptyOptEl: HTMLOptionElement | null = null;

  const isFocusInside = (el: HTMLElement): boolean => {
    const active = doc.activeElement;
    if (!active) return false;
    if (active === el) return true;
    return typeof el.contains === "function" ? el.contains(active) : false;
  };

  const isRibbonSubpixel = (geometry: ParallelGeometry, blockId: string): boolean => {
    for (const r of geometry.ribbons) {
      if (r.blockId === blockId) return r.displayTreatment === "subpixel-outline";
    }
    return false;
  };

  const syncDetails = (
    prepared: PreparedDataset,
    geometry: ParallelGeometry,
    selectedBlockId: string | null,
  ): void => {
    if (selectedBlockId === null) {
      detailsEl.textContent = formatBlockDetailsText(null, false);
      return;
    }
    const res = coreSelectBlock(prepared, selectedBlockId);
    detailsEl.textContent = formatBlockDetailsText(
      res.ok ? res.value : null,
      isRibbonSubpixel(geometry, selectedBlockId),
    );
  };

  const syncSelection = (
    prepared: PreparedDataset,
    geometry: ParallelGeometry,
    selectedBlockId: string | null,
  ): void => {
    // Synchronize value without stealing focus
    selectEl.value = selectedBlockId ?? "";
    syncDetails(prepared, geometry, selectedBlockId);
  };

  return {
    root,
    canvasHost,
    summaryEl,
    listLabel,
    selectEl,
    clearBtn,
    detailsEl,
    statusEl,

    updateLabels(label: string): void {
      root.setAttribute("aria-label", label);
      listLabel.textContent = `${label} eligible blocks (zero-based half-open)`;
      selectEl.setAttribute("aria-label", `${label} block list`);
      clearBtn.setAttribute("aria-label", `Clear selection for ${label}`);
      detailsEl.setAttribute("aria-label", `${label} selection details`);
      statusEl.setAttribute("aria-label", `${label} status`);
    },

    syncSummary(
      prepared: PreparedDataset,
      geometry: ParallelGeometry,
      sequenceLabels: Readonly<Record<string, string>>,
    ): void {
      summaryEl.textContent = formatSemanticSummaryText(prepared, geometry, sequenceLabels);
    },

    syncBlockList(
      prepared: PreparedDataset,
      geometry: ParallelGeometry,
      eligibleBlockOrder: readonly string[],
      selectedBlockId: string | null,
      forceRebuild = false,
      selectionChangeReason: SelectionReason | null = null,
    ): void {
      const subpixelSet = new Set<string>();
      for (const r of geometry.ribbons) {
        if (r.displayTreatment === "subpixel-outline") {
          subpixelSet.add(r.blockId);
        }
      }
      const signature = [
        prepared.datasetId,
        prepared.revision,
        prepared.fingerprint,
        geometry.emptyLabel ?? "",
        eligibleBlockOrder.join(","),
        [...subpixelSet].join(","),
      ].join("\0");

      const wasFocusInList = isFocusInside(selectEl);
      const wasFocusInControls = wasFocusInList || isFocusInside(clearBtn);
      const clearedByUpdate =
        selectionChangeReason === "block-removed" ||
        selectionChangeReason === "filtered-out" ||
        selectionChangeReason === "dataset-replaced";

      if (!forceRebuild && signature === lastBlockListSignature) {
        syncSelection(prepared, geometry, selectedBlockId);
        if (wasFocusInControls && clearedByUpdate && doc.activeElement !== selectEl) {
          selectEl.focus();
        }
        return;
      }
      lastBlockListSignature = signature;

      const emptyOpt = emptyOptEl ?? (doc.createElement("option") as HTMLOptionElement);
      emptyOptEl = emptyOpt;
      emptyOpt.setAttribute("value", "");
      emptyOpt.value = "";
      emptyOpt.textContent =
        eligibleBlockOrder.length === 0
          ? `(${geometry.emptyLabel ?? "No blocks"})`
          : "(No selection)";

      const nextOptionMap = new Map<string, HTMLOptionElement>();
      const options: HTMLElement[] = [emptyOpt];

      for (const blockId of eligibleBlockOrder) {
        const opt =
          optionByBlockId.get(blockId) ?? (doc.createElement("option") as HTMLOptionElement);
        opt.setAttribute("value", blockId);
        opt.value = blockId;
        const detail = coreSelectBlock(prepared, blockId);
        opt.textContent = detail.ok
          ? formatBlockOptionLabel(detail.value, subpixelSet.has(blockId))
          : blockId;
        nextOptionMap.set(blockId, opt);
        options.push(opt);
      }
      optionByBlockId = nextOptionMap;

      selectEl.replaceChildren(...options);
      syncSelection(prepared, geometry, selectedBlockId);

      // Retain focus on reorder when user was in list, or move focus predictably to list on removal/filtering
      if (wasFocusInControls && clearedByUpdate) {
        if (doc.activeElement !== selectEl) {
          selectEl.focus();
        }
      } else if (wasFocusInList && doc.activeElement !== selectEl) {
        selectEl.focus();
      }
    },

    syncSelection,

    syncStatus({
      label,
      state,
      activeBackend,
      eligibleBlockCount,
      emptyLabel,
      diagnostics,
      announcement,
    }): void {
      const parts = [
        `${label}: state=${state}`,
        `backend=${activeBackend ?? "none"}`,
        `blocks=${eligibleBlockCount}`,
      ];
      if (emptyLabel !== null) parts.push(emptyLabel);
      if (announcement) parts.push(announcement);
      if (diagnostics.length > 0) {
        const last = diagnostics[diagnostics.length - 1]!;
        parts.push(`[${last.code}] ${last.message}`);
      }
      statusEl.textContent = parts.join(" | ");
    },

    destroy(): void {
      canvasHost.removeEventListener("pointermove", onPointerMoveDom);
      canvasHost.removeEventListener("pointerleave", onPointerLeaveDom);
      canvasHost.removeEventListener("click", onCanvasClickDom);
      selectEl.removeEventListener("change", onSelectChangeDom);
      selectEl.removeEventListener("keydown", onSelectKeyDownDom);
      clearBtn.removeEventListener("keydown", onClearKeyDownDom);
      clearBtn.removeEventListener("click", onClearClickDom);
      optionByBlockId.clear();
      emptyOptEl = null;
      root.remove();
    },
  };
}
