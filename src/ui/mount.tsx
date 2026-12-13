import { createRoot } from 'react-dom/client';
import type { App, Painter } from '../app/contract';
import { Studio } from './Studio';
import { Tessel } from './context';
import '@fontsource-variable/atkinson-hyperlegible-next';
import './tokens.css';
import './base.css';
import './editor.css';
import './screens.css';
import './welcome.css';

export function mount(root: HTMLElement, app: App, painter: Painter): void {
  createRoot(root).render(
    <Tessel value={{ app, painter, subscribe: (listener) => app.subscribe(listener) }}>
      <Studio />
    </Tessel>,
  );
}
