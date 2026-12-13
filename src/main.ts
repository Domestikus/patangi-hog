import '@fontsource/bricolage-grotesque/700.css';
import '@fontsource/bricolage-grotesque/800.css';

const root = document.getElementById('app');

if (root) {
  const mount = document.createElement('div');
  mount.dataset.appRoot = 'patang-hog';
  root.replaceChildren(mount);
}
