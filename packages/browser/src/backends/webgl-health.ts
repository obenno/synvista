/**
 * Pre-flight WebGL2 health probe executed before importing or initializing PixiJS.
 *
 * Some virtualized GPU drivers (observed on macOS Safari 27.2 over Apple Paravirtualized
 * Graphics) return a non-null `WebGL2RenderingContext` whose `isContextLost()` is already
 * `true` with `RENDERER`/`VERSION` returning `null`. Detecting that state before calling
 * `WebGLRenderer.init()` prevents WebContent stalls and allows immediate fallback to
 * native Canvas 2D.
 */
export interface WebGL2ProbeResult {
  readonly healthy: boolean;
  readonly reason: string | null;
}

export type WebGL2HealthProbe = (doc?: Document) => WebGL2ProbeResult;

export function probeWebGL2Health(doc?: Document): WebGL2ProbeResult {
  const targetDoc = doc ?? (typeof document !== "undefined" ? document : undefined);
  if (!targetDoc || typeof targetDoc.createElement !== "function") {
    return { healthy: false, reason: "Browser document unavailable for WebGL2 probe." };
  }

  const probe = targetDoc.createElement("canvas");
  probe.width = 1;
  probe.height = 1;

  let gl: WebGL2RenderingContext | null = null;
  try {
    gl = probe.getContext("webgl2") as WebGL2RenderingContext | null;
  } catch {
    probe.width = 0;
    probe.height = 0;
    return { healthy: false, reason: "WebGL2 context creation threw." };
  }

  if (!gl) {
    probe.width = 0;
    probe.height = 0;
    return { healthy: false, reason: "WebGL2 context unavailable." };
  }

  let lost = false;
  let rendererParam: unknown = null;
  let versionParam: unknown = null;

  try {
    lost = typeof gl.isContextLost === "function" && gl.isContextLost();
    if (!lost && typeof gl.getParameter === "function") {
      rendererParam = gl.getParameter(gl.RENDERER);
      versionParam = gl.getParameter(gl.VERSION);
    }
  } catch {
    lost = true;
  } finally {
    try {
      const loseExt =
        typeof gl.getExtension === "function" ? gl.getExtension("WEBGL_lose_context") : null;
      if (loseExt && typeof loseExt.loseContext === "function") {
        loseExt.loseContext();
      }
    } catch {
      // Ignore probe cleanup errors.
    }
    probe.width = 0;
    probe.height = 0;
  }

  if (lost) {
    return {
      healthy: false,
      reason: "WebGL2 context is already lost before initialization.",
    };
  }
  if (rendererParam == null && versionParam == null) {
    return {
      healthy: false,
      reason: "WebGL2 context returned no renderer or version metadata.",
    };
  }

  return { healthy: true, reason: null };
}
