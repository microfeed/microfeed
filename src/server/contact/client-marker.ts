/**
 * The client address Cloudflare records for the request. It is never stored,
 * and a deployment without the header (such as plain local development) has no
 * per-client identity to throttle.
 */
export function contactClientAddress(request: Request): string | null {
  const address = request.headers.get("cf-connecting-ip")?.trim();
  return address || null;
}

/**
 * A keyed, truncated HMAC of the client address. It is stable for one client
 * across submissions and cannot be reversed into the address without the
 * server secret, so the rate-limit window works without storing personal data.
 */
export async function contactClientMarker(
  secret: string,
  address: string,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    {hash: "SHA-256", name: "HMAC"},
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(address),
  );
  return [...new Uint8Array(signature).slice(0, 16)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}
