import { store } from "../../app/store.js";
import { paymentsApi } from "./api.js";
import { formatMoney } from "../../shared/lib/format.js";
import { canVerifyPayments } from "../../shared/lib/permissions.js";
import { escapeHtml } from "../../shared/ui/layout.js";

function normalizePlayerId(raw) {
  const clean = String(raw || "").trim();
  if (!clean) return undefined;
  const num = Number(clean);
  return Number.isFinite(num) && num !== 0 ? num : clean;
}

function registerPaymentsComponent(payload) {
  const alpine = window.Alpine;
  if (!alpine || typeof alpine.data !== "function") return;

  alpine.data("paymentsView", () => ({
    chatId: payload.chatId ?? null,
    userId: payload.userId ?? null,
    canManage: Boolean(payload.canManage),
    loading: payload.loading ?? false,
    submitting: false,
    errorMessage: payload.errorMessage || "",
    balanceValue: payload.balanceValue ?? null,
    transactions: Array.isArray(payload.transactions) ? payload.transactions : [],
    _unsubscribeStore: null,
    form: {
      player_id: "",
      txn_type: "deposit",
      amount: "",
      notes: "",
    },

    formatMoney,

    init() {
      this.syncContext();
      if (typeof this._unsubscribeStore === "function") {
        this._unsubscribeStore();
      }
      this._unsubscribeStore = store.subscribe(() => {
        this.syncContext({ reloadOnChatChange: true });
      });
    },

    destroy() {
      if (typeof this._unsubscribeStore === "function") {
        this._unsubscribeStore();
        this._unsubscribeStore = null;
      }
    },

    syncContext({ reloadOnChatChange = false } = {}) {
      const st = store.getState();
      const nextChatId = st.chatId ?? null;
      const nextUserId = st.user?.id ?? null;
      const chatChanged = String(nextChatId) !== String(this.chatId);

      this.chatId = nextChatId;
      this.userId = nextUserId;
      this.canManage = canVerifyPayments(st.user);

      if (reloadOnChatChange && chatChanged && st.route === "payments") {
        if (nextChatId) {
          this.reloadData();
        } else {
          this.transactions = [];
          this.balanceValue = null;
          this.errorMessage = "";
        }
      }
    },

    async reloadData() {
      this.syncContext();
      if (!this.chatId) {
        this.loading = false;
        return;
      }

      this.loading = true;
      this.errorMessage = "";
      try {
        const [txnsRes, balanceRes] = await Promise.allSettled([
          paymentsApi.listTransactions(this.chatId),
          this.userId ? paymentsApi.getBalance(this.chatId, this.userId) : Promise.resolve(null),
        ]);

        if (txnsRes.status === "rejected") {
          this.errorMessage = txnsRes.reason?.message || "ошибка сети";
          return;
        }

        this.transactions = Array.isArray(txnsRes.value?.transactions)
          ? txnsRes.value.transactions
          : [];
        this.balanceValue =
          balanceRes.status === "fulfilled" && balanceRes.value
            ? (balanceRes.value.balance ?? balanceRes.value.amount ?? null)
            : null;
      } finally {
        this.loading = false;
      }
    },

    async createTransaction() {
      this.syncContext();
      if (!this.chatId || !this.canManage || this.submitting) return;

      const numericAmount = Number(this.form.amount);
      if (!Number.isFinite(numericAmount) || numericAmount === 0) return;

      const normalizedPlayerId = normalizePlayerId(this.form.player_id);
      const rawNotes = String(this.form.notes || "").trim();
      const payload = {
        chat_id: this.chatId,
        txn_type: String(this.form.txn_type || "deposit"),
        amount: numericAmount,
        notes: rawNotes || null,
      };
      if (normalizedPlayerId !== undefined) {
        payload.player_id = normalizedPlayerId;
      }

      this.submitting = true;
      try {
        await paymentsApi.createTransaction(payload);
        store.setInfo("Операция сохранена");
        this.form.player_id = "";
        this.form.amount = "";
        this.form.notes = "";
        await this.reloadData();
      } catch (err) {
        store.setError(err?.message || "Не удалось провести операцию");
      } finally {
        this.submitting = false;
      }
    },
  }));
}

export async function renderPaymentsView(container) {
  const targetContainer = container || document.getElementById("route-content");
  if (!targetContainer) return;

  const { chatId, user } = store.getState();
  if (!chatId) {
    targetContainer.innerHTML = `
      <div class="container px-0">
        <div class="card bg-body-tertiary border rounded-4">
          <div class="card-body text-center text-body-secondary py-4">
            Сначала выберите группу в разделе «Группы и залы»
          </div>
        </div>
      </div>
    `;
    return;
  }

  targetContainer.innerHTML = `
    <div class="container px-0">
      <div class="card bg-body-tertiary border rounded-4">
        <div class="card-body d-flex align-items-center gap-2 text-body-secondary">
          <span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
          <span>Загрузка операций и баланса...</span>
        </div>
      </div>
    </div>
  `;

  const [txnsRes, balanceRes] = await Promise.allSettled([
    paymentsApi.listTransactions(chatId),
    user?.id ? paymentsApi.getBalance(chatId, user.id) : Promise.resolve(null),
  ]);

  if (txnsRes.status === "rejected") {
    targetContainer.innerHTML = `
      <div class="container px-0">
        <div class="alert alert-danger border rounded-4 mb-0" role="alert">
          Не удалось загрузить операции: ${escapeHtml(txnsRes.reason?.message || "ошибка сети")}
        </div>
      </div>
    `;
    return;
  }

  const transactions = Array.isArray(txnsRes.value?.transactions) ? txnsRes.value.transactions : [];
  const balanceValue =
    balanceRes.status === "fulfilled" && balanceRes.value
      ? (balanceRes.value.balance ?? balanceRes.value.amount ?? null)
      : null;

  registerPaymentsComponent({
    chatId,
    userId: user?.id ?? null,
    canManage: canVerifyPayments(user),
    loading: false,
    errorMessage: "",
    balanceValue,
    transactions,
  });

  targetContainer.innerHTML = `
    <div class="container px-0 d-flex flex-column gap-3" x-data="paymentsView()" x-init="init()">
      <div class="d-flex align-items-center justify-content-between gap-2">
        <h3 class="h4 fw-bold mb-0">Оплаты и баланс</h3>
        <button
          type="button"
          class="btn btn-outline-secondary btn-sm"
          @click="reloadData()"
          :disabled="loading"
        >
          <span x-show="loading" class="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span>
          <span>Обновить</span>
        </button>
      </div>

      <template x-if="errorMessage">
        <div class="alert alert-danger border rounded-4 mb-0" role="alert">
          Не удалось загрузить операции: <span x-text="errorMessage"></span>
        </div>
      </template>

      <template x-if="balanceValue !== null">
        <div class="card bg-body-tertiary border rounded-4">
          <div class="card-body d-flex align-items-center justify-content-between gap-2 py-3">
            <span class="text-body-secondary">Текущий баланс</span>
            <strong class="fs-5" x-text="formatMoney(balanceValue)"></strong>
          </div>
        </div>
      </template>

      <template x-if="canManage">
        <form class="card bg-body-tertiary border rounded-4" @submit.prevent="createTransaction()">
          <div class="card-header bg-transparent border-bottom pt-3 pb-2">
            <h4 class="h6 fw-bold mb-0">Новая операция по балансу</h4>
          </div>
          <div class="card-body">
            <div class="row g-2 align-items-center">
              <div class="col-12 col-sm-6 col-md-3">
                <input
                  type="text"
                  class="form-control form-control-sm"
                  placeholder="ID игрока (опционально)"
                  x-model="form.player_id"
                />
              </div>
              <div class="col-12 col-sm-6 col-md-3">
                <select class="form-select form-select-sm" x-model="form.txn_type">
                  <option value="deposit">Пополнение (deposit)</option>
                  <option value="charge">Списание за игру (charge)</option>
                  <option value="refund">Возврат (refund)</option>
                  <option value="adjustment">Корректировка (adjustment)</option>
                </select>
              </div>
              <div class="col-6 col-sm-4 col-md-2">
                <input
                  type="number"
                  step="0.01"
                  class="form-control form-control-sm"
                  placeholder="Сумма"
                  x-model="form.amount"
                  required
                />
              </div>
              <div class="col-6 col-sm-5 col-md-2">
                <input
                  type="text"
                  class="form-control form-control-sm"
                  placeholder="Примечание"
                  x-model="form.notes"
                />
              </div>
              <div class="col-12 col-sm-3 col-md-2 d-flex justify-content-end">
                <button type="submit" class="btn btn-primary btn-sm w-100" :disabled="submitting">
                  <span x-show="submitting" class="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span>
                  <span>Провести</span>
                </button>
              </div>
            </div>
          </div>
        </form>
      </template>

      <div class="card bg-body-tertiary border rounded-4">
        <div class="card-header bg-transparent border-bottom pt-3 pb-2">
          <h4 class="h6 fw-bold mb-0">Операции по балансу</h4>
        </div>
        <div class="card-body">
          <template x-if="transactions.length === 0">
            <div class="text-center text-body-secondary py-3 small">Транзакций пока нет</div>
          </template>
          <div class="table-responsive" x-show="transactions.length > 0">
            <table class="table table-dark table-hover table-sm align-middle mb-0">
              <thead>
                <tr>
                  <th>Тип</th>
                  <th>Сумма</th>
                  <th>Баланс после</th>
                  <th>Примечание</th>
                </tr>
              </thead>
              <tbody>
                <template x-for="(t, idx) in transactions" :key="String(t.id ?? idx)">
                  <tr>
                    <td class="fw-semibold" x-text="t.txn_type"></td>
                    <td x-text="formatMoney(t.amount)"></td>
                    <td x-text="formatMoney(t.balance_after)"></td>
                    <td class="text-body-secondary small" x-text="t.notes || '—'"></td>
                  </tr>
                </template>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  `;
}