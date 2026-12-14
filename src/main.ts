import '@fontsource/bricolage-grotesque/700.css';
import '@fontsource/bricolage-grotesque/800.css';
import './styles.css';
import { createGameApp } from './app/gameApp';

const root = document.getElementById('app');

if (root) {
  createGameApp(root);
}
