// Report a problem. Script errors on the page go to the server's error log, and the dialog builds a report the player
// can open as a GitHub issue or copy. Nothing is sent until the player submits it. The page loads this module first,
// so it also catches start-up errors.
import { $, getJson, post, showMessage, copyText, openExternal, state, ui } from './core.js';
import { ENTER_STAYS } from './dialogs.js';
import { esc, plural } from './lib/format.js';
import { issueText, issueUrl as makeUrl, detailsText } from './lib/issue-report.js';

// At most ERRORS_AN_HOUR are sent in any hour, so an error that comes again and again (in a loop, or at every redraw)
// is not sent on and on. Clear errors in the dialog starts the count again.
const ERRORS_AN_HOUR = 30;
const SNIP_WAIT = 3000; // ms: a snipping overlay that has not taken the focus by then did not open
let sentAt = []; // when the errors of the last hour were sent
const forgetSentErrors = () => { sentAt = []; };

(() => {
  const report = (message, stack) => {
    const now = Date.now();
    sentAt = sentAt.filter((t) => now - t < 60 * 60 * 1000);
    if (sentAt.length >= ERRORS_AN_HOUR) return;
    sentAt.push(now);
    fetch('/api/client-error', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ where: location.hash.slice(1), message: String(message || '').slice(0, 500),
        stack: String(stack || '').slice(0, 1500) }),
    }).catch(() => { /* server not reachable: nothing to do */ });
  };
  // A bubbling listener sees script errors but not failed image loads.
  window.addEventListener('error', (e) => report(e.message, e.error?.stack));
  window.addEventListener('unhandledrejection', (e) => report(e.reason?.message || e.reason, e.reason?.stack));
})();

// (the button's tooltip as the page has it, kept when there is no error to tell of)
const BASE_TITLE = 'Report a bug or ask for something; a red dot means the tracker noted an error';
const REPORT = { data: null, title: '', what: '', steps: '', include: true, screenshot: false };

export function renderReportBadge() {
  const b = document.getElementById('reportButton');
  if (!b) return;
  const n = state?.problems || 0;
  b.classList.toggle('has-problems', n > 0);
  b.title = n ? `${plural(n, 'error')} noted since the tracker started` : BASE_TITLE;
}

// (the issue's text and link, shortened to fit: lib/issue-report.js)
const reportText = () => issueText(REPORT, REPORT.data?.details);
const issueUrl = () => makeUrl(REPORT.data?.repo, REPORT, REPORT.data?.details);

function renderReportDialog(msg = '') {
  const dlg = $('#reportDialog');
  const d = REPORT.data;
  dlg.innerHTML = `<form method="dialog" class="report-form">${ENTER_STAYS}
    <div class="dialog-head"><h2>Report a problem</h2><button class="chip" value="close" aria-label="Close" title="Close">✕</button></div>
    <div class="dialog-card">
    <p class="muted small">Opens a GitHub issue (free account needed). Nothing is sent until you press <b>Submit</b> there.</p>
    <label class="report-field">Short title <input data-report-field="title" maxlength="120" value="${esc(REPORT.title)}"
      placeholder="e.g. Calendar shows the wrong end date for Darkmoon Faire"></label>
    <label class="report-field">What happened? What did you expect?
      <textarea data-report-field="what" rows="4"
        placeholder="Please don't include account names or other personal details.">${esc(REPORT.what)}</textarea></label>
    <label class="report-field"><span>How can it be repeated? <span class="muted small">(optional)</span></span>
      <textarea data-report-field="steps" rows="2">${esc(REPORT.steps)}</textarea></label>
    <label><input type="checkbox" data-report-field="include" ${REPORT.include ? 'checked' : ''}>
      Add the details below (helps a lot)</label>
    <details class="report-details"${d?.errors ? ' open' : ''}><summary>Details that would be added${d
      ? ` · ${d.errors ? `${plural(d.errors, 'recent error')}` : 'no errors noted'}` : ''}</summary>
      <pre>${d ? esc(detailsText(d.details)) : 'Loading…'}</pre>
      <p class="muted small">Versions, game-data status, what this PC is like (the kind of folder the tracker is in, free
        disk space, locale) and recent errors, with names, account IDs and other personal details
        removed. Your collection is never included.</p>
    </details>
    <p class="small">${state?.standalone
    ? '<button type="button" class="chip" data-report-screenshot>Take a screenshot</button> Select an area; it is copied, so '
      + 'paste it into the issue on GitHub with <b>Ctrl+V</b>.'
    : 'For a screenshot, press <b>Win+Shift+S</b>, select an area, then paste it into the issue on GitHub with <b>Ctrl+V</b>.'}</p>
    ${state?.standalone ? `<p class="small"><button type="button" class="chip" data-report-open-log>Open the log folder</button>
      If the problem keeps happening, attach tracker.log from there to the issue (drag it into the issue on GitHub). It
      has no account names; it shows what the tracker did before the problem.</p>` : ''}
    </div>
    <div class="report-actions">
      <span class="dialog-message small" role="status">${esc(msg)}</span>
      ${d?.errors ? '<button type="button" class="chip" data-report-clear title="Forget the errors noted so '
        + 'far">Clear errors</button>' : ''}
      <button type="button" class="chip" data-report-copy ${d ? '' : 'disabled'}
        title="${d ? 'Copy the report to send it another way' : 'The report is not ready yet'}">Copy report</button>
      <button type="button" class="button" data-report-open ${d ? '' : 'disabled'}
        title="${d ? 'Open a filled-in issue in your browser' : 'The report is not ready yet'}">Open on GitHub</button>
    </div>
  </form>`;
}

/** The details a report can carry, with the tab that is open. */
const reportDetails = () => getJson(`/api/report?page=${encodeURIComponent(ui.tab || '')}`, 'the report details');

async function openReportDialog() {
  const dlg = $('#reportDialog');
  REPORT.data = null;
  REPORT.screenshot = false; // (one taken for an earlier report is not part of this one)
  renderReportDialog();
  dlg.showModal();
  try {
    REPORT.data = await reportDetails();
    renderReportDialog();
  } catch (err) {
    renderReportDialog(err.message);
  }
}

export function bindReport() {
  const dlg = $('#reportDialog');
  $('#reportButton').addEventListener('click', openReportDialog);
  dlg.addEventListener('input', (e) => {
    const k = e.target.dataset.reportField;
    if (k) REPORT[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
  });
  dlg.addEventListener('click', async (e) => {
    if (e.target === dlg) {
      dlg.close();
      return;
    }
    const msg = (text, ok) => showMessage(dlg.querySelector('.dialog-message'), text, ok ? 'good' : 'warn');
    if (e.target.closest('[data-report-open]')) {
      if (!REPORT.what.trim()) {
        msg('Please describe what happened first.', false);
        dlg.querySelector('[data-report-field="what"]').focus();
        return;
      }
      openExternal(issueUrl());
      msg('The issue opened in your browser. Check it and press Submit there.', true);
    } else if (e.target.closest('[data-report-screenshot]')) {
      // The dialog closes for Windows' snipping overlay, so it is not in the screenshot, and comes back once the window
      // has the focus again after the overlay took it. Its leaving is looked for from the start (the overlay can be
      // quicker than the tracker's answer); one that never takes the focus (it did not open) brings it back after
      // SNIP_WAIT all the same.
      let left = false;
      const leave = () => { left = true; };
      window.addEventListener('blur', leave, { once: true });
      dlg.close();
      try {
        await post('/api/screenshot', {});
      } catch (err) {
        window.removeEventListener('blur', leave);
        dlg.showModal();
        msg(err.message, false);
        return;
      }
      REPORT.screenshot = true;
      let wait = null;
      const back = () => {
        clearTimeout(wait);
        window.removeEventListener('blur', leave);
        window.removeEventListener('focus', back);
        if (dlg.open) return;
        dlg.showModal();
        msg('If you selected an area, it is copied: paste it into the issue with Ctrl+V.', true);
      };
      window.addEventListener('focus', back);
      wait = setTimeout(() => { if (!left) back(); }, SNIP_WAIT);
    } else if (e.target.closest('[data-report-open-log]')) {
      try {
        await post('/api/open-folder', { which: 'storage' });
      } catch (err) {
        msg(err.message, false);
      }
    } else if (e.target.closest('[data-report-copy]')) {
      const { title, body } = reportText();
      if (await copyText(`${title}\n\n${body}`)) msg('Copied.', true);
      else msg('Copying was blocked. Use Open on GitHub instead.', false);
    } else if (e.target.closest('[data-report-clear]')) {
      try {
        await post('/api/report/clear', {});
        forgetSentErrors(); // (errors that come from now on are new)
        REPORT.data = await reportDetails();
      } catch (err) {
        msg(err.message, false);
        return;
      }
      if (state) state.problems = 0;
      renderReportBadge();
      renderReportDialog('Cleared.');
    }
  });
}
