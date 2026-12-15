/** @type {import('next').NextConfig} */
const nextConfig = {
  // Minimal standalone server bundle (.next/standalone) for release packaging.
  output: "standalone",
  // better-sqlite3 is a native module loaded at runtime; keep it external
  // so Next does not try to bundle it into the server chunks.
  serverExternalPackages: ["better-sqlite3"],
};

export default nextConfig;
