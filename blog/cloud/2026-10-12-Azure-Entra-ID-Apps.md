<!-- tags: azure, iam, python -->

# Azure Entra ID App Registrations

For a Python web application that signs users in with Microsoft, the usual starting point is an [app registration in Azure Entra ID](https://learn.microsoft.com/entra/identity-platform/quickstart-register-app). That registration provides the application's identity: a **client ID**, optional **client secret**, redirect URIs, and the tenant context used for [OpenID Connect](https://learn.microsoft.com/entra/identity-platform/v2-protocols-oidc).

This page focuses on the setup path for a small web app:

- register an app in Azure Entra ID
- configure a web redirect URI
- create a client secret
- collect tenant and client values
- use those values from Python
- understand the difference between the app registration and the enterprise application

The examples here are adapted from a small FastAPI sample app.

## Login components in one view

| Component | Role in this flow | Typical value used by the Python app |
|---|---|---|
| app registration | application definition in Entra ID | `CLIENT_ID`, redirect URI, client secret |
| service principal | tenant-local instance of the app | usually not a runtime setting in the Python code |
| enterprise application | portal view of the service principal | used for tenant-side policy, assignments, and consent |
| tenant | directory that authenticates the user | `TENANT_ID` |
| OpenID Connect metadata | discovery document for endpoints and keys | `/.well-known/openid-configuration` |

For the login flow in this page, the FastAPI app mainly needs the **tenant ID**, **client ID**, **client secret**, and **redirect URI**. The service principal and enterprise application matter operationally, but they are not usually the first values copied into application code.

## Entra ID components

For a typical confidential web app, you usually create:

- an **App Registration**
- a **Service Principal** in the tenant
- one or more **client credentials** such as a client secret or certificate

A common structure is:

```text
App Registration
├─ appId        -> client ID used by the application
├─ object id    -> object ID of the application object
├─ redirect URIs
└─ credentials
   ├─ client secret(s)
   └─ certificate(s)

Enterprise Application
└─ service principal for that app in the tenant
```

For application sign-in code, the values you usually care about are:

- **Tenant ID**
- **Client ID**
- **Client Secret**
- **Redirect URI**

### App registration, service principal, and enterprise application

These names refer to related but different objects:

- **app registration**: application definition and client identity
- **service principal**: tenant-local security object for that app
- **enterprise application**: portal surface where that service principal is managed

For this page's web-login scenario:

- the Python app uses the **app registration** values
- the tenant creates a **service principal** for sign-in and policy enforcement
- the Azure portal shows that tenant object under **Enterprise applications**

That distinction matters most when diagnosing consent, assignments, or tenant-side policy, because those tasks are often done from the enterprise application side rather than from the app registration side.

## Registering the app in the Azure portal

In the Azure portal:

1. Open **Microsoft Entra ID**
2. Go to **App registrations**
3. Select **New registration**
4. Enter a name such as `oidc-sample-fastapi`
5. Choose the supported account type
   - for a minimal internal sample, **single tenant** is commonly sufficient
6. Under **Redirect URI** choose **Web**
7. Enter:

```text
http://localhost:8000/auth/callback
```

8. Create the app

After that, collect:

- **Application (client) ID**
- **Directory (tenant) ID**

Then create a client secret:

1. Open **Certificates & secrets**
2. Create a **New client secret**
3. Copy the secret value immediately

You will not be able to read the full secret value later.

## Registering the app with Azure CLI

The same setup can be done with Azure CLI.

### Bash

```bash
APP_NAME="oidc-sample-fastapi"
REDIRECT_URI="http://localhost:8000/auth/callback"

APP_ID=$(az ad app create \
  --display-name "$APP_NAME" \
  --web-redirect-uris "$REDIRECT_URI" \
  --query appId -o tsv)

az ad sp create --id "$APP_ID" >/dev/null
CLIENT_SECRET=$(az ad app credential reset --id "$APP_ID" --query password -o tsv)
TENANT_ID=$(az account show --query tenantId -o tsv)

echo "TENANT_ID=$TENANT_ID"
echo "CLIENT_ID=$APP_ID"
echo "CLIENT_SECRET=$CLIENT_SECRET"
```

### PowerShell

```powershell
$APP_NAME="oidc-sample-fastapi"
$REDIRECT_URI="http://localhost:8000/auth/callback"

$appId = az ad app create `
  --display-name "$APP_NAME" `
  --web-redirect-uris "$REDIRECT_URI" `
  --query appId -o tsv

az ad sp create --id $appId | Out-Null
$clientSecret = az ad app credential reset --id $appId --query password -o tsv
$tenantId = az account show --query tenantId -o tsv

Write-Host "TENANT_ID=$tenantId"
Write-Host "CLIENT_ID=$appId"
Write-Host "CLIENT_SECRET=$clientSecret"
```

This creates:

- the app registration
- the tenant-local service principal
- a client secret
- the values your Python app needs

## Token model in one view

| Token | Main use in this page | Typical handling in the FastAPI app |
|---|---|---|
| ID token | signed-in user identity claims | parse claims and build a local session |
| access token | token for a downstream API such as Microsoft Graph or a custom API | only needed when the app calls that API |
| refresh token | obtain new tokens without interactive sign-in | client library flow, not a normal app-session value |

This post's FastAPI sample is primarily a **web sign-in** example. It uses OpenID Connect to sign the user in and then stores user claims in the server-side session. That is different from an API-bearer-token pattern where a frontend sends an access token to a backend API for validation on each request.

## Environment variables for the Python app

A minimal local setup can use environment variables.

### Bash

```bash
export TENANT_ID="<tenantId>"
export CLIENT_ID="<appId>"
export CLIENT_SECRET="<clientSecret>"
export SESSION_SECRET="replace-with-a-long-random-string"
export REDIRECT_URI="http://localhost:8000/auth/callback"
```

### PowerShell

```powershell
$env:TENANT_ID="<tenantId>"
$env:CLIENT_ID="<appId>"
$env:CLIENT_SECRET="<clientSecret>"
$env:SESSION_SECRET="replace-with-a-long-random-string"
$env:REDIRECT_URI="http://localhost:8000/auth/callback"
```

For production, use a proper secret store rather than plain shell variables.

## Using the app registration from Python

A small FastAPI app can use the Entra ID registration through OpenID Connect metadata.

```python
import os
from fastapi import FastAPI, Request
from fastapi.responses import RedirectResponse, HTMLResponse
from starlette.middleware.sessions import SessionMiddleware
from authlib.integrations.starlette_client import OAuth

app = FastAPI()
app.add_middleware(
    SessionMiddleware,
    secret_key=os.getenv("SESSION_SECRET", "dev-secret-change-me"),
)
tenant_id = os.getenv("TENANT_ID", "")
client_id = os.getenv("CLIENT_ID", "")
client_secret = os.getenv("CLIENT_SECRET", "")
redirect_uri = os.getenv("REDIRECT_URI", "http://localhost:8000/auth/callback")
authority = f"https://login.microsoftonline.com/{tenant_id}/v2.0"

oauth = OAuth()
oauth.register(
    name="azure",
    client_id=client_id,
    client_secret=client_secret,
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
    return await oauth.azure.authorize_redirect(request, redirect_uri)

@app.get("/auth/callback")
async def auth_callback(request: Request):
    token = await oauth.azure.authorize_access_token(request)
    user = token.get("userinfo")
    if not user:
        user = await oauth.azure.parse_id_token(request, token)
    request.session["user"] = dict(user)
    return RedirectResponse(url="/")

@app.get("/logout")
async def logout(request: Request):
    request.session.clear()
    return RedirectResponse(url="/")
```

## Python code behavior

The important parts are:

- `tenant_id` selects the Entra tenant
- `client_id` identifies the app registration
- `client_secret` authenticates the web app as a confidential client
- `server_metadata_url` points to the OpenID Connect discovery document
- `redirect_uri` must exactly match the web redirect URI configured in Entra ID

This sample is a **confidential web app** pattern:

- the browser is redirected to Microsoft for sign-in
- FastAPI receives the authorization code on the callback
- FastAPI exchanges that code using the client secret
- FastAPI builds its own application session after login

The example is not a bearer-token validation sample for a separate backend API. In this page, the FastAPI app is the web app that drives the sign-in flow directly.

The discovery URL is built like this:

```text
https://login.microsoftonline.com/<tenant-id>/v2.0/.well-known/openid-configuration
```

That metadata document tells the client library where to find:

- the authorization endpoint
- the token endpoint
- the JWKS signing keys
- the issuer and supported capabilities

## When API permissions matter

The minimal sign-in flow on this page uses OpenID Connect scopes:

- `openid`
- `profile`
- `email`

That is enough for user sign-in and basic identity claims.

Additional [API permissions](https://learn.microsoft.com/entra/identity-platform/quickstart-configure-app-access-web-apis) are only needed when the application must call:

- Microsoft Graph
- a custom API protected by Entra ID
- another downstream API that expects an Entra-issued access token

When that happens, the important boundary is:

- **ID token**: for the client application's sign-in session
- **access token**: for the target API

The access token audience is the downstream API, not the web app itself.

## Minimal login flow

For this kind of web app, the flow is usually:

```mermaid
sequenceDiagram
    participant Browser
    participant App as FastAPI app
    participant Entra as Azure Entra ID

    Browser->>App: GET /login
    App->>Entra: Redirect to authorize endpoint
    Entra->>Browser: Sign-in page
    Browser->>Entra: User signs in
    Entra->>App: Redirect to /auth/callback with code
    App->>Entra: Exchange code for tokens
    Entra-->>App: ID token / access token
    App->>App: Parse user claims and store session
    App-->>Browser: Redirect to /
```

## Redirect URI rules

Redirect URI mismatches are one of the most common causes of login failure.

For local development, if your app uses:

```text
http://localhost:8000/auth/callback
```

then the Entra app registration must use exactly the same value.

Check all of these carefully:

- scheme: `http` vs `https`
- host: `localhost` vs `127.0.0.1`
- port: `8000` vs another port
- path: `/auth/callback`
- trailing slash differences

Production deployments typically use HTTPS redirect URIs.

## Single-tenant vs multi-tenant

For an internal application, a **single-tenant** registration is usually the simplest choice.

Use **multi-tenant** only when users from other Entra tenants must sign in.

That choice affects:

- who can authenticate
- which issuer values are valid
- how you validate tokens
- what tenant-specific behavior your app must support

## App registration vs enterprise application

This distinction is easy to mix up.

### App registration

The app registration is the application definition.

It contains things like:

- client ID
- redirect URIs
- secrets and certificates
- API permissions

### Enterprise application

The enterprise application is the **service principal** created in a tenant for that app.

For a minimal internal app in one tenant, it can be viewed as the tenant-local instance of the registration.

For the Python login scenario on this page:

- `CLIENT_ID` comes from the **app registration**
- `CLIENT_SECRET` is created under the **app registration**
- the **enterprise application** is related, but it is not usually where you look for the OIDC client secret used by the app code

The enterprise application side is more relevant for:

- user or group assignment
- tenant-side access policy
- admin consent review
- sign-in logs and operational investigation

## Multiple client secrets

It is normal for one app registration to have multiple credentials.

That supports:

- secret rotation
- overlapping deployment windows
- moving from one secret to another without downtime

A common pattern is:

1. create a new secret
2. update the application to use it
3. verify the new secret works
4. remove the old secret later

## Common problems

If login fails, check:

- the redirect URI matches exactly
- the app is single-tenant or multi-tenant as intended
- the client secret is still valid
- the tenant ID is correct
- the app is using the correct client ID
- the discovery URL points to the expected tenant
- the supported account type matches the intended tenant scope
- the app is treating sign-in and downstream API access as separate token cases

## Summary

To use Azure Entra ID with a Python web app, you usually:

1. create an app registration
2. add a web redirect URI
3. create a client secret
4. collect tenant ID and client ID
5. configure the Python app with those values
6. use the tenant discovery document to drive the OpenID Connect flow

Once that is in place, the Python app can redirect users to Microsoft sign-in, receive the authorization code on the callback URL, exchange it for tokens, and build a local session from the returned claims.

