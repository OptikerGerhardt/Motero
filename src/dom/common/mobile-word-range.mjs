const word = character => !!character && /[\p{L}\p{N}\p{M}_]/u.test(character);
const punctuation = character => !!character && /[.,;:!?»”’"')\]]/u.test(character);
const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'word' }) : null;

// DOM Range and Intl.Segmenter offsets are UTF-16 code units, but word
// classification must see the complete code point, including astral letters.
const isHigh = unit => unit >= 0xd800 && unit <= 0xdbff;
const isLow = unit => unit >= 0xdc00 && unit <= 0xdfff;
const insideSurrogate = (text, offset) =>
    isHigh(text.charCodeAt(offset - 1)) && isLow(text.charCodeAt(offset));
const previousOffset = (text, offset) =>
    offset - (insideSurrogate(text, offset - 1) ? 2 : 1);
const characterAt = (text, offset) => {
    const point = text.codePointAt(offset);
    return point === undefined ? '' : String.fromCodePoint(point);
};

export function wordOffsets(text, offset, { interiorOnly = false, trailingPunctuation = true } = {}) {
    if (!Number.isInteger(offset) || offset < 0 || offset > text.length || insideSurrogate(text, offset)) return null;
    if (interiorOnly && (!word(characterAt(text, offset))
        || !word(characterAt(text, previousOffset(text, offset))))) return null;
    if (offset === text.length) offset = previousOffset(text, offset);
    const previous = previousOffset(text, offset);
    if (!word(characterAt(text, offset)) && word(characterAt(text, previous))) offset = previous;
    if (!word(characterAt(text, offset))) return null;
    let start = offset, end = offset + characterAt(text, offset).length;
    if (segmenter) {
        const segment = segmenter.segment(text).containing(offset);
        if (segment) { start = segment.index; end = segment.index + segment.segment.length; }
    } else {
        while (start > 0 && word(characterAt(text, previousOffset(text, start)))) {
            start = previousOffset(text, start);
        }
        while (end < text.length && word(characterAt(text, end))) {
            end += characterAt(text, end).length;
        }
    }
    // Intl.Segmenter may group Alpha.Beta, Alpha:Beta and decimal numbers.
    // During endpoint adjustment do not snap over these punctuation
    // boundaries into adjacent text; keep initial selection unchanged.
    if (interiorOnly) {
        const separator = /[.,:．，：٫٬]/u;
        for (let i = offset - 1; i >= start; i--) {
            if (separator.test(text[i])) { start = i + 1; break; }
        }
        for (let i = offset + 1; i < end; i++) {
            if (separator.test(text[i])) { end = i; break; }
        }
    }
    while (trailingPunctuation && punctuation(text[end])) end++;
    return [start, end];
}

// Joining only the containing paragraph preserves words split by inline emphasis.
// Bound work for malformed books with enormous paragraphs.
export function wordRange(caret, options) {
    const doc = caret.startContainer.ownerDocument, node = caret.startContainer;
    let root = node.parentElement?.closest('p,li,h1,h2,h3,h4,h5,h6,td,pre,blockquote') || node;
    let nodes = [], size = 0;
    if (root.nodeType === 3) nodes = [root];
    else {
        const walker = doc.createTreeWalker(root, 4);
        while (walker.nextNode()) {
            nodes.push(walker.currentNode); size += walker.currentNode.length;
            if (nodes.length > 256 || size > 20000) { nodes = [node]; break; }
        }
    }
    let offset = caret.startOffset;
    for (const item of nodes) { if (item === node) break; offset += item.length; }
    const bounds = wordOffsets(nodes.map(n => n.textContent).join(''), offset, options);
    if (!bounds) return null;
    const range = doc.createRange();
    for (let side = 0; side < 2; side++) {
        let remaining = bounds[side];
        for (const item of nodes) {
            if (remaining <= item.length) {
                if (side === 0) range.setStart(item, remaining); else range.setEnd(item, remaining);
                break;
            }
            remaining -= item.length;
        }
    }
    return range;
}
