FROM oven/bun:1.5.0-alpine AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun ci
COPY index.ts browser.ts config.ts tsconfig.json ./
RUN bun run build:aot

FROM alpine:3.24.4
RUN apk add --no-cache ca-certificates chromium libstdc++ && adduser -D expense
ENV CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium
ENV CHROMIUM_USER_FLAGS=--no-sandbox
ENV NODE_ENV=production
WORKDIR /usr/src/app
RUN chown expense:expense /usr/src/app
COPY --from=build /app/bin/visma-auto-expense ./
USER expense
ENTRYPOINT ["./visma-auto-expense"]
