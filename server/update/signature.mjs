// The signature on a release's checksum file. Each release's SHA256SUMS.txt is signed with a key that is kept on the
// maintainer's PC and never on GitHub (tools/sign-release.mjs), and SHA256SUMS.txt.sig goes into the release beside it.
// The tracker installs a release by itself only when that signature is made with the key below. Someone who could
// publish a release on GitHub, but does not have the key, can't make the tracker install anything: players are then
// sent to GitHub Releases, as for a release without checksums.
import { createPublicKey, verify } from 'node:crypto';

/** The public half of the release key (Ed25519). */
export const RELEASE_KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAVoZlleVwBt6Gc4S1uTVk+EJKRxqErUF3VkzNCUMrBlM=
-----END PUBLIC KEY-----
`;

/** The signature file's text for a signature (64 bytes): base64, on one line. */
export const signatureText = (signature) => `${Buffer.from(signature).toString('base64')}\n`;

/** Whether `sigText` (as in SHA256SUMS.txt.sig) is a signature of `sums` (the file's bytes) by `key` (PEM). */
export function signedBy(sums, sigText, key = RELEASE_KEY) {
  try {
    const sig = Buffer.from(String(sigText).trim(), 'base64');
    if (sig.length !== 64) return false;
    return verify(null, Buffer.from(sums), createPublicKey(key), sig);
  } catch {
    return false;
  }
}
