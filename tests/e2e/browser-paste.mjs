// A paste step, run for real in the server's browser: pasted into an editor
// that handles a paste itself (it hears the text as text/plain), into a field
// that does not (the text is put in, as the browser's own paste does), at
// whatever has the caret when no target is named, and with a hidden value.
// The page is one of its own (a data: URL) that says what it was given, so
// nothing reaches the internet; each "see" checks what it says.
import { runBoard, serverCheck } from './harness.mjs';

const page = encodeURIComponent(
    `<body style="font:16px system-ui;margin:20px">
<div id=ed contenteditable style="min-height:60px;border:1px solid #333"><p>Notes</p></div>
<p id=out>Nothing pasted</p>
<label>Name <input id=who></label>
<p id=said>No name</p>
<script>
ed.addEventListener('paste', (e) => { e.preventDefault(); out.textContent = 'pasted ' + e.clipboardData.getData('text/plain') + ' as ' + e.clipboardData.types.join(); });
who.addEventListener('input', () => { said.textContent = 'name is ' + who.value; });
</script></body>`,
).replace(/'/g, '%27'); // (in a PHP string)

const STEPS = [
    { do: 'open', url: `data:text/html,${page}` },
    // Words in an editor, clicked first; the editor takes it itself
    { do: 'paste', target: 'Notes', text: 'https://example.com/' },
    { do: 'see', target: 'pasted https://example.com/ as text/plain' },
    // A field that leaves it to the browser: put in
    { do: 'paste', target: 'Name', text: 'Ada' },
    { do: 'see', target: 'name is Ada' },
    // Where the caret is now, with a hidden value
    { do: 'paste', text: ' {{surname}}' },
    { do: 'see', target: 'name is Ada Lovelace' },
];

await runBoard(
    '/checks',
    async (board) => {
        const { state, failed, done } = await serverCheck(
            board,
            'Paste',
            STEPS,
            [{ name: 'surname', value: 'Lovelace' }],
        );
        board.check(
            `every step went through${failed ? ` (failed at ${failed})` : ''}`,
            state === 'passed' && done === STEPS.length,
            `${done} of ${STEPS.length}`,
        );
    },
    { canvas: false },
);
