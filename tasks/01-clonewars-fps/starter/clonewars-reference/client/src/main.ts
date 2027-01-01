import { GameApp } from './game/GameApp.js';

const app = document.getElementById('app');
if (app) {
  new GameApp(app);
}
