import { readFile } from "node:fs/promises";
import path from "node:path";
import { createElement } from "react";
import { ImageResponse } from "next/og";

const files = ["favicon.png", "apple-touch-icon.png", "512.png"];

export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
  return files.map((file) => ({ file }));
}

// Serve the project's generated artwork at its original sizes, and render the
// same artwork at 512px for the install manifest without a separate source asset.
export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  if (!files.includes(file)) return new Response(null, { status: 404 });

  const source = file === "apple-touch-icon.png" ? "apple-touch-icon.png" : "favicon.png";
  const png = await readFile(path.join(process.cwd(), source));
  if (file === "512.png") {
    return new ImageResponse(
      createElement("div", { style: { display: "flex" } },
        createElement("img", { src: `data:image/png;base64,${png.toString("base64")}`, width: 512, height: 512, alt: "" }),
      ),
      { width: 512, height: 512 },
    );
  }

  return new Response(Uint8Array.from(png), { headers: { "Content-Type": "image/png" } });
}
