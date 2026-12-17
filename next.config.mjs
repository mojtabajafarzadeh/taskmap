import path from "node:path";

/** @type {import('next').NextConfig} */
const workerBuild = process.env.TASKMAP_RUNTIME === "worker";
const nextConfig = {
  // Minimal standalone server bundle (.next/standalone) for release packaging.
  output: workerBuild ? undefined : "standalone",
  // better-sqlite3 is a native module loaded at runtime; keep it external
  // only in Node builds so it never enters the Workers bundle.
  serverExternalPackages: workerBuild ? [] : ["better-sqlite3"],
  webpack(config, options = {}) {
    const { isServer, nextRuntime, webpack: webpackApi } = options;
    const nodeServerBuild =
      isServer &&
      !workerBuild &&
      nextRuntime !== "edge" &&
      config.name !== "client" &&
      config.name !== "edge-server";
    config.resolve = config.resolve || {};
    config.resolve.alias = {
      ...(config.resolve.alias || {}),
      ...(nodeServerBuild
        ? {}
        : { "@/db/node": path.resolve(process.cwd(), "src/db/node-stub.ts") }),
    };
    if (!nodeServerBuild && webpackApi?.NormalModuleReplacementPlugin) {
      const stub = path.resolve(process.cwd(), "src/db/node-stub.ts");
      config.plugins = config.plugins || [];
      config.plugins.push(
        new webpackApi.NormalModuleReplacementPlugin(/^@\/db\/node$/, stub),
        new webpackApi.NormalModuleReplacementPlugin(/[\\/]src[\\/]db[\\/]node(\.ts)?$/, stub),
      );
    }
    // Next's CSS minimizer is added as a function in optimization.minimizer
    // and pulls in cssnano-simple -> caniuse-lite at build time. Drop it so
    // builds do not depend on a complete caniuse-lite data install.
    if (config.optimization && Array.isArray(config.optimization.minimizer)) {
      config.optimization.minimizer = config.optimization.minimizer.filter((minimizer) => {
        const source = typeof minimizer === "function" ? minimizer.toString() : "";
        return !source.includes("CssMinimizerPlugin") && !source.includes("css-minimizer-plugin");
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
