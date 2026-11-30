import test from 'node:test';
import assert from 'node:assert/strict';
import { wordOffsets, wordRange } from '../../src/dom/common/mobile-word-range.mjs';

test('mobile word selection retains accents and attached sentence punctuation', () => {
    const text = 'Die Urteilskraft.» Danach';
    const [start,end] = wordOffsets(text,8);
    assert.equal(text.slice(start,end),'Urteilskraft.»');
});
test('adjacent punctuation does not swallow the following word', () => {
    const text = 'alpha,beta';
    const [start,end] = wordOffsets(text,2);
    assert.equal(text.slice(start,end),'alpha,');
});
test('blank lines and standalone punctuation are not text selections', () => {
    assert.equal(wordOffsets('   ',1),null);
    assert.equal(wordOffsets('…',0),null);
});
test('CJK selection uses language-aware segmentation instead of an entire paragraph', () => {
    const text = '你好世界。后面';
    const [start,end] = wordOffsets(text,2);
    assert.equal(text.slice(start,end),'世界');
});

test('resize snaps the interior of a word without swallowing a following punctuation mark', () => {
    const options = { interiorOnly: true, trailingPunctuation: false };
    assert.deepEqual(wordOffsets('Autonomie,', 4, options), [0, 9]);
    assert.equal(wordOffsets('Autonomie,', 9, options), null);
    assert.equal(wordOffsets('Autonomie,', 10, options), null);
});

test('resize keeps every caret at adjacent punctuation rather than snapping into either word', () => {
    const options = { interiorOnly: true, trailingPunctuation: false };
    for (const separator of [',', '.)', '…', '—', '?!', '»', '。']) {
        const text = 'Alpha' + separator + 'Beta';
        for (let i = 5; i <= 5 + separator.length; i++) {
            assert.equal(wordOffsets(text, i, options), null, text + ' @ ' + i);
        }
        assert.deepEqual(wordOffsets(text, 2, options), [0, 5]);
        assert.deepEqual(wordOffsets(text, 6 + separator.length, options),
            [5 + separator.length, text.length]);
    }
});

test('EPUB resize maps word interiors across inline emphasis but leaves punctuation carets untouched', () => {
    // Minimal DOM Range/TreeWalker test double: separate text nodes model
    // <p>Au<em>tono</em>mie<em>,”</em>Danach</p>.
    const chunks = ['Au', 'tono', 'mie', ',”', 'Danach'];
    const root = { nodeType: 1 };
    const doc = {
        createTreeWalker(element, whatToShow) {
            assert.equal(element, root);
            assert.equal(whatToShow, 4);
            let index = -1;
            return {
                nextNode() { return nodes[++index] ?? null; },
                get currentNode() { return nodes[index]; },
            };
        },
        createRange() {
            return {
                setStart(node, offset) { this.startContainer = node; this.startOffset = offset; },
                setEnd(node, offset) { this.endContainer = node; this.endOffset = offset; },
            };
        },
    };
    const nodes = chunks.map(text => ({
        nodeType: 3, length: text.length, textContent: text,
        ownerDocument: doc, parentElement: { closest: () => root },
    }));
    const options = { interiorOnly: true, trailingPunctuation: false };
    const at = (index, offset, opts = options) =>
        wordRange({ startContainer: nodes[index], startOffset: offset }, opts);
    for (const [index, offset] of [[0, 1], [0, 2], [1, 0], [1, 2], [2, 0], [2, 1]]) {
        const range = at(index, offset);
        assert.equal(range.startContainer, nodes[0]);
        assert.equal(range.startOffset, 0);
        assert.equal(range.endContainer, nodes[2]);
        assert.equal(range.endOffset, 3);
    }
    // Both DOM representations of an identical inter-node caret must
    // retain the same unsnapped boundary, including between punctuation.
    for (const [index, offset] of [[2, 3], [3, 0], [3, 1], [3, 2], [4, 0]]) {
        assert.equal(at(index, offset), null, index + ':' + offset);
    }
    const next = at(4, 2);
    // At a text-node seam, the end of the preceding node represents the
    // same DOM text boundary as offset zero of the following node.
    assert.equal(next.startContainer, nodes[3]);
    assert.equal(next.startOffset, 2);
    assert.equal(next.endContainer, nodes[4]);
    assert.equal(next.endOffset, 6);
    // Initial selection, unlike resize, retains the attached punctuation.
    const initial = at(1, 2, {});
    assert.equal(initial.endContainer, nodes[3]);
    assert.equal(initial.endOffset, 2);
});

test('resize does not snap across a period or colon that Intl.Segmenter joins', () => {
    const options = { interiorOnly: true, trailingPunctuation: false };
    for (const separator of ['.', ':', '．', '：']) {
        const text = 'Alpha' + separator + 'Beta';
        assert.deepEqual(wordOffsets(text, 2, options), [0, 5], text);
        assert.equal(wordOffsets(text, 5, options), null, text);
        assert.equal(wordOffsets(text, 6, options), null, text);
        assert.deepEqual(wordOffsets(text, 7, options), [6, 10], text);
    }
    // Keep language-aware initial selection and ordinary contractions intact.
    assert.equal('Alpha.Beta'.slice(...wordOffsets('Alpha.Beta', 2)), 'Alpha.Beta');
    assert.equal('l’amour'.slice(...wordOffsets('l’amour', 4, options)), 'l’amour');
});

test('resize exposes numeric comma and decimal/grouping punctuation without changing initial selection', () => {
    const options = { interiorOnly: true, trailingPunctuation: false };
    for (const separator of [',', '，', '٫', '٬']) {
        const text = '12' + separator + '345';
        assert.deepEqual(wordOffsets(text, 1, options), [0, 2], text);
        assert.equal(wordOffsets(text, 2, options), null, text);
        assert.equal(wordOffsets(text, 3, options), null, text);
        assert.deepEqual(wordOffsets(text, 4, options), [3, 6], text);
        // Initial selection still uses the locale-aware numeric segment.
        assert.equal(text.slice(...wordOffsets(text, 1)), text);
    }
});

test('supplementary letters retain UTF-16 DOM offsets during selection and resize', () => {
    const options = { interiorOnly: true, trailingPunctuation: false };
    const first = '𐐀𐐁', second = '𐐂𐐃';
    const text = first + ',' + second;
    assert.deepEqual(wordOffsets(text, 0), [0, 5]);
    assert.deepEqual(wordOffsets(text, 2, options), [0, 4]);
    assert.equal(wordOffsets(text, 4, options), null);
    assert.equal(wordOffsets(text, 5, options), null);
    assert.deepEqual(wordOffsets(text, 7, options), [5, 9]);
    assert.deepEqual(wordOffsets(second, second.length), [0, 4]);
    // A caret adjacent to a supplementary letter is a word interior,
    // but no selection should be generated inside a surrogate pair.
    for (const offset of [1, 3]) {
        assert.deepEqual(wordOffsets('a𐐀b', offset, options), [0, 4]);
    }
    assert.equal(wordOffsets('a𐐀b', 2, options), null);
    assert.equal(wordOffsets('a😀b', 1, options), null);
    assert.equal(wordOffsets('a😀b', 3, options), null);
});
