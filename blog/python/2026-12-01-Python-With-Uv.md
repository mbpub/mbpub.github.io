<!-- tags: python -->

# Python with Uv

[`uv`](https://docs.astral.sh/uv/) is a fast Python package and environment manager that can cover several jobs that used to be split across `pip`, `venv`, `pip-tools`, and sometimes even Python installation helpers. For small and medium projects it gives a compact workflow for installing Python, creating isolated environments, managing dependencies, and running project commands.

This page shows a `uv` setup for a small Python web project, including:

- installing `uv`
- installing and selecting Python versions with `uv`
- creating a project with a virtual environment
- understanding the project `pyproject.toml`
- running the app with Uvicorn and Gunicorn
- a minimal Dockerfile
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
uv add fastapi uvicorn gunicorn ruff mypy
```

That gives you:

- a `pyproject.toml`
- a local virtual environment in `.venv`
- dependencies managed by `uv`
- a pinned Python version for the folder

Run commands inside the environment with:

```bash
uv run python --version
uv run uvicorn app.main:app --reload
```

## How the project file works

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
  "uvicorn>=0.32.0",
]

[dependency-groups]
dev = [
  "gunicorn>=23.0.0",
  "mypy>=1.13.0",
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

## Virtual environments with `uv`

`uv venv` creates a local virtual environment, usually in `.venv`.

```bash
uv venv
```

You can activate it manually if you want:

### PowerShell

```powershell
.\.venv\Scripts\Activate.ps1
```

### Bash

```bash
source .venv/bin/activate
```

But with `uv`, activation is often optional because `uv run ...` can execute commands in the project environment directly.

## Minimal code structure

A small web project can start with:

```text
hello-uv/
├─ .python-version
├─ .venv/
├─ pyproject.toml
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

Example `app/main.py`:

```python
from fastapi import FastAPI
from app.api import router
app = FastAPI(title="hello-uv")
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

## Running with Uvicorn

For local development, Uvicorn is the usual choice.

```bash
uv run uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

That is usually enough for:

- local development
- quick testing
- debugging
- auto-reload while editing

## Running with Gunicorn

For Linux server deployments, Gunicorn is often used as the process manager, with Uvicorn workers serving the ASGI app.

```bash
uv run gunicorn app.main:app -k uvicorn.workers.UvicornWorker -w 2 -b 0.0.0.0:8000
```

Typical roles:

- **Uvicorn**: ASGI server, great for development and also usable directly in production
- **Gunicorn**: process manager, often used to run multiple worker processes on Linux

For many containerized deployments, running plain Uvicorn is also acceptable if the environment already handles process supervision.

## Minimal Dockerfile

A small Dockerfile for a Python project managed with `uv` can stay minimal.

```dockerfile
FROM python:3.12-slim
WORKDIR /app
COPY pyproject.toml ./
RUN pip install --no-cache-dir uv && uv sync --no-dev
COPY app ./app
CMD ["uv", "run", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
```

This is intentionally minimal. For larger projects, you would usually:

- copy a lock file too
- use Docker layer caching more carefully
- possibly use a multi-stage build
- run as a non-root user

## Linting, formatting, and typing

A common small-tool setup is:

- **Ruff** for linting and formatting support
- **mypy** for type checking

Run them with `uv`:

```bash
uv run ruff check .
uv run ruff format .
uv run mypy app
```

This provides a baseline for:

- import cleanup
- common style issues
- obvious mistakes
- type consistency

## PEP 8 and style

PEP 8 is still the basic style reference, but in practice it is easier to let tools enforce the parts that matter.

A reasonable approach is:

- let Ruff handle most style and lint checks
- keep line length consistent
- use type hints in application code
- keep modules small and focused
- avoid large files full of unrelated logic

The goal is not perfect theoretical style; it is readable, maintainable code.

## VS Code setup

A practical Python setup in [Visual Studio Code](https://code.visualstudio.com/) usually includes these extensions:

- **Python** (`ms-python.python`) for interpreter selection, debugging, test discovery, environment handling, and general Python editor support
- **Pylance** (`ms-python.vscode-pylance`) for language intelligence, type analysis, imports, and navigation
- **Jupyter** (`ms-toolsai.jupyter`) for notebooks, interactive cells, and data exploration workflows
- **Ruff** (`charliermarsh.ruff`) for linting, import cleanup, and formatting when Ruff is used as the formatter
- **autopep8** (`ms-python.autopep8`) only when the project uses `autopep8` as the formatter instead of Ruff or Black

A few other extensions are commonly added depending on the workflow:

- **Python Debugger** (`ms-python.debugpy`) for explicit debugger support when it is not already pulled in through the Python extension bundle
- **Black Formatter** (`ms-python.black-formatter`) when the project standard is Black instead of Ruff formatting
- **isort** (`ms-python.isort`) when import sorting is handled separately instead of by Ruff
- **Mypy Type Checker** (`ms-python.mypy-type-checker`) when mypy diagnostics are surfaced directly in the editor
- **Docker** (`ms-azuretools.vscode-docker`) when Python services are built and run in containers

For a compact but complete Python developer experience, the usual baseline is Python, Pylance, Jupyter, and Ruff, with Black, autopep8, isort, or mypy extensions added only when the project uses those tools.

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

That gives you:

- interpreter selection
- formatting on save
- import cleanup
- basic type checking through Pylance
- Ruff integration in the editor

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
uv add --dev gunicorn mypy ruff pytest
mkdir -p app tests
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

## When `uv` fits the workflow

`uv` is commonly used when you want:

- one tool for Python installation and dependency management
- fast environment creation and syncing
- a minimal local workflow for small services and scripts
- reproducible project setup from `pyproject.toml`

It is a strong default for modern Python projects unless you already have a different workflow deeply established.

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

That gives you a Python project that is easy to set up, easy to run, and easy to keep consistent across machines.

