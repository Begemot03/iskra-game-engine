const LEVELS = [
  { scene: "Yard", title: "Мишень", shots: 3, hint: "Попадите в круг на ящике." },
  { scene: "Supports", title: "На подпорках", shots: 3, hint: "Выбейте опору под балкой, чтобы уронить мишени." },
  { scene: "Foundry", title: "Цепная реакция", shots: 2, hint: "Ударьте по бочке с молнией: взрыв достанет соседнюю." },
];
const MAX_PULL = 105;
const LAUNCH_SPEED = 9.5;

export default class Yard extends Scene {
  onStart() {
    this.index = LEVELS.findIndex(level => level.scene === game.scene);
    this.level = LEVELS[this.index];
    this.ball = game.find("ball");
    this.anchor = { x: this.ball.x, y: this.ball.y };
    this.lowestY = game.find("ground").bbox.top - this.ball.height / 2;
    this.angle = 0.60;
    this.pull = 76;
    this.shots = 0;
    game.find("status").text = (this.index + 1) + " / 3   " + this.level.title;
    game.find("hint").text = this.level.hint + "\nТяните шар или задайте бросок клавишами.";
    this.reload();
  }

  reload() {
    this.ball.physics.setVelocity(0, 0);
    this.ball.physics.angularVelocity = 0;
    this.ball.physics.bodyType = 1;
    this.ball.angle = 0;
    this.ball.setPosition(this.anchor.x, this.anchor.y);
    this.flying = false;
    this.aiming = false;
    this.pointerId = null;
    this.flightTime = 0;
    this.restTime = 0;
    game.find("counter").text = "Шары   " + (this.level.shots - this.shots);
  }

  onUpdate(dt) {
    if (input.pressed("escape")) return game.goto("Menu");
    if (input.pressed("r")) return game.restart();
    const cleared = game.count("Target") === 0;
    if (this.flying) {
      this.flightTime += dt;
      const ball = this.ball;
      const outside = ball.x < -40 || ball.x > game.layoutWidth + 40 || ball.y > game.layoutHeight + 40;
      const moving = game.all("Structure").some(part => Math.hypot(part.physics.vx, part.physics.vy) > 15 || Math.abs(part.physics.angularVelocity) > 15);
      const resting = cleared || outside || this.flightTime > 8 || Math.hypot(ball.physics.vx, ball.physics.vy) < 35;
      this.restTime = !moving && resting ? this.restTime + dt : 0;
      if (this.restTime > 0.65) {
        if (cleared || this.shots === this.level.shots) return this.finish(cleared);
        this.reload();
      }
      return;
    }

    const ball = this.ball;
    if (cleared) return this.finish(true);
    const pointers = input.pointers;
    const press = pointers.find(p => p.pressed && Math.hypot(p.x - ball.x, p.y - ball.y) <= 40);
    if (this.pointerId === null && press) this.pointerId = press.id;
    let launch = false;
    if (this.pointerId !== null) {
      const p = pointers.find(touch => touch.id === this.pointerId);
      if (!p) return this.reload();
      const dx = Math.max(0, this.anchor.x - p.x);
      const dy = Math.min(this.lowestY, p.y) - this.anchor.y;
      this.angle = Math.atan2(dy, dx);
      this.pull = Math.min(MAX_PULL, Math.hypot(dx, dy));
      this.aiming = true;
      launch = p.released;
      if (launch && this.pull < 8) return this.reload();
    } else {
      const x = input.axisX, y = input.axisY;
      launch = input.pressed("space");
      if (x || y || launch) {
        this.aiming = true;
        this.angle = clamp(this.angle - y * dt, 0.04, 1.42);
        this.pull = clamp(this.pull + x * 64 * dt, 16, MAX_PULL);
      }
    }
    if (this.aiming) {
      const dx = Math.cos(this.angle) * this.pull;
      const dy = Math.min(this.lowestY - this.anchor.y, Math.sin(this.angle) * this.pull);
      ball.setPosition(this.anchor.x - dx, this.anchor.y + dy);
      const vx = dx * LAUNCH_SPEED, vy = -dy * LAUNCH_SPEED;
      if (launch) {
        ball.physics.bodyType = 0;
        ball.physics.setVelocity(vx, vy);
        this.flying = true;
        this.pointerId = null;
        this.shots++;
        game.find("counter").text = "Шары   " + (this.level.shots - this.shots);
        audio.play("release");
        return;
      }
      for (let i = 1; i <= 9; i++) {
        const t = i * 0.065;
        const y = ball.y + vy * t + physics.gravity * t * t / 2;
        if (y > this.lowestY) break;
        draw.circle(ball.x + vx * t, y, 3, "#385d52", { alpha: 1 - i / 12 });
      }
    }
    const band = { thickness: 5, layer: "Background" };
    draw.line(this.anchor.x - 24, this.anchor.y, ball.x, ball.y, "#44352d", band);
    draw.line(ball.x, ball.y, this.anchor.x + 24, this.anchor.y, "#66493c", band);
  }

  finish(won) {
    const key = "shots-" + game.scene;
    const best = storage.load(key);
    if (won && (best === null || this.shots < best)) storage.save(key, this.shots);
    const next = won && LEVELS[this.index + 1];
    game.vars.result = {
      title: won ? (next ? "Мишени разбиты!" : "Мастерская пройдена!") : "Шары закончились",
      summary: this.level.title + "   ·   Броски: " + this.shots + "   ·   Рекорд: " + (storage.load(key) ?? "—"),
      retry: game.scene, next: next ? next.scene : null,
    };
    game.goto("Result");
  }
}
