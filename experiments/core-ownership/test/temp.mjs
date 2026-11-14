import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
// Caller owns only the returned directory, never the configured parent.
export const testDirectory = (prefix) => mkdtemp(join(tmpdir(), prefix));
