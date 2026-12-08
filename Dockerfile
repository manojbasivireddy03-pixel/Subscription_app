# Single image: the API serves the built technician PWA at / and the console at /console/.
# Not exercised in CI yet; treat as a starting point.
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/contract/package.json packages/contract/
COPY packages/brand/package.json packages/brand/
COPY apps/api/package.json apps/api/
COPY apps/technician/package.json apps/technician/
COPY apps/console/package.json apps/console/
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production SERVE_STATIC=true PORT=4000 HOST=0.0.0.0
COPY --from=build /app/package.json /app/package-lock.json ./
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/packages packages
COPY --from=build /app/apps/api/package.json apps/api/package.json
COPY --from=build /app/apps/api/dist apps/api/dist
COPY --from=build /app/apps/api/drizzle apps/api/drizzle
COPY --from=build /app/apps/technician/dist apps/technician/dist
COPY --from=build /app/apps/console/dist apps/console/dist
EXPOSE 4000
# Required at runtime: DATABASE_URL, JWT_SECRET and FILE_SIGNING_SECRET (32+ characters each; the
# server refuses to boot otherwise), and BOOTSTRAP_ADMIN_EMAIL + BOOTSTRAP_ADMIN_PASSWORD for the
# first admin. Mount a volume at STORAGE_DIR. See apps/api/README.md, "Production".
CMD ["node", "apps/api/dist/server.js"]
