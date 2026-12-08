// Главный скрипт: работает всё время, во всех сценах.
export default {
  onStart() {
    game.vars.score = 0;
  },
  onUpdate(dt) {
    if (input.pressed("r") && game.scene === "Level1") game.restart();
    if (input.pressed("m")) audio.muted = !audio.muted;
  },
};
