// The GitHub issue that "Report a problem" opens: its text, and the link that carries it. A link has a length limit,
// so the oldest errors are left out first, each one whole (an error can run over several lines: its message, then
// where it happened). One error still too long on its own keeps its first line. The tracker sends the details as
// { about, errors } (server/report.mjs, diagnostics), the errors oldest first.

export const MAX_URL = 7500; // GitHub refuses longer links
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

/** The new-issue link of GitHub repository `repo`, no longer than `maxUrl`. */
export function issueUrl(repo, report, details, maxUrl = MAX_URL) {
  const make = ({ title, body }) =>
    `https://github.com/${repo}/issues/new?labels=bug&title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
  const fits = (d) => make(issueText(report, d)).length <= maxUrl;
  let d = null;
  if (details && report.include) {
    const { about, errors: all } = details;
    const keep = (left) => ({ about, errors: left ? [LEFT_OUT(left), ...all.slice(left)] : all });
    // the oldest errors whole, while more than one is left
    let left = 0;
    while (!fits(keep(left)) && all.length - left > 1) left++;
    d = keep(left);
    // the last one, to its first line
    if (!fits(d) && all.length) d = { about, errors: [...d.errors.slice(0, -1), `${all.at(-1).split('\n')[0]} …(cut)`] };
  }
  let text = issueText(report, d);
  // still too long: what the player wrote is cut
  while (make(text).length > maxUrl) {
    text = { title: text.title, body: `${text.body.slice(0, Math.floor(text.body.length * 0.8))}\n…(shortened)` };
  }
  return make(text);
}
