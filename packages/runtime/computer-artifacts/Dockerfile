# The Ferryman Code runtime and web client as OCI images with no OS: Ferryman Cloud release builds take
# them as build contexts (`--build-context runtime=docker-image://<ref>@sha256:...`), pinned by digest in
# its PRODUCTS.yaml. The runtime target carries ferryman-runtime.tgz at / for each architecture
# (pack:computer output staged as dist/<arch>/ferryman-runtime.tgz); the client target is apps/web's
# dist at /, the same on every architecture.
FROM scratch AS runtime
ARG TARGETARCH
COPY dist/${TARGETARCH}/ferryman-runtime.tgz /ferryman-runtime.tgz

FROM scratch AS client
COPY dist/client/ /
