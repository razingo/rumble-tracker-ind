// Lists the pinned software that has a newer version out: Node.js, Python and its packages and the WebView2
// libraries. The pins are read from the files that hold them, so there is nothing to keep in step here.
// It changes nothing: a newer version is taken by editing the pin (and its checksum) and testing the result.
//   npm run check-pins      (exit code 1 when something is behind or could not be checked; pins.yml runs it monthly)
// The requests go to nodejs.org, python.org, pypi.org and api.nuget.org, and carry nothing but the package's name.
import { readPins } from './pins.mjs';

const json = async (url) => {
  const r = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`);
  return r.json();
};
const text = async (url) => {
  const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`);
  return r.text();
};
/** Compares versions number by number: negative when a is older than b. */
const compare = (a, b) => {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
};
const newest = (versions) => versions.filter((v) => /^\d+(\.\d+)*$/.test(v)).sort(compare).at(-1);
const line = (version, parts) => version.split('.').slice(0, parts).join('.');
const sameLine = (versions, pinned, parts) => versions.filter((v) => line(v, parts) === line(pinned, parts));

// How the latest version of each is found. Node.js and Python stay on their release line: a new line is a decision,
// not an update.
const finders = {
  'Node.js': async (v) => newest(sameLine((await json('https://nodejs.org/dist/index.json')).map((r) => r.version.slice(1)), v, 1)),
  Python: async (v) => newest(sameLine([...(await text('https://www.python.org/ftp/python/'))
    .matchAll(/href="(\d+\.\d+\.\d+)\/"/g)].map((m) => m[1]), v, 2)),
  'WebView2 libraries': async () => newest((await json(
    'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/index.json')).versions),
};
// [what, where its pin is, the pinned version, how the latest one is found]: a Python package is found on PyPI
const pins = readPins().map(({ what, file, version }) => [what, file, version,
  finders[what] || (async () => (await json(`https://pypi.org/pypi/${what}/json`)).info.version)]);

let behind = 0, unknown = 0;
for (const [what, file, pinned, latestOf] of pins) {
  try {
    const latest = await latestOf(pinned);
    if (!latest) throw new Error('no version found');
    const older = compare(pinned, latest) < 0;
    if (older) behind++;
    console.log(`${older ? 'behind ' : 'current'}  ${what} ${pinned}${older ? ` -> ${latest}   (${file})` : ''}`);
  } catch (e) {
    unknown++;
    console.log(`unknown  ${what} ${pinned}: ${e.message}`);
  }
}
const checked = pins.length - unknown;
console.log(behind ? `\n${behind} of ${pins.length} are behind.` : !unknown ? `\nAll ${checked} are current.`
  : checked ? `\nAll ${checked} that could be checked are current.` : '');
if (unknown) console.log(`${unknown} could not be checked.`);
process.exit(behind || unknown ? 1 : 0); // (a check that could not look is not a pass)
