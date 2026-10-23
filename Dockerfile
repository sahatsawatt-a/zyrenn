# Local development image for the ZyrenN Laravel app.
# The project is bind-mounted at runtime, so nothing is COPYed in here.
#
# Both PHP and Node live in this one image: Vite plugins in the Laravel
# ecosystem (Wayfinder, for one) shell out to `php artisan`, so the Vite
# process needs PHP on its PATH.
#
# The FPM image: `app` serves pages with PHP-FPM, many requests at once
# (docker/php/fpm.conf), and it carries the same `php` command line every
# other service here runs -- the queue, Reverb, the scheduler, Vite.
FROM php:8.4-fpm-bookworm

ARG UID=1000
ARG GID=1000

# libfcgi-bin is cgi-fcgi, for the healthcheck to ask FPM for a page itself.
# GD reads and draws pictures: a payment slip's QR code read, a PromptPay QR drawn
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        git \
        unzip \
        libzip-dev \
        libpq-dev \
        libicu-dev \
        libfcgi-bin \
        libpng-dev \
        libjpeg62-turbo-dev \
        libwebp-dev \
    && docker-php-ext-configure gd --with-jpeg --with-webp \
    && docker-php-ext-install -j"$(nproc)" \
        gd \
        bcmath \
        intl \
        opcache \
        pcntl \
        pdo_pgsql \
        zip \
    && rm -rf /var/lib/apt/lists/*

COPY --from=composer:2 /usr/bin/composer /usr/bin/composer

# Node from the official image; both bases are bookworm, so the glibc build matches
# the host-installed node_modules that get bind-mounted in.
COPY --from=node:24-bookworm-slim /usr/local/bin/node /usr/local/bin/node
COPY --from=node:24-bookworm-slim /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s /usr/local/lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
    && ln -s /usr/local/lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx \
    && ln -s /usr/local/lib/node_modules/corepack/dist/corepack.js /usr/local/bin/corepack

# The official image ships no php.ini, so memory_limit defaults to 128M, which
# PHPStan's parallel workers exhaust. CLI tooling wants it unbounded.
RUN printf 'memory_limit = -1\n' > /usr/local/etc/php/conf.d/zz-dev.ini

# Match the host user so bind-mounted files (storage/, bootstrap/cache/) stay writable.
RUN groupadd --gid "$GID" app \
    && useradd --uid "$UID" --gid "$GID" --create-home --shell /bin/bash app

USER app
WORKDIR /var/www/html
EXPOSE 9000 5173

# PHP-FPM, as this user: its workers are sized and timed in
# docker/php/fpm.conf, and nginx (docker/nginx) hands it every PHP request
CMD ["php-fpm"]
