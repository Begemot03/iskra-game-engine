export default class Depot extends Scene {
  onStart() {
    this.runner = game.find("runner");
    this.exit = game.find("exit");
    this.exit.opacity = 0.35;
    this.total = game.count("Cell");
    this.elapsed = 0;
    this.updateCounter();
  }

  updateCounter() {
    const remaining = game.count("Cell");
    this.exit.opacity = remaining ? 0.35 : 1;
    game.find("status").text = remaining
      ? "Батареи   " + (this.total - remaining) + " / " + this.total
      : "Питание подано. К выходу →";
  }

  onUpdate(dt) {
    if (input.pressed("escape")) return game.goto("Menu");
    if (input.pressed("r")) return game.restart();
    this.elapsed += dt;
    const runner = this.runner;
    const finger = input.pointers.find(p => !p.released);
    if (finger) {
      const dx = finger.x - runner.x, dy = finger.y - runner.y;
      if (dx > 8) runner.eightDir.simulateRight();
      if (dx < -8) runner.eightDir.simulateLeft();
      if (dy > 8) runner.eightDir.simulateDown();
      if (dy < -8) runner.eightDir.simulateUp();
    }
    if (runner.overlaps("Drone")) {
      audio.play("alarm");
      game.vars.result = { title: "Обнаружен", summary: "Дроны теряют след за пределами радиуса.\nОбойдите стеллаж с другой стороны." };
      return game.goto("Result");
    }
    const cell = runner.overlaps("Cell");
    if (cell) {
      cell.destroy();
      audio.play("charge");
      this.updateCounter();
    }
    if (!game.count("Cell") && runner.overlaps(this.exit)) {
      const best = Math.min(this.elapsed, storage.load("depot-best", this.elapsed));
      storage.save("depot-best", best);
      game.vars.result = { title: "Смена окончена", summary: "Время   " + this.elapsed.toFixed(1) + " с\nЛучшее   " + best.toFixed(1) + " с" };
      game.goto("Result");
    }
  }
}
