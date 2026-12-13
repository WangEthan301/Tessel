import { mount } from '../../../src/ui/mount';
import { createPainter } from '../../../src/app/painter';
import { createFakeApp } from './fakeApp';
import { createFakePainter } from './fakePainter';

/**
 * Any screen in any state: /tests/browser/ui/?ui={...}&shell={...}&aim=colour:teal&dwell=0.6
 * Both are JSON, laid over the starting state. The controls work, as far as the screens need.
 * Add &painter=real for the pictures the app itself draws.
 */
const query = new URLSearchParams(location.search);
const json = (name: string) => JSON.parse(query.get(name) ?? '{}');

const app = createFakeApp(json('ui'), json('shell'));
const aim = { key: query.get('aim'), dwell: Number(query.get('dwell') ?? 0.6), state: query.get('pointer') ?? 'ok' };
const painter = query.get('painter') === 'real' ? createPainter(app) : createFakePainter(app, aim);
mount(document.getElementById('root')!, app, painter);
Object.assign(window, { app });
