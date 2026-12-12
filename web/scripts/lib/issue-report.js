// The GitHub issue that "Report a problem" opens: its text, and the link that carries it. A link has a length limit,
// so the oldest errors are left out first, each one whole (an error can run over several lines: its message, then
// where it happened). One error still too long on its own keeps its first line. The tracker sends the details as
// { about, errors } (server/report.mjs, diagnostics), the errors oldest first.

const MAX_URL = 7500; // GitHub refuses longer links
const FLOOR = 500; // characters of what the player wrote that are kept before errors are left out
const NOTE = '_Shortened to fit the link. Use "Copy report" in the tracker for the whole text._';
const LEFT_OUT = (n) => `- (${n === 1 ? 'an older error' : `${n} older errors`} left out)`;

/** The details as the report shows them. */
export const detailsText = ({ about, errors }) => [about, ...errors].join('\n');

/**
 * The issue's title and body. `report`: { title, what, steps, screenshot, include } as the player filled them in;
 * `details` as the tracker sent them, or null while they are loading.
 */
export function issueText(report, details) {
  const body = [
    '### What happened', report.what.trim() || '_(not described)_', '',
    ...(report.steps.trim() ? ['### How to make it happen', report.steps.trim(), ''] : []),
    ...(report.screenshot ? ['### Screenshot', '_(paste it here with Ctrl+V)_', ''] : []),
    ...(report.include && details ? ['### Details (added by the tracker)', '```', detailsText(details), '```'] : []),
  ].join('\n');
  return { title: report.title.trim() || 'Problem report', body };
}

const cut = (text, k) => (text.length <= k ? text : `${text.slice(0, k).trimEnd()} …`);
/** The largest k from lo to hi for which ok(k) holds (ok(lo) is taken to hold). */
const largest = (lo, hi, ok) => {
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ok(mid)) lo = mid;
    else hi = mid - 1;
  }
  return lo;
};

/**
 * The new-issue link of GitHub repository `repo`, no longer than `maxUrl`. What the player wrote is shortened first (to
 * FLOOR characters), so the details and their closing fence stay; then the oldest errors are left out; then what the
 * player wrote is shortened further. Whenever something is cut, the report says so.
 */
export function issueUrl(repo, report, details, maxUrl = MAX_URL) {
  const make = ({ title, body }) =>
    `https://github.com/${repo}/issues/new?labels=bug&title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
  const all = details && report.include ? details : null;
  const what = report.what.trim();
  const steps = report.steps.trim();
  /** The report with `k` characters of what the player wrote (steps get half), and details `d`. */
  const build = (k, d, detailsCut) => {
    const w = cut(what, k);
    const shortened = detailsCut || w !== what || cut(steps, k >> 1) !== steps;
    return issueText({ ...report, what: shortened ? `${w}${w ? '\n\n' : ''}${NOTE}` : w, steps: cut(steps, k >> 1) }, d);
  };
  const fits = (k, d, detailsCut) => make(build(k, d, detailsCut)).length <= maxUrl;
  const big = Math.max(what.length, steps.length * 2);
  if (fits(big, all, false)) return make(build(big, all, false));
  if (fits(FLOOR, all, false)) return make(build(largest(FLOOR, big, (k) => fits(k, all, false)), all, false));
  let d = all;
  let cutDetails = false;
  if (all) {
    const keep = (left) => ({ about: all.about, errors: left ? [LEFT_OUT(left), ...all.errors.slice(left)] : all.errors });
    // the oldest errors whole, while more than one is left
    let left = 0;
    while (!fits(FLOOR, keep(left), left > 0) && all.errors.length - left > 1) left++;
    d = keep(left);
    cutDetails = left > 0;
    // the last one, to its first line
    if (!fits(FLOOR, d, cutDetails) && all.errors.length) {
      d = { about: all.about, errors: [...d.errors.slice(0, -1), `${all.errors.at(-1).split('\n')[0]} …(cut)`] };
      cutDetails = true;
    }
  }
  // what the player wrote gets what room is left (it can be more than FLOOR now), or less
  const room = fits(FLOOR, d, cutDetails) ? largest(FLOOR, big, (k) => fits(k, d, cutDetails))
    : largest(0, FLOOR, (k) => fits(k, d, true));
  let text = build(room, d, cutDetails);
  // still too long (the details alone are): the whole text is cut
  while (make(text).length > maxUrl) {
    text = { title: text.title, body: `${text.body.slice(0, Math.floor(text.body.length * 0.8))}\n${NOTE}` };
  }
  return make(text);
}
