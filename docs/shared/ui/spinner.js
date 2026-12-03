import { escapeHtml } from "./layout.js";

const SPINNER_STYLE_ID = "ph-spinner-module-style";

function ensureSpinnerStylesheet() {
  if (typeof document === "undefined" || !document.head) return;
  if (document.getElementById(SPINNER_STYLE_ID)) return;

  const link = document.createElement("link");
  link.id = SPINNER_STYLE_ID;
  link.rel = "stylesheet";
  link.href = new URL("./spinner.css", import.meta.url).toString();
  document.head.appendChild(link);
}

export function renderSpinner({ size = "md", label = "Загрузка", className = "" } = {}) {
  ensureSpinnerStylesheet();

  const sizeClass =
    size === "sm" ? "ph-spinner--sm" : size === "lg" ? "ph-spinner--lg" : "";
  const extraClass = className ? ` ${className.trim()}` : "";

  return `
    <span class="ph-spinner ${sizeClass}${extraClass}" role="status" aria-label="${escapeHtml(label)}">
      <span class="ph-spinner__ring"></span>
    </span>
  `.trim();
}

export function renderLoadingState(text = "Загрузка...", { size = "md", className = "" } = {}) {
  ensureSpinnerStylesheet();

  const sizeClass =
    size === "sm" ? "ph-loading-inline--sm" : size === "lg" ? "ph-loading-inline--lg" : "";
  const extraClass = className ? ` ${className.trim()}` : "";

  return `
    <div class="ph-loading-inline ${sizeClass}${extraClass}" aria-live="polite">
      ${renderSpinner({ size, label: text })}
      <span class="ph-loading-inline__text">${escapeHtml(text)}</span>
    </div>
  `.trim();
}