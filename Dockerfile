FROM node:24-bookworm-slim

WORKDIR /app

ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

COPY package.json package-lock.json ./

RUN npm ci

# Install trusted certificates
RUN apt-get -o APT::Update::Error-Mode=any update \
    && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Use HTTPS for package downloads
RUN sed -i 's|http://deb.debian.org|https://deb.debian.org|g' \
    /etc/apt/sources.list.d/debian.sources

# Install Chromium and system dependencies
RUN ./node_modules/.bin/playwright install --with-deps chromium \
    && rm -rf /var/lib/apt/lists/*

COPY --chown=node:node src ./src
COPY --chown=node:node test ./test

RUN chown node:node /app

ENV NODE_ENV=production

USER node

# Verify application logic during the cloud build
RUN node --test test/predeployment.test.js

CMD ["node", "src/scheduler.js", "--now"]