import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const SOFTWARE_RENDERER_PATTERNS = [
  /swiftshader/i,
  /llvmpipe/i,
  /softpipe/i,
  /\bsoftware\b/i,
  /microsoft basic render/i,
  /mesa offscreen/i,
  /subzero/i,
];

export function sha256Buffer(data) {
  return crypto.createHash("sha256").update(data).digest("hex");
}

export async function sha256File(filePath) {
  const bytes = await readFile(filePath);
  return sha256Buffer(bytes);
}

export function isSoftwareRenderer(renderer) {
  if (!renderer || typeof renderer !== "string") {
    return false;
  }
  return SOFTWARE_RENDERER_PATTERNS.some((re) => re.test(renderer));
}

export function evaluateHardwareAcceleration({
  displayEnv,
  browserChannel,
  activeBackendByCandidate,
}) {
  const blockedReasons = [];
  const hasDisplay = Boolean(displayEnv?.display || displayEnv?.waylandDisplay);
  if (!hasDisplay) {
    blockedReasons.push("no-desktop-display-session:DISPLAY-and-WAYLAND_DISPLAY-empty");
  }

  if (browserChannel === "playwright-functional") {
    blockedReasons.push("playwright-functional-channel-not-native-baseline");
  }

  const backends = activeBackendByCandidate ?? {};
  const webglProbe = backends["pixi-webgl"] ?? backends["pixi-webgl-corrective"] ?? null;
  if (!webglProbe) {
    blockedReasons.push("missing-webgl-capability-probe");
  } else {
    if (!webglProbe.supported || !webglProbe.webglRenderer) {
      blockedReasons.push("webgl-context-null-or-unsupported");
    } else if (isSoftwareRenderer(webglProbe.webglRenderer)) {
      blockedReasons.push(`software-webgl-renderer:${webglProbe.webglRenderer}`);
    } else if (webglProbe.hardwareAccelerated !== true) {
      blockedReasons.push("hardware-acceleration-flag-not-verified");
    }
  }

  return {
    hardwareAccelerationVerified: blockedReasons.length === 0,
    blockedReasons,
  };
}

function safeExec(command, args, options = {}) {
  try {
    return execFileSync(command, args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 5000,
      ...options,
    }).trim();
  } catch {
    return null;
  }
}

export function parseGdctlShow(output) {
  if (!output || typeof output !== "string") {
    return {
      resolution: "unavailable",
      refreshHz: null,
      virtualMonitor: false,
      monitorId: null,
      vendor: null,
      product: null,
    };
  }

  const monitorMatch = /Monitor\s+([^\s(]+)(?:\s+\(([^)]+)\))?/i.exec(output);
  const monitorId = monitorMatch?.[1]?.trim() ?? null;
  const vendorMatch = /Vendor:\s*(.+)/i.exec(output);
  const vendor = vendorMatch?.[1]?.trim() ?? monitorMatch?.[2]?.trim() ?? null;
  const productMatch = /Product:\s*(.+)/i.exec(output);
  const product = productMatch?.[1]?.trim() ?? null;

  // Extract resolution@refresh from Current mode section first, falling back to any WxH@Hz line
  const currentModeBlock = /Current mode[\s\S]*?(\d+x\d+)@(\d+(?:\.\d+)?)/i.exec(output);
  const modeMatch = currentModeBlock ?? /(\d+x\d+)@(\d+(?:\.\d+)?)/.exec(output);
  if (!modeMatch) {
    return {
      resolution: "unavailable",
      refreshHz: null,
      virtualMonitor: false,
      monitorId,
      vendor,
      product,
    };
  }

  const modeRes = modeMatch[1];
  const parsedHz = Number.parseFloat(modeMatch[2]);
  const refreshHz = Number.isFinite(parsedHz) ? parsedHz : null;
  const virtualMonitor = Boolean(
    (product && /MetaVirtualMonitor|Virtual/i.test(product)) ||
    (vendor && /MetaVendor/i.test(vendor)) ||
    (monitorId && /^Meta-\d+$/i.test(monitorId)),
  );
  const resolution = virtualMonitor
    ? `${modeRes} (Mutter virtual-monitor${monitorId ? ` ${monitorId}` : ""})`
    : modeRes;

  return {
    resolution,
    refreshHz,
    virtualMonitor,
    monitorId,
    vendor,
    product,
  };
}

function parseXrandr(output) {
  if (!output) return { resolution: "unavailable", refreshHz: null };
  // Look for active mode marked with '*' (e.g. "   1920x1080     60.00*+")
  const modeMatch = /^\s*(\d+x\d+)\s+(\d+(?:\.\d+)?)\*/m.exec(output);
  if (modeMatch) {
    return {
      resolution: modeMatch[1],
      refreshHz: Number.parseFloat(modeMatch[2]),
    };
  }
  const currentMatch = /current\s+(\d+)\s*x\s*(\d+)/i.exec(output);
  if (currentMatch) {
    return {
      resolution: `${currentMatch[1]}x${currentMatch[2]}`,
      refreshHz: null,
    };
  }
  return { resolution: "unavailable", refreshHz: null };
}

export async function collectHostHardwareInfo(displayEnvOverride = null) {
  let osPretty = `${os.platform()} ${os.release()}`;
  try {
    const osReleaseText = await readFile("/etc/os-release", "utf8");
    const m = /^PRETTY_NAME="?(.*?)"?$/m.exec(osReleaseText);
    if (m?.[1]) osPretty = m[1];
  } catch {
    // non-Linux fallback
  }

  const kernelVersion = safeExec("uname", ["-r"]) ?? os.release();
  const cpuList = os.cpus();
  const cpuModel = cpuList[0]?.model ?? "unknown";
  const cpuCores =
    typeof os.availableParallelism === "function" ? os.availableParallelism() : cpuList.length;
  const totalMemoryBytes = os.totalmem();

  const lspciOut = safeExec("lspci", ["-nn"]) ?? "";
  const gpuLines = lspciOut
    .split("\n")
    .filter((line) => /VGA|3D controller|Display controller/i.test(line));
  const gpuDevice = gpuLines.length > 0 ? gpuLines.join(" ; ") : "unavailable";

  const mesaPkg = safeExec("dpkg-query", ["-W", "-f=${Version}", "libgl1-mesa-dri"]);
  const eglInfo = safeExec("eglinfo", ["-B"]);
  let eglSummary = null;
  if (eglInfo) {
    const rendererMatch = /OpenGL(?: ES)? renderer string:\s*(.+)/i.exec(eglInfo);
    const versionMatch = /OpenGL(?: ES)? version string:\s*(.+)/i.exec(eglInfo);
    if (rendererMatch || versionMatch) {
      eglSummary = [rendererMatch?.[1]?.trim(), versionMatch?.[1]?.trim()]
        .filter(Boolean)
        .join(" | ");
    }
  }
  const gpuDriver =
    [mesaPkg ? `mesa ${mesaPkg}` : null, eglSummary].filter(Boolean).join(" ; ") || "unavailable";

  const displayEnv = displayEnvOverride ?? {
    display: process.env.DISPLAY ?? "",
    waylandDisplay: process.env.WAYLAND_DISPLAY ?? "",
    xdgSessionType: process.env.XDG_SESSION_TYPE ?? "",
  };

  let displayResolution = "none (headless/tty)";
  let displayRefreshHz = null;
  let virtualMonitor = false;
  if (displayEnv.display || displayEnv.waylandDisplay) {
    let parsed = null;
    if (displayEnv.display) {
      const xrandrOut = safeExec("xrandr", ["--query"]);
      const xr = parseXrandr(xrandrOut);
      if (xr.resolution !== "unavailable") {
        parsed = { ...xr, virtualMonitor: false };
      }
    }
    if (!parsed && displayEnv.waylandDisplay) {
      const gdctlOut = safeExec("gdctl", ["show"]);
      const gd = parseGdctlShow(gdctlOut);
      if (gd.resolution !== "unavailable") {
        parsed = gd;
      }
    }
    displayResolution = parsed?.resolution ?? "unavailable";
    displayRefreshHz = parsed?.refreshHz ?? null;
    virtualMonitor = Boolean(parsed?.virtualMonitor);
  }

  const powerMode = safeExec("powerprofilesctl", ["get"]) ?? "unavailable";

  // Read AC power status & thermal readings from Linux sysfs when available
  let acPowerStatus = "unavailable";
  try {
    const supplies = await readdir("/sys/class/power_supply");
    const onlineStates = [];
    for (const sup of supplies) {
      const typeStr = (
        await readFile(`/sys/class/power_supply/${sup}/type`, "utf8").catch(() => "")
      ).trim();
      if (/mains|ac/i.test(typeStr) || /^AC/i.test(sup)) {
        const online = (
          await readFile(`/sys/class/power_supply/${sup}/online`, "utf8").catch(() => "")
        ).trim();
        if (online === "1") onlineStates.push(`${sup}:AC-online`);
        else if (online === "0") onlineStates.push(`${sup}:AC-offline`);
      } else if (/battery/i.test(typeStr)) {
        const st = (
          await readFile(`/sys/class/power_supply/${sup}/status`, "utf8").catch(() => "")
        ).trim();
        if (st) onlineStates.push(`${sup}:${st}`);
      }
    }
    if (onlineStates.length > 0) acPowerStatus = onlineStates.join(", ");
  } catch {
    // non-Linux or no sysfs power_supply
  }

  const thermalReadingsC = {};
  try {
    const zones = await readdir("/sys/class/thermal");
    for (const z of zones) {
      if (!z.startsWith("thermal_zone")) continue;
      const zType = (await readFile(`/sys/class/thermal/${z}/type`, "utf8").catch(() => z)).trim();
      const tempRaw = (
        await readFile(`/sys/class/thermal/${z}/temp`, "utf8").catch(() => "")
      ).trim();
      const milliC = Number.parseInt(tempRaw, 10);
      if (Number.isFinite(milliC) && milliC > -50000 && milliC < 200000) {
        thermalReadingsC[`${z}:${zType}`] = Number((milliC / 1000).toFixed(1));
      }
    }
  } catch {
    // non-Linux or no sysfs thermal
  }

  return {
    osPlatform: os.platform(),
    osRelease: osPretty,
    kernelVersion,
    cpuModel,
    cpuCores,
    totalMemoryBytes,
    gpuDevice,
    gpuDriver,
    displayEnv,
    displayResolution,
    displayRefreshHz,
    virtualMonitor,
    powerMode,
    acPowerStatus,
    thermalReadingsC,
  };
}

export async function collectRepoProvenance(repoRoot, benchmarkDir) {
  const head = safeExec("git", ["rev-parse", "HEAD"], { cwd: repoRoot }) ?? "unknown";
  const porcelain = safeExec("git", ["status", "--porcelain"], { cwd: repoRoot });
  const gitDirty = porcelain !== null && porcelain.length > 0;
  const gitCommit = gitDirty ? `${head}-dirty` : head;

  const rootLockPath = path.join(repoRoot, "package-lock.json");
  const benchLockPath = path.join(benchmarkDir, "package-lock.json");
  const rootLockSha = await sha256File(rootLockPath).catch(() => "missing");
  const benchLockSha = await sha256File(benchLockPath).catch(() => "missing");
  const lockfileSha256 = sha256Buffer(`${rootLockSha}:${benchLockSha}`);

  const workloadsPath = path.join(benchmarkDir, "src", "workloads.ts");
  const workloadCatalogSha256 = await sha256File(workloadsPath).catch(() => "missing");

  // Extract named scenario IDs from SCENARIO_CATALOG
  let scenarioCatalogIds = [];
  try {
    const srcText = await readFile(workloadsPath, "utf8");
    const catMatch = /SCENARIO_CATALOG[\s\S]*?\n\]\)?;/m.exec(srcText);
    if (catMatch) {
      const idMatches = [...catMatch[0].matchAll(/\bid:\s*"([^"]+)"/g)].map((m) => m[1]);
      scenarioCatalogIds = [...new Set(idMatches)];
    }
  } catch {
    scenarioCatalogIds = [];
  }

  // S2 reference input SHA-256 hashes
  const compactRefPath = path.join(repoRoot, "fixtures", "canonical", "compact", "datasets.json");
  const fullRefManifestPath = path.join(repoRoot, "fixtures", "reference", "full", "manifest.json");
  const referenceInputHashes = {
    compactDatasetsSha256: await sha256File(compactRefPath).catch(() => "missing"),
    fullReferenceManifestSha256: await sha256File(fullRefManifestPath).catch(() => "missing"),
  };

  const corePrepareDist = path.join(repoRoot, "packages", "core", "dist", "prepare.js");
  const corePrepareSrc = path.join(repoRoot, "packages", "core", "src", "prepare.ts");
  const corePrepareSha256 = await sha256File(corePrepareDist).catch(() =>
    sha256File(corePrepareSrc).catch(() => "missing"),
  );

  const readPkgVersion = async (pkgJsonPath) => {
    try {
      const parsed = JSON.parse(await readFile(pkgJsonPath, "utf8"));
      return typeof parsed.version === "string" && parsed.version.length > 0
        ? parsed.version
        : null;
    } catch {
      return null;
    }
  };

  const benchPkg = JSON.parse(await readFile(path.join(benchmarkDir, "package.json"), "utf8"));
  const synvistaCore =
    (await readPkgVersion(path.join(repoRoot, "packages", "core", "package.json"))) ?? "unknown";
  const zrender =
    (await readPkgVersion(path.join(benchmarkDir, "node_modules", "zrender", "package.json"))) ??
    String(benchPkg.dependencies?.zrender ?? "unknown");
  const pixiJs =
    (await readPkgVersion(path.join(benchmarkDir, "node_modules", "pixi.js", "package.json"))) ??
    String(benchPkg.dependencies?.["pixi.js"] ?? "unknown");

  return {
    gitCommit,
    gitHeadSha: head,
    gitDirty,
    lockfileSha256,
    lockfiles: {
      rootPackageLockSha256: rootLockSha,
      benchmarkPackageLockSha256: benchLockSha,
    },
    workloadCatalogSha256,
    scenarioCatalogIds,
    referenceInputHashes,
    corePrepareSha256,
    nodeVersion: process.version,
    libraryVersions: {
      synvistaCore,
      zrender,
      pixiJs,
    },
  };
}

export async function buildEnvironmentManifest({
  repoRoot,
  benchmarkDir,
  dpr = 2,
  browserInfo,
  activeBackendByCandidate,
  frozenProvenance = null,
  protocol = {
    warmupRuns: 5,
    firstDisplayScoredRuns: 30,
    interactionRuns: 5,
    hoverTransitionsPerRun: 200,
    selectionsPerModalityPerRun: 100,
    lifecycleCycles: 100,
    nearestRankP95: true,
  },
  extraBlockedReasons = [],
  displayEnvOverride = null,
}) {
  const [host, provenance] = await Promise.all([
    collectHostHardwareInfo(displayEnvOverride),
    frozenProvenance
      ? Promise.resolve(frozenProvenance)
      : collectRepoProvenance(repoRoot, benchmarkDir),
  ]);

  const hwEval = evaluateHardwareAcceleration({
    displayEnv: host.displayEnv,
    browserChannel: browserInfo.browserChannel,
    activeBackendByCandidate,
  });

  const blockedReasons = [...new Set([...hwEval.blockedReasons, ...extraBlockedReasons])];
  const hardwareAccelerationVerified =
    hwEval.hardwareAccelerationVerified && extraBlockedReasons.length === 0;

  return {
    manifestVersion: "synvista-s4-env/1",
    createdAtUtc: new Date().toISOString(),
    gitCommit: provenance.gitCommit,
    gitDirty: provenance.gitDirty,
    lockfileSha256: provenance.lockfileSha256,
    lockfiles: provenance.lockfiles,
    workloadCatalogSha256: provenance.workloadCatalogSha256,
    scenarioCatalogIds: provenance.scenarioCatalogIds ?? [],
    referenceInputHashes: provenance.referenceInputHashes ?? {},
    corePrepareSha256: provenance.corePrepareSha256,
    nodeVersion: provenance.nodeVersion,
    osPlatform: host.osPlatform,
    osRelease: host.osRelease,
    kernelVersion: host.kernelVersion,
    cpuModel: host.cpuModel,
    cpuCores: host.cpuCores,
    totalMemoryBytes: host.totalMemoryBytes,
    gpuDevice: host.gpuDevice,
    gpuDriver: host.gpuDriver,
    displayEnv: host.displayEnv,
    displayResolution: host.displayResolution,
    displayRefreshHz: host.displayRefreshHz,
    virtualMonitor: Boolean(host.virtualMonitor),
    dpr,
    powerMode: host.powerMode,
    acPowerStatus: host.acPowerStatus,
    thermalReadingsC: host.thermalReadingsC,
    browserName: browserInfo.browserName,
    browserVersion: browserInfo.browserVersion,
    browserChannel: browserInfo.browserChannel,
    browserBinaryPath: browserInfo.browserBinaryPath,
    ...(browserInfo.firefoxBuildId ? { firefoxBuildId: browserInfo.firefoxBuildId } : {}),
    ...(browserInfo.snapRev ? { snapRev: browserInfo.snapRev } : {}),
    ...(browserInfo.actualInnerViewport
      ? { actualInnerViewport: browserInfo.actualInnerViewport }
      : {}),
    launchArgs: [...(browserInfo.launchArgs ?? [])],
    hardwareAccelerationVerified,
    activeBackendByCandidate,
    libraryVersions: provenance.libraryVersions,
    protocol,
    blockedReasons,
  };
}
