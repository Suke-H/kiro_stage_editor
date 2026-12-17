const MAX_GRID = 30;
const MAX_PANEL = 10;
const MAX_PANELS = 30;

const SIZE = /^h(\d+)w(\d+)g/;

/** 大きすぎる・壊れたステージで重い画像を作らないための入口チェック。問題なければ null */
export const validateQuery = (params: URLSearchParams): string | null => {
  const cells = params.get("cells") ?? "";
  const panels = params.get("panels") ?? "";

  if (!/^h\d+w\d+g[A-Za-z]+$/.test(cells)) return "invalid cells";
  const [, h, w] = cells.match(SIZE)!;
  if (+h < 1 || +w < 1 || +h > MAX_GRID || +w > MAX_GRID) return "grid too large";

  if (panels === "") return null;
  const list = panels.split("_");
  if (list.length > MAX_PANELS) return "too many panels";
  for (const p of list) {
    if (!/^([a-z]-)?h\d+w\d+g[A-Za-z]+$/.test(p)) return "invalid panels";
    const [, ph, pw] = p.replace(/^[a-z]-/, "").match(SIZE)!;
    if (+ph < 1 || +pw < 1 || +ph > MAX_PANEL || +pw > MAX_PANEL) return "panel too large";
  }
  return null;
};
