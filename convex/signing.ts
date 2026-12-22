// HMAC-SHA256 signing shared by the n8n integration (runs in the Convex runtime,
// which provides the Web Crypto API).
//
// Outbound (Convex -> n8n):  signature = HMAC(secret, `${timestamp}.${body}`)
// Inbound  (n8n -> Convex):  signature = HMAC(secret, `${timestamp}.${METHOD}.${path}.${body}`)
// Headers: x-lendloop-timestamp (unix seconds) and x-lendloop-signature ("sha256=<hex>").

const encoder = new TextEncoder();
export const MAX_SKEW_SECONDS = 300;

export async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function verifyInbound(
  request: Request,
  body: string,
  secret: string | undefined,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!secret) return { ok: false, reason: "inbound secret not configured" };
  const ts = request.headers.get("x-lendloop-timestamp");
  const sig = request.headers.get("x-lendloop-signature");
  if (!ts || !sig) return { ok: false, reason: "missing signature headers" };
  const tsNum = Number(ts);
  if (!Number.isInteger(tsNum)) return { ok: false, reason: "bad timestamp" };
  if (Math.abs(Date.now() / 1000 - tsNum) > MAX_SKEW_SECONDS) {
    return { ok: false, reason: "timestamp outside the allowed window" };
  }
  const url = new URL(request.url);
  const expected = await hmacHex(secret, `${ts}.${request.method}.${url.pathname}.${body}`);
  if (!timingSafeEqual(`sha256=${expected}`, sig)) return { ok: false, reason: "bad signature" };
  return { ok: true };
}
