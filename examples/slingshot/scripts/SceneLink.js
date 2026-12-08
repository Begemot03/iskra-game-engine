// В инспекторе каждой кнопки укажите сцену назначения и горячую клавишу.
export default class SceneLink extends Text {
  onClick() {
    game.goto(this.destination);
  }

  onUpdate() {
    if (this.visible && input.pressed(this.shortcut)) this.onClick();
  }
}
