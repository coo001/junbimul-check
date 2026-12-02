import { fixtureImage } from "../../../lib/fixtures";

export async function GET() {
  const image = await fixtureImage();
  return new Response(new Uint8Array(image), {
    headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=3600" },
  });
}
