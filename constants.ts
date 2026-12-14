
import { FruitTier } from "./types";

export { FRUIT_DEFS } from './services/fruitConfig';

// Online (world) leaderboard on Supabase. A daily Cloudflare Worker (j-cron) keeps the free project awake.
// Set to false to pause it: the game then makes no leaderboard calls and shows each player's own best scores.
export const ONLINE_LEADERBOARD = true;

// Unified Physics Settings
const PHYSICS_GRAVITY = 0.8;
const PHYSICS_FRICTION = 0.98; // Air resistance

// Game configuration (previously HARD difficulty)
export const GAME_CONFIG = {
  gravity: PHYSICS_GRAVITY,
  friction: PHYSICS_FRICTION,
  spawnDelay: 333, // ~3 fruits/sec max for fast players
};

// Physics Engine Constants
// Optimization: Reduced substeps to 3 (mobile) / 4 (desktop) to mitigate lag under stress.
// This reduces the physics loop cost by ~33-40% while maintaining acceptable stability.
const _isMobileDevice = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
export const SUBSTEPS = _isMobileDevice ? 3 : 4;
// BOUNCE SETTINGS - Increased for fun factor!
export const WALL_DAMPING = 0.5; // (Was 0.3) Retains 50% velocity on wall hit
export const FLOOR_DAMPING = 0.4; // (Was 0.2) Retains 40% velocity on floor hit

// Dynamic Friction - Solves "Sliding" vs "Stacking"
// If touching <= 1 object: Slippery (allows falling into gaps)
// If touching > 1 object: Sticky/Locked (stabilizes stack)
export const FRICTION_SLIDE = 0.99;
export const FRICTION_LOCK = 0.5; // Multiplier per substep. 0.5^10 is effectively 0.

export const DANGER_TIME_MS = 5000;
export const DANGER_Y_PERCENT = 0.13;
export const SPAWN_Y_PERCENT = 0.06;
export const FLOOR_OFFSET = 35;

// Scoring
export const SCORE_BASE_MERGE = 2; // Exponential base multiplier
export const FEVER_THRESHOLD = 5;
export const FEVER_DURATION_MS = 10000;
export const JUICE_MAX = 1500; // Increased to reduce frequency (was 1000)

export const STORAGE_KEY = 'fruit_bounce_merge_v3';
