export default class Result extends Scene {
  onStart() {
    // При запуске этой сцены отдельно F5 покажет текст из редактора.
    const result = game.vars.result;
    if (result) {
      game.find("title").text = result.title;
      game.find("summary").text = result.summary;
    }
    const hero = game.find("hero");
    hero.opacity = 0;
    hero.tween({ opacity: 1 }, 0.45);
  }
}
