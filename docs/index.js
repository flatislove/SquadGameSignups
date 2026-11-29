const tg = window.Telegram?.WebApp;
if (tg) {
    tg.ready?.();
    tg.expand?.();
}

const user = tg?.initDataUnsafe?.user;
const userId = user ? user.id : null;

function extractReceiptId() {
    const q = new URLSearchParams(window.location.search);
    const h = window.location.hash.startsWith("#")
        ? new URLSearchParams(window.location.hash.slice(1))
        : new URLSearchParams();

    const direct = (
        q.get("receipt_id") ||
        h.get("receipt_id") ||
        q.get("receiptId") ||
        h.get("receiptId") ||
        ""
    ).trim();
    if (direct) {
        return direct.startsWith("receipt_") ? direct.slice("receipt_".length).trim() : direct;
    }

    const startParam = (
        q.get("startapp") ||
        h.get("tgWebAppStartParam") ||
        tg?.initDataUnsafe?.start_param ||
        ""
    ).trim();

    if (startParam.startsWith("receipt_")) {
        return startParam.slice("receipt_".length).trim();
    }
    return "";
}

function getOrCreateReceiptContainer() {
    let box = document.getElementById("receipt-container");
    if (!box) {
        box = document.createElement("div");
        box.id = "receipt-container";
        box.style.marginTop = "16px";
        box.style.padding = "12px";
        box.style.borderRadius = "10px";
        box.style.background = "rgba(255, 255, 255, 0.06)";
        const anchor = document.getElementById("status-container") || document.body;
        if (anchor === document.body) {
            document.body.appendChild(box);
        } else {
            anchor.insertAdjacentElement("afterend", box);
        }
    }
    return box;
}

function escapeHtml(val) {
    return String(val ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function readFieldValue(...ids) {
    for (const id of ids) {
        const el = document.getElementById(id);
        if (el && el.value !== undefined) {
            return String(el.value).trim();
        }
    }
    return "";
}

async function loadReceiptView(receiptId) {
    const box = getOrCreateReceiptContainer();
    box.style.display = "block";
    box.innerHTML = "<p>Загрузка чека...</p>";

    try {
        const res = await fetch(`/api/receipts/${encodeURIComponent(receiptId)}`);
        const data = await res.json();

        if (!res.ok) {
            box.innerHTML = `<p>❌ ${escapeHtml(data.detail || "Чек не найден")}</p>`;
            return;
        }

        const rec = data.receipt || {};
        const headerHtml = `
            <div><strong>${data.is_valid ? "✅ Чек валиден" : "❌ Чек не прошёл проверку"}</strong></div>
            <div>💰 Сумма: <strong>${escapeHtml(rec.amount ?? "—")} ₸</strong></div>
            <div>👤 Получатель: <strong>${escapeHtml(rec.recipient || "—")}</strong></div>
            <div>🧾 № чека: <strong>${escapeHtml(rec.receipt_number || "—")}</strong></div>
            <div>🕒 Дата: <strong>${escapeHtml(rec.paid_at || "—")}</strong></div>
        `;

        let errorsHtml = "";
        if (Array.isArray(data.errors) && data.errors.length > 0) {
            const items = data.errors.map((e) => `<li>${escapeHtml(e.message)}</li>`).join("");
            errorsHtml = `<div style="margin-top:8px;"><strong>Причины:</strong><ul>${items}</ul></div>`;
        }

        let gamesHtml = "";
        if (data.is_valid && Array.isArray(data.eligible_games)) {
            gamesHtml = data.eligible_games
                .map((game) => {
                    const players = Array.isArray(game.unpaid_players) ? game.unpaid_players : [];
                    const buttons = players.length
                        ? players
                              .map(
                                  (p) => `
                            <button
                                type="button"
                                class="mark-paid-btn"
                                data-receipt-id="${escapeHtml(rec.receipt_id || receiptId)}"
                                data-game-id="${escapeHtml(game.game_id)}"
                                data-signup-id="${escapeHtml(p.signup_id)}"
                                style="display:block;width:100%;margin-top:6px;padding:8px 10px;cursor:pointer;"
                            >
                                Отметить оплату: ${escapeHtml(p.display_name)}
                            </button>`
                              )
                              .join("")
                        : "<div>Нет неоплаченных участников</div>";

                    return `
                        <div style="margin-top:12px;padding-top:10px;border-top:1px solid rgba(255,255,255,0.12);">
                            <div><strong>🏐 ${escapeHtml(game.title)}</strong> (${escapeHtml(game.price)} ₸)</div>
                            ${buttons}
                        </div>`;
                })
                .join("");
        }

        box.innerHTML = headerHtml + errorsHtml + gamesHtml;

        box.querySelectorAll(".mark-paid-btn").forEach((btn) => {
            btn.addEventListener("click", async () => {
                btn.disabled = true;
                const payload = {
                    receipt_id: btn.getAttribute("data-receipt-id"),
                    game_id: btn.getAttribute("data-game-id"),
                    signup_id: btn.getAttribute("data-signup-id"),
                };
                try {
                    const payRes = await fetch("/api/receipts/mark-paid", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify(payload),
                    });
                    const payData = await payRes.json();
                    if (!payRes.ok) {
                        const msg = payData.detail || "Не удалось отметить оплату";
                        tg?.showAlert ? tg.showAlert(msg) : alert(msg);
                        btn.disabled = false;
                        return;
                    }
                    const okMsg = `✅ Оплата отмечена: ${payData.player_name} (${payData.paid_amount} ₸)`;
                    tg?.showAlert ? tg.showAlert(okMsg) : alert(okMsg);
                    loadReceiptView(receiptId);
                    if (userId) fetchStatus(userId);
                } catch (err) {
                    console.error("Ошибка отметки оплаты:", err);
                    tg?.showAlert
                        ? tg.showAlert("Ошибка соединения при отметке оплаты")
                        : alert("Ошибка соединения при отметке оплаты");
                    btn.disabled = false;
                }
            });
        });
    } catch (e) {
        console.error("Ошибка загрузки чека:", e);
        box.innerHTML = "<p>❌ Не удалось загрузить данные чека</p>";
    }
}

document.addEventListener("DOMContentLoaded", () => {
    const receiptId = extractReceiptId();
    if (receiptId) {
        const userInfoEl = document.getElementById("user-info");
        if (userInfoEl) {
            userInfoEl.innerText = user?.first_name
                ? `Привет, ${user.first_name}! Проверка чека`
                : "Проверка чека";
        }
        loadReceiptView(receiptId);
        if (userId) {
            fetchStatus(userId);
            loadAdminChats();
        }
        return;
    }

    if (!userId) {
        document.getElementById("user-info").innerText = "Ошибка: не удалось определить пользователя.";
        return;
    }

    document.getElementById("user-info").innerText = `Привет, ${user.first_name || 'Игрок'}!`;

    // Загружаем статус записи на игру
    fetchStatus(userId);

    // Проверяем, является ли пользователь админом, чтобы показать вкладку создания анонса
    loadAdminChats();
});

// --- ПЕРЕКЛЮЧЕНИЕ ВКЛАДОК ---
function switchTab(tab) {
    document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));

    if (tab === 'signup') {
        document.getElementById('signupSection').classList.add('active');
        event.target.classList.add('active');
    } else {
        document.getElementById('createSection').classList.add('active');
        event.target.classList.add('active');
        loadAdminChats();
    }
}

// --- ЛОГИКА ЗАПИСИ НА ИГРУ ---
async function fetchStatus(userId) {
    try {
        const response = await fetch(`/api/user-status?user_id=${userId}`);
        const data = await response.json();

        const statusContainer = document.getElementById("status-container");
        const statusText = document.getElementById("status-text");
        const paymentText = document.getElementById("payment-text");
        const actionBtn = document.getElementById("action-btn");

        if (!statusContainer) return;

        statusContainer.style.display = "block";
        statusText.innerText = data.message;
        paymentText.innerText = data.payment_text || "";

        if (data.status === "not_registered") {
            actionBtn.style.display = "block";
            actionBtn.innerText = "Записаться";
            actionBtn.onclick = () => registerUser(userId);
        } else {
            actionBtn.style.display = "none";
        }

    } catch (e) {
        console.error("Ошибка загрузки статуса:", e);
        const userInfo = document.getElementById("user-info");
        if (userInfo) userInfo.innerText = "Не удалось связаться с сервером.";
    }
}

async function registerUser(userId) {
    try {
        const response = await fetch(`/api/signup`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ user_id: userId })
        });
        const result = await response.json();
        if (result.success) {
            tg.showAlert("Вы успешно добавлены в список!");
            fetchStatus(userId);
        } else {
            tg.showAlert("Не удалось записаться.");
        }
    } catch (e) {
        console.error("Ошибка записи:", e);
        tg.showAlert("Ошибка соединения с сервером.");
    }
}

// --- ЛОГИКА СОЗДАНИЯ АНОНСА (ДЛЯ АДМИНОВ) ---
async function loadAdminChats() {
    try {
        const response = await fetch(`/api/admin-chats?user_id=${userId}`);
        const chats = await response.json();
        const select = document.getElementById('chatSelect');

        if (!select) return;
        select.innerHTML = '';

        if (!chats || chats.length === 0) {
            select.innerHTML = '<option value="">Нет доступных групп (нужны права админа)</option>';
            return;
        }

        chats.forEach(chat => {
            const opt = document.createElement('option');
            opt.value = chat.chat_id ?? chat.group_id ?? chat.id;
            opt.textContent = chat.title;
            select.appendChild(opt);
        });

        // Показываем переключатель вкладок, если есть админ-чаты
        const tabSwitcher = document.getElementById('tabSwitcher');
        if (tabSwitcher) tabSwitcher.style.display = 'flex';
    } catch (e) {
        console.error("Не удалось загрузить админ-чаты:", e);
    }
}

// Обработка отправки формы создания игры
document.addEventListener("DOMContentLoaded", () => {
    const gameForm = document.getElementById('gameForm');
    if (gameForm) {
        gameForm.addEventListener('submit', async (e) => {
            e.preventDefault();

            const rawPrice = readFieldValue('price', 'cost').replace(/\s+/g, '').replace(',', '.');
            const numericMatch = rawPrice.match(/-?\d+(?:\.\d+)?/);
            const parsedPrice = numericMatch ? Number(numericMatch[0]) : 0;
            const parsedLimit = parseInt(readFieldValue('playerLimit', 'maxPlayers'), 10) || 18;

            const payload = {
                chat_id: readFieldValue('chatSelect'),
                date: readFieldValue('gameDate'),
                start_time: readFieldValue('startTime'),
                end_time: readFieldValue('endTime'),
                publish_time: readFieldValue('publishTime') || 'now',
                venue_name: readFieldValue('venueName', 'locName'),
                venue_map_link: readFieldValue('venueMapLink', 'locLink'),
                price: parsedPrice,
                player_limit: parsedLimit,
                organizer_name: readFieldValue('organizerName', 'orgName'),
                payment_details: readFieldValue('paymentDetails', 'orgPhone')
            };

            try {
                const response = await fetch('/api/create-game', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });
                const result = await response.json();

                if (result.success) {
                    tg.showAlert("✅ Анонс успешно отправлен на сервер!");
                } else {
                    tg.showAlert("❌ Ошибка при создании анонса.");
                }
            } catch (e) {
                console.error("Ошибка создания игры:", e);
                tg.showAlert("❌ Ошибка соединения с сервером.");
            }
        });
    }
});