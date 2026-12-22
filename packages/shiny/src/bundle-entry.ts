import {
  SYNVISTA_COLUMNAR_FORMAT,
  SYNVISTA_PROXY_MESSAGE_TYPE,
  createLinkRegistry,
  createSynvistaBridge,
  createSynvistaWidget,
  packSynvistaColumnar,
  prepareSynvistaPayload,
  unpackSynvistaPayload,
  type CreateWidgetOptions,
  type HtmlWidgetDefinition,
  type ShinyResult,
  type ShinyRuntimeLike,
  type SynvistaBridge,
  type SynvistaLinkDeclaration,
  type SynvistaWidgetController,
} from "./index.js";

const defaultBridge: SynvistaBridge = createSynvistaBridge();

// Auto-register "synvista:proxy" when running inside Shiny; safely no-op in standalone HTML/Quarto/R Markdown.
defaultBridge.attachShiny();

export const bridge: SynvistaBridge = defaultBridge;
export {
  SYNVISTA_COLUMNAR_FORMAT,
  SYNVISTA_PROXY_MESSAGE_TYPE,
  createLinkRegistry,
  createSynvistaBridge,
  createSynvistaWidget,
  packSynvistaColumnar,
  prepareSynvistaPayload,
  unpackSynvistaPayload,
};

export function createHtmlWidgetFactory(): HtmlWidgetDefinition {
  return defaultBridge.createHtmlWidgetFactory();
}

export function createWidget(
  container: HTMLElement,
  options?: CreateWidgetOptions,
): SynvistaWidgetController {
  return defaultBridge.createWidget(container, options);
}

export function getWidget(id: string): SynvistaWidgetController | null {
  return defaultBridge.getWidget(id);
}

export function handleProxyMessage(message: unknown): Promise<ShinyResult<unknown>> {
  return defaultBridge.handleProxyMessage(message);
}

export function registerLink(spec: SynvistaLinkDeclaration): ShinyResult<string> {
  return defaultBridge.registerLink(spec);
}

export function unregisterLink(linkId: string): boolean {
  return defaultBridge.unregisterLink(linkId);
}

export function attachShiny(shiny?: ShinyRuntimeLike | null): boolean {
  return defaultBridge.attachShiny(shiny);
}
