FROM oven/bun:1.5.0-alpine AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun ci
COPY index.ts config.ts tsconfig.json ./
RUN bun run build:aot

FROM alpine:3.24.4
RUN apk add --no-cache ca-certificates chromium libstdc++
ENV CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium
WORKDIR /usr/src/app
COPY --from=build /app/bin/visma-auto-expense ./
ENTRYPOINT ["./visma-auto-expense"]
