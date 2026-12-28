import type { ReadonlyBlock } from "@axonflux/synvista-core";
import { describe, expect, it } from "vitest";
import {
  formatBlockTooltip,
  formatBpLength,
  formatGenomicRange,
  mountHoverTooltip,
} from "../src/tooltip.js";
import { FakeDocument } from "./helpers/fake-dom.js";

describe("mountHoverTooltip reusable hover tooltip module", () => {
  it("mounts hidden, renders textContent-only fields, memoizes DOM on move, clamps inside bounds, and cleans up on destroy", () => {
    const doc = new FakeDocument();
    const host = doc.createElement("div");
    doc.body.appendChild(host);

    const tooltip = mountHoverTooltip(host as unknown as HTMLElement);
    const el = host.querySelector('[data-role="hover-tooltip"]')!;
    expect(el).toBeTruthy();
    expect(el.getAttribute("aria-hidden")).toBe("true");
    expect(el.style.display).toBe("none");
    expect(el.style.pointerEvents).toBe("none");

    // First show: renders title + fields via textContent (XSS-safe: HTML tags stay literal text)
    const content = {
      title: "<img src=x onerror=alert(1)>",
      fields: [
        { label: "Query", value: "0–295 (295 bp)" },
        { label: "Subject", value: "0–585 (585 bp)" },
      ],
    };
    tooltip.show(content, { x: 40, y: 50, boundsWidth: 640, boundsHeight: 300 });
    expect(el.style.display).toBe("block");
    expect(el.textContent).toContain("<img src=x onerror=alert(1)>");
    expect(el.textContent).toContain("Query: 0–295 (295 bp)");
    expect(el.textContent).toContain("Subject: 0–585 (585 bp)");
    expect(el.querySelector("img")).toBeNull();
    expect(el.style.left).toBe("52px");
    expect(el.style.top).toBe("62px");

    // Moving cursor with identical content updates coordinates without rebuilding DOM children
    const firstChildRef = el.children[0];
    tooltip.show(content, { x: 600, y: 280, boundsWidth: 640, boundsHeight: 300 });
    expect(el.children[0]).toBe(firstChildRef);
    // Flips left and above when near bottom-right corner so tooltip stays inside bounds
    const flippedLeft = Number.parseInt(el.style.left ?? "", 10);
    const flippedTop = Number.parseInt(el.style.top ?? "", 10);
    expect(flippedLeft).toBeLessThan(600);
    expect(flippedTop).toBeLessThan(280);
    expect(flippedLeft).toBeGreaterThanOrEqual(4);
    expect(flippedTop).toBeGreaterThanOrEqual(4);

    // Hide hides without destroying; destroy removes element and ignores later show()
    tooltip.hide();
    expect(el.style.display).toBe("none");

    tooltip.destroy();
    expect(host.querySelector('[data-role="hover-tooltip"]')).toBeNull();
    tooltip.show(content, { x: 10, y: 10, boundsWidth: 640, boundsHeight: 300 });
    expect(host.querySelector('[data-role="hover-tooltip"]')).toBeNull();
  });

  it("formats humanized genomic lengths, ranges, and synteny block tooltips", () => {
    expect(formatBpLength(295)).toBe("295 bp");
    expect(formatBpLength(1_500)).toBe("1.5 kb");
    expect(formatBpLength(44_700)).toBe("44.7 kb");
    expect(formatBpLength(2_500_000)).toBe("2.5 Mb");
    expect(formatGenomicRange(12_400, 45_900)).toBe("12,400–45,900 (33.5 kb)");

    const readableBlock: ReadonlyBlock = {
      id: "syn-block-reverse",
      query: { sequence: { assemblyId: "q", sequenceId: "QChr1" }, start: 420, end: 780 },
      subject: { sequence: { assemblyId: "s", sequenceId: "SChr1" }, start: 500, end: 960 },
      orientation: "reverse",
      membershipCoverage: "partial",
      sourceIds: [],
      metrics: [],
    };
    expect(formatBlockTooltip(readableBlock, "Query Chr 1", "Subject Chr 1")).toEqual({
      title: "Query Chr 1 → Subject Chr 1",
      fields: [
        { label: "Query", value: "420–780 (360 bp)" },
        { label: "Subject", value: "500–960 (460 bp)" },
        { label: "Orientation", value: "Reverse (inverted)" },
        { label: "Members", value: "Partial" },
        { label: "Block", value: "syn-block-reverse" },
      ],
    });

    const tupleBlock: ReadonlyBlock = {
      id: 'block:["input-eligible-reverse.anchors","af033e5dccb4f6a201d16b2e503ea54b66591a59da9b1e00b3906dc29c5947e8",1]',
      query: { sequence: { assemblyId: "q", sequenceId: "Q1" }, start: 0, end: 295 },
      subject: { sequence: { assemblyId: "s", sequenceId: "S1" }, start: 0, end: 585 },
      orientation: "unknown",
      membershipCoverage: "unavailable",
      sourceIds: [],
      metrics: [],
    };
    expect(formatBlockTooltip(tupleBlock, "Q1", "S1")).toEqual({
      title: "Q1 → S1",
      fields: [
        { label: "Query", value: "0–295 (295 bp)" },
        { label: "Subject", value: "0–585 (585 bp)" },
        { label: "Orientation", value: "Unknown" },
        { label: "Members", value: "Not provided" },
      ],
    });
  });
});
