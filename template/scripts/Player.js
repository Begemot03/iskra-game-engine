// Скрипт объекта Player. `this` — это экземпляр игрока.
export default class Player extends Sprite {
  onCreate() {
    camera.follow(this, 10); // камера плавно следует за игроком
  }

  onUpdate(dt) {
    const p = this.platform;
    if (p.vx < 0) this.flipX = true;
    else if (p.vx > 0) this.flipX = false;

    if (!p.onFloor) this.play("jump");
    else if (Math.abs(p.vx) > 10) this.play("run");
    else this.play("idle");

    if (this.y > game.layoutHeight + 64) this.die();
  }

  onJump() {
    audio.play("jump", { volume: 0.5 });
  }

  /** @param {Instance} other */
  onCollide(other) {
    if (other.is("Coin")) {
      game.vars.score++;
      audio.play("coin", { volume: 0.6 });
      spawn("Sparkle", other.x, other.y);
      other.destroy();
    } else if (other.is("Enemy")) {
      // прыжок сверху на врага — убивает его
      if (this.platform.vy > 0 && this.bbox.bottom < other.y) {
        other.destroy();
        this.platform.vy = -420;
        camera.shake(4, 0.2);
        audio.play("hit", { volume: 0.4, rate: 1.6 });
      } else {
        this.die();
      }
    } else if (other.is("Flag")) {
      audio.play("win");
      game.goto("Win");
    }
  }

  die() {
    if (this.dead) return;
    this.dead = true;
    audio.play("hit");
    camera.shake(10, 0.4);
    this.flash(0.06, 1);
    this.platform.enabled = false;
    this.after(0.7, () => game.restart());
  }
}
