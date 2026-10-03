<!-- tags: python, uv -->
# Python with Uv

[`uv`](https://docs.astral.sh/uv/) is a fast Python package and environment manager that can cover several jobs that used to be split across `pip`, `venv`, `pip-tools`, and sometimes even Python installation helpers. For small and medium projects it provides a compact workflow for installing Python, creating isolated environments, managing dependencies, and running project commands.

## Quick mental model

| `uv` command area | Main purpose | Typical use |
| --- | --- | --- |
| `uv python ...` | manage Python interpreters | install or pin Python 3.12 for the project |
| `uv init` | create the project metadata | start a new `pyproject.toml`-based project |
| `uv add ...` | declare dependencies | add FastAPI, Ruff, mypy, or pytest |
| `uv sync` | materialize the environment from project files | create or update `.venv` to match `pyproject.toml` and `uv.lock` |
| `uv run ...` | run commands inside the project environment | start Uvicorn, run Ruff, or run tests |
| `uvx ...` | run a standalone tool in an isolated tool environment | run `ty` without adding it to the project |
| `uv venv` | create a virtual environment explicitly | useful when the environment should exist before later steps |

This page shows a `uv` setup for a small Python web project, including:

- installing `uv`
- installing and selecting Python versions with `uv`
- creating a project with a virtual environment
- understanding the project `pyproject.toml`
- loading local configuration from a `.env` file
- running the app with [Uvicorn](https://www.uvicorn.org/) and [Gunicorn](https://gunicorn.org/)
- a minimal [Docker](https://www.docker.com/) file
- a small but complete project structure
- linting, formatting, typing, and VS Code setup

## Installing `uv`

The official install command is the simplest starting point.

### PowerShell

```powershell
powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"
```

### Bash

```bash
curl -LsSf https://astral.sh/uv/install.sh | sh
```

After installation, check it:

```bash
uv --version
```

## Installing and managing Python versions with `uv`

`uv` can install Python interpreters and let a project pin the version it expects.

List available Python versions:

```bash
uv python list
```

Install one:

```bash
uv python install 3.12
```

Install a specific patch version if needed:

```bash
uv python install 3.12.8
```

See installed interpreters:

```bash
uv python list --only-installed
```

Pin a project to a version:

```bash
uv python pin 3.12
```

That writes a `.python-version` file so the project keeps using the expected interpreter.

## Creating a project

A minimal project setup can look like this:

```bash
mkdir hello-uv
cd hello-uv
uv init
uv python install 3.12
uv python pin 3.12
uv venv
uv add fastapi pydantic-settings uvicorn
uv add --dev ruff mypy pytest
```

In that sequence, `uv init` is the step that creates `pyproject.toml` for the project. The later commands add the Python version pin, the virtual environment, and the dependency declarations.

That results in:

- a `pyproject.toml` created by `uv init`
- a `.python-version` file written by `uv python pin 3.12`
- a local virtual environment in `.venv`, created explicitly by `uv venv`
- dependencies added to `pyproject.toml` by `uv add ...`

If the project should run under [Gunicorn](https://gunicorn.org/) in Linux deployments, add it explicitly:

```bash
uv add gunicorn
```

Run commands inside the environment with:

```bash
uv run python --version
uv run uvicorn app.main:app --reload
```

## Project file structure

The main project file is `pyproject.toml`.

A small example:

```toml
[project]
name = "hello-uv"
version = "0.1.0"
description = "Small Python project managed with uv"
readme = "README.md"
requires-python = ">=3.12"
dependencies = [
  "fastapi>=0.115.0",
  "pydantic-settings>=2.6.0",
  "uvicorn>=0.32.0",
]

[dependency-groups]
dev = [
  "mypy>=1.13.0",
  "pytest>=8.3.0",
  "ruff>=0.7.0",
]

[tool.ruff]
line-length = 100

[tool.ruff.lint]
select = ["E", "F", "I"]

[tool.mypy]
python_version = "3.12"
strict = true
```

Important parts:

- `[project]` holds package metadata and runtime dependencies
- `requires-python` defines the supported Python version
- `dependencies` are installed for normal runtime use
- `[dependency-groups]` can separate development tools from runtime packages
- `[tool.*]` sections configure linters, formatters, and type checkers

Tools declared in the dependency groups and configured in `[tool.*]` sections are typically run with `uv run`:

```bash
uv run ruff check .
uv run mypy app
uv run pytest
```

After dependency changes, `uv` also maintains a lock file:

```bash
uv lock
```

That writes a `uv.lock` file, which makes later environment recreation and container builds more reproducible.

Add a runtime dependency:

```bash
uv add requests
```

Add a development dependency:

```bash
uv add --dev pytest
```

Sync the environment from the project file:

```bash
uv sync
```

If `uv.lock` is present, `uv sync` uses it to recreate the resolved dependency set in the environment.

Export the resolved project dependencies as a `pip`-style `requirements.txt`:

```bash
uv export -o requirements.txt
```

This exports the locked dependency set from the project as a `requirements.txt` file instead of copying the raw dependency declarations directly out of `pyproject.toml`.

## Virtual environments with `uv`

In a project with `pyproject.toml`, `uv` creates the project virtual environment as needed. The first `uv run`, `uv sync`, or `uv lock` command creates the project `.venv` if it does not already exist.

`uv venv` creates that local virtual environment explicitly, usually in `.venv`.

```bash
uv venv
```

An explicit `uv venv` step is needed when the environment should exist before those project commands run, or when later steps expect `.venv` to be present immediately for manual activation or editor setup.

Manual activation is also possible:

### PowerShell

```powershell
.\.venv\Scripts\Activate.ps1
```

### Bash

```bash
source .venv/bin/activate
```

But with `uv`, activation is often optional because `uv run ...` can execute commands in the project environment directly.

In VS Code, the Python extension activates the selected project environment automatically when a new integrated terminal is opened. If the project's `.venv` has been selected as the interpreter, the terminal starts with that environment activated.

## Minimal code structure

A small web project can start with a Git repository:

```bash
git init
```

After that, a small web project can use a layout like this:

```text
hello-uv/
├─ .editorconfig
├─ .gitignore
├─ .python-version
├─ .venv/
├─ pyproject.toml
├─ uv.lock
├─ Dockerfile
├─ .vscode/
│  ├─ settings.json
│  └─ extensions.json
├─ app/
│  ├─ __init__.py
│  ├─ main.py
│  ├─ api.py
│  └─ settings.py
└─ tests/
   └─ test_smoke.py
```

A typical `.gitignore` for this kind of `uv` project can look like this:

```gitignore
# virtual environments
.venv/

# Python cache and build output
__pycache__/
*.py[cod]
*.pyo
*.pyd
*.egg-info/
.pytest_cache/
.mypy_cache/
.ruff_cache/

# local environment files
.env
```

A suitable `.editorconfig` for Python can look like this:

```ini
root = true

[*]
charset = utf-8
end_of_line = lf
insert_final_newline = true
trim_trailing_whitespace = true

[*.py]
indent_style = space
indent_size = 4

[*.md]
trim_trailing_whitespace = false
```

Example `app/main.py`:

```python
from fastapi import FastAPI

from app.api import router
from app.settings import settings

app = FastAPI(title=settings.app_name)
app.include_router(router)
```

Example `app/api.py`:

```python
from fastapi import APIRouter
router = APIRouter()

@router.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}
```

Example `app/settings.py`:

```python
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "hello-uv"
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8")


settings = Settings()
```

This is small, but already enough for a real service skeleton.

## Using a `.env` file with `load_dotenv`

The earlier `pydantic-settings` example reads `.env` directly through `SettingsConfigDict`. Another common pattern is to load `.env` into the process environment first and then read values through `os.environ` or `os.getenv()`.

Install [`python-dotenv`](https://pypi.org/project/python-dotenv/) into the project:

```bash
uv add python-dotenv
```

Create a `.env` file in the project root:

```dotenv
APP_NAME=hello-uv
APP_PORT=8000
```

Then load that file before reading environment variables:

```python
import os
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

APP_NAME = os.getenv("APP_NAME", "hello-uv")
APP_PORT = int(os.getenv("APP_PORT", "8000"))
```

After `load_dotenv(...)` runs, the values from `.env` are available through the normal environment-variable APIs for the current Python process. This pattern is typically placed in the startup module or in a settings module that is imported before application code reads configuration values.

## Running with Uvicorn

For local development, [Uvicorn](https://www.uvicorn.org/) is the usual choice.

```bash
uv run uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

In `app.main:app`, `app.main` is the Python module path and `app` after the colon is the ASGI application object inside that module. With the earlier example layout, this means the `app` variable defined in `app/main.py`.

That is usually enough for:

- local development
- quick testing
- debugging
- auto-reload while editing

## Running with Gunicorn

For Linux server deployments, [Gunicorn](https://gunicorn.org/) is often used as the process manager, with [Uvicorn](https://www.uvicorn.org/) workers serving the ASGI app.

```bash
uv run gunicorn app.main:app -k uvicorn.workers.UvicornWorker -w 2 -b 0.0.0.0:8000
```

Here, `app.main:app` has the same meaning: load the `app.main` module and use the `app` object exported from it as the application entry point.

In this setup, Gunicorn is the parent process that binds the listening socket, starts worker processes, monitors them, and restarts them if one exits unexpectedly. The `-w 2` setting creates two worker processes for the application. That number is only an example. A common starting point is `(2 × CPU cores) + 1`, then adjust it under load.

Request handling is split between those layers:

- **Gunicorn** accepts the server process role: bind address, worker lifecycle, and process supervision
- **UvicornWorker** is the worker class started inside each Gunicorn worker process
- **Uvicorn** handles the ASGI server work inside those workers: HTTP parsing, connection handling, and calling the ASGI application

Gunicorn by itself is not the ASGI server in this command. Without an ASGI-capable worker class, Gunicorn does not run a FastAPI or Starlette application correctly. The `uvicorn.workers.UvicornWorker` setting is what makes each Gunicorn worker serve the app as ASGI.

The workers share the same listening socket managed by Gunicorn. Incoming connections are handled by whichever worker process accepts the next connection, so the load is spread across the worker pool at the process level.

Typical roles:

- **Uvicorn**: ASGI server, great for development and also usable directly in production
- **Gunicorn**: process manager, often used to run multiple worker processes on Linux

For many containerized deployments, running plain Uvicorn is also acceptable if the environment already handles process supervision.

## Dockerfile

A [Docker](https://www.docker.com/) file for a Python project managed with `uv` can combine dependency-layer caching, a copied virtual environment, a non-root runtime user, and direct execution from the virtual environment.

```dockerfile
FROM python:3.12-slim AS builder
WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1

COPY pyproject.toml uv.lock ./
RUN pip install --no-cache-dir uv && uv sync --frozen --no-dev --no-install-project

FROM python:3.12-slim
WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/app/.venv/bin:$PATH"

COPY --from=builder /app/.venv /app/.venv
COPY app ./app

RUN addgroup --system appuser && adduser --system --ingroup appuser --home /home/appuser appuser \
    && chown -R appuser:appuser /app

USER appuser
EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
```

In this image:

- the builder stage installs `uv` and runs `uv sync ...` only once for the dependency layer
- `COPY pyproject.toml uv.lock ./` happens before application-source copies, so Docker can reuse the dependency layer when only `app/` changes
- the runtime stage copies only `/app/.venv` and the application code, so build-only tools do not need to stay in the final command path
- `ENV PYTHONDONTWRITEBYTECODE=1` disables writing `.pyc` bytecode files to `__pycache__` directories, which avoids extra cache-file writes inside the container filesystem when those files are not meant to be persisted or inspected
- `ENV PYTHONUNBUFFERED=1` disables standard output and standard error buffering so logs are emitted immediately, which makes `docker logs`, container platforms, and orchestrator log collection show Python output without delay
- `ENV PATH="/app/.venv/bin:$PATH"` makes `python`, `pip`, `uvicorn`, and other installed commands resolve from `/app/.venv` without shell activation or `uv run`
- `USER appuser` runs the application as a non-root user
- `EXPOSE 8000` declares the container port used by Uvicorn
- the JSON-array `CMD [...]` form starts the server without an extra shell layer, which keeps signal handling and shutdown behavior aligned with the container process

The same variables can also be passed at container start instead of being baked into the image:

```bash
docker run --rm -it -p 8000:8000 \
  -e PYTHONDONTWRITEBYTECODE=1 \
  -e PYTHONUNBUFFERED=1 \
  hello-uv
```

Inside Python, `PYTHONDONTWRITEBYTECODE=1` has the same effect as running Python with `-B`, and `PYTHONUNBUFFERED=1` has the same effect as running Python with `-u`.

These settings are common in container images because the container usually exists to run the application process, not to keep Python bytecode caches between runs, and because operational logs are normally read from the container's standard output stream. They are not mandatory, but they match the common runtime expectations for Docker-based Python services.

A matching `.dockerignore` file keeps local environments and tool caches out of the build context:

```text
.venv/
__pycache__/
.pytest_cache/
.mypy_cache/
.ruff_cache/
.git/
```

If the container should run [Gunicorn](https://gunicorn.org/) with Uvicorn workers instead, ensure `gunicorn` is installed in the synced environment first, then the command can look like this:

```dockerfile
CMD ["gunicorn", "app.main:app", "-k", "uvicorn.workers.UvicornWorker", "-w", "2", "-b", "0.0.0.0:8000"]
```

That pattern is common when the container itself is responsible for running multiple worker processes.

If the running container is opened with an interactive shell, the `uv` virtual environment can be seen directly:

```bash
docker run --rm -it hello-uv /bin/sh
```

Inside the container:

```bash
ls /app/.venv/bin/python
python -c "import sys; print(sys.executable)"
uvicorn --version
. /app/.venv/bin/activate
python -c "import sys; print(sys.executable)"
```

There is still no shell-style activation step during normal container startup. Docker starts the `CMD`, and `PATH="/app/.venv/bin:$PATH"` makes the virtual-environment executables resolve directly. For an interactive shell session inside the running container, manual activation is optional. Running `. /app/.venv/bin/activate` updates the current shell state and prompt, but `python`, `pip`, and related commands already resolve from `/app/.venv/bin/` because `PATH` was set in the image.

Build the image:

```bash
docker build -t hello-uv .
```

Run it interactively with local port mapping:

```bash
docker run --rm -it -p 8000:8000 hello-uv
```

Then the application is reachable at:

```text
http://127.0.0.1:8000
```

For larger projects, common additions are:

- copy the remaining source and config files in cache-friendly layers
- separate build and runtime work with a multi-stage image
- keep build-only tools out of the final runtime image
- add environment variables, entrypoint scripts, or health checks when required

## Linting, formatting, and typing

A common small-tool setup is:

- **[Ruff](https://docs.astral.sh/ruff/)** for linting and formatting support
- **[mypy](https://mypy.readthedocs.io/)** or **[ty](https://docs.astral.sh/ty/)** for type checking

`uv` is not an alternative linter or formatter like Ruff. It is the tool that installs, manages, and runs project tools. In that role, `uv` can install and execute tools such as Ruff, mypy, ty, pytest, Black, or other command-line utilities inside the project environment.

One common pattern is to add tools as development dependencies and run them through `uv run`. Another pattern is `uv tool ...`, which is used for installing and running standalone CLI tools outside one specific project environment.

`uvx` is the short alias for `uv tool run`. It is not a general shortcut for `uv run`. In practice, `uv run` executes commands in the current project environment, while `uvx` runs a tool in an isolated tool environment outside the project.

Run them with `uv`:

```bash
uv run ruff check .
uv run ruff format .
uv run mypy app
uvx ty check
```

This provides a baseline for:

- import cleanup
- common style issues
- obvious mistakes
- type consistency

`ty` is Astral's type checker and language server. In a `uv` workflow it can be used as an alternative to mypy for type checking, while Ruff still remains the linting and formatting tool.

## PEP 8 and style

[PEP 8](https://peps.python.org/pep-0008/) is still the basic style reference, but in practice it is easier to let tools enforce the parts that matter.

A reasonable approach is:

- let Ruff handle most style and lint checks
- keep line length consistent
- use type hints in application code
- keep modules small and focused
- avoid large files full of unrelated logic

The goal is not perfect theoretical style; it is readable, maintainable code.

## VS Code setup

A practical Python setup in [Visual Studio Code](https://code.visualstudio.com/) usually includes these extensions:

- **[Python](https://marketplace.visualstudio.com/items?itemName=ms-python.python)** (`ms-python.python`) for interpreter selection, debugging, test discovery, environment handling, and general Python editor support
- **[Pylance](https://marketplace.visualstudio.com/items?itemName=ms-python.vscode-pylance)** (`ms-python.vscode-pylance`) for language intelligence, type analysis, imports, and navigation
- **[Jupyter](https://marketplace.visualstudio.com/items?itemName=ms-toolsai.jupyter)** (`ms-toolsai.jupyter`) for notebooks, interactive cells, and data exploration workflows
- **[Ruff](https://marketplace.visualstudio.com/items?itemName=charliermarsh.ruff)** (`charliermarsh.ruff`) for linting, import cleanup, and formatting when Ruff is used as the formatter
- **[autopep8](https://marketplace.visualstudio.com/items?itemName=ms-python.autopep8)** (`ms-python.autopep8`) only when the project uses `autopep8` as the formatter instead of Ruff or Black

A few other extensions are commonly added depending on the workflow:

- **[Python Debugger](https://marketplace.visualstudio.com/items?itemName=ms-python.debugpy)** (`ms-python.debugpy`) for explicit debugger support when it is not already pulled in through the Python extension bundle
- **[Black Formatter](https://marketplace.visualstudio.com/items?itemName=ms-python.black-formatter)** (`ms-python.black-formatter`) when the project standard is Black instead of Ruff formatting
- **[isort](https://marketplace.visualstudio.com/items?itemName=ms-python.isort)** (`ms-python.isort`) when import sorting is handled separately instead of by Ruff
- **[Mypy Type Checker](https://marketplace.visualstudio.com/items?itemName=ms-python.mypy-type-checker)** (`ms-python.mypy-type-checker`) when mypy diagnostics are surfaced directly in the editor
- **[Docker](https://marketplace.visualstudio.com/items?itemName=ms-azuretools.vscode-docker)** (`ms-azuretools.vscode-docker`) when Python services are built and run in containers

For a compact but complete Python developer experience, the usual baseline is Python, Pylance, Jupyter, and Ruff, with Black, autopep8, isort, or mypy extensions added only when the project uses those tools.

When a project uses a local `.venv` created by `uv venv`, Visual Studio Code commonly detects that environment automatically through the Python extension. After the workspace is opened, the interpreter is often selected from `.venv` without manual activation, and new integrated terminals can activate that environment automatically when `python.terminal.activateEnvironment` is enabled. If automatic detection does not happen, selecting the interpreter once from the command palette or setting `python.defaultInterpreterPath` to the `.venv` Python path is usually enough.

* With the matching extensions installed, Visual Studio Code can also run several checks automatically while editing or saving files. Ruff can format on save when it is set as the Python formatter, and save actions can trigger fix-all and import organization. Pylance runs type analysis continuously in the editor, and the Mypy Type Checker extension can surface mypy diagnostics in the Problems view when that extension is enabled for the workspace.

A minimal `.vscode/settings.json` can look like this:

```json
{
  "python.defaultInterpreterPath": "${workspaceFolder}\\.venv\\Scripts\\python.exe",
  "python.terminal.activateEnvironment": true,
  "editor.formatOnSave": true,
  "editor.codeActionsOnSave": {
    "source.fixAll": "explicit",
    "source.organizeImports": "explicit"
  },
  "python.analysis.typeCheckingMode": "basic",
  "[python]": {
    "editor.defaultFormatter": "charliermarsh.ruff"
  }
}
```

A matching `.vscode/extensions.json` suggestion:

```json
{
  "recommendations": [
    "ms-python.python",
    "ms-python.vscode-pylance",
    "ms-toolsai.jupyter",
    "charliermarsh.ruff",
    "ms-python.debugpy",
    "ms-python.mypy-type-checker",
    "ms-azuretools.vscode-docker"
  ]
}
```

That setup provides:

- interpreter selection
- automatic environment activation in new terminals
- Ruff formatting on save
- save-time fix-all and import cleanup
- basic type checking through Pylance while editing
- optional mypy diagnostics through the Mypy extension
- Ruff integration in the editor

## VS Code dev container setup

A dev container moves the Python runtime, `uv`, and editor tooling into the container while the project files stay mounted from the host workspace. In that layout, Visual Studio Code attaches to the container, `uv` runs inside the Linux container environment, and the selected interpreter path changes from the host `.venv` layout to the container `.venv` layout.

The host side needs:

- a local Docker engine such as [Docker Desktop](https://www.docker.com/products/docker-desktop/)
- the **[Dev Containers](https://marketplace.visualstudio.com/items?itemName=ms-vscode-remote.remote-containers)** extension (`ms-vscode-remote.remote-containers`) in Visual Studio Code

Add a `.devcontainer/devcontainer.json` file:

```json
{
  "name": "hello-uv",
  "build": {
    "dockerfile": "Dockerfile"
  },
  "postCreateCommand": "uv sync --dev",
  "customizations": {
    "vscode": {
      "extensions": [
        "ms-python.python",
        "ms-python.vscode-pylance",
        "charliermarsh.ruff"
      ],
      "settings": {
        "python.defaultInterpreterPath": "${workspaceFolder}/.venv/bin/python",
        "python.terminal.activateEnvironment": true,
        "editor.formatOnSave": true,
        "[python]": {
          "editor.defaultFormatter": "charliermarsh.ruff"
        }
      }
    }
  }
}
```

Add a matching `.devcontainer/Dockerfile`:

```dockerfile
FROM mcr.microsoft.com/devcontainers/python:1-3.12-bookworm

COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv
COPY --from=ghcr.io/astral-sh/uv:latest /uvx /usr/local/bin/uvx

ENV UV_LINK_MODE=copy
```

After those files exist, the workspace can be opened with the **Dev Containers: Reopen in Container** command from the Visual Studio Code command palette. The container build installs `uv`, the first container start runs `uv sync --dev`, and the Python extension points at `${workspaceFolder}/.venv/bin/python` inside the container.

This container layout keeps the development workflow on Linux paths such as `.venv/bin/python` and `uv run pytest`, even when the host machine is Windows. The `.venv` created in that workspace is therefore a container-side Linux environment and is meant to be used from the dev container session rather than from a host terminal outside the container.

## Minimal end-to-end project flow

From an empty folder:

```bash
mkdir hello-uv
cd hello-uv
uv init
uv python install 3.12
uv python pin 3.12
uv venv
uv add fastapi pydantic-settings uvicorn
uv add --dev mypy ruff pytest
mkdir -p app tests
uv lock
```

Create `app/main.py`:

```python
from fastapi import FastAPI
from app.api import router
app = FastAPI(title="hello-uv")
app.include_router(router)
```

Create `app/api.py`:

```python
from fastapi import APIRouter
router = APIRouter()

@router.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}
```

Run it:

```bash
uv run uvicorn app.main:app --reload
```

Check it:

```bash
curl http://127.0.0.1:8000/health
```

Lint and type-check it:

```bash
uv run ruff check .
uv run mypy app
```

## `uv` workflow fit

`uv` is commonly used in workflows that need:

- one tool for Python installation and dependency management
- fast environment creation and syncing
- a minimal local workflow for small services and scripts
- reproducible project setup from `pyproject.toml`

It is a common default in modern Python projects unless a different workflow is already deeply established.

## Summary

A common `uv` workflow is:

1. install `uv`
2. install or pin a Python version with `uv python ...`
3. initialize the project
4. create a virtual environment
5. manage dependencies through `pyproject.toml`
6. run the app with `uv run ...`
7. use Ruff and mypy for a lightweight quality baseline
8. keep the project structure small and explicit

## Appendix: Common Python Modules and Libraries

This appendix groups standard-library modules and free or open-source third-party packages that commonly appear in Python application code. Commercial services, hosted platforms, and paid-only tools are excluded. The list is organized by domain so adjacent runtime, client, and support components can be scanned together.

| Domain | Module or library | Type | Description | Reference |
| --- | --- | --- | --- | --- |
| Async runtime | `asyncio` | Standard library | Standard-library framework for asynchronous I/O, coroutines, tasks, and event loops. | [docs.python.org/asyncio](https://docs.python.org/3/library/asyncio.html) |
| Core runtime and OS integration | `os` / `sys` / `subprocess` / `shutil` / `tempfile` | Standard library | Common standard-library modules for environment access, process execution, file operations, and temporary files or directories. | [docs.python.org/os](https://docs.python.org/3/library/os.html), [docs.python.org/sys](https://docs.python.org/3/library/sys.html), [docs.python.org/subprocess](https://docs.python.org/3/library/subprocess.html), [docs.python.org/shutil](https://docs.python.org/3/library/shutil.html), [docs.python.org/tempfile](https://docs.python.org/3/library/tempfile.html) |
| Types and data structures | `typing` / `dataclasses` / `collections` | Standard library | Type annotations, generated data containers, and standard container data structures used across application code. | [docs.python.org/typing](https://docs.python.org/3/library/typing.html), [docs.python.org/dataclasses](https://docs.python.org/3/library/dataclasses.html), [docs.python.org/collections](https://docs.python.org/3/library/collections.html) |
| Testing | `unittest` / `pytest` / `pytest-asyncio` / `hypothesis` | Standard library / Third-party | Built-in xUnit-style tests, pytest-based test discovery and fixtures, asyncio test support, and property-based test generation. | [docs.python.org/unittest](https://docs.python.org/3/library/unittest.html), [pytest.org](https://docs.pytest.org/), [pytest-asyncio.readthedocs.io](https://pytest-asyncio.readthedocs.io/en/stable/), [hypothesis.readthedocs.io](https://hypothesis.readthedocs.io/en/latest/) |
| CLI and command-line apps | `argparse` / `click` / `typer` | Standard library / Third-party | Standard-library argument parsing plus decorator-based CLI frameworks for command-line application entry points. | [docs.python.org/argparse](https://docs.python.org/3/library/argparse.html), [click.palletsprojects.com](https://click.palletsprojects.com/), [typer.tiangolo.com](https://typer.tiangolo.com/) |
| Logging | `logging` | Standard library | Built-in logging facility for application, library, and service logs. | [docs.python.org/logging](https://docs.python.org/3/library/logging.html) |
| Logging | `structlog` | Third-party | Structured logging layer that formats logs around event dictionaries and processors. | [structlog.org](https://www.structlog.org/en/stable/) |
| Logging | `loguru` | Third-party | Logging library with a simplified logger API, formatting, and sink configuration. | [loguru.readthedocs.io](https://loguru.readthedocs.io/en/stable/) |
| Browser and automation | `webbrowser` | Standard library | High-level interface for opening browser-based documents from Python code. | [docs.python.org/webbrowser](https://docs.python.org/3/library/webbrowser.html) |
| Browser and automation | `selenium` | Third-party | WebDriver-based browser automation library for browser control and testing. | [selenium.dev](https://www.selenium.dev/documentation/webdriver/) |
| Browser and automation | `playwright` | Third-party | Browser automation library for Chromium, Firefox, and WebKit with synchronous and asynchronous Python APIs. | [playwright.dev/python](https://playwright.dev/python/) |
| Scraping and HTML parsing | `beautifulsoup4` / `lxml` | Third-party | HTML and XML parsing libraries used for scraping, extraction, and document traversal. | [beautiful-soup-4.readthedocs.io](https://beautiful-soup-4.readthedocs.io/en/latest/), [lxml.de](https://lxml.de/) |
| REST and HTTP clients | `urllib.request` / `urllib.parse` / `http` | Standard library | Standard-library URL fetching, URL parsing, and HTTP protocol utilities used in basic clients, servers, and request handling. | [docs.python.org/urllib.request](https://docs.python.org/3/library/urllib.request.html), [docs.python.org/urllib.parse](https://docs.python.org/3/library/urllib.parse.html), [docs.python.org/http](https://docs.python.org/3/library/http.html) |
| REST and HTTP clients | `requests` / `httpx` / `aiohttp` | Third-party | Synchronous and asynchronous HTTP client libraries used for REST APIs, integrations, pooling, and async request flows. | [requests.readthedocs.io](https://requests.readthedocs.io/en/latest/), [python-httpx.org](https://www.python-httpx.org/), [docs.aiohttp.org](https://docs.aiohttp.org/) |
| Web APIs and services | `FastAPI` / `Flask` / `Django` / `Starlette` / `Django REST framework` | Third-party | Common Python web and API frameworks spanning ASGI and WSGI applications, from lightweight routing layers to full-stack frameworks and API toolkits. | [fastapi.tiangolo.com](https://fastapi.tiangolo.com/), [flask.palletsprojects.com](https://flask.palletsprojects.com/en/stable/), [djangoproject.com](https://www.djangoproject.com/), [starlette.io](https://www.starlette.io/), [django-rest-framework.org](https://www.django-rest-framework.org/) |
| ASGI and serving | `uvicorn` / `gunicorn` / `hypercorn` | Third-party | Development and deployment servers for ASGI or WSGI applications, with `uvicorn` and `hypercorn` covering async apps and `gunicorn` commonly used as a process manager. | [uvicorn.org](https://www.uvicorn.org/), [gunicorn.org](https://gunicorn.org/), [hypercorn.readthedocs.io](https://hypercorn.readthedocs.io/en/latest/) |
| Templates and HTML rendering | `jinja2` | Third-party | Templating engine used for HTML rendering and text-based output generation. | [jinja.palletsprojects.com](https://jinja.palletsprojects.com/) |
| Forms and uploads | `python-multipart` | Third-party | Multipart form-data parser used for file uploads and HTML form handling in ASGI applications. | [kludex.github.io/python-multipart](https://kludex.github.io/python-multipart/) |
| Email | `smtplib` / `email` / `aiosmtplib` | Standard library / Third-party | Standard-library SMTP and email message support plus an asyncio-compatible SMTP client. | [docs.python.org/smtplib](https://docs.python.org/3/library/smtplib.html), [docs.python.org/email](https://docs.python.org/3/library/email.html), [aiosmtplib.readthedocs.io](https://aiosmtplib.readthedocs.io/en/latest/) |
| Data validation and settings | `pydantic` | Third-party | Data validation and model library driven by Python type hints. | [docs.pydantic.dev](https://docs.pydantic.dev/latest/) |
| Data validation and settings | `pydantic-settings` | Third-party | Settings management package for loading typed configuration from environment variables and files. | [docs.pydantic.dev/pydantic-settings](https://docs.pydantic.dev/latest/concepts/pydantic_settings/) |
| Data validation and settings | `python-dotenv` | Third-party | Loader for `.env` files into process environment variables. | [bbc2.github.io/python-dotenv](https://bbc2.github.io/python-dotenv/) |
| Data validation and settings | `tomllib` | Standard library | Standard-library TOML parser used for files such as `pyproject.toml`. | [docs.python.org/tomllib](https://docs.python.org/3/library/tomllib.html) |
| Date and time | `datetime` / `zoneinfo` / `python-dateutil` | Standard library / Third-party | Date, time, timezone, and flexible parsing utilities used in application scheduling and data handling. | [docs.python.org/datetime](https://docs.python.org/3/library/datetime.html), [docs.python.org/zoneinfo](https://docs.python.org/3/library/zoneinfo.html), [dateutil.readthedocs.io](https://dateutil.readthedocs.io/en/stable/) |
| Text and pattern matching | `re` / `string` | Standard library | Regular expressions and string helpers used for validation, parsing, normalization, and text cleanup. | [docs.python.org/re](https://docs.python.org/3/library/re.html), [docs.python.org/string](https://docs.python.org/3/library/string.html) |
| Paths and files | `pathlib` | Standard library | Object-oriented path handling for local filesystem paths and file operations. | [docs.python.org/pathlib](https://docs.python.org/3/library/pathlib.html) |
| Serialization and data formats | `json` / `csv` / `pickle` / `PyYAML` / `orjson` | Standard library / Third-party | Standard-library JSON, CSV, and object serialization support plus YAML handling and a high-performance JSON serializer. | [docs.python.org/json](https://docs.python.org/3/library/json.html), [docs.python.org/csv](https://docs.python.org/3/library/csv.html), [docs.python.org/pickle](https://docs.python.org/3/library/pickle.html), [pyyaml.org](https://pyyaml.org/wiki/PyYAMLDocumentation), [github.com/ijl/orjson](https://github.com/ijl/orjson) |
| XML and structured documents | `xml.etree.ElementTree` / `defusedxml` | Standard library / Third-party | Standard XML tree handling plus hardened XML parsing helpers for untrusted input. | [docs.python.org/xml.etree.elementtree](https://docs.python.org/3/library/xml.etree.elementtree.html), [pypi.org/project/defusedxml](https://pypi.org/project/defusedxml/) |
| Databases and persistence | `sqlite3` | Standard library | DB-API 2.0 interface for SQLite databases. | [docs.python.org/sqlite3](https://docs.python.org/3/library/sqlite3.html) |
| Databases and persistence | `SQLAlchemy` | Third-party | SQL toolkit and ORM used with relational databases. | [sqlalchemy.org](https://www.sqlalchemy.org/) |
| Databases and persistence | `psycopg` | Third-party | PostgreSQL adapter for Python, including Psycopg 3 synchronous and asynchronous APIs. | [psycopg.org](https://www.psycopg.org/psycopg3/docs/) |
| Databases and persistence | `asyncpg` | Third-party | Async PostgreSQL client library for direct protocol access without an ORM layer. | [magicstack.github.io/asyncpg](https://magicstack.github.io/asyncpg/current/) |
| Databases and persistence | `alembic` | Third-party | Database schema migration tool commonly paired with SQLAlchemy projects. | [alembic.sqlalchemy.org](https://alembic.sqlalchemy.org/) |
| Document databases | `pymongo` / `motor` | Third-party | MongoDB client libraries for synchronous and asynchronous document-database access. | [mongodb.com/pymongo](https://www.mongodb.com/docs/languages/python/pymongo/current/), [motor.readthedocs.io](https://motor.readthedocs.io/en/stable/) |
| Caching and queues | `redis` / `rq` | Third-party | Redis client access for caching and data structures, plus a Redis-backed background job queue. | [redis.readthedocs.io](https://redis.readthedocs.io/en/stable/), [python-rq.org](https://python-rq.org/) |
| Background work | `celery` / `dramatiq` | Third-party | Background job processing libraries for worker-based task execution, retries, and broker-backed queues. | [docs.celeryq.dev](https://docs.celeryq.dev/en/stable/), [dramatiq.io](https://dramatiq.io/) |
| Message brokers and streaming | `pika` / `kafka-python` / `confluent-kafka` | Third-party | Client libraries for RabbitMQ and Kafka messaging patterns in event-driven applications. | [pika.readthedocs.io](https://pika.readthedocs.io/en/stable/), [kafka-python.readthedocs.io](https://kafka-python.readthedocs.io/en/master/), [docs.confluent.io](https://docs.confluent.io/platform/current/clients/confluent-kafka-python/html/index.html) |
| Scheduling | `APScheduler` | Third-party | In-process job scheduling library for interval, cron-style, and date-based execution. | [apscheduler.readthedocs.io](https://apscheduler.readthedocs.io/en/stable/) |
| Retry and resilience | `tenacity` | Third-party | Retry utility for repeated execution with backoff, stop conditions, and exception filtering. | [tenacity.readthedocs.io](https://tenacity.readthedocs.io/en/latest/) |
| Threads and executors | `threading` / `queue` / `concurrent.futures` / `multiprocessing` | Standard library | Standard-library primitives for threaded work, producer-consumer queues, futures-based pools, and multi-process execution. | [docs.python.org/threading](https://docs.python.org/3/library/threading.html), [docs.python.org/queue](https://docs.python.org/3/library/queue.html), [docs.python.org/concurrent.futures](https://docs.python.org/3/library/concurrent.futures.html), [docs.python.org/multiprocessing](https://docs.python.org/3/library/multiprocessing.html) |
| Authentication and security | `secrets` / `hashlib` / `cryptography` / `PyJWT` / `passlib` | Standard library / Third-party | Secure token generation, hashing primitives, cryptographic operations, JSON Web Tokens, and password-hashing helpers. | [docs.python.org/secrets](https://docs.python.org/3/library/secrets.html), [docs.python.org/hashlib](https://docs.python.org/3/library/hashlib.html), [cryptography.io](https://cryptography.io/en/latest/), [pyjwt.readthedocs.io](https://pyjwt.readthedocs.io/en/stable/), [passlib.readthedocs.io](https://passlib.readthedocs.io/en/stable/) |
| WebSockets and realtime | `websockets` / `python-socketio` | Third-party | WebSocket and Socket.IO libraries used for realtime bidirectional application communication. | [websockets.readthedocs.io](https://websockets.readthedocs.io/en/stable/), [python-socketio.readthedocs.io](https://python-socketio.readthedocs.io/en/stable/) |
| Observability | `OpenTelemetry` / `prometheus-client` | Third-party | Tracing, metrics, and instrumentation libraries for application observability pipelines. | [opentelemetry.io](https://opentelemetry.io/docs/languages/python/), [prometheus.github.io/client_python](https://prometheus.github.io/client_python/) |
| File watching and reload support | `watchfiles` | Third-party | File-system watching library used for reload, development loops, and change-triggered tasks. | [watchfiles.helpmanual.io](https://watchfiles.helpmanual.io/) |
| Archives and compression | `zipfile` / `tarfile` / `gzip` | Standard library | Standard-library archive and compression modules used for packaged files, exports, backups, and data exchange. | [docs.python.org/zipfile](https://docs.python.org/3/library/zipfile.html), [docs.python.org/tarfile](https://docs.python.org/3/library/tarfile.html), [docs.python.org/gzip](https://docs.python.org/3/library/gzip.html) |
| Image and document processing | `Pillow` / `pypdf` | Third-party | Image processing and PDF reading or transformation libraries for uploaded or generated documents. | [pillow.readthedocs.io](https://pillow.readthedocs.io/en/stable/), [pypdf.readthedocs.io](https://pypdf.readthedocs.io/en/stable/) |
| Spreadsheets and office files | `openpyxl` / `python-docx` | Third-party | Libraries for reading, writing, and modifying Excel workbooks and Word documents. | [openpyxl.readthedocs.io](https://openpyxl.readthedocs.io/en/stable/), [python-docx.readthedocs.io](https://python-docx.readthedocs.io/en/latest/) |
| Search and indexing | `elasticsearch` / `whoosh` | Third-party | Search client and embedded indexing libraries for full-text and document search features. | [elastic.co/docs/reference/elasticsearch/clients/python](https://www.elastic.co/docs/reference/elasticsearch/clients/python), [whoosh.readthedocs.io](https://whoosh.readthedocs.io/en/latest/) |
| Statistics and scientific computing | `numpy` / `scipy` / `statsmodels` | Third-party | Array computing, scientific routines, and statistical modeling libraries used in data-heavy applications. | [numpy.org](https://numpy.org/), [scipy.org](https://scipy.org/), [statsmodels.org](https://www.statsmodels.org/stable/) |
| Math, symbolic math, and basic statistics | `math` / `statistics` / `decimal` / `fractions` / `sympy` | Standard library / Third-party | Standard-library numeric, summary-statistics, exact-decimal, and rational-number utilities plus symbolic mathematics for algebraic expressions and formulas. | [docs.python.org/math](https://docs.python.org/3/library/math.html), [docs.python.org/statistics](https://docs.python.org/3/library/statistics.html), [docs.python.org/decimal](https://docs.python.org/3/library/decimal.html), [docs.python.org/fractions](https://docs.python.org/3/library/fractions.html), [sympy.org](https://www.sympy.org/en/index.html) |
| Data analysis and tabular work | `pandas` / `polars` / `duckdb` | Third-party | DataFrame and embedded analytical query tools for tabular data loading, transformation, joins, time-series handling, and local SQL-based analysis, with `polars` centered on a columnar query engine. | [pandas.pydata.org](https://pandas.pydata.org/), [polars.io](https://pola.rs/), [duckdb.org](https://duckdb.org/docs/stable/clients/python/overview) |
| Visualization and plotting | `matplotlib` / `seaborn` / `plotly` | Third-party | Plotting and charting libraries for exploratory analysis, reporting, dashboards, and figure generation. | [matplotlib.org](https://matplotlib.org/), [seaborn.pydata.org](https://seaborn.pydata.org/), [plotly.com/python](https://plotly.com/python/) |
| Machine learning | `scikit-learn` / `xgboost` | Third-party | Classical machine-learning libraries for preprocessing, training, evaluation, and tree-based models. | [scikit-learn.org](https://scikit-learn.org/stable/), [xgboost.readthedocs.io](https://xgboost.readthedocs.io/en/stable/) |
| Deep learning | `PyTorch` / `TensorFlow` | Third-party | Deep-learning frameworks for tensor computation, neural-network training, inference, and model deployment workflows. | [pytorch.org](https://pytorch.org/), [tensorflow.org](https://www.tensorflow.org/) |
| Serialization | `marshmallow` | Third-party | Schema-based serialization, deserialization, and validation library. | [marshmallow.readthedocs.io](https://marshmallow.readthedocs.io/en/stable/) |

