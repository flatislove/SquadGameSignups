/**
 * docs/js/core/ui.js
 * Common UI utilities: HTML escaping, modal opening/closing.
 */

const HTML_ESCAPE_MAP = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;'
};

export function escapeHtml(value) {
    if (value == null) return '';
    return String(value).replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch]);
}

function resolveModalElement(idOrEl) {
    if (!idOrEl) return null;
    if (typeof idOrEl === 'string') {
        return document.getElementById(idOrEl);
    }
    return idOrEl instanceof Element ? idOrEl : null;
}

export function openModal(idOrEl) {
    const el = resolveModalElement(idOrEl);
    if (!el) return;
    el.classList.add('is-open');
    el.style.display = 'flex';
}

export function closeModal(idOrEl) {
    const el = resolveModalElement(idOrEl);
    if (!el) return;
    el.classList.remove('is-open');
    el.style.display = 'none';
}