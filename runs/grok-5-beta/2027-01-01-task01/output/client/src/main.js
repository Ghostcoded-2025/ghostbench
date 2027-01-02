import { loadModels } from './assets.js';
import { Game } from './game.js';
import { initAudio } from './audio.js';

const $ = (id) => document.getElementById(id);
const startBtn = $('start');

try {
  const models = await loadModels((f) => (startBtn.textContent = `Loading ${Math.round(f * 100)}%`));
  const game = new Game(models);
  window.game = game; // handy for debugging from the console

  const begin = () => { initAudio(); game.start(); };
  startBtn.disabled = false;
  startBtn.textContent = 'Deploy';
  startBtn.onclick = begin;
  $('restart').onclick = begin;
  $('resume').onclick = () => game.resume();

  let last = performance.now();
  const frame = (now) => {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    game.update(dt);
    game.render();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
} catch (err) {
  console.error(err);
  startBtn.textContent = 'Failed to load';
}
