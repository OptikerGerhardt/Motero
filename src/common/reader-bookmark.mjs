// The Bookmark tag is the canonical marker. Older notes using a localized
// comment prefix remain discoverable without rewriting their user data.
export const BOOKMARK_TAG = 'Bookmark';
export const isLegacyReaderBookmark = annotation => annotation?.type === 'note'
    && /^(?:Lesezeichen|Bookmark)\s*·\s*/i.test(annotation.comment || '');
export const hasBookmarkTag = annotation => annotation?.type === 'note'
    && Array.isArray(annotation.tags)
    && annotation.tags.some(tag => String(tag?.name ?? tag ?? '').trim().toLowerCase() === 'bookmark');
export const isReaderBookmark = annotation => annotation?.type === 'note'
    && (hasBookmarkTag(annotation) || isLegacyReaderBookmark(annotation));
export const removeLegacyBookmarkPrefix = comment =>
    String(comment || '').replace(/^(?:Lesezeichen|Bookmark)\s*·\s*/i, '');
export const bookmarkColor = annotation =>
    /^#[0-9a-f]{6}$/i.test(annotation?.color || '') ? annotation.color : '#000000';
// A generated marker may be deleted on a second corner tap. Match the
// timestamp against the annotation creation date, not a loose date regex:
// comments containing user text must always be preserved.
export function isGeneratedBookmarkComment(annotation, locale) {
    if (!isReaderBookmark(annotation)) return false;
    const comment = String(annotation.comment || '').trim().replace(/\s+/g, ' ');
    if (!/^(?:Lesezeichen|Bookmark)\s*·\s*/i.test(comment)) return false;
    const date = new Date(annotation.dateCreated);
    if (!Number.isFinite(date.getTime())) return false;
    const languages = [...new Set([locale, 'de-DE', 'en-US', 'en-GB'].filter(Boolean))];
    // Creation and comment formatting can straddle a minute boundary.
    for (const language of languages) {
        for (const delta of [-60000, 0, 60000]) {
            const formatted = new Intl.DateTimeFormat(language,
                { dateStyle: 'short', timeStyle: 'short' }).format(new Date(date.getTime() + delta));
            if (comment === (String(annotation.comment || '').match(/^\s*(Lesezeichen|Bookmark)/i)?.[1] + ' · ' + formatted)
                    .replace(/\s+/g, ' ')) return true;
        }
    }
    return false;
}

// Decide whether the corner shortcut may delete its marker. Untouched
// bookmark-only notes are disposable; edited notes and other tags are not.
export function bookmarkToggleOff(annotation, locale) {
    const tags = (annotation?.tags || []).filter(
        tag => String(tag?.name ?? tag).trim().toLowerCase() !== 'bookmark');
    if (tags.length === 0 && isGeneratedBookmarkComment(annotation, locale)) {
        return { delete: true };
    }
    return {
        delete: false,
        changes: {
            tags,
            comment: isLegacyReaderBookmark(annotation)
                ? removeLegacyBookmarkPrefix(annotation.comment)
                : annotation.comment
        }
    };
}

export const DEFAULT_BOOKMARK_COLOR = '#ffd400';
export const BOOKMARK_FLAG_WIDTH = 44;
export const BOOKMARK_FLAG_HEIGHT = 34;
export const EPUB_BOOKMARK_FLAG_HEIGHT = 38;
export const PDF_BOOKMARK_FLAG_VIEWBOX = '0 0 14 20';
export const PDF_BOOKMARK_FLAG_PATH = 'M0 0h14v20l-7-4.5-7 4.5z';
export const PDF_BOOKMARK_FLAG_ASPECT = 14 / 20;
export const PDF_BOOKMARK_READING_HEIGHT = BOOKMARK_FLAG_WIDTH / PDF_BOOKMARK_FLAG_ASPECT;
export const BOOKMARK_FLAG_PATH = 'M0 0h24v16l-12-4.4L0 16z';

// Reading flags use the screen edge. A spread can also limit a flag to its page.
export function bookmarkFrameAnchor(viewport, frame = viewport, width = BOOKMARK_FLAG_WIDTH) {
    return {
        left: Math.max(viewport.left, Math.min(viewport.right - 32, frame.right) - width),
        top: viewport.top,
    };
}

export function bookmarkFlagContains(anchor, x, y) {
    if (!anchor) return false;
    const width = anchor.width ?? BOOKMARK_FLAG_WIDTH;
    const height = anchor.height ?? BOOKMARK_FLAG_HEIGHT;
    const slop = Math.min(6, width / 4);
    return x >= anchor.left - slop && x <= anchor.left + width + slop
        && y >= anchor.top - slop && y <= anchor.top + height + slop;
}

// Stable PDF-page corner in viewport coordinates, independent of saved note rects.
export function bookmarkFlagRect(viewport) {
    const scale = viewport.scale || 1;
    const right = viewport.width - Math.min(16 * scale, viewport.width / 4);
    const width = Math.min(17.5 * scale, right, viewport.height * PDF_BOOKMARK_FLAG_ASPECT);
    return [right - width, 0, right, width / PDF_BOOKMARK_FLAG_ASPECT];
}

// Reserved system-bar space remains safe even while chrome is hidden.
export function readerIndicatorPosition(viewport, insets = {}, size = 34) {
    // Android may deliver hidden-bar insets after the first rendered frame.
    const gap=Math.max(24,Number(insets.top)||0,Number(insets.right)||0)+8;
    return {top:viewport.top+Math.min(gap,Math.max(0,viewport.height-size-12)),
        left:viewport.left+Math.max(12,viewport.width-gap-size)};
}

export function readerBookmarkCorner(viewport, insets, x, y) {
    const flag=readerIndicatorPosition(viewport,insets);
    return x>=viewport.left+viewport.width/2 && x<=viewport.left+viewport.width
        && y>=viewport.top && y<=Math.min(viewport.top+viewport.height,
            Math.max(viewport.top+viewport.height/11,flag.top+34));
}
