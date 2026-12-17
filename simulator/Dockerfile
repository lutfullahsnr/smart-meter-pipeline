FROM node:24-alpine
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src

USER node
# tsx: TypeScript'i ayrı bir derleme adımı olmadan doğrudan çalıştırır (küçük bir araç için yeterli)
CMD ["npx", "tsx", "src/index.ts"]
