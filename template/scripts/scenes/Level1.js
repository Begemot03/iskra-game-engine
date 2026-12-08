export default class extends Scene {
  onStart() {
    game.vars.score = 0;
    log("Уровень 1 загружен, монет на уровне:", game.count("Coin"));
  }
}
