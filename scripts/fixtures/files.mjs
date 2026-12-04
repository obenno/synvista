import { lstat } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";

export async function inspectFixtureFile(root, path) {
  const suffix = relative(root, path);
  if (isAbsolute(suffix) || suffix === ".." || suffix.startsWith(`..${sep}`))
    throw Object.assign(new Error("Path escapes the fixture root."), { code: "unsafe-path" });
  let current = root;
  let info;
  for (const component of suffix.split(sep)) {
    current = join(current, component);
    info = await lstat(current, { bigint: true });
    if (info.isSymbolicLink())
      throw Object.assign(
        new Error(
          "Artifact or ancestor is a symlink; copy the actual file inside the fixture root.",
        ),
        { code: "unsafe-path" },
      );
  }
  if (!info?.isFile())
    throw Object.assign(new Error("Artifact must be a regular file, not a directory or device."), {
      code: "not-file",
    });
  return `${info.dev}:${info.ino}`;
}
