import path from "node:path";
import { createCanvas, loadImage, Image, Path2D } from "@napi-rs/canvas";
import { decodeStageFromUrl } from "@/utils/url";
import { HEIGHT, WIDTH, layoutStage } from "./layout";

const BG = "#B3B9D1";
const PANEL_BG = "#E2E6F0";
const ICON_COLOR = "#1E2030";

// lucide の Scissors（アプリのパネル一覧と同じアイコン, viewBox 24）
const SCISSORS = [
  new Path2D("M6 3a3 3 0 1 0 0 6a3 3 0 1 0 0-6z"),
  new Path2D("M6 15a3 3 0 1 0 0 6a3 3 0 1 0 0-6z"),
  new Path2D("M8.12 8.12 12 12"),
  new Path2D("M20 4 8.12 15.88"),
  new Path2D("M14.8 14.8 20 20"),
];

const images = new Map<string, Promise<Image>>();
const loadCell = (cellsDir: string, picture: string) => {
  let img = images.get(picture);
  if (!img) {
    img = loadImage(path.join(cellsDir, picture));
    images.set(picture, img);
  }
  return img;
};

/** `cells=...&panels=...` のクエリから OGP 画像（PNG）を作る */
export const renderOgp = async (query: string, cellsDir: string): Promise<Buffer> => {
  const { cells, panels } = decodeStageFromUrl(query);
  const layout = layoutStage(cells, panels);

  const canvas = createCanvas(WIDTH, HEIGHT);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  const a = layout.panelArea;
  ctx.fillStyle = PANEL_BG;
  ctx.beginPath();
  ctx.roundRect(a.x, a.y, a.w, a.h, 18);
  ctx.fill();

  // ドット絵なので拡大はニアレストネイバー
  ctx.imageSmoothingEnabled = false;
  for (const t of layout.tiles) {
    const img = await loadCell(cellsDir, t.picture);
    ctx.drawImage(img, t.x, t.y, t.size, t.size);
  }

  ctx.strokeStyle = ICON_COLOR;
  ctx.lineWidth = 2.2;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const s of layout.scissors) {
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.scale(s.size / 24, s.size / 24);
    for (const p of SCISSORS) ctx.stroke(p);
    ctx.restore();
  }

  return canvas.encode("png");
};
