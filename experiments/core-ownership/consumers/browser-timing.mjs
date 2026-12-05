// Worker monotonic clock; sequence disambiguates equal clock readings.
export function browserTimer(emit) {
  const start = performance.now(),
    phases = [],
    rejectedPhases = [];
  let active = null,
    sequence = 0,
    finished = false;
  const event = (e) =>
    emit({ ...e, sequence: sequence++, atSeconds: (performance.now() - start) / 1000 });
  event({ type: "worker-start" });
  return {
    detail(e) {
      if (!active) throw new Error("Browser file stage outside API phase");
      event({
        ...e,
        type: `file-${e.type}`,
        parentPhase: active.name,
        scope: "nested nonexclusive detail; never added to API totals",
      });
    },
    async phase(name, category, operation) {
      if (
        active ||
        finished ||
        phases.some((p) => p.name === name) ||
        !["processing", "oracle", "overhead"].includes(category)
      )
        throw new Error("Invalid browser phase");
      active = { name, category, startSeconds: (performance.now() - start) / 1000 };
      event({ type: "phase-start", ...active });
      try {
        const value = await operation(),
          endSeconds = (performance.now() - start) / 1000;
        phases.push({ ...active, endSeconds, wallSeconds: endSeconds - active.startSeconds });
        event({ type: "phase-complete", name });
        active = null;
        return value;
      } catch (e) {
        const endSeconds = (performance.now() - start) / 1000;
        rejectedPhases.push({
          ...active,
          endSeconds,
          wallSeconds: endSeconds - active.startSeconds,
          state: "rejected",
        });
        event({ type: "phase-error", name });
        active = null;
        throw e;
      }
    },
    finish() {
      if (active || finished) throw new Error("Unfinished browser phase");
      finished = true;
      const workerBodyWallSeconds = (performance.now() - start) / 1000;
      event({ type: "worker-complete" });
      const categoryWallSeconds = Object.fromEntries(
        ["processing", "oracle", "overhead"].map((c) => [
          c,
          phases.filter((p) => p.category === c).reduce((n, p) => n + p.wallSeconds, 0),
        ]),
      );
      return {
        phases,
        rejectedPhases,
        categoryWallSeconds,
        workerBodyWallSeconds,
        totalProcessingSeconds: categoryWallSeconds.processing,
        eventCount: sequence,
      };
    },
  };
}
