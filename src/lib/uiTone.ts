/**
 * One look for summary tiles and page-header icons across the app: a white card with a thin border, and a
 * soft tinted icon chip whose colour sits on the icon itself (text colour is forced black site-wide, icons are not).
 * The class names are written out in full so Tailwind finds them.
 */

export const TILE_CARD = 'border-[#e4e9f2] bg-white';

/** Brand chip for page-header icons. */
export const HEADER_ICON = 'bg-[#eef3ff] [&_svg]:text-[#2348c8]';

const SOFT_TILES: Record<string, string> = {
  'bg-[#2348c8]': 'bg-[#eef3ff] [&_svg]:text-[#2348c8]',
  'bg-blue-600': 'bg-blue-50 [&_svg]:text-blue-600',
  'bg-violet-600': 'bg-violet-50 [&_svg]:text-violet-600',
  'bg-emerald-600': 'bg-emerald-50 [&_svg]:text-emerald-600',
  'bg-cyan-600': 'bg-cyan-50 [&_svg]:text-cyan-600',
  'bg-red-600': 'bg-red-50 [&_svg]:text-red-600',
  'bg-rose-600': 'bg-rose-50 [&_svg]:text-rose-600',
  'bg-orange-500': 'bg-orange-50 [&_svg]:text-orange-600',
  'bg-amber-500': 'bg-amber-50 [&_svg]:text-amber-600',
};

/** The soft version of a solid icon tile colour such as `bg-red-600`. */
export function softTile(tile: string) {
  return SOFT_TILES[tile] ?? SOFT_TILES['bg-[#2348c8]'];
}
