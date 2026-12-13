import { DEFAULT_CALIBRATION, DEFAULT_SETTINGS } from '../../src/core/settings';
import { createDoc } from '../../src/core/tile/tile';
import type { Session } from '../../src/replay/session';
import { EDITOR } from './layout';
import { Performer } from './performer';

const at = (row: number, column: number) => row * 16 + column;

/**
 * What "Watch a demo" plays: one person drawing a quarter of a flower and turning it into cloth. It is a
 * simulated person, noise and all, going through the real engine, and the app always labels it a replay.
 */
export function demoSession(seed = 2026): Session {
  const person = new Performer({ seed, angleNoise: 0.14, tilt: 2, layout: EDITOR });
  person.wait(900).pointAt(at(8, 8)).wait(300);

  person.say('mirror both').wait(1000);
  person.say('coral').wait(700);
  person.paintThrough([at(5, 7), at(4, 7), at(3, 6), at(3, 5), at(2, 4), at(3, 3), at(4, 2), at(5, 3), at(6, 3), at(7, 4), at(7, 5)], 430);
  person.pointAt(at(5, 5)).wait(450).say('fill').wait(1100);

  person.say('mustard').wait(500).paintThrough([at(6, 7), at(7, 7), at(7, 6)], 480);
  person.say('teal').wait(500).paintThrough([at(3, 7), at(1, 7)], 620).paintThrough([at(2, 6)], 300);
  person.paintThrough([at(7, 3), at(7, 1)], 620).paintThrough([at(6, 2)], 300);

  // Out of the way, so there's nothing over the cloth.
  person.pointAt({ x: 660, y: 26 }).wait(300).say('repeat').wait(3000);
  person.say('half drop').wait(2400);
  person.say('show tote').wait(2300);
  person.say('show phone case').wait(2300);
  person.say('fabric').wait(1200);

  // And without a word: the background changes everywhere at once.
  person.pointAt('colour:cream').wait(1150).pointAt('swap').wait(1150).pointAt('colour:navy').wait(1300);
  person.pointAt({ x: 660, y: 26 }).wait(2200);
  person.say('show cushion').wait(2200).say('show wallpaper').wait(3200);

  const inputs = person.inputs();
  return { calibration: DEFAULT_CALIBRATION, settings: { ...DEFAULT_SETTINGS, camera: false }, doc: createDoc('demo'), inputs };
}
