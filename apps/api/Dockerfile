# Build from the repository root (npm workspaces share one lockfile):
#   docker build -f apps/api/Dockerfile -t sakhi-cart-api .
FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
# The lockfile covers every workspace, so the storefront manifest must be present for `npm ci` to validate it.
COPY apps/storefront/package.json apps/storefront/
RUN npm ci --omit=dev --workspace @sakhi-cart/api --ignore-scripts && npm cache clean --force

FROM node:20-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY apps/api/package.json ./apps/api/package.json
COPY apps/api/src ./apps/api/src
COPY apps/api/database ./apps/api/database
WORKDIR /app/apps/api
# Private document storage: a volume is mounted here; create it owned by the unprivileged user so the volume inherits that.
# Product photographs (public, served at /media) live on a second volume.
RUN mkdir -p /var/lib/sakhi/storage /var/lib/sakhi/media && chown -R node:node /var/lib/sakhi
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Migrations are a separate, explicit release step (see docker-compose.yml): never run automatically on boot.
CMD ["node", "src/server.js"]
