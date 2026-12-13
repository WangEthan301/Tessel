import type { Rect } from '../../core/types';
import { DESK } from '../ink';
import type { Context } from '../layers';
import { black, fillWeave, white } from '../light';
import { easeInOut } from '../motion';

/** The plain table things are photographed on: the desk colour, lit from the top left. */
export function drawGround(ctx: Context, view: Rect) {
  ctx.fillStyle = DESK;
  ctx.fillRect(view.x, view.y, view.w, view.h);
  ctx.fillStyle = white(0.62);
  ctx.fillRect(view.x, view.y, view.w, view.h);
  // One slow fall from light to shade. Two that met would leave a ring where they did.
  const x = view.x + view.w * 0.28;
  const y = view.y + view.h * 0.2;
  const away = ctx.createRadialGradient(x, y, 0, x, y, Math.hypot(view.w, view.h) * 0.85);
  for (let t = 0; t <= 1; t += 0.125) away.addColorStop(t, black(0.2 * easeInOut(t)));
  ctx.fillStyle = away;
  ctx.fillRect(view.x, view.y, view.w, view.h);
  // Barely there, but it stops the gradient showing as bands.
  fillWeave(ctx, 2, 0.02);
}
