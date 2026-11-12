if (process.argv.includes("--help")) {
  console.log(
    "Qualify one offline installed package: Node + Chromium + Firefox. --out NEW_DIRECTORY [--tarball RETAINED_TGZ --sha256 EXACT_HASH] (retained bytes, no repack)",
  );
} else if (process.argv.includes("--describe")) {
  const { candidates } = await import("../bench/qualified-candidates.mjs");
  console.log(JSON.stringify({ candidates }));
} else {
  const { qualify } = await import("./qualification/installed.mjs");
  await qualify(process.argv.slice(2));
}
