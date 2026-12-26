/**
 * Share links: a whole scene encoded into the URL hash.
 *
 * The payload lives in the URL because gobo is a static site. The hosted
 * build on GitHub Pages is files on a CDN, with no backend to store a scene
 * and hand back a short id. A server would also mean the user's work leaving
 * their browser. Putting the scene in the link keeps the feature
 * client-side, and there is no id registered anywhere, so a link cannot
 * expire or 404.
 *
 * The trade-off is size, since the whole scene rides in the URL. Deflate
 * gets typical live-coding source to roughly a third of its length and
 * base64 adds about a third back, so a 2 kB scene lands near 900 characters
 * of link. Browsers handle very long URLs, but chat clients, QR codes, mail
 * gateways and some proxies start truncating somewhere around 2 kB. A scene
 * past MAX_JSON_BYTES is refused by the decoder (see that constant). Send the
 * code as text for anything large.
 *
 * SECURITY: this module decodes, it does not execute. Scene code runs
 * unsandboxed with full page privileges (see SECURITY.md and
 * packages/core/src/eval.ts), so a share link is a stranger's code aimed at
 * your origin, where it could read your saved work or repoint your DMX
 * output. A decoded scene must be loaded stopped, behind a visible notice,
 * and run only on a deliberate keystroke. Enforcing that is the caller's
 * job; this module only promises never to run the code itself and never to
 * throw on hostile input.
 *
 * Links written before 0.5.0 also carry a `name` field. The decoder ignores
 * it, so those links still open.
 */

// Version prefixes. The hash is `#<version>=<base64url>`, so the decoder
// always knows which format it is holding and a future codec can be added
// without misreading old links.
const VERSION_DEFLATE = 's1';   // JSON → UTF-8 → deflate-raw → base64url
const VERSION_PLAIN = 's1u';    // JSON → UTF-8 → base64url  (no CompressionStream)

/**
 * Ceiling on the decoded JSON, in bytes. This is the anti-bomb limit: deflate
 * can expand roughly 1000:1, so a few hundred bytes of hostile payload could
 * otherwise ask us to allocate a gigabyte. Decompression is drained
 * incrementally and abandoned the moment it crosses this line.
 *
 * 512 kB is far beyond any real scene (the bundled examples are single-digit
 * kB) and far beyond what a pasteable URL can carry. The ceiling is enforced
 * on decode only: encodeShareLink will build a link for a larger buffer, and
 * that link will not decode. That is the documented limit of the format.
 */
const MAX_JSON_BYTES = 512 * 1024;

/**
 * Ceiling on the base64 text we are willing to even look at. A coarse guard
 * so a multi-megabyte hash is rejected before we allocate anything to decode
 * it. MAX_JSON_BYTES is the limit that matters.
 */
const MAX_PAYLOAD_CHARS = 2 * 1024 * 1024;

/**
 * Bytes backed by a plain ArrayBuffer. The stream APIs take `BufferSource`,
 * which excludes views over SharedArrayBuffer, and a bare `Uint8Array` might
 * be either. Everything here is freshly allocated or comes from TextEncoder,
 * so it is always the unshared kind. This alias says so, rather than casting
 * the difference away at each call site.
 */
type Bytes = Uint8Array<ArrayBuffer>;

// ─── base64url ───────────────────────────────────────────────────────────────

/** Encode bytes as base64url: URL-safe alphabet, padding stripped. */
function bytesToBase64Url(bytes: Uint8Array): string {
  // btoa() takes a binary string. Build it in chunks, because spreading a
  // large typed array into one fromCharCode call blows the argument limit.
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Decode base64url back to bytes. This input is attacker-supplied, so
 *  anything that is not valid base64url returns null rather than throwing. */
function base64UrlToBytes(text: string): Bytes | null {
  // Reject foreign characters up front so atob() never sees them. This also
  // rejects '=' padding and any extra hash parameters, which is intended:
  // only a hash that is one of our payloads is accepted.
  if (!/^[A-Za-z0-9_-]+$/.test(text)) return null;
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  } catch {
    // Length not a valid base64 multiple, etc.
    return null;
  }
}

// ─── streams ─────────────────────────────────────────────────────────────────

// Typed as BufferSource, not Uint8Array, so the stream pairs with
// CompressionStream.writable (which lib.dom declares as WritableStream<BufferSource>).
function streamOf(bytes: Bytes): ReadableStream<BufferSource> {
  return new ReadableStream<BufferSource>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

/**
 * Read a byte stream to completion, giving up as soon as the total crosses
 * `cap`. The check is incremental so a decompression bomb is stopped
 * mid-inflate rather than found after the allocation.
 * Returns null on overflow or on any stream error (corrupt deflate data).
 */
async function drainStream(
  stream: ReadableStream<Uint8Array>,
  cap: number,
): Promise<Bytes | null> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > cap) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } catch {
    // Truncated or non-deflate payload: the transform rejects here.
    return null;
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out;
}

/**
 * Compress with the browser's native CompressionStream. Returns null when the
 * API is missing (older Safari) or refuses the format, so the caller can fall
 * back to an uncompressed payload. The `typeof` guard is there because a bare
 * reference to an undeclared global throws a ReferenceError, and nothing in
 * this module may throw at load time.
 */
async function deflateRaw(bytes: Bytes): Promise<Bytes | null> {
  if (typeof CompressionStream !== 'function') return null;
  try {
    const stream = streamOf(bytes).pipeThrough(new CompressionStream('deflate-raw'));
    // Compressed output should never exceed the input by more than a hair;
    // the generous cap is only here so a pathological encoder cannot spin.
    return await drainStream(stream, MAX_JSON_BYTES * 2);
  } catch {
    return null;
  }
}

/** Inverse of deflateRaw, capped at MAX_JSON_BYTES. Null on any failure. */
async function inflateRaw(bytes: Bytes): Promise<Bytes | null> {
  if (typeof DecompressionStream !== 'function') return null;
  try {
    const stream = streamOf(bytes).pipeThrough(new DecompressionStream('deflate-raw'));
    return await drainStream(stream, MAX_JSON_BYTES);
  } catch {
    return null;
  }
}

// ─── encode ──────────────────────────────────────────────────────────────────

/** The site a link points at when the page's own address means nothing to
 *  anyone else. */
export const HOSTED_URL = 'https://gobolive.cc/';

/**
 * Whether a host name only works on this computer or this network.
 *
 * The desktop app and npm start serve the page from localhost, and --lan from
 * an address on the local network. 2.x.x.x is on the list because it is the
 * range Art-Net rigs are set up on, whoever owns it on the internet.
 */
export function isPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === '') return true;                       // file:
  if (h.includes(':')) return /^(::1$|f[cd]|fe[89ab])/.test(h);
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) {
    const [a, b] = h.split('.').map(Number);
    return a === 0 || a === 2 || a === 10 || a === 127
      || (a === 100 && b >= 64 && b <= 127)
      || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168);
  }
  // A name with no dot in it is a machine on this network.
  return !h.includes('.') || /\.(localhost|local|lan|internal|home\.arpa)$/.test(h);
}

/**
 * Build an absolute, self-contained share URL for a scene.
 *
 * The URL is derived from the current location, so it carries whatever base
 * path the app is served under, and a copy hosted elsewhere shares its own
 * address. On this computer or a private network the page's address would open
 * nothing at the other end, so the link goes to the hosted site. Any existing
 * hash is replaced, never appended to.
 */
export async function encodeShareLink(code: string): Promise<string> {
  const json = JSON.stringify({ code });
  const bytes = new TextEncoder().encode(json);

  const compressed = await deflateRaw(bytes);
  const version = compressed ? VERSION_DEFLATE : VERSION_PLAIN;
  const payload = bytesToBase64Url(compressed ?? bytes);

  const here = new URL(globalThis.location.href);
  const url = isPrivateHost(here.hostname) ? new URL(HOSTED_URL) : here;
  url.hash = `${version}=${payload}`;
  return url.toString();
}

// ─── decode ──────────────────────────────────────────────────────────────────

/**
 * Read a scene out of the current URL hash, or null if there isn't one.
 *
 * Every failure path returns null rather than throwing: this input arrives
 * from a stranger's link, so a malformed, truncated, oversized, wrong-version
 * or non-JSON payload is an expected case. The caller sees
 * "no share link here" and carries on with the user's own buffer.
 */
export async function decodeShareFromLocation(): Promise<{ code: string } | null> {
  const rawHash = globalThis.location?.hash;
  if (!rawHash) return null;

  const hash = rawHash.startsWith('#') ? rawHash.slice(1) : rawHash;
  const eq = hash.indexOf('=');
  if (eq <= 0) return null; // no version token, or an empty one

  const version = hash.slice(0, eq);
  const payload = hash.slice(eq + 1);
  if (payload.length === 0 || payload.length > MAX_PAYLOAD_CHARS) return null;
  if (version !== VERSION_DEFLATE && version !== VERSION_PLAIN) return null;

  const bytes = base64UrlToBytes(payload);
  if (!bytes) return null;

  let jsonBytes: Bytes | null;
  if (version === VERSION_DEFLATE) {
    jsonBytes = await inflateRaw(bytes);
  } else {
    // Uncompressed payloads are capped too: base64 is only a 4/3 expansion,
    // so MAX_PAYLOAD_CHARS alone would let a 1.5 MB scene through.
    jsonBytes = bytes.byteLength > MAX_JSON_BYTES ? null : bytes;
  }
  if (!jsonBytes) return null;

  let json: string;
  try {
    // fatal: true so mangled bytes fail loudly here instead of becoming a
    // string full of replacement characters that then fails JSON.parse.
    json = new TextDecoder('utf-8', { fatal: true }).decode(jsonBytes);
  } catch {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }

  // Validate the shape before trusting it. An attacker controls this object,
  // so anything that isn't a plain record with a string `code` is rejected;
  // otherwise a number where `code` should be would reach the editor. Other
  // keys are ignored, so a pre-0.5.0 link with a `name` still opens.
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
  const { code } = parsed as { code?: unknown };
  if (typeof code !== 'string') return null;

  return { code };
}

/**
 * Whether the address bar holds something shaped like a share link, readable
 * or not. Lets the caller tell "no link here" from "a link that did not
 * decode", which a copied link cut short or altered in copying turns into.
 */
export function hasSharePayload(): boolean {
  const hash = globalThis.location?.hash ?? '';
  return new RegExp(`^#(${VERSION_DEFLATE}|${VERSION_PLAIN})=.`).test(hash);
}

// ─── the page's own copy ─────────────────────────────────────────────────────
//
// The app writes the running scene into the address bar as well, so a hash at
// load is either somebody's link or this tab's own last run. The two are told
// apart by a mark in history.state: it survives a reload and a restored tab,
// and is absent from an address that was typed, pasted or bookmarked.

const OWN_MARK = 'goboOwnScene';

function stateWithout(state: unknown): Record<string, unknown> | null {
  if (state === null || typeof state !== 'object') return null;
  const { [OWN_MARK]: _mark, ...rest } = state as Record<string, unknown>;
  return Object.keys(rest).length > 0 ? rest : null;
}

/** Put a scene's hash in the address bar, marked as this tab's own. */
export function writeOwnHash(hash: string): void {
  const hist = globalThis.history;
  hist.replaceState({ ...stateWithout(hist.state), [OWN_MARK]: true }, '', hash);
}

/** Whether the hash in the address bar is one this tab wrote. */
export function isOwnHash(): boolean {
  const state = globalThis.history?.state as Record<string, unknown> | null | undefined;
  return state?.[OWN_MARK] === true;
}

// ─── cleanup ─────────────────────────────────────────────────────────────────

/**
 * Strip the share payload from the address bar once it has been consumed.
 *
 * Uses history.replaceState so the page does not reload, which would throw
 * away the scene just loaded, and so no history entry is added. Pushing an
 * entry (or assigning location.hash) would leave Back pointing at the same
 * URL with the payload still on it, which either does nothing visible or
 * re-prompts the user forever.
 */
export function clearShareFromLocation(): void {
  const loc = globalThis.location;
  const hist = globalThis.history;
  if (!loc) return;
  if (typeof hist?.replaceState !== 'function') return; // no safe way to do this; leave the URL alone

  try {
    // pathname + search, with the hash omitted. Passing '' or '#'
    // would keep a bare '#' hanging off the URL in some browsers.
    hist.replaceState(stateWithout(hist.state), '', `${loc.pathname}${loc.search}`);
  } catch {
    // Some embedded/sandboxed contexts refuse replaceState for a URL they
    // consider cross-origin. Cosmetic only: the scene is already loaded.
  }
}
