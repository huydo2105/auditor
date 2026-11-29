FROM debian:bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl git \
    && rm -rf /var/lib/apt/lists/*
RUN curl -fsSL -o /tmp/foundry.tar.gz \
    https://github.com/foundry-rs/foundry/releases/download/v1.9.0/foundry_v1.9.0_linux_amd64.tar.gz \
    && echo '8d17599b42e3139f1a9c171be3798c4ed8e743ae17b84cc3435e57bf2a51ae99  /tmp/foundry.tar.gz' | sha256sum -c - \
    && tar -xzf /tmp/foundry.tar.gz -C /usr/local/bin forge \
    && rm /tmp/foundry.tar.gz

# Pre-cache common Solidity compiler versions & forge-std for offline arbitrary PoC builds
ENV HOME=/tmp
RUN mkdir -p /opt/forge-std \
    && git clone --depth 1 --branch v1.9.4 https://github.com/foundry-rs/forge-std /opt/forge-std \
    && rm -rf /opt/forge-std/.git \
    && chmod -R a+rX /opt/forge-std

WORKDIR /workspace
USER 10001:10001
ENTRYPOINT ["forge"]
