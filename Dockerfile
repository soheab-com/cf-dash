FROM ghcr.io/astral-sh/uv:python3.13-bookworm-slim

WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_NO_DEV=1 UV_PYTHON_DOWNLOADS=0

# Dependencies first, so code changes don't reinstall them.
COPY pyproject.toml uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv uv sync --locked --no-install-project

COPY README.md ./
COPY src ./src
COPY static ./static
RUN --mount=type=cache,target=/root/.cache/uv uv sync --locked

RUN useradd --system --uid 10001 cfdash
USER cfdash

ENV PATH="/app/.venv/bin:$PATH" \
    CF_DASH_CONFIG=/config/config.toml \
    CF_DASH_HOST=0.0.0.0 \
    CF_DASH_PORT=8806
EXPOSE 8806
CMD ["cf-dash"]
