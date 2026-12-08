export default class Harbour extends Scene {
  onStart() {
    this.crane = game.find("crane");
    this.worker = game.find("worker");
    this.deck = game.find("deck");
    this.cable = physics.rope(this.crane, this.worker);
    this.direction = 1;
    this.flight = 0;
    this.landed = 0;
  }

  onUpdate(dt) {
    if (input.pressed("escape")) return game.goto("Menu");
    if (input.pressed("r")) return game.restart();
    const crane = this.crane, worker = this.worker, deck = this.deck;
    if (crane.x >= game.width - 80) this.direction = -1;
    if (crane.x <= 80) this.direction = 1;
    crane.physics.setVelocity(this.direction * crane.speed, 0);
    if (this.cable) {
      draw.line(crane.x, crane.y, worker.x, worker.y, "#f6dd9e", { thickness: 2, layer: "Rigging" });
      if (input.pressed("space") || input.pointers.some(p => p.pressed)) {
        this.cable.remove();
        this.cable = null;
        audio.play("release");
        game.find("status").text = "Трос отцеплен";
      }
      return;
    }
    this.flight += dt;
    const offset = Math.abs(worker.x - deck.x);
    const height = deck.bbox.top - worker.y;
    const onDeck = offset < deck.width / 2 && height >= -8 && height < 72 && Math.abs(worker.physics.vy) < 80;
    this.landed = onDeck ? this.landed + dt : 0;
    if (this.landed >= 0.65) {
      const score = Math.max(1, Math.round(100 * (1 - offset / (deck.width / 2))));
      const best = Math.max(score, storage.load("landing-best", 0));
      storage.save("landing-best", best);
      audio.play("signal");
      game.vars.result = { title: "На борту!", summary: "Точность посадки   " + score + " / 100\nРекорд   " + best + " / 100" };
      return game.goto("Result");
    }
    if (worker.y > game.height + 40 || this.flight > 8) {
      game.vars.result = { title: "Мимо палубы", summary: "После отцепки манекен сохраняет скорость.\nОтпустите трос чуть раньше." };
      game.goto("Result");
    }
  }
}
