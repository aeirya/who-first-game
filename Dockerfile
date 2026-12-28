FROM node:22-alpine
WORKDIR /app
COPY index.html server.js ./
ENV HOST=0.0.0.0 PORT=4173
EXPOSE 4173
USER node
CMD ["node", "server.js"]
