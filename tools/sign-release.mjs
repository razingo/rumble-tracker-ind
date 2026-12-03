// Signs a release's checksum file with the release key, which is kept on this PC and never on GitHub
// (server/update/signature.mjs says why).
//
//   npm run sign-release -- v0.7.14         downloads SHA256SUMS.txt from that release (a draft is fine), signs it,
//                                           checks the signature against the key the tracker trusts, and uploads
//                                           SHA256SUMS.txt.sig to the release
//   npm run sign-release -- --file <path>   signs a local SHA256SUMS.txt into <path>.sig (for a test release)
//   npm run sign-release -- --new-key       makes the key, once: private.pem and public.pem in the key's folder
//
// The key's folder is %USERPROFILE%\.rumble-tracker-signing, or RUMBLE_SIGNING_DIR (a test key, for a test build).
// The private key is read by this tool only: nothing prints it or sends it anywhere.
import { generateKeyPairSync, createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RELEASE_KEY, signatureText, signedBy } from '../server/update/signature.mjs';
import { REPO } from '../web/scripts/lib/constants.js';

const DIR = process.env.RUMBLE_SIGNING_DIR || path.join(os.homedir(), '.rumble-tracker-signing');
const PRIVATE = path.join(DIR, 'private.pem');
const PUBLIC = path.join(DIR, 'public.pem');
const fail = (message) => {
  console.error(message);
  process.exit(1);
};

/** Makes the key pair, refusing to replace one that is there. Returns the public key's PEM. */
export function newKey(dir = DIR) {
  const priv = path.join(dir, 'private.pem');
  if (existsSync(priv)) throw new Error(`There is a key in ${dir} already; it is not replaced.`);
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  mkdirSync(dir, { recursive: true });
  writeFileSync(priv, privateKey.export({ type: 'pkcs8', format: 'pem' }), { flag: 'wx' });
  const pub = publicKey.export({ type: 'spki', format: 'pem' });
  writeFileSync(path.join(dir, 'public.pem'), pub);
  return pub;
}

/** The signature file's text for `sums` (bytes), made with the private key in `dir`. */
export function signSums(sums, dir = DIR) {
  const key = createPrivateKey(readFileSync(path.join(dir, 'private.pem')));
  return signatureText(sign(null, Buffer.from(sums), key));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args[0] === '--new-key') {
    try {
      const pub = newKey();
      console.log(`Made the release key in ${DIR}.`);
      console.log('Keep a copy of private.pem somewhere safe (a password manager). Without it, a new key means one');
      console.log('update by hand for every player.');
      console.log(`\nThe public key, for server/update/signature.mjs:\n${pub}`);
    } catch (e) {
      fail(e.message);
    }
  } else if (args[0] === '--file' && args[1]) {
    if (!existsSync(PRIVATE)) fail(`No key in ${DIR}. Make one with --new-key.`);
    writeFileSync(`${args[1]}.sig`, signSums(readFileSync(args[1])));
    console.log(`Signed ${args[1]}`);
  } else if (/^v\d+\.\d+\.\d+$/.test(args[0] || '')) {
    if (!existsSync(PRIVATE)) fail(`No key in ${DIR}. Make one with --new-key.`);
    // The key here must be the one the tracker trusts, or players' trackers would refuse the release.
    const mine = createPublicKey(readFileSync(PUBLIC)).export({ type: 'spki', format: 'pem' });
    if (mine.trim() !== RELEASE_KEY.trim()) fail('The key on this PC is not the one in server/update/signature.mjs.');
    const work = mkdtempSync(path.join(os.tmpdir(), 'rumble-sign-'));
    try {
      const gh = (...a) => execFileSync('gh', a, { stdio: ['ignore', 'pipe', 'inherit'] });
      gh('release', 'download', args[0], '--repo', REPO, '--pattern', 'SHA256SUMS.txt', '--dir', work);
      const sums = readFileSync(path.join(work, 'SHA256SUMS.txt'));
      const sig = signSums(sums);
      if (!signedBy(sums, sig)) fail('The signature does not check out against the tracker\'s key; nothing was uploaded.');
      writeFileSync(path.join(work, 'SHA256SUMS.txt.sig'), sig);
      gh('release', 'upload', args[0], path.join(work, 'SHA256SUMS.txt.sig'), '--repo', REPO, '--clobber');
      console.log(`Signed the checksums of ${args[0]} and uploaded SHA256SUMS.txt.sig.`);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  } else {
    fail('Usage: npm run sign-release -- v1.2.3 | --file <SHA256SUMS.txt> | --new-key');
  }
}
