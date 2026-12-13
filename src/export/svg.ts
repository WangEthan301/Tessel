import { PALETTE } from '../core/palette';
import { type RepeatUnit, repeatUnit } from '../core/tile/repeat';
import { coloursUsed, designName } from '../core/tile/tile';
import type { ColourId, Rect, TileDoc } from '../core/types';

/**
 * The repeat unit as shapes, for print shops and designers who want something that stays sharp at any
 * size. One user unit is one cell.
 */
export function tileSvg(doc: TileDoc): string {
  const unit = repeatUnit(doc);
  const inches = (cells: number) => (doc.tileInches * cells) / doc.size;
  const [ground, ...others] = coloursUsed(doc);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${inches(unit.cols)}in" height="${inches(unit.rows)}in" viewBox="0 0 ${unit.cols} ${unit.rows}" shape-rendering="crispEdges">`,
    `<title>${escapeXml(designName(doc))}</title>`,
    `<rect width="${unit.cols}" height="${unit.rows}" fill="${PALETTE[ground].hex}"/>`,
    ...others.map((colour) => `<path fill="${PALETTE[colour].hex}" d="${blocksOf(colour, unit).map(outline).join('')}"/>`),
    '</svg>',
    '',
  ].join('\n');
}

/**
 * Blocks that cover one colour without overlapping: runs along each row, joined to the block above when
 * they line up. Left as separate squares, neighbours would show hairline gaps when printed.
 */
function blocksOf(colour: ColourId, { cols, rows, cells }: RepeatUnit): Rect[] {
  const blocks: Rect[] = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const start = x;
      while (x < cols && cells[y * cols + x] === colour) x++;
      const w = x - start;
      if (w === 0) continue;
      const above = blocks.find((b) => b.x === start && b.w === w && b.y + b.h === y);
      if (above) above.h++;
      else blocks.push({ x: start, y, w, h: 1 });
    }
  }
  return blocks;
}

function outline({ x, y, w, h }: Rect): string {
  return `M${x} ${y}h${w}v${h}h-${w}z`;
}

function escapeXml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}
