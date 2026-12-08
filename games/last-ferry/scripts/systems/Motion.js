// Positions are at the feet. Screen-space Y is foreshortened on the 2:1 map.
export function groundDistance(a, b) {
  return Math.hypot(a.x - b.x, (a.y - b.y) * 2);
}
export function clearSight(a, b) { return !raycast(a.x, a.y, b.x, b.y, "solid").hit; }
export function walk(actor, dx, dy) {
  const oldX = actor.x, oldY = actor.y;
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 5));
  for (let i = 0; i < steps; i++) {
    if (!actor.solidAt(dx / steps, 0)) actor.x += dx / steps;
    if (!actor.solidAt(0, dy / steps)) actor.y += dy / steps;
  }
  const moving = actor.x !== oldX || actor.y !== oldY;
  if (moving && Math.abs(dx) > 0.1) actor.flipX = dx < 0;
  actor.play(moving ? (dy < -0.15 ? "away" : "walk") : "idle");
  return moving;
}
