import { renderLiveGameTemplate } from './template.js';

export function mountLiveGameView(container) {
  if (!container) return;
  container.innerHTML = renderLiveGameTemplate();
}