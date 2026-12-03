let started = false;
const pendingComponents = [];

function getAlpine() {
  return typeof window !== "undefined" ? window.Alpine : undefined;
}

function flushComponents() {
  const alpine = getAlpine();
  if (!alpine || typeof alpine.data !== "function") return;

  while (pendingComponents.length > 0) {
    const { name, factory } = pendingComponents.shift();
    alpine.data(name, factory);
  }
}

export function registerAlpineComponent(name, factory) {
  if (typeof window === "undefined" || !name || typeof factory !== "function") return;

  window[name] = factory;
  const alpine = getAlpine();

  if (alpine && typeof alpine.data === "function") {
    alpine.data(name, factory);
  } else {
    pendingComponents.push({ name, factory });
  }
}

export function ensureAlpineStore(name, initialValue = {}) {
  if (typeof window === "undefined" || !name) return null;
  const alpine = getAlpine();
  if (!alpine || typeof alpine.store !== "function") return null;

  const existing = alpine.store(name);
  if (existing) {
    Object.assign(existing, initialValue);
    return existing;
  }

  alpine.store(name, initialValue);
  return alpine.store(name);
}

export function startAlpineOnce() {
  if (typeof window === "undefined" || started) return;

  const alpine = getAlpine();
  if (!alpine) return;

  flushComponents();
  ensureAlpineStore("app", {
    user: null,
    chatId: null,
    gameId: null,
    matchId: null,
    route: null,
    bannerError: null,
    bannerInfo: null,
  });

  if (typeof alpine.start === "function" && !alpine.version) {
    started = true;
    alpine.start();
    return;
  }

  started = true;
  if (typeof alpine.initTree === "function" && document.body) {
    alpine.initTree(document.body);
  }
}

function bootstrap() {
  if (typeof window === "undefined") return;

  document.addEventListener(
    "alpine:init",
    () => {
      flushComponents();
      ensureAlpineStore("app", {
        user: null,
        chatId: null,
        gameId: null,
        matchId: null,
        route: null,
        bannerError: null,
        bannerInfo: null,
      });
    },
    { once: true }
  );

  const scheduleStart = () => {
    requestAnimationFrame(() => startAlpineOnce());
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", scheduleStart, { once: true });
  } else {
    scheduleStart();
  }
}

bootstrap();