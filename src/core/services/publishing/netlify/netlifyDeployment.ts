/**
 * A Netlify file digest deploy: send the SHA-1 of every file, upload only the ones Netlify
 * doesn't already have, then wait for the deploy to go live.
 *
 * Success means Netlify reported the deploy `ready`. A file that fails to upload, after the
 * client's retries, fails the whole deploy before anything waits for `ready`.
 */

import { forEachWithConcurrency } from '@/core/libraries/concurrency';
import type { NetlifyApiClient, NetlifyDeploy } from './netlifyApiClient';

const UPLOAD_CONCURRENCY = 6;
/** Netlify allows 500 requests a minute; one upload start every 130ms stays under it. */
const UPLOAD_SPACING_MS = 130;
const POLL_INTERVAL_MS = 2_000;
const STAGE_TIMEOUT_MS = 10 * 60 * 1_000;

const TIMEOUT_MESSAGE = 'Netlify is taking longer than expected. Check the deploy in your Netlify dashboard.';

/** States in which Netlify has worked out which files it needs. */
const REQUIRED_KNOWN = new Set(['prepared', 'uploading', 'uploaded', 'ready']);

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

interface DigestFile {
  path: string;
  bytes: Uint8Array;
}

/** Netlify can't take `#` or `?` in a path. Exported so the provider can check before creating a site. */
export function checkPaths(paths: Iterable<string>): void {
  for (const path of paths) {
    if (path.includes('#') || path.includes('?')) {
      throw new Error(`Netlify doesn't accept # or ? in file names. Rename "${path}" and publish again.`);
    }
  }
}

async function sha1Hex(bytes: Uint8Array): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  // Web Crypto exists only in secure contexts (HTTPS or localhost).
  if (!subtle) {
    throw new Error('Publishing to Netlify needs a secure connection. Open Sparktype over HTTPS and try again.');
  }
  // Digest the view itself: copying a 10MB image just to hash it doubles its memory.
  // Site files are never backed by a SharedArrayBuffer, so the view is a valid BufferSource.
  const digest = await subtle.digest('SHA-1', bytes as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Hashes every file; files with the same contents share one entry in `byHash`. */
async function buildDigest(files: Map<string, string | Uint8Array>) {
  const encoder = new TextEncoder();
  const digest: Record<string, string> = {};
  const byHash = new Map<string, DigestFile>();
  for (const [name, content] of files) {
    const path = `/${name.replace(/^\/+/, '')}`;
    const bytes = typeof content === 'string' ? encoder.encode(content) : content;
    const hash = await sha1Hex(bytes);
    digest[path] = hash;
    if (!byHash.has(hash)) byHash.set(hash, { path, bytes });
  }
  return { digest, byHash };
}

/** Polls every 2 seconds until `done` accepts the deploy. `error` and `rejected` fail; 10 minutes times out. */
async function waitFor(
  client: NetlifyApiClient,
  siteId: string,
  deploy: NetlifyDeploy,
  done: (state: string) => boolean,
): Promise<NetlifyDeploy> {
  const deadline = Date.now() + STAGE_TIMEOUT_MS;
  let current = deploy;
  for (;;) {
    if (current.state === 'error' || current.state === 'rejected') {
      throw new Error(current.errorMessage || 'Netlify reported an error with this deploy.');
    }
    if (done(current.state)) return current;
    if (Date.now() >= deadline) throw new Error(TIMEOUT_MESSAGE);
    await sleep(POLL_INTERVAL_MS);
    current = await client.getDeploy(siteId, deploy.id);
  }
}

/** Spaces out calls so each starts at least `intervalMs` after the one before. */
function createStartGate(intervalMs: number) {
  let nextStart = 0;
  return async () => {
    const now = Date.now();
    const wait = Math.max(0, nextStart - now);
    nextStart = Math.max(now, nextStart) + intervalMs;
    if (wait > 0) await sleep(wait);
  };
}

export async function deployFiles(
  client: NetlifyApiClient,
  siteId: string,
  files: Map<string, string | Uint8Array>,
  onUploaded?: () => void,
): Promise<{ deployId: string; url?: string }> {
  checkPaths(files.keys());
  const { digest, byHash } = await buildDigest(files);

  const created = await client.createDeploy(siteId, digest);
  const prepared = await waitFor(client, siteId, created, (state) => REQUIRED_KNOWN.has(state));

  const uploads = [...new Set(prepared.required)].map((hash) => {
    const file = byHash.get(hash);
    if (!file) throw new Error(`Netlify asked for a file this site doesn't have (${hash}). Publish again.`);
    return file;
  });

  // The spacing paces first attempts only; the client's retries wait at least 1s on their own.
  const gate = createStartGate(UPLOAD_SPACING_MS);
  let failed = false;
  await forEachWithConcurrency(uploads, UPLOAD_CONCURRENCY, async (file) => {
    // After one file fails the deploy can't succeed, so start no more uploads.
    if (failed) return;
    await gate();
    if (failed) return;
    try {
      await client.uploadFile(prepared.id, file.path, file.bytes);
    } catch (error) {
      failed = true;
      throw error;
    }
  });
  onUploaded?.();

  const live = await waitFor(client, siteId, prepared, (state) => state === 'ready');
  return { deployId: live.id, url: live.url };
}
