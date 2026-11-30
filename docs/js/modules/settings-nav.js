const SECTION_TITLES = {
    'closed-days': '🔒 Закрытие и правка дней',
    'community-actions': '⚡ Активности матча',
    venues: '📍 Площадки',
    players: '👥 Игроки',
    deposit: '💰 Депозит группы',
};

const DEFAULT_TITLE = '⚙️ Настройки';

export function openSettingsSection(sectionName, onOpenSection = null) {
    const menuCard = document.getElementById('settingsMenuCard');
    const titleEl = document.getElementById('settingsTitle');
    const panels = Array.from(document.querySelectorAll('.settings-section-panel[data-panel]'));

    if (!sectionName) {
        panels.forEach((p) => p.classList.remove('is-open'));
        menuCard?.classList.remove('is-hidden');
        if (titleEl) titleEl.textContent = DEFAULT_TITLE;
        window.scrollTo?.({ top: 0, behavior: 'instant' });
        if (typeof onOpenSection === 'function') onOpenSection(null);
        return;
    }

    menuCard?.classList.add('is-hidden');
    panels.forEach((p) => {
        p.classList.toggle('is-open', p.dataset.panel === sectionName);
    });

    if (titleEl) {
        titleEl.textContent = SECTION_TITLES[sectionName] || DEFAULT_TITLE;
    }

    window.scrollTo?.({ top: 0, behavior: 'instant' });
    if (typeof onOpenSection === 'function') onOpenSection(sectionName);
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