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
HTTP request -> middleware -> route -> DTO validation -> dependency/service -> ORM model -> database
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

### Alternative: sharing one DTO intentionally

There is also a narrower alternative where one Pydantic DTO is shared across routes, services, and tests. That pattern fits cases where the write shape is intentionally the same in multiple places and the application does not need different validation rules for create and update.

In that style, the shared DTO is still separate from the SQLAlchemy model. The DTO becomes the application data contract, while the ORM model remains the persistence type.

```python
from pydantic import BaseModel, ConfigDict, EmailStr

# Shared application DTO used by routes and services.
class UserData(BaseModel):
    email: EmailStr
    full_name: str

# Read DTO adds fields that only exist after persistence.
class UserRead(UserData):
    id: int
    model_config = ConfigDict(from_attributes=True)

async def create_user(payload: UserData, db: AsyncSession) -> UserRead:
    # Copy matching DTO fields into the ORM model.
    async with db.begin():
        user = User(**payload.model_dump())
        db.add(user)
    await db.refresh(user)
    # Convert the ORM object back into the response DTO.
    return UserRead.model_validate(user)

async def replace_user(user: User, payload: UserData) -> User:
    # Reuse the same shared DTO for a full replacement update.
    user.email = payload.email
    user.full_name = payload.full_name
    return user
```

Here `UserData` is the shared DTO. The same type can be used in the route body, in the service layer, and in tests that call the service directly.

Partial updates still need a separate type because omitted fields and explicit `null` values are different states in HTTP APIs.

```python
class UserPatch(BaseModel):
    email: EmailStr | None = None
    full_name: str | None = None
```

This leads to a practical split:

- one shared DTO for the common write shape
- one patch DTO for partial updates
- one read DTO for persisted fields such as `id`, timestamps, or derived values
- one ORM model for the database row

That keeps the number of DTOs smaller while still keeping API models and ORM entities separate.

### Alternative: sharing one model with both API and database

There is a further step where one model definition is used for both validation and database mapping. In the FastAPI ecosystem, the direct way to do that is [SQLModel](https://sqlmodel.tiangolo.com/), which combines [Pydantic](https://docs.pydantic.dev/) and [SQLAlchemy](https://www.sqlalchemy.org/) model behavior in one class style.

That means one class can be used as the table model and also as the typed object moved through parts of the application.

```python
from sqlmodel import Field, SQLModel, Session, create_engine

class User(SQLModel, table=True):
    id: int | None = Field(default=None, primary_key=True)
    email: str
    full_name: str

engine = create_engine("sqlite:///app.db")

def create_user(payload: User) -> User:
    # The same model type is used for input data and for the DB row.
    with Session(engine) as session:
        with session.begin():
            session.add(payload)
        session.refresh(payload)
        return payload
```

In that example, `User` is both the API-side data object and the table mapping. There is no separate conversion step because the application is intentionally using one model for both responsibilities.

Even with this style, projects often keep a small split between create, patch, and persisted models so fields such as `id`, timestamps, or server-generated values are not required in input payloads.

```python
from sqlmodel import Field, SQLModel

class UserBase(SQLModel):
    email: str
    full_name: str

class User(UserBase, table=True):
    id: int | None = Field(default=None, primary_key=True)

class UserCreate(UserBase):
    pass

class UserPatch(SQLModel):
    email: str | None = None
    full_name: str | None = None
```

This is still a shared-model approach because the API DTOs and table model come from the same model family and field definitions.

The trade-off is that transport concerns and persistence concerns are now coupled more tightly. When the API shape and the table shape start to diverge, separate DTOs and ORM models usually stay easier to change.

### Comparison of the three approaches

The three model-sharing patterns above differ mainly in coupling, mapping work, and how directly the database structure appears in API-side code.

| Approach | Model split | Data copy / object conversion | DB details exposed to API layer | Typical fit |
| --- | --- | --- | --- | --- |
| Separate DTOs and ORM model | create/update/read DTOs are separate from the table model | explicit `model_dump()` and `model_validate()` steps between API and ORM objects | low | services where API shape and table shape change independently |
| Shared DTO plus separate ORM model | one shared write DTO, plus dedicated patch/read DTOs, with a separate table model | fewer DTO variants, but still one DTO-to-ORM conversion step | medium-low | services where several write paths use the same payload shape |
| Shared API and DB model | one SQLModel-style model family used for validation and persistence | fewer conversions and one fewer in-memory object copy in direct CRUD flows | high | smaller CRUD-style services where API fields and table fields closely match |

The last approach removes part of the mapping layer and can avoid creating a separate ORM object from a DTO during straightforward create and update flows. The same coupling also means table fields, persistence-oriented defaults, and database-facing naming choices are more visible in request and response model design.

## Request handling and services

This section shows how request processing, dependencies, and service objects can be organized.

### Route handlers and HTTP verbs

FastAPI maps HTTP verbs directly to route decorators such as `@app.get(...)`, `@app.post(...)`, `@app.put(...)`, `@app.patch(...)`, and `@app.delete(...)`.

A compact CRUD-style example looks like this:

```python
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

router = APIRouter(prefix="/users", tags=["users"])

class UserCreate(BaseModel):
    email: str
    full_name: str

class UserRead(UserCreate):
    id: int

fake_db: dict[int, UserRead] = {}

@router.get("/{user_id}", response_model=UserRead)
async def get_user(user_id: int) -> UserRead:
    user = fake_db.get(user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")
    return user

@router.post("/", response_model=UserRead, status_code=201)
async def create_user(payload: UserCreate) -> UserRead:
    # FastAPI reads the JSON request body and validates it as `UserCreate`.
    user = UserRead(id=len(fake_db) + 1, **payload.model_dump())
    fake_db[user.id] = user
    return user

@router.put("/{user_id}", response_model=UserRead)
async def replace_user(user_id: int, payload: UserCreate) -> UserRead:
    if user_id not in fake_db:
        raise HTTPException(status_code=404, detail="User not found")
    user = UserRead(id=user_id, **payload.model_dump())
    fake_db[user_id] = user
    return user

@router.delete("/{user_id}", status_code=204)
async def delete_user(user_id: int) -> None:
    fake_db.pop(user_id, None)
```

In that example:

- `GET` reads data and usually takes identifiers from the path or filters from the query string
- `POST` creates a new resource and commonly reads a JSON request body into a DTO
- `PUT` replaces a resource with a full request body
- `PATCH` is usually used for partial updates
- `DELETE` removes a resource and often returns no body

FastAPI decides where values come from based on the function signature:

- path parameters such as `user_id: int` come from the route path
- simple scalar values not in the path are usually read from the query string
- Pydantic models such as `payload: UserCreate` are read from the JSON request body
- header values can be read with `Header(...)`

Example with path, query, body, and headers together:

```python
from fastapi import Header

class MessageCreate(BaseModel):
    text: str

@router.post("/{user_id}/messages")
async def create_message(
    user_id: int,
    notify: bool = False,
    payload: MessageCreate,
    correlation_id: str | None = Header(default=None, alias="X-Correlation-ID"),
) -> dict[str, str | bool | int]:
    return {
        "user_id": user_id,
        "notify": notify,
        "text": payload.text,
        "correlation_id": correlation_id,
    }
```

Here `user_id` comes from the path, `notify` comes from the query string, `payload` comes from the JSON body, and `correlation_id` comes from the `X-Correlation-ID` request header.

### Dependency injection in FastAPI

FastAPI dependencies provide a structured way to supply shared runtime objects to route handlers.

FastAPI dependency injection provides shared values such as database sessions, authenticated users, settings, or service objects. It is not a large container framework; it is a lightweight dependency mechanism built into [FastAPI](https://fastapi.tiangolo.com/).

```mermaid
flowchart TD
    R["HTTP request"] --> Route["Route handler"]
    Route --> ServiceDep["get_user_service()"]
    ServiceDep --> DbDep["get_db()"]
    ServiceDep --> SettingsDep["get_settings()"]
    Route --> SettingsRoute["get_settings()"]
    DbDep --> DbSession["AsyncSession<br/>request-scoped"]
    SettingsDep --> SettingsShared["Settings instance<br/>shared across requests"]
    SettingsRoute --> SettingsShared
    ServiceDep --> Service["UserService<br/>request-scoped"]
    Service --> DbSession
    Service --> SettingsShared
```

This diagram shows one request path. `get_db()` creates a request-scoped object, `get_settings()` returns a shared object, and a service dependency can combine both before the route receives the final service instance.

The important lifetime detail is that FastAPI dependencies are usually resolved per request. A dependency function runs while handling one HTTP request, and the produced value is then reused within that same request when the same dependency is needed again. That does not make it global across requests.

That per-request reuse matters for dependencies such as `get_db()`. If the route, a nested dependency, and a service dependency all depend on `get_db()` during the same request, FastAPI normally reuses the same resolved object for that request instead of creating three separate sessions.

```python
@router.get("/users/{user_id}")
async def read_user(
    user_id: int,
    db: AsyncSession = Depends(get_db),
    service: UserService = Depends(get_user_service),
):
    # `db` here and `service.db` usually refer to the same AsyncSession
    # instance for this request because FastAPI caches dependency results
    # per request by default.
    user = await service.load_user(user_id)
    return UserRead.model_validate(user)
```

This default per-request caching is one reason to construct request-scoped objects in dependency functions instead of creating them manually inside every route and service. The same rule applies to request-scoped services: if one dependency function creates the service and several parts of the request depend on that same provider, FastAPI can reuse that one service instance for the request.

The behavior can be changed with `Depends(..., use_cache=False)`, but the normal pattern is to keep caching enabled for request-scoped dependencies such as DB sessions, authenticated-user context, and service objects.

Example database dependency with request scope:

```python
from collections.abc import AsyncIterator
from sqlalchemy.ext.asyncio import AsyncSession

async def get_db() -> AsyncIterator[AsyncSession]:
    # A new session is opened for the current request.
    async with SessionLocal() as session:
        # The yielded object is injected into route handlers and
        # other dependencies during this request only.
        yield session
    # After the request finishes, the context manager closes the session.
```

Then use it in a route:

```python
from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

router = APIRouter(prefix="/users", tags=["users"])
@router.post("/", response_model=UserRead)
async def create_user(payload: UserCreate, db: AsyncSession = Depends(get_db)):
    async with db.begin():
        user = User(**payload.model_dump())
        db.add(user)
    await db.refresh(user)
    return UserRead.model_validate(user)
```

In that example, each request gets its own `AsyncSession`. Two concurrent requests do not share the same session object.

Shared objects across requests are also possible, but they are usually created outside the dependency function and then returned by it. Settings objects, stateless helper services, compiled templates, or connection factories often follow that pattern.

Example shared dependency:

```python
from pydantic_settings import BaseSettings

class Settings(BaseSettings):
    app_name: str = "Example API"

# Created once at startup or module import time.
settings = Settings()

def get_settings() -> Settings:
    # The same settings object is returned for every request.
    return settings
```

Route:

```python
@router.get("/info")
async def read_info(settings: Settings = Depends(get_settings)):
    return {"app_name": settings.app_name}
```

That means FastAPI supports both patterns:

- request-scoped dependencies for objects such as DB sessions, authenticated users, or request-derived services
- shared dependencies for objects such as configuration, clients, factories, or stateless services

The main distinction is where the object is created. If the dependency function creates it inside the function body, it is normally request-scoped. If the object already exists at module level, startup time, or `app.state`, the dependency can return that shared instance to every request.

Service classes can also be injected instead of putting all logic directly in the route.

Minimal example:

```python
from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

class UserService:
    def __init__(self, db: AsyncSession, settings: Settings):
        # Dependencies needed by the service itself.
        self.db = db
        self.settings = settings

    async def get_user_email(self, user_id: int) -> str | None:
        # Service code uses its injected dependencies instead of
        # reading globals directly inside business logic.
        async with self.db.begin():
            user = await self.db.get(User, user_id)
        if user is None:
            return None
        return user.email

def get_user_service(
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> UserService:
    # FastAPI resolves the service dependencies first and then
    # constructs the service for the current request.
    return UserService(db=db, settings=settings)

@router.get("/{user_id}/email")
async def read_user_email(
    user_id: int,
    service: UserService = Depends(get_user_service),
):
    # The route depends on the service, not on the DB session directly.
    return {"email": await service.get_user_email(user_id)}
```

The dependency chain is: route -> `get_user_service()` -> `get_db()` and `get_settings()`. That lets route handlers stay small while the service still receives typed dependencies through normal FastAPI dependency wiring.

### Configuring CORS

Browser clients often run on a different origin than the API during local development, for example a frontend served from `http://localhost:5173` calling an API on another host or port. Cross-Origin Resource Sharing ([CORS](https://developer.mozilla.org/en-US/docs/Web/HTTP/CORS)) is enabled in FastAPI by registering `CORSMiddleware` and listing the allowed origins.

```python
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
```

In this configuration:

- `allow_origins` lists the browser origins that may call the API
- `allow_credentials=True` allows cookies or authorization headers to be sent
- `allow_methods=["*"]` allows all HTTP methods
- `allow_headers=["*"]` allows all request headers

When credentials are allowed, explicit origins are typically listed instead of using `["*"]`, because credentialed cross-origin browser requests require a specific allowed origin in the response.

### Request correlation state with `contextvars`

`contextvars` provides task-local state for async Python code. In a FastAPI request path, that makes it possible to attach correlation data once in middleware and read or update that state later in services without threading the value through every function signature.

For `asyncio`, the important behavior is that the context value flows through `await` calls inside the same request task, but it does not become a global shared variable across unrelated concurrent requests.

Example:

```python
from contextvars import ContextVar, Token
from uuid import uuid4
from fastapi import FastAPI, Request
from starlette.middleware.base import BaseHTTPMiddleware

app = FastAPI()

# Request-local map for correlation data.
correlation_state_var: ContextVar[dict[str, str]] = ContextVar("correlation_state")

def get_correlation_state() -> dict[str, str]:
    try:
        return correlation_state_var.get()
    except LookupError:
        return {}

def set_correlation_value(key: str, value: str) -> None:
    # Copy the current map, update it, and store the new map back
    # into the request-local context variable.
    state = dict(get_correlation_state())
    state[key] = value
    correlation_state_var.set(state)

class CorrelationIdMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        correlation_id = request.headers.get("X-Correlation-ID") or str(uuid4())
        initial_state = {
            "correlation_id": correlation_id,
            "path": request.url.path,
        }

        # Bind a fresh correlation map to the current request context.
        token: Token[dict[str, str]] = correlation_state_var.set(initial_state)

        try:
            response = await call_next(request)
            # Return the correlation id so callers can match logs and responses.
            response.headers["X-Correlation-ID"] = correlation_id
            return response
        finally:
            # Remove the request-local state after the request finishes.
            correlation_state_var.reset(token)

app.add_middleware(CorrelationIdMiddleware)
```

Service example:

```python
class AuditService:
    async def mark_step(self, step_name: str) -> None:
        # Read the current request correlation state.
        state = get_correlation_state()
        correlation_id = state.get("correlation_id")

        # Add more request-local values that later code can also read.
        set_correlation_value("last_step", step_name)

        print(f"correlation_id={correlation_id} step={step_name}")
```

Route:

```python
from fastapi import Depends

def get_audit_service() -> AuditService:
    return AuditService()

@app.post("/jobs/{job_id}")
async def run_job(job_id: int, audit: AuditService = Depends(get_audit_service)):
    set_correlation_value("job_id", str(job_id))
    await audit.mark_step("job-started")
    return get_correlation_state()
```

In that flow, middleware creates the initial per-request correlation map, the route adds `job_id`, and the service reads and updates the same request-local state.

This pattern is usually reserved for cross-cutting metadata such as correlation IDs, trace IDs, tenant IDs, or small logging fields. Core business data still stays clearer when passed explicitly through DTOs, service methods, or normal dependencies.

### Common middleware for JWT-based request context

Middleware runs before the route handler and can attach request-wide state that later dependencies, routes, and services can read. A common pattern is to validate a JWT from the `Authorization` header once, convert the claims into a plain Python object, and store that object on `request.state`.

That keeps header parsing and token validation out of individual route functions.

```python
from dataclasses import dataclass
from fastapi import FastAPI, HTTPException, Request, status
from starlette.middleware.base import BaseHTTPMiddleware

# Plain Python object stored on the request after token validation.
@dataclass(slots=True)
class AuthContext:
    # Stable user identifier taken from the JWT subject claim.
    user_id: str
    # Email claim copied into a typed attribute.
    email: str
    # Immutable role collection for later authorization checks.
    roles: tuple[str, ...]

def verify_jwt(token: str, secret_key: str, algorithm: str) -> AuthContext:
    # Decode the token and validate signature, expiry, and claim shape.
    payload = decode_and_validate_jwt(token, secret_key=secret_key, algorithm=algorithm)
    # Convert the raw JWT payload dictionary into a plain Python object.
    return AuthContext(
        user_id=str(payload["sub"]),
        email=str(payload["email"]),
        roles=tuple(payload.get("roles", [])),
    )

class AuthMiddleware(BaseHTTPMiddleware):
    def __init__(self, app, settings: Settings):
        super().__init__(app)
        # Configuration injected when the middleware is registered on the app.
        self.settings = settings

    async def dispatch(self, request: Request, call_next):
        # `dispatch()` is the middleware handler.
        # It receives the incoming request, performs pre-route work,
        # calls the next layer with `call_next(request)`, and returns the response.
        request.state.auth = None

        # Read the Authorization header from the HTTP request.
        auth_header = request.headers.get("Authorization")
        if auth_header and auth_header.startswith("Bearer "):
            # Remove the Bearer prefix and keep only the token value.
            token = auth_header.removeprefix("Bearer ").strip()
            # Validate the token and attach the typed auth object to request state.
            request.state.auth = verify_jwt(
                token,
                secret_key=self.settings.jwt_secret,
                algorithm=self.settings.jwt_algorithm,
            )

        # Continue to the route handler or the next middleware.
        return await call_next(request)

app = FastAPI()
# Register the middleware and pass in the configuration it needs.
app.add_middleware(AuthMiddleware, settings=settings)
```

Routes and dependencies can then read that object without repeating the JWT parsing logic:

```python
from fastapi import Depends, Request

def get_current_auth(request: Request) -> AuthContext:
    # Read the object prepared earlier by the middleware.
    auth = request.state.auth
    if auth is None:
        # Reject the request when no valid auth context was attached.
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid token",
        )
    return auth

@router.get("/me")
async def read_me(auth: AuthContext = Depends(get_current_auth)):
    # The route receives the typed auth object instead of parsing headers itself.
    return {"user_id": auth.user_id, "email": auth.email, "roles": auth.roles}
```

The middleware converts the JWT payload into an `AuthContext` dataclass, which is an ordinary Python object. The rest of the code works with typed attributes such as `auth.user_id` instead of raw header strings or unstructured token payload dictionaries.

Middleware does not use FastAPI `Depends(...)` injection directly. If it needs configuration, the usual patterns are:

- pass a settings object into `add_middleware(...)`
- read shared objects from `app.state`
- import a module-level settings instance when the application already centralizes configuration there

Database access follows the same rule. Middleware does not receive route-level dependencies, so it cannot declare `db: AsyncSession = Depends(get_db)`. If middleware needs database data, it should receive the session factory in its constructor or read it from `app.state`, then open and close its own session inside `dispatch()`.

Example:

```python
class AuthMiddleware(BaseHTTPMiddleware):
    def __init__(self, app, settings: Settings, session_factory: async_sessionmaker[AsyncSession]):
        super().__init__(app)
        # Configuration for token validation.
        self.settings = settings
        # Session factory used to open a DB session inside the middleware.
        self.session_factory = session_factory

    async def dispatch(self, request: Request, call_next):
        # Middleware handler for each incoming request.
        request.state.auth = None

        auth_header = request.headers.get("Authorization")
        if auth_header and auth_header.startswith("Bearer "):
            token = auth_header.removeprefix("Bearer ").strip()
            # Convert the JWT into a typed auth object first.
            auth = verify_jwt(
                token,
                secret_key=self.settings.jwt_secret,
                algorithm=self.settings.jwt_algorithm,
            )

            # Middleware opens and closes its own DB session because
            # FastAPI route dependencies are not available here.
            async with self.session_factory.begin() as db:
                # Load any extra user data needed later in the request.
                user = await load_user_by_id(db, auth.user_id)

            # Store both objects for later dependencies, routes, or services.
            request.state.auth = auth
            request.state.user = user

        return await call_next(request)
```

This keeps the middleware self-contained: it reads the header, validates the token, opens any session it needs, and stores plain Python objects on the request for later code.

### Global API error handling

FastAPI can handle API errors globally so routes and services do not need to build the same error JSON structure repeatedly. One way to do that is middleware that catches exceptions and returns one common JSON envelope.

This pattern is often used when every API error response should have the same shape, for example `isError`, `errorCode`, `message`, and optional request metadata.

```python
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

app = FastAPI()

class ApiErrorMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        try:
            return await call_next(request)
        except HTTPException as exc:
            # Convert FastAPI HTTP errors into one common JSON shape.
            return JSONResponse(
                status_code=exc.status_code,
                content={
                    "isError": True,
                    "errorCode": "http_error",
                    "message": exc.detail,
                    "path": request.url.path,
                },
            )
        except Exception as exc:
            # Catch unhandled application errors and return a generic API response.
            return JSONResponse(
                status_code=500,
                content={
                    "isError": True,
                    "errorCode": "internal_error",
                    "message": str(exc),
                    "path": request.url.path,
                },
            )

app.add_middleware(ApiErrorMiddleware)
```

If the application already has correlation state or request metadata, the middleware can include that in the error response as well.

```python
class ApiErrorMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        try:
            return await call_next(request)
        except Exception:
            correlation_id = getattr(request.state, "correlation_id", None)
            return JSONResponse(
                status_code=500,
                content={
                    "isError": True,
                    "errorCode": "internal_error",
                    "message": "Unhandled server error",
                    "path": request.url.path,
                    "correlationId": correlation_id,
                },
            )
```

Middleware is one centralization point for this behavior. FastAPI also supports exception handlers with `@app.exception_handler(...)`, which fit cases where different exception types need different response mapping without wrapping all request handling in middleware.

### Request audit middleware

Middleware can also capture request audit data around the route handler. A common pattern is to audit only mutation routes, for example `POST`, `PUT`, `PATCH`, and `DELETE`, and to record JSON request and response payloads while excluding binary bodies.

One practical pattern is:

- mark audited mutation routes explicitly with a small decorator
- read and store the request body only when it is JSON
- read and store the response body only when it is JSON
- skip raw binary and multipart payloads
- write one audit row into the database

For strict route-aware request-body capture, a custom `APIRoute` or endpoint wrapper is usually the cleaner fit, because plain middleware runs before it can reliably know which endpoint decorator metadata will apply. The example below keeps the logic in middleware and audits only marked mutation endpoints after routing, while still limiting request-body reads to JSON mutation methods.

Example ORM sketch:

```python
from sqlalchemy import Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

class RequestAuditEvent(Base):
    __tablename__ = "request_audit_events"
    id: Mapped[int] = mapped_column(primary_key=True)
    method: Mapped[str] = mapped_column(String(16))
    path: Mapped[str] = mapped_column(String(500))
    query_string: Mapped[str] = mapped_column(String(2000))
    auth_user_id: Mapped[str | None] = mapped_column(String(255), nullable=True)
    auth_email: Mapped[str | None] = mapped_column(String(320), nullable=True)
    request_content_type: Mapped[str | None] = mapped_column(String(255), nullable=True)
    request_body_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    response_status_code: Mapped[int] = mapped_column(Integer)
    response_content_type: Mapped[str | None] = mapped_column(String(255), nullable=True)
    response_body_json: Mapped[str | None] = mapped_column(Text, nullable=True)
```

Decorator and middleware example:

```python
import json
from fastapi import FastAPI, Request
from fastapi.responses import StreamingResponse
from starlette.middleware.base import BaseHTTPMiddleware
from sqlalchemy.ext.asyncio import async_sessionmaker, AsyncSession

def mutation(func):
    # Mark the route function so middleware can detect audited mutations.
    setattr(func, "_audit_mutation", True)
    return func

class RequestAuditMiddleware(BaseHTTPMiddleware):
    def __init__(self, app, session_factory: async_sessionmaker[AsyncSession]):
        super().__init__(app)
        self.session_factory = session_factory

    async def dispatch(self, request: Request, call_next):
        request_content_type = request.headers.get("Content-Type")
        request_body_json: str | None = None
        # Read the auth object that was attached earlier by the JWT middleware.
        auth = getattr(request.state, "auth", None)

        # Read the request body only for possible mutation requests with JSON content.
        # Binary and multipart bodies are not read here, so they are not buffered
        # into memory through `request.body()` for audit purposes.
        if (
            request.method in {"POST", "PUT", "PATCH", "DELETE"}
            and request_content_type
            and request_content_type.startswith("application/json")
        ):
            raw_body = await request.body()
            if raw_body:
                try:
                    request_body_json = json.dumps(json.loads(raw_body))
                except json.JSONDecodeError:
                    request_body_json = None

        response = await call_next(request)

        endpoint = request.scope.get("endpoint")
        if not getattr(endpoint, "_audit_mutation", False):
            return response

        response_content_type = response.headers.get("Content-Type")
        response_body_json: str | None = None

        # Skip streamed or binary responses. Audit JSON response bodies only.
        if (
            response_content_type
            and response_content_type.startswith("application/json")
            and not isinstance(response, StreamingResponse)
        ):
            raw_response_body = getattr(response, "body", None)
            if raw_response_body:
                try:
                    response_body_json = json.dumps(json.loads(raw_response_body))
                except json.JSONDecodeError:
                    response_body_json = raw_response_body.decode("utf-8", errors="replace")

        async with self.session_factory.begin() as db:
            db.add(
                RequestAuditEvent(
                    method=request.method,
                    path=request.url.path,
                    query_string=request.url.query,
                    auth_user_id=getattr(auth, "user_id", None),
                    auth_email=getattr(auth, "email", None),
                    request_content_type=request_content_type,
                    request_body_json=request_body_json,
                    response_status_code=response.status_code,
                    response_content_type=response_content_type,
                    response_body_json=response_body_json,
                )
            )

        return response
```

Registration:

```python
app = FastAPI()
app.add_middleware(RequestAuditMiddleware, session_factory=SessionLocal)
```

Route example:

```python
@router.post("/users", response_model=UserRead)
@mutation
async def create_user(payload: UserCreate) -> UserRead:
    ...
```

In that example, only routes marked with `@mutation` produce audit rows. JSON requests and JSON responses are stored in the audit record, while `application/octet-stream`, `multipart/form-data`, streamed responses, and other non-JSON payloads are represented only through metadata such as method, path, query string, content type, and status code.

When middleware reads the request body, later code still needs to be able to read the same body. In FastAPI and Starlette, `await request.body()` stores the body on the request object, so later access through the same `Request` instance still sees the cached content. In this example that body caching happens only for JSON mutation requests. Binary and multipart bodies are not read through `request.body()`, so the middleware does not buffer them for audit capture.

Middleware order also matters. If audit records should include authenticated user data from the earlier JWT middleware example, the authentication middleware needs to run before the audit middleware so `request.state.auth` is already populated when the audit code runs.

```python
app = FastAPI()

# Registered last -> runs later on the incoming request, after auth has set request.state.auth.
app.add_middleware(RequestAuditMiddleware, session_factory=SessionLocal)
app.add_middleware(AuthMiddleware, settings=settings)
```

With that order, the audit middleware can read the JWT-derived auth object from `request.state.auth` and include selected values such as `user_id` and `email` in the stored audit event.

### Using a service layer

For anything beyond trivial CRUD, a small service layer often keeps routes cleaner.

```python
class UserService:
    def __init__(self, db: AsyncSession):
        self.db = db
    async def create_user(self, payload: UserCreate) -> User:
        async with self.db.begin():
            user = User(**payload.model_dump())
            self.db.add(user)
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
    async with db.begin():
        result = await db.execute(select(User).order_by(User.id))
        users = result.scalars().all()
    return [UserRead.model_validate(user) for user in users]
```

Why use async here?

- it fits naturally with FastAPI
- it avoids blocking the event loop during I/O waits
- it works well when the service spends time waiting on the database or network

But async is not magic. CPU-heavy work still needs separate handling.

## Retrying remote calls for resilience

This section covers outbound HTTP calls from a FastAPI application to other services. Retries are usually implemented in the service or client layer, not directly in route functions, so the retry policy stays in one place.

The common split is:

- inject a shared outbound HTTP client
- wrap the remote call in a service method
- retry only transient failures such as timeouts, connection errors, or `502`/`503`/`504`
- keep retries bounded with a small retry count and backoff delay

Add the optional client and retry dependencies:

```bash
uv add httpx tenacity
```

Minimal example with [HTTPX](https://www.python-httpx.org/) and [Tenacity](https://tenacity.readthedocs.io/):

```python
import httpx
from fastapi import Depends
from tenacity import (
    retry,
    retry_if_exception_type,
    stop_after_attempt,
    wait_exponential,
)

client = httpx.AsyncClient(base_url="https://remote-api.example")

def get_http_client() -> httpx.AsyncClient:
    # Shared outbound HTTP client reused across requests.
    return client

class BillingService:
    def __init__(self, http_client: httpx.AsyncClient):
        self.http_client = http_client

    @retry(
        retry=retry_if_exception_type(
            (httpx.ConnectError, httpx.ReadTimeout, httpx.RemoteProtocolError)
        ),
        wait=wait_exponential(multiplier=0.5, min=0.5, max=5),
        stop=stop_after_attempt(3),
        reraise=True,
    )
    async def get_invoice(self, invoice_id: str) -> dict:
        response = await self.http_client.get(f"/invoices/{invoice_id}", timeout=5.0)

        # Retry only transient upstream status codes.
        if response.status_code in {502, 503, 504}:
            raise httpx.ReadTimeout(
                f"Transient upstream status: {response.status_code}",
                request=response.request,
            )

        response.raise_for_status()
        return response.json()

def get_billing_service(
    http_client: httpx.AsyncClient = Depends(get_http_client),
) -> BillingService:
    return BillingService(http_client)

@router.get("/invoices/{invoice_id}")
async def read_invoice(
    invoice_id: str,
    billing: BillingService = Depends(get_billing_service),
):
    return await billing.get_invoice(invoice_id)
```

In that structure, the route depends on the service, the service depends on the shared HTTP client, and the retry policy stays attached to the remote call implementation instead of being repeated across routes.

For a long-lived shared `AsyncClient`, the application also needs a normal startup and shutdown path so the client can be closed cleanly when the process stops.

The main rule is to retry only operations that are safe to repeat. `GET` requests are usually the simplest case. For write operations such as `POST`, retries normally need an idempotency key or another server-side deduplication mechanism.

Some projects avoid decorators and keep the retry loop explicit inside the service method. That version makes the retry conditions and logging points more visible.

```python
import asyncio
import httpx

async def fetch_with_retry(client: httpx.AsyncClient, url: str) -> dict:
    for attempt in range(3):
        try:
            response = await client.get(url, timeout=5.0)
            if response.status_code in {502, 503, 504}:
                raise httpx.ReadTimeout(
                    f"Transient upstream status: {response.status_code}",
                    request=response.request,
                )
            response.raise_for_status()
            return response.json()
        except (httpx.ConnectError, httpx.ReadTimeout, httpx.RemoteProtocolError):
            if attempt == 2:
                raise
            await asyncio.sleep(0.5 * (2**attempt))
```

That pattern fits the same FastAPI DI structure: inject the client once, keep the retry logic in the service layer, and let routes stay focused on HTTP input and output.

## Long-running background services

ASP.NET `IHostedService` maps most closely to FastAPI application lifespan hooks plus an `asyncio` task that starts when the app starts and is cancelled when the app shuts down.

This pattern fits in-process background loops such as:

- polling another service periodically
- refreshing reference data
- draining an in-memory queue
- sending heartbeat or cleanup work on a timer

Minimal example:

```python
import asyncio
from contextlib import asynccontextmanager
from fastapi import FastAPI

async def sync_reference_data() -> None:
    # One iteration of the background job.
    print("syncing reference data")

async def background_worker() -> None:
    try:
        while True:
            await sync_reference_data()
            # Wait before the next iteration.
            await asyncio.sleep(60)
    except asyncio.CancelledError:
        # Shutdown path when the app stops.
        print("background worker stopping")
        raise

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Start one long-running task when the process starts.
    worker_task = asyncio.create_task(background_worker())
    app.state.worker_task = worker_task

    try:
        yield
    finally:
        # Cancel the task during shutdown and wait for it to exit.
        worker_task.cancel()
        try:
            await worker_task
        except asyncio.CancelledError:
            pass

app = FastAPI(lifespan=lifespan)
```

In that structure, the FastAPI process starts the background loop once, keeps it running beside normal request handling, and stops it during application shutdown.

If the background service needs shared objects such as configuration, a DB session factory, or an outbound HTTP client, those objects are usually created during startup and stored on `app.state`, then read by the worker loop.

Example:

```python
import asyncio
import httpx
from contextlib import asynccontextmanager
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

@asynccontextmanager
async def lifespan(app: FastAPI):
    engine = create_async_engine("postgresql+asyncpg://appuser:appsecret@localhost:5432/appdb")
    session_factory = async_sessionmaker(engine, expire_on_commit=False)
    http_client = httpx.AsyncClient(base_url="https://remote-api.example")

    app.state.session_factory = session_factory
    app.state.http_client = http_client
    worker_task = asyncio.create_task(background_worker(app))

    try:
        yield
    finally:
        worker_task.cancel()
        try:
            await worker_task
        except asyncio.CancelledError:
            pass
        await http_client.aclose()
        await engine.dispose()

async def background_worker(app: FastAPI) -> None:
    session_factory = app.state.session_factory
    http_client = app.state.http_client

    try:
        while True:
            async with session_factory.begin() as db:
                await run_background_step(db=db, http_client=http_client)
            await asyncio.sleep(30)
    except asyncio.CancelledError:
        raise

app = FastAPI(lifespan=lifespan)
```

This is the closest FastAPI shape to an application-hosted background service.

The main runtime caveat is that the worker is process-local. If the application runs with multiple Uvicorn or Gunicorn workers, each worker process starts its own copy of the background loop.

That behavior is acceptable for tasks that are intended to run once per process. For singleton jobs, durable queues, or work that must survive process restarts, a separate worker system is usually the clearer model.

### Transactional PostgreSQL queue with competing consumers

This pattern uses PostgreSQL tables as the durable queue and lets multiple workers pull from the same queue safely. The delivery model is a work queue with competing consumers: each message is leased to one worker at a time. It is not broadcast pub/sub where every subscriber receives every message.

The queue semantics come from the table design plus PostgreSQL row locking:

- `publish()` inserts a pending queue row inside a transaction
- `pull_next()` selects one visible row with `FOR UPDATE SKIP LOCKED`, marks it as `processing`, and sets a lease timeout
- `mark_processed()` copies the finished row into a processed-items table and deletes it from the active queue in the same transaction
- if a worker crashes after pulling but before acknowledging, the lease expires and another worker can receive the message again

That gives **at-least-once delivery**. It does not give exactly-once delivery. If a worker performs an external side effect and crashes before `mark_processed()`, the same message can be delivered again after the lease timeout. Queue handlers therefore need idempotent processing.

Minimal SQLAlchemy example using PostgreSQL through the existing `asyncpg` driver:

```python
from dataclasses import dataclass
from datetime import datetime, timedelta, UTC
from typing import Any

from sqlalchemy import DateTime, Integer, String, Text, and_, or_, select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import Mapped, mapped_column

class QueueMessage(Base):
    __tablename__ = "queue_messages"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    topic: Mapped[str] = mapped_column(String(100), index=True)
    payload_kind: Mapped[str] = mapped_column(String(10))
    payload_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    payload_json: Mapped[dict[str, Any] | list[Any] | None] = mapped_column(JSONB, nullable=True)
    status: Mapped[str] = mapped_column(String(20), index=True, default="pending")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    available_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    delivery_count: Mapped[int] = mapped_column(Integer, default=0)
    consumer_id: Mapped[str | None] = mapped_column(String(100), nullable=True)
    processing_started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    locked_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), index=True, nullable=True)

class ProcessedQueueMessage(Base):
    __tablename__ = "processed_queue_messages"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    original_message_id: Mapped[int] = mapped_column(Integer, index=True)
    topic: Mapped[str] = mapped_column(String(100))
    payload_kind: Mapped[str] = mapped_column(String(10))
    payload_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    payload_json: Mapped[dict[str, Any] | list[Any] | None] = mapped_column(JSONB, nullable=True)
    published_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    processed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    processed_by: Mapped[str] = mapped_column(String(100))
    delivery_count: Mapped[int] = mapped_column(Integer)

@dataclass(slots=True)
class PulledMessage:
    id: int
    topic: str
    payload: str | dict[str, Any] | list[Any]
    delivery_count: int

class PostgresQueue:
    def __init__(self, session_factory: async_sessionmaker[AsyncSession]):
        self.session_factory = session_factory

    async def publish(
        self,
        topic: str,
        payload: str | dict[str, Any] | list[Any],
        *,
        delay_seconds: int = 0,
    ) -> int:
        now = datetime.now(UTC)

        async with self.session_factory.begin() as session:
            message = QueueMessage(
                topic=topic,
                payload_kind="text" if isinstance(payload, str) else "json",
                payload_text=payload if isinstance(payload, str) else None,
                payload_json=payload if not isinstance(payload, str) else None,
                status="pending",
                created_at=now,
                available_at=now + timedelta(seconds=delay_seconds),
                delivery_count=0,
            )
            session.add(message)
            await session.flush()
            return message.id

    async def pull_next(
        self,
        topic: str,
        *,
        consumer_id: str,
        lease_seconds: int = 60,
    ) -> PulledMessage | None:
        now = datetime.now(UTC)

        async with self.session_factory.begin() as session:
            result = await session.execute(
                select(QueueMessage)
                .where(QueueMessage.topic == topic)
                .where(QueueMessage.available_at <= now)
                .where(
                    or_(
                        QueueMessage.status == "pending",
                        and_(
                            QueueMessage.status == "processing",
                            QueueMessage.locked_until.is_not(None),
                            QueueMessage.locked_until < now,
                        ),
                    )
                )
                .order_by(QueueMessage.id)
                .limit(1)
                .with_for_update(skip_locked=True)
            )
            message = result.scalar_one_or_none()
            if message is None:
                return None

            message.status = "processing"
            message.consumer_id = consumer_id
            message.processing_started_at = now
            message.locked_until = now + timedelta(seconds=lease_seconds)
            message.delivery_count += 1

            payload: str | dict[str, Any] | list[Any]
            if message.payload_kind == "text":
                payload = message.payload_text or ""
            else:
                payload = message.payload_json if message.payload_json is not None else {}

            return PulledMessage(
                id=message.id,
                topic=message.topic,
                payload=payload,
                delivery_count=message.delivery_count,
            )

    async def mark_processed(self, message_id: int, *, consumer_id: str) -> bool:
        processed_at = datetime.now(UTC)

        async with self.session_factory.begin() as session:
            result = await session.execute(
                select(QueueMessage)
                .where(QueueMessage.id == message_id)
                .with_for_update()
            )
            message = result.scalar_one_or_none()
            if message is None:
                return False

            if message.status != "processing" or message.consumer_id != consumer_id:
                return False

            session.add(
                ProcessedQueueMessage(
                    original_message_id=message.id,
                    topic=message.topic,
                    payload_kind=message.payload_kind,
                    payload_text=message.payload_text,
                    payload_json=message.payload_json,
                    published_at=message.created_at,
                    processed_at=processed_at,
                    processed_by=consumer_id,
                    delivery_count=message.delivery_count,
                )
            )
            await session.delete(message)
            return True
```

This queue shape has several practical properties:

- multiple workers can call `pull_next()` concurrently without taking the same row because `SKIP LOCKED` skips rows already locked by another transaction
- a pulled row becomes visible again after `locked_until` if the worker disappears before acknowledging
- `publish()` and `mark_processed()` are transactional database writes
- ordering is only approximate under contention; with several workers, later rows can finish before earlier rows

If every subscriber needs its own copy of each message, a single shared queue table is not enough. That case needs a subscription table and one queue state row per subscriber, or an external broker designed for broadcast delivery.

PostgreSQL-specific queue packages also exist. [PGMQ](https://pgmq.github.io/pgmq/) packages the same leased-message shape around PostgreSQL and exposes at-least-once delivery with visibility-timeout style retries. The class above shows the underlying SQLAlchemy pattern directly with the stack already used in this tutorial.

Common external worker options include:

- [Celery](https://docs.celeryq.dev/)
- [Dramatiq](https://dramatiq.io/)
- [RQ](https://python-rq.org/)
- [Arq](https://arq-docs.helpmanual.io/)

## Binary data, multipart form-data, and streaming

This section covers request and response patterns where the HTTP body is not JSON, plus long-lived streaming transports. FastAPI can handle raw binary bodies, streamed request content, streamed binary responses, browser-style `multipart/form-data` uploads, Server-Sent Events, and WebSockets.

### Raw binary request and response streams

For raw binary traffic, the client usually sends `application/octet-stream` or another non-JSON media type. In that case, the route can read the body as a stream instead of loading the whole payload into memory first.

Example request-stream handler:

```python
from pathlib import Path
from fastapi import FastAPI, Request

app = FastAPI()

upload_dir = Path("uploads")
upload_dir.mkdir(exist_ok=True)

@app.post("/files/raw")
async def upload_raw_file(request: Request) -> dict[str, str | int | None]:
    # Read extra metadata from HTTP headers because the body itself
    # contains only raw binary bytes.
    original_name = request.headers.get("X-Filename", "incoming.bin")
    content_type = request.headers.get("Content-Type")
    document_type = request.headers.get("X-Document-Type")

    target = upload_dir / original_name
    total_bytes = 0

    # Open the destination file for binary output.
    with target.open("wb") as output_file:
        # `request.stream()` yields the HTTP request body in chunks.
        async for chunk in request.stream():
            total_bytes += len(chunk)
            # Write each binary chunk directly to the output stream.
            output_file.write(chunk)

    return {
        "filename": original_name,
        "content_type": content_type,
        "document_type": document_type,
        "bytes_written": total_bytes,
    }
```

In that example, the request body is treated as a binary input stream. The route reads chunks from `request.stream()` and writes them to the file output stream incrementally, while extra metadata such as filename or document type is read from HTTP headers.

Example request:

```text
POST /files/raw HTTP/1.1
Content-Type: application/octet-stream
X-Filename: photo.bin
X-Document-Type: avatar

...binary body...
```

Streaming the response body follows the same idea in the opposite direction. Instead of building one large `bytes` object, the route yields chunks into the HTTP response stream.

```python
from collections.abc import Iterator
from fastapi.responses import StreamingResponse

def iter_file_chunks(path: Path, chunk_size: int = 64 * 1024) -> Iterator[bytes]:
    # Open the source file for binary input.
    with path.open("rb") as input_file:
        while chunk := input_file.read(chunk_size):
            # Each yielded chunk is written to the HTTP response body stream.
            yield chunk

@app.get("/files/raw/{name}")
async def download_raw_file(name: str) -> StreamingResponse:
    path = upload_dir / name
    return StreamingResponse(
        iter_file_chunks(path),
        media_type="application/octet-stream",
        headers={
            # Download filename presented to the client.
            "Content-Disposition": f'attachment; filename="{name}"',
            # Example custom metadata headers returned with the stream.
            "X-File-Name": name,
            "X-File-Size": str(path.stat().st_size),
            "X-Document-Type": "raw-binary",
        },
    )
```

Here the file is read as a binary input stream and `StreamingResponse` writes those chunks into the outgoing HTTP body stream. Extra response headers can carry metadata such as filename, file size, checksum, version, or application-specific type information.

This raw-body pattern fits cases where the request contains only the binary content itself. If the request also needs normal form fields such as a title, filename, or description, `multipart/form-data` is usually the matching format.

### Writing a raw request stream directly into the database

Another pattern is to persist the request body directly in the database instead of writing a temporary file first. A common structure is one metadata row for the document and one chunk row per binary block.

Example ORM sketch:

```python
from sqlalchemy import ForeignKey, Integer, LargeBinary, String
from sqlalchemy.orm import Mapped, mapped_column

class StoredFile(Base):
    __tablename__ = "stored_files"
    id: Mapped[int] = mapped_column(primary_key=True)
    filename: Mapped[str] = mapped_column(String(255))
    content_type: Mapped[str] = mapped_column(String(255))
    total_bytes: Mapped[int] = mapped_column(Integer, default=0)

class StoredFileChunk(Base):
    __tablename__ = "stored_file_chunks"
    id: Mapped[int] = mapped_column(primary_key=True)
    file_id: Mapped[int] = mapped_column(ForeignKey("stored_files.id"), index=True)
    chunk_index: Mapped[int] = mapped_column(Integer)
    data: Mapped[bytes] = mapped_column(LargeBinary)
```

Route example:

```python
from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

@app.post("/files/raw/db")
async def upload_raw_file_to_db(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> dict[str, int | str]:
    filename = request.headers.get("X-Filename", "incoming.bin")
    content_type = request.headers.get("Content-Type", "application/octet-stream")

    async with db.begin():
        file_row = StoredFile(filename=filename, content_type=content_type, total_bytes=0)
        db.add(file_row)
        await db.flush()

        total_bytes = 0
        chunk_index = 0

        # Read the HTTP body as a stream and insert one DB row per chunk.
        async for chunk in request.stream():
            if not chunk:
                continue

            total_bytes += len(chunk)
            db.add(
                StoredFileChunk(
                    file_id=file_row.id,
                    chunk_index=chunk_index,
                    data=chunk,
                )
            )
            chunk_index += 1

        file_row.total_bytes = total_bytes

    return {"file_id": file_row.id, "filename": filename, "bytes_written": total_bytes}
```

In that pattern, the route still reads the HTTP body from `request.stream()`, but each chunk is written into the database immediately instead of going through a filesystem path first.

### Reading binary data from the database with HTTP range support

Range requests are common for media files, resumable downloads, and browser preview controls. The response needs to recognize the `Range` header, return `206 Partial Content`, and include `Content-Range` plus `Accept-Ranges`.

With chunked DB storage, one practical approach is:

1. read the file metadata row to get the total length
2. parse the requested byte range
3. select only the chunk rows that overlap the requested byte range
4. trim the first and last chunk to the exact start and end byte offsets

Example:

```python
from collections.abc import AsyncIterator
from fastapi import Depends, Header, HTTPException, Response, status
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

def parse_range_header(range_header: str | None, total_size: int) -> tuple[int, int]:
    if not range_header:
        return 0, total_size - 1

    if not range_header.startswith("bytes="):
        raise HTTPException(status_code=416, detail="Invalid range unit")

    start_text, end_text = range_header.removeprefix("bytes=").split("-", maxsplit=1)
    start = int(start_text) if start_text else 0
    end = int(end_text) if end_text else total_size - 1

    if start < 0 or end < start or end >= total_size:
        raise HTTPException(status_code=416, detail="Range not satisfiable")

    return start, end

async def iter_db_file_range(
    db: AsyncSession,
    file_id: int,
    start: int,
    end: int,
    chunk_size: int = 64 * 1024,
) -> AsyncIterator[bytes]:
    first_chunk = start // chunk_size
    last_chunk = end // chunk_size

    async with db.begin():
        result = await db.execute(
            select(StoredFileChunk)
            .where(
                StoredFileChunk.file_id == file_id,
                StoredFileChunk.chunk_index >= first_chunk,
                StoredFileChunk.chunk_index <= last_chunk,
            )
            .order_by(StoredFileChunk.chunk_index)
        )
        rows = result.scalars().all()

    for row in rows:
        chunk_start = row.chunk_index * chunk_size
        chunk_end = chunk_start + len(row.data) - 1

        slice_start = max(start, chunk_start) - chunk_start
        slice_end = min(end, chunk_end) - chunk_start + 1
        yield row.data[slice_start:slice_end]

@app.get("/files/raw/db/{file_id}")
async def download_raw_file_from_db(
    file_id: int,
    range_header: str | None = Header(default=None, alias="Range"),
    db: AsyncSession = Depends(get_db),
) -> Response:
    async with db.begin():
        file_row = await db.get(StoredFile, file_id)
    if file_row is None:
        raise HTTPException(status_code=404, detail="File not found")

    start, end = parse_range_header(range_header, file_row.total_bytes)
    content_length = end - start + 1

    status_code = status.HTTP_206_PARTIAL_CONTENT if range_header else status.HTTP_200_OK
    headers = {
        "Accept-Ranges": "bytes",
        "Content-Length": str(content_length),
        "Content-Disposition": f'attachment; filename="{file_row.filename}"',
    }
    if range_header:
        headers["Content-Range"] = f"bytes {start}-{end}/{file_row.total_bytes}"

    return StreamingResponse(
        iter_db_file_range(db, file_id=file_id, start=start, end=end),
        status_code=status_code,
        media_type=file_row.content_type,
        headers=headers,
    )
```

Example range request:

```text
GET /files/raw/db/42 HTTP/1.1
Range: bytes=0-1048575
```

That returns only the requested byte interval from the DB-backed file. When no `Range` header is present, the route streams the whole object.

### Reading a raw stream directly from another HTTP server

Another pattern is to act as a streaming pass-through: the FastAPI route makes an outbound HTTP call, receives the upstream response body as a stream, and writes that same stream directly into the client response body without buffering the full content in memory.

Example:

```python
from collections.abc import AsyncIterator
import httpx
from fastapi import HTTPException
from fastapi.responses import StreamingResponse

http_client = httpx.AsyncClient(timeout=30.0)

async def iter_upstream_chunks(upstream: httpx.Response) -> AsyncIterator[bytes]:
    try:
        async for chunk in upstream.aiter_bytes():
            yield chunk
    finally:
        # Close the upstream response after the downstream stream finishes.
        await upstream.aclose()

@app.get("/files/proxy/{file_id}")
async def proxy_remote_file(file_id: str) -> StreamingResponse:
    request = http_client.build_request(
        "GET",
        f"https://files.example.com/api/files/{file_id}",
    )
    # `stream=True` returns once response headers are available.
    # The client does not wait for the full upstream body to be read.
    upstream = await http_client.send(request, stream=True)

    if upstream.status_code == 404:
        await upstream.aclose()
        raise HTTPException(status_code=404, detail="Remote file not found")

    if upstream.status_code >= 400:
        await upstream.aclose()
        raise HTTPException(status_code=502, detail="Upstream file service error")

    content_type = upstream.headers.get("Content-Type", "application/octet-stream")
    content_disposition = upstream.headers.get("Content-Disposition")

    headers = {
        # Disable downstream caching of the proxied stream.
        "Cache-Control": "no-store, no-cache, must-revalidate",
        "Pragma": "no-cache",
        "Expires": "0",
    }
    if content_disposition:
        headers["Content-Disposition"] = content_disposition

    return StreamingResponse(
        iter_upstream_chunks(upstream),
        media_type=content_type,
        headers=headers,
    )
```

In that flow, `httpx` returns the upstream response as soon as the response headers are available, not after the whole body has been downloaded. FastAPI does not cache the returned stream and does not materialize the full upstream body into one local `bytes` object. It forwards the upstream chunks as they arrive and closes the upstream HTTP response when the downstream response ends.

### Multipart form-data uploads

Browser file uploads commonly use `multipart/form-data`, where one request contains both text fields and file parts. FastAPI maps those parts to `Form(...)` and `UploadFile`.

Add the multipart parser dependency:

```bash
uv add python-multipart
```

Example:

```python
from pathlib import Path
from fastapi import FastAPI, File, Form, UploadFile

app = FastAPI()

upload_dir = Path("uploads")
upload_dir.mkdir(exist_ok=True)

@app.post("/files/form")
async def upload_file_with_metadata(
    title: str = Form(),
    description: str = Form(),
    file: UploadFile = File(),
) -> dict[str, str | int]:
    target = upload_dir / file.filename
    total_bytes = 0

    # `UploadFile` exposes an async file-like interface for the uploaded part.
    with target.open("wb") as output_file:
        while chunk := await file.read(64 * 1024):
            total_bytes += len(chunk)
            output_file.write(chunk)

    await file.close()

    return {
        "title": title,
        "description": description,
        "filename": file.filename,
        "content_type": file.content_type or "application/octet-stream",
        "bytes_written": total_bytes,
    }
```

In that route:

- `title` and `description` come from normal form fields
- `file` is the uploaded binary part
- the file content is read in chunks and written to disk
- the route can return both metadata and upload information

That makes `multipart/form-data` the normal choice when one HTTP request needs both structured fields and binary content.

### Server-Sent Events

Server-Sent Events (SSE) keep one HTTP response open and send a sequence of text events from the server to the browser. The response media type is `text/event-stream`, and each event is written in the SSE wire format.

The browser-side event model is documented in the Mozilla MDN reference for [`EventSource`](https://developer.mozilla.org/docs/Web/API/EventSource).

A minimal FastAPI implementation can stream SSE messages with `StreamingResponse`.

```python
import asyncio
import json
from collections.abc import AsyncIterator
from fastapi import FastAPI
from fastapi.responses import StreamingResponse

app = FastAPI()

async def event_stream() -> AsyncIterator[str]:
    counter = 0
    while True:
        payload = {
            "counter": counter,
            "status": "running",
        }

        # SSE format: optional event name, optional id, data lines, blank line.
        yield f"event: message\nid: {counter}\ndata: {json.dumps(payload)}\n\n"
        counter += 1
        await asyncio.sleep(1)

@app.get("/events")
async def sse_events() -> StreamingResponse:
    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            # Prevent buffering and caching of the event stream.
            "Cache-Control": "no-store",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
```

In that example, the route does not return one complete JSON document. Instead, it keeps yielding SSE-formatted text frames into the open response stream.

Browser-side JavaScript can consume the stream with `EventSource`:

```html
<script>
  const source = new EventSource("/events");

  source.addEventListener("message", (event) => {
    const payload = JSON.parse(event.data);
    console.log(payload.counter, payload.status);
  });
</script>
```

The server can also send named events, reconnect hints, or heartbeat comments:

```text
retry: 5000

: keep-alive

event: job-update
data: {"jobId":42,"state":"finished"}

```

This pattern fits one-way server-to-client updates such as job progress, log tails, status notifications, or dashboard refresh events. The browser reconnects automatically when the connection drops.

### WebSockets

WebSockets provide a long-lived two-way connection between the client and the server. Unlike SSE, both sides can send messages after the connection is established.

FastAPI exposes WebSockets through a dedicated `@app.websocket(...)` route type.

```python
from fastapi import FastAPI, WebSocket, WebSocketDisconnect

app = FastAPI()

@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket) -> None:
    # Accept the incoming WebSocket handshake.
    await websocket.accept()

    try:
        while True:
            # Wait for the next text message from the client.
            message = await websocket.receive_text()
            # Send a response back on the same socket connection.
            await websocket.send_text(f"echo: {message}")
    except WebSocketDisconnect:
        # The client closed the connection.
        pass
```

Minimal browser example:

```html
<script>
  const socket = new WebSocket("ws://127.0.0.1:8000/ws");

  socket.addEventListener("open", () => {
    socket.send("hello");
  });

  socket.addEventListener("message", (event) => {
    console.log(event.data);
  });
</script>
```

This pattern fits bidirectional cases such as chat, collaborative editing, interactive terminals, or application protocols where the browser and server both send messages over time.

### Related libraries

Some transport and file-handling cases use extra libraries around the FastAPI route layer:

- [`python-multipart`](https://github.com/Kludex/python-multipart) parses `multipart/form-data` request bodies for `Form(...)` and `UploadFile`
- [`aiofiles`](https://github.com/Tinche/aiofiles) provides async file access when route code needs file-style operations without direct synchronous disk calls
- [`boto3`](https://github.com/boto/boto3) and [`aioboto3`](https://github.com/terricain/aioboto3) are often used when uploaded binary content is streamed to S3-compatible object storage instead of the local filesystem or a database
- [`fastapi-storages`](https://github.com/aminalaee/fastapi-storages) provides storage-oriented helpers for FastAPI applications that persist files outside the application process
- [`sse-starlette`](https://github.com/sysid/sse-starlette) provides an SSE response class for Starlette and FastAPI applications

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
    async with db.begin():
        user = User(**payload.model_dump())
        db.add(user)
    await db.refresh(user)
    return UserRead.model_validate(user)

@router.get("/", response_model=list[UserRead])
async def list_users(db: AsyncSession = Depends(get_db)):
    async with db.begin():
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

### Co-hosting SPA static files

FastAPI can also host a built SPA and JSON APIs in the same process. A common layout is to mount the compiled asset directory for JavaScript, CSS, and images, then return the SPA `index.html` file from `/`.

When local development or frequently changing deployments need fresh files on every reload, the HTML response can disable browser caching explicitly.

The examples below assume the SPA static files are served separately from API routes, for example under `/assets` for static files and `/api` for JSON endpoints.

```python
from pathlib import Path
from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

app = FastAPI()

spa_dir = Path("frontend-dist")

# Serve compiled static assets such as app.js, app.css, and images.
app.mount("/assets", StaticFiles(directory=spa_dir / "assets"), name="assets")

@app.get("/")
async def spa_index() -> FileResponse:
    # Return the SPA entry file for the browser root URL.
    response = FileResponse(spa_dir / "index.html")
    # Disable browser caching so each reload fetches the current file.
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    response.headers["Pragma"] = "no-cache"
    response.headers["Expires"] = "0"
    return response
```

An example build output layout is:

```text
frontend-dist/
├─ index.html
└─ assets/
   ├─ app.js
   ├─ app.css
   └─ logo.svg
```

With that layout:

- `GET /` returns `frontend-dist/index.html`
- `GET /assets/app.js` returns the JavaScript bundle
- API routes such as `/api/users` can still be handled by normal FastAPI routers in the same application

Client-side routing usually needs one more fallback route so URLs such as `/users/42` also return the SPA entry file instead of a server-side 404.

```python
from fastapi import HTTPException

@app.get("/{full_path:path}")
async def spa_routes(full_path: str) -> FileResponse:
    # Let mounted asset routes and explicit API routes keep their own handlers.
    if full_path.startswith("api/") or full_path.startswith("assets/"):
        raise HTTPException(status_code=404)

    # Serve real files directly when they exist in the SPA output folder.
    requested = spa_dir / full_path
    if requested.exists() and requested.is_file():
        return FileResponse(requested)

    response = FileResponse(spa_dir / "index.html")
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    response.headers["Pragma"] = "no-cache"
    response.headers["Expires"] = "0"
    return response
```

In practice, API routes are usually mounted under a prefix such as `/api`, while the SPA owns `/` and the non-API browser paths. The fallback route should stay after more specific API and asset routes so it does not take over those paths.

To disable caching for the mounted asset files as well, the static file handler can be customized. A practical approach is to subclass `StaticFiles`, force fresh responses instead of `304 Not Modified`, and attach no-cache headers to every file response.

```python
from pathlib import Path
from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

class NoCacheStaticFiles(StaticFiles):
    def is_not_modified(self, response_headers, request_headers) -> bool:
        # Always send the file instead of returning 304 Not Modified.
        return False

    def file_response(self, full_path, stat_result, scope, status_code=200):
        response = super().file_response(full_path, stat_result, scope, status_code)
        response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
        response.headers["Pragma"] = "no-cache"
        response.headers["Expires"] = "0"
        return response

app = FastAPI()
spa_dir = Path("frontend-dist")

# Every asset response now carries no-cache headers.
app.mount("/assets", NoCacheStaticFiles(directory=spa_dir / "assets"), name="assets")
```

That setup is mainly a development or frequently changing-content pattern. For versioned production assets such as `app.4f2c1b.js`, long-lived caching is usually the normal deployment model.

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

### Handling idempotent DB updates

Network timeouts and connection drops can leave the caller unsure whether a write transaction committed. If the client retries blindly, the same logical operation can be applied twice. An idempotent write path attaches a stable operation identifier to the write, then lets the database decide whether that operation was already applied.

The general form is to store idempotency keys in a separate table and insert that key in the same transaction as the business write. The key represents the logical operation rather than the current state of one row, so retries can be recognized even when later updates changed the row again.

```python
from datetime import datetime, timedelta, UTC
from sqlalchemy import String
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Mapped, mapped_column

class IdempotencyKey(Base):
    __tablename__ = "idempotency_keys"
    key: Mapped[str] = mapped_column(String(36), primary_key=True)
    operation: Mapped[str] = mapped_column(String(100))
    resource_type: Mapped[str] = mapped_column(String(50))
    resource_id: Mapped[int | None] = mapped_column(nullable=True)
    created_at: Mapped[datetime]
    expires_at: Mapped[datetime] = mapped_column(index=True)

async def create_user_with_idempotency_key(
    payload: UserCreate,
    db: AsyncSession,
    key: str,
) -> UserRead:
    async with db.begin():
        existing_key = await db.get(IdempotencyKey, key)
        if existing_key is not None:
            user = await db.get(User, existing_key.resource_id)
            return UserRead.model_validate(user)

        user = User(**payload.model_dump())
        db.add(user)
        await db.flush()

        db.add(
            IdempotencyKey(
                key=key,
                operation="create_user",
                resource_type="user",
                resource_id=user.id,
                created_at=datetime.now(UTC),
                expires_at=datetime.now(UTC) + timedelta(days=2),
            )
        )

    await db.refresh(user)
    return UserRead.model_validate(user)

async def update_user_with_idempotency_key(
    user_id: int,
    payload: UserUpdate,
    db: AsyncSession,
    key: str,
) -> UserRead | None:
    async with db.begin():
        existing_key = await db.get(IdempotencyKey, key)
        if existing_key is not None:
            user = await db.get(User, existing_key.resource_id)
            return UserRead.model_validate(user) if user is not None else None

        user = await db.get(User, user_id)
        if user is None:
            return None

        patch = payload.model_dump(exclude_unset=True)
        for field_name, value in patch.items():
            setattr(user, field_name, value)

        db.add(
            IdempotencyKey(
                key=key,
                operation="update_user",
                resource_type="user",
                resource_id=user.id,
                created_at=datetime.now(UTC),
                expires_at=datetime.now(UTC) + timedelta(days=2),
            )
        )

    await db.refresh(user)
    return UserRead.model_validate(user)

async def delete_user_with_idempotency_key(
    user_id: int,
    db: AsyncSession,
    key: str,
) -> None:
    async with db.begin():
        existing_key = await db.get(IdempotencyKey, key)
        if existing_key is not None:
            return

        user = await db.get(User, user_id)
        if user is not None:
            await db.delete(user)

        db.add(
            IdempotencyKey(
                key=key,
                operation="delete_user",
                resource_type="user",
                resource_id=user_id,
                created_at=datetime.now(UTC),
                expires_at=datetime.now(UTC) + timedelta(days=2),
            )
        )
```

This split keeps retry identity separate from row state. It also works when one logical operation touches more than one table, because the idempotency record can cover the whole transaction instead of one column on one row.

The table usually does not need to keep keys forever. A common pattern is to keep only the recent retry window, for example one to three days, by storing `created_at` and `expires_at` and deleting expired rows later in a scheduled cleanup job. That keeps the request path focused on recording keys, while retention is handled separately.

For create operations, a business-level unique key such as `email`, external event ID, or payment provider request ID can also participate in the same design. In those cases the idempotency check often combines:

1. a unique constraint on the business key
2. a caller-supplied idempotency key for retry detection
3. a transaction that records either the inserted row or the fact that the operation was already applied

Delete operations are often retried as plain deletes because `DELETE` is naturally repeatable when the target row is already absent. The separate key table still matters when the application needs to record that a particular delete request was already processed, especially if delete and recreate operations can overlap on the same identifier.

### Caching database reads

Database-backed APIs often read the same rows repeatedly. A common pattern is to cache the read result using a key derived from request parameters such as `user_id`, tenant, language, or query string.

The simplest version keeps cached data in process memory.

```python
import time
from sqlalchemy.ext.asyncio import AsyncSession

user_cache: dict[str, tuple[float, UserRead]] = {}
CACHE_TTL_SECONDS = 30

async def get_user_cached(user_id: int, db: AsyncSession) -> UserRead | None:
    cache_key = f"user:{user_id}"
    now = time.time()

    # Reuse the cached value when it is still fresh.
    cached = user_cache.get(cache_key)
    if cached is not None:
        expires_at, cached_value = cached
        if expires_at > now:
            return cached_value

    # Cache miss: load from the database.
    async with db.begin():
        user = await db.get(User, user_id)
    if user is None:
        return None

    dto = UserRead.model_validate(user)
    user_cache[cache_key] = (now + CACHE_TTL_SECONDS, dto)
    return dto

async def invalidate_user_cache(user_id: int) -> None:
    user_cache.pop(f"user:{user_id}", None)
```

Route example:

```python
@router.get("/users/{user_id}", response_model=UserRead)
async def read_user(user_id: int, db: AsyncSession = Depends(get_db)):
    user = await get_user_cached(user_id, db)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")
    return user
```

In that example, the cache key comes from the route parameter: `user:{user_id}`.

This in-memory pattern is compact, but the cache exists only inside one FastAPI process. If the application runs with multiple worker processes or multiple hosts, each process keeps its own separate cache. Cache invalidation after writes also has to be handled explicitly.

For examples like this, caching DTOs or serialized response data is usually simpler than caching live ORM entities. Cached ORM objects can carry session state that does not belong outside the original DB session lifetime.

The next step is to move the cache into [Redis](https://redis.io/docs/latest/), so multiple FastAPI instances can reuse the same cached values.

Add the Redis client dependency:

```bash
uv add redis
```

Example with `redis.asyncio`:

```python
from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncSession

redis = Redis.from_url("redis://localhost:6379/0", decode_responses=True)

async def get_user_cached_redis(user_id: int, db: AsyncSession) -> UserRead | None:
    cache_key = f"user:{user_id}"

    # Try the shared Redis cache first.
    cached_json = await redis.get(cache_key)
    if cached_json is not None:
        return UserRead.model_validate_json(cached_json)

    # Cache miss: load from the database.
    async with db.begin():
        user = await db.get(User, user_id)
    if user is None:
        return None

    dto = UserRead.model_validate(user)
    # Store the serialized DTO with a TTL.
    await redis.set(cache_key, dto.model_dump_json(), ex=30)
    return dto

async def invalidate_user_cache_redis(user_id: int) -> None:
    await redis.delete(f"user:{user_id}")
```

The Redis version keeps the same key design and invalidation idea, but the cached value is now shared across workers and hosts. The usual flow is:

1. derive a stable cache key from the request parameters
2. read from cache first
3. load from the database on a cache miss
4. write the result back with a TTL
5. invalidate the key after updates or deletes

For larger query surfaces, cache keys often include more than one dimension, for example `users:list:tenant=acme:page=2:sort=name`.

The two cache levels can also be combined in one layered lookup: process memory first, Redis second, database third.

```python
import time
from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncSession

user_cache: dict[str, tuple[float, UserRead]] = {}
redis = Redis.from_url("redis://localhost:6379/0", decode_responses=True)
CACHE_TTL_SECONDS = 30

async def get_user_cached_layered(user_id: int, db: AsyncSession) -> UserRead | None:
    cache_key = f"user:{user_id}"
    now = time.time()

    # Level 1: in-process memory cache.
    memory_cached = user_cache.get(cache_key)
    if memory_cached is not None:
        expires_at, dto = memory_cached
        if expires_at > now:
            return dto

    # Level 2: shared Redis cache.
    redis_cached = await redis.get(cache_key)
    if redis_cached is not None:
        dto = UserRead.model_validate_json(redis_cached)
        # Promote the Redis hit into the faster in-process cache.
        user_cache[cache_key] = (now + CACHE_TTL_SECONDS, dto)
        return dto

    # Level 3: database lookup.
    async with db.begin():
        user = await db.get(User, user_id)
    if user is None:
        return None

    dto = UserRead.model_validate(user)

    # Populate both cache layers after the DB read.
    user_cache[cache_key] = (now + CACHE_TTL_SECONDS, dto)
    await redis.set(cache_key, dto.model_dump_json(), ex=CACHE_TTL_SECONDS)
    return dto

async def invalidate_user_cache_layered(user_id: int) -> None:
    cache_key = f"user:{user_id}"
    user_cache.pop(cache_key, None)
    await redis.delete(cache_key)
```

This layered pattern keeps the fastest reads inside the current process, while Redis still shares cached values across workers and hosts. The same invalidation key is removed from both layers after writes.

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

### Testing

The main test layers in a FastAPI service are service-level unit tests and HTTP-level integration tests. Database code usually sits between them: pure business rules can be tested without a real database, while route and ORM behavior usually needs one.

Add common test dependencies:

```bash
uv add --dev pytest pytest-asyncio httpx
```

For synchronous tests only, `pytest-asyncio` is not needed. For async routes, async services, and async database code, an async test runner keeps the test shape aligned with the application code.

#### Service-level unit tests

Unit tests are usually the smallest tests in the stack. They call service methods directly and replace the database-facing dependency with a fake object or stub so the test stays focused on validation rules, branching, and payload mapping.

Example service:

```python
class UserGateway:
    async def get_by_email(self, email: str) -> User | None: ...
    async def create(self, payload: UserCreate) -> User: ...

class UserService:
    def __init__(self, gateway: UserGateway):
        self.gateway = gateway

    async def register_user(self, payload: UserCreate) -> UserRead:
        existing = await self.gateway.get_by_email(payload.email)
        if existing is not None:
            raise ValueError("email already exists")

        user = await self.gateway.create(payload)
        return UserRead.model_validate(user)
```

Example test with a fake gateway:

```python
import pytest

class FakeUserGateway:
    def __init__(self):
        self.users: dict[str, User] = {}

    async def get_by_email(self, email: str) -> User | None:
        return self.users.get(email)

    async def create(self, payload: UserCreate) -> User:
        user = User(id=len(self.users) + 1, email=payload.email, full_name=payload.full_name)
        self.users[user.email] = user
        return user

@pytest.mark.asyncio
async def test_register_user_rejects_duplicate_email():
    gateway = FakeUserGateway()
    gateway.users["alice@example.com"] = User(id=1, email="alice@example.com", full_name="Alice")
    service = UserService(gateway)

    with pytest.raises(ValueError, match="email already exists"):
        await service.register_user(
            UserCreate(email="alice@example.com", full_name="Alice Again")
        )
```

That style keeps the test fast and local to the service rule being checked. The test does not verify SQL syntax, transaction behavior, migrations, or route wiring.

#### API-level integration tests

Integration tests exercise the FastAPI app through HTTP and verify routing, dependency wiring, status codes, and serialized responses. A common pattern is to run the application in-process and send requests through [`httpx`](https://www.python-httpx.org/).

Example:

```python
import pytest
from httpx import ASGITransport, AsyncClient

@pytest.mark.asyncio
async def test_create_user_returns_success():
    transport = ASGITransport(app=app)

    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        response = await client.post(
            "/users/",
            json={"email": "alice@example.com", "full_name": "Alice"},
        )

    assert response.status_code == 200
    assert response.json()["email"] == "alice@example.com"
```

When the route depends on `get_db()` or other injected objects, the test can override those dependencies before sending requests:

```python
from collections.abc import AsyncIterator

async def get_test_db() -> AsyncIterator[AsyncSession]:
    async with TestSessionLocal() as session:
        yield session

app.dependency_overrides[get_db] = get_test_db
```

That keeps the route code unchanged while the test swaps in a test session factory or a fake service.

#### Database handling in tests

Mocking the ORM session itself usually becomes awkward once queries, transactions, flushes, and refresh behavior matter. Database-facing tests therefore often use a real database engine and isolate test data instead of mocking every SQLAlchemy call.

Common patterns are:

- **service unit tests without a database** for pure business rules
- **integration tests with a real PostgreSQL database** for routes, ORM queries, transactions, and migrations
- **a separate test database or schema** created for the test run
- **table cleanup or transaction rollback** between tests so one test does not leak rows into another

For PostgreSQL-specific behavior such as `JSONB`, `FOR UPDATE SKIP LOCKED`, row locks, or visibility-timeout queue logic, SQLite is not a full substitute. Those cases need PostgreSQL in the test path as well.

A minimal database test fixture can create a dedicated engine and session factory for tests:

```python
import pytest_asyncio
from collections.abc import AsyncIterator
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

TEST_DATABASE_URL = "postgresql+asyncpg://appuser:appsecret@localhost:5432/appdb_test"

test_engine = create_async_engine(TEST_DATABASE_URL, echo=False)
TestSessionLocal = async_sessionmaker(test_engine, expire_on_commit=False, class_=AsyncSession)

@pytest_asyncio.fixture
async def db_session() -> AsyncIterator[AsyncSession]:
    async with TestSessionLocal() as session:
        yield session
```

One common cleanup model is:

1. apply migrations to the test database before the test session starts
2. open a fresh session for each test
3. truncate modified tables, recreate the schema, or roll back an outer transaction after each test

Container-based PostgreSQL test runs are also common. A local Docker container or a test container started by the test harness keeps the SQL dialect, locking behavior, and transaction semantics aligned with production.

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
    with session.begin():
        session.add(user)
    session.refresh(user)
    return user

@app.get("/users/", response_model=list[UserRead])
def list_users(session: Session = Depends(get_session)) -> list[User]:
    with session.begin():
        users = session.exec(select(User).order_by(User.id)).all()
    return users

@app.get("/users/{user_id}", response_model=UserRead)
def get_user(user_id: int, session: Session = Depends(get_session)) -> User:
    with session.begin():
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

