FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
# The end-to-end tests use Playwright; the image does not need its browsers
RUN PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM node:24-slim
LABEL org.opencontainers.image.title="Handy Board" org.opencontainers.image.source="https://github.com/handytools-it/handy-board" org.opencontainers.image.licenses="AGPL-3.0-or-later"
# Fonts for pictures of boards (exports, thumbnails, view_board for agents): colour emoji, and the alphabets that our own fonts lack.
# fonts-noto-core: Arabic, Hebrew, Hindi, Thai and the other alphabets, about 40 MB. fonts-noto-cjk: Chinese, Japanese and Korean, about 90 MB.
# A smaller image: --build-arg FONTS="fonts-noto-color-emoji fonts-freefont-ttf fonts-droid-fallback" (about 25 MB instead of 140 MB, plainer letters, fewer Korean ones).
# The program looks for these files by name and only when a text needs them (src/server/fonts.ts). Their licences are in /usr/share/doc of each package.
ARG FONTS="fonts-noto-color-emoji fonts-noto-core fonts-noto-cjk"
RUN apt-get update && apt-get install -y --no-install-recommends $FONTS && rm -rf /var/lib/apt/lists/*
# npm, corepack and yarn come with the image of Node. The running program never uses them, and holes are found in their many packages, so they go
RUN rm -rf /usr/local/lib/node_modules /opt/yarn* /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data PORT=3030 HOST=0.0.0.0
COPY --from=build /app/dist ./dist
COPY --from=build /app/assets ./assets
COPY --from=build /app/LICENSE /app/LICENSE-EXCEPTION /app/TRADEMARKS.md /app/AUTHORS ./
# Everything is bundled except the native SVG renderer
COPY --from=build /app/node_modules/@resvg ./node_modules/@resvg
# Files copied from a folder with strict permissions would be unreadable for the unprivileged user below
RUN chmod -R a+rX /app && mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 3030
# The port is the one the program listens on: PORT from the environment of the container
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3030)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "--disable-warning=ExperimentalWarning", "dist/server.mjs"]
