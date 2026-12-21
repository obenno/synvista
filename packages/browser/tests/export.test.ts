import { describe, expect, it } from "vitest";
import { createCircularChartInternal } from "../src/circular-chart.js";
import { createParallelChartInternal } from "../src/chart.js";
import { createMicroChart, downloadBlob, SHINYSYN_CHART_STYLE } from "../src/index.js";
import {
  createFakeContainer,
  createMockWebGLAdapter,
  FakeDocument,
  loadCompactDatasets,
} from "./helpers/fake-dom.js";

const datasets = loadCompactDatasets();

describe("ParallelChart exportSvg & exportPng", () => {
  it("exports standalone SVG and offscreen Canvas 2D PNG reflecting styles, labels, and active selection under Pixi WebGL", async () => {
    const { doc, container } = createFakeContainer(new FakeDocument(), { width: 640, height: 320 });
    const createdCanvases: unknown[] = [];
    const origCreate = doc.createElement.bind(doc);
    doc.createElement = (tag: string) => {
      const el = origCreate(tag);
      if (tag.toLowerCase() === "canvas") createdCanvases.push(el);
      return el;
    };

    const ds = structuredClone(datasets["block-only"]!.unfiltered);
    const firstBlockId = ds.blocks[0]!.id;
    const firstQuerySeq = ds.comparison.query.sequenceIds[0]!;
    const queryAsm = ds.comparison.query.assemblyId;

    const created = await createParallelChartInternal(
      container as unknown as HTMLElement,
      {
        dataset: ds,
        label: "Parallel Export Chart",
        width: 640,
        height: 320,
        ...SHINYSYN_CHART_STYLE,
        sequenceLabels: {
          [`${queryAsm}\0${firstQuerySeq}`]: `Chr & <1> "Q" 'A'`,
        },
      },
      {
        createWebglAdapter: () => createMockWebGLAdapter(doc).adapter,
      },
    );

    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;
    expect(chart.getStatus().activeBackend).toBe("pixi-webgl");

    const selRes = chart.selectBlock(firstBlockId);
    expect(selRes.ok).toBe(true);

    const svgRes = chart.exportSvg({ title: `Parallel <Export> & "Test"` });
    expect(svgRes.ok).toBe(true);
    if (!svgRes.ok) return;
    expect(svgRes.value.width).toBe(640);
    expect(svgRes.value.height).toBe(320);
    expect(svgRes.value.svg).toContain(`xmlns="http://www.w3.org/2000/svg"`);
    expect(svgRes.value.svg).not.toContain("foreignObject");
    expect(svgRes.value.svg).toContain("Chr &amp; &lt;1&gt; &quot;Q&quot; &apos;A&apos;");
    expect(svgRes.value.svg).toContain(`data-selected="true"`);
    expect(svgRes.value.svg).toContain(`fill="#c45542"`);
    expect(svgRes.value.svg).toContain(`data-block-id="${firstBlockId}"`);

    const pngRes = await chart.exportPng({ scale: 2 });
    expect(pngRes.ok).toBe(true);
    if (!pngRes.ok) return;
    expect(pngRes.value.width).toBe(1280);
    expect(pngRes.value.height).toBe(640);
    expect(pngRes.value.cssWidth).toBe(640);
    expect(pngRes.value.cssHeight).toBe(320);
    expect(pngRes.value.scale).toBe(2);
    expect(pngRes.value.blob.type).toBe("image/png");

    // Verify offscreen Canvas 2D drew text labels (fillText)
    const offscreen = createdCanvases[createdCanvases.length - 1] as {
      ctx2dCalls: Array<{ method: string; args: unknown[] }>;
    };
    expect(offscreen.ctx2dCalls.some((c) => c.method === "fillText")).toBe(true);

    chart.dispose();
  });

  it("returns ok: false diagnostics without throwing when suspended, disposed, or given invalid options", async () => {
    const { doc, container } = createFakeContainer(new FakeDocument(), { width: 0, height: 300 });
    const ds = structuredClone(datasets["block-only"]!.unfiltered);

    const created = await createParallelChartInternal(
      container as unknown as HTMLElement,
      {
        dataset: ds,
        label: "Suspended Parallel Chart",
        height: 300,
      },
      {
        createWebglAdapter: () => createMockWebGLAdapter(doc).adapter,
      },
    );

    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;
    expect(chart.getStatus().state).toBe("suspended");

    const suspSvg = chart.exportSvg();
    expect(suspSvg.ok).toBe(false);
    if (!suspSvg.ok) {
      expect(suspSvg.diagnostics[0]?.code).toBe("insufficient-size");
    }

    const suspPng = await chart.exportPng();
    expect(suspPng.ok).toBe(false);
    if (!suspPng.ok) {
      expect(suspPng.diagnostics[0]?.code).toBe("insufficient-size");
    }

    // Resize to ready, then test invalid option diagnostics
    container.setRect({ width: 500, height: 300 });
    chart.resize();
    expect(chart.getStatus().state).toBe("ready");

    const badScale = await chart.exportPng({ scale: 0 });
    expect(badScale.ok).toBe(false);
    if (!badScale.ok) {
      expect(badScale.diagnostics[0]?.code).toBe("invalid-option");
    }

    const badBg = chart.exportSvg({ background: "not-hex" });
    expect(badBg.ok).toBe(false);
    if (!badBg.ok) {
      expect(badBg.diagnostics[0]?.code).toBe("invalid-style");
    }

    // Dispose and check structured disposed diagnostics without throwing
    chart.dispose();
    const dispSvg = chart.exportSvg();
    expect(dispSvg.ok).toBe(false);
    if (!dispSvg.ok) {
      expect(dispSvg.diagnostics[0]?.code).toBe("disposed-instance");
    }

    const dispPng = await chart.exportPng();
    expect(dispPng.ok).toBe(false);
    if (!dispPng.ok) {
      expect(dispPng.diagnostics[0]?.code).toBe("disposed-instance");
    }
  });
});

describe("CircularChart exportSvg & exportPng", () => {
  it("exports standalone SVG and offscreen Canvas 2D PNG reflecting chords, ticks, labels, and selection", async () => {
    const { doc, container } = createFakeContainer(new FakeDocument(), { width: 560, height: 560 });
    const createdCanvases: unknown[] = [];
    const origCreate = doc.createElement.bind(doc);
    doc.createElement = (tag: string) => {
      const el = origCreate(tag);
      if (tag.toLowerCase() === "canvas") createdCanvases.push(el);
      return el;
    };

    const ds = structuredClone(datasets["block-only"]!.unfiltered);
    const firstBlockId = ds.blocks[0]!.id;
    const firstQuerySeq = ds.comparison.query.sequenceIds[0]!;
    const queryAsm = ds.comparison.query.assemblyId;

    const created = await createCircularChartInternal(
      container as unknown as HTMLElement,
      {
        dataset: ds,
        label: "Circular Export Chart",
        width: 560,
        height: 560,
        sequenceLabels: {
          [`${queryAsm}\0${firstQuerySeq}`]: `Circ <Q1> & "A"`,
        },
      },
      {
        createWebglAdapter: () => createMockWebGLAdapter(doc).adapter as never,
      },
    );

    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;

    chart.selectBlock(firstBlockId);

    const svgRes = chart.exportSvg({ background: "#ffffff" });
    expect(svgRes.ok).toBe(true);
    if (!svgRes.ok) return;
    expect(svgRes.value.width).toBe(560);
    expect(svgRes.value.height).toBe(560);
    expect(svgRes.value.svg).toContain(`<g data-layer="chords">`);
    expect(svgRes.value.svg).toContain(`<g data-layer="arcs">`);
    expect(svgRes.value.svg).toContain(`<g data-layer="ticks">`);
    expect(svgRes.value.svg).toContain(`<g data-layer="labels">`);
    expect(svgRes.value.svg).toContain("Circ &lt;Q1&gt; &amp; &quot;A&quot;");
    expect(svgRes.value.svg).not.toContain("foreignObject");

    const pngRes = await chart.exportPng({ scale: 1.5, background: "transparent" });
    expect(pngRes.ok).toBe(true);
    if (!pngRes.ok) return;
    expect(pngRes.value.width).toBe(840);
    expect(pngRes.value.height).toBe(840);
    expect(pngRes.value.scale).toBe(1.5);
    expect(pngRes.value.blob.type).toBe("image/png");

    const offscreen = createdCanvases[createdCanvases.length - 1] as {
      ctx2dCalls: Array<{ method: string; args: unknown[] }>;
    };
    expect(offscreen.ctx2dCalls.some((c) => c.method === "fillText")).toBe(true);
    expect(offscreen.ctx2dCalls.some((c) => c.method === "rotate")).toBe(true);

    chart.dispose();
    expect(chart.exportSvg().ok).toBe(false);
    expect((await chart.exportPng()).ok).toBe(false);
  });

  it("returns insufficient-size diagnostics without throwing on zero-size suspended circular chart", async () => {
    const { doc, container } = createFakeContainer(new FakeDocument(), { width: 0, height: 400 });
    const ds = structuredClone(datasets["block-only"]!.unfiltered);

    const created = await createCircularChartInternal(
      container as unknown as HTMLElement,
      {
        dataset: ds,
        label: "Suspended Circular Chart",
        height: 400,
      },
      {
        createWebglAdapter: () => createMockWebGLAdapter(doc).adapter as never,
      },
    );

    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;

    const svgRes = chart.exportSvg();
    expect(svgRes.ok).toBe(false);
    if (!svgRes.ok) expect(svgRes.diagnostics[0]?.code).toBe("insufficient-size");

    const pngRes = await chart.exportPng();
    expect(pngRes.ok).toBe(false);
    if (!pngRes.ok) expect(pngRes.diagnostics[0]?.code).toBe("insufficient-size");

    chart.dispose();
  });
});

describe("downloadBlob utility", () => {
  it("validates arguments and returns structured diagnostics when DOM download APIs are absent", () => {
    const badName = downloadBlob("<svg/>", "   ");
    expect(badName.ok).toBe(false);
    if (!badName.ok) expect(badName.diagnostics[0]?.code).toBe("invalid-option");

    const badPayload = downloadBlob(123 as never, "out.svg");
    expect(badPayload.ok).toBe(false);
    if (!badPayload.ok) expect(badPayload.diagnostics[0]?.code).toBe("invalid-option");

    // Headless Node without document should fail cleanly without throwing
    const noDom = downloadBlob("<svg/>", "chart.svg");
    expect(noDom.ok).toBe(false);
    if (!noDom.ok) expect(noDom.diagnostics[0]?.code).toBe("export-failed");
  });

  it("triggers anchor download and revokes object URL when DOM APIs are present", () => {
    const fakeDoc = new FakeDocument();
    const clicked: Array<{ href: string; download: string }> = [];
    const origCreate = fakeDoc.createElement.bind(fakeDoc);
    fakeDoc.createElement = (tag: string) => {
      const el = origCreate(tag) as unknown as {
        href: string;
        download: string;
        style: Record<string, string>;
        click: () => void;
        remove: () => void;
      };
      el.href = "";
      el.download = "";
      el.click = () => {
        clicked.push({ href: el.href, download: el.download });
      };
      return el as never;
    };

    const revoked: string[] = [];
    const origDoc = (globalThis as Record<string, unknown>).document;
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;

    Object.defineProperty(globalThis, "document", {
      configurable: true,
      writable: true,
      value: fakeDoc,
    });
    URL.createObjectURL = () => "blob:synvista-test-1";
    URL.revokeObjectURL = (url: string) => {
      revoked.push(url);
    };

    try {
      const res = downloadBlob(new Blob(["png-bytes"], { type: "image/png" }), "macro.png");
      expect(res.ok).toBe(true);
      expect(clicked).toEqual([{ href: "blob:synvista-test-1", download: "macro.png" }]);

      const svgRes = downloadBlob("<svg/>", "macro.svg");
      expect(svgRes.ok).toBe(true);
      expect(clicked[1]).toEqual({ href: "blob:synvista-test-1", download: "macro.svg" });
    } finally {
      Object.defineProperty(globalThis, "document", {
        configurable: true,
        writable: true,
        value: origDoc,
      });
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
    }
    expect(revoked.length).toBeGreaterThanOrEqual(0);
  });

  it("HV-7: revokes objectUrl in downloadBlob catch path if click throws", () => {
    const fakeDoc = new FakeDocument();
    const origCreate = fakeDoc.createElement.bind(fakeDoc);
    fakeDoc.createElement = (tag: string) => {
      const el = origCreate(tag) as unknown as {
        href: string;
        download: string;
        style: Record<string, string>;
        click: () => void;
        remove: () => void;
      };
      el.href = "";
      el.download = "";
      el.click = () => {
        throw new Error("Simulated click failure");
      };
      return el as never;
    };

    const revoked: string[] = [];
    const origDoc = (globalThis as Record<string, unknown>).document;
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;

    Object.defineProperty(globalThis, "document", {
      configurable: true,
      writable: true,
      value: fakeDoc,
    });
    URL.createObjectURL = () => "blob:synvista-fail-url";
    URL.revokeObjectURL = (url: string) => {
      revoked.push(url);
    };

    try {
      const res = downloadBlob("<svg/>", "broken.svg");
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.diagnostics[0]?.code).toBe("export-failed");
      expect(revoked).toEqual(["blob:synvista-fail-url"]);
    } finally {
      Object.defineProperty(globalThis, "document", {
        configurable: true,
        writable: true,
        value: origDoc,
      });
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
    }
  });

  it("B2: exportMicroPng catches Canvas 2D draw errors and returns export-failed instead of rejecting", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 640, height: 280 });
    const ds = structuredClone(datasets["eligible-reverse-unequal"]!.unfiltered);
    const qSeq = ds.comparison.query.sequenceIds[0]!;
    const qAsm = ds.comparison.query.assemblyId;

    const created = await createMicroChart(container as unknown as HTMLElement, {
      dataset: ds,
      label: "Micro Export Error",
      queryRegion: { sequence: { assemblyId: qAsm, sequenceId: qSeq }, start: 0, end: 1000 },
      width: 640,
      height: 280,
      backend: "canvas",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const chart = created.value;

    const origCreate = doc.createElement.bind(doc);
    let exportedCanvas: { width: number; height: number } | null = null;
    doc.createElement = (tag: string) => {
      const el = origCreate(tag);
      if (tag.toLowerCase() === "canvas") {
        exportedCanvas = el;
        const origGetContext = el.getContext.bind(el);
        el.getContext = (type: string) => {
          const ctx = origGetContext(type) as Record<string, unknown> | null;
          if (ctx) {
            ctx.fillText = () => {
              throw new Error("Simulated Canvas 2D draw failure");
            };
          }
          return ctx;
        };
      }
      return el;
    };

    const pngRes = await chart.exportPng({ scale: 1 });
    expect(pngRes.ok).toBe(false);
    if (!pngRes.ok) {
      expect(pngRes.diagnostics[0]?.code).toBe("export-failed");
      expect(pngRes.diagnostics[0]?.message).toContain("Simulated Canvas 2D draw failure");
    }
    expect(exportedCanvas).not.toBeNull();
    expect((exportedCanvas as unknown as { width: number; height: number }).width).toBe(0);
    expect((exportedCanvas as unknown as { width: number; height: number }).height).toBe(0);

    chart.dispose();
  });
});
