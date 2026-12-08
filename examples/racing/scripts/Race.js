const LANES = [368, 512, 656];
const ROW_SPACING = 340;

export default class Race extends Scene {
  onStart() {
    this.car = game.find("player");
    this.road = game.find("road");
    this.lights = game.find("lights");
    game.find("leftPad").button.inputAction = "laneLeft";
    game.find("rightPad").button.inputAction = "laneRight";
    game.find("boostPad").button.inputAction = "boost";
    const sectors = game.all("Sector").sort((a, b) => a.order - b.order);
    this.rows = [];
    for (const sector of sectors) {
      sector.visible = false;
      for (const pattern of sector.rows.trim().split(/\s+/)) this.rows.push({ sector, pattern });
    }
    this.finishAt = this.rows.length * ROW_SPACING + this.car.y + 80;
    this.lane = 1;
    this.distance = 0;
    this.row = 0;
    this.elapsed = 0;
    this.charge = 0;
    this.boost = 0;
    this.damaged = false;
    this.slow = 0;
    this.trail = 0;
    this.passes = 0;
  }

  onUpdate(dt) {
    if (input.pressed("escape")) return game.goto("Menu");
    if (!game.paused) this.updateRace(dt);
    for (const car of game.all("Traffic")) {
      if (car.guide && car.y < this.car.y - 72) {
        draw.line(car.gapX - 12, car.y, car.gapX, car.y - 10, "#9bf6dc", { thickness: 3 });
        draw.line(car.gapX, car.y - 10, car.gapX + 12, car.y, "#9bf6dc", { thickness: 3 });
      }
    }
  }

  updateRace(dt) {
    this.elapsed += dt;
    const left = input.actionPressed("laneLeft");
    const right = input.actionPressed("laneRight");
    this.lane = clamp(this.lane + Number(right) - Number(left), 0, 2);
    this.car.moveToward(LANES[this.lane], this.car.y, 750 * dt);

    if (input.actionPressed("boost") && this.charge === 2 && this.boost <= 0) {
      this.charge = 0;
      this.boost = 2.4;
      audio.play("boost");
    }
    const speed = this.slow > 0 ? 165 : this.boost > 0 ? 470 : 285;
    const step = speed * dt;
    this.distance += step;
    this.boost -= dt;
    this.slow -= dt;
    this.road.offsetY -= step;
    this.lights.offsetY -= step * 0.65;
    if (this.boost > 0) {
      this.trail -= dt;
      if (this.trail <= 0) {
        spawn("Exhaust", this.car.x, this.car.bbox.bottom - 5);
        this.trail = 0.08;
      }
    }
    if (this.row < this.rows.length && this.distance >= this.row * ROW_SPACING) {
      this.spawnRow(this.rows[this.row++]);
    }
    for (const car of game.all("Traffic")) {
      car.y += step;
      if (this.car.overlaps(car)) {
        car.destroy();
        if (this.slow > 0) continue;
        audio.play("impact");
        if (this.damaged) return this.finish(false);
        this.damaged = true;
        this.charge = 0;
        this.boost = 0;
        this.slow = 1.3;
        this.car.flash(0.12, this.slow);
      } else if (!car.passed && car.y >= this.car.y) {
        car.passed = true;
        if (Math.abs(car.x - this.car.x) < 108 && this.slow <= 0) {
          this.charge = Math.min(2, this.charge + 1);
          this.passes++;
          audio.play("pass", { volume: 0.5 });
        }
      }
      if (car.alive && car.y > game.layoutHeight + 40) car.destroy();
    }
    game.find("chargeLamp").opacity = this.charge === 2 || this.boost > 0 ? 1 : 0.22;
    const remaining = Math.max(0, this.finishAt - this.distance);
    game.find("counter").text = Math.ceil(remaining / 5) + " м\n" + this.elapsed.toFixed(1) + " с";
    game.find("turbo").text = (this.damaged ? "Кузов повреждён" : "Кузов цел") + "\nОбгоны   " + this.passes;
    game.find("boostPad").text = this.boost > 0 ? "»  Разгон" : "»  Турбо   " + this.charge + "/2";
    if (remaining < this.car.y + 16) {
      if (!this.line) this.line = spawn("FinishLine", LANES[1], -16, { layer: "Background" });
      this.line.y = this.car.y - remaining;
    }
    if (remaining === 0) this.finish(true);
  }

  spawnRow({ sector, pattern }) {
    game.find("status").text = sector.text;
    game.find("hint").text = sector.hint;
    // Символы идут слева направо: точка — просвет, X — машина.
    const open = LANES.filter((_, lane) => pattern[lane] === ".");
    if (!open.length) return;
    let guide = sector.order > 1;
    LANES.forEach((x, lane) => {
      if (pattern[lane] !== "X") return;
      const gap = open.reduce((a, b) => Math.abs(x - a) < Math.abs(x - b) ? a : b);
      const offset = sector.order > 1 ? Math.sign(gap - x) * 48 : 0;
      const car = spawn("Traffic", x + offset, -40);
      car.guide = guide;
      car.gapX = gap;
      guide = false;
    });
  }

  finish(won) {
    const old = storage.load("best-time");
    if (won && (old === null || this.elapsed < old)) storage.save("best-time", this.elapsed);
    const best = storage.load("best-time");
    game.vars.result = {
      title: won ? "Финиш!" : "Сход с трассы",
      summary: this.elapsed.toFixed(1) + " с   ·   " + this.passes + " обг.\nЛучшее время\n" + (best === null ? "—" : best.toFixed(1) + " с"),
    };
    game.goto("Result");
  }
}
