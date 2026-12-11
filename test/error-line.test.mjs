// The reason a script failed, as one line for the log (desktop/talk.cjs): Windows PowerShell writes its errors to a
// redirected output as XML (CLIXML) when it was given the script encoded, and as plain text otherwise.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import talk from '../desktop/talk.cjs';

const { errorLine } = talk;
const xml = (...records) => `#< CLIXML\r\n<Objs Version="1.1.0.1" xmlns="http://schemas.microsoft.com/powershell/2004/04">${
  records.join('')}</Objs>`;
const error = (text) => `<S S="Error">${text}_x000D__x000A_</S>`;
const PROGRESS = '<Obj S="progress" RefId="0"><MS><PR N="Record"><AV>Preparing modules for first use.</AV></PR></MS></Obj>';
const AT = [error('At line:1 char:32'), error('+ ... nce=\'Stop\'; throw'), error('    + CategoryInfo          : OperationStopped')];

test('the first error message, without the XML, the command\'s name and where it was', () => {
  assert.equal(errorLine(xml(PROGRESS, '<S S="warning">The generated type defines no public methods.</S>',
    error('Add-Type : Cannot add type. The type name \'RtWin\' already exists.'), ...AT)),
  'Cannot add type. The type name \'RtWin\' already exists.');
});

test('a message wrapped over lines is put together, with its signs as they were', () => {
  assert.equal(errorLine(xml(error('The platform is unavailable: a long explanation past the width of the console '),
    error('so that it wraps &lt;&amp;&gt; onto a second line, Zoë.'), ...AT)),
  'The platform is unavailable: a long explanation past the width of the console so that it wraps <&> onto a second line, Zoë.');
});

test('plain error text gives its first message too, and no error gives nothing', () => {
  assert.equal(errorLine('Exception calling "Show" with "1" argument(s): "No such app."\r\nAt line:9 char:1\r\n+ x\r\n'),
    'Exception calling "Show" with "1" argument(s): "No such app."');
  for (const none of ['', undefined, '#< CLIXML\r\n', xml(PROGRESS)]) assert.equal(errorLine(none), '', String(none));
  assert.equal(errorLine('x'.repeat(900)).length, 300);
  // (the header alone is written before text that is not XML)
  assert.equal(errorLine('#< CLIXML\r\nSomething went wrong'), 'Something went wrong');
});
