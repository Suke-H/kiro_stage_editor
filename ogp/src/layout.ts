import { GRID_CELL_TYPES, Grid } from "@/types/grid";
import { PANEL_CELL_TYPES, Panel } from "@/types/panel";

export const WIDTH = 1200;
export const HEIGHT = 630;

export type Rect = { x: number; y: number; size: number };
export type Tile = Rect & { picture: string };

export type OgpLayout = {
  /** 盤面とパネルのマス画像 */
  tiles: Tile[];
  /** パネル置き場の角丸の背景 */
  panelArea: { x: number; y: number; w: number; h: number };
  /** 切り取りパネルのハサミ */
  scissors: Rect[];
};

// 盤面: 左側 640x570 に収める
const STAGE = { x: 40, y: 30, w: 660, h: 570, maxW: 640 };
// パネル: 右側に行詰めで並べる
const PANEL = { x: 740, y: 40, w: 420, h: 550 };
const GAP_RATIO = 0.1;
const ICON_RATIO = 0.55;
const MAX_PANEL_CELL = 90;

const gapOf = (size: number) => Math.max(2, Math.floor(size * GAP_RATIO));
const span = (n: number, size: number) => n * size + (n - 1) * gapOf(size);

export const layoutStage = (grid: Grid, panels: Panel[]): OgpLayout => {
  const tiles: Tile[] = [];
  const scissors: Rect[] = [];

  // ---- 盤面 ----
  const gh = grid.length;
  const gw = Math.max(...grid.map((row) => row.length));
  const cs = Math.floor(
    Math.min(
      STAGE.maxW / (gw + (gw - 1) * GAP_RATIO),
      STAGE.h / (gh + (gh - 1) * GAP_RATIO)
    )
  );
  const ox = STAGE.x + Math.floor((STAGE.w - span(gw, cs)) / 2);
  const oy = STAGE.y + Math.floor((STAGE.h - span(gh, cs)) / 2);
  grid.forEach((row, r) =>
    row.forEach((cell, c) => {
      if (!cell || cell.type === "Empty") return;
      const picture = GRID_CELL_TYPES[cell.type]?.[cell.side]?.picture;
      if (!picture) return;
      tiles.push({ x: ox + c * (cs + gapOf(cs)), y: oy + r * (cs + gapOf(cs)), size: cs, picture });
    })
  );

  // ---- パネル: 置き場に収まる最大のマスの大きさを探す ----
  let pcs = Math.min(cs, MAX_PANEL_CELL);
  let placed: { x: number; y: number }[] = [];
  let totalH = 0;
  for (; pcs > 8; pcs -= 2) {
    const icon = Math.floor(pcs * ICON_RATIO);
    let x = 0;
    let y = 0;
    let lineH = 0;
    placed = [];
    for (const panel of panels) {
      const pw = span(panel.cells[0]?.length ?? 1, pcs);
      const ph = span(panel.cells.length, pcs) + icon + 8;
      if (x > 0 && x + pw > PANEL.w) {
        x = 0;
        y += lineH + 16;
        lineH = 0;
      }
      placed.push({ x, y });
      x += pw + 24;
      lineH = Math.max(lineH, ph);
    }
    totalH = y + lineH;
    if (totalH <= PANEL.h) break;
  }

  const icon = Math.floor(pcs * ICON_RATIO);
  const offY = PANEL.y + Math.floor((PANEL.h - totalH) / 2);
  panels.forEach((panel, i) => {
    const bx = PANEL.x + placed[i].x;
    const by = offY + placed[i].y;
    if (panel.type === "Cut") scissors.push({ x: bx, y: by, size: icon });
    panel.cells.forEach((row, r) =>
      row.forEach((cell, c) => {
        const picture = PANEL_CELL_TYPES[cell]?.picture;
        if (!picture) return; // Empty は描かない
        tiles.push({
          x: bx + c * (pcs + gapOf(pcs)),
          y: by + icon + 8 + r * (pcs + gapOf(pcs)),
          size: pcs,
          picture,
        });
      })
    );
  });

  return {
    tiles,
    scissors,
    panelArea: { x: PANEL.x - 16, y: PANEL.y - 10, w: PANEL.w + 32, h: PANEL.h + 20 },
  };
};
