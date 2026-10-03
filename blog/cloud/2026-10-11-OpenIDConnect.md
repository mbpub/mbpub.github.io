<!-- tags: oidc, iam, python -->
# OpenID Connect for web apps: authorization code flow

[OpenID Connect](https://openid.net/specs/openid-connect-core-1_0.html), usually shortened to OIDC, is an identity layer built on top of [OAuth 2.0](https://www.rfc-editor.org/rfc/rfc6749). In a web application, the most common pattern is the **[authorization code flow](https://www.rfc-editor.org/rfc/rfc6749#section-4.1)**. For browser-based sign-in to a server-rendered or backend-driven web app, this flow is typically combined with **[PKCE](https://www.rfc-editor.org/rfc/rfc7636)**.

## Core flow

This section outlines the redirect-based sign-in sequence and the role of the authorization code in a web application.

### Main idea

A user is redirected from the web app to the identity provider. After successful authentication, the provider redirects the browser back with an authorization code. The web app backend then exchanges that code for tokens.

Typical tokens involved:

- **ID token**: proves the user's identity to the client application
- **Access token**: used to call APIs
- **Refresh token**: optionally used to get new access tokens without forcing the user to sign in again

### Client types in one view

| Client type | Typical OAuth/OIDC pattern | Secret handling |
|---|---|---|
| server-side web app | authorization code flow, often with PKCE | client secret can stay on the backend |
| browser SPA | authorization code flow with PKCE | no backend client secret in browser code |
| backend API | token validation, not interactive login redirects | validates access tokens instead of starting login |

This tutorial focuses on a **server-side web app** that redirects the browser, handles the callback on the backend, and creates its own local session after login.

### Token roles in one view

| Token | Main role | Typical web-app treatment |
|---|---|---|
| ID token | identity claims for the signed-in user | validate it and use claims to build the login session |
| access token | authorization to call a downstream API | keep it only if the app needs to call another API |
| refresh token | obtain new tokens without interactive login | store server-side and use only when needed |

### Authorization code flow for web apps

A simplified sequence looks like this:

```mermaid
sequenceDiagram
    participant U as User Browser
    participant C as Web App
    participant I as Identity Provider

    U->>C: Open protected app route
    C-->>U: Redirect to authorization endpoint
    U->>I: Authenticate
    I-->>U: Redirect back with authorization code
    U->>C: Send callback request with code
    C->>I: Exchange code for tokens
    I-->>C: Return ID token, access token, optional refresh token
    C-->>U: Create session and return app response
```

## Provider metadata and requests

This section covers the provider-published metadata that defines the OIDC endpoints, then shows how those values map into concrete authorization and token requests.

### Important endpoints and well-known URLs

OIDC providers publish metadata through a [discovery document](https://openid.net/specs/openid-connect-discovery-1_0.html). The most important URL is:

- `https://issuer.example.com/.well-known/openid-configuration`

This is the standard OIDC provider metadata endpoint. Its JSON response usually contains endpoint URLs and capability metadata such as:

- `authorization_endpoint`
- `token_endpoint`
- `userinfo_endpoint`
- `jwks_uri`
- `end_session_endpoint` if supported

A common validation-related URL is the [JWKS](https://www.rfc-editor.org/rfc/rfc7517) endpoint:

- `https://issuer.example.com/.well-known/jwks.json`

In practice, clients should usually read the discovery document first instead of hardcoding every endpoint.

### Concrete provider example: Microsoft Entra ID app registration

Microsoft Entra ID exposes OIDC metadata and endpoints through the tenant-based Microsoft identity platform URLs. For a tenant-specific web application, the main issuer shape is:

- `https://login.microsoftonline.com/<tenant-id>/v2.0`

The corresponding discovery URL is:

- `https://login.microsoftonline.com/<tenant-id>/v2.0/.well-known/openid-configuration`

The discovery document resolves the concrete endpoint values used by the web app. Common values in that document include:

| Metadata field | Typical Entra ID value shape |
|---|---|
| `issuer` | `https://login.microsoftonline.com/<tenant-id>/v2.0` |
| `authorization_endpoint` | `https://login.microsoftonline.com/<tenant-id>/oauth2/v2.0/authorize` |
| `token_endpoint` | `https://login.microsoftonline.com/<tenant-id>/oauth2/v2.0/token` |
| `jwks_uri` | `https://login.microsoftonline.com/<tenant-id>/discovery/v2.0/keys` |
| `end_session_endpoint` | `https://login.microsoftonline.com/<tenant-id>/oauth2/v2.0/logout` |

An Entra ID web-app setup usually has these pieces:

1. create an **App registration**
2. record the **Application (client) ID**
3. add one or more **Web** platform redirect URIs
4. create a **client secret** if the app is treated as a confidential server-side web app
5. use tenant-specific authority and issuer values in token validation

One app registration can contain both a production callback URL and a localhost callback URL for local testing. For example, under the **Web** platform entry, register:

| Environment | Redirect URI registered in Entra ID |
|---|---|
| deployed app | `https://app.example.com/callback` |
| local testing | `http://localhost:8000/callback` |

The same registration can be created with [Azure CLI](https://learn.microsoft.com/cli/azure/) by supplying both web redirect URIs when the app is created, then creating a service principal and client secret for the confidential web-app flow:

```bash
# Create the Entra ID app registration with both deployed and local redirect URIs.
APP_NAME="oidc-web-app"
APP_ID=$(az ad app create \
  --display-name "$APP_NAME" \
  --web-redirect-uris \
    "https://app.example.com/callback" \
    "http://localhost:8000/callback" \
  --query appId -o tsv)

# Create the tenant service principal backing that app registration.
az ad sp create --id "$APP_ID" >/dev/null
# Generate a client secret for confidential-client token requests.
CLIENT_SECRET=$(az ad app credential reset --id "$APP_ID" --query password -o tsv)
# Read the current tenant ID to build tenant-specific OIDC URLs.
TENANT_ID=$(az account show --query tenantId -o tsv)

# Print the values later used in the app configuration.
echo "TENANT_ID=$TENANT_ID"
echo "CLIENT_ID=$APP_ID"
echo "CLIENT_SECRET=$CLIENT_SECRET"
```

This creates the app registration, registers both callback URLs on the **Web** platform, creates the corresponding service principal in the tenant, and returns the values later used as tenant ID, client ID, and client secret in the OIDC configuration.

The application then chooses the matching redirect URI at runtime:

- when the app runs under the public DNS name, send `https://app.example.com/callback`
- when the app runs locally, send `http://localhost:8000/callback`

The `redirect_uri` value in the authorization request must exactly match one of the registered values. The token request that exchanges the authorization code must repeat that same exact value.

The app registration makes the OIDC client identity concrete:

- **client ID**: the Application (client) ID from the app registration
- **issuer / authority**: tenant-specific Entra ID URL
- **redirect URI**: exact callback URL selected from the registered Web platform entries
- **client secret**: backend-held secret for confidential-client token requests

Production example:

```text
GET https://login.microsoftonline.com/<tenant-id>/oauth2/v2.0/authorize?
  client_id=<application-client-id>&
  response_type=code&
  redirect_uri=https%3A%2F%2Fapp.example.com%2Fcallback&
  response_mode=query&
  scope=openid%20profile%20email&
  state=af0ifjsldkj&
  nonce=n-0S6_WzA2Mj&
  code_challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM&
  code_challenge_method=S256
```

Matching token request:

```text
POST https://login.microsoftonline.com/<tenant-id>/oauth2/v2.0/token
Content-Type: application/x-www-form-urlencoded

grant_type=authorization_code&
client_id=<application-client-id>&
client_secret=<client-secret-if-used>&
code=<authorization-code>&
redirect_uri=https%3A%2F%2Fapp.example.com%2Fcallback&
code_verifier=<original-pkce-verifier>
```

Local testing example with the same app registration:

```text
GET https://login.microsoftonline.com/<tenant-id>/oauth2/v2.0/authorize?
  client_id=<application-client-id>&
  response_type=code&
  redirect_uri=http%3A%2F%2Flocalhost%3A8000%2Fcallback&
  response_mode=query&
  scope=openid%20profile%20email&
  state=af0ifjsldkj&
  nonce=n-0S6_WzA2Mj&
  code_challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM&
  code_challenge_method=S256
```

```text
POST https://login.microsoftonline.com/<tenant-id>/oauth2/v2.0/token
Content-Type: application/x-www-form-urlencoded

grant_type=authorization_code&
client_id=<application-client-id>&
client_secret=<client-secret-if-used>&
code=<authorization-code>&
redirect_uri=http%3A%2F%2Flocalhost%3A8000%2Fcallback&
code_verifier=<original-pkce-verifier>
```

Two Entra ID details make configuration more concrete:

- the **tenant** can be a GUID tenant ID or a verified tenant domain
- the **`common`**, **`organizations`**, and **`consumers`** paths can be used at sign-in time for broader account selection, but token validation for a single-tenant application still needs the expected issuer value

Example tenant forms:

- `https://login.microsoftonline.com/11111111-2222-3333-4444-555555555555/v2.0`
- `https://login.microsoftonline.com/contoso.onmicrosoft.com/v2.0`
- `https://login.microsoftonline.com/common/v2.0`

In a Python application, the generic placeholders from the later examples map to Entra ID like this:

- `OIDC_CONFIG_URL` → `https://login.microsoftonline.com/<tenant-id>/v2.0/.well-known/openid-configuration`
- `CLIENT_ID` → Application (client) ID from the app registration
- `CLIENT_SECRET` → client secret value from the app registration, if the app uses one
- `REDIRECT_URI` → callback URI configured under the Web platform in the app registration

The Python samples in this article use three recurring styles:

1. **Raw protocol examples** use general HTTP and web libraries such as `httpx`, `requests`, FastAPI, or Flask without an OIDC helper library. Those samples keep discovery, redirect construction, token POSTs, and token validation steps visible in application code.
2. **Entra ID + MSAL examples** use [MSAL Python](https://pypi.org/project/msal/) for delegated or confidential-client token handling against Entra ID.
3. **Entra ID + `azure.identity` examples** use the [Azure Identity library for Python](https://learn.microsoft.com/python/api/overview/azure/identity-readme?view=azure-python) for Azure SDK credential acquisition and token retrieval.

The FastAPI + [Authlib](https://www.authlib.org/) section later in the article is a separate helper-library alternative for the same Entra ID web sign-in flow. When one of these sample styles does not apply to a particular flow, the section states that directly instead of forcing an artificial example.

The same Entra ID values can also be wired into a server-side FastAPI sign-in flow. In the following example, the callback setting is named `REDIRECT_URL`, but it still corresponds to the redirect URI registered on the app registration's **Web** platform entry.

#### Python example: raw FastAPI SSO with Entra ID

This example uses `OIDC_CONFIG_URL` for discovery, redirects the browser to the Entra ID authorization endpoint, stores `state`, `nonce`, and `code_verifier` in the session, and exchanges the authorization code on the callback route.

For a local setup, the Entra app registration is configured as a **Web** platform with redirect URI `http://localhost:8000/callback`, and the shell environment provides:

- `OIDC_CONFIG_URL`
- `CLIENT_ID`
- `CLIENT_SECRET`
- `REDIRECT_URL`
- `SESSION_SECRET`

The example uses these Python packages:

- `fastapi` for the ASGI web application
- `uvicorn[standard]` to run the app locally
- `httpx` for discovery and token-endpoint HTTP requests
- `itsdangerous` for signed session data used by `SessionMiddleware`
- `starlette` for the underlying ASGI toolkit and session middleware

To run the sample locally:

```bash
uvicorn main:app --reload
```

Then open `http://localhost:8000/login`.

The sequence below maps the redirect flow to the helper and route names used in the sample:

```mermaid
sequenceDiagram
    participant Browser
    participant FastAPI as FastAPI app
    participant Entra as Entra ID

    Browser->>FastAPI: GET /login
    FastAPI->>FastAPI: fetch_oidc_config()
    FastAPI->>FastAPI: create_code_verifier()
    FastAPI->>FastAPI: create_code_challenge(verifier)
    FastAPI->>FastAPI: store state, nonce, code_verifier in request.session["oidc"]
    FastAPI-->>Browser: RedirectResponse(authorization_endpoint + params)
    Browser->>Entra: Authorization request
    Entra-->>Browser: Redirect to /callback?code=...&state=...
    Browser->>FastAPI: GET /callback?code=...&state=...
    FastAPI->>FastAPI: compare state with request.session["oidc"]
    FastAPI->>Entra: POST token endpoint with code + code_verifier
    Entra-->>FastAPI: id_token + access_token
    FastAPI->>FastAPI: decode_jwt_payload(id_token)
    FastAPI->>FastAPI: compare nonce with request.session["oidc"]
    FastAPI->>FastAPI: store user and access_token in request.session
    FastAPI-->>Browser: JSON response
```

```python
import base64
import hashlib
import json
import os
import secrets
from urllib.parse import urlencode

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import RedirectResponse
from starlette.middleware.sessions import SessionMiddleware

app = FastAPI()
app.add_middleware(SessionMiddleware, secret_key=os.environ["SESSION_SECRET"])

OIDC_CONFIG_URL = os.environ["OIDC_CONFIG_URL"]
CLIENT_ID = os.environ["CLIENT_ID"]
CLIENT_SECRET = os.environ["CLIENT_SECRET"]
REDIRECT_URL = os.environ["REDIRECT_URL"]
SCOPES = ["openid", "profile", "email"]


# Encode bytes with Base64URL so the values fit OIDC and PKCE parameters.
def base64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


# Create the high-entropy PKCE verifier kept in the server-side session.
def create_code_verifier() -> str:
    return base64url(secrets.token_bytes(32))


# Derive the PKCE challenge sent on the authorization request.
def create_code_challenge(verifier: str) -> str:
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    return base64url(digest)


# Decode JWT claims for inspection after the token response.
def decode_jwt_payload(token: str) -> dict:
    parts = token.split(".")
    if len(parts) != 3:
        raise ValueError("Invalid JWT format")
    payload = parts[1]
    padding = "=" * (-len(payload) % 4)
    return json.loads(base64.urlsafe_b64decode(payload + padding))


async def fetch_oidc_config() -> dict:
    async with httpx.AsyncClient(timeout=10) as client:
        response = await client.get(OIDC_CONFIG_URL)
        response.raise_for_status()
        return response.json()


@app.get("/login")
async def login(request: Request):
    # Resolve the current Entra ID endpoints from the discovery document.
    config = await fetch_oidc_config()
    verifier = create_code_verifier()
    challenge = create_code_challenge(verifier)
    # state is the callback-binding value and is normally kept for browser redirects.
    state = secrets.token_urlsafe(24)
    # nonce binds the later ID token to this login request. In code flow it can be
    # omitted, but then the callback code below cannot perform the nonce check.
    nonce = secrets.token_urlsafe(24)

    # Store the original login-request values so the callback can validate them.
    request.session["oidc"] = {
        "state": state,
        "nonce": nonce,
        "code_verifier": verifier,
    }

    # Send the browser to the Entra ID authorization endpoint.
    params = {
        "client_id": CLIENT_ID,
        "response_type": "code",
        "redirect_uri": REDIRECT_URL,
        "response_mode": "query",
        "scope": " ".join(SCOPES),
        # Send state so the callback can be matched to this login request.
        "state": state,
        # Send nonce so the ID token can be checked against this login request.
        "nonce": nonce,
        # Send PKCE values because this authorization code will be exchanged later.
        "code_challenge": challenge,
        "code_challenge_method": "S256",
    }
    return RedirectResponse(f"{config['authorization_endpoint']}?{urlencode(params)}")


@app.get("/callback")
async def callback(request: Request, code: str | None = None, state: str | None = None):
    oidc_session = request.session.get("oidc", {})
    # Confirm that the callback belongs to the login request started earlier.
    if state != oidc_session.get("state"):
        raise HTTPException(status_code=400, detail="invalid_state")
    if not code:
        raise HTTPException(status_code=400, detail="missing_code")

    config = await fetch_oidc_config()
    async with httpx.AsyncClient(timeout=10) as client:
        # Exchange the authorization code for tokens at the token endpoint.
        token_response = await client.post(
            config["token_endpoint"],
            data={
                "grant_type": "authorization_code",
                "client_id": CLIENT_ID,
                "client_secret": CLIENT_SECRET,
                "code": code,
                "redirect_uri": REDIRECT_URL,
                "code_verifier": oidc_session["code_verifier"],
            },
        )
        token_response.raise_for_status()

    tokens = token_response.json()
    # Read claims from the ID token and validate the original nonce.
    id_token_claims = decode_jwt_payload(tokens["id_token"])
    if id_token_claims.get("nonce") != oidc_session.get("nonce"):
        raise HTTPException(status_code=400, detail="invalid_nonce")

    # Keep the authenticated user identity in the server-side session.
    request.session["user"] = {
        "sub": id_token_claims.get("sub"),
        "name": id_token_claims.get("name"),
        "preferred_username": id_token_claims.get("preferred_username"),
        "tid": id_token_claims.get("tid"),
    }
    request.session["access_token"] = tokens.get("access_token")

    return {
        "user": request.session["user"],
        "has_access_token": bool(tokens.get("access_token")),
    }
```

With tenant-specific values, `OIDC_CONFIG_URL` points to `https://login.microsoftonline.com/<tenant-id>/v2.0/.well-known/openid-configuration`, and `REDIRECT_URL` must exactly match one of the redirect URIs registered on the app registration. In production, the ID token still needs signature, issuer, audience, and expiration validation against the keys exposed through `jwks_uri`.

The callback route returns JSON here so the token exchange and extracted claims stay visible in one place. A production web app usually redirects again after login and uses the stored session to render later pages.

### Alternative FastAPI implementation with Authlib

The same Entra ID sign-in flow can also be expressed through [Authlib](https://www.authlib.org/)'s Starlette client integration. In this version, discovery, authorization-request construction, code exchange, and ID token parsing are delegated to the library instead of being written out step by step in the application code.

This is still the OpenID Connect **authorization code flow** for a **confidential web application**: the browser is redirected to Entra ID, the callback receives an authorization code, and the FastAPI backend exchanges that code by using the client secret before creating its own application session.

For a local setup, the Entra app registration is configured as a **Web** platform with redirect URI `http://localhost:8000/auth/callback`, and the shell environment provides:

- `TENANT_ID`
- `CLIENT_ID`
- `CLIENT_SECRET`
- `SESSION_SECRET`
- `REDIRECT_URI`

Relative to the previous example, `TENANT_ID` is used to derive the authority and discovery URL, `REDIRECT_URI` serves the same role as `REDIRECT_URL`, and `OIDC_CONFIG_URL` is no longer passed directly because Authlib resolves discovery from `server_metadata_url`.

The example uses these Python packages:

- `fastapi` for the web application and route handlers
- `uvicorn[standard]` to run the ASGI app locally
- `authlib` for the OpenID Connect client integration
- `itsdangerous` for signed session data used by `SessionMiddleware`
- `starlette` for the underlying ASGI toolkit and session middleware

With the code shown here, the directly used pieces are FastAPI, Starlette session middleware, Authlib, and a local ASGI server such as Uvicorn.

To run the sample locally:

```bash
uvicorn main:app --reload
```

Then open `http://localhost:8000`.

`SessionMiddleware` gives the FastAPI app a signed cookie-backed session exposed as `request.session`. The `SESSION_SECRET` value is the signing key for that session cookie. It allows the application to detect whether session data was modified on the client side before being sent back to the server.

In the OIDC flow, the session connects the outbound `/login` request to the inbound callback request. During sign-in, the library stores request state in the session so the callback can be matched to the same browser session after the round trip through Entra ID. After a successful token exchange, the application stores the authenticated user in that session and uses it on later requests to determine whether the user is signed in.

```python
import os
import secrets

from authlib.integrations.starlette_client import OAuth
from fastapi import FastAPI, Request
from fastapi.responses import HTMLResponse, RedirectResponse
from starlette.middleware.sessions import SessionMiddleware

app = FastAPI()
app.add_middleware(
    SessionMiddleware,
    secret_key=os.environ["SESSION_SECRET"],
)

tenant_id = os.environ["TENANT_ID"]
client_id = os.environ["CLIENT_ID"]
client_secret = os.environ["CLIENT_SECRET"]
redirect_uri = os.environ.get("REDIRECT_URI", "http://localhost:8000/auth/callback")

authority = f"https://login.microsoftonline.com/{tenant_id}/v2.0"

oauth = OAuth()
oauth.register(
    name="azure",
    client_id=client_id,
    client_secret=client_secret,
    # Discovery is still used, but Authlib resolves it from this metadata URL.
    server_metadata_url=f"{authority}/.well-known/openid-configuration",
    client_kwargs={"scope": "openid profile email"},
)


@app.get("/", response_class=HTMLResponse)
async def home(request: Request):
    user = request.session.get("user")
    if user:
        return f"""
        <h1>Signed in</h1>
        <p><b>Name:</b> {user.get("name")}</p>
        <p><b>Email:</b> {user.get("preferred_username") or user.get("email")}</p>
        <pre>{user}</pre>
        <p><a href="/logout">Logout</a></p>
        """
    return """
    <h1>FastAPI Azure OIDC Sample</h1>
    <p><a href="/login">Login with Microsoft</a></p>
    """


@app.get("/login")
async def login(request: Request):
    # Authlib creates and validates state in the session for this browser redirect.
    # nonce is optional in pure code flow, but this example sends one so the later
    # ID token can still be bound to the login request.
    nonce = secrets.token_urlsafe(24)
    request.session["oidc_nonce"] = nonce
    return await oauth.azure.authorize_redirect(
        request,
        redirect_uri,
        nonce=nonce,
    )


@app.get("/auth/callback")
async def auth_callback(request: Request):
    # authorize_access_token() validates the stored state value managed by Authlib.
    token = await oauth.azure.authorize_access_token(request)
    user = token.get("userinfo")
    if not user:
        user = await oauth.azure.parse_id_token(
            request,
            token,
            nonce=request.session.get("oidc_nonce"),
        )
    request.session["user"] = dict(user)
    return RedirectResponse(url="/")


@app.get("/logout")
async def logout(request: Request):
    # This route clears only the local app session.
    # For provider logout, redirect to Entra ID's end-session endpoint as shown later.
    request.session.clear()
    return RedirectResponse(url="/")
```

The earlier FastAPI example keeps the protocol mechanics visible in application code by fetching the discovery document, generating PKCE values, building the authorization redirect, posting to the token endpoint, and checking the `nonce` explicitly. The Authlib version moves those operations behind `authorize_redirect`, `authorize_access_token`, and `parse_id_token`.

As in the earlier example, the callback URL configured in Entra ID must exactly match `REDIRECT_URI`. The `/logout` route shown here clears only the local application session. If the sign-out sequence also needs provider logout, the browser must still be redirected to the Entra ID `end_session_endpoint` described later in **Logout flow**. The application still relies on server-side session storage through `SessionMiddleware`, and production use still requires a strong session secret and the library's normal token-validation path.

| aspect | detailed FastAPI example above | Authlib alternative |
| --- | --- | --- |
| protocol steps in application code | discovery fetch, PKCE generation, redirect parameters, token POST, nonce check are explicit | discovery, redirect construction, code exchange, and ID token parsing are library calls |
| session data managed directly by the app | `state`, `nonce`, `code_verifier`, selected user claims, and access token | authenticated user claims are stored in the session; protocol handling is delegated to the library |
| primary emphasis | authorization code flow and OIDC request/response structure | FastAPI integration with a higher-level OIDC client |

#### Python example: Key Vault access with the same app registration

For the direct Key Vault example below, only `TENANT_ID`, `CLIENT_ID`, and `CLIENT_SECRET` are used. `OIDC_CONFIG_URL` and `REDIRECT_URL` belong to the browser sign-in flow rather than the Azure SDK client-credentials call.

Those Entra ID values can also be used outside the browser login flow. If the app registration's service principal has already been granted Key Vault data-plane permission to **list** and **get** keys in a target vault, Python code can authenticate with the same tenant ID, client ID, and client secret and call the Key Vault keys API directly.

In this example, the service principal is assumed to already have access to the vault for `list` and `get` key operations, either through a Key Vault access policy or through Azure RBAC data-plane permissions that include those actions.

```python
import os

from azure.identity import ClientSecretCredential
from azure.keyvault.keys import KeyClient

TENANT_ID = os.environ["TENANT_ID"]
CLIENT_ID = os.environ["CLIENT_ID"]
CLIENT_SECRET = os.environ["CLIENT_SECRET"]
VAULT_URL = "https://example-vault.vault.azure.net/"

# Authenticate as the app registration's service principal.
credential = ClientSecretCredential(
    tenant_id=TENANT_ID,
    client_id=CLIENT_ID,
    client_secret=CLIENT_SECRET,
)

# Bind that identity to the target Key Vault.
client = KeyClient(vault_url=VAULT_URL, credential=credential)

print("Keys visible to this service principal:")
# Enumerate the keys the service principal is allowed to see.
for key_properties in client.list_properties_of_keys():
    print(f"- {key_properties.name}")

key_name = "signing-key"
# Fetch one concrete key by name.
retrieved_key = client.get_key(key_name)

print("Retrieved key:")
print(f"  name: {retrieved_key.name}")
print(f"  id:   {retrieved_key.id}")
print(f"  kty:  {retrieved_key.key_type}")
```

The identity used for that Key Vault call is the service principal created for the app registration, not the browser user's ID token. The Azure SDK obtains an access token for the Key Vault resource from Microsoft Entra ID and sends that token to `https://example-vault.vault.azure.net/`.

The Python imports in that example come from the [`azure-identity`](https://learn.microsoft.com/python/api/overview/azure/identity-readme?view=azure-python) and `azure-keyvault-keys` packages.

### Concrete client-side example: Vue.js SPA with Entra ID

For a browser-based JavaScript application, the Entra ID app registration uses a **Single-page application** redirect URI such as `http://localhost:5173` or `https://app.example.com`. The browser application is a public client:

- no client secret is included in the JavaScript code
- the sign-in flow uses authorization code flow with PKCE
- the redirect URI must match the SPA platform entry in the app registration
- API permissions are requested through scopes such as `openid`, `profile`, `email`, and an API scope if the SPA calls a protected API

If the SPA requests `api://<api-app-id>/access_as_user`, it is requesting a delegated permission scope exposed by the API app registration in Entra ID. In that identifier, `api://<api-app-id>` is the API's Application ID URI, and `access_as_user` is the scope name defined on that API. In many Entra ID setups, the Application ID URI is left at its default form `api://<client-id>`, so `<api-app-id>` is effectively the API app registration's client ID. It can also be customized to a different URI value, so the left side is not always literally the client ID string. This is not a network endpoint or a URL that the browser calls directly. It is the resource-and-scope identifier Entra ID uses when the SPA asks for an access token whose audience is that API. For that to work, the API app registration must expose the delegated scope, and the SPA registration must be granted permission to request it.

One end-to-end layout uses two Entra ID app registrations:

- a **SPA app registration** with redirect URI `http://localhost:5173`
- an **API app registration** that exposes a delegated scope such as `access_as_user`

In that layout:

- the Vue app uses the SPA client ID in the browser
- the Vue app requests `openid`, `profile`, and `email` for sign-in
- the Vue app requests `api://<api-app-id>/access_as_user` for the protected API
- the FastAPI backend validates that API access token against its own audience

In the placeholders used below:

- `<application-client-id>` is the SPA app registration client ID
- `<tenant-id>` is the Entra tenant ID
- `<api-app-id>` is the API Application ID URI suffix used in the scope value and is often the API app registration client ID when the default `api://<client-id>` form is used

A more complete Vue setup can use [`@azure/msal-browser`](https://www.npmjs.com/package/@azure/msal-browser) to start sign-in, restore login state on startup, and acquire tokens for a protected API.

This example assumes a Vue 3 application and the `@azure/msal-browser` package in the frontend project.

One possible frontend folder layout for the files shown below is:

```text
vue-spa/
├─ package.json
├─ vite.config.js
├─ index.html
└─ src/
   ├─ main.js
   ├─ App.vue
   └─ msal.js
```

In that layout, `msal.js` contains the MSAL configuration and exported request objects, and `App.vue` contains the component that starts sign-in, acquires the API token, and calls the backend.

The sequence below maps the browser-side and API-side steps to the main methods shown in the Vue and FastAPI examples:

```mermaid
sequenceDiagram
    participant Browser as Vue SPA
    participant MSAL as MSAL in browser
    participant Entra as Entra ID
    participant API as FastAPI API

    Browser->>MSAL: ensureMsal()
    MSAL->>MSAL: initialize()
    MSAL->>MSAL: handleRedirectPromise()
    Browser->>MSAL: signIn() -> loginPopup(loginRequest)
    MSAL->>Entra: Authorization code flow with PKCE
    Entra-->>MSAL: Authentication result with account + idToken
    MSAL-->>Browser: active account and idTokenClaims
    Browser->>MSAL: getAccessToken() -> acquireTokenSilent(apiTokenRequest)
    MSAL->>Entra: Request access token for api://<api-app-id>/access_as_user
    Entra-->>MSAL: accessToken for the API audience
    MSAL-->>Browser: result.accessToken
    Browser->>API: fetch(/messages, Authorization: Bearer accessToken)
    API->>API: extract_bearer_token()
    API->>API: validate_api_access_token()
    API-->>Browser: API response
```

The MSAL calls return the token strings directly:

- `loginPopup()` or `handleRedirectPromise()` returns an authentication result that includes `idToken`
- `acquireTokenSilent()` returns an authentication result that includes `accessToken`

Those values are the raw token strings. In many Entra ID flows they are [JWT](https://www.rfc-editor.org/rfc/rfc7519) values with the familiar `header.payload.signature` shape.

Vue MSAL configuration in `src/msal.js`:

```js
import { PublicClientApplication } from "@azure/msal-browser";

// Configure the SPA as a public client against the Entra ID tenant.
export const msal = new PublicClientApplication({
  auth: {
    clientId: "<application-client-id>",
    authority: "https://login.microsoftonline.com/<tenant-id>",
    redirectUri: "http://localhost:5173",
  },
  cache: {
    // Keep tokens in browser session storage for this example.
    cacheLocation: "sessionStorage",
  },
});

export const loginRequest = {
  scopes: ["openid", "profile", "email"],
};

export const apiTokenRequest = {
  scopes: ["api://<api-app-id>/access_as_user"],
};
```

If the SPA and API are served from different origins, the FastAPI backend also needs a CORS policy that allows the SPA origin. That is configured in the API application, not in the Entra app registration.

Vue component in `src/App.vue`:

```html
<script setup>
import { onMounted, ref } from "vue";
import { apiTokenRequest, loginRequest, msal } from "./msal";

const account = ref(null);
const idTokenClaims = ref(null);
const apiResponse = ref(null);
const errorMessage = ref("");
let initialized = false;

async function ensureMsal() {
  if (initialized) {
    return;
  }

  // Initialize MSAL and restore the result of any earlier redirect-based sign-in.
  await msal.initialize();
  const redirectResult = await msal.handleRedirectPromise();
  if (redirectResult?.account) {
    msal.setActiveAccount(redirectResult.account);
  }

  account.value = msal.getActiveAccount();
  idTokenClaims.value = account.value?.idTokenClaims ?? null;
  initialized = true;
}

onMounted(async () => {
  try {
    await ensureMsal();
  } catch (error) {
    errorMessage.value = String(error);
  }
});

async function signIn() {
  await ensureMsal();

  // Start interactive sign-in and request the basic OIDC scopes.
  const loginResult = await msal.loginPopup(loginRequest);

  // Keep the signed-in account in MSAL and expose the ID token claims in the UI.
  msal.setActiveAccount(loginResult.account);
  account.value = loginResult.account;
  idTokenClaims.value =
    loginResult.idTokenClaims ?? loginResult.account?.idTokenClaims ?? null;
  errorMessage.value = "";
}

async function getAccessToken() {
  await ensureMsal();
  const activeAccount = msal.getActiveAccount();
  if (!activeAccount) {
    throw new Error("No active account");
  }

  // Request an access token for the protected API scope.
  const result = await msal.acquireTokenSilent({
    ...apiTokenRequest,
    account: activeAccount,
  });

  return result.accessToken;
}

async function callApi() {
  try {
    errorMessage.value = "";
    const token = await getAccessToken();

    // Send the access token to the API as a bearer token.
    const response = await fetch("https://api.example.com/messages", {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    if (!response.ok) {
      throw new Error(`API returned ${response.status}`);
    }

    apiResponse.value = await response.json();
  } catch (error) {
    errorMessage.value = String(error);
  }
}

async function signOut() {
  await ensureMsal();
  const activeAccount = msal.getActiveAccount();
  msal.setActiveAccount(null);
  account.value = null;
  idTokenClaims.value = null;
  apiResponse.value = null;
  await msal.logoutPopup(activeAccount ? { account: activeAccount } : undefined);
}
</script>

<template>
  <button @click="signIn">Sign in with Entra ID</button>
  <button v-if="account" @click="signOut">Sign out</button>
  <button v-if="account" @click="callApi">Call API</button>
  <pre v-if="account">{{ account.username }}</pre>
  <pre v-if="idTokenClaims">{{ idTokenClaims }}</pre>
  <pre v-if="apiResponse">{{ apiResponse }}</pre>
  <pre v-if="errorMessage">{{ errorMessage }}</pre>
</template>
```

In this component, the state transitions and token access points are explicit:

- `handleRedirectPromise()` restores the browser-side login result during startup
- `loginPopup()` establishes the signed-in browser account
- `idTokenClaims` exposes identity claims for the signed-in account
- `acquireTokenSilent()` returns the raw access token string for the API scope
- ``Authorization: `Bearer ${token}` `` sends that access token to the downstream API

The browser keeps the login state and token cache through MSAL. The backend does not receive the SPA ID token in this example. It receives only the API access token in the `Authorization` header when the SPA calls the API.

The ID token and access token are different values with different roles. The ID token describes the signed-in user for the SPA. The access token is the token sent to the protected API.

That distinction is the boundary between the SPA and a Python API:

- the SPA keeps the ID token for client-side sign-in state
- the SPA sends the access token to FastAPI in the `Authorization` header
- FastAPI validates that access token against the Entra ID issuer and the API application's audience
- FastAPI reads claims such as `sub`, `oid`, `tid`, `scp`, or `roles` for authorization decisions

Compared with the earlier server-side FastAPI example, this SPA pattern shifts sign-in state to the browser and uses bearer tokens between the browser and the API instead of an application session cookie managed by the backend. That fits a static frontend, a separately deployed API, or a client-only UI that does not keep backend session state. The backend does not trust the browser merely because the SPA says a user is signed in; it trusts only a valid access token whose issuer, audience, expiry, and delegated permissions can be verified.

The following FastAPI sketch shows the server-side boundary. It focuses on the token handoff rather than complete production validation code. In that backend example, `API_CLIENT_ID` is the API app registration client ID, and the validated token audience should match that API identity rather than the SPA client ID.

```python
import os

import msal
from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware

app = FastAPI()
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

TENANT_ID = os.environ["TENANT_ID"]
API_CLIENT_ID = os.environ["API_CLIENT_ID"]
API_CLIENT_SECRET = os.environ["API_CLIENT_SECRET"]

AUTHORITY = f"https://login.microsoftonline.com/{TENANT_ID}"
EXPECTED_ISSUER = f"{AUTHORITY}/v2.0"
EXPECTED_AUDIENCE = API_CLIENT_ID


def extract_bearer_token(authorization: str | None) -> str:
    # Pull the incoming API access token from the Authorization header.
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="missing_bearer_token")
    return authorization.removeprefix("Bearer ").strip()


def validate_api_access_token(token: str) -> dict:
    # Production code validates signature, issuer, audience, expiry, and token version.
    claims = decode_and_verify_jwt_somehow(
        token,
        issuer=EXPECTED_ISSUER,
        audience=EXPECTED_AUDIENCE,
    )
    return claims


def acquire_graph_token_on_behalf_of(user_access_token: str) -> str:
    # Create a confidential client that can perform the OBO exchange.
    app = msal.ConfidentialClientApplication(
        client_id=API_CLIENT_ID,
        client_credential=API_CLIENT_SECRET,
        authority=AUTHORITY,
    )

    # Exchange the incoming API token for a second token for Microsoft Graph.
    result = app.acquire_token_on_behalf_of(
        user_assertion=user_access_token,
        scopes=["https://graph.microsoft.com/User.Read"],
    )
    if "access_token" not in result:
        raise HTTPException(status_code=502, detail=result.get("error", "obo_failed"))
    return result["access_token"]


@app.get("/messages")
def messages(authorization: str | None = Header(default=None)):
    # Validate the token originally issued to this API.
    incoming_token = extract_bearer_token(authorization)
    claims = validate_api_access_token(incoming_token)

    # Acquire a different access token for the downstream API call.
    graph_token = acquire_graph_token_on_behalf_of(incoming_token)

    return {
        "user_oid": claims.get("oid"),
        "incoming_token_aud": claims.get("aud"),
        "downstream_call": "graph_token_acquired",
        "downstream_token_present": bool(graph_token),
    }
```

In that example, the important token roles are separate:

- `incoming_token` is the access token issued to the SPA for the FastAPI API
- `claims["aud"]` should identify the FastAPI API, not Microsoft Graph
- `graph_token` is a second access token issued to the FastAPI API for the downstream resource

For that on-behalf-of exchange to succeed in Entra ID, the FastAPI API registration also needs delegated permission to the downstream API scope it requests, such as Microsoft Graph `User.Read`.

> Microsoft Graph is not required to make the SPA login trustworthy. Graph is a separate downstream resource. If the backend only needs to identify the caller and authorize access to its own endpoints, validating the access token for that API is enough. A Graph call or another downstream token exchange appears only when the application needs data or permissions for that separate resource.

The API does not use the SPA's ID token to call Azure services. If the API needs to call a downstream Microsoft or Azure API on behalf of the same signed-in user, it performs a second token exchange on the server side. In Microsoft Entra ID that server-side exchange is the OAuth 2.0 **on-behalf-of** flow. The incoming bearer token becomes a user assertion for the API, and the API requests a new access token whose audience is the downstream resource.

That produces a layered token path:

1. the Vue SPA acquires an access token for the FastAPI API
2. the SPA sends that token to FastAPI
3. FastAPI validates it
4. FastAPI exchanges it for a different access token for Microsoft Graph, Azure Resource Manager, or another downstream API
5. FastAPI sends the downstream token to that resource

The token obtained by the SPA is therefore not forwarded unchanged to every Azure service. The audience in that token is the FastAPI API, not the downstream resource. The API either exchanges the token for a new downstream token, or uses its own workload identity when the downstream call is not tied to the signed-in user.

If the FastAPI service accesses Azure resources as the application itself rather than as the signed-in user, the pattern changes. The API does not use the browser token for that call. It uses its own identity, such as:

- a managed identity when the API runs on an Azure host that supports it
- a confidential client with client credentials

That workload-identity case is common for services such as Key Vault, Storage, or other internal resources where the operation is authorized for the application rather than delegated from the user.

The flow on the client side stays aligned with the earlier OIDC sequence:

1. `loginPopup()` or `loginRedirect()` sends the user to the Entra ID authorization endpoint
2. Entra ID returns an authorization result for the configured SPA redirect URI
3. MSAL processes the response, validates state and PKCE binding, and caches the account and tokens
4. `acquireTokenSilent()` reuses or renews tokens for later API calls

If the Vue application uses redirect-based login instead of a popup, the app processes the redirect result during startup:

```js
await msal.initialize();

const redirectResult = await msal.handleRedirectPromise();
if (redirectResult?.account) {
  msal.setActiveAccount(redirectResult.account);
  account.value = redirectResult.account;
  idTokenClaims.value =
    redirectResult.idTokenClaims ?? redirectResult.account?.idTokenClaims ?? null;
}
```

In this model, the ID token represents the signed-in user in the SPA, and the access token is attached to requests for downstream APIs. The browser application does not perform the confidential-client token exchange shown in the earlier backend example.

### Typical authorization request

This is the front-channel authorization request that the browser makes to the identity provider during sign-in, usually by following a redirect from the web app or SPA. The request sent to the provider contains parameters like these:

- `client_id`
- `response_type=code`
- `scope=openid profile email`
- `redirect_uri`
- `state`
- `nonce`
- `code_challenge`
- `code_challenge_method=S256`

In the authorization code flow, those parameters do not all have the same status:

- `state` is the callback-binding value and is normally included in browser redirect flows
- `nonce` is the ID-token binding value and is included when the client wants to compare the returned ID token to the login request
- `code_challenge` and `code_challenge_method` are part of PKCE and therefore apply when an authorization code will later be exchanged at the token endpoint

Example:

```text
GET https://issuer.example.com/authorize?
  client_id=web-client&
  response_type=code&
  scope=openid%20profile%20email&
  redirect_uri=https%3A%2F%2Fapp.example.com%2Fcallback&
  state=af0ifjsldkj&
  nonce=n-0S6_WzA2Mj&
  code_challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM&
  code_challenge_method=S256
```

In the authorization code flow, the provider does not usually send the ID token or access token directly to `redirect_uri` in this first browser redirect. Instead, after the user signs in, the provider redirects the browser back to the registered callback URL with an authorization response such as:

```text
GET https://app.example.com/callback?
  code=SplxlOBeZQQYbYS6WxSbIA&
  state=af0ifjsldkj
```

In that callback response:

- `code` is the authorization code that the backend or SPA exchanges at the token endpoint
- `state` is the original request-binding value that the client checks before continuing

The ID token, access token, and optional refresh token arrive later from the token endpoint after the client sends that authorization code in a back-channel POST request.

Other OIDC response types do exist. In older implicit or hybrid-style flows, the provider can send an `id_token`, an `access_token`, or both directly to the registered redirect URI as part of the front-channel browser response. That is not the pattern used in this tutorial. Here the examples use `response_type=code`, so the redirect carries the authorization code first, and the tokens arrive later from the token endpoint.

### Front-channel response modes and callback shapes

OIDC and OAuth response handling also varies by response mode, which changes where the returned values appear in the browser callback.

Common callback shapes:

| Response mode | Example callback shape | Common use |
| --- | --- | --- |
| `query` | `https://app.example.com/callback?code=...&state=...` | authorization code flow |
| `fragment` | `https://app.example.com/callback#id_token=...&state=...` | implicit and hybrid responses |
| `form_post` | browser POST body containing `code`, `id_token`, `token`, and `state` fields | implicit and hybrid variations |

Examples:

```text
https://app.example.com/callback?code=SplxlOBeZQQYbYS6WxSbIA&state=af0ifjsldkj
```

```text
https://app.example.com/callback#id_token=eyJhbGciOiJSUzI1NiIs...&state=af0ifjsldkj
```

```text
POST /callback HTTP/1.1
Content-Type: application/x-www-form-urlencoded

code=SplxlOBeZQQYbYS6WxSbIA&
id_token=eyJhbGciOiJSUzI1NiIs...&
state=af0ifjsldkj
```

The formal OIDC flow name comes from `response_type`, while the callback shape depends on `response_mode`. Those two dimensions are related but not identical.

### PKCE: code verifier and code challenge

PKCE protects the authorization code flow against code interception. The client creates a random `code_verifier`, then derives a `code_challenge` from it.

Rules:

- `code_verifier` should be high-entropy random data
- with `S256`, the `code_challenge` is the Base64URL-encoded SHA-256 hash of the verifier
- the original verifier is sent later to the token endpoint

PKCE does not replace `state` or `nonce`.

- `state` binds the callback to the login request
- `nonce` binds the ID token to the login request
- PKCE binds the authorization code to the client that started the flow

These values can be omitted only by changing what the client validates:

- if `state` is omitted, the callback no longer carries the request-binding value that the client compares before exchanging the code
- if `nonce` is omitted, the ID token no longer carries the request-binding value that the client compares against the login request
- if PKCE is omitted, the token request no longer proves possession of the original `code_verifier`

Across the flows in this document, that means:

- `state` is normally kept in browser redirect flows such as authorization code, implicit, and hybrid
- `nonce` is required when an ID token is returned directly from the authorization endpoint, as in implicit and hybrid response types that include `id_token`; in authorization code flow it can be omitted, but then there is no nonce comparison against the ID token returned from the token endpoint
- PKCE belongs to authorization code flow and to the code-exchange part of hybrid flow; it does not apply to pure implicit responses or to client credentials

Example values often used in documentation:

- `code_verifier`:

```text
dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk
```

- matching `code_challenge` with `S256`:

```text
E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM
```

`state` and `nonce` are usually generated as fresh random values at the start of login and stored in the client session before the browser is redirected. A short Python-style sketch looks like this:

```python
import secrets

state = secrets.token_urlsafe(24)
nonce = secrets.token_urlsafe(24)

session["state"] = state
session["nonce"] = nonce

params = {
    "response_type": "code",
    "client_id": CLIENT_ID,
    "redirect_uri": REDIRECT_URI,
    "scope": "openid profile email",
    "state": state,
    "nonce": nonce,
    "code_challenge": challenge,
    "code_challenge_method": "S256",
}
```

After the provider redirects back, the app compares the returned `state` with the stored session value before exchanging the code, and later compares the ID token's `nonce` claim with the stored `nonce`. That keeps the callback and resulting ID token bound to the login request that originally started the flow.

### Token request example

After the app receives the authorization code, the backend sends a POST request to the token endpoint.

```text
POST https://issuer.example.com/token
Content-Type: application/x-www-form-urlencoded

grant_type=authorization_code&
code=SplxlOBeZQQYbYS6WxSbIA&
redirect_uri=https%3A%2F%2Fapp.example.com%2Fcallback&
client_id=web-client&
code_verifier=dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk
```

Some providers and client types also require client authentication at the token endpoint, for example with a client secret. That depends on whether the application is treated as a confidential client or a public client.

A successful token response typically looks like this:

```json
{
  "token_type": "Bearer",
  "expires_in": 3600,
  "scope": "openid profile email",
  "access_token": "eyJhbGciOiJSUzI1NiIs...",
  "id_token": "eyJhbGciOiJSUzI1NiIs...",
  "refresh_token": "def50200..."
}
```

That same response is also where the client receives a refresh token when the provider issues one. It is not a separate first-step response in the authorization code flow.

In that response:

- `access_token` is used for downstream API calls
- `id_token` contains identity claims for the signed-in user
- `refresh_token` is optional and depends on provider behavior and requested scopes
- `expires_in` gives the access-token lifetime in seconds

If the provider does not issue a refresh token for this client or scope set, the response can look like this instead:

```json
{
  "token_type": "Bearer",
  "expires_in": 3600,
  "scope": "openid profile email",
  "access_token": "eyJhbGciOiJSUzI1NiIs...",
  "id_token": "eyJhbGciOiJSUzI1NiIs..."
}
```

Some providers also return additional fields such as `ext_expires_in`, `session_state`, or provider-specific metadata.

## Python implementation

The following example shows the authorization code flow in a small server-side application and keeps the state, nonce, and PKCE values explicit in the backend session.

Unlike the earlier Entra ID examples, this section is provider-neutral. It switches from Microsoft-specific tenant URLs, app-registration terms, and library choices to generic OIDC placeholders such as `issuer.example.com`, `OIDC_CONFIG_URL`, and `CLIENT_ID`. This is the article's raw protocol sample family: discovery, redirect construction, PKCE values, callback validation, token exchange, and token handling stay visible in application code instead of being delegated to MSAL or `azure.identity`.

This generic example uses the `flask` and `requests` packages. When saved as `app.py`, it can be started locally with `flask --app app run --debug`.

### Python example: raw provider-neutral Flask implementation

A small Flask example makes the flow more concrete. This example shows:

- redirecting the browser to the authorization endpoint
- storing `state`, `nonce`, and `code_verifier` in the server session
- exchanging the authorization code for tokens
- reading basic claims from the ID token payload

The sequence below maps the generic OIDC flow to the Flask route and helper names used in the example:

```mermaid
sequenceDiagram
    participant Browser
    participant Flask as Flask app
    participant Provider as OIDC provider

    Browser->>Flask: GET /login
    Flask->>Flask: fetch_oidc_config()
    Flask->>Flask: create_code_verifier()
    Flask->>Flask: create_code_challenge(verifier)
    Flask->>Flask: store state, nonce, code_verifier in session
    Flask-->>Browser: redirect(authorization_endpoint + params)
    Browser->>Provider: Authorization request
    Provider-->>Browser: Redirect to /callback?code=...&state=...
    Browser->>Flask: GET /callback?code=...&state=...
    Flask->>Flask: compare request.args["state"] with session["state"]
    Flask->>Provider: POST token endpoint with code + code_verifier
    Provider-->>Flask: id_token + access_token + optional refresh_token
    Flask->>Flask: decode_jwt_payload(id_token)
    Flask->>Flask: compare nonce with session["nonce"]
    Flask->>Flask: store user and token state in session
    Flask-->>Browser: JSON response
```

```python
import base64
import hashlib
import json
import secrets
import time
from urllib.parse import urlencode

import requests
from flask import Flask, redirect, request, session

app = Flask(__name__)
app.secret_key = "replace-this-in-real-code"

OIDC_CONFIG_URL = "https://issuer.example.com/.well-known/openid-configuration"
CLIENT_ID = "web-client"
CLIENT_SECRET = "replace-if-your-provider-requires-it"
REDIRECT_URI = "http://127.0.0.1:5000/callback"
SCOPES = ["openid", "profile", "email"]


# Encode bytes in the URL-safe format used by JWT and PKCE values.
def base64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


# Create a random PKCE verifier for the authorization flow.
def create_code_verifier() -> str:
    return base64url(secrets.token_bytes(32))


# Derive the PKCE challenge sent on the authorization request.
def create_code_challenge(verifier: str) -> str:
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    return base64url(digest)


# Fetch the provider endpoints from the OIDC discovery document.
def fetch_oidc_config() -> dict:
    response = requests.get(OIDC_CONFIG_URL, timeout=10)
    response.raise_for_status()
    return response.json()


# Decode the ID token payload after the token response arrives.
def decode_jwt_payload(token: str) -> dict:
    parts = token.split(".")
    if len(parts) != 3:
        raise ValueError("Invalid JWT format")
    payload = parts[1]
    padding = "=" * (-len(payload) % 4)
    return json.loads(base64.urlsafe_b64decode(payload + padding))


@app.route("/login")
def login():
    # Resolve the authorization endpoint and prepare PKCE and replay-protection values.
    config = fetch_oidc_config()
    verifier = create_code_verifier()
    challenge = create_code_challenge(verifier)
    state = secrets.token_urlsafe(24)
    nonce = secrets.token_urlsafe(24)

    # Keep request-bound values in the server session for callback validation.
    session["code_verifier"] = verifier
    session["state"] = state
    session["nonce"] = nonce

    # Redirect the browser to the provider authorization endpoint.
    params = {
        "client_id": CLIENT_ID,
        "response_type": "code",
        "scope": " ".join(SCOPES),
        "redirect_uri": REDIRECT_URI,
        "state": state,
        "nonce": nonce,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
    }
    return redirect(f"{config['authorization_endpoint']}?{urlencode(params)}")


@app.route("/callback")
def callback():
    # Verify that the callback belongs to the login request started earlier.
    if request.args.get("state") != session.get("state"):
        return {"error": "invalid_state"}, 400

    code = request.args.get("code")
    if not code:
        return {"error": "missing_code"}, 400

    config = fetch_oidc_config()
    # Exchange the authorization code for tokens.
    token_response = requests.post(
        config["token_endpoint"],
        data={
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": REDIRECT_URI,
            "client_id": CLIENT_ID,
            "client_secret": CLIENT_SECRET,
            "code_verifier": session["code_verifier"],
        },
        timeout=10,
    )
    token_response.raise_for_status()
    tokens = token_response.json()

    # Inspect ID token claims and confirm the original nonce.
    id_token_claims = decode_jwt_payload(tokens["id_token"])
    if id_token_claims.get("nonce") != session.get("nonce"):
        return {"error": "invalid_nonce"}, 400

    # Store the authenticated user and token state on the backend side.
    session["user"] = {
        "sub": id_token_claims.get("sub"),
        "iss": id_token_claims.get("iss"),
        "aud": id_token_claims.get("aud"),
        "email": id_token_claims.get("email"),
        "name": id_token_claims.get("name"),
    }
    session["access_token"] = tokens.get("access_token")
    session["access_token_expires_at"] = time.time() + int(tokens.get("expires_in", 3600))
    if "refresh_token" in tokens:
        session["refresh_token"] = tokens["refresh_token"]

    return {
        "user": session["user"],
        "has_access_token": bool(tokens.get("access_token")),
        "has_refresh_token": bool(tokens.get("refresh_token")),
    }
```

In production, the app should also validate the ID token signature, issuer, audience, and expiration instead of only decoding the payload.

The example keeps tokens in the server session instead of returning the raw access token in the response body. That matches the server-side web-app pattern more closely.

### Token validation with JWKS in Python

A more realistic Python setup validates the ID token signature against the provider's JWKS document. A common approach is to use `PyJWT` together with `PyJWKClient`.

JWKS stands for **JSON Web Key Set**. It is a JSON document that publishes one or more public signing keys for the identity provider. The format is defined in [RFC 7517](https://www.rfc-editor.org/rfc/rfc7517). OIDC clients use those public keys to verify that a JWT such as an ID token was actually signed by the provider and was not modified after signing.

In practice, the validation flow works like this:

1. the client reads `jwks_uri` from the OIDC discovery document
2. the client downloads the JWKS document from that URL
3. the ID token header contains a `kid` value that identifies which signing key was used
4. the client selects the matching public key from the JWKS set
5. the client verifies the JWT signature before trusting the claims

The JWKS document contains public keys, not private keys. The provider keeps the private signing key secret and publishes only the public part needed for verification. That allows applications to validate tokens locally without calling the provider for every token check.

Providers can rotate signing keys over time. Using `jwks_uri` instead of hardcoding one certificate or key lets the client pick up new public keys when rotation happens, while still accepting tokens signed by the currently published keys.

```python
import jwt
from jwt import PyJWKClient

OIDC_ISSUER = "https://issuer.example.com"
CLIENT_ID = "web-client"
JWKS_URL = "https://issuer.example.com/.well-known/jwks.json"


def validate_id_token(id_token: str, expected_nonce: str) -> dict:
    # Download the provider's signing keys and pick the matching key for this token.
    jwk_client = PyJWKClient(JWKS_URL)
    signing_key = jwk_client.get_signing_key_from_jwt(id_token)

    # Verify signature and core registered claims.
    claims = jwt.decode(
        id_token,
        signing_key.key,
        algorithms=["RS256"],
        audience=CLIENT_ID,
        issuer=OIDC_ISSUER,
        options={
            "require": ["exp", "iat", "iss", "aud", "sub"],
        },
    )

    # Confirm the ID token belongs to the original login request.
    if claims.get("nonce") != expected_nonce:
        raise ValueError("Invalid nonce")

    return claims
```

This validation step typically checks:

- the signature using the correct public key from JWKS
- `iss` against the expected issuer
- `aud` against the client ID
- `exp` so expired tokens are rejected
- `nonce` against the original login request when used

In a real application, the JWKS URL is usually read from `jwks_uri` in the discovery document instead of being hardcoded.

### When access tokens matter in a web app

In a server-side web app, the ID token and access token have different jobs:

- use the **ID token** to establish who the user is
- use the **access token** only when the app must call another protected API

If the application only needs sign-in and a local session, the access token may not be used again after login. If the application calls a downstream API such as Graph or a custom backend, the access token is the relevant token for that API call.

## Tokens and session lifecycle

The following subsections break down the token contents, how web apps keep sign-in state, and how logout and refresh fit into that lifecycle.

### ID token structure and claims

An ID token is usually a [JWT](https://www.rfc-editor.org/rfc/rfc7519) with three Base64URL-encoded parts:

```text
header.payload.signature
```

Typical header fields:

- `alg`: signing algorithm such as `RS256`
- `kid`: key identifier used to select the right key from `jwks_uri`
- `typ`: often `JWT`

Typical payload claims:

- `iss`: issuer identifier
- `sub`: stable subject identifier for the user
- `aud`: audience, usually the client ID
- `exp`: expiration time
- `iat`: issued-at time
- `auth_time`: when the user authenticated, if provided
- `nonce`: value that should match the original authorization request when used
- `email`: user email if the scope and provider include it
- `name`: display name if available
- `preferred_username`: provider-specific username-style claim

Example payload:

```json
{
  "iss": "https://issuer.example.com",
  "sub": "248289761001",
  "aud": "web-client",
  "exp": 1765000000,
  "iat": 1764999700,
  "nonce": "n-0S6_WzA2Mj",
  "email": "alice@example.com",
  "name": "Alice Example"
}
```

The client should not trust claims only because they look correct. The token signature and validation rules still matter.

### Access token and refresh token structure

Access tokens and refresh tokens serve different purposes from the ID token, and their formats are less uniform across providers.

An **access token** is the token sent to a protected API. In many OIDC and OAuth deployments it is also a JWT, often with the same `header.payload.signature` shape. When it is a JWT, it commonly contains claims such as:

- `iss`: token issuer
- `sub`: subject identifier
- `aud`: target API or resource identifier
- `exp`: expiration time
- `iat`: issued-at time
- `scp`: delegated scopes
- `roles`: application roles when used
- `azp` or `appid`: client application identifier, depending on provider
- tenant or directory identifiers such as `tid` in Entra ID

Some providers do not expose access tokens as JWTs to the client at all, or they issue opaque bearer tokens whose contents are not meant to be inspected by the application. In that case, the client or API treats the token as an opaque string and relies on validation, introspection, or provider-specific middleware instead of decoding fields directly.

A **refresh token** is usually an opaque long-lived credential rather than a JWT. It is sent only to the token endpoint to obtain new tokens. Clients normally do not inspect fields inside it. The important application-side behavior is:

- store it only on the backend or in another protected store
- send it only to the token endpoint
- replace it if the provider rotates it
- clear it when logout or refresh failure ends the session

So the application-side distinction is:

- **ID token**: identity information for the signed-in user
- **access token**: authorization to call an API
- **refresh token**: credential used to obtain new tokens later

Whether an access token is a JWT depends on the provider and resource. Whether a refresh token is a JWT depends on the provider too, but application code usually treats refresh tokens as opaque values.

### Logout flow

OIDC logout support varies by provider, but a common pattern is:

1. clear the local application session
2. redirect the browser to the provider logout endpoint
3. optionally send `id_token_hint`
4. optionally send `post_logout_redirect_uri`
5. return the user to a signed-out route

A simplified sequence:

```mermaid
sequenceDiagram
    participant U as User Browser
    participant C as Web App
    participant I as Identity Provider

    U->>C: Click logout
    C->>C: Clear local session
    C-->>U: Redirect to end_session_endpoint
    U->>I: Request provider logout
    I-->>U: Redirect back to post_logout_redirect_uri
    U->>C: Open signed-out route
```

Example logout request:

```text
GET https://issuer.example.com/logout?
  id_token_hint=eyJ...&
  post_logout_redirect_uri=https%3A%2F%2Fapp.example.com%2Fsigned-out
```

The `id_token_hint` value usually comes from the ID token issued earlier during login. If the application keeps that ID token in the backend session, it can include the same value on logout as a hint to the provider about which signed-in session is being ended. Some providers accept logout without it, but when supported it helps bind the logout request to the earlier sign-in session.

Some providers use `end_session_endpoint`, others use provider-specific logout URLs. The discovery document is the first place to check.

Python example:

```python
from urllib.parse import urlencode

from flask import redirect, session

END_SESSION_ENDPOINT = "https://issuer.example.com/logout"
POST_LOGOUT_REDIRECT_URI = "https://app.example.com/signed-out"


def build_logout_redirect() -> str:
    # Read the last ID token from the backend session if the provider accepts it as a hint.
    id_token = session.get("id_token")

    # Clear the local session before sending the browser to the provider logout endpoint.
    session.clear()

    params = {
        "post_logout_redirect_uri": POST_LOGOUT_REDIRECT_URI,
    }
    if id_token:
        params["id_token_hint"] = id_token

    return f"{END_SESSION_ENDPOINT}?{urlencode(params)}"


@app.route("/logout")
def logout():
    return redirect(build_logout_redirect())
```

This keeps the same server-side pattern as the earlier examples: clear the local application session first, then redirect the browser to the provider logout endpoint if the provider exposes one.

#### Microsoft Entra ID examples

For Entra ID, the logout endpoint shape is typically:

```text
https://login.microsoftonline.com/<tenant-id>/oauth2/v2.0/logout
```

That same endpoint is also exposed as `end_session_endpoint` in the Entra discovery document. For a server-side Python web app, the usual handling is still an ordinary redirect to that endpoint:

```python
import os
from urllib.parse import urlencode

TENANT_ID = os.environ["TENANT_ID"]
POST_LOGOUT_REDIRECT_URI = "http://localhost:8000/signed-out"
END_SESSION_ENDPOINT = (
    f"https://login.microsoftonline.com/{TENANT_ID}/oauth2/v2.0/logout"
)


def build_entra_logout_redirect(id_token_hint: str | None) -> str:
    params = {
        "post_logout_redirect_uri": POST_LOGOUT_REDIRECT_URI,
    }
    if id_token_hint:
        params["id_token_hint"] = id_token_hint
    return f"{END_SESSION_ENDPOINT}?{urlencode(params)}"
```

For browser SPAs that use MSAL in JavaScript, the library exposes logout helpers such as `logoutPopup()` and `logoutRedirect()`:

```js
await msal.logoutPopup({
  account: msal.getActiveAccount(),
});
```

For Python, the distinction is different:

- **MSAL Python** does not provide a generic browser logout helper for OIDC web apps; the application still constructs the Entra logout redirect itself
- **`azure.identity`** does not implement OIDC browser-session logout at all; its credential classes acquire tokens for API calls, but they do not own the web sign-in session or the Entra end-session redirect

### Refresh token flow

When the access token expires, the application can sometimes use a refresh token to obtain a new access token without sending the user through the full login flow again.

That refresh token is usually obtained earlier as part of the token endpoint response from the original authorization code exchange. In other words, after the user signs in and the client exchanges the authorization code, the provider can return:

- an `id_token`
- an `access_token`
- optionally a `refresh_token`

The refresh token is therefore not fetched through a completely separate initial flow in these examples. It is typically an additional field in the same token response shown earlier in **Token request example**. Whether it is returned depends on the provider, client type, and requested scopes. Many providers require the `offline_access` scope before issuing a refresh token.

A simplified sequence:

```mermaid
sequenceDiagram
    participant C as Web App
    participant I as Identity Provider
    participant API as Protected API

    C->>API: Call API with access token
    API-->>C: Access token expired
    C->>I: Send refresh token to token endpoint
    I-->>C: Return new access token
    C->>API: Retry API call with new access token
    API-->>C: Return protected data
```

Typical refresh token request:

```text
POST https://issuer.example.com/token
Content-Type: application/x-www-form-urlencoded

grant_type=refresh_token&
refresh_token=def50200...&
client_id=web-client
```

Python example:

```python
import requests


def refresh_access_token(token_endpoint: str, refresh_token: str) -> dict:
    # Exchange the refresh token for a new token response.
    response = requests.post(
        token_endpoint,
        data={
            "grant_type": "refresh_token",
            "refresh_token": refresh_token,
            "client_id": "web-client",
            "client_secret": "replace-if-required",
        },
        timeout=10,
    )
    response.raise_for_status()
    return response.json()
```

Example refresh response:

```json
{
  "token_type": "Bearer",
  "expires_in": 3600,
  "scope": "openid profile email",
  "access_token": "eyJhbGciOiJSUzI1NiIs...",
  "refresh_token": "def50200..."
}
```

After a refresh request, the provider commonly returns a new `access_token`, a new lifetime in `expires_in`, and sometimes a replacement `refresh_token`. Some providers also return a new `id_token`, while others do not.

Important notes:

- not every provider issues refresh tokens to browser-facing login flows
- some providers require the `offline_access` scope
- refresh tokens should be stored more carefully than access tokens
- the provider may rotate the refresh token, so the app should store the newest one returned by the token endpoint
- if refresh fails, the app usually needs to send the user through login again

The earlier authorization-request examples omit `offline_access`. Add it to the requested scopes only when the flow is expected to return a refresh token.

#### Microsoft Entra ID examples

In Entra ID, refresh handling depends on which library layer the application uses:

- **MSAL** usually handles refresh internally through its token cache
- **`azure.identity`** also renews tokens automatically for supported credentials, but it does not expose raw refresh tokens to application code
- a direct `grant_type=refresh_token` POST is a lower-level pattern used mainly when the application manages the token response itself

For browser SPAs, the earlier Entra Vue example already follows the normal MSAL pattern:

```js
const result = await msal.acquireTokenSilent({
  ...apiTokenRequest,
  account: msal.getActiveAccount(),
});

return result.accessToken;
```

In that flow, MSAL decides whether the cached access token is still valid, whether it can renew silently, and whether another interaction is required. The SPA code does not manually read or send the refresh token.

MSAL Python follows the same general pattern through the token cache. The application asks for a usable token and lets the library decide whether it can satisfy that request silently:

```python
import os

import msal

TENANT_ID = os.environ["TENANT_ID"]
CLIENT_ID = os.environ["CLIENT_ID"]
AUTHORITY = f"https://login.microsoftonline.com/{TENANT_ID}"
SCOPES = ["User.Read"]

app = msal.PublicClientApplication(
    client_id=CLIENT_ID,
    authority=AUTHORITY,
)

accounts = app.get_accounts()
result = app.acquire_token_silent(SCOPES, account=accounts[0]) if accounts else None

if not result:
    flow = app.initiate_device_flow(scopes=["openid", "profile", "offline_access", *SCOPES])
    if "user_code" not in flow:
        raise RuntimeError(f"device_flow_failed: {flow}")
    print(flow["message"])
    result = app.acquire_token_by_device_flow(flow)

if "access_token" not in result:
    raise RuntimeError(result.get("error_description", "token_acquire_failed"))

print(result["access_token"][:40])
```

By default, that MSAL Python cache is in memory for the lifetime of the process unless the application wires in persistent cache storage. The library can use refresh tokens internally when available, but the usual application path is `acquire_token_silent()` rather than a manual refresh-token POST.

`azure.identity` also refreshes tokens automatically, but the exact mechanism depends on the credential type:

- delegated credentials such as `InteractiveBrowserCredential` or `DeviceCodeCredential` can renew tokens behind `get_token()`
- app-only credentials such as `ClientSecretCredential` do not use a user refresh token; they simply request another access token when needed

A compact Entra example with `InteractiveBrowserCredential` looks like this:

```python
import os

from azure.identity import InteractiveBrowserCredential

TENANT_ID = os.environ["TENANT_ID"]
CLIENT_ID = os.environ["CLIENT_ID"]

credential = InteractiveBrowserCredential(
    tenant_id=TENANT_ID,
    client_id=CLIENT_ID,
)

# The credential decides whether it can reuse or renew tokens internally.
token = credential.get_token("https://graph.microsoft.com/User.Read")
print(token.token[:40])
```

With `azure.identity`, the application normally does not receive the raw refresh token, does not post it manually, and does not control its in-memory cache entries directly. By default, many credential instances keep tokens in memory for the lifetime of that credential object unless the application enables a supported persistent cache option. For generic web-app OIDC login, MSAL or direct protocol handling remains the explicit path shown elsewhere in this article.

### Handling refresh tokens in a web app

For a server-side web app, the usual pattern is:

- keep the refresh token on the backend side, not in browser JavaScript
- store it in the server session or another protected server-side store
- use it only when the access token is expired or close to expiry
- replace the stored refresh token if the provider returns a new one
- clear the session and require login again if refresh fails

A minimal Python example:

```python
import time
import requests
from flask import session


def get_valid_access_token(token_endpoint: str) -> str:
    # Reuse the current access token until it is close to expiry.
    access_token = session.get("access_token")
    expires_at = session.get("access_token_expires_at", 0)

    if access_token and time.time() < expires_at - 30:
        return access_token

    # Fall back to the stored refresh token when the access token is no longer usable.
    refresh_token = session.get("refresh_token")
    if not refresh_token:
        raise RuntimeError("No refresh token in session")

    # Request a fresh access token from the token endpoint.
    response = requests.post(
        token_endpoint,
        data={
            "grant_type": "refresh_token",
            "refresh_token": refresh_token,
            "client_id": "web-client",
            "client_secret": "replace-if-required",
        },
        timeout=10,
    )
    response.raise_for_status()
    tokens = response.json()

    # Update the session with the new token lifetime information.
    session["access_token"] = tokens["access_token"]
    session["access_token_expires_at"] = time.time() + int(tokens.get("expires_in", 3600))

    # Replace the refresh token if the provider rotated it.
    if "refresh_token" in tokens:
        session["refresh_token"] = tokens["refresh_token"]

    return session["access_token"]
```

The refresh logic stays small:

- reuse the current access token while it is still valid
- refresh only when needed
- update expiry time from `expires_in`
- store a rotated refresh token when the provider returns one

For browser-only applications, refresh-token handling depends on the provider and security model. A backend-managed session is usually the simpler and safer pattern.

### Token handling in browser-based SPAs

In a browser-only SPA, token handling follows different constraints because JavaScript code runs in the same environment that stores and uses the tokens.

The token roles stay separate:

- keep the **ID token** for browser-side sign-in state and user identity display
- send the **access token** only to the API or resource whose audience matches that token
- use the **refresh token**, when the provider issues one to the SPA at all, only for token renewal through the library or token endpoint flow

Browser storage choices change how long tokens persist and which scripts can read them:

| Storage location | Typical behavior |
| --- | --- |
| in-memory only | cleared on full page reload, not shared across tabs |
| `sessionStorage` | survives reload in the same tab, cleared when that tab or browser session ends |
| `localStorage` | persists across reloads and browser restarts for the same origin, shared across tabs for that origin |

Re-encoding a token does not protect it. JWT values are already encoded for transport, and Base64URL encoding is not encryption. If browser JavaScript can read a stored token, any other script running in that origin can attempt to read it too.

That makes script execution in the SPA origin a direct token-exposure boundary. Browser-side token handling therefore depends on keeping the origin free of injected scripts, unsafe third-party script execution, and accidental token exposure through logs, error messages, copied URLs, or browser storage inspection.

In many browser-based flows, libraries such as MSAL manage token caching internally and renew access tokens through silent token acquisition. Depending on provider behavior, that renewal can use a refresh token, an iframe-assisted silent sign-in step, or another provider-supported session mechanism.

The handling pattern in a SPA is:

- let the library manage token lifetimes and cache entries
- treat stored tokens as bearer credentials that any script in the origin could use
- avoid placing tokens in URLs or persistent application logs
- keep token scopes and audiences narrow so each token is usable only for its intended API

When the application keeps tokens only on the backend and gives the browser a session cookie instead, browser JavaScript does not directly hold the refresh token. That is the main storage boundary difference between a SPA token model and a backend-managed web-app session.

## Validation checklist

The checklist below groups the main validation points that keep an OIDC web sign-in flow bound to the original request and to the expected issuer, client, and token lifetime.

### Validation checklist items

For a web app using OIDC, common checks include:

- verify `state` on the callback to prevent CSRF-style attacks
- verify `nonce` in the ID token when used
- validate the ID token signature using keys from `jwks_uri`
- validate issuer `iss`
- validate audience `aud`
- validate token expiration `exp`
- keep token roles separate: ID token for sign-in state, access token for downstream APIs
- use HTTPS for all redirects and token exchanges

## Summary

For web applications, the authorization code flow is the standard OIDC sign-in pattern. The browser gets redirected to the identity provider, the app receives an authorization code, and the backend exchanges it for tokens. Discovery through `/.well-known/openid-configuration` makes endpoint lookup easier, and PKCE adds an important protection layer through the `code_verifier` and `code_challenge` pair.

## Appendix: Other OpenID Connect flows

The main body focused on the authorization code flow. OIDC also defines other flow families and response combinations, and OAuth-based extensions are often used with the `openid` scope in related sign-in scenarios. The sections below separate the formal OIDC flow names from scope- or provider-specific variations. Each flow also includes a short Microsoft Entra ID mapping note and, where the Python runtime supports that flow, a compact `azure.identity` or MSAL Python example.

### Implicit flow

The [implicit flow](https://openid.net/specs/openid-connect-core-1_0.html#ImplicitFlowAuth) returns tokens directly from the authorization endpoint instead of returning an authorization code for a later backend exchange. In OIDC, this means the provider can return an `id_token`, an `access_token`, or both in the browser redirect response.

Well-known URL note:

- use the standard OIDC discovery document: `https://issuer.example.com/.well-known/openid-configuration`
- read `authorization_endpoint` from that document for the front-channel request
- there is no separate implicit-flow-specific well-known URL

A simplified sequence:

```mermaid
sequenceDiagram
    participant U as User Browser
    participant C as Client App
    participant I as Identity Provider

    U->>C: Open sign-in route
    C-->>U: Redirect to authorization endpoint
    U->>I: Authenticate
    I-->>U: Redirect with id_token and/or access_token
    U->>C: Load callback route with front-channel response
    C-->>U: Process tokens in browser
```

Typical authorization request for `id_token token`:

```text
GET https://issuer.example.com/authorize?
  client_id=spa-client&
  response_type=id_token%20token&
  redirect_uri=https%3A%2F%2Fapp.example.com%2Fsignin-callback&
  scope=openid%20profile%20email&
  state=af0ifjsldkj&
  nonce=n-0S6_WzA2Mj
```

Typical redirect response using the default fragment response mode:

```text
https://app.example.com/signin-callback#
  id_token=eyJhbGciOiJSUzI1NiIs...&
  access_token=SlAV32hkKG&
  token_type=Bearer&
  expires_in=3600&
  state=af0ifjsldkj
```

Common `response_type` variations:

| `response_type` | Front-channel result |
| --- | --- |
| `id_token` | ID token only |
| `id_token token` | ID token and access token |
| `token` | OAuth-only access token response, not an OIDC authentication response by itself |

Common response variations:

- `response_mode=fragment` is the default for most implicit responses
- some providers support `response_mode=form_post`, where the browser posts the returned values to the callback endpoint instead of placing them in the URL fragment
- `nonce` remains important because the ID token is returned through the front channel

Example `form_post` response body:

```text
POST /signin-callback HTTP/1.1
Content-Type: application/x-www-form-urlencoded

id_token=eyJhbGciOiJSUzI1NiIs...&
access_token=SlAV32hkKG&
token_type=Bearer&
expires_in=3600&
state=af0ifjsldkj
```

#### Microsoft Entra ID mapping

In Entra ID, this pattern historically appeared in browser app registrations that returned tokens directly from the authorization endpoint. The app registration contributes the Application (client) ID as `client_id` and a redirect URI under the **Single-page application** or **Web** platform entry. A pure implicit response does not use a backend `client_secret` because there is no later code exchange at the token endpoint.

The related Entra ID toggle appears in the app registration's **Authentication** settings under **Implicit grant and hybrid flows**, where front-channel `id_token` and `access_token` responses can be enabled. Current Entra ID browser apps generally use authorization code flow with PKCE instead of this older pattern.

For Python code, neither `azure.identity` nor MSAL Python is a natural fit for pure implicit handling. The returned fragment or form-post values land in the browser, so frontend code usually processes them directly. In MSAL terms, this is not a pattern where `PublicClientApplication` or `ConfidentialClientApplication` is the matching Python runtime API. A Python backend typically shifts to the authorization code flow rather than receiving those front-channel tokens itself.

### Hybrid flow

The [hybrid flow](https://openid.net/specs/openid-connect-core-1_0.html#HybridFlowAuth) combines front-channel token delivery with a back-channel code exchange. The authorization endpoint returns an authorization code together with an `id_token`, an `access_token`, or both. The client can then exchange the returned code at the token endpoint.

Well-known URL note:

- use the standard OIDC discovery document: `https://issuer.example.com/.well-known/openid-configuration`
- read both `authorization_endpoint` and `token_endpoint` from that document
- there is no separate hybrid-flow-specific well-known URL

A simplified sequence:

```mermaid
sequenceDiagram
    participant U as User Browser
    participant C as Client App
    participant I as Identity Provider

    U->>C: Open sign-in route
    C-->>U: Redirect to authorization endpoint
    U->>I: Authenticate
    I-->>U: Redirect with code and token response
    U->>C: Send callback request
    C->>I: Exchange code at token endpoint
    I-->>C: Return additional tokens
```

Typical authorization request for `code id_token`:

```text
GET https://issuer.example.com/authorize?
  client_id=web-client&
  response_type=code%20id_token&
  redirect_uri=https%3A%2F%2Fapp.example.com%2Fcallback&
  scope=openid%20profile%20email&
  state=af0ifjsldkj&
  nonce=n-0S6_WzA2Mj
```

Typical redirect response:

```text
https://app.example.com/callback#
  code=SplxlOBeZQQYbYS6WxSbIA&
  id_token=eyJhbGciOiJSUzI1NiIs...&
  state=af0ifjsldkj
```

Matching token request:

```text
POST https://issuer.example.com/token
Content-Type: application/x-www-form-urlencoded

grant_type=authorization_code&
code=SplxlOBeZQQYbYS6WxSbIA&
redirect_uri=https%3A%2F%2Fapp.example.com%2Fcallback&
client_id=web-client&
client_secret=replace-if-required
```

Example token response:

```json
{
  "access_token": "SlAV32hkKG",
  "token_type": "Bearer",
  "expires_in": 3600,
  "id_token": "eyJhbGciOiJSUzI1NiIs..."
}
```

Common `response_type` variations:

| `response_type` | Front-channel result | Back-channel follow-up |
| --- | --- | --- |
| `code id_token` | authorization code and ID token | exchange code for tokens |
| `code token` | authorization code and access token | exchange code for more tokens if needed |
| `code id_token token` | authorization code, ID token, and access token | exchange code for additional or refreshed values |

The hybrid flow keeps the authorization code exchange while also returning one or more values in the initial browser redirect. As with the implicit flow, providers can support `fragment` or `form_post` response modes for the authorization response.

#### Microsoft Entra ID mapping

In Entra ID, hybrid behavior belongs to a **Web** platform app registration that both redirects the browser and exchanges the returned code on the backend. The registration contributes `client_id`, an exact web redirect URI, and, for a confidential web app, a backend-held `client_secret`. If the initial browser response includes an ID token, the **Authentication** settings need the matching **Implicit grant and hybrid flows** option enabled.

The backend code path after the callback still uses the token endpoint, so the Python handling overlaps with the confidential authorization-code examples shown earlier in this document. In MSAL Python, `ConfidentialClientApplication` is the matching client type for this server-side flow because the backend can hold the `client_secret` and perform the code exchange itself. `PublicClientApplication` is not the normal choice for this web-backend pattern. `azure.identity` does not implement generic OIDC web sign-in. A low-level MSAL Python code exchange stays in the confidential-client pattern:

```python
import os

import msal

TENANT_ID = os.environ["TENANT_ID"]
CLIENT_ID = os.environ["CLIENT_ID"]
CLIENT_SECRET = os.environ["CLIENT_SECRET"]
AUTHORITY = f"https://login.microsoftonline.com/{TENANT_ID}"
REDIRECT_URI = "http://localhost:8000/callback"

authorization_code = returned_query_params["code"]

app = msal.ConfidentialClientApplication(
    client_id=CLIENT_ID,
    client_credential=CLIENT_SECRET,
    authority=AUTHORITY,
)

result = app.acquire_token_by_authorization_code(
    code=authorization_code,
    scopes=["openid", "profile", "email"],
    redirect_uri=REDIRECT_URI,
)

if "access_token" not in result:
    raise RuntimeError(result.get("error_description", "token_exchange_failed"))

print(result.get("id_token_claims"))
```

### Device Authorization Grant with OIDC scopes (Device Code Flow)

The [OAuth 2.0 Device Authorization Grant](https://www.rfc-editor.org/rfc/rfc8628), often referred to in practice as the **Device Code Flow**, is not one of the OIDC Core flow names, but it is commonly used with the `openid` scope for devices that cannot handle a standard browser redirect. A device or CLI obtains a device code, the user completes authentication on another device, and the original device polls the token endpoint.

Well-known URL note:

- the starting point is still the standard OIDC discovery document: `https://issuer.example.com/.well-known/openid-configuration`
- some providers expose `device_authorization_endpoint` in that discovery response
- there is no separate universal `/.well-known/...` path dedicated only to the device flow

A simplified sequence:

```mermaid
sequenceDiagram
    participant D as Device or CLI
    participant U as User Browser
    participant I as Identity Provider

    D->>I: Request device_code
    I-->>D: Return device_code, user_code, verification_uri
    D-->>U: Show user_code and verification URL
    U->>I: Open verification page and authenticate
    D->>I: Poll token endpoint
    I-->>D: Return tokens after user completes sign-in
```

Typical device authorization request:

```text
POST https://issuer.example.com/device_authorization
Content-Type: application/x-www-form-urlencoded

client_id=device-client&
scope=openid%20profile%20offline_access
```

Example device authorization response:

```json
{
  "device_code": "GmRhmhcxhwAzkoEqiMEg_DnyEysNkuNhszIySk9eS",
  "user_code": "WDJB-MJHT",
  "verification_uri": "https://issuer.example.com/device",
  "verification_uri_complete": "https://issuer.example.com/device?user_code=WDJB-MJHT",
  "expires_in": 1800,
  "interval": 5
}
```

Typical polling request:

```text
POST https://issuer.example.com/token
Content-Type: application/x-www-form-urlencoded

grant_type=urn:ietf:params:oauth:grant-type:device_code&
device_code=GmRhmhcxhwAzkoEqiMEg_DnyEysNkuNhszIySk9eS&
client_id=device-client
```

Example completed token response:

```json
{
  "token_type": "Bearer",
  "expires_in": 3600,
  "scope": "openid profile offline_access",
  "access_token": "eyJraWQiOiJrMSIs...",
  "id_token": "eyJhbGciOiJSUzI1NiIs...",
  "refresh_token": "def50200..."
}
```

Common variations:

- the device authorization endpoint can be provider-specific and may also appear in discovery metadata
- polling responses commonly return interim errors such as `authorization_pending` or `slow_down`
- some providers issue refresh tokens only when `offline_access` is requested and allowed for that client type

#### Microsoft Entra ID mapping

In Entra ID, device code flow applies to CLI tools, desktop utilities, and devices that cannot receive a normal browser redirect. The app registration contributes `client_id` and normally acts as a **public client**, so no `client_secret` is sent. In the app registration's **Authentication** settings, the public-client flow toggle needs to be enabled for this sign-in pattern.

In MSAL Python, `PublicClientApplication` is the matching client type for this flow. `ConfidentialClientApplication` does not fit because the device client is not expected to keep a backend secret. For Azure SDK clients, `azure.identity.DeviceCodeCredential` performs the device flow internally and supplies tokens to SDK clients or direct `get_token()` calls:

```python
import os

from azure.identity import DeviceCodeCredential

TENANT_ID = os.environ["TENANT_ID"]
CLIENT_ID = os.environ["CLIENT_ID"]


def prompt_callback(verification_uri: str, user_code: str, expires_on: int) -> None:
    print(f"Open {verification_uri} and enter code {user_code}")


credential = DeviceCodeCredential(
    tenant_id=TENANT_ID,
    client_id=CLIENT_ID,
    prompt_callback=prompt_callback,
)

token = credential.get_token("https://management.azure.com/.default")
print(token.token[:40])
```

For raw delegated scope handling, MSAL Python exposes the two-step device flow directly:

```python
import os

import msal

TENANT_ID = os.environ["TENANT_ID"]
CLIENT_ID = os.environ["CLIENT_ID"]
AUTHORITY = f"https://login.microsoftonline.com/{TENANT_ID}"

app = msal.PublicClientApplication(
    client_id=CLIENT_ID,
    authority=AUTHORITY,
)

flow = app.initiate_device_flow(
    scopes=["openid", "profile", "offline_access", "User.Read"],
)
if "user_code" not in flow:
    raise RuntimeError(f"device_flow_failed: {flow}")

print(flow["message"])
result = app.acquire_token_by_device_flow(flow)

if "access_token" not in result:
    raise RuntimeError(result.get("error_description", "device_flow_failed"))

print(result.get("id_token_claims"))
```

### Client Credentials Flow (OAuth 2.0 client credentials grant)

The OAuth 2.0 **client credentials grant**, often referred to in practice as the **Client Credentials Flow**, is not one of the OIDC Core flow names. It is a workload-to-workload token flow with no signed-in end user, so it does not authenticate a user and does not normally return an ID token. The earlier Key Vault example in this document uses this application-identity pattern.

Well-known URL note:

- the starting point can still be the standard OIDC discovery document: `https://issuer.example.com/.well-known/openid-configuration`
- the relevant discovered endpoint is usually `token_endpoint`
- there is no browser redirect step and no client-credentials-specific well-known URL

A simplified sequence:

```mermaid
sequenceDiagram
    participant A as Application
    participant I as Identity Provider
    participant R as Resource API

    A->>I: Send client_id and client secret or client assertion
    I-->>A: Return access token
    A->>R: Call API with access token
    R-->>A: Return protected resource response
```

Typical token request:

```text
POST https://issuer.example.com/token
Content-Type: application/x-www-form-urlencoded

grant_type=client_credentials&
client_id=service-client&
client_secret=replace-with-secret&
scope=https%3A%2F%2Fvault.azure.net%2F.default
```

Example token response:

```json
{
  "token_type": "Bearer",
  "expires_in": 3600,
  "access_token": "eyJraWQiOiJrMSIs..."
}
```

Common variations:

- some providers use `scope`, while others use a resource-style parameter or provider-specific audience value
- the client can authenticate with a secret, a private-key client assertion, a certificate-backed assertion, or another confidential-client mechanism
- the issued token represents the application itself, not a delegated user session

#### Microsoft Entra ID mapping

In Entra ID, this is the workload identity attached to an app registration and its service principal. The token request carries `client_id` together with `client_secret`, a certificate, or another confidential-client assertion. The target API then grants application permissions or other app-only access to that service principal. At the v2 token endpoint, Entra ID commonly uses `<resource>/.default` in the `scope` parameter.

In MSAL Python, `ConfidentialClientApplication` is the matching client type for this flow because the application authenticates itself with a secret or another confidential-client credential. `PublicClientApplication` does not apply to client credentials. `azure.identity.ClientSecretCredential` is the higher-level SDK form of this pattern:

```python
import os

from azure.identity import ClientSecretCredential

TENANT_ID = os.environ["TENANT_ID"]
CLIENT_ID = os.environ["CLIENT_ID"]
CLIENT_SECRET = os.environ["CLIENT_SECRET"]

credential = ClientSecretCredential(
    tenant_id=TENANT_ID,
    client_id=CLIENT_ID,
    client_secret=CLIENT_SECRET,
)

token = credential.get_token("https://graph.microsoft.com/.default")
print(token.token[:40])
```

The same client-credentials grant can be handled at a lower level with MSAL Python:

```python
import os

import msal

TENANT_ID = os.environ["TENANT_ID"]
CLIENT_ID = os.environ["CLIENT_ID"]
CLIENT_SECRET = os.environ["CLIENT_SECRET"]
AUTHORITY = f"https://login.microsoftonline.com/{TENANT_ID}"

app = msal.ConfidentialClientApplication(
    client_id=CLIENT_ID,
    client_credential=CLIENT_SECRET,
    authority=AUTHORITY,
)

result = app.acquire_token_for_client(
    scopes=["https://graph.microsoft.com/.default"],
)

if "access_token" not in result:
    raise RuntimeError(result.get("error_description", "client_credentials_failed"))

print(result["access_token"][:40])
```

### Offline access

`offline_access` is defined by [OIDC Core](https://openid.net/specs/openid-connect-core-1_0.html#OfflineAccess) as a scope value that requests the ability to obtain a refresh token for use when the user is not actively present. It is not a standalone redirect flow. Instead, it modifies another flow that ends with a token response, such as the authorization code flow, hybrid flow, or a device-based flow.

Well-known URL note:

- use the standard OIDC discovery document: `https://issuer.example.com/.well-known/openid-configuration`
- the relevant discovered endpoints are usually `authorization_endpoint` and `token_endpoint`
- there is no separate offline-access-specific well-known URL because `offline_access` is a scope value, not its own endpoint family

A simplified sequence:

```mermaid
sequenceDiagram
    participant U as User Browser
    participant C as Client App
    participant I as Identity Provider

    U->>C: Start sign-in
    C-->>U: Redirect with offline_access in scope
    U->>I: Authenticate and consent if required
    I-->>U: Redirect back with code or hybrid response
    U->>C: Send callback request
    C->>I: Exchange for tokens
    I-->>C: Return access token and refresh token
    C->>I: Later use refresh token without user present
```

Typical authorization request:

```text
GET https://issuer.example.com/authorize?
  client_id=web-client&
  response_type=code&
  redirect_uri=https%3A%2F%2Fapp.example.com%2Fcallback&
  scope=openid%20profile%20email%20offline_access&
  state=af0ifjsldkj&
  nonce=n-0S6_WzA2Mj&
  code_challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM&
  code_challenge_method=S256
```

Example token response with refresh token issuance:

```json
{
  "token_type": "Bearer",
  "expires_in": 3600,
  "scope": "openid profile email offline_access",
  "access_token": "eyJraWQiOiJrMSIs...",
  "id_token": "eyJhbGciOiJSUzI1NiIs...",
  "refresh_token": "def50200..."
}
```

Common variations:

- some providers require an explicit consent screen before returning a refresh token
- some providers issue refresh tokens only to confidential clients or selected public-client types
- refresh token rotation may replace the stored refresh token on each refresh response
- the provider can omit the refresh token even when `offline_access` is requested if policy or client configuration blocks issuance

#### Microsoft Entra ID mapping

In Entra ID, `offline_access` is added to the delegated scope list of the underlying sign-in flow. The app registration details therefore come from that underlying flow: a confidential web app uses `client_id`, an exact web redirect URI, and often `client_secret`, while a native or device client uses `client_id` as a public client. Refresh-token issuance still depends on policy, client type, consent, and tenant configuration.

The matching MSAL Python class depends on the underlying flow: `PublicClientApplication` fits native, desktop, and device-based delegated sign-in, while `ConfidentialClientApplication` fits server-side web apps that also hold a `client_secret`. MSAL Python normally stores the refresh token in its token cache and uses it during silent token acquisition. `azure.identity` does not expose raw refresh tokens for manual handling in generic web-app code.

For `azure.identity`, the delegated-token pattern still stays behind `get_token()` instead of exposing a raw refresh token:

```python
import os

from azure.identity import InteractiveBrowserCredential

TENANT_ID = os.environ["TENANT_ID"]
CLIENT_ID = os.environ["CLIENT_ID"]

credential = InteractiveBrowserCredential(
    tenant_id=TENANT_ID,
    client_id=CLIENT_ID,
)

token = credential.get_token("https://graph.microsoft.com/User.Read")
print(token.token[:40])
```

A compact MSAL Python sketch looks like this:

```python
import os

import msal

TENANT_ID = os.environ["TENANT_ID"]
CLIENT_ID = os.environ["CLIENT_ID"]
AUTHORITY = f"https://login.microsoftonline.com/{TENANT_ID}"
SCOPES = ["openid", "profile", "offline_access", "User.Read"]

app = msal.PublicClientApplication(
    client_id=CLIENT_ID,
    authority=AUTHORITY,
)

accounts = app.get_accounts()
result = app.acquire_token_silent(SCOPES, account=accounts[0]) if accounts else None

if not result:
    flow = app.initiate_device_flow(scopes=SCOPES)
    if "user_code" not in flow:
        raise RuntimeError(f"device_flow_failed: {flow}")
    print(flow["message"])
    result = app.acquire_token_by_device_flow(flow)

if "access_token" not in result:
    raise RuntimeError(result.get("error_description", "silent_acquire_failed"))

print(bool(result.get("access_token")))
```

The appendix flows above can be compared side by side in the following summary table.

### Appendix summary table

| Flow or scope | Main purpose | Typical context | User present | Entra ID app shape | Python mapping in this article |
| --- | --- | --- | --- | --- | --- |
| [authorization code flow](https://www.rfc-editor.org/rfc/rfc6749#section-4.1) | browser sign-in followed by back-channel code exchange | server-side web app, SPA with PKCE | yes | Web or SPA app registration; confidential web apps can use `client_secret` | raw FastAPI/Flask examples; browser MSAL example; confidential-client MSAL pattern in related sections |
| [implicit flow](https://openid.net/specs/openid-connect-core-1_0.html#ImplicitFlowAuth) | front-channel token return without later code exchange | older browser sign-in patterns | yes | SPA or Web app registration with implicit grant enabled | no matching `azure.identity` or MSAL Python runtime example; browser handles returned values directly |
| [hybrid flow](https://openid.net/specs/openid-connect-core-1_0.html#HybridFlowAuth) | front-channel token return plus back-channel code exchange | web apps that receive code and `id_token` or `access_token` together | yes | Web app registration; hybrid setting enabled; backend can use `client_secret` | MSAL Python `ConfidentialClientApplication`; no generic `azure.identity` web-sign-in API |
| [device authorization grant / device code flow](https://www.rfc-editor.org/rfc/rfc8628) | delegated sign-in when the client cannot receive a browser redirect | CLI, desktop utility, device | yes, on a second device | public-client registration; no `client_secret` on the device client | `azure.identity.DeviceCodeCredential`; MSAL Python `PublicClientApplication` |
| [client credentials flow](https://www.rfc-editor.org/rfc/rfc6749#section-4.4) | app-only token acquisition | backend service, daemon, workload identity | no | confidential app registration with secret or certificate; service principal permissions | `azure.identity.ClientSecretCredential`; MSAL Python `ConfidentialClientApplication` |
| [`offline_access`](https://openid.net/specs/openid-connect-core-1_0.html#OfflineAccess) | request refresh-token capability on top of another delegated flow | web app, native client, device client | yes at initial sign-in | same app shape as underlying delegated flow | `azure.identity` delegated credential with automatic renewal; MSAL silent-token acquisition with cached refresh handling |


