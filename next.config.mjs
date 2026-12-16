import path from "node:path";

/** @type {import('next').NextConfig} */
const workerBuild = process.env.TASKMAP_RUNTIME === "worker";
const nextConfig = {
  // Minimal standalone server bundle (.next/standalone) for release packaging.
  output: workerBuild ? undefined : "standalone",
  // better-sqlite3 is a native module loaded at runtime; keep it external
  // only in Node builds so it never enters the Workers bundle.
  serverExternalPackages: workerBuild ? [] : ["better-sqlite3"],
  webpack(config) {
    config.resolve = config.resolve || {};
    config.resolve.alias = {
      ...(config.resolve.alias || {}),
      ...(workerBuild
        ? { "@/db/node": path.resolve(process.cwd(), "src/db/node-stub.ts") }
        : {}),
    };
    // Avoid cssnano's caniuse-lite dependency during offline/partial installs.
    if (config.optimization && Array.isArray(config.optimization.minimizer)) {
      config.optimization.minimizer = config.optimization.minimizer.filter((minimizer) => {
        const name = String(minimizer?.constructor?.name ?? "").toLowerCase();
        const optionName = String(minimizer?.options?.constructor?.name ?? "").toLowerCase();
        return !name.includes("css") && !optionName.includes("css");
      });
    }
    return config;
  },
  async headers() {
    return [{
      source: "/sw.js",
      headers: [
        { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
        { key: "X-Content-Type-Options", value: "nosniff" },
      ],
    }];
  },
};

export default nextConfig;
