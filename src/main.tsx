import { createPainter } from './app/painter';
import { createRuntime } from './app/runtime';
import { mount } from './ui/mount';

const app = createRuntime();
mount(document.getElementById('root')!, app, createPainter(app));

// For tests/browser: a way to see what the engine thinks is going on.
if (new URLSearchParams(location.search).has('test')) Object.assign(window, { tessel: app });
