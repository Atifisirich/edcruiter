FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY dist ./dist
USER node
EXPOSE 8080
CMD ["node", "dist/server.js"]
