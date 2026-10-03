<!-- tags: aws, cognito, python, fastapi, vue -->
# AWS Cognito with FastAPI and Vue SPA

Setup notes for wiring [AWS Cognito](https://docs.aws.amazon.com/cognito/) into a Python FastAPI backend and a Vue.js SPA.

This page lists the main moving parts:

- create a user pool
- create an app client for the SPA
- add a Cognito domain for hosted login
- add a resource server and custom scopes only when the API uses scope-based access
- let the SPA sign in with Cognito
- send the access token to FastAPI
- validate the token in the API
- use IAM roles separately for backend access to RDS or SQS

## Architecture in one view

- **Vue SPA** signs the user in against Cognito
- **Cognito User Pool** issues ID and access tokens
- **FastAPI API** receives bearer tokens and validates them
- **FastAPI backend IAM role** accesses SQS or RDS

Cognito user pools authenticate users. They do not directly give the backend permission to call SQS or RDS. That is handled by the IAM role attached to the compute running FastAPI, for example an ECS task role, EC2 role, or Lambda execution role.

## What to create

Minimum components:

- one **User Pool**
- one **App Client** for the SPA
- one **domain** for hosted login when using Cognito UI
- one **IAM role/policy** for the backend to access SQS or RDS

Additional component when the API uses OAuth scopes:

- one **Resource Server** with custom scopes for the API

## 1. Create a user pool

Example with email login:

```bash
aws cognito-idp create-user-pool \
  --pool-name demo-spa-users \
  --policies '{"PasswordPolicy":{"MinimumLength":12,"RequireUppercase":true,"RequireLowercase":true,"RequireNumbers":true,"RequireSymbols":false}}' \
  --auto-verified-attributes email \
  --username-attributes email
```

Save the returned `Id` as `USER_POOL_ID`.

## 2. Create an app client for the SPA

For a browser SPA, use authorization code flow with PKCE.

```bash
aws cognito-idp create-user-pool-client \
  --user-pool-id <USER_POOL_ID> \
  --client-name vue-spa-client \
  --generate-secret false \
  --allowed-o-auth-flows-user-pool-client \
  --allowed-o-auth-flows code \
  --allowed-o-auth-scopes openid email profile \
  --callback-urls http://localhost:5173/callback \
  --logout-urls http://localhost:5173/ \
  --supported-identity-providers COGNITO
```

Save the returned `ClientId` as `APP_CLIENT_ID`.

## 3. Create a resource server and API scopes

This step is only needed when the API uses OAuth scopes such as `api/read` and `api/write`.

In Cognito, a **resource server** is not a separate compute service and not an API runtime. It is a user-pool configuration object that defines a scope namespace for one protected API. It tells Cognito which custom scopes are valid for that API, so Cognito can place those scopes into access tokens.

A resource server mainly provides three things:

- an **identifier**, such as `api.demo`
- one or more **custom scopes**, such as `read` and `write`
- the basis for full scope names such as `api.demo/read` and `api.demo/write`

That means the resource server is a naming and authorization model, not the backend itself. The actual API can run anywhere, for example on ECS, EC2, Lambda, or Kubernetes.

Without a resource server, the app client can still request standard OpenID scopes such as `openid`, `email`, and `profile`. With a resource server, the client can also request API-specific scopes, and the access token can carry those values for the backend to check.

A simple way to read it is:

- **user pool**: authenticates the user
- **app client**: defines which OAuth flow and scopes the frontend may request
- **resource server**: defines the custom API scopes that may appear in the access token
- **backend API**: validates the token and decides whether the required scope is present

Example:

- identifier: `api.demo`
- scopes: `read`, `write`
- resulting access-token scope values: `api.demo/read`, `api.demo/write`

If the SPA requests `api.demo/read`, and Cognito issues that scope in the access token, the API can allow read endpoints and reject write endpoints.

```bash
aws cognito-idp create-resource-server \
  --user-pool-id <USER_POOL_ID> \
  --identifier api.demo \
  --name demo-api \
  --scopes ScopeName=read,ScopeDescription="Read access" ScopeName=write,ScopeDescription="Write access"
```

Then update the app client to allow those scopes too:

```bash
aws cognito-idp update-user-pool-client \
  --user-pool-id <USER_POOL_ID> \
  --client-id <APP_CLIENT_ID> \
  --allowed-o-auth-flows-user-pool-client \
  --allowed-o-auth-flows code \
  --allowed-o-auth-scopes openid email profile api.demo/read api.demo/write \
  --callback-urls http://localhost:5173/callback \
  --logout-urls http://localhost:5173/ \
  --supported-identity-providers COGNITO
```

### When a resource server is useful

A resource server is useful when the API has different permission levels and the backend checks them explicitly.

Examples:

- `api.demo/read` for read-only endpoints
- `api.demo/write` for create or update endpoints
- `api.demo/admin` for administrative operations

This is most useful when one access token should express what the caller may do inside the API.

### When a resource server is not needed

A resource server is often unnecessary when the API only needs to know that the user is authenticated.

Examples:

- the API accepts any valid signed-in user
- authorization is based only on application-side roles stored in a database
- the frontend only needs `openid`, `email`, and `profile`

In those cases, custom scopes add configuration without changing the basic login flow.

### What the backend checks

The backend does not query the Cognito resource server object on each request. It validates the JWT and reads the `scope` claim from the access token.

A typical check is:

- token is valid
- issuer matches the user pool
- token is intended for the configured client or flow
- `scope` contains `api.demo/read` for a read endpoint

So the resource server defines the allowed scope vocabulary, and the API enforces it.

## 4. Create a Cognito domain

For Cognito hosted UI:

```bash
aws cognito-idp create-user-pool-domain \
  --domain demo-spa-auth-12345 \
  --user-pool-id <USER_POOL_ID>
```

Your authorize URL will look like:

```text
https://demo-spa-auth-12345.auth.eu-west-1.amazoncognito.com/oauth2/authorize
```

## 5. Create a test user

```bash
aws cognito-idp admin-create-user \
  --user-pool-id <USER_POOL_ID> \
  --username user@example.com \
  --user-attributes Name=email,Value=user@example.com Name=email_verified,Value=true \
  --temporary-password TempPass123!
```

Self-registration can also be enabled in the user pool configuration.

## 6. Backend IAM role for SQS or RDS

This is separate from Cognito user-pool authentication.

Example policy for SQS access:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "sqs:SendMessage",
        "sqs:ReceiveMessage",
        "sqs:DeleteMessage",
        "sqs:GetQueueAttributes"
      ],
      "Resource": "arn:aws:sqs:eu-west-1:123456789012:demo-queue"
    }
  ]
}
```

Attach that to the ECS task role, EC2 instance role, or Lambda role that runs FastAPI.

For RDS, the backend connects with database credentials or IAM database auth. Cognito remains limited to user authentication at the application edge.

### When an identity pool is needed

An **Identity Pool** is only needed when the client application must obtain temporary AWS credentials and call AWS APIs directly.

Examples:

- a browser SPA uploads files directly to S3
- a mobile app writes directly to DynamoDB or invokes API Gateway with IAM authorization
- a client application reads from an AWS service without sending the request through the FastAPI backend

In that model:

- the **User Pool** authenticates the user
- the **Identity Pool** exchanges that user identity for temporary AWS credentials
- IAM roles attached to the identity pool control which AWS APIs the client can call

For the flow in this post, the SPA does **not** call SQS or RDS directly. The SPA calls FastAPI, and FastAPI uses its own backend IAM role. In that design, an identity pool is not required.

Identity pools are also not used for direct RDS connections from a browser SPA in a typical web architecture. RDS access stays on the backend side.

## FastAPI: validate Cognito JWT

The API should accept bearer tokens and validate them against the Cognito JWKS.

Install packages:

```bash
pip install fastapi uvicorn python-jose[cryptography] httpx
```

Minimal example:

```python
from functools import lru_cache
from typing import Any

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException
from jose import jwt
from jose.exceptions import JWTError

AWS_REGION = 'eu-west-1'
USER_POOL_ID = 'eu-west-1_example'
APP_CLIENT_ID = 'exampleclientid'
ISSUER = f'https://cognito-idp.{AWS_REGION}.amazonaws.com/{USER_POOL_ID}'
JWKS_URL = f'{ISSUER}/.well-known/jwks.json'

app = FastAPI()


@lru_cache
def get_jwks() -> dict[str, Any]:
    response = httpx.get(JWKS_URL, timeout=5.0)
    response.raise_for_status()
    return response.json()


def get_bearer_token(authorization: str = Header(default='')) -> str:
    if not authorization.startswith('Bearer '):
        raise HTTPException(status_code=401, detail='Missing bearer token')
    return authorization.removeprefix('Bearer ').strip()


def verify_access_token(token: str = Depends(get_bearer_token)) -> dict[str, Any]:
    try:
        header = jwt.get_unverified_header(token)
        jwks = get_jwks()
        key = next((k for k in jwks['keys'] if k['kid'] == header['kid']), None)
        if not key:
            raise HTTPException(status_code=401, detail='Signing key not found')

        claims = jwt.decode(
            token,
            key,
            algorithms=['RS256'],
            audience=APP_CLIENT_ID,
            issuer=ISSUER,
        )
        return claims
    except JWTError as exc:
        raise HTTPException(status_code=401, detail='Invalid token') from exc


@app.get('/api/me')
def me(claims: dict[str, Any] = Depends(verify_access_token)) -> dict[str, Any]:
    return {
        'sub': claims.get('sub'),
        'username': claims.get('username') or claims.get('cognito:username'),
        'scope': claims.get('scope', ''),
    }
```

Notes:

- for APIs, validate the **access token**
- check `issuer`
- check `audience` or client binding for the selected flow
- if custom scopes are used, inspect the `scope` claim
- cache JWKS instead of fetching it on every request

### FastAPI: enforce a custom scope

If the API uses a Cognito resource server with scopes such as `api.demo/read`, the backend can reject requests that do not carry that scope in the access token.

```python
from fastapi import Depends, HTTPException


def require_scope(required_scope: str):
    def dependency(claims: dict[str, Any] = Depends(verify_access_token)) -> dict[str, Any]:
        granted_scopes = set((claims.get('scope') or '').split())
        if required_scope not in granted_scopes:
            raise HTTPException(status_code=403, detail='Insufficient scope')
        return claims

    return dependency


@app.get('/api/reports')
def list_reports(
    claims: dict[str, Any] = Depends(require_scope('api.demo/read')),
) -> dict[str, Any]:
    return {
        'ok': True,
        'sub': claims.get('sub'),
        'scope': claims.get('scope', ''),
    }
```

This keeps authentication and authorization separate:

- `verify_access_token` checks whether the token is valid
- `require_scope('api.demo/read')` checks whether the caller may use that endpoint

## FastAPI: using SQS after auth

Once the user is authenticated, the backend can call SQS with its own IAM role.

```python
import boto3
from fastapi import Depends, FastAPI

sqs = boto3.client('sqs', region_name='eu-west-1')
QUEUE_URL = 'https://sqs.eu-west-1.amazonaws.com/123456789012/demo-queue'

app = FastAPI()

@app.post('/api/jobs')
def create_job(claims: dict = Depends(verify_access_token)) -> dict:
    sqs.send_message(
        QueueUrl=QUEUE_URL,
        MessageBody='hello',
        MessageAttributes={
            'userSub': {
                'StringValue': claims['sub'],
                'DataType': 'String',
            }
        },
    )
    return {'ok': True}
```

The user identity comes from Cognito. AWS service access comes from the backend IAM role.

## Vue SPA: login with Cognito hosted UI

The hosted UI uses authorization code flow with PKCE.

Minimal config:

```javascript
export const authConfig = {
  region: 'eu-west-1',
  userPoolId: 'eu-west-1_example',
  clientId: 'exampleclientid',
  domain: 'demo-spa-auth-12345.auth.eu-west-1.amazoncognito.com',
  redirectUri: 'http://localhost:5173/callback',
  logoutUri: 'http://localhost:5173/',
  scope: 'openid email profile api.demo/read',
}
```

Simple login redirect helper:

```javascript
import { authConfig } from './authConfig'

function randomString(length = 64) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~'
  return Array.from(crypto.getRandomValues(new Uint8Array(length)))
    .map((x) => chars[x % chars.length])
    .join('')
}

async function sha256Base64Url(value) {
  const data = new TextEncoder().encode(value)
  const digest = await crypto.subtle.digest('SHA-256', data)
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '')
}

export async function login() {
  const verifier = randomString()
  const challenge = await sha256Base64Url(verifier)
  sessionStorage.setItem('pkce_verifier', verifier)

  const url = new URL(`https://${authConfig.domain}/oauth2/authorize`)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('client_id', authConfig.clientId)
  url.searchParams.set('redirect_uri', authConfig.redirectUri)
  url.searchParams.set('scope', authConfig.scope)
  url.searchParams.set('code_challenge_method', 'S256')
  url.searchParams.set('code_challenge', challenge)

  window.location.href = url.toString()
}
```

Callback exchange:

```javascript
import { authConfig } from './authConfig'

export async function handleCallback() {
  const code = new URLSearchParams(window.location.search).get('code')
  const verifier = sessionStorage.getItem('pkce_verifier')

  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: authConfig.clientId,
    code,
    redirect_uri: authConfig.redirectUri,
    code_verifier: verifier,
  })

  const response = await fetch(`https://${authConfig.domain}/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  })

  const tokens = await response.json()
  localStorage.setItem('access_token', tokens.access_token)
  localStorage.setItem('id_token', tokens.id_token)
  window.location.href = '/'
}
```

Call the API:

```javascript
export async function loadMe() {
  const token = localStorage.getItem('access_token')
  const response = await fetch('http://localhost:8000/api/me', {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  })
  return response.json()
}
```

## Minimal Vue component

```html
<script setup>
import { onMounted, ref } from 'vue'
import { handleCallback, login, loadMe } from './auth'

const me = ref(null)

onMounted(async () => {
  if (window.location.pathname === '/callback') {
    await handleCallback()
    return
  }

  const token = localStorage.getItem('access_token')
  if (token) {
    me.value = await loadMe()
  }
})
</script>

<template>
  <main>
    <button @click="login">Login with Cognito</button>
    <pre v-if="me">{{ me }}</pre>
  </main>
</template>
```

## What to remember

- SPA uses Cognito user pool, app client, and hosted login
- FastAPI validates Cognito JWTs
- backend IAM role, not Cognito, gives access to SQS or RDS
- identity pool is only needed when the client must obtain temporary AWS credentials and call AWS services directly
- resource server and custom API scopes are only needed when the API checks scopes
- keep auth and AWS service permissions as separate concerns

## Summary

This flow includes:

- create a Cognito user pool
- create a SPA app client with code flow
- add a Cognito domain for hosted UI
- add a resource server and scopes only when the API checks scopes
- log in from Vue with hosted UI + PKCE
- send the access token to FastAPI
- validate JWT in FastAPI
- let the backend use its own IAM role for SQS or RDS
- add an identity pool only when the client must call AWS services directly with temporary AWS credentials
