export default class Crate extends Sprite {
  onUpdate() {
    // В момент контакта физика уже погасила часть скорости.
    this.speed = Math.hypot(this.physics.vx, this.physics.vy);
    if (this.y > game.layoutHeight + this.height || this.x < -this.width || this.x > game.layoutWidth + this.width) this.destroy();
  }

  onCollide(other) {
    if (other.is("Ball") && other.physics.bodyType === 0 ||
        this.speed > 125 && (other.is("Ground") || other.is("Structure"))) this.breakApart();
  }

  breakApart() {
    if (!this.alive || this.broken) return;
    this.broken = true;
    const { x, y } = this;
    const barrel = this.is("Barrel");
    spawn("Splinters", x, y);
    this.destroy();
    audio.play(barrel ? "blast" : "crack", { volume: barrel ? 0.75 : 0.4 });
    if (!barrel) return;
    camera.shake(4, 0.16);
    for (const part of game.all("Structure")) {
      if (!part.alive) continue;
      const dx = part.x - x, dy = part.y - y;
      const distance = Math.hypot(dx, dy);
      if (distance >= 150) continue;
      if (part.is("Barrel")) part.breakApart();
      else {
        const push = (1 - distance / 180) * part.physics.mass;
        part.physics.applyImpulse(Math.sign(dx) * 330 * push, -560 * push);
      }
    }
  }
}
