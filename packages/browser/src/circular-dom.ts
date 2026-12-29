import {
  listBlocks,
  selectBlock as coreSelectBlock,
  summarizeDataset,
  type CircularGeometry,
  type PreparedDataset,
  type ReadonlyBlock,
} from "@axonflux/synvista-core";
import {
  formatBlockDetailsText,
  formatBlockOptionLabel,
  formatExtentSummary,
  resolveSequenceDisplayLabel,
  styleMacroControls,
  type DomSyncOptions,
  type HostViewportCallbacks,
} from "./dom.js";
import type { SurfaceMetrics } from "./renderer-types.js";
import { formatBlockTooltip } from "./tooltip.js";
import type { ActiveBackend, BrowserDiagnostic, ChartLifecycleState } from "./types.js";
import { mountViewportHost, type ValidatedHostContainer } from "./viewport-host.js";

function formatCircularSummaryText(
  prepared: PreparedDataset,
  geometry: CircularGeometry,
  sequenceLabels: Readonly<Record<string, string>>,
): string {
  const summary = summarizeDataset(prepared);
  const queryParts = summary.query.map((s) => formatExtentSummary(s, sequenceLabels));
  const subjectParts = summary.subject.map((s) => formatExtentSummary(s, sequenceLabels));

  const lines: string[] = [
    `Coordinates: zero-based half-open [start, end). Arc allocation: ${geometry.arcAllocation}.`,
    "A click picks the top block. Use the list for overlaps. Short labels and omitted arcs: see sequence extents below (bp).",
    `Query sequences (${summary.query.length}): ${queryParts.length > 0 ? queryParts.join("; ") : "none"}`,
    `Subject sequences (${summary.subject.length}): ${subjectParts.length > 0 ? subjectParts.join("; ") : "none"}`,
  ];

  if (summary.orientationCounts.unknown > 0) {
    lines.push(`Blocks with orientation unknown: ${summary.orientationCounts.unknown}.`);
  }
  if (geometry.emptyLabel !== null) {
    lines.push(`Empty state: ${geometry.emptyLabel}`);
  }
  return lines.join("\n");
}

export interface CircularDomProjection {
  readonly label: string;
  readonly prepared: PreparedDataset;
  readonly geometry: CircularGeometry;
  readonly sequenceLabels: Readonly<Record<string, string>>;
  readonly eligibleBlockOrder: readonly string[];
  readonly selectedBlockId: string | null;
  readonly state: ChartLifecycleState;
  readonly activeBackend: ActiveBackend;
  readonly diagnostics: readonly BrowserDiagnostic[];
  readonly announcement: string | null;
  readonly surface: SurfaceMetrics;
  readonly labelsVisible: boolean;
  readonly autoSize: boolean;
  readonly showControls: boolean;
  readonly showSummary: boolean;
  readonly showExtentBasis: boolean;
}

export interface CircularViewportPort {
  measureSurface(explicitWidth: number | null, explicitHeight: number): SurfaceMetrics;
  sync(projection: CircularDomProjection, options?: DomSyncOptions): void;
  showBlockTooltip(blockId: string, cssX: number, cssY: number): void;
  hideHoverTooltip(): void;
  enableObservers(autoSize: boolean, dpr: number): void;
  destroy(): void;
}

export interface CircularDomViewport extends CircularViewportPort {
  readonly canvasSlot: HTMLElement;
}

export function mountCircularViewport(
  validatedHost: ValidatedHostContainer,
  instanceId: string,
  initialLabel: string,
  callbacks: HostViewportCallbacks,
): CircularDomViewport {
  let doc!: Document;
  let summaryEl!: HTMLDivElement;
  let listLabel!: HTMLLabelElement;
  let selectEl!: HTMLSelectElement;
  let clearBtn!: HTMLButtonElement;
  let detailsEl!: HTMLElement;

  const viewportHost = mountViewportHost(validatedHost, {
    instanceId,
    initialLabel,
    overlayRole: "circular-labels",
    overlayAriaHidden: true,
    overlayPointerEvents: "none",
    mountControls(root, ownerDoc) {
      doc = ownerDoc;

      summaryEl = ownerDoc.createElement("div");
      summaryEl.id = `${instanceId}-summary`;
      summaryEl.setAttribute("id", `${instanceId}-summary`);
      summaryEl.setAttribute("data-role", "semantic-summary");

      listLabel = ownerDoc.createElement("label");
      listLabel.id = `${instanceId}-block-list-label`;
      listLabel.setAttribute("id", `${instanceId}-block-list-label`);
      listLabel.setAttribute("for", `${instanceId}-block-list`);
      listLabel.textContent = `${initialLabel} eligible blocks (zero-based half-open)`;

      selectEl = ownerDoc.createElement("select") as HTMLSelectElement;
      selectEl.id = `${instanceId}-block-list`;
      selectEl.setAttribute("id", `${instanceId}-block-list`);
      selectEl.setAttribute("data-role", "block-list");
      selectEl.setAttribute("aria-label", `${initialLabel} block list`);
      selectEl.size = 6;
      styleMacroControls(selectEl, summaryEl);

      clearBtn = ownerDoc.createElement("button") as HTMLButtonElement;
      clearBtn.id = `${instanceId}-clear`;
      clearBtn.setAttribute("id", `${instanceId}-clear`);
      clearBtn.setAttribute("data-role", "clear-selection");
      clearBtn.setAttribute("aria-label", `Clear selection for ${initialLabel}`);
      clearBtn.type = "button";
      clearBtn.textContent = "Clear selection";

      detailsEl = ownerDoc.createElement("section");
      detailsEl.id = `${instanceId}-details`;
      detailsEl.setAttribute("id", `${instanceId}-details`);
      detailsEl.setAttribute("data-role", "details");
      detailsEl.setAttribute("aria-label", `${initialLabel} selection details`);
      detailsEl.setAttribute("aria-live", "polite");

      root.appendChild(summaryEl);
      root.appendChild(listLabel);
      root.appendChild(selectEl);
      root.appendChild(clearBtn);
      root.appendChild(detailsEl);
    },
    callbacks: {
      getCanvas: callbacks.getCanvas,
      isInNotification: callbacks.isInNotification,
      onPointerHover: callbacks.onPointerHover,
      onPointerLeave: callbacks.onPointerLeave,
      onCanvasClick: callbacks.onCanvasClick,
      onResizeObserved: callbacks.onResizeObserved,
      onDprChanged: callbacks.onDprChanged,
    },
  });

  const labelsOverlayEl = viewportHost.overlaySlot;
  const hoverTooltip = viewportHost.tooltip;
  let destroyed = false;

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

  selectEl.addEventListener("change", onSelectChangeDom);
  selectEl.addEventListener("keydown", onSelectKeyDownDom);
  clearBtn.addEventListener("keydown", onClearKeyDownDom);
  clearBtn.addEventListener("click", onClearClickDom);

  let lastLabel = initialLabel;
  let lastSummaryPrepared: PreparedDataset | null = null;
  let lastSummaryGeometry: CircularGeometry | null = null;
  let lastSummarySequenceLabels: Readonly<Record<string, string>> | null = null;
  let lastBlockListKey: string | null = null;
  let lastBlockListPrepared: PreparedDataset | null = null;
  let lastBlockListGeometry: CircularGeometry | null = null;
  let lastBlockListOrder: readonly string[] | null = null;
  let optionByBlockId = new Map<string, HTMLOptionElement>();
  let emptyOptEl: HTMLOptionElement | null = null;
  let lastSelectionPrepared: PreparedDataset | null = null;
  let lastSelectionGeometry: CircularGeometry | null = null;
  let lastSelectedBlockId: string | null | undefined = undefined;
  let lastOverlayPrepared: PreparedDataset | null = null;
  let lastOverlayDatasetLabels: {
    readonly query: ReadonlyMap<string, string>;
    readonly subject: ReadonlyMap<string, string>;
    readonly queryBasis: ReadonlyMap<string, "full-length" | "data-extent">;
    readonly subjectBasis: ReadonlyMap<string, "full-length" | "data-extent">;
  } | null = null;
  let lastOverlayGeometry: CircularGeometry | null = null;
  let lastOverlayWidth = -1;
  let lastOverlayHeight = -1;
  let lastOverlaySequenceLabels: Readonly<Record<string, string>> | null = null;
  let lastOverlayVisible = false;
  let lastOverlayShowExtentBasis = false;
  let lastTooltipPrepared: PreparedDataset | null = null;
  let tooltipBlocksById: ReadonlyMap<string, ReadonlyBlock> | null = null;

  const isFocusInside = (el: HTMLElement): boolean => {
    const active = doc.activeElement;
    if (!active) return false;
    if (active === el) return true;
    return typeof el.contains === "function" ? el.contains(active) : false;
  };

  const isChordSubpixel = (geometry: CircularGeometry, blockId: string): boolean => {
    for (const c of geometry.chords) {
      if (c.blockId === blockId) return c.displayTreatment === "subpixel-outline";
    }
    return false;
  };

  const syncSelectionControls = (
    prepared: PreparedDataset,
    geometry: CircularGeometry,
    selectedBlockId: string | null,
    force: boolean,
  ): void => {
    if (
      !force &&
      prepared === lastSelectionPrepared &&
      geometry === lastSelectionGeometry &&
      selectedBlockId === lastSelectedBlockId
    ) {
      return;
    }
    lastSelectionPrepared = prepared;
    lastSelectionGeometry = geometry;
    lastSelectedBlockId = selectedBlockId;

    selectEl.value = selectedBlockId ?? "";
    if (selectedBlockId === null) {
      detailsEl.textContent = formatBlockDetailsText(null, false);
      return;
    }
    const res = coreSelectBlock(prepared, selectedBlockId);
    detailsEl.textContent = formatBlockDetailsText(
      res.ok ? res.value : null,
      isChordSubpixel(geometry, selectedBlockId),
    );
  };

  const syncCircularLabelsOverlay = (
    prepared: PreparedDataset,
    geometry: CircularGeometry,
    width: number,
    height: number,
    overrideLabels: Readonly<Record<string, string>>,
    visible: boolean,
    showExtentBasis: boolean,
  ): void => {
    if (
      visible === lastOverlayVisible &&
      showExtentBasis === lastOverlayShowExtentBasis &&
      prepared === lastOverlayPrepared &&
      geometry === lastOverlayGeometry &&
      width === lastOverlayWidth &&
      height === lastOverlayHeight &&
      overrideLabels === lastOverlaySequenceLabels
    ) {
      return;
    }
    const preparedChanged = prepared !== lastOverlayPrepared;
    lastOverlayVisible = visible;
    lastOverlayShowExtentBasis = showExtentBasis;
    lastOverlayPrepared = prepared;
    lastOverlayGeometry = geometry;
    lastOverlayWidth = width;
    lastOverlayHeight = height;
    lastOverlaySequenceLabels = overrideLabels;

    labelsOverlayEl.style.width = `${Math.max(0, width)}px`;
    labelsOverlayEl.style.height = `${Math.max(0, height)}px`;

    if (!visible || geometry.status !== "ready" || width <= 0 || height <= 0) {
      if (preparedChanged) {
        lastOverlayDatasetLabels = null;
      }
      labelsOverlayEl.replaceChildren();
      return;
    }

    if (preparedChanged || lastOverlayDatasetLabels === null) {
      const queryLabels = new Map<string, string>();
      const subjectLabels = new Map<string, string>();
      const queryBasis = new Map<string, "full-length" | "data-extent">();
      const subjectBasis = new Map<string, "full-length" | "data-extent">();
      const summary = summarizeDataset(prepared);
      for (const seq of summary.query) {
        if (seq.label !== undefined && seq.label.length > 0) {
          queryLabels.set(seq.sequence.sequenceId, seq.label);
        }
        if (seq.extentBasis === "full-length" || seq.extentBasis === "data-extent") {
          queryBasis.set(seq.sequence.sequenceId, seq.extentBasis);
        }
      }
      for (const seq of summary.subject) {
        if (seq.label !== undefined && seq.label.length > 0) {
          subjectLabels.set(seq.sequence.sequenceId, seq.label);
        }
        if (seq.extentBasis === "full-length" || seq.extentBasis === "data-extent") {
          subjectBasis.set(seq.sequence.sequenceId, seq.extentBasis);
        }
      }
      lastOverlayDatasetLabels = {
        query: queryLabels,
        subject: subjectLabels,
        queryBasis,
        subjectBasis,
      };
    }

    const nodes: HTMLElement[] = [];

    for (const arc of geometry.arcs) {
      const arcLengthPx = (arc.endAngle - arc.startAngle) * arc.outerRadius;
      if (arcLengthPx >= 14) {
        const span = doc.createElement("span");
        span.setAttribute("data-role", "arc-label");
        span.setAttribute("data-side", arc.side);
        span.setAttribute("data-sequence-id", arc.sequence.sequenceId);
        span.setAttribute("data-extent-basis", arc.extentBasis);
        const sideLabels =
          arc.side === "query" ? lastOverlayDatasetLabels.query : lastOverlayDatasetLabels.subject;
        const mappedLabel = resolveSequenceDisplayLabel(
          arc.sequence.assemblyId,
          arc.sequence.sequenceId,
          overrideLabels,
          arc.label ?? sideLabels.get(arc.sequence.sequenceId),
        );
        const baseName = mappedLabel ?? arc.sequence.sequenceId;
        const basisTag = arc.extentBasis === "full-length" ? "full" : "data";
        span.setAttribute(
          "aria-label",
          `${arc.side}: ${baseName} · ${arc.sequence.assemblyId}:${arc.sequence.sequenceId} (${basisTag})`,
        );
        span.setAttribute("title", `${baseName} (${arc.extentBasis})`);
        span.textContent =
          showExtentBasis && arcLengthPx >= 85 ? `${baseName} (${basisTag})` : baseName;
        span.style.position = "absolute";
        span.style.left = `${arc.labelAnchor.x}px`;
        span.style.top = `${arc.labelAnchor.y}px`;
        span.style.transform = `translate(-50%, -50%) rotate(${arc.labelAnchor.rotationDeg.toFixed(2)}deg)`;
        span.style.transformOrigin = "center center";
        span.style.fontSize = "11px";
        span.style.fontWeight = "700";
        span.style.lineHeight = "13px";
        span.style.fontFamily = "system-ui, -apple-system, sans-serif";
        span.style.color = "#0f172a";
        span.style.whiteSpace = "nowrap";
        nodes.push(span);
      }

      // Radial base-pair tick labels (decimate if ticks are closer than 12px along outer rim)
      let lastPlacedAngle = Number.NEGATIVE_INFINITY;
      const minTickAngleSpacing = arc.outerRadius > 0 ? 12 / arc.outerRadius : 0;
      for (const tick of arc.ticks) {
        if (tick.angle - lastPlacedAngle < minTickAngleSpacing) continue;
        lastPlacedAngle = tick.angle;
        const tickEl = doc.createElement("span");
        tickEl.setAttribute("data-role", "tick-label");
        tickEl.textContent = tick.label;
        tickEl.style.position = "absolute";
        tickEl.style.left = `${tick.labelPoint.x}px`;
        tickEl.style.top = `${tick.labelPoint.y}px`;
        tickEl.style.transform =
          tick.textAnchor === "end"
            ? `translate(-100%, -50%) rotate(${tick.rotationDeg.toFixed(2)}deg)`
            : `translate(0%, -50%) rotate(${tick.rotationDeg.toFixed(2)}deg)`;
        tickEl.style.transformOrigin = tick.textAnchor === "end" ? "right center" : "left center";
        tickEl.style.fontSize = "9px";
        tickEl.style.lineHeight = "10px";
        tickEl.style.fontFamily = "system-ui, -apple-system, sans-serif";
        tickEl.style.color = "#475569";
        tickEl.style.whiteSpace = "nowrap";
        nodes.push(tickEl);
      }
    }

    if (geometry.emptyLabel !== null) {
      const banner = doc.createElement("div");
      banner.setAttribute("data-role", "empty-overlay");
      banner.textContent = geometry.emptyLabel;
      banner.style.position = "absolute";
      banner.style.left = "0";
      banner.style.right = "0";
      banner.style.top = `${Math.max(0, Math.round(height / 2 - 12))}px`;
      banner.style.textAlign = "center";
      banner.style.fontSize = "13px";
      banner.style.fontFamily = "system-ui, -apple-system, sans-serif";
      banner.style.color = "#475569";
      nodes.push(banner);
    }

    labelsOverlayEl.replaceChildren(...nodes);
  };

  return {
    canvasSlot: viewportHost.canvasSlot,

    measureSurface(explicitWidth: number | null, explicitHeight: number): SurfaceMetrics {
      return viewportHost.measureSurface(explicitWidth, explicitHeight);
    },

    enableObservers(autoSize: boolean, dpr: number): void {
      viewportHost.enableObservers(autoSize, dpr);
    },

    showBlockTooltip(blockId: string, cssX: number, cssY: number): void {
      const currentSurface = viewportHost.getSurface();
      if (
        destroyed ||
        !lastOverlayVisible ||
        !lastSummaryPrepared ||
        currentSurface.width <= 0 ||
        currentSurface.height <= 0
      ) {
        hoverTooltip.hide();
        return;
      }
      if (lastTooltipPrepared !== lastSummaryPrepared || tooltipBlocksById === null) {
        const map = new Map<string, ReadonlyBlock>();
        for (const block of listBlocks(lastSummaryPrepared)) {
          map.set(block.id, block);
        }
        lastTooltipPrepared = lastSummaryPrepared;
        tooltipBlocksById = map;
      }
      const block = tooltipBlocksById.get(blockId);
      if (!block) {
        hoverTooltip.hide();
        return;
      }
      const overrides = lastSummarySequenceLabels ?? {};
      const qSeq = block.query.sequence;
      const sSeq = block.subject.sequence;
      const qLabel =
        resolveSequenceDisplayLabel(
          qSeq.assemblyId,
          qSeq.sequenceId,
          overrides,
          lastOverlayDatasetLabels?.query.get(qSeq.sequenceId),
        ) ?? qSeq.sequenceId;
      const sLabel =
        resolveSequenceDisplayLabel(
          sSeq.assemblyId,
          sSeq.sequenceId,
          overrides,
          lastOverlayDatasetLabels?.subject.get(sSeq.sequenceId),
        ) ?? sSeq.sequenceId;
      const qBasis = lastOverlayDatasetLabels?.queryBasis.get(qSeq.sequenceId);
      const sBasis = lastOverlayDatasetLabels?.subjectBasis.get(sSeq.sequenceId);
      const content = formatBlockTooltip(
        block,
        qLabel,
        sLabel,
        qBasis || sBasis
          ? {
              ...(qBasis !== undefined ? { query: qBasis } : {}),
              ...(sBasis !== undefined ? { subject: sBasis } : {}),
            }
          : undefined,
      );
      hoverTooltip.show(content, {
        x: cssX,
        y: cssY,
        boundsWidth: currentSurface.width,
        boundsHeight: currentSurface.height,
      });
    },

    hideHoverTooltip(): void {
      if (destroyed) return;
      hoverTooltip.hide();
    },

    sync(projection: CircularDomProjection, options?: DomSyncOptions): void {
      if (destroyed) return;
      viewportHost.setSurface(projection.surface);

      if (projection.label !== lastLabel) {
        lastLabel = projection.label;
        viewportHost.setLabel(projection.label);
        listLabel.textContent = `${projection.label} eligible blocks (zero-based half-open)`;
        selectEl.setAttribute("aria-label", `${projection.label} block list`);
        clearBtn.setAttribute("aria-label", `Clear selection for ${projection.label}`);
        detailsEl.setAttribute("aria-label", `${projection.label} selection details`);
      }

      listLabel.style.display = projection.showControls ? "" : "none";
      selectEl.style.display = projection.showControls ? "block" : "none";
      clearBtn.style.display = projection.showControls ? "" : "none";
      const summaryDisplay = projection.showSummary ? "" : "none";
      summaryEl.style.display = summaryDisplay;
      detailsEl.style.display = summaryDisplay;
      viewportHost.setSummaryVisible(projection.showSummary);

      if (
        projection.prepared !== lastSummaryPrepared ||
        projection.geometry !== lastSummaryGeometry ||
        projection.sequenceLabels !== lastSummarySequenceLabels
      ) {
        lastSummaryPrepared = projection.prepared;
        lastSummaryGeometry = projection.geometry;
        lastSummarySequenceLabels = projection.sequenceLabels;
        summaryEl.textContent = formatCircularSummaryText(
          projection.prepared,
          projection.geometry,
          projection.sequenceLabels,
        );
      }

      const wasFocusInList = isFocusInside(selectEl);
      const wasFocusInControls = wasFocusInList || isFocusInside(clearBtn);
      const reason = options?.selectionChangeReason ?? null;
      const clearedByUpdate =
        reason === "block-removed" || reason === "filtered-out" || reason === "dataset-replaced";

      if (
        !options?.forceBlockListRebuild &&
        projection.prepared === lastBlockListPrepared &&
        projection.geometry === lastBlockListGeometry &&
        projection.eligibleBlockOrder === lastBlockListOrder
      ) {
        syncSelectionControls(
          projection.prepared,
          projection.geometry,
          projection.selectedBlockId,
          false,
        );
        if (
          projection.showControls &&
          wasFocusInControls &&
          clearedByUpdate &&
          doc.activeElement !== selectEl
        ) {
          selectEl.focus();
        }
      } else {
        const subpixelSet = new Set<string>();
        for (const c of projection.geometry.chords) {
          if (c.displayTreatment === "subpixel-outline") {
            subpixelSet.add(c.blockId);
          }
        }
        const blockListKey = [
          projection.prepared.datasetId,
          projection.prepared.revision,
          projection.prepared.fingerprint,
          projection.geometry.emptyLabel ?? "",
          projection.eligibleBlockOrder.join(","),
          [...subpixelSet].join(","),
        ].join("\0");

        lastBlockListPrepared = projection.prepared;
        lastBlockListGeometry = projection.geometry;
        lastBlockListOrder = projection.eligibleBlockOrder;

        if (!options?.forceBlockListRebuild && blockListKey === lastBlockListKey) {
          syncSelectionControls(
            projection.prepared,
            projection.geometry,
            projection.selectedBlockId,
            false,
          );
          if (
            projection.showControls &&
            wasFocusInControls &&
            clearedByUpdate &&
            doc.activeElement !== selectEl
          ) {
            selectEl.focus();
          }
        } else {
          lastBlockListKey = blockListKey;

          const emptyOpt = emptyOptEl ?? (doc.createElement("option") as HTMLOptionElement);
          emptyOptEl = emptyOpt;
          emptyOpt.setAttribute("value", "");
          emptyOpt.value = "";
          emptyOpt.textContent =
            projection.eligibleBlockOrder.length === 0
              ? `(${projection.geometry.emptyLabel ?? "No blocks"})`
              : "(No selection)";

          const nextOptionMap = new Map<string, HTMLOptionElement>();
          const optionNodes: HTMLElement[] = [emptyOpt];
          if (projection.eligibleBlockOrder.length > 0) {
            const blocksById = new Map<string, ReadonlyBlock>();
            for (const block of listBlocks(projection.prepared)) {
              blocksById.set(block.id, block);
            }
            for (const blockId of projection.eligibleBlockOrder) {
              const opt =
                optionByBlockId.get(blockId) ?? (doc.createElement("option") as HTMLOptionElement);
              opt.setAttribute("value", blockId);
              opt.value = blockId;
              const block = blocksById.get(blockId);
              opt.textContent = block
                ? formatBlockOptionLabel(block, subpixelSet.has(blockId))
                : blockId;
              nextOptionMap.set(blockId, opt);
              optionNodes.push(opt);
            }
          }
          optionByBlockId = nextOptionMap;

          selectEl.replaceChildren(...optionNodes);
          syncSelectionControls(
            projection.prepared,
            projection.geometry,
            projection.selectedBlockId,
            true,
          );

          if (projection.showControls && wasFocusInControls && clearedByUpdate) {
            if (doc.activeElement !== selectEl) {
              selectEl.focus();
            }
          } else if (projection.showControls && wasFocusInList && doc.activeElement !== selectEl) {
            selectEl.focus();
          }
        }
      }

      syncCircularLabelsOverlay(
        projection.prepared,
        projection.geometry,
        projection.surface.width,
        projection.surface.height,
        projection.sequenceLabels,
        projection.labelsVisible,
        projection.showExtentBasis,
      );
      if (!projection.labelsVisible || projection.state !== "ready") {
        hoverTooltip.hide();
      }

      const statusParts = [
        `${projection.label}: state=${projection.state}`,
        `backend=${projection.activeBackend ?? "none"}`,
        `blocks=${projection.eligibleBlockOrder.length}`,
      ];
      if (projection.geometry.emptyLabel !== null) statusParts.push(projection.geometry.emptyLabel);
      if (projection.announcement) statusParts.push(projection.announcement);
      if (projection.diagnostics.length > 0) {
        const last = projection.diagnostics[projection.diagnostics.length - 1]!;
        statusParts.push(`[${last.code}] ${last.message}`);
      }
      viewportHost.setStatusText(statusParts.join(" | "));
      if (projection.state === "render-error") {
        const errDiag = projection.diagnostics.find((d) => d.severity === "error");
        viewportHost.setErrorText(errDiag ? errDiag.message : "Circular chart rendering failed.");
      } else {
        viewportHost.setErrorText(null);
      }
      viewportHost.reconcileObservers(projection.autoSize, projection.surface.dpr);
    },

    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      selectEl.removeEventListener("change", onSelectChangeDom);
      selectEl.removeEventListener("keydown", onSelectKeyDownDom);
      clearBtn.removeEventListener("keydown", onClearKeyDownDom);
      clearBtn.removeEventListener("click", onClearClickDom);
      optionByBlockId.clear();
      emptyOptEl = null;
      lastSummaryPrepared = null;
      lastSummaryGeometry = null;
      lastSummarySequenceLabels = null;
      lastBlockListPrepared = null;
      lastBlockListGeometry = null;
      lastBlockListOrder = null;
      lastSelectionPrepared = null;
      lastSelectionGeometry = null;
      lastOverlayPrepared = null;
      lastOverlayDatasetLabels = null;
      lastOverlayGeometry = null;
      lastOverlaySequenceLabels = null;
      lastTooltipPrepared = null;
      tooltipBlocksById = null;
      viewportHost.destroy();
    },
  };
}
