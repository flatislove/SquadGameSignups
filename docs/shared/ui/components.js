import { escapeHtml } from "./layout.js";

export function badge(label) {
  return `<span class="badge">${escapeHtml(label)}</span>`;
}

export function emptyState(text = "Нет данных") {
  return `<div class="card muted">${escapeHtml(text)}</div>`;
}