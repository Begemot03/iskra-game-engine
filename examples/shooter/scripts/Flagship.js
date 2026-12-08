export default class Flagship extends Sprite {
  onCreate() {
    this.hull = 12;
    this.state = "aim";
  }

  enter_aim() {
    // Коридор залпа остаётся на месте, даже если игрок уже ушёл в сторону.
    this.targetX = clamp(game.find("player").x, 300, 740);
    this.cycleStart = game.time;
  }

  update_aim() {
    if (game.time >= this.cycleStart + 1.1) this.state = "fire";
  }

  enter_fire() {
    this.fireVolley();
    const elapsed = game.time - this.cycleStart;
    this.after(1.4 - elapsed, () => this.fireVolley());
    this.after(1.7 - elapsed, () => this.fireVolley());
    this.after(2 - elapsed, () => { this.state = "vulnerable"; });
  }

  fireVolley() {
    for (const dx of [-40, 0, 40]) spawn("EnemyPulse", this.targetX + dx, 116, { angle: 90 });
  }

  update_vulnerable() {
    if (game.time >= this.cycleStart + 4.6) this.state = "aim";
  }

  hitAt(x) {
    if (this.state !== "vulnerable" || Math.abs(x - this.x) > 21 || this.hull <= 0) return false;
    this.hull--;
    this.flash(0.04, 0.12);
    return true;
  }

  onUpdate() {
    const open = this.state === "vulnerable";
    if (!open) {
      for (const side of [-1, 1]) {
        const x = this.targetX + side * 58;
        draw.line(this.x, this.y + 14, x, 115, "#ffb45f", { alpha: 0.55 });
        draw.line(x, 115, x, 478, "#ffb45f", { thickness: 2, alpha: 0.7 });
      }
    }
    draw.circle(this.x, this.y, open ? 18 : 12, open ? "#7affdd" : "#d87b69", { outline: !open, thickness: 3 });
  }
}
