# OGP 画像サーバー（Cloud Run のサイドカー）
# ビルドはリポジトリのルートで: docker build -f ogp/Dockerfile .
FROM node:22-slim AS builder
WORKDIR /app/ogp
COPY ogp/package*.json ogp/.npmrc ./
RUN npm ci
COPY src /app/src
COPY ogp/ ./
RUN npm run build

FROM node:22-slim
WORKDIR /app
COPY ogp/package*.json ogp/.npmrc ./
RUN npm ci --omit=dev
COPY --from=builder /app/ogp/dist ./dist
COPY public/cells ./cells
ENV PORT=3000 CELLS_DIR=/app/cells NODE_ENV=production
CMD ["node", "dist/server.js"]
