import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/inter/800.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import { render } from 'solid-js/web';
import App from './App';
import { initLocale } from './i18n';
import { initTheme } from './stores/themeStore';
import './styles/tokens.css';

initTheme();

const root = document.getElementById('root');

if (!root) {
  throw new Error('Root-Element #root wurde im Dokument nicht gefunden.');
}

void initLocale().then(() => render(() => <App />, root));
