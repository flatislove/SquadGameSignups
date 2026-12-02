import { apiFetch } from '../core/api.js';
import { tg } from '../core/telegram.js';
import { openModal, closeModal } from '../core/ui.js';

let venueLoadSeq = 0;

function normalizeVenuesList(response) {
    if (Array.isArray(response)) return response;
    if (Array.isArray(response?.venues)) return response.venues;
    return [];
}

function normalizeChatIdPayload(chatId) {
    const trimmed = String(chatId || '').trim();
    if (!trimmed) return null;
    if (/^-?\d+$/.test(trimmed)) {
        const parsed = Number.parseInt(trimmed, 10);
        return Number.isSafeInteger(parsed) ? parsed : trimmed;
    }
    return trimmed;
}

function resolveVenueKey(venue) {
    if (!venue || typeof venue !== 'object') return '';
    for (const field of ['id', 'venue_id', 'uuid', 'slug']) {
        const val = venue[field];
        if (val !== undefined && val !== null && String(val).trim() !== '') {
            return String(val).trim();
        }
    }
    return '';
}

function resolveVenueMapLink(venue) {
    if (!venue || typeof venue !== 'object') return '';
    for (const field of ['map_link', 'map_url', 'url', 'link']) {
        const val = venue[field];
        if (val !== undefined && val !== null && String(val).trim() !== '') {
            return String(val).trim();
        }
    }
    return '';
}

export async function initVenues() {
    const venueSelect = document.getElementById('venueSelect');
    const venueModal = document.getElementById('venueModal');
    const openVenueModalBtn = document.getElementById('open-venue-modal');
    const closeVenueModalBtn = document.getElementById('close-venue-modal');
    const venueForm = document.getElementById('venueForm');
    const chatSelect = document.getElementById('chatSelect');
    const venueHelperText = document.getElementById('venueHelperText');

    function getSelectedChatId() {
        return chatSelect ? String(chatSelect.value || '').trim() : '';
    }

    function updateVenueState() {
        const chatId = getSelectedChatId();
        const isValid = chatId !== '';

        if (venueSelect) {
            venueSelect.disabled = !isValid;
        }
        if (openVenueModalBtn) {
            openVenueModalBtn.disabled = !isValid;
            openVenueModalBtn.style.opacity = isValid ? '1' : '0.6';
            openVenueModalBtn.style.cursor = isValid ? 'pointer' : 'not-allowed';
        }
        if (venueHelperText) {
            if (isValid) {
                venueHelperText.style.display = 'none';
            } else {
                venueHelperText.style.display = 'block';
                venueHelperText.textContent = '⚠️ Сначала выберите группу';
            }
        }
    }

    async function loadVenues() {
        if (!venueSelect) return;
        const seq = ++venueLoadSeq;
        const chatId = getSelectedChatId();

        updateVenueState();

        if (!chatId) {
            venueSelect.value = '';
            venueSelect.innerHTML = '<option value="">-- Сначала выберите группу --</option>';
            return;
        }

        try {
            const url = `/api/venues?chat_id=${encodeURIComponent(chatId)}`;
            const response = await apiFetch(url);
            if (seq !== venueLoadSeq) return;
            const venues = normalizeVenuesList(response);

            venueSelect.innerHTML = '<option value="">-- Выберите площадку --</option>';
            venues.forEach((v) => {
                const venueKey = resolveVenueKey(v);
                if (!venueKey) return;
                const opt = document.createElement('option');
                opt.value = venueKey;
                opt.textContent = v.name || v.title || `Площадка #${venueKey}`;
                opt.dataset.mapLink = resolveVenueMapLink(v);
                venueSelect.appendChild(opt);
            });
        } catch (e) {
            if (seq !== venueLoadSeq) return;
            console.error('Failed to load venues:', e);
            venueSelect.innerHTML = '<option value="">Ошибка загрузки площадок</option>';
        }
    }

    updateVenueState();
    await loadVenues();

    if (!window.__venuesChatChangedBound) {
        window.__venuesChatChangedBound = true;
        window.addEventListener('activeChatChanged', async (event) => {
            const nextChatId = event?.detail?.chatId;
            if (chatSelect && nextChatId !== undefined && nextChatId !== null) {
                chatSelect.value = String(nextChatId);
            }
            updateVenueState();
            await loadVenues();
        });
    }

    if (chatSelect && !chatSelect.dataset.venuesBound) {
        chatSelect.dataset.venuesBound = 'true';
        chatSelect.addEventListener('change', async () => {
            await loadVenues();
        });
    }

    if (openVenueModalBtn && venueModal) {
        openVenueModalBtn.onclick = () => {
            const chatId = getSelectedChatId();
            if (!chatId) {
                tg?.showAlert?.('⚠️ Сначала выберите группу!');
                return;
            }
            openModal(venueModal);
        };
    }

    if (closeVenueModalBtn && venueModal) {
        closeVenueModalBtn.onclick = () => {
            closeModal(venueModal);
        };
    }

    if (venueModal && !venueModal.dataset.venuesBackdropBound) {
        venueModal.dataset.venuesBackdropBound = 'true';
        venueModal.addEventListener('click', (e) => {
            if (e.target === venueModal) {
                closeModal(venueModal);
            }
        });
    }

    if (venueForm) {
        let isSubmitting = false;
        const submitBtn = venueForm.querySelector('button[type="submit"]');

        venueForm.onsubmit = async (e) => {
            e.preventDefault();
            if (isSubmitting) return;

            const nameInput = document.getElementById('venueName');
            const mapLinkInput = document.getElementById('venueMapLink') || document.getElementById('venueMapUrl');
            const name = (nameInput?.value || '').trim();
            const mapLink = (mapLinkInput?.value || '').trim();
            const chatId = getSelectedChatId();
            const normalizedChatId = normalizeChatIdPayload(chatId);

            if (!chatId || normalizedChatId === null) {
                tg?.showAlert?.('⚠️ Сначала выберите группу!');
                return;
            }
            if (!name || !mapLink) {
                tg?.showAlert?.('⚠️ Заполните название и ссылку на карту');
                return;
            }

            isSubmitting = true;
            if (submitBtn) submitBtn.disabled = true;

            try {
                const res = await apiFetch('/api/venues', {
                    method: 'POST',
                    body: JSON.stringify({
                        chat_id: normalizedChatId,
                        name,
                        map_link: mapLink,
                    }),
                });

                const createdVenue = res?.venue || (res?.id || res?.venue_id ? res : null);
                const createdKey = resolveVenueKey(createdVenue);
                if (res?.success || createdVenue) {
                    tg?.showAlert?.('✅ Площадка успешно добавлена!');
                    closeModal(venueModal);
                    venueForm.reset();
                    await loadVenues();
                    if (createdKey && venueSelect) {
                        venueSelect.value = createdKey;
                    }
                }
            } catch (err) {
                tg?.showAlert?.(`❌ Ошибка: ${err?.message || 'Failed to fetch'}`);
            } finally {
                isSubmitting = false;
                if (submitBtn) submitBtn.disabled = false;
            }
        };
    }
}