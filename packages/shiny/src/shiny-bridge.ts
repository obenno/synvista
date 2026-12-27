import {
  createLinkRegistry,
  type LinkRegistryEntryInfo,
  type LinkRegistryStatus,
  type SynvistaLinkRegistry,
} from "./linking-registry.js";
import {
  SYNVISTA_PROXY_MESSAGE_TYPE,
  makeShinyDiagnostic,
  shinyFail,
  type AnySynvistaChartStatus,
  type ShinyDiagnostic,
  type ShinyResult,
  type ShinyRuntimeLike,
  type SynvistaLinkDeclaration,
  type SynvistaProxyMessage,
  type SynvistaWidgetPayload,
} from "./types.js";
import {
  createSynvistaWidget,
  type SynvistaChartFactories,
  type SynvistaWidgetController,
} from "./widget.js";

export interface SynvistaBridgeOptions {
  /**
   * Explicit Shiny runtime (`null` forces standalone non-Shiny mode; `undefined`
   * probes `globalThis.window?.Shiny` lazily when methods execute).
   */
  readonly shiny?: ShinyRuntimeLike | null;
  /** Optional chart/download factory overrides (primarily for testing). */
  readonly factories?: Partial<SynvistaChartFactories>;
  /** Optional diagnostic callback for cross-view linking errors/warnings. */
  readonly onLinkDiagnostic?: (diagnostic: ShinyDiagnostic, linkId: string) => void;
}

export interface CreateWidgetOptions {
  readonly id?: string;
  readonly width?: number;
  readonly height?: number;
}

export interface HtmlWidgetInstance {
  readonly id: string;
  renderValue(payload: SynvistaWidgetPayload): Promise<ShinyResult<AnySynvistaChartStatus>>;
  resize(width: number, height: number): Promise<ShinyResult<AnySynvistaChartStatus | null>>;
  dispose(): void;
}

export interface HtmlWidgetDefinition {
  readonly name: "synvista";
  readonly type: "output";
  factory(el: HTMLElement, width: number, height: number): HtmlWidgetInstance;
}

export interface SynvistaBridge {
  createWidget(container: HTMLElement, options?: CreateWidgetOptions): SynvistaWidgetController;
  createHtmlWidgetFactory(): HtmlWidgetDefinition;
  getWidget(id: string): SynvistaWidgetController | null;
  listWidgetIds(): readonly string[];
  handleProxyMessage(message: unknown): Promise<ShinyResult<unknown>>;
  registerLink(spec: SynvistaLinkDeclaration): ShinyResult<string>;
  unregisterLink(linkId: string): boolean;
  getLinkStatus(linkId: string): LinkRegistryStatus | null;
  listLinks(): readonly LinkRegistryEntryInfo[];
  attachShiny(shiny?: ShinyRuntimeLike | null): boolean;
  readonly linkRegistry: SynvistaLinkRegistry;
  dispose(): void;
}

function getGlobalWindowShiny(): ShinyRuntimeLike | null {
  const g = globalThis as { readonly window?: { readonly Shiny?: ShinyRuntimeLike } };
  return g.window?.Shiny ?? null;
}

interface JQueryCollectionLike {
  on?: (event: string, handler: () => void) => unknown;
  off?: (event: string, handler: () => void) => unknown;
}

type JQueryFnLike = (target: HTMLElement) => JQueryCollectionLike | null | undefined;

function resolveGlobalJQuery(): JQueryFnLike | null {
  const g = globalThis as {
    readonly jQuery?: unknown;
    readonly $?: unknown;
    readonly window?: { readonly jQuery?: unknown; readonly $?: unknown };
  };
  const candidate = g.jQuery ?? g.window?.jQuery ?? g.$ ?? g.window?.$;
  return typeof candidate === "function" ? (candidate as JQueryFnLike) : null;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isPositiveFinite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

let autoWidgetCounter = 0;

export function createSynvistaBridge(options: SynvistaBridgeOptions = {}): SynvistaBridge {
  const explicitShiny = "shiny" in options;
  let boundShiny: ShinyRuntimeLike | null = explicitShiny ? (options.shiny ?? null) : null;
  const attachedRuntimes = new WeakSet<object>();
  const widgets = new Map<string, SynvistaWidgetController>();

  const linkRegistry = createLinkRegistry(
    options.onLinkDiagnostic ? { onDiagnostic: options.onLinkDiagnostic } : {},
  );

  const resolveShiny = (): ShinyRuntimeLike | null => {
    if (explicitShiny) return boundShiny;
    return boundShiny ?? getGlobalWindowShiny();
  };

  const handleProxyMessage = async (message: unknown): Promise<ShinyResult<unknown>> => {
    if (!isPlainRecord(message)) {
      return shinyFail([
        makeShinyDiagnostic(
          "invalid-proxy-message",
          "error",
          [],
          "Proxy message must be an object with non-empty string id and action.",
        ),
      ]);
    }
    if (typeof message.id !== "string" || message.id.trim().length === 0) {
      return shinyFail([
        makeShinyDiagnostic(
          "invalid-proxy-message",
          "error",
          ["id"],
          'Proxy message requires a non-empty string "id".',
        ),
      ]);
    }
    if (typeof message.action !== "string" || message.action.trim().length === 0) {
      return shinyFail([
        makeShinyDiagnostic(
          "invalid-proxy-message",
          "error",
          ["action"],
          'Proxy message requires a non-empty string "action".',
        ),
      ]);
    }

    const widget = widgets.get(message.id);
    if (!widget) {
      return shinyFail([
        makeShinyDiagnostic(
          "unknown-widget",
          "error",
          ["id"],
          `No mounted SynVista widget registered with id "${message.id}".`,
        ),
      ]);
    }
    return widget.handleProxy(message as unknown as SynvistaProxyMessage);
  };

  const attachShiny = (shiny?: ShinyRuntimeLike | null): boolean => {
    const target = shiny !== undefined ? shiny : resolveShiny();
    if (!target || typeof target.addCustomMessageHandler !== "function") {
      return false;
    }
    if (attachedRuntimes.has(target)) {
      return true;
    }
    boundShiny = target;
    target.addCustomMessageHandler(SYNVISTA_PROXY_MESSAGE_TYPE, (msg: unknown) => {
      void handleProxyMessage(msg);
    });
    attachedRuntimes.add(target);
    return true;
  };

  // Auto-attach immediately when an explicit Shiny runtime was provided.
  if (explicitShiny && boundShiny !== null) {
    attachShiny(boundShiny);
  }

  const createWidgetInternal = (
    container: HTMLElement,
    widgetOpts: CreateWidgetOptions = {},
    extraOnDispose?: () => void,
  ): SynvistaWidgetController => {
    // Lazily attach global window.Shiny if present and not in explicit standalone mode.
    if (!explicitShiny) {
      attachShiny();
    }

    const id =
      widgetOpts.id && widgetOpts.id.trim().length > 0
        ? widgetOpts.id.trim()
        : container && typeof container.id === "string" && container.id.trim().length > 0
          ? container.id.trim()
          : `synvista-widget-${++autoWidgetCounter}`;

    const existing = widgets.get(id);
    if (existing) {
      existing.dispose();
    }

    const controller = createSynvistaWidget(container, {
      id,
      ...(widgetOpts.width !== undefined ? { width: widgetOpts.width } : {}),
      ...(widgetOpts.height !== undefined ? { height: widgetOpts.height } : {}),
      getShiny: resolveShiny,
      ...(options.factories !== undefined ? { factories: options.factories } : {}),
      linkRegistry,
      onDispose(disposedId) {
        if (widgets.get(disposedId) === controller) {
          widgets.delete(disposedId);
        }
        extraOnDispose?.();
      },
    });

    widgets.set(id, controller);
    return controller;
  };

  const createWidget = (
    container: HTMLElement,
    widgetOpts: CreateWidgetOptions = {},
  ): SynvistaWidgetController => createWidgetInternal(container, widgetOpts);

  const createHtmlWidgetFactory = (): HtmlWidgetDefinition => ({
    name: "synvista",
    type: "output",
    factory(el: HTMLElement, width: number, height: number): HtmlWidgetInstance {
      if (!explicitShiny) {
        attachShiny();
      }

      const originalInlineHeight =
        el && el.style && typeof el.style.height === "string" ? el.style.height : "";
      const hasFixedInlineHeight =
        originalInlineHeight.length > 0 && originalInlineHeight !== "auto";
      let knownBoxHeight = isPositiveFinite(height);
      let mounted = false;
      let autoHeightApplied = false;

      const applyAutoHeight = (): void => {
        if (!hasFixedInlineHeight || autoHeightApplied || !el?.style) return;
        el.style.height = "auto";
        autoHeightApplied = true;
      };

      const restoreInlineHeight = (): void => {
        if (!autoHeightApplied || !el?.style) return;
        el.style.height = originalInlineHeight;
        autoHeightApplied = false;
      };

      let unboundListener: (() => void) | null = null;
      let detachJQueryUnbound: (() => void) | null = null;
      const detachUnboundListener = (): void => {
        const listener = unboundListener;
        unboundListener = null;
        if (listener && el && typeof el.removeEventListener === "function") {
          el.removeEventListener("shiny:unbound", listener);
        }
        const detachJq = detachJQueryUnbound;
        detachJQueryUnbound = null;
        if (detachJq) {
          try {
            detachJq();
          } catch {
            // Ignore jQuery listener detach errors during teardown.
          }
        }
      };

      const cleanup = (): void => {
        detachUnboundListener();
        restoreInlineHeight();
      };

      const controller = createWidgetInternal(el, { width, height }, cleanup);

      const dispose = (): void => {
        cleanup();
        controller.dispose();
      };

      if (el) {
        const handler = (): void => {
          dispose();
        };
        let attachedNative = false;
        if (typeof el.addEventListener === "function") {
          el.addEventListener("shiny:unbound", handler);
          attachedNative = true;
        }
        const jq = resolveGlobalJQuery();
        if (jq) {
          try {
            const wrapped = jq(el);
            if (wrapped && typeof wrapped.on === "function" && typeof wrapped.off === "function") {
              wrapped.on("shiny:unbound", handler);
              detachJQueryUnbound = () => {
                wrapped.off?.("shiny:unbound", handler);
              };
            }
          } catch {
            // Ignore non-jQuery global $ functions.
          }
        }
        if (attachedNative) {
          unboundListener = handler;
        }
      }

      return {
        id: controller.id,
        async renderValue(payload: SynvistaWidgetPayload) {
          if (!explicitShiny) {
            attachShiny();
          }
          const result = await controller.renderValue(payload);
          if (result.ok && !controller.disposed) {
            mounted = true;
            if (knownBoxHeight) {
              applyAutoHeight();
            }
          }
          return result;
        },
        async resize(nextWidth: number, nextHeight: number) {
          if (autoHeightApplied) {
            return controller.resize(nextWidth);
          }
          if (isPositiveFinite(nextHeight)) {
            knownBoxHeight = true;
          }
          const result = await controller.resize(nextWidth, nextHeight);
          if (mounted && knownBoxHeight && !controller.disposed) {
            applyAutoHeight();
          }
          return result;
        },
        dispose,
      };
    },
  });

  return {
    createWidget,
    createHtmlWidgetFactory,
    getWidget(id: string): SynvistaWidgetController | null {
      return widgets.get(id) ?? null;
    },
    listWidgetIds(): readonly string[] {
      return [...widgets.keys()];
    },
    handleProxyMessage,
    registerLink(spec: SynvistaLinkDeclaration): ShinyResult<string> {
      return linkRegistry.registerLink(spec, null);
    },
    unregisterLink(linkId: string): boolean {
      return linkRegistry.unregisterLink(linkId);
    },
    getLinkStatus(linkId: string): LinkRegistryStatus | null {
      return linkRegistry.getLinkStatus(linkId);
    },
    listLinks(): readonly LinkRegistryEntryInfo[] {
      return linkRegistry.listLinks();
    },
    attachShiny,
    linkRegistry,
    dispose(): void {
      for (const widget of [...widgets.values()]) {
        widget.dispose();
      }
      widgets.clear();
      linkRegistry.dispose();
    },
  };
}
