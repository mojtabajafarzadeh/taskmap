import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const outDir = path.join(root, "public", "pwa-assets");
await mkdir(outDir, { recursive: true });

await copyFile(path.join(root, "favicon.png"), path.join(outDir, "favicon.png"));
await copyFile(path.join(root, "apple-touch-icon.png"), path.join(outDir, "apple-touch-icon.png"));
await copyFile(path.join(root, "favicon.png"), path.join(outDir, "512.png"));
