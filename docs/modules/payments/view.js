import { store } from "../../app/store.js";
import { paymentsApi } from "./api.js";
import { formatMoney } from "../../shared/lib/format.js";
import { canVerifyPayments } from "../../shared/lib/permissions.js";
import { emptyState } from "../../shared/ui/components.js";
import { escapeHtml } from "../../shared/ui/layout.js";

function renderTransactionForm(canManage) {
  if (!canManage) return "";
  return `
    <div class="card">
      <h3>Новая операция по балансу</h3>
      <form id="paymentTxnForm" class="row">
        <input type="text" name="player_id" placeholder="ID игрока (опционально)" />
        <select name="txn_type">
          <option value="deposit">Пополнение (deposit)</option>
          <option value="charge">Списание за игру (charge)</option>
          <option value="refund">Возврат (refund)</option>
          <option value="adjustment">Корректировка (adjustment)</option>
        </select>
        <input type="number" name="amount" step="0.01" placeholder="Сумма" required />
        <input type="text" name="notes" placeholder="Примечание" />
        <button type="submit" class="primary">Провести</button>
      </form>
    </div>
  `;
}

export async function renderPaymentsView(container) {
  const { chatId, user } = store.getState();
  if (!chatId) {
    container.innerHTML = emptyState("Сначала выберите группу в разделе «Группы и залы»");
    return;
  }

  container.innerHTML = `<div class="card muted">Загрузка операций и баланса...</div>`;

  const [txnsRes, balanceRes] = await Promise.allSettled([
    paymentsApi.listTransactions(chatId),
    user?.id ? paymentsApi.getBalance(chatId, user.id) : Promise.resolve(null),
  ]);

  if (txnsRes.status === "rejected") {
    container.innerHTML = `
      <div class="card card--error">Не удалось загрузить операции: ${escapeHtml(txnsRes.reason?.message || "ошибка сети")}</div>
    `;
    return;
  }

  const transactions = Array.isArray(txnsRes.value?.transactions) ? txnsRes.value.transactions : [];
  const balanceValue =
    balanceRes.status === "fulfilled" && balanceRes.value
      ? (balanceRes.value.balance ?? balanceRes.value.amount ?? null)
      : null;

  const canManage = canVerifyPayments(user);

  const balanceCardHtml =
    balanceValue !== null
      ? `
      <div class="card">
        <div class="row row--between">
          <span class="muted">Текущий баланс</span>
          <strong>${escapeHtml(formatMoney(balanceValue))}</strong>
        </div>
      </div>`
      : "";

  const rows = transactions
    .map(
      (t) => `
      <tr>
        <td>${escapeHtml(t.txn_type)}</td>
        <td>${escapeHtml(formatMoney(t.amount))}</td>
        <td>${escapeHtml(formatMoney(t.balance_after))}</td>
        <td class="muted">${escapeHtml(t.notes || "—")}</td>
      </tr>`
    )
    .join("");

  container.innerHTML = `
    ${balanceCardHtml}
    ${renderTransactionForm(canManage)}
    <div class="card">
      <h3>Операции по балансу</h3>
      ${rows ? `<table><thead><tr><th>Тип</th><th>Сумма</th><th>Баланс после</th><th>Примечание</th></tr></thead><tbody>${rows}</tbody></table>` : emptyState("Транзакций пока нет")}
    </div>
  `;

  const form = container.querySelector("#paymentTxnForm");
  if (form) {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const submitBtn = form.querySelector('button[type="submit"]');
      if (submitBtn) submitBtn.disabled = true;

      const rawPlayerId = String(fd.get("player_id") || "").trim();
      const payload = {
        chat_id: chatId,
        txn_type: String(fd.get("txn_type") || "deposit"),
        amount: Number(fd.get("amount")),
        notes: String(fd.get("notes") || "").trim() || null,
      };
      if (rawPlayerId) {
        payload.player_id = rawPlayerId;
      }

      try {
        await paymentsApi.createTransaction(payload);
        store.setInfo("Операция сохранена");
        await renderPaymentsView(container);
      } catch (err) {
        if (submitBtn) submitBtn.disabled = false;
        store.setError(err?.message || "Не удалось провести операцию");
      }
    });
  }
}