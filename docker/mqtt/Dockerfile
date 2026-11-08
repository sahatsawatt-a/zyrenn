# The MQTT broker (server.mjs): aedes, on TCP for boards on the network and
# on a websocket for the browser. Its packages are put in here as the image
# is built; the server itself is mounted from the checkout into ./src, beside
# them, so a change to it needs only a restart.
FROM node:22-alpine

WORKDIR /opt/mqtt
COPY package.json ./
RUN npm i --omit=dev --no-audit --no-fund && mkdir src
