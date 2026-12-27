// ============================================================
// TUNING — single source of truth for game-feel constants.
// Values derived from platformer game-feel research (see RESEARCH.md):
// coyote time, jump buffering, variable jump height, apex hang,
// asymmetric gravity, fast accel / short stop, generous stomp.
// ============================================================

export const TUNING = {
  // --- fixed-step simulation ---
  simHz: 60,
  maxFrameDt: 0.1, // clamp dt so tab-switches / hitches never tunnel

  // --- horizontal movement (units = metres-ish, player ~1.15u tall) ---
  runSpeed: 6.4, // max horizontal speed
  groundAccel: 60, // reach full speed in ~0.11s
  groundDecel: 55, // stop in ~0.12s (research: 90–140ms)
  airAccel: 39, // 0.65x ground accel = air control
  airDecel: 12,
  iceAccel: 14, // world 3 slippery surface
  iceDecel: 4.5,
  turnBoost: 1.9, // extra accel when reversing direction (snappy turns)

  // --- jump: height ~3.1u, time-to-apex ~0.36s ---
  jumpHeight: 3.1,
  jumpTimeToApex: 0.36,
  fallGravityMult: 1.55, // fall faster than rise
  apexGravityMult: 0.5, // half gravity near apex (|vy| small) -> hang time
  apexVyThreshold: 3.2,
  jumpCutMult: 0.47, // releasing jump early multiplies vy (variable height)
  maxFallSpeed: 17,
  coyoteTime: 0.125, // 125ms grace after leaving a ledge
  jumpBufferTime: 0.145, // 145ms input buffer before landing
  cornerCorrection: 0.22, // nudge around ceiling corners instead of bonking

  // --- dash / glide ---
  dashSpeed: 13.5,
  dashTime: 0.16,
  dashCooldown: 0.55,
  glideFallSpeed: 2.6,

  // --- combat / damage ---
  stompBounce: 10.5,
  stompBounceHeld: 15.5, // higher bounce if jump held (classic feel)
  springVelocity: 21,
  hurtKnockbackX: 5.5,
  hurtKnockbackY: 7.5,
  invulnTime: 1.4,
  hitstopStomp: 0.045, // 45ms
  hitstopHurt: 0.09, // 90ms
  hitstopGem: 0.035,
  respawnDelay: 0.55, // <=600ms back in action, no lives system

  // --- camera ---
  cameraLookahead: 1.6, // units ahead in facing direction, eased
  cameraPlayerScreenX: 0.38, // player sits ~38% from left when running right
  cameraViewWidth: 10.6, // world units visible horizontally (portrait-first)
  cameraYDeadzone: 1.1,
  shakeDecay: 1.6, // trauma decays per second; offset = trauma^2

  // --- player body ---
  playerW: 0.72,
  playerH: 1.12,
};

// Derived jump physics: g = 2h / t^2, v0 = g * t.
export function jumpPhysics(gravityScale = 1) {
  const g = (2 * TUNING.jumpHeight) / (TUNING.jumpTimeToApex ** 2) * gravityScale;
  const v0 = Math.sqrt(2 * g * TUNING.jumpHeight); // same height at any gravity
  const tUp = v0 / g;
  const tDown = Math.sqrt((2 * TUNING.jumpHeight) / (g * TUNING.fallGravityMult));
  const airTime = tUp + tDown;
  return {
    gravity: g,
    jumpVelocity: v0,
    timeToApex: tUp,
    airTime,
    maxJumpDistance: TUNING.runSpeed * airTime,
    // Level-design rule from research: required gaps <= 80% of max jump.
    maxRequiredGap: TUNING.runSpeed * airTime * 0.8,
  };
}
