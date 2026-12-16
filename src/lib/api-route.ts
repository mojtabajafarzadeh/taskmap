import type { OperationInput, OperationResult } from "./operation-types";

const API_BODY_LIMIT = 16 * 1024;

function tooLarge() {
  return new Response(JSON.stringify({ error: "payload too large" }), {
    status: 413,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "private, no-store",
      Pragma: "no-cache",
    },
  });
}

async function readLimitedBody(req: Request, maxBytes: number) {
  if (maxBytes <= 0) return "";
  const declared = req.headers.get("content-length");
  if (declared && Number(declared) > maxBytes) throw new Error("payload too large");
  const text = await req.text();
  if (Buffer.byteLength(text, "utf8") > maxBytes) throw new Error("payload too large");
  return text;
}

/** routeهای Next فقط ورودی را می‌خوانند و عملیات را به Node یا DO می‌فرستند. */
export async function runApiRoute(
  kind: string,
  req: Request,
  maxBytes = API_BODY_LIMIT,
  params?: Record<string, string>,
) {
  let bodyText = "";
  try {
    bodyText = await readLimitedBody(req, maxBytes);
  } catch {
    return tooLarge();
  }
  const input: OperationInput = {
    method: req.method,
    url: req.url,
    headers: Object.fromEntries(req.headers),
    bodyText,
    params,
  };
  let result: OperationResult;
  if (process.env.TASKMAP_RUNTIME === "worker") {
    const { executeOnWorker } = await import("@/lib/backend-worker");
    result = await executeOnWorker(kind, input);
  } else {
    const { executeOnNode } = await import("@/lib/backend-node");
    result = executeOnNode(kind, input);
  }
  return new Response(result.body, { status: result.status, headers: result.headers });
}
