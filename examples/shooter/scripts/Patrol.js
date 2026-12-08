const CHARGE = 4;

export default class Patrol extends Scene {
  onStart() {
    this.ship = game.find("player");
    this.field = game.find("field");
    this.pad = game.find("impulsePad");
    this.wave = 1;
    this.shields = 3;
    this.score = 0;
    this.charge = 0;
    this.reload = cooldown(0.2);
    this.invincible = 0;
    this.enemyReload = 2;
    this.touchId = null;
    this.ripple = 0;
    this.startWave();
  }

  startWave() {
    const titles = ["Строй", "Пикировщики", "Флагман"];
    game.find("wave").text = this.wave + " / 3   " + titles[this.wave - 1];
    game.find("hint").text = [
      "Разбейте строй до\nлинии обороны.",
      "Пунктир показывает\nкурс пикировщика.",
      "Уйдите из коридора.\nБейте в открытое ядро!",
    ][this.wave - 1];
    this.enemyReload = 1.6;
    if (this.wave === 2) {
      for (let col = 0; col < 4; col++) {
        for (let row = 0; row < 2; row++) {
          const enemy = spawn("Diver", 315 + col * 128, 52 + row * 62);
          enemy.homeX = enemy.x;
          enemy.homeY = enemy.y;
        }
      }
    } else if (this.wave === 3) {
      this.boss = spawn("Flagship", 520, 84);
    }
  }

  onUpdate(dt) {
    if (input.pressed("escape")) return game.goto("Menu");
    if (!game.paused) this.updatePatrol(dt);
    if (this.diver?.alive && this.diveTime < 0.85) {
      const enemy = this.diver;
      for (let i = 1; i <= 10; i++) {
        draw.circle(enemy.x + (this.targetX - enemy.x) * i / 10, enemy.y + (410 - enemy.y) * i / 10, 2, "#ffd08b");
      }
    }
    if (this.ripple > 0) {
      draw.circle(this.ship.x, this.ship.y, (0.35 - this.ripple) * 1000, "#96fff1",
        { outline: true, thickness: 4, alpha: this.ripple / 0.35 });
    }
  }

  updatePatrol(dt) {
    this.field.offsetY -= 24 * dt;
    this.invincible -= dt;
    this.movePlayer(dt);
    if (this.wave < 3) {
      const enemies = game.all("Raider");
      this.enemyReload -= dt;
      if (enemies.length && this.enemyReload <= 0) {
        const attacker = choose(enemies);
        if (this.wave === 1) spawn("EnemyPulse", attacker.x, attacker.y + 16, { angle: 90 });
        else if (!this.diver?.alive) {
          this.diver = attacker;
          this.targetX = this.ship.x;
          this.diveTime = 0;
          this.returning = false;
        }
        this.enemyReload = this.wave === 1 ? 1.65 : 0.85;
      }
      for (const enemy of enemies) {
        if (this.wave === 1) {
          enemy.y += 8 * dt;
          if (enemy.y >= 455) return this.finish(false);
        } else if (enemy === this.diver) this.updateDive(enemy, dt);
        if (enemy.overlaps(this.ship)) {
          this.hit();
          enemy.destroy();
        }
      }
    }
    this.resolveShots();
    if (this.shields <= 0) return this.finish(false);
    if (this.boss) {
      if (this.boss.hull <= 0) return this.finish(true);
      game.find("wave").text = "3 / 3   Флагман\nКорпус   " + this.boss.hull;
    }
    if (this.wave < 3 && !game.count("Raider")) {
      for (const shot of game.all("Projectile")) shot.destroy();
      this.wave++;
      this.startWave();
    }
    this.ripple -= dt;
    game.find("counter").text = "Щит   " + "◆".repeat(Math.max(0, this.shields)) + "\nОчки   " + this.score;
    this.pad.text = this.charge === CHARGE ? "◎  Импульс готов" : "◎  Импульс   " + this.charge + "/" + CHARGE;
  }

  movePlayer(dt) {
    const ship = this.ship;
    const pointers = input.pointers;
    const press = pointers.find(p => p.pressed && p.x >= this.field.x);
    if (this.touchId === null && press) this.touchId = press.id;
    const finger = pointers.find(p => p.id === this.touchId && !p.released);
    if (finger) ship.moveToward(finger.x, finger.y - 36, 460 * dt);
    else {
      this.touchId = null;
      const x = input.axisX, y = input.axisY;
      const speed = 320 * dt / Math.max(1, Math.hypot(x, y));
      ship.x += x * speed;
      ship.y += y * speed;
    }
    ship.x = clamp(ship.x, this.field.x + ship.width / 2, game.layoutWidth - ship.width / 2);
    ship.y = clamp(ship.y, 250, game.layoutHeight - ship.height / 2);
    if ((finger || input.actionDown("fire")) && this.reload.tryUse()) {
      spawn("Pulse", ship.x, ship.bbox.top, { angle: -90 });
      audio.play("shot", { volume: 0.18 });
    }
    if (this.charge === CHARGE && input.actionPressed("impulse")) {
      for (const shot of game.all("EnemyPulse")) shot.destroy();
      this.charge = 0;
      this.ripple = 0.35;
      audio.play("impulse");
    }
  }

  updateDive(enemy, dt) {
    this.diveTime += dt;
    if (this.diveTime < 0.85) return;
    if (this.returning) {
      if (enemy.moveToward(enemy.homeX, enemy.homeY, 340 * dt)) this.diver = null;
    } else if (enemy.moveToward(this.targetX, 410, 320 * dt)) {
      spawn("EnemyPulse", enemy.x, enemy.y, { angle: 90 });
      this.returning = true;
    }
  }

  resolveShots() {
    for (const shot of game.all("Pulse")) {
      const enemy = shot.overlaps("Raider");
      if (enemy) {
        spawn("Explosion", enemy.x, enemy.y);
        enemy.destroy();
        this.score += 100;
        this.charge = Math.min(CHARGE, this.charge + 1);
        audio.play("hit", { volume: 0.35 });
        shot.destroy();
      } else if (this.boss && shot.overlaps(this.boss)) {
        if (this.boss.hitAt(shot.x)) {
          spawn("Explosion", shot.x, shot.y);
          this.score += 50;
        }
        shot.destroy();
      }
    }
    for (const shot of game.all("EnemyPulse")) {
      if (shot.overlaps(this.ship)) {
        shot.destroy();
        this.hit();
      }
    }
  }

  hit() {
    if (this.invincible > 0) return;
    this.shields--;
    this.invincible = 0.95;
    this.ship.flash(0.1, this.invincible);
    audio.play("hit");
  }

  finish(won) {
    const bonus = won ? this.shields * 250 : 0;
    this.score += bonus;
    const best = Math.max(this.score, storage.load("high-score", 0));
    storage.save("high-score", best);
    game.vars.result = {
      title: won ? "Сектор чист!" : "Рубеж пал",
      summary: "Очки   " + this.score + "\nЗа щит   +" + bonus + "\nРекорд   " + best,
    };
    game.goto("Result");
  }
}
