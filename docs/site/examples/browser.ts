import { prepareDataset } from "@synvista/core";
import { createParallelChart } from "@synvista/browser";

const host = document.getElementById("chart")!;
const notice = document.getElementById("error")!;
const status = document.getElementById("result")!;
const retry = document.getElementById("retry")!;

async function mount() {
  const data = prepareDataset(await (await fetch("comparison.json")).json());
  if (!data.ok) throw Error(JSON.stringify(data.diagnostics));
  const created = await createParallelChart(host, {
    dataset: data.value,
    label: "Mixed comparison",
  });
  if (!created.ok) throw Error(JSON.stringify(created.diagnostics));
  const chart = created.value;
  window.addEventListener("pagehide", () => chart.dispose(), { once: true });
  chart.selectBlock("syn-block-reverse");
  async function paint(forwardFill: string) {
    const result = await chart.update({ options: { colors: { forwardFill } } });
    notice.textContent = result.ok
      ? ""
      : result.diagnostics.map((d) => `${d.path.join(".")}: ${d.message}`).join("; ");
    const action = result.ok ? `Applied ${forwardFill}` : "Retained";
    status.textContent = `${action} · ${chart.getSelection()?.blockId ?? "none"}`;
  }
  retry.onclick = () => paint("#2962aa");
  await paint("red"); // deliberate error
}
function start() {
  mount().catch((error) => {
    notice.textContent = error.message;
  });
}
window.addEventListener("pageshow", (event) => {
  if (event.persisted) start();
});
start();
