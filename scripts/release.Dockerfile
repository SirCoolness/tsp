FROM python:3.11-slim AS compiler
RUN pip install --no-cache-dir --target /tools ziglang==0.14.1
FROM golang:1.24.13-bookworm
COPY --from=compiler /tools/ziglang /opt/zig
ENV PATH="/opt/zig:${PATH}" CGO_ENABLED=1
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
# Darwin's net/http dependencies link against system frameworks through SDK stubs.
RUN apt-get update -qq && apt-get install -y --no-install-recommends xz-utils && rm -rf /var/lib/apt/lists/* \
    && curl -fsSL --retry 3 -o /tmp/sdk.tar.xz https://github.com/joseluisq/macosx-sdks/releases/download/14.5/MacOSX14.5.sdk.tar.xz \
    && echo '6e146275d19f027faa2e8354da5e0267513abf013b8f16ad65a231653a2b1c5d  /tmp/sdk.tar.xz' | sha256sum -c - \
    && mkdir -p /opt/macos && tar -xf /tmp/sdk.tar.xz --strip-components=1 -C /opt/macos \
    && rm /tmp/sdk.tar.xz
