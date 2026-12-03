let started = false;
let remountScheduled = false;
const pendingComponents = [];
const registeredFactories = new Map();

function getAlpine() {
  return typeof window !== "undefined" ? window.Alpine : undefined;
}

function flushComponents() {
  const alpine = getAlpine();
  if (!alpine || typeof alpine.data !== "function") return;

  while (pendingComponents.length > 0) {
    const { name, factory } = pendingComponents.shift();
    if (registeredFactories.get(name) !== factory) {
      registeredFactories.set(name, factory);
      alpine.data(name, factory);
    }
  }
}

export function ensureAlpineStore(name, initialValue = {}) {
  if (typeof window === "undefined" || !name) return null;
  const alpine = getAlpine();
  if (!alpine || typeof alpine.store !== "function") return null;

  const existing = alpine.store(name);
  if (existing) {
    Object.keys(initialValue || {}).forEach((key) => {
      if (!(key in existing) || existing[key] === undefined) {
        existing[key] = initialValue[key];
      }
    });
    return existing;
  }

  alpine.store(name, initialValue);
  return alpine.store(name);
}

export function remountAlpineRoots(selector = "[data-app-root]") {
  const alpine = getAlpine();
  if (!alpine || typeof alpine.initTree !== "function") return;

  document.querySelectorAll(selector).forEach((el) => {
    try {
      if (typeof alpine.destroyTree === "function") {
        alpine.destroyTree(el);
      }
    } catch {
      // игнорируем ошибку очистки неподключённого дерева
    }
    delete el._x_dataStack;
    alpine.initTree(el);
  });
}

function scheduleRemount(selector = "[data-app-root]") {
  if (remountScheduled) return;
  remountScheduled = true;

  Promise.resolve().then(() => {
    remountScheduled = false;
    remountAlpineRoots(selector);
  });
}

export function registerAlpineComponent(name, factory) {
  if (typeof window === "undefined" || !name || typeof factory !== "function") return;

  window[name] = factory;
  const alreadyRegistered = registeredFactories.get(name) === factory;
  const alpine = getAlpine();

  if (alpine && typeof alpine.data === "function") {
    if (!alreadyRegistered) {
      registeredFactories.set(name, factory);
      alpine.data(name, factory);
      if (started || alpine.version) {
        scheduleRemount();
      }
    }
  } else if (!alreadyRegistered && !pendingComponents.some((item) => item.name === name && item.factory === factory)) {
    pendingComponents.push({ name, factory });
  }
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
  scheduleRemount();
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

  const onReady = () => {
    requestAnimationFrame(() => startAlpineOnce());
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", onReady, { once: true });
  } else {
    onReady();
  }
}

bootstrap();