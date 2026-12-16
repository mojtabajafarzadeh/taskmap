import { spawnSync } from "node:child_process";

const command = process.argv[2] ?? "build";
const pkgs = ["--yes", "--package", "@opennextjs/cloudflare@1.21.0", "--package", "wrangler@4"];
const npx = process.platform === "win32" ? "npx.cmd" : "npx";

function run(bin, args, env = {}) {
  const result = spawnSync(bin, args, {
    stdio: "inherit",
    env: { ...process.env, ...env },
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

if (command === "types") {
  run(npx, [...pkgs, "wrangler", "types", "--env-interface", "CloudflareEnv", "cloudflare-env.d.ts"]);
} else if (command === "build" || command === "preview" || command === "deploy") {
  run(npx, [...pkgs, "opennextjs-cloudflare", "build"], { TASKMAP_RUNTIME: "worker" });
  if (command === "preview" || command === "deploy") {
    run(npx, [...pkgs, "opennextjs-cloudflare", command], { TASKMAP_RUNTIME: "worker" });
  }
} else {
  console.error("usage: node scripts/worker-cli.mjs <build|preview|deploy|types>");
  process.exit(1);
}
