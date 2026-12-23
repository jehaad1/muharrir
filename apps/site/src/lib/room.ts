/** How tall each demo is on a wide and on a narrow screen: its place is kept until it runs, so the page does not move. */
const HEIGHTS: Readonly<Record<string, readonly [wide: number, narrow: number]>> = {
  ai: [249, 233],
  arabic: [291, 354],
  article: [495, 651],
  blocks: [495, 651],
  chat: [239, 239],
  collab: [234, 426],
  comment: [106, 106],
  comments: [891, 960],
  "custom-block": [308, 318],
  database: [658, 642],
  document: [524, 680],
  hero: [620, 620],
  inline: [96, 96],
  markdown: [421, 772],
  media: [477, 327],
  mini: [106, 106],
  presets: [495, 651],
  readonly: [423, 491],
  search: [269, 380],
  static: [322, 306],
  styling: [423, 491],
  tables: [404, 441],
  versions: [322, 455],
};

/** The space a demo takes, for the page as it is sent. */
export const roomFor = (name: string): string => {
  const [wide, narrow] = HEIGHTS[name] ?? [240, 240];
  return `--wide: ${wide}px; --narrow: ${narrow}px`;
};
