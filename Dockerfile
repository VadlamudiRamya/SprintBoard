FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev
ENV NODE_ENV=production DATABASE_PATH=/data/app.db
RUN mkdir /data && chown node /data
USER node
VOLUME /data
EXPOSE 4000
CMD ["npm", "start"]
