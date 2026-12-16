export class PayloadTooLargeError extends Error {
  constructor() {
    super("payload too large");
    this.name = "PayloadTooLargeError";
  }
}

export class InvalidJsonError extends Error {
  constructor() {
    super("invalid json");
    this.name = "InvalidJsonError";
  }
}

/** پاسخ‌های شخصی API: بدون کش اشتراکی و بدون ذخیره در پراکسی. */
export function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "private, no-store",
      Pragma: "no-cache",
    },
  });
}

export function errorJson(error: string, status: number) {
  return json({ error }, status);
}

export async function readTextLimited(req: Request, maxBytes: number) {
  const declared = req.headers.get("content-length");
  if (declared && Number(declared) > maxBytes) throw new PayloadTooLargeError();
  const text = await req.text();
  if (Buffer.byteLength(text, "utf8") > maxBytes) throw new PayloadTooLargeError();
  return text;
}

export async function readJsonLimited(req: Request, maxBytes = 16384): Promise<unknown> {
  const text = await readTextLimited(req, maxBytes);
  if (!text.trim()) return null;
  try {
    return JSON.parse(text);
  } catch {
    throw new InvalidJsonError();
  }
}
