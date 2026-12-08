export default class Result extends Scene {
  onStart() {
    const result = game.vars.result;
    if (result) {
      game.find("title").text = result.title;
      game.find("summary").text = result.summary;
    }
  }
}
