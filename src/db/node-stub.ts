/** در build مربوط به Workers، alias مسیر @/db/node را به این فایل می‌رساند. */
export function ensureNodeDatabase(): never {
  throw new Error("Node database is unavailable on Cloudflare Workers");
}
