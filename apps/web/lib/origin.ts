import "server-only";
import { headers } from "next/headers";

/** A configured URL, only if it really is an http(s) address; "ahttps://…" and other typos are ignored. */
function validOrigin(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.origin : null;
  } catch {
    return null;
  }
}

/**
 * The panel's own address, for links people copy and send (the owner's
 * tracking link, sign-in emails). A plain page load carries no Origin header,
 * so the host the request came to is used next, and APP_URL only last.
 */
export async function appOrigin(): Promise<string> {
  const h = await headers();
  const fromOrigin = validOrigin(h.get("origin"));
  if (fromOrigin) return fromOrigin;
  const host = h.get("x-forwarded-host") ?? h.get("host");
  if (host) {
    const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
    const fromHost = validOrigin(`${proto.split(",")[0]}://${host.split(",")[0]}`);
    if (fromHost) return fromHost;
  }
  return validOrigin(process.env.APP_URL) ?? "";
}
