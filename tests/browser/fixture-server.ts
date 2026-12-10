import type { AddressInfo } from "node:net";
import { createServer, type ViteDevServer } from "vite";

export interface FixtureServerHandle {
  readonly url: string;
  close(): Promise<void>;
}

export async function startT10FixtureServer(): Promise<FixtureServerHandle> {
  const viteServer: ViteDevServer = await createServer({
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
  if (!addr) {
    await viteServer.close();
    throw new Error("Failed to bind Vite test server.");
  }
  return {
    url: `http://127.0.0.1:${addr.port}/tests/browser/t10-fixture.html`,
    async close() {
      await viteServer.close();
    },
  };
}
