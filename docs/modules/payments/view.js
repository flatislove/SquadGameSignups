import { store } from "../../app/store.js";
import { paymentsApi } from "./api.js";
import { formatMoney } from "../../shared/lib/format.js";
import { emptyState } from "../../shared/ui/components.js";
import { escapeHtml } from "../../shared/ui/layout.js";

export async function renderPaymentsView(container) {
  const { chatId } = store.getState();
  if (!chatId) {
    container.innerHTML = emptyState("Сначала выберите группу в разделе «Группы и залы»");
    return;
  }

  const { transactions = [] } = await paymentsApi.listTransactions(chatId);
  const rows = transactions
    .map(
      (t) => `
      <tr>
        <td>${escapeHtml(t.txn_type)}</td>
        <td>${formatMoney(t.amount)}</td>
        <td>${formatMoney(t.balance_after)}</td>
        <td class="muted">${escapeHtml(t.notes || "—")}</td>
      </tr>`
    )
    .join("");

  container.innerHTML = `
    <div class="card">
      <h3>Операции по балансу</h3>
      ${rows ? `<table><thead><tr><th>Тип</th><th>Сумма</th><th>Баланс после</th><th>Примечание</th></tr></thead><tbody>${rows}</tbody></table>` : emptyState("Транзакций пока нет")}
    </div>
  `;
}