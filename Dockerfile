FROM node:24-alpine
ENV NODE_ENV=production PORT=4173 HOST=0.0.0.0 CLOUDFOX_DATA_DIR=/data
WORKDIR /app
COPY --chown=node:node server.js ./server.js
COPY --chown=node:node public ./public
RUN mkdir -p /data/uploads && chown -R node:node /data
USER node
EXPOSE 4173
CMD ["node", "server.js"]
