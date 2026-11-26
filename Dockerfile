# Backend Attendance saja. Frontend dibangun dan di-host di Vercel (D-L3).
# Build context = root repo.

# --- Tahap 1: build (butuh devDependencies: typescript) ---
FROM node:22-alpine AS build
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci
COPY server/ ./
RUN npm run build

# --- Tahap 2: runtime (hanya dependensi produksi) ---
FROM node:22-alpine
WORKDIR /app/server
ENV NODE_ENV=production
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev
COPY --from=build /app/server/dist ./dist
EXPOSE 3001
CMD ["node", "dist/src/index.js"]
