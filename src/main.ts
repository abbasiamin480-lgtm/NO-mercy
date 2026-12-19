import './style.css';
import { Game } from './game/Game';

const root = document.getElementById('game-root');
if (!root) {
  throw new Error('Could not find #game-root container.');
}

new Game(root);
