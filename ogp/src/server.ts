import http from "node:http";
import path from "node:path";
import { renderOgp } from "./render";
import { validateQuery } from "./validate";

const PORT = Number(process.env.PORT ?? 3000);
// Docker では /app/cells、ローカルでは public/cells
const CELLS_DIR = process.env.CELLS_DIR ?? path.resolve(import.meta.dirname, "../../public/cells");

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");

  if (url.pathname === "/healthz") {
    res.writeHead(200).end("ok");
    return;
  }
  if (req.method !== "GET" || (url.pathname !== "/api/ogp" && url.pathname !== "/api/ogp/")) {
    res.writeHead(404).end();
    return;
  }

  const error = validateQuery(url.searchParams);
  if (error) {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" }).end(error);
    return;
  }

  try {
    const png = await renderOgp(url.search, CELLS_DIR);
    res
      .writeHead(200, {
        "Content-Type": "image/png",
        // 同じクエリなら同じ画像なので長くキャッシュさせる
        "Cache-Control": "public, max-age=31536000, immutable",
      })
      .end(png);
  } catch (e) {
    console.error(e);
    res.writeHead(500).end();
  }
});

server.listen(PORT, () => console.log(`ogp server listening on :${PORT}`));
