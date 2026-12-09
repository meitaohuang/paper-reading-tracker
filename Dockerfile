FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production \
    DATA_DIR=/data \
    PAPERS_DIR=/papers \
    REQUIRE_KEY=1 \
    PORT=8787
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server.js online.js vocab-sync.js ./
COPY public ./public
VOLUME ["/data", "/papers"]
EXPOSE 8787
CMD ["node", "server.js"]
