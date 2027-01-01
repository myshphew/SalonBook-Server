import { HttpError } from "../middleware/errors.js";
import { env } from "./env.js";

/** Vercel refuses requests over 4.5 MB, so stay below that. */
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

/** Looks at the first bytes of the file, because a name or type can be faked. */
export function isSupportedImage(file: Buffer) {
  const isJpg = file.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
  const isPng = file.subarray(0, 8).equals(Buffer.from("\x89PNG\r\n\x1a\n", "latin1"));
  const isWebp =
    file.toString("latin1", 0, 4) === "RIFF" && file.toString("latin1", 8, 12) === "WEBP";
  return isJpg || isPng || isWebp;
}

/** Sends an image to ImgBB and returns its public address. */
export async function uploadImage(file: Buffer) {
  if (!env.IMGBB_API_KEY) {
    throw new HttpError(503, "Photo uploads aren't set up yet. Try again later.");
  }

  const body = new FormData();
  body.set("image", file.toString("base64"));

  try {
    const response = await fetch(`https://api.imgbb.com/1/upload?key=${env.IMGBB_API_KEY}`, {
      method: "POST",
      body,
      signal: AbortSignal.timeout(20_000),
    });
    const result = (await response.json()) as { data?: { url?: string }; error?: { message?: string } };
    if (response.ok && result.data?.url) return result.data.url;
    console.error("ImgBB refused an image:", response.status, result.error?.message);
  } catch (error) {
    // Never log the whole error. The address in it contains the key.
    console.error("Couldn't reach ImgBB:", error instanceof Error ? error.name : "unknown error");
  }
  throw new HttpError(502, "The photo didn't upload. Try again.", "image");
}
