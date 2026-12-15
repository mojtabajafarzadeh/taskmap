/** @type {import('next').NextConfig} */
const nextConfig = {
  // Minimal standalone server bundle (.next/standalone) for release packaging.
  output: "standalone",
  // better-sqlite3 is a native module loaded at runtime; keep it external
  // so Next does not try to bundle it into the server chunks.
  serverExternalPackages: ["better-sqlite3"],
  outputFileTracingIncludes: {
    "/pwa-assets/*": ["./favicon.png", "./apple-touch-icon.png"],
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
