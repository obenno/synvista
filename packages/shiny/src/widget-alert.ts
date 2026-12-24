import type { ShinyDiagnostic } from "./types.js";

/** Display the first error even in standalone htmlwidgets. Keep the chart's
 * fixed size and its own renderer status intact. Never interpret data as HTML. */
export function createWidgetAlert(container: HTMLElement) {
  let slot: HTMLElement | null = null;
  function clear() {
    slot?.remove();
    slot = null;
  }
  function show(diagnostics: readonly ShinyDiagnostic[]) {
    const error = diagnostics.find((d) => d.severity === "error");
    if (!error) return;
    clear();
    const doc = container.ownerDocument;
    slot = doc.createElement("div");
    slot.style.position = "relative";
    slot.style.zIndex = "1";
    const panel = doc.createElement("div");
    panel.style.cssText =
      "position:absolute;inset:0 0 auto;padding:8px;background:white;color:#7f1d1d;border:2px solid currentColor;overflow-wrap:anywhere;max-height:8em;overflow:auto";
    const dismiss = doc.createElement("button");
    dismiss.type = "button";
    dismiss.textContent = "Dismiss";
    dismiss.style.cssText =
      "float:right;margin-left:8px;color:inherit;background:white;border:1px solid currentColor";
    dismiss.addEventListener("click", clear);
    panel.appendChild(dismiss);
    const alert = doc.createElement("div");
    alert.setAttribute("role", "alert");
    panel.appendChild(alert);
    slot.appendChild(panel);
    container.prepend(slot);
    const path = error.path.join(".");
    alert.textContent = `${path || error.code}: ${error.message}`;
  }
  return { show, clear };
}
