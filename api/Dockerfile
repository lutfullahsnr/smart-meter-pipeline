# ---------- 1. aşama: derleme (build) ----------
# Multi-stage build: derleme araçları (TypeScript, Nest CLI) son imaja girmez → imaj küçük ve güvenli olur.
FROM node:24-alpine AS build
WORKDIR /app

# Önce SADECE package dosyalarını kopyala: kod değişse bile bağımlılıklar değişmediyse
# Docker bu katmanı önbellekten kullanır, npm ci her seferinde baştan çalışmaz (layer caching).
COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build && npm prune --omit=dev

# ---------- 2. aşama: çalıştırma (runtime) ----------
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production

COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist

# root yerine imajdaki sınırlı yetkili "node" kullanıcısı ile çalış (güvenlik)
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
