/**
 * @typedef {Object} GroupSettings
 * @property {boolean} [use_scoreboard]
 * @property {number|null} [base_price]
 * @property {number|null} [spots_count]
 * @property {string|null} [start_time]
 * @property {string|null} [end_time]
 * @property {string|null} [venue_id]
 * @property {string} [organizer]
 * @property {string} [requisites]
 */

/**
 * @typedef {Object} Group
 * @property {number} chat_id
 * @property {string} title
 * @property {number|null} owner_id
 * @property {GroupSettings} settings
 */

/**
 * @typedef {Object} Venue
 * @property {string} id
 * @property {number|null} chat_id
 * @property {string} name
 * @property {string} map_link
 */

/**
 * @typedef {Object} Player
 * @property {string} id
 * @property {number|null} chat_id
 * @property {number|null} telegram_id
 * @property {string|null} telegram_username
 * @property {string} name
 * @property {'male'|'female'|'unknown'} gender
 */

/**
 * @typedef {Object} Game
 * @property {string} id
 * @property {number} chat_id
 * @property {string|null} venue_id
 * @property {string} date
 * @property {string} start_time
 * @property {string} end_time
 * @property {number} entry_fee
 * @property {number} player_limit
 * @property {string} status
 * @property {boolean} is_editing_closed
 */

/**
 * @typedef {Object} Match
 * @property {string} id
 * @property {string} game_id
 * @property {string} team_a_id
 * @property {string} team_b_id
 * @property {number} match_order
 * @property {number} set_number
 * @property {number} team_a_score
 * @property {number} team_b_score
 * @property {boolean} show_score_on_screen
 * @property {'pending'|'scheduled'|'live'|'finished'} match_status
 */

/**
 * @typedef {Object} Payment
 * @property {string} id
 * @property {string|null} game_id
 * @property {string|null} player_id
 * @property {number} amount
 * @property {'pending'|'paid'|'failed'|'refunded'} status
 * @property {string|null} receipt_url
 * @property {string} created_at
 */

/**
 * @typedef {Object} ScoreboardState
 * @property {string|null} id
 * @property {string|null} game_id
 * @property {string|null} match_id
 * @property {string} team_a_name
 * @property {string} team_b_name
 * @property {number} team_a_score
 * @property {number} team_b_score
 * @property {number} set_number
 * @property {boolean} is_live
 * @property {boolean} [active]
 * @property {number} [poll_interval_seconds]
 */

/**
 * @typedef {Object} AppUser
 * @property {number} id
 * @property {string|null} username
 * @property {string} first_name
 * @property {boolean} is_superuser
 * @property {string} role
 */

export const MATCH_STATUS = Object.freeze({
  PENDING: "pending",
  SCHEDULED: "scheduled",
  LIVE: "live",
  FINISHED: "finished",
});

export const PAYMENT_STATUS = Object.freeze({
  PENDING: "pending",
  PAID: "paid",
  FAILED: "failed",
  REFUNDED: "refunded",
});

export const GAME_STATUS = Object.freeze({
  DRAFT: "draft",
  OPEN: "open",
  CLOSED: "closed",
  FINISHED: "finished",
});

export const PLAYER_GENDER = Object.freeze({
  MALE: "male",
  FEMALE: "female",
  UNKNOWN: "unknown",
});

export function normalizeMatchStatus(status) {
  const normalized = String(status || "").trim().toLowerCase();
  if (normalized === MATCH_STATUS.SCHEDULED) return MATCH_STATUS.SCHEDULED;
  if (normalized === MATCH_STATUS.LIVE || normalized === "active") return MATCH_STATUS.LIVE;
  if (
    normalized === MATCH_STATUS.FINISHED ||
    normalized === "completed" ||
    normalized === "closed"
  ) {
    return MATCH_STATUS.FINISHED;
  }
  return MATCH_STATUS.PENDING;
}

export function normalizePaymentStatus(status) {
  const normalized = String(status || "").trim().toLowerCase();
  if (normalized === PAYMENT_STATUS.PAID || normalized === "completed") {
    return PAYMENT_STATUS.PAID;
  }
  if (normalized === PAYMENT_STATUS.FAILED || normalized === "error" || normalized === "rejected") {
    return PAYMENT_STATUS.FAILED;
  }
  if (normalized === PAYMENT_STATUS.REFUNDED) {
    return PAYMENT_STATUS.REFUNDED;
  }
  return PAYMENT_STATUS.PENDING;
}

export function normalizeGameStatus(status) {
  const normalized = String(status || "").trim().toLowerCase();
  if (normalized === GAME_STATUS.OPEN || normalized === "active") return GAME_STATUS.OPEN;
  if (
    normalized === GAME_STATUS.CLOSED ||
    normalized === "закрыта" ||
    normalized === "закрыт"
  ) {
    return GAME_STATUS.CLOSED;
  }
  if (normalized === GAME_STATUS.FINISHED || normalized === "completed") {
    return GAME_STATUS.FINISHED;
  }
  return GAME_STATUS.DRAFT;
}

export function normalizePlayerGender(gender) {
  const normalized = String(gender || "").trim().toLowerCase();
  if (normalized === PLAYER_GENDER.MALE || normalized === "m" || normalized === "man") {
    return PLAYER_GENDER.MALE;
  }
  if (normalized === PLAYER_GENDER.FEMALE || normalized === "f" || normalized === "woman") {
    return PLAYER_GENDER.FEMALE;
  }
  return PLAYER_GENDER.UNKNOWN;
}

export function isGameClosedByStatus(status) {
  const normalized = normalizeGameStatus(status);
  return normalized === GAME_STATUS.CLOSED || normalized === GAME_STATUS.FINISHED;
}

const domainContract = Object.freeze({
  MATCH_STATUS,
  PAYMENT_STATUS,
  GAME_STATUS,
  PLAYER_GENDER,
  normalizeMatchStatus,
  normalizePaymentStatus,
  normalizeGameStatus,
  normalizePlayerGender,
  isGameClosedByStatus,
});

if (typeof window !== "undefined") {
  window.VbDomain = window.VbDomain || domainContract;
}