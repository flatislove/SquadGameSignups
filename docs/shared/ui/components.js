import { escapeHtml } from "./layout.js";

export function badge(label, modifier = "") {
  const cls = modifier ? `badge badge--${escapeHtml(modifier)}` : "badge";
  return `<span class="${cls}">${escapeHtml(label)}</span>`;
}

export function emptyState(text = "Нет данных") {
  return `<div class="card muted">${escapeHtml(text)}</div>`;
}

export function loadingState(text = "Загрузка...") {
  return `<div class="card muted">${escapeHtml(text)}</div>`;
}

export function button(label, { id = "", className = "", attrs = "" } = {}) {
  const idAttr = id ? ` id="${escapeHtml(id)}"` : "";
  const cls = ["btn", className].filter(Boolean).join(" ");
  const extra = attrs ? ` ${attrs}` : "";
  return `<button type="button"${idAttr} class="${escapeHtml(cls)}"${extra}>${escapeHtml(label)}</button>`;
}

export function card({ title = "", subtitle = "", body = "", footer = "", className = "" } = {}) {
  const cls = ["card", className].filter(Boolean).join(" ");
  const headerHtml =
    title || subtitle
      ? `<div class="card__header">${
          title ? `<h3 class="card__title">${escapeHtml(title)}</h3>` : ""
        }${subtitle ? `<div class="muted">${escapeHtml(subtitle)}</div>` : ""}</div>`
      : "";
  const footerHtml = footer ? `<div class="card__footer">${footer}</div>` : "";
  return `<section class="${escapeHtml(cls)}">${headerHtml}<div class="card__body">${body}</div>${footerHtml}</section>`;
}

export function table(headers = [], rows = []) {
  if (!rows.length) {
    return emptyState("Записей пока нет");
  }
  const thHtml = headers.map((h) => `<th>${escapeHtml(h)}</th>`).join("");
  const trHtml = rows
    .map((cells) => `<tr>${cells.map((c) => `<td>${c}</td>`).join("")}</tr>`)
    .join("");
  return `<div class="table-wrap"><table class="table"><thead><tr>${thHtml}</tr></thead><tbody>${trHtml}</tbody></table></div>`;
}