// Windows toast notifications via PowerShell and Windows.UI.Notifications. Title and text are passed as environment
// variables (never interpolated into the script) and XML-escaped.
// In the exe they are sent under the tracker's own app ID, and clicking one opens the tracker (host.mjs).
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { POWERSHELL, powershellArgs } from './system.mjs';
import { host } from '../../host.mjs';
import talk from '../../../desktop/talk.cjs';
import { APP_NAME, SECOND, TABS } from '../../../web/scripts/lib/constants.js';

// Toasts need a registered app identity; PowerShell's is there on Windows 10 and 11 when the tracker's isn't.
const POWERSHELL_APP_ID = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe';
export const SCRIPT = `
$ErrorActionPreference = 'Stop'
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] > $null
$t = [Security.SecurityElement]::Escape($env:RT_TITLE)
$b = [Security.SecurityElement]::Escape($env:RT_BODY)
$a = [Security.SecurityElement]::Escape($env:RT_ATTR)
$xml = New-Object Windows.Data.Xml.Dom.XmlDocument
$l = if ($env:RT_LAUNCH) { " activationType='protocol' launch='" + [Security.SecurityElement]::Escape($env:RT_LAUNCH) + "'" } else { '' }
$text = "<text>$t</text><text>$b</text><text placement='attribution'>$a</text>"
$xml.LoadXml("<toast$l><visual><binding template='ToastGeneric'>$text</binding></visual></toast>")
$toast = [Windows.UI.Notifications.ToastNotification]::new($xml)
if ($env:RT_TAG) { $toast.Tag = $env:RT_TAG }
if ($env:RT_EXPIRES) { $toast.ExpirationTime = [DateTimeOffset]::Parse($env:RT_EXPIRES) }
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($env:RT_APP).Show($toast)
`;

// What XML refuses: control characters, a surrogate with no partner, and the non-characters (U+FDD0 to U+FDEF, and
// U+FFFE and U+FFFF of every plane, the others being a pair of surrogates).
const PLANE_END = '[\\uD83F\\uD87F\\uD8BF\\uD8FF\\uD93F\\uD97F\\uD9BF\\uD9FF'
  + '\\uDA3F\\uDA7F\\uDABF\\uDAFF\\uDB3F\\uDB7F\\uDBBF\\uDBFF][\\uDFFE\\uDFFF]';
const BAD = new RegExp(`${PLANE_END}|[\\u0000-\\u001f\\u007f-\\u009f\\uFDD0-\\uFDEF\\uFFFE\\uFFFF]`
  + '|[\\uD800-\\uDBFF](?![\\uDC00-\\uDFFF])|(?<![\\uD800-\\uDBFF])[\\uDC00-\\uDFFF]', 'g');

/**
 * Text for a toast: what XML refuses taken out (BAD) and the rest cut to `max` characters without splitting an emoji.
 */
export const toastText = (text, max) => Array.from(String(text).replace(BAD, ' ')).slice(0, max).join('');

/** A toast's tag. Windows takes up to 64 characters, so a longer key becomes a hash of it (one key, one tag). */
const tagOf = (key) => (key.length > 64 ? createHash('sha1').update(key).digest('hex') : key);

/** The link a click opens: the tab it is about when the tab is one the page has, else the link as it is. */
const launchFor = (launch, tab) => (launch && TABS.includes(tab) ? `${launch}?tab=${tab}` : launch || '');

/** Shows a notification. Resolves to true if Windows accepted it. `run` and `system` are given by tests. */
export function showToast(title, body,
  { run = execFile, system = process.platform, tag = '', expires = null, tab = '' } = {}) {
  if (system !== 'win32') return Promise.resolve(false);
  const id = host.notificationIdentity();
  return new Promise((resolve) => {
    run(POWERSHELL, powershellArgs(SCRIPT), {
      windowsHide: true,
      timeout: 15 * SECOND,
      env: { ...process.env, RT_TITLE: toastText(title, 120), RT_BODY: toastText(body, 400),
        RT_ATTR: APP_NAME, RT_APP: id.appId || POWERSHELL_APP_ID, RT_LAUNCH: launchFor(id.launch, tab), RT_TAG: tagOf(tag),
        RT_EXPIRES: expires == null ? '' : new Date(expires).toISOString() },
    }, (err, out, stderr) => {
      if (err) console.log(`Notification not shown: ${talk.errorLine(stderr) || `exit ${err.code}`}`);
      resolve(!err);
    });
  });
}
