FROM node:26.14.0-alpine3.25

ENV RECIPES_DIR=/recipes \
    IMAGE_CACHE_DIR=/image-cache

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund \
    && mkdir -p /image-cache \
    && chown -R node:node /app /image-cache

COPY server.mjs path-security.mjs recipe-urls.mjs ./
COPY static ./static
COPY samples ./samples

EXPOSE 8080
USER node
CMD ["node", "server.mjs"]
