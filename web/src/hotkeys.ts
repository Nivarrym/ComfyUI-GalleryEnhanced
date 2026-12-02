/**
 * Keyboard shortcut helpers for the gallery's configurable mark shortcuts.
 *
 * Shortcuts are stored as `Modifier+KeyboardEvent.code` strings, e.g.
 * `Shift+KeyF` or `Shift+Backspace`. Matching uses `event.code`, so the
 * shortcut keeps working with non-Latin keyboard layouts.
 */

export interface HotkeyChord {
    code: string;
    ctrl: boolean;
    meta: boolean;
    alt: boolean;
    shift: boolean;
}

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'OS']);

const NAMED_CODES: Record<string, string> = {
    space: 'Space',
    backspace: 'Backspace',
    delete: 'Delete',
    del: 'Delete',
    esc: 'Escape',
    escape: 'Escape',
    enter: 'Enter',
    return: 'Enter',
    tab: 'Tab',
    up: 'ArrowUp',
    down: 'ArrowDown',
    left: 'ArrowLeft',
    right: 'ArrowRight',
    arrowup: 'ArrowUp',
    arrowdown: 'ArrowDown',
    arrowleft: 'ArrowLeft',
    arrowright: 'ArrowRight',
    home: 'Home',
    end: 'End',
    pageup: 'PageUp',
    pagedown: 'PageDown',
    insert: 'Insert',
    '[': 'BracketLeft',
    ']': 'BracketRight',
    ';': 'Semicolon',
    "'": 'Quote',
    ',': 'Comma',
    '.': 'Period',
    '/': 'Slash',
    '\\': 'Backslash',
    '-': 'Minus',
    '=': 'Equal',
    '`': 'Backquote',
};

const CODE_LABELS: Record<string, string> = {
    Space: 'Space',
    Backspace: 'Backspace',
    Delete: 'Delete',
    Escape: 'Esc',
    Enter: 'Enter',
    Tab: 'Tab',
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→',
    BracketLeft: '[',
    BracketRight: ']',
    Semicolon: ';',
    Quote: "'",
    Comma: ',',
    Period: '.',
    Slash: '/',
    Backslash: '\\',
    Minus: '-',
    Equal: '=',
    Backquote: '`',
};

function normalizeCode(token: string): string {
    if (/^Key[A-Z]$/i.test(token)) return `Key${token.slice(3).toUpperCase()}`;
    if (/^Digit\d$/.test(token)) return token;
    if (/^F\d{1,2}$/i.test(token)) return token.toUpperCase();
    const named = NAMED_CODES[token.toLowerCase()];
    if (named) return named;
    if (token.length === 1) {
        const upper = token.toUpperCase();
        if (/[A-Z]/.test(upper)) return `Key${upper}`;
        if (/[0-9]/.test(upper)) return `Digit${upper}`;
    }
    return token;
}

export function parseShortcut(value?: string | null): HotkeyChord | null {
    if (!value || typeof value !== 'string') return null;
    const tokens = value.split('+').map((token) => token.trim()).filter(Boolean);
    if (tokens.length === 0) return null;
    const chord: HotkeyChord = { code: '', ctrl: false, meta: false, alt: false, shift: false };
    for (const token of tokens) {
        switch (token.toLowerCase()) {
            case 'ctrl':
            case 'control':
                chord.ctrl = true;
                break;
            case 'cmd':
            case 'command':
            case 'meta':
            case 'win':
                chord.meta = true;
                break;
            case 'alt':
            case 'option':
                chord.alt = true;
                break;
            case 'shift':
                chord.shift = true;
                break;
            default:
                if (chord.code) return null;
                chord.code = normalizeCode(token);
        }
    }
    return chord.code ? chord : null;
}

/** Canonical shortcut string for a keydown event, or null for modifiers alone. */
export function shortcutFromEvent(event: KeyboardEvent): string | null {
    if (!event.code || MODIFIER_KEYS.has(event.key)) return null;
    const parts: string[] = [];
    if (event.ctrlKey) parts.push('Ctrl');
    if (event.metaKey) parts.push('Cmd');
    if (event.altKey) parts.push('Alt');
    if (event.shiftKey) parts.push('Shift');
    parts.push(event.code);
    return parts.join('+');
}

export function matchesShortcut(event: KeyboardEvent, value?: string | null): boolean {
    const chord = parseShortcut(value);
    if (!chord) return false;
    return event.code === chord.code
        && event.ctrlKey === chord.ctrl
        && event.metaKey === chord.meta
        && event.altKey === chord.alt
        && event.shiftKey === chord.shift;
}

export function shortcutLabel(value?: string | null): string {
    const chord = parseShortcut(value);
    if (!chord) return 'Not set';
    const parts: string[] = [];
    if (chord.ctrl) parts.push('Ctrl');
    if (chord.meta) parts.push('Cmd');
    if (chord.alt) parts.push('Alt');
    if (chord.shift) parts.push('Shift');
    parts.push(codeLabel(chord.code));
    return parts.join('+');
}

function codeLabel(code: string): string {
    if (/^Key[A-Z]$/.test(code)) return code.slice(3);
    if (/^Digit\d$/.test(code)) return code.slice(5);
    return CODE_LABELS[code] ?? code;
}
