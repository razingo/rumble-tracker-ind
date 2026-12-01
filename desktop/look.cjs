// The tracker's look, in one place: the colors, the two fonts and the sizes of text that more than one part of it
// uses. The page gets them as a style sheet the server writes from here (/styles/look.css, with each color as
// --<its name>); the launcher's pop-ups and the window program (desktop/popup.ps1, window.ps1) are handed them when
// they are started (RT_LOOK); the pages shown while the game data is read (server/gamedata.mjs) use the style sheet
// too. What only the page uses (the art of a card, a rarity's glow) stays in web/styles.
// It is with the launcher's files because the launcher needs it first, before anything is unpacked, and it uses
// nothing of Node's, so the server and the tests load it too.
'use strict';

const COLORS = {
  // the dark the page is built on, from the deepest up
  back: '#161a2e', // behind everything: the window before its page is there, and the pages shown meanwhile
  'panel-2': '#1b2036', // a pop-up, the title bar, the tray icon's menu
  panel: '#232842', // a card
  list: '#1a1e32', // a list that scrolls in a card
  track: '#151933', // a scroll bar's track, a recessed well
  line: '#3d4363',
  // text
  ink: '#f3ead6',
  muted: '#a9a6b8',
  warn: '#ff9a62',
  // a field to type in
  field: '#141831',
  'field-line': '#3a4066',
  // the gold of titles and of the main button (lightest first), its edge, the text on it, and the gold of lines
  'gold-1': '#ffe08a',
  'gold-2': '#f2b33d',
  'gold-3': '#b9721a',
  'gold-edge': '#5a3410',
  'on-gold': '#3a2208',
  'gold-line': '#665338',
  trim: '#c99a44',
  accent: '#f2b33d',
  // any other button (a chip): its two shades, its edge, and what it or a row is under the mouse
  'chip-top': '#343b60',
  'chip-low': '#272c4a',
  'chip-edge': '#4a5280',
  chip: '#2c3252',
  // the steel frame of a panel, a dialog and the pages shown while the game data is read: its sides, its lit top, its
  // dark bottom and the line inside it
  steel: '#56608a',
  'steel-high': '#7782ad',
  'steel-low': '#353c5c',
  'steel-in': '#1d2036',
  // the window's Close button under the mouse, as Windows has it
  'close-over': '#c42b1c',
};

// The fonts: what the page calls each and falls back to, and its file for a program that draws text itself (the
// files are in desktop/; the page has its own in web/fonts).
const FONTS = {
  display: { family: 'Lilita One', stack: '"Lilita One", "Trebuchet MS", system-ui, sans-serif', file: 'LilitaOne-Regular.ttf' },
  text: { family: 'Nunito', stack: '"Nunito", system-ui, -apple-system, "Segoe UI", sans-serif', file: 'Nunito-SemiBold.ttf' },
};

// The sizes of text, in the page's pixels (a point is 4/3 of one)
const SIZES = { text: 14, small: 12, title: 18, button: 15 };

/** The style sheet the page gets: every color, font and size as a name of the page's (--panel, --display, ...). */
function lookCss() {
  const lines = [
    ...Object.entries(COLORS).map(([name, value]) => `--${name}: ${value};`),
    ...Object.entries(FONTS).map(([name, font]) => `--${name}: ${font.stack};`),
    ...Object.entries(SIZES).map(([name, px]) => `--size-${name}: ${px}px;`),
  ];
  return `/* Written by the server from desktop/look.cjs: the look that the page shares with the tracker's pop-ups. */\n`
    + `:root {\n${lines.map((line) => `  ${line}`).join('\n')}\n}\n`;
}

/** What a PowerShell program is handed (RT_LOOK): the colors, and the sizes in points, as JSON. */
function lookForScripts() {
  const points = Object.fromEntries(Object.entries(SIZES).map(([name, px]) => [name, px * 0.75]));
  return JSON.stringify({ colors: COLORS, points });
}

module.exports = { COLORS, FONTS, SIZES, lookCss, lookForScripts };
