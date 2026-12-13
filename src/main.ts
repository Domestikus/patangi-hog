import '@fontsource/bricolage-grotesque/700.css';
import '@fontsource/bricolage-grotesque/800.css';

const root = document.getElementById('app');

if (root) {
  const stage = document.createElement('div');
  stage.dataset.stage = 'patang-hog';
  root.replaceChildren(stage);
}
