import { escapeHtml } from "./layout.js";

const BADGE_VARIANT_MAP = {
  success: "text-bg-success",
  paid: "text-bg-success",
  open: "text-bg-success",
  live: "text-bg-success",
  warning: "text-bg-warning",
  pending: "text-bg-warning",
  scheduled: "text-bg-info",
  danger: "text-bg-danger",
  failed: "text-bg-danger",
  closed: "text-bg-secondary",
  finished: "text-bg-secondary",
  refunded: "text-bg-secondary",
  muted: "text-bg-secondary",
  primary: "text-bg-primary",
};

function resolveBadgeClass(modifier = "") {
  const key = String(modifier || "").trim().toLowerCase();
  if (!key) return "badge text-bg-secondary";
  const mapped = BADGE_VARIANT_MAP[key] || `text-bg-${key}`;
  return `badge ${mapped}`;
}

export function badge(label, modifier = "") {
  const cls = resolveBadgeClass(modifier);
  return `<span class="${escapeHtml(cls)}">${escapeHtml(label)}</span>`;
}

export function emptyState(text = "Нет данных") {
  return `<div class="card bg-body-tertiary border rounded-4"><div class="card-body text-center text-body-secondary small py-3">${escapeHtml(text)}</div></div>`;
}

export function loadingState(text = "Загрузка...") {
  return `<div class="card bg-body-tertiary border rounded-4"><div class="card-body d-flex align-items-center justify-content-center gap-2 text-body-secondary small py-3"><span class="spinner-border spinner-border-sm" aria-hidden="true"></span><span>${escapeHtml(text)}</span></div></div>`;
}

export function button(label, { id = "", className = "btn-outline-secondary", attrs = "" } = {}) {
  const idAttr = id ? ` id="${escapeHtml(id)}"` : "";
  const normalizedClass = className
    ? className
        .split(/\s+/)
        .filter(Boolean)
        .map((c) => (c.startsWith("btn") ? c : c))
        .join(" ")
    : "btn-outline-secondary";
  const cls = `btn ${normalizedClass}`.trim();
  const extra = attrs ? ` ${attrs}` : "";
  return `<button type="button"${idAttr} class="${escapeHtml(cls)}"${extra}>${escapeHtml(label)}</button>`;
}

export function card({ title = "", subtitle = "", body = "", footer = "", className = "" } = {}) {
  const cls = ["card bg-body-tertiary border rounded-4", className].filter(Boolean).join(" ");
  const headerHtml =
    title || subtitle
      ? `<div class="card-header bg-transparent border-bottom pt-3 pb-2">${
          title ? `<h3 class="h6 fw-bold mb-0">${escapeHtml(title)}</h3>` : ""
        }${subtitle ? `<div class="small text-body-secondary mt-1">${escapeHtml(subtitle)}</div>` : ""}</div>`
      : "";
  const footerHtml = footer
    ? `<div class="card-footer bg-transparent border-top py-2">${footer}</div>`
    : "";
  return `<section class="${escapeHtml(cls)}">${headerHtml}<div class="card-body">${body}</div>${footerHtml}</section>`;
}

export function registerDataTableAlpineData(name = "vbDataTable", headers = [], rows = [], emptyText = "Записей пока нет") {
  if (typeof window === "undefined") return;
  const alpine = window.Alpine;
  if (!alpine || typeof alpine.data !== "function") return;

  alpine.data(name, () => ({
    headers: Array.isArray(headers) ? headers : [],
    rows: Array.isArray(rows) ? rows : [],
    emptyText,
  }));
}

export function table(headers = [], rows = [], emptyText = "Записей пока нет") {
  registerDataTableAlpineData("vbDataTable", headers, rows, emptyText);

  const safeHeaders = JSON.stringify(Array.isArray(headers) ? headers : []);
  const safeRows = JSON.stringify(Array.isArray(rows) ? rows : []);
  const safeEmpty = JSON.stringify(String(emptyText));

  return `
    <div
      x-data="{ headers: ${safeHeaders.replace(/"/g, "&quot;")}, rows: ${safeRows.replace(/"/g, "&quot;")}, emptyText: ${safeEmpty.replace(/"/g, "&quot;")} }"
    >
      <template x-if="!rows || rows.length === 0">
        <div class="card bg-body-tertiary border rounded-4">
          <div class="card-body text-center text-body-secondary small py-3" x-text="emptyText"></div>
        </div>
      </template>

      <template x-if="rows && rows.length > 0">
        <div class="table-responsive rounded-4 border bg-body-tertiary">
          <table class="table table-dark table-hover align-middle mb-0">
            <thead>
              <tr>
                <template x-for="(h, hIdx) in headers" :key="hIdx">
                  <th scope="col" x-text="h"></th>
                </template>
              </tr>
            </thead>
            <tbody>
              <template x-for="(cells, rIdx) in rows" :key="rIdx">
                <tr>
                  <template x-for="(cell, cIdx) in cells" :key="cIdx">
                    <td x-html="cell"></td>
                  </template>
                </tr>
              </template>
            </tbody>
          </table>
        </div>
      </template>
    </div>
  `;
}