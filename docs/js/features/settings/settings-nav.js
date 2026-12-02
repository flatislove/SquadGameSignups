const SECTION_TITLES = {
    'closed-days': '🔒 Закрытие и правка дней',
    'community-actions': '⚡ Активности матча',
    scoreboard: '📺 Табло',
    venues: '📍 Площадки',
    players: '👥 Игроки',
    deposit: '💰 Депозит группы',
};

const DEFAULT_TITLE = '⚙️ Настройки';

function normalizeSectionName(rawSection) {
    const cleaned = String(rawSection ?? '').trim().toLowerCase();
    return SECTION_TITLES[cleaned] ? cleaned : '';
}

function getSectionFromUrl() {
    try {
        const searchParams = new URLSearchParams(window.location.search);
        const fromQuery = normalizeSectionName(
            searchParams.get('section') || searchParams.get('tab') || searchParams.get('panel')
        );
        if (fromQuery) return fromQuery;

        const hash = String(window.location.hash || '').replace(/^#/, '');
        if (!hash) return '';
        const hashParams = new URLSearchParams(hash.startsWith('section=') ? hash : `section=${hash}`);
        return normalizeSectionName(
            hashParams.get('section') || hashParams.get('tab') || hashParams.get('panel')
        );
    } catch (_) {
        return '';
    }
}

function syncSectionQueryParam(sectionName) {
    try {
        const url = new URL(window.location.href);
        if (sectionName) {
            url.searchParams.set('section', sectionName);
        } else {
            url.searchParams.delete('section');
        }
        window.history?.replaceState?.(null, '', url.toString());
    } catch (_) {}
}

export function openSettingsSection(sectionName, onOpenSection = null, { updateUrl = true } = {}) {
    const normalized = normalizeSectionName(sectionName);
    const menuCard = document.getElementById('settingsMenuCard');
    const titleEl = document.getElementById('settingsTitle');
    const panels = Array.from(document.querySelectorAll('.settings-section-panel[data-panel]'));

    if (!normalized) {
        panels.forEach((p) => p.classList.remove('is-open'));
        menuCard?.classList.remove('is-hidden');
        if (titleEl) titleEl.textContent = DEFAULT_TITLE;
        if (updateUrl) syncSectionQueryParam('');
        window.scrollTo?.({ top: 0, behavior: 'instant' });
        if (typeof onOpenSection === 'function') onOpenSection(null);
        return;
    }

    menuCard?.classList.add('is-hidden');
    panels.forEach((p) => {
        p.classList.toggle('is-open', String(p.dataset.panel || '').trim().toLowerCase() === normalized);
    });

    if (titleEl) {
        titleEl.textContent = SECTION_TITLES[normalized] || DEFAULT_TITLE;
    }

    if (updateUrl) syncSectionQueryParam(normalized);
    window.scrollTo?.({ top: 0, behavior: 'instant' });
    if (typeof onOpenSection === 'function') onOpenSection(normalized);
}

export function bindMenuNavigation(onOpenSection = null) {
    const menuList = document.getElementById('settingsMenuList');
    if (menuList && !menuList.dataset.navBound) {
        menuList.dataset.navBound = 'true';
        menuList.addEventListener('click', (e) => {
            const btn = e.target.closest('.settings-menu-btn[data-section]');
            if (!btn) return;
            openSettingsSection(btn.dataset.section, onOpenSection);
        });
    }

    document.querySelectorAll('[data-back-to-menu]').forEach((btn) => {
        if (btn.dataset.navBound) return;
        btn.dataset.navBound = 'true';
        btn.addEventListener('click', () => openSettingsSection(null, onOpenSection));
    });

    const initialSection = getSectionFromUrl();
    if (initialSection) {
        openSettingsSection(initialSection, onOpenSection, { updateUrl: false });
    }
}

export function ensureDepositMenuButton() {
    const menuList = document.getElementById('settingsMenuList');
    if (!menuList || menuList.querySelector('[data-section="deposit"]')) return;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'settings-menu-btn';
    btn.dataset.section = 'deposit';
    btn.innerHTML = '<span>💰 Депозит группы</span><span class="settings-menu-arrow">›</span>';
    menuList.insertBefore(btn, menuList.firstChild);
}

export function ensureScoreboardMenuButton() {
    const menuList = document.getElementById('settingsMenuList');
    if (!menuList || menuList.querySelector('[data-section="scoreboard"]')) return;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'settings-menu-btn';
    btn.dataset.section = 'scoreboard';
    btn.innerHTML = '<span>📺 Табло</span><span class="settings-menu-arrow">›</span>';

    const communityBtn = menuList.querySelector('[data-section="community-actions"]');
    if (communityBtn) {
        communityBtn.insertAdjacentElement('afterend', btn);
    } else {
        menuList.appendChild(btn);
    }
}