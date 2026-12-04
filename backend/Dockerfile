FROM node:24-slim

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci || npm install

COPY tsconfig.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

RUN useradd --create-home appuser
USER appuser

EXPOSE 8090

CMD ["node", "dist/server.js"]
