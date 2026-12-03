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

export const MATCH_STATUS = {
  PENDING: "pending",
  SCHEDULED: "scheduled",
  LIVE: "live",
  FINISHED: "finished",
};

export const PAYMENT_STATUS = {
  PENDING: "pending",
  PAID: "paid",
  FAILED: "failed",
  REFUNDED: "refunded",
};

export const GAME_STATUS = {
  DRAFT: "draft",
  OPEN: "open",
  CLOSED: "closed",
  FINISHED: "finished",
};

export const PLAYER_GENDER = {
  MALE: "male",
  FEMALE: "female",
  UNKNOWN: "unknown",
};