import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { createServer, type ViteDevServer } from "vite";
import type { SyntenyDataset } from "@synvista/core";

const compactDatasets = JSON.parse(
  readFileSync(resolve(process.cwd(), "fixtures/canonical/compact/datasets.json"), "utf8"),
) as Record<string, { unfiltered: SyntenyDataset; referenceFiltered: SyntenyDataset }>;

function removeBlock(base: SyntenyDataset, revision: string, blockId: string): SyntenyDataset {
  const ds = structuredClone(base);
  ds.revision = revision;
  ds.blocks = ds.blocks.filter((b) => b.id !== blockId);
  ds.memberships = ds.memberships.filter((m) => m.blockId !== blockId);
  ds.sourceMappings = ds.sourceMappings
    .map((m) => ({ ...m, blockIds: m.blockIds.filter((id) => id !== blockId) }))
    .filter((m) => m.blockIds.length > 0);
  return ds;
}

function makeOccludedDataset(): SyntenyDataset {
  const base = structuredClone(compactDatasets["block-only"]!.unfiltered);
  base.datasetId = "browser-occluded-parity";
  base.revision = "rev-1";
  const template = base.blocks[0]!;
  const bottom = structuredClone(template);
  bottom.id = "occluded-bottom";
  bottom.orientation = "forward";
  bottom.membershipCoverage = "unavailable";

  const top = structuredClone(template);
  top.id = "covering-top";
  top.orientation = "forward";
  top.membershipCoverage = "unavailable";

  base.blocks = [bottom, top];
  base.memberships = [];
  base.sourceMappings = [];
  return base;
}

let viteServer: ViteDevServer | null = null;
let fixtureUrl = "";

test.beforeAll(async () => {
  viteServer = await createServer({
    root: process.cwd(),
    server: {
      host: "127.0.0.1",
      port: 0,
      strictPort: false,
    },
    logLevel: "silent",
  });
  await viteServer.listen();
  const addr = viteServer.httpServer?.address() as AddressInfo | null;
  if (!addr) throw new Error("Failed to bind Vite test server.");
  fixtureUrl = `http://127.0.0.1:${addr.port}/tests/browser/t10-fixture.html`;
});

test.afterAll(async () => {
  if (viteServer) {
    await viteServer.close();
    viteServer = null;
  }
});

test.describe("T11 browser native keyboard navigation, focus continuity, event order, and two-chart accessibility", () => {
  test("supports native Tab (1 stop), visible focus ring, ArrowDown/ArrowUp, Enter/Space, Escape, and Clear button with exact event sequence", async ({
    page,
  }) => {
    await page.goto(fixtureUrl);
    await page.waitForFunction(() =>
      Boolean((window as unknown as { __synvistaT10?: { ready?: boolean } }).__synvistaT10?.ready),
    );

    const ds = compactDatasets["scope-mapping"]!.unfiltered;
    const b0 = ds.blocks[0]!.id;
    const b1 = ds.blocks[1]!.id;

    await page.evaluate(
      async ({ dataset }) => {
        const api = (
          window as unknown as {
            __synvistaT10: {
              createParallelChart: (
                c: HTMLElement,
                o: Record<string, unknown>,
              ) => Promise<{ ok: boolean; value?: Record<string, unknown> }>;
              charts: Record<string, Record<string, unknown>>;
            };
          }
        ).__synvistaT10;

        const beforeBtn = document.createElement("button");
        beforeBtn.id = "before-chart";
        beforeBtn.type = "button";
        beforeBtn.textContent = "Before chart";
        const chartAEl = document.getElementById("chart-a")!;
        chartAEl.parentElement!.insertBefore(beforeBtn, chartAEl);

        const res = await api.createParallelChart(chartAEl, {
          dataset,
          label: "Keyboard Chart",
          width: 560,
          height: 300,
          backend: "canvas",
        });
        if (!res.ok || !res.value) throw new Error("Failed to create chart");
        api.charts["kb"] = res.value;

        const log: Array<Record<string, unknown>> = [];
        (window as unknown as { __t11Events?: Array<Record<string, unknown>> }).__t11Events = log;
        (res.value["on"] as (ev: string, fn: (p: Record<string, unknown>) => void) => void)(
          "selectionchange",
          (ev) => {
            log.push({
              ...ev,
              frozen: Object.isFrozen(ev),
              keys: Object.keys(ev).sort(),
            });
          },
        );
      },
      { dataset: ds as unknown },
    );

    // 1. Focus external button, press Tab ONCE -> lands directly on native <select>
    await page.locator("#before-chart").focus();
    await page.keyboard.press("Tab");

    const focusCheck = await page.evaluate(() => {
      const active = document.activeElement as HTMLElement | null;
      const styles = active ? window.getComputedStyle(active) : null;
      return {
        tagName: active?.tagName,
        roleAttr: active?.getAttribute("data-role"),
        outlineStyle: styles?.outlineStyle,
        outlineWidth: styles?.outlineWidth,
      };
    });
    expect(focusCheck.tagName).toBe("SELECT");
    expect(focusCheck.roleAttr).toBe("block-list");
    expect(focusCheck.outlineStyle).toBe("solid");
    expect(focusCheck.outlineWidth).toBe("2px");

    // 2. Native ArrowDown -> selects b0; ArrowDown -> selects b1; ArrowUp -> selects b0
    await page.keyboard.press("ArrowDown");
    await expect(page.locator('#chart-a [data-role="details"]')).toContainText(b0);

    await page.keyboard.press("ArrowDown");
    await expect(page.locator('#chart-a [data-role="details"]')).toContainText(b1);

    await page.keyboard.press("ArrowUp");
    await expect(page.locator('#chart-a [data-role="details"]')).toContainText(b0);

    // 3. Enter and Space on already-selected option stay stable with no duplicate events
    await page.keyboard.press("Enter");
    await page.keyboard.press("Space");
    await expect(page.locator('#chart-a [data-role="details"]')).toContainText(b0);

    // 4. Escape clears selection with reason "keyboard"
    await page.keyboard.press("Escape");
    await expect(page.locator("#chart-a select")).toHaveValue("");
    await expect(page.locator('#chart-a [data-role="details"]')).toContainText("No block selected");

    // 5. ArrowDown selects b0 again, Tab to Clear button, Enter activates Clear button
    await page.keyboard.press("ArrowDown");
    await expect(page.locator("#chart-a select")).toHaveValue(b0);

    await page.keyboard.press("Tab");
    const clearFocused = await page.evaluate(() => {
      const active = document.activeElement as HTMLElement | null;
      const styles = active ? window.getComputedStyle(active) : null;
      return {
        roleAttr: active?.getAttribute("data-role"),
        outlineStyle: styles?.outlineStyle,
      };
    });
    expect(clearFocused.roleAttr).toBe("clear-selection");
    expect(clearFocused.outlineStyle).toBe("solid");

    await page.keyboard.press("Enter");
    await expect(page.locator("#chart-a select")).toHaveValue("");

    // 6. Select b0 again and mouse-click Clear button -> emits reason "pointer"
    await page.locator("#chart-a select").selectOption(b0);
    await expect(page.locator("#chart-a select")).toHaveValue(b0);
    await page.locator('#chart-a [data-role="clear-selection"]').click();
    await expect(page.locator("#chart-a select")).toHaveValue("");

    const events = await page.evaluate(
      () => (window as unknown as { __t11Events: Array<Record<string, unknown>> }).__t11Events,
    );
    expect(events).toEqual([
      {
        datasetId: ds.datasetId,
        revision: ds.revision,
        blockId: b0,
        reason: "keyboard",
        frozen: true,
        keys: ["blockId", "datasetId", "reason", "revision"],
      },
      {
        datasetId: ds.datasetId,
        revision: ds.revision,
        blockId: b1,
        reason: "keyboard",
        frozen: true,
        keys: ["blockId", "datasetId", "reason", "revision"],
      },
      {
        datasetId: ds.datasetId,
        revision: ds.revision,
        blockId: b0,
        reason: "keyboard",
        frozen: true,
        keys: ["blockId", "datasetId", "reason", "revision"],
      },
      {
        datasetId: ds.datasetId,
        revision: ds.revision,
        blockId: null,
        reason: "keyboard",
        frozen: true,
        keys: ["blockId", "datasetId", "reason", "revision"],
      },
      {
        datasetId: ds.datasetId,
        revision: ds.revision,
        blockId: b0,
        reason: "keyboard",
        frozen: true,
        keys: ["blockId", "datasetId", "reason", "revision"],
      },
      {
        datasetId: ds.datasetId,
        revision: ds.revision,
        blockId: null,
        reason: "keyboard",
        frozen: true,
        keys: ["blockId", "datasetId", "reason", "revision"],
      },
      {
        datasetId: ds.datasetId,
        revision: ds.revision,
        blockId: b0,
        reason: "keyboard",
        frozen: true,
        keys: ["blockId", "datasetId", "reason", "revision"],
      },
      {
        datasetId: ds.datasetId,
        revision: ds.revision,
        blockId: null,
        reason: "pointer",
        frozen: true,
        keys: ["blockId", "datasetId", "reason", "revision"],
      },
    ]);
  });

  test("preserves focus without stealing on pointer/API sync, retains focus on reorder, and moves focus + announces on removal/filtering/replacement", async ({
    page,
  }) => {
    await page.goto(fixtureUrl);
    await page.waitForFunction(() =>
      Boolean((window as unknown as { __synvistaT10?: { ready?: boolean } }).__synvistaT10?.ready),
    );

    const rev1 = compactDatasets["scope-mapping"]!.unfiltered;
    const b0 = rev1.blocks[0]!.id;
    const b1 = rev1.blocks[1]!.id;
    const b2 = rev1.blocks[2]!.id;

    const reorderedRev2 = structuredClone(rev1);
    reorderedRev2.revision = "rev-2-reordered";
    reorderedRev2.blocks = [...reorderedRev2.blocks].reverse();

    const removedRev3 = removeBlock(rev1, "rev-3-removed", b1);

    const replacedDs = structuredClone(removedRev3);
    replacedDs.datasetId = "replacement-dataset";
    replacedDs.revision = "rev-a";

    const clickTarget = await page.evaluate(
      async ({ dataset }) => {
        const api = (
          window as unknown as {
            __synvistaT10: {
              createParallelChart: (
                c: HTMLElement,
                o: Record<string, unknown>,
              ) => Promise<{ ok: boolean; value?: Record<string, unknown> }>;
              prepareDataset: (d: unknown) => { ok: boolean; value?: unknown };
              layoutParallel: (
                p: unknown,
                o: Record<string, unknown>,
              ) => {
                ok: boolean;
                value?: {
                  ribbons: Array<{
                    bounds: { x: number; y: number; width: number; height: number };
                  }>;
                };
              };
              charts: Record<string, Record<string, unknown>>;
            };
          }
        ).__synvistaT10;

        const extBtn = document.createElement("button");
        extBtn.id = "external-focus-anchor";
        extBtn.type = "button";
        extBtn.textContent = "External Focus Anchor";
        const chartAEl = document.getElementById("chart-a")!;
        chartAEl.parentElement!.insertBefore(extBtn, chartAEl);

        const res = await api.createParallelChart(chartAEl, {
          dataset,
          label: "Continuity Browser Chart",
          width: 560,
          height: 300,
          backend: "canvas",
        });
        if (!res.ok || !res.value) throw new Error("Failed to create chart");
        api.charts["cont"] = res.value;

        const orderedLog: string[] = [];
        (window as unknown as { __t11BatchLog?: string[] }).__t11BatchLog = orderedLog;
        (
          res.value["on"] as (
            ev: string,
            fn: (p: { reason: string; blockId: string | null }) => void,
          ) => void
        )("selectionchange", (ev) => orderedLog.push(`sel:${ev.reason}:${String(ev.blockId)}`));
        (
          res.value["on"] as (
            ev: string,
            fn: (p: { reason: string; status: { revision: string } }) => void,
          ) => void
        )("statuschange", (ev) => orderedLog.push(`status:${ev.reason}:${ev.status.revision}`));

        const prep = api.prepareDataset(dataset);
        const geom = api.layoutParallel(prep.value, { width: 560, height: 300 });
        const r0 = geom.value!.ribbons[0]!;
        const canvas = chartAEl.querySelector("canvas")!;
        const rect = canvas.getBoundingClientRect();
        return {
          x: rect.left + ((r0.bounds.x + r0.bounds.width * 0.5) / 560) * rect.width,
          y: rect.top + ((r0.bounds.y + r0.bounds.height * 0.5) / 300) * rect.height,
        };
      },
      { dataset: rev1 as unknown },
    );

    // 1. Focus external button; API selection syncs <select> WITHOUT stealing focus
    await page.locator("#external-focus-anchor").focus();
    const afterApiFocus = await page.evaluate(
      ({ id }) => {
        const chart = (
          window as unknown as {
            __synvistaT10: { charts: Record<string, { selectBlock: (b: string) => unknown }> };
          }
        ).__synvistaT10.charts["cont"]!;
        chart.selectBlock(id);
        return {
          activeId: document.activeElement?.id,
          selectVal: (document.querySelector("#chart-a select") as HTMLSelectElement).value,
        };
      },
      { id: b0 },
    );
    expect(afterApiFocus.activeId).toBe("external-focus-anchor");
    expect(afterApiFocus.selectVal).toBe(b0);

    // Pointer click on canvas also updates selection without stealing focus to <select>
    await page.mouse.click(clickTarget.x, clickTarget.y);
    const activeAfterPointer = await page.evaluate(
      () => document.activeElement?.getAttribute("data-role") ?? null,
    );
    expect(activeAfterPointer).not.toBe("block-list");

    // 2. Focus <select>, select b0, reorder blocks in rev-2 -> retains focus on <select> & b0 identity
    await page.locator("#chart-a select").focus();
    const afterReorder = await page.evaluate(
      async ({ ds, targetId }) => {
        const chart = (
          window as unknown as {
            __synvistaT10: {
              charts: Record<
                string,
                {
                  selectBlock: (b: string) => unknown;
                  update: (u: Record<string, unknown>) => Promise<{ ok: boolean }>;
                }
              >;
            };
          }
        ).__synvistaT10.charts["cont"]!;
        chart.selectBlock(targetId);
        (window as unknown as { __t11BatchLog: string[] }).__t11BatchLog.length = 0;

        const res = await chart.update({ dataset: ds });
        const selectEl = document.querySelector("#chart-a select") as HTMLSelectElement;
        return {
          ok: res.ok,
          activeIsSelect: document.activeElement === selectEl,
          selectVal: selectEl.value,
          selectedIndex: selectEl.selectedIndex,
          log: [...(window as unknown as { __t11BatchLog: string[] }).__t11BatchLog],
        };
      },
      { ds: reorderedRev2 as unknown, targetId: b0 },
    );
    expect(afterReorder.ok).toBe(true);
    expect(afterReorder.activeIsSelect).toBe(true);
    expect(afterReorder.selectVal).toBe(b0);
    expect(afterReorder.selectedIndex).toBe(rev1.blocks.length); // reversed to last position
    expect(afterReorder.log).toEqual([
      `sel:revision-refresh:${b0}`,
      "status:update:rev-2-reordered",
    ]);

    // 3. Focus Clear button, filter out b0 -> focus moves predictably to <select>, announces filtered out
    await page.locator('#chart-a [data-role="clear-selection"]').focus();
    const afterFilter = await page.evaluate(
      async ({ keepId }) => {
        const chart = (
          window as unknown as {
            __synvistaT10: {
              charts: Record<
                string,
                { update: (u: Record<string, unknown>) => Promise<{ ok: boolean }> }
              >;
            };
          }
        ).__synvistaT10.charts["cont"]!;
        (window as unknown as { __t11BatchLog: string[] }).__t11BatchLog.length = 0;
        const res = await chart.update({ options: { visibleBlockIds: [keepId] } });
        const selectEl = document.querySelector("#chart-a select") as HTMLSelectElement;
        const statusText =
          document.querySelector('#chart-a [data-role="status"]')?.textContent ?? "";
        return {
          ok: res.ok,
          activeIsSelect: document.activeElement === selectEl,
          selectVal: selectEl.value,
          statusText,
          log: [...(window as unknown as { __t11BatchLog: string[] }).__t11BatchLog],
        };
      },
      { keepId: b1 },
    );
    expect(afterFilter.ok).toBe(true);
    expect(afterFilter.activeIsSelect).toBe(true);
    expect(afterFilter.selectVal).toBe("");
    expect(afterFilter.statusText.toLowerCase()).toContain("filtered out");
    expect(afterFilter.log).toEqual(["sel:filtered-out:null", "status:update:rev-2-reordered"]);

    // 4. Select b1 while focused on <select>, then remove b1 in rev-3 -> block-removed + focus on <select> + announcement
    const afterRemove = await page.evaluate(
      async ({ ds, removeId }) => {
        const chart = (
          window as unknown as {
            __synvistaT10: {
              charts: Record<
                string,
                {
                  selectBlock: (b: string) => unknown;
                  update: (u: Record<string, unknown>) => Promise<{ ok: boolean }>;
                }
              >;
            };
          }
        ).__synvistaT10.charts["cont"]!;
        chart.selectBlock(removeId);
        (window as unknown as { __t11BatchLog: string[] }).__t11BatchLog.length = 0;
        const res = await chart.update({ dataset: ds, options: { visibleBlockIds: null } });
        const selectEl = document.querySelector("#chart-a select") as HTMLSelectElement;
        const statusText =
          document.querySelector('#chart-a [data-role="status"]')?.textContent ?? "";
        return {
          ok: res.ok,
          activeIsSelect: document.activeElement === selectEl,
          selectVal: selectEl.value,
          statusText,
          log: [...(window as unknown as { __t11BatchLog: string[] }).__t11BatchLog],
        };
      },
      { ds: removedRev3 as unknown, removeId: b1 },
    );
    expect(afterRemove.ok).toBe(true);
    expect(afterRemove.activeIsSelect).toBe(true);
    expect(afterRemove.selectVal).toBe("");
    expect(afterRemove.statusText.toLowerCase()).toContain("removed");
    expect(afterRemove.log).toEqual(["sel:block-removed:null", "status:update:rev-3-removed"]);

    // 5. Select b2, replace dataset with different datasetId having SAME textual blockId b2 -> dataset-replaced
    const afterReplace = await page.evaluate(
      async ({ ds, keepId }) => {
        const chart = (
          window as unknown as {
            __synvistaT10: {
              charts: Record<
                string,
                {
                  selectBlock: (b: string) => unknown;
                  update: (u: Record<string, unknown>) => Promise<{ ok: boolean }>;
                }
              >;
            };
          }
        ).__synvistaT10.charts["cont"]!;
        chart.selectBlock(keepId);
        (window as unknown as { __t11BatchLog: string[] }).__t11BatchLog.length = 0;
        const res = await chart.update({ dataset: ds });
        const statusText =
          document.querySelector('#chart-a [data-role="status"]')?.textContent ?? "";
        return {
          ok: res.ok,
          statusText,
          log: [...(window as unknown as { __t11BatchLog: string[] }).__t11BatchLog],
        };
      },
      { ds: replacedDs as unknown, keepId: b2 },
    );
    expect(afterReplace.ok).toBe(true);
    expect(afterReplace.statusText.toLowerCase()).toContain("replaced");
    expect(afterReplace.log).toEqual(["sel:dataset-replaced:null", "status:update:rev-a"]);
  });

  test("keeps two charts independent across labels, occluded-block parity, unknown orientation, Escape/clear, and render-error announcements", async ({
    page,
  }) => {
    await page.goto(fixtureUrl);
    await page.waitForFunction(() =>
      Boolean((window as unknown as { __synvistaT10?: { ready?: boolean } }).__synvistaT10?.ready),
    );

    const occludedDs = makeOccludedDataset();
    const unknownDs = compactDatasets["eligible-zero-covariance"]!.unfiltered;
    const unknownBlockId = unknownDs.blocks[0]!.id;

    const setup = await page.evaluate(
      async ({ occ, unk }) => {
        const api = (
          window as unknown as {
            __synvistaT10: {
              createParallelChart: (
                c: HTMLElement,
                o: Record<string, unknown>,
              ) => Promise<{ ok: boolean; value?: Record<string, unknown> }>;
              createParallelChartInternal: (
                c: HTMLElement,
                o: Record<string, unknown>,
                h?: Record<string, unknown>,
              ) => Promise<{ ok: boolean; value?: Record<string, unknown> }>;
              prepareDataset: (d: unknown) => { ok: boolean; value?: unknown };
              layoutParallel: (
                p: unknown,
                o: Record<string, unknown>,
              ) => {
                ok: boolean;
                value?: {
                  ribbons: Array<{
                    bounds: { x: number; y: number; width: number; height: number };
                  }>;
                };
              };
              charts: Record<string, Record<string, unknown>>;
            };
          }
        ).__synvistaT10;

        const elA = document.getElementById("chart-a")!;
        const elB = document.getElementById("chart-b")!;

        const resA = await api.createParallelChart(elA, {
          dataset: occ,
          label: "Occluded Parity Instance",
          width: 560,
          height: 280,
          backend: "canvas",
        });
        const resB = await api.createParallelChartInternal(
          elB,
          {
            dataset: unk,
            label: "Unknown Error Instance",
            width: 560,
            height: 280,
            backend: "auto",
          },
          { failWebglInit: true, failCanvasInit: true },
        );
        if (!resA.ok || !resA.value || !resB.ok || !resB.value) {
          throw new Error("Failed to mount two charts");
        }
        api.charts["a"] = resA.value;
        api.charts["b"] = resB.value;

        const prep = api.prepareDataset(occ);
        const geom = api.layoutParallel(prep.value, { width: 560, height: 280 });
        const ribbon = geom.value!.ribbons[1]!;
        const canvas = elA.querySelector("canvas")!;
        const rect = canvas.getBoundingClientRect();

        return {
          clickX: rect.left + ((ribbon.bounds.x + ribbon.bounds.width * 0.5) / 560) * rect.width,
          clickY: rect.top + ((ribbon.bounds.y + ribbon.bounds.height * 0.5) / 280) * rect.height,
          labelForA: elA.querySelector("label")?.getAttribute("for"),
          selectIdA: elA.querySelector("select")?.id,
          labelForB: elB.querySelector("label")?.getAttribute("for"),
          selectIdB: elB.querySelector("select")?.id,
          clearAriaA: elA
            .querySelector('[data-role="clear-selection"]')
            ?.getAttribute("aria-label"),
          clearAriaB: elB
            .querySelector('[data-role="clear-selection"]')
            ?.getAttribute("aria-label"),
        };
      },
      { occ: occludedDs as unknown, unk: unknownDs as unknown },
    );

    // Unique control associations
    expect(setup.labelForA).toBe(setup.selectIdA);
    expect(setup.labelForB).toBe(setup.selectIdB);
    expect(setup.selectIdA).not.toBe(setup.selectIdB);
    expect(setup.clearAriaA).toContain("Occluded Parity Instance");
    expect(setup.clearAriaB).toContain("Unknown Error Instance");

    // Pointer click on Chart A selects last-drawn covering-top
    await page.mouse.click(setup.clickX, setup.clickY);
    await expect(page.locator('#chart-a [data-role="details"]')).toContainText("covering-top");
    await expect(page.locator('#chart-a [data-role="details"]')).toContainText(
      "Membership coverage: unavailable",
    );

    // Keyboard navigation in Chart A reaches occluded-bottom
    await page.locator("#chart-a select").focus();
    await page.keyboard.press("ArrowUp");
    await expect(page.locator("#chart-a select")).toHaveValue("occluded-bottom");
    await expect(page.locator('#chart-a [data-role="details"]')).toContainText("occluded-bottom");

    // Chart B is in render-error (announced in status), yet keyboard selection & unknown-orientation text work independently
    await expect(page.locator('#chart-b [data-role="status"]')).toContainText("state=render-error");
    await page.locator("#chart-b select").focus();
    await page.keyboard.press("ArrowDown");
    await expect(page.locator("#chart-b select")).toHaveValue(unknownBlockId);
    await expect(page.locator('#chart-b [data-role="details"]')).toContainText(
      "orientation unknown",
    );

    // Escape in Chart B clears ONLY Chart B; Chart A retains occluded-bottom
    await page.keyboard.press("Escape");
    await expect(page.locator("#chart-b select")).toHaveValue("");
    await expect(page.locator('#chart-b [data-role="status"]')).toContainText("Selection cleared");
    await expect(page.locator("#chart-a select")).toHaveValue("occluded-bottom");
  });
});
