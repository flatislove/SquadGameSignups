/**
 * @typedef {Object} Group
 * @property {number} chat_id
 * @property {string} title
 * @property {number|null} owner_id
 * @property {{ use_scoreboard?: boolean }} settings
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

export {};