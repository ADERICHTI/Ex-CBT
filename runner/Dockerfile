FROM node:22-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 openjdk-17-jdk-headless gcc g++ libc6-dev chromium fonts-liberation procps util-linux \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --uid 10001 --no-create-home --shell /usr/sbin/nologin runner
WORKDIR /srv
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY *.js ./
# Candidates' code runs as `runner`; it can't read the server's files.
RUN chmod -R go-rwx /srv
ENV NODE_ENV=production RUNNER_UID=10001
CMD ["node", "server.js"]
