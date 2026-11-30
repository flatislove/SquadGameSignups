/**
 * docs/js/core/ui.js
 * Common UI utilities: HTML escaping, modal opening/closing.
 */

const HTML_ESCAPE_MAP = Object.freeze({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;'
});

export function escapeHtml(value) {
    if (value == null) return '';
    return String(value).replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch]);
}

function resolveModalElement(idOrEl) {
    if (!idOrEl) return null;
    if (typeof idOrEl === 'string') {
        const cleanId = idOrEl.trim();
        if (!cleanId || typeof document === 'undefined') return null;
        return document.getElementById(cleanId);
    }
    if (typeof Element !== 'undefined' && idOrEl instanceof Element) {
        return idOrEl;
    }
    return null;
}

export function openModal(idOrEl) {
    const el = resolveModalElement(idOrEl);
    if (!el) return;
    el.classList.add('is-open');
    el.style.display = 'flex';
    el.setAttribute('aria-hidden', 'false');
}

export function closeModal(idOrEl) {
    const el = resolveModalElement(idOrEl);
    if (!el) return;
    el.classList.remove('is-open');
    el.style.display = 'none';
    el.setAttribute('aria-hidden', 'true');
}