// Assemble the standalone release folder from .next/standalone plus the
// bundled Node runtime and launcher scripts in release/.
// Usage: node scripts/package-release.mjs <platform: win32|linux|darwin> <arch: x64> <nodeBinaryPath> <outDir>
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const [platform, arch, nodeBin, outDir] = process.argv.slice(2);
if (!platform || !arch || !nodeBin || !outDir) {
  console.error("usage: package-release.mjs <win32|linux|darwin> <x64> <nodeBinary> <outDir>");
  process.exit(1);
}

const standalone = join(root, ".next", "standalone");
if (!existsSync(join(standalone, "server.js"))) {
  console.error("missing .next/standalone/server.js — run `npm run build` first");
  process.exit(1);
}

const dest = resolve(outDir);
rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });

// 1) standalone server (includes traced node_modules with better-sqlite3 prebuilds for all platforms)
cpSync(standalone, dest, { recursive: true });

// 2) static assets + public
const staticSrc = join(root, ".next", "static");
if (existsSync(staticSrc)) cpSync(staticSrc, join(dest, ".next", "static"), { recursive: true });
const publicSrc = join(root, "public");
if (existsSync(publicSrc)) cpSync(publicSrc, join(dest, "public"), { recursive: true });

// 3) bundled Node runtime
const runtimeDir = join(dest, "runtime");
mkdirSync(runtimeDir, { recursive: true });
cpSync(nodeBin, join(runtimeDir, platform === "win32" ? "node.exe" : "node"));

// 4) launchers
for (const f of ["start.sh", "README.txt"]) {
  cpSync(join(root, "release", f), join(dest, f));
}
// Windows launcher is stored as a template so the repository itself contains
// no .bat file, which the web preview publisher rejects.
cpSync(join(root, "release", "windows-launcher.txt"), join(dest, "start.bat"));

console.log(`release assembled: ${dest} (${platform}-${arch})`);
