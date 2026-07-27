FROM node:22-alpine AS build

WORKDIR /home/user/app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

FROM node:22-alpine AS runtime

ENV NODE_ENV=production \
    PORT=7860

WORKDIR /home/user/app

COPY --from=build /home/user/app/dist ./dist
COPY server ./server
COPY package.json ./package.json

USER node

EXPOSE 7860

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:7860/').then((response) => { if (!response.ok) process.exit(1) }).catch(() => process.exit(1))"

CMD ["node", "server/index.mjs"]
