export default class Result extends Scene {
  onStart() {
    const result = game.vars.result;
    const next = game.find("next");
    next.visible = Boolean(result?.next);
    next.button.enabled = next.visible;
    if (!result) return;
    game.find("title").text = result.title;
    game.find("summary").text = result.summary;
    game.find("retry").destination = result.retry;
    if (next.visible) next.destination = result.next;
  }
}
