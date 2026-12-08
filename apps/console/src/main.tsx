import '@fontsource-variable/plus-jakarta-sans';
import './styles.css';
import { brand } from '@fsm/brand';
import iconUrl from '@fsm/brand/icon.svg';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';

document.title = brand.consoleName;
const favicon = document.createElement('link');
favicon.rel = 'icon';
favicon.type = 'image/svg+xml';
favicon.href = iconUrl;
document.head.append(favicon);

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
