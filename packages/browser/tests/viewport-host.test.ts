import { beforeEach, describe, expect, it } from "vitest";
import {
  isZeroSizeSurface,
  mountViewportHost,
  validateHostContainer,
} from "../src/viewport-host.js";
import {
  createFakeContainer,
  FakeDocument,
  FakeElement,
  FakeResizeObserver,
} from "./helpers/fake-dom.js";

describe("reusable viewport host primitives and non-parallel overlay/tooltip integration", () => {
  beforeEach(() => {
    FakeResizeObserver.instances.length = 0;
  });

  it("validates host containers without DOM writes and measures connected, detached, and explicit surfaces", () => {
    const invalidInputs: unknown[] = [
      null,
      undefined,
      "div",
      42,
      {},
      { appendChild: () => {}, ownerDocument: null },
      { appendChild: () => {}, ownerDocument: {} },
    ];
    for (const bad of invalidInputs) {
      const res = validateHostContainer(bad);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.diagnostics[0]?.code).toBe("invalid-container");
      }
    }

    const doc = new FakeDocument();
    doc.defaultView.devicePixelRatio = 2;
    const { container } = createFakeContainer(doc, { width: 520, height: 300 });
    const valid = validateHostContainer(container);
    expect(valid.ok).toBe(true);
    expect(container.children).toHaveLength(0);
    if (!valid.ok) return;

    expect(valid.host.measureSurface(null, 240)).toEqual({ width: 520, height: 240, dpr: 2 });
    expect(valid.host.measureSurface(400, 180)).toEqual({ width: 400, height: 180, dpr: 2 });

    // Detached container reports zero size
    container.setConnected(false);
    const detachedSurface = valid.host.measureSurface(400, 180);
    expect(detachedSurface).toEqual({ width: 0, height: 0, dpr: 2 });
    expect(isZeroSizeSurface(detachedSurface)).toBe(true);
  });

  it("mounts non-parallel overlay layout with custom controls and XSS-safe accessible status and error regions", () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 600, height: 180 });
    const valid = validateHostContainer(container);
    expect(valid.ok).toBe(true);
    if (!valid.ok) return;

    const host = mountViewportHost(valid.host, {
      instanceId: "density-1",
      initialLabel: "Gene Density Strip",
      overlayRole: "density-brush-overlay",
      overlayAriaHidden: false,
      overlayPointerEvents: "auto",
      mountControls: (root, document) => {
        const brushInput = document.createElement("button");
        brushInput.setAttribute("data-role", "reset-brush");
        brushInput.setAttribute("data-synvista-focusable", "1");
        brushInput.textContent = "Reset brush";
        root.appendChild(brushInput);
      },
      callbacks: {
        getCanvas: () => null,
      },
    });

    // Root & layered slot structure
    expect(host.root.getAttribute("data-synvista-instance")).toBe("density-1");
    expect(host.root.getAttribute("role")).toBe("region");
    expect(host.root.getAttribute("aria-label")).toBe("Gene Density Strip");
    expect(host.canvasHost.getAttribute("data-role")).toBe("canvas-host");
    expect(host.canvasSlot.getAttribute("data-role")).toBe("canvas-slot");
    expect(host.overlaySlot.getAttribute("data-role")).toBe("density-brush-overlay");
    expect(host.overlaySlot.getAttribute("aria-hidden")).toBeNull();
    expect(host.overlaySlot.style.pointerEvents).toBe("auto");

    // Child ordering inside root: canvasHost -> custom controls -> status -> error
    const roles = (host.root as unknown as FakeElement).children.map((el) =>
      el.getAttribute("data-role"),
    );
    expect(roles).toEqual(["canvas-host", "reset-brush", "status", "error"]);

    // Accessible status & error regions are strictly textContent-only (XSS-safe)
    expect(host.statusEl.getAttribute("role")).toBe("status");
    expect(host.statusEl.getAttribute("aria-live")).toBe("polite");
    expect(host.errorEl.getAttribute("role")).toBe("alert");
    expect(host.errorEl.getAttribute("aria-live")).toBe("assertive");
    expect(host.errorEl.style.display).toBe("none");

    host.setLabel("Updated Density <script>alert(1)</script>");
    expect(host.root.getAttribute("aria-label")).toBe("Updated Density <script>alert(1)</script>");
    expect(host.statusEl.getAttribute("aria-label")).toBe(
      "Updated Density <script>alert(1)</script> status",
    );
    expect(host.errorEl.getAttribute("aria-label")).toBe(
      "Updated Density <script>alert(1)</script> error",
    );

    const xssStatus = "<img src=x onerror=alert(1)> bins=42";
    host.setStatusText(xssStatus);
    expect(host.statusEl.textContent).toBe(xssStatus);
    expect((host.statusEl as unknown as FakeElement).querySelector("img")).toBeNull();

    const xssError = "<svg onload=alert(2)> WebGL & Canvas failed";
    host.setErrorText(xssError);
    expect(host.errorEl.style.display).toBe("block");
    expect(host.errorEl.textContent).toBe(xssError);
    expect((host.errorEl as unknown as FakeElement).querySelector("svg")).toBeNull();

    // Clearing error hides the error alert region again
    host.setErrorText(null);
    expect(host.errorEl.style.display).toBe("none");
    expect(host.errorEl.textContent).toBe("");

    host.destroy();
    expect(container.children).toHaveLength(0);
  });

  it("tracks ResizeObserver and deferred DPR matchMedia, maps scaled pointer coordinates, and suspends/resumes on zero-size", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 600, height: 300 });
    const valid = validateHostContainer(container);
    expect(valid.ok).toBe(true);
    if (!valid.ok) return;

    const fakeCanvas = doc.createElement("canvas");
    fakeCanvas.setRect({ left: 50, top: 20, width: 300, height: 150 }); // 0.5x CSS transform

    let inNotification = false;
    const hoverCoords: Array<{ x: number; y: number }> = [];
    const clickCoords: Array<{ x: number; y: number }> = [];
    let leaveCount = 0;
    let resizeCount = 0;
    let dprCount = 0;

    const host = mountViewportHost(valid.host, {
      instanceId: "dotplot-1",
      initialLabel: "Whole Genome Dotplot",
      overlayRole: "dotplot-axes-overlay",
      callbacks: {
        getCanvas: () => fakeCanvas as unknown as HTMLCanvasElement,
        isInNotification: () => inNotification,
        onPointerHover: (x, y) => hoverCoords.push({ x, y }),
        onPointerLeave: () => leaveCount++,
        onCanvasClick: (x, y) => clickCoords.push({ x, y }),
        onResizeObserved: () => resizeCount++,
        onDprChanged: () => dprCount++,
      },
    });

    // Populate non-parallel overlay node (e.g. axis label)
    const axisLabel = doc.createElement("span");
    axisLabel.textContent = "Chr1 (0–10 Mb)";
    (host.overlaySlot as unknown as FakeElement).appendChild(axisLabel);

    host.setSurface({ width: 600, height: 300, dpr: 1 });
    expect(host.isSuspended()).toBe(false);
    expect(host.overlaySlot.style.width).toBe("600px");
    expect(host.overlaySlot.style.height).toBe("300px");
    expect(host.overlaySlot.style.display).toBe("");

    // Pointer CSS-coord mapping across 0.5x scaled canvas shifted by (50, 20)
    expect(host.mapClientToCss(50 + 150, 20 + 75)).toEqual({ cssX: 300, cssY: 150 });
    const canvasHostEl = host.canvasHost as unknown as FakeElement;
    canvasHostEl.dispatchEvent("pointermove", { clientX: 50 + 100, clientY: 20 + 50 });
    canvasHostEl.dispatchEvent("click", { clientX: 50 + 200, clientY: 20 + 100 });
    canvasHostEl.dispatchEvent("pointerleave");
    expect(hoverCoords).toEqual([{ x: 200, y: 100 }]);
    expect(clickCoords).toEqual([{ x: 400, y: 200 }]);
    expect(leaveCount).toBe(1);

    // Show tooltip before zero-size suspend
    host.tooltip.show(
      {
        title: "Pair <script>x</script>",
        fields: [{ label: "Score", value: "99.5" }],
      },
      { x: 200, y: 100, boundsWidth: 600, boundsHeight: 300 },
    );
    const tooltipEl = (host.canvasHost as unknown as FakeElement).querySelector(
      '[data-role="hover-tooltip"]',
    )!;
    expect(tooltipEl.style.display).toBe("block");

    // Zero-size suspend hides overlay & tooltip and suppresses pointer coordinate mapping
    host.setSurface({ width: 0, height: 300, dpr: 1 });
    expect(host.isSuspended()).toBe(true);
    expect(host.overlaySlot.style.display).toBe("none");
    expect(tooltipEl.style.display).toBe("none");
    expect(host.mapClientToCss(100, 100)).toBeNull();
    canvasHostEl.dispatchEvent("pointermove", { clientX: 100, clientY: 100 });
    expect(hoverCoords).toHaveLength(1);

    // Resume from zero-size restores overlay display and pointer mapping
    host.setSurface({ width: 600, height: 300, dpr: 1 });
    expect(host.isSuspended()).toBe(false);
    expect(host.overlaySlot.style.display).toBe("");
    expect(host.mapClientToCss(50 + 150, 20 + 75)).toEqual({ cssX: 300, cssY: 150 });

    // Enable ResizeObserver + DPR matchMedia
    host.enableObservers(true, 1);
    expect(FakeResizeObserver.instances).toHaveLength(1);
    const ro = FakeResizeObserver.instances[0]!;

    // ResizeObserver fires outside notification, suppressed during notification
    ro.triggerFor(container);
    expect(resizeCount).toBe(1);
    inNotification = true;
    ro.triggerFor(container);
    expect(resizeCount).toBe(1);

    // DPR change while inNotification is deferred via microtask
    doc.defaultView.setDevicePixelRatio(2);
    expect(dprCount).toBe(0);
    inNotification = false;
    await Promise.resolve();
    expect(dprCount).toBe(1);

    // Reconcile observers: turning off autoSize disconnects ResizeObserver, updating DPR rebinds matchMedia
    host.reconcileObservers(false, 2);
    expect(ro.disconnected).toBe(true);
    const activeMedia = doc.defaultView.mediaQueries
      .filter((m) => m.listenerCount > 0)
      .map((m) => m.media);
    expect(activeMedia).toEqual(["(resolution: 2dppx)"]);

    // Idempotent destroy removes observers, DOM listeners, tooltip, and root
    host.destroy();
    host.destroy();
    expect(container.children).toHaveLength(0);
    expect(canvasHostEl.listenerCount()).toBe(0);
    for (const mql of doc.defaultView.mediaQueries) {
      expect(mql.listenerCount).toBe(0);
    }
    // Post-destroy operations are safe no-ops
    host.setSurface({ width: 400, height: 200, dpr: 1 });
    host.setStatusText("ignored");
    host.setErrorText("ignored");
    expect(host.mapClientToCss(100, 100)).toBeNull();
  });

  it("renders XSS-safe textContent tooltips on non-parallel narrow and corner overlay bounds without key collisions", () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 160, height: 70 });
    const valid = validateHostContainer(container);
    expect(valid.ok).toBe(true);
    if (!valid.ok) return;

    const host = mountViewportHost(valid.host, {
      instanceId: "micro-1",
      initialLabel: "Microsynteny Neighborhood",
      overlayRole: "micro-gene-overlay",
      callbacks: { getCanvas: () => null },
    });

    const tooltipEl = (host.canvasHost as unknown as FakeElement).querySelector(
      '[data-role="hover-tooltip"]',
    )!;

    // Untrusted HTML/script tags in title, label, and value stay strictly literal textContent
    host.tooltip.show(
      {
        title: "<b>AT1G01010</b>",
        fields: [
          { label: "<script>evil()</script>", value: "<img src=x onerror=alert(1)>" },
          { label: "Strand", value: "Forward (+)" },
        ],
      },
      { x: -20, y: -10, boundsWidth: 160, boundsHeight: 70 },
    );

    expect(tooltipEl.style.display).toBe("block");
    expect(tooltipEl.textContent).toContain("<b>AT1G01010</b>");
    expect(tooltipEl.textContent).toContain(
      "<script>evil()</script>: <img src=x onerror=alert(1)>",
    );
    expect(tooltipEl.querySelector("b")).toBeNull();
    expect(tooltipEl.querySelector("script")).toBeNull();
    expect(tooltipEl.querySelector("img")).toBeNull();
    // Clamped inside narrow container bounds (>= EDGE_MARGIN 4px)
    expect(Number.parseInt(tooltipEl.style.left ?? "", 10)).toBe(4);
    expect(Number.parseInt(tooltipEl.style.top ?? "", 10)).toBe(4);

    // Null-byte collision resistance: distinct fields with embedded \0 must update DOM
    host.tooltip.show(
      { fields: [{ label: "A", value: "B\0C" }] },
      { x: 20, y: 20, boundsWidth: 400, boundsHeight: 200 },
    );
    const firstRenderText = tooltipEl.textContent;
    host.tooltip.show(
      { fields: [{ label: "A\0B", value: "C" }] },
      { x: 20, y: 20, boundsWidth: 400, boundsHeight: 200 },
    );
    expect(tooltipEl.textContent).not.toBe(firstRenderText);
    expect(tooltipEl.textContent).toContain("A\0B: C");

    host.destroy();
  });
});
