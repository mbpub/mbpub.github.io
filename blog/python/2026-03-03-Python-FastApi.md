<!-- tags: python, fastapi, sqlalchemy -->
# Python FastAPI

[FastAPI](https://fastapi.tiangolo.com/) is a Python framework for building HTTP APIs with modern typing, async support, automatic validation, and OpenAPI documentation without extensive framework ceremony. It is commonly used for small and medium services that need clear request and response models, dependency injection, and a direct path to database access.

## Quick mental model

| Layer | Main responsibility | Typical file |
| --- | --- | --- |
| FastAPI route | HTTP path, status, request and response shape | `app/routes/users.py` |
| Pydantic schema | validated input and output DTOs | `app/schemas.py` |
| dependency | shared runtime objects such as DB session or service | `app/deps.py` |
| service | application logic beyond trivial CRUD | `app/services.py` or route-local class |
| SQLAlchemy model | database table mapping | `app/models.py` |
| DB setup | engine, sessionmaker, and settings wiring | `app/db.py` |

The normal request path is:

```text
HTTP request -> route -> DTO validation -> dependency/service -> ORM model -> database
```

This page shows a minimal but realistic setup using:

- **FastAPI** for the web API
- **[Uvicorn](https://www.uvicorn.org/)** as the ASGI server
- **[Pydantic](https://docs.pydantic.dev/)** for request and response DTOs
- **[SQLAlchemy](https://www.sqlalchemy.org/)** for database access
- **asyncio** and async database sessions
- **[PostgreSQL](https://www.postgresql.org/docs/)** as the example database
- **uv** for a small project setup

The focus is on how these pieces fit together, especially how to keep API DTOs and database models separate without making data copying painful.

## Project setup

This section outlines a minimal local project layout and dependency setup for a small FastAPI service.

### Minimal `uv` project setup

This example uses `uv` to initialize the project and add the core runtime dependencies.

A small project can start like this:

```bash
uv init fastapi-sample
cd fastapi-sample
uv add fastapi uvicorn sqlalchemy asyncpg pydantic-settings
```

A minimal layout might be:

```text
fastapi-sample/
├─ .venv/
├─ pyproject.toml
├─ uv.lock
├─ app/
│  ├─ main.py
│  ├─ db.py
│  ├─ models.py
│  ├─ schemas.py
│  ├─ deps.py
│  └─ routes/
│     └─ users.py
```

Run the app locally with:

```bash
uv run uvicorn app.main:app --reload
```

## Main Layers

This section describes the main application layers and how they are separated.

### Core ideas

The goal is to keep routing, validation, and persistence responsibilities in distinct parts of the codebase.

A clean FastAPI application usually separates:

- **routes** for HTTP endpoints
- **dependencies** for shared injected services
- **schemas** for [Pydantic](https://docs.pydantic.dev/) request and response models
- **models** for [SQLAlchemy](https://www.sqlalchemy.org/) ORM entities
- **db** for engine and session setup

That separation helps avoid mixing transport concerns, validation, and persistence logic in one file.

```mermaid
flowchart LR
    C[Client] --> R[FastAPI route]
    R --> I[Request DTO]
    R --> D[Dependency]
    D --> S[Service]
    S --> M[SQLAlchemy model]
    M --> DB[(Database)]
    S --> O[Response DTO]
    O --> C
```

This diagram shows the main request path through a small FastAPI application. The client sends a request to a route, the route receives validated input through a request DTO, and dependencies provide shared runtime objects such as a database session or service instance. The service layer performs the main application work, uses SQLAlchemy models for persistence, and reads or writes data in the database. The response is then shaped through a response DTO before it is returned to the client.

### Minimal PostgreSQL configuration

A small async [SQLAlchemy](https://www.sqlalchemy.org/) setup can look like this:

```python
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

DATABASE_URL = "postgresql+asyncpg://appuser:appsecret@localhost:5432/appdb"

engine = create_async_engine(DATABASE_URL, echo=False)
SessionLocal = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)
```

With settings:

```python
from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    database_url: str = "postgresql+asyncpg://appuser:appsecret@localhost:5432/appdb"
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8")

settings = Settings()
```

Then use `settings.database_url` when creating the engine.

One consistent split is:

- `app/db.py` owns `Settings`, `engine`, and `SessionLocal`
- `app/deps.py` owns `get_db()`
- routes and services depend on those exported helpers instead of recreating engine configuration

## Data modeling and mapping

This section covers the separation between persistence models and API-facing data models.

### SQLAlchemy model vs Pydantic DTO

The distinction between ORM entities and DTOs keeps database concerns separate from HTTP contracts.

These are usually kept as separate types:

- [SQLAlchemy](https://www.sqlalchemy.org/) models represent database rows and persistence behavior
- [Pydantic](https://docs.pydantic.dev/) models represent validated API input and output
- API contracts often differ from database structure
- keeping them separate avoids leaking internal columns directly into the API

Example SQLAlchemy model:

```python
from sqlalchemy import String
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

class Base(DeclarativeBase):
    pass

class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(320), unique=True, index=True)
    full_name: Mapped[str] = mapped_column(String(200))
```

Example Pydantic DTOs:

```python
from pydantic import BaseModel, ConfigDict, EmailStr

class UserCreate(BaseModel):
    email: EmailStr
    full_name: str

class UserRead(BaseModel):
    id: int
    email: EmailStr
    full_name: str
    model_config = ConfigDict(from_attributes=True)
```

`from_attributes=True` lets [Pydantic](https://docs.pydantic.dev/) read values from ORM objects without manual field-by-field extraction in direct cases.

### Sharing or reusing DTOs

Avoid trying to use one class for everything.

A common structure is:

- one DTO for **create input**
- one DTO for **update input**
- one DTO for **read output**
- one ORM model for the database row

That sounds repetitive, but it keeps responsibilities clear.

A common compromise is:

- share field groups through small helper base models
- keep API DTOs separate from ORM models
- use `model_validate()` and `model_dump()` to reduce copying noise

Example:

```python
from pydantic import BaseModel, ConfigDict, EmailStr

class UserBase(BaseModel):
    email: EmailStr
    full_name: str

class UserCreate(UserBase):
    pass

class UserUpdate(BaseModel):
    email: EmailStr | None = None
    full_name: str | None = None

class UserRead(UserBase):
    id: int
    model_config = ConfigDict(from_attributes=True)
```

Shared fields are not duplicated, while create, update, and read concerns stay separate.

### Copying data between Pydantic and SQLAlchemy

For create operations, a common pattern is:

```python
payload = UserCreate(email="a@example.com", full_name="Alice")
user = User(**payload.model_dump())
```

For read operations:

```python
result = UserRead.model_validate(user)
```

For partial updates:

```python
update_data = payload.model_dump(exclude_unset=True)
for key, value in update_data.items():
    setattr(user, key, value)
```

This is usually enough for CRUD-style services.

### Reusing matching fields without manual assignment

When DTO fields and model constructor fields have the same names, `model_dump()` can be passed directly into the ORM model constructor. That avoids repeating assignments such as `email=payload.email` and `full_name=payload.full_name` one by one.

```python
payload = UserCreate(email="a@example.com", full_name="Alice")
user = User(**payload.model_dump())
```

The reverse direction is similar for response DTOs. If the response model uses `from_attributes=True`, the ORM object can be converted without copying each field manually.

```python
response = UserRead.model_validate(user)
```

A small helper function can keep that pattern in one place:

```python
def to_user_model(payload: UserCreate) -> User:
    return User(**payload.model_dump())

def to_user_read(user: User) -> UserRead:
    return UserRead.model_validate(user)
```

For update DTOs, `exclude_unset=True` keeps only fields that were actually provided, so unchanged fields do not need to be copied or checked one by one.

```python
def apply_user_update(user: User, payload: UserUpdate) -> User:
    for key, value in payload.model_dump(exclude_unset=True).items():
        setattr(user, key, value)
    return user
```

If field names differ between DTOs and ORM models, or nested objects need reshaping, explicit mapping helpers are still clearer than repeating conversion logic inside every route.

If mapping becomes more complex, move it into explicit conversion helpers instead of hiding it inside the ORM model.

## Request handling and services

This section shows how request processing, dependencies, and service objects can be organized.

### Dependency injection in FastAPI

FastAPI dependencies provide a structured way to supply shared runtime objects to route handlers.

FastAPI dependency injection provides shared values such as database sessions, authenticated users, settings, or service objects. It is not a large container framework; it is a lightweight dependency mechanism built into [FastAPI](https://fastapi.tiangolo.com/).

Example database dependency:

```python
from collections.abc import AsyncIterator
from sqlalchemy.ext.asyncio import AsyncSession

async def get_db() -> AsyncIterator[AsyncSession]:
    async with SessionLocal() as session:
        yield session
```

Then use it in a route:

```python
from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

router = APIRouter(prefix="/users", tags=["users"])
@router.post("/", response_model=UserRead)
async def create_user(payload: UserCreate, db: AsyncSession = Depends(get_db)):
    user = User(**payload.model_dump())
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return UserRead.model_validate(user)
```

Service classes can also be injected instead of putting all logic directly in the route.

### Using a service layer

For anything beyond trivial CRUD, a small service layer often keeps routes cleaner.

```python
class UserService:
    def __init__(self, db: AsyncSession):
        self.db = db
    async def create_user(self, payload: UserCreate) -> User:
        user = User(**payload.model_dump())
        self.db.add(user)
        await self.db.commit()
        await self.db.refresh(user)
        return user
```

Dependency:

```python
async def get_user_service(db: AsyncSession = Depends(get_db)) -> UserService:
    return UserService(db)
```

Route:

```python
@router.post("/", response_model=UserRead)
async def create_user(payload: UserCreate, service: UserService = Depends(get_user_service)):
    user = await service.create_user(payload)
    return UserRead.model_validate(user)
```

Testing is simpler because the route depends on a service abstraction rather than directly on persistence details.

### Asyncio and async database access

FastAPI supports both sync and async endpoints, but if you choose async database drivers such as [`asyncpg`](https://magicstack.github.io/asyncpg/current/), keep the whole path async.

Example:

```python
from sqlalchemy import select

@router.get("/", response_model=list[UserRead])
async def list_users(db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(User).order_by(User.id))
    users = result.scalars().all()
    return [UserRead.model_validate(user) for user in users]
```

Why use async here?

- it fits naturally with FastAPI
- it avoids blocking the event loop during I/O waits
- it works well when the service spends time waiting on the database or network

But async is not magic. CPU-heavy work still needs separate handling.

## End-to-end example

This section combines the earlier pieces into one small runnable example.

### Minimal complete example

The example below keeps the application in one file to show the full request flow in a compact form. Save it as `app/main.py`, so the later `uvicorn app.main:app` command matches the file layout.

```python
from collections.abc import AsyncIterator
from fastapi import Depends, FastAPI, APIRouter
from pydantic import BaseModel, ConfigDict, EmailStr
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import String, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

class Settings(BaseSettings):
    database_url: str = "postgresql+asyncpg://appuser:appsecret@localhost:5432/appdb"
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8")

settings = Settings()
engine = create_async_engine(settings.database_url, echo=False)
SessionLocal = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)

class Base(DeclarativeBase):
    pass

class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(320), unique=True, index=True)
    full_name: Mapped[str] = mapped_column(String(200))

class UserBase(BaseModel):
    email: EmailStr
    full_name: str

class UserCreate(UserBase):
    pass

class UserRead(UserBase):
    id: int
    model_config = ConfigDict(from_attributes=True)

async def get_db() -> AsyncIterator[AsyncSession]:
    async with SessionLocal() as session:
        yield session

router = APIRouter(prefix="/users", tags=["users"])

@router.post("/", response_model=UserRead)
async def create_user(payload: UserCreate, db: AsyncSession = Depends(get_db)):
    user = User(**payload.model_dump())
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return UserRead.model_validate(user)

@router.get("/", response_model=list[UserRead])
async def list_users(db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(User).order_by(User.id))
    users = result.scalars().all()
    return [UserRead.model_validate(user) for user in users]

app = FastAPI(title="FastAPI sample")
app.include_router(router)
```

## HTML UI without a SPA

This section shows the common server-rendered HTML pattern for a FastAPI application that serves pages directly instead of exposing only JSON endpoints.

### Jinja2 templates with static files

The usual non-SPA pattern in FastAPI is:

- render HTML with `Jinja2Templates`
- mount `/static` with `StaticFiles`
- handle form submits with normal POST requests
- redirect back to a GET page after a successful write

That keeps the application in the standard request-response model: the server renders the page, the browser submits a form, and the server returns the next page.

Add the template and form dependencies:

```bash
uv add jinja2 python-multipart
```

Minimal application:

```python
from fastapi import FastAPI, Form, Request
from fastapi.responses import HTMLResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates

app = FastAPI(title="FastAPI HTML UI sample")
app.mount("/static", StaticFiles(directory="static"), name="static")
templates = Jinja2Templates(directory="templates")

users: list[dict[str, str]] = []

@app.get("/users/ui", response_class=HTMLResponse)
async def users_page(request: Request) -> HTMLResponse:
    return templates.TemplateResponse(
        request=request,
        name="users.html",
        context={"users": users},
    )

@app.post("/users/ui")
async def create_user_ui(
    email: str = Form(),
    full_name: str = Form(),
) -> RedirectResponse:
    users.append({"email": email, "full_name": full_name})
    return RedirectResponse(url="/users/ui", status_code=303)
```

`templates/users.html`:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>Users</title>
    <link rel="stylesheet" href="{{ url_for('static', path='/users.css') }}">
  </head>
  <body>
    <h1>Users</h1>

    <form method="post" action="/users/ui">
      <label>
        Email
        <input type="email" name="email" required>
      </label>
      <label>
        Full name
        <input type="text" name="full_name" required>
      </label>
      <button type="submit">Add user</button>
    </form>

    <ul>
      {% for user in users %}
      <li>{{ user.full_name }} ({{ user.email }})</li>
      {% endfor %}
    </ul>
  </body>
</html>
```

`static/users.css` can then hold the page styles served by the mounted static route.

This pattern can sit beside JSON APIs in the same application. The HTML route renders a page for a browser, while API routes keep returning JSON for programmatic clients. The POST handler uses a `303` redirect so a page refresh repeats the GET request instead of resubmitting the form body.

## Database workflow

This section covers schema migration and local database startup steps.

### Alembic migrations

Schema changes are typically managed through versioned migration files rather than manual table edits.

If [SQLAlchemy](https://www.sqlalchemy.org/) is used seriously, add [Alembic](https://alembic.sqlalchemy.org/) early. It provides a controlled way to evolve the database schema instead of changing tables manually.

Install it:

```bash
uv add --dev alembic
```

Initialize it once in the project:

```bash
uv run alembic init alembic
```

A minimal `alembic.ini` usually points at your database URL, but many projects instead load the URL from application settings inside `alembic/env.py`.

Example `alembic/env.py` idea:

```python
from logging.config import fileConfig
from alembic import context
from sqlalchemy import engine_from_config, pool
from app.db import settings
from app.models import Base

config = context.config
config.set_main_option("sqlalchemy.url", settings.database_url)
if config.config_file_name is not None:
    fileConfig(config.config_file_name)
target_metadata = Base.metadata
```

Create a migration after changing models:

```bash
uv run alembic revision --autogenerate -m "create users table"
```

Apply migrations:

```bash
uv run alembic upgrade head
```

A typical workflow is:

1. update SQLAlchemy models
2. generate a migration
3. review the generated migration file
4. apply it locally
5. ship it with the application

Even when using autogeneration, always review the migration before trusting it.

### Running PostgreSQL locally

A quick [Docker](https://docs.docker.com/) example:

```bash
docker run --name fastapi-postgres \
  -e POSTGRES_USER=appuser \
  -e POSTGRES_PASSWORD=appsecret \
  -e POSTGRES_DB=appdb \
  -p 5432:5432 \
  -d postgres:17
```

Then point `DATABASE_URL` at:

```text
postgresql+asyncpg://appuser:appsecret@localhost:5432/appdb
```

## Practical notes

This section collects short implementation points that affect day-to-day project structure.

### Implementation notes

These notes summarize the main structural choices shown in the earlier examples.

- keep ORM models and API DTOs separate
- use `from_attributes=True` for direct ORM-to-response conversion
- use `model_dump()` for create and update payload mapping
- keep async all the way through if you choose async DB access
- inject sessions and services through FastAPI dependencies
- move business logic out of route functions once routes start growing
- keep the first version minimal before adding repositories, unit-of-work patterns, or many abstractions

### Hosting under a URL prefix

When a FastAPI app is published under a subpath such as `/api`, the FastAPI and ASGI concept that matches ASP.NET path-base handling is `root_path`.

`root_path` describes the external URL prefix in front of the application. That is separate from `APIRouter(prefix="/users")`, which changes the route paths defined by the application itself.

Example:

```python
from fastapi import APIRouter, FastAPI

app = FastAPI(root_path="/api")
router = APIRouter(prefix="/users", tags=["users"])

@router.get("")
async def list_users():
    return [{"id": 1, "email": "alice@example.com"}]

app.include_router(router)
```

With that setup:

- the external URL is `/api/users`
- the application route is still `/users`
- generated docs and OpenAPI links are based on the `/api` root path

The same setting can also be supplied by the ASGI server, for example:

```bash
uvicorn app.main:app --root-path /api
```

This is used when a reverse proxy or ingress publishes the application below a prefix and forwards requests to the app without that external prefix in the internal path.

## SQLModel

This section adds a compact alternative stack for projects that want one model layer to cover both validation and ORM mapping.

### What SQLModel is

[SQLModel](https://sqlmodel.tiangolo.com/) is a library built by the FastAPI author on top of [SQLAlchemy](https://www.sqlalchemy.org/) and [Pydantic](https://docs.pydantic.dev/). It combines typed data models, validation, and ORM table definitions in one model style.

A SQLModel class can act as:

- a database table model
- a request or response model
- a shared typed data structure for small CRUD services

That reduces the amount of separate DTO and ORM code in simple applications.

### SQLModel compared with SQLAlchemy

[SQLAlchemy](https://www.sqlalchemy.org/) is the lower-level and more general ORM and SQL toolkit. [SQLModel](https://sqlmodel.tiangolo.com/) uses SQLAlchemy underneath and exposes a smaller model layer aimed at typed application code.

A practical comparison is:

- **SQLAlchemy** keeps ORM entities and API DTOs separate more naturally
- **SQLAlchemy** exposes the full ORM and SQL expression system directly
- **SQLModel** reduces boilerplate for small CRUD-style services
- **SQLModel** makes one model definition cover validation fields and table columns in many simple cases
- **SQLModel** is convenient when the API shape and table shape are close to each other
- **SQLAlchemy** is usually the clearer fit when mappings, relationships, or persistence rules become more complex

The trade-off is mostly about model separation. Earlier sections on this page show a structure where API DTOs and ORM models are distinct. SQLModel moves in the other direction and can collapse those layers when the application is small enough that the overlap is intentional.

### Minimal complete SQLModel example

This example uses SQLite to keep the starter setup small and self-contained.

Install the extra dependency:

```bash
uv add sqlmodel
```

Minimal application:

```python
from collections.abc import Generator
from fastapi import Depends, FastAPI, HTTPException
from sqlmodel import Field, Session, SQLModel, create_engine, select

class UserBase(SQLModel):
    email: str
    full_name: str

class User(UserBase, table=True):
    id: int | None = Field(default=None, primary_key=True)

class UserCreate(UserBase):
    pass

class UserRead(UserBase):
    id: int

sqlite_file_name = "app.db"
engine = create_engine(f"sqlite:///{sqlite_file_name}", echo=False)

def create_db_and_tables() -> None:
    SQLModel.metadata.create_all(engine)

def get_session() -> Generator[Session, None, None]:
    with Session(engine) as session:
        yield session

app = FastAPI(title="FastAPI SQLModel sample")

@app.on_event("startup")
def on_startup() -> None:
    create_db_and_tables()

@app.post("/users/", response_model=UserRead)
def create_user(payload: UserCreate, session: Session = Depends(get_session)) -> User:
    user = User.model_validate(payload)
    session.add(user)
    session.commit()
    session.refresh(user)
    return user

@app.get("/users/", response_model=list[UserRead])
def list_users(session: Session = Depends(get_session)) -> list[User]:
    users = session.exec(select(User).order_by(User.id)).all()
    return users

@app.get("/users/{user_id}", response_model=UserRead)
def get_user(user_id: int, session: Session = Depends(get_session)) -> User:
    user = session.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")
    return user
```

Save that example as `app/main.py`, then run it with:

```bash
uv run uvicorn app.main:app --reload
```

This example keeps separate `UserCreate` and `UserRead` models, but the table model and the shared field definitions stay much closer together than in the earlier SQLAlchemy plus Pydantic example.

## Summary

This section restates the main components of the example stack and their roles.

A common FastAPI setup for a PostgreSQL-backed service is:

- FastAPI + Uvicorn for the HTTP layer
- Pydantic DTOs for validated input and output
- SQLAlchemy ORM models for persistence
- async [SQLAlchemy](https://www.sqlalchemy.org/) sessions with [`asyncpg`](https://magicstack.github.io/asyncpg/current/)
- dependency injection for sessions and services
- Jinja2 templates plus `StaticFiles` when the same application also serves server-rendered HTML pages
- small explicit mapping between DTOs and ORM models

For smaller CRUD services, [SQLModel](https://sqlmodel.tiangolo.com/) can reduce the amount of separate model code by combining typed validation and ORM table definitions around the SQLAlchemy core.

