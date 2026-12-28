import { prepareDataset } from "@axonflux/synvista-core";
import { createParallelChart, type ParallelChart } from "@axonflux/synvista-browser";

const host = document.getElementById("chart")!;
const notice = document.getElementById("error")!;
const status = document.getElementById("result")!;
const retry = document.getElementById("retry")!;

let generation = 0;
let current: ParallelChart | undefined;
function closeExample() {
  ++generation;
  retry.onclick = null;
  current?.dispose();
  current = undefined;
  status.textContent = notice.textContent = "";
}

async function mount(run: number) {
  const input = await (await fetch("mixed-orientations.json")).json();
  if (run !== generation) return;
  const data = prepareDataset(input);
  if (!data.ok) throw Error(JSON.stringify(data.diagnostics));
  const created = await createParallelChart(host, {
    dataset: data.value,
    label: "Mixed comparison",
  });
  if (run !== generation) {
    if (created.ok) created.value.dispose();
    return;
  }
  if (!created.ok) throw Error(JSON.stringify(created.diagnostics));
  const chart = (current = created.value);
  chart.selectBlock("syn-block-reverse");
  async function paint(forwardFill: string) {
    const result = await chart.update({ options: { colors: { forwardFill } } });
    if (run !== generation) return;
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
  closeExample();
  const run = generation;
  mount(run).catch((error) => {
    if (run !== generation) return;
    closeExample();
    notice.textContent = error.message;
  });
}
window.addEventListener("pagehide", closeExample);
window.addEventListener("pageshow", (event) => {
  if (event.persisted) start();
});
start();
