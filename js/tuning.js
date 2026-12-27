// ============================================================
// TUNING — single source of truth for game-feel constants.
// Mario-grammar movement (mechanics only, original expression):
// walk/run momentum + skid, speed-scaled jump, spin/wall/triple/
// long jumps, ground pound, swim, shell physics. See RESEARCH.md.
// ============================================================

export const TUNING = {
  simHz: 60,
  maxFrameDt: 0.1,

  // --- horizontal movement: walk vs RUN (hold B) with momentum ---
  walkSpeed: 4.3,
  runSpeed: 7.7, // full run (builds up; needed for long gaps/triple jump)
  groundAccel: 30, // ~0.14s to walk speed, run keeps building
  runAccel: 17, // extra build-up toward run speed while B held
  groundDecel: 34, // momentum stop (not instant)
  skidDecel: 46, // reversing at speed: skid + dust, then turn
  airAccel: 24,
  airDecel: 3.5, // air keeps momentum (Mario arc commitment)
  iceAccel: 9,
  iceDecel: 2.6,
  turnBoost: 1.55,

  // --- jump: height ~3.1u standing, faster run = higher/farther ---
  jumpHeight: 3.1,
  jumpTimeToApex: 0.36,
  runJumpBoost: 0.17, // +17% jump velocity at full run
  fallGravityMult: 1.55,
  apexGravityMult: 0.5,
  apexVyThreshold: 3.2,
  jumpCutMult: 0.47,
  maxFallSpeed: 17.5,
  coyoteTime: 0.11,
  jumpBufferTime: 0.14,
  cornerCorrection: 0.22,
  // special jumps
  spinJumpMult: 0.92, spinFallSpeed: 5.2, spinBounce: 13.5,
  wallSlideSpeed: 2.3, wallJumpVx: 6.4, wallJumpMult: 0.98,
  tripleJumpMult: 1.24, tripleWindow: 0.28, tripleMinSpeed: 6.2,
  longJumpVx: 11.8, longJumpMult: 0.8,
  poundStall: 0.17, poundSpeed: 20,

  // --- swim ---
  swimStrokeVy: 4.6, swimSink: 2.1, swimSpeed: 3.9, swimGravity: 7,

  // --- scarf glide (original) / cape suit ---
  glideFallSpeed: 3.1, capeGlideFall: 2.0,
  glideStaminaMax: 100, glideDrain: 26, // ~3.8s of glide
  dashSpeed: 13.5, dashTime: 0.16, dashCooldown: 0.55, // legacy (unused ok)

  // --- combat / damage / shells / fireballs ---
  stompBounce: 10.5,
  stompBounceHeld: 15.8,
  springVelocity: 21.5,
  noteBounce: 16.5,
  hurtKnockbackX: 5.0,
  hurtKnockbackY: 7.0,
  invulnTime: 2.0, // post-downgrade i-frames
  starTime: 11,
  shellSpeed: 8.6, shellReviveTime: 8.5,
  fireballSpeed: 10.5, fireballBounce: 5.2, fireballMax: 2,
  hitstopStomp: 0.045,
  hitstopHurt: 0.09,
  hitstopGem: 0.035,
  respawnDelay: 0.9,

  // --- camera ---
  cameraLookahead: 1.7,
  cameraPlayerScreenX: 0.38,
  cameraViewWidth: 9.4,
  cameraYDeadzone: 1.1,
  shakeDecay: 1.6,
  autoscrollSpeed: 2.05,

  // --- player body (small / big tiers) ---
  playerW: 0.72,
  playerH: 0.98, // small
  playerHBig: 1.38,
};

export function jumpPhysics(gravityScale = 1) {
  const g = (2 * TUNING.jumpHeight) / (TUNING.jumpTimeToApex ** 2) * gravityScale;
  const v0 = Math.sqrt(2 * g * TUNING.jumpHeight);
  const tUp = v0 / g;
  const tDown = Math.sqrt((2 * TUNING.jumpHeight) / (g * TUNING.fallGravityMult));
  const airTime = tUp + tDown;
  // run jump: boosted velocity, run speed horizontal
  const runV = v0 * (1 + TUNING.runJumpBoost);
  const runAir = runV / g + Math.sqrt(2 * (runV ** 2 / (2 * g)) / (g * TUNING.fallGravityMult));
  return {
    gravity: g,
    jumpVelocity: v0,
    timeToApex: tUp,
    airTime,
    maxJumpDistance: TUNING.walkSpeed * airTime,
    runJumpHeight: runV ** 2 / (2 * g),
    runAirTime: runAir,
    runJumpDistance: TUNING.runSpeed * runAir,
    // required gaps stay inside walk-jump envelope unless a run-up exists
    maxRequiredGap: TUNING.walkSpeed * airTime * 0.92,
    maxRunGap: TUNING.runSpeed * runAir * 0.82,
    spinJumpHeight: TUNING.jumpHeight * TUNING.spinJumpMult ** 2,
    tripleJumpHeight: TUNING.jumpHeight * (1 + TUNING.runJumpBoost) ** 2 * TUNING.tripleJumpMult ** 2,
    longJumpDistance: TUNING.longJumpVx *
      ((v0 * TUNING.longJumpMult) / g +
        Math.sqrt(2 * (v0 * TUNING.longJumpMult) ** 2 / (2 * g) / (g * TUNING.fallGravityMult))),
  };
}
