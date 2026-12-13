import { createPainter } from './app/painter';
import { createRuntime } from './app/runtime';
import { mount } from './ui/mount';

const app = createRuntime();
mount(document.getElementById('root')!, app, createPainter(app));
