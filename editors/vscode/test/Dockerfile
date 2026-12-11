# The editor test image: Node, a virtual display, Electron's libraries and ImageMagick for screenshots.
FROM node:22-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends \
        xvfb xauth imagemagick fonts-dejavu fonts-noto-color-emoji \
        libnss3 libatk1.0-0 libatk-bridge2.0-0 libgtk-3-0 libgbm1 libasound2 libxkbfile1 libsecret-1-0 libxss1 libdrm2 libxshmfence1 \
    && rm -rf /var/lib/apt/lists/*
