<!-- tags: azure, graphapi, entraid, python, sharepoint -->
# Microsoft Graph API with the Python SDK

Microsoft Graph is the unified API surface for [Microsoft 365 and Entra ID data](https://learn.microsoft.com/graph/overview) such as users, groups, mail, calendars, Teams, OneDrive, and SharePoint. In Python, the current SDK combines [`azure-identity`](https://learn.microsoft.com/python/api/overview/azure/identity-readme?view=azure-python) credentials with [`msgraph-sdk`](https://learn.microsoft.com/graph/sdks/sdks-overview) request builders and an async `GraphServiceClient`.

This page covers the two main access models and one common file-access pattern:

- delegated access for a signed-in Entra ID user
- app-only access for background services
- SharePoint team-site file access through the site drive

## Main Microsoft Graph workload areas

Microsoft Graph spans Microsoft 365, collaboration workloads, directory objects, and file content. A practical way to read the API surface is by workload area.

| Workload area | Common objects and endpoints | Typical use | Read more |
|---|---|---|---|
| Entra ID directory data | users, groups, app-related directory objects | profile lookup, group membership, tenant directory automation | [users and groups overview](https://learn.microsoft.com/graph/api/resources/users?view=graph-rest-1.0) |
| mail and calendar | messages, mail folders, events, calendars | mailbox access, event sync, scheduling workflows | [Outlook mail API overview](https://learn.microsoft.com/graph/outlook-mail-concept-overview) |
| Teams and collaboration | teams, channels, chats, online meetings | collaboration automation, team metadata, meeting integration | [Microsoft Teams API overview](https://learn.microsoft.com/graph/teams-concept-overview) |
| files and drives | drives, drive items, OneDrive content | file listing, download, upload, document workflows | [OneDrive and SharePoint file API overview](https://learn.microsoft.com/graph/onedrive-concept-overview) |
| SharePoint | sites, pages, lists, document libraries | team-site access, list data, document management | [SharePoint API root resources](https://learn.microsoft.com/graph/api/resources/sharepoint?view=graph-rest-1.0) |
| tasks and productivity | To Do tasks, Planner plans, assignments | task synchronization and work tracking integration | [Planner task API overview](https://learn.microsoft.com/graph/api/resources/planner-overview?view=graph-rest-1.0) |
| security and compliance-adjacent data | identity signals, security-related entities where exposed by Graph | security workflow integration and reporting | [Microsoft Graph security API overview](https://learn.microsoft.com/graph/security-concept-overview) |

The API surface is broad, but the same access model still applies across these areas: delegated access carries a signed-in user into authorization, while app-only access runs in the application context.

```mermaid
flowchart TD
    G[Microsoft Graph] --> A[Entra ID directory data]
    G --> B[Mail and calendar]
    G --> C[Teams and collaboration]
    G --> D[Files and drives]
    G --> E[SharePoint]
    G --> F[Tasks and productivity]
    G --> H[Security-related Graph data]
```

## Quick mental model

The main Graph objects in this tutorial fit into a small authentication and resource model.

| Concept | Meaning | Typical value in code |
|---|---|---|
| app registration | application definition in Entra ID | client ID, redirect settings, configured permissions |
| delegated token | token representing both the app and the signed-in user | `User.Read`, `Files.Read`, `Sites.Read.All` |
| app-only token | token representing only the application | `https://graph.microsoft.com/.default` |
| site | SharePoint site object | `/sites/{site-id}` |
| drive | document library exposed through Graph | `site.drive` or `/drives/{drive-id}` |
| drive item | file or folder inside a drive | `/drives/{drive-id}/items/{item-id}` |

```mermaid
flowchart LR
    A[Entra ID app registration] --> B[Token issuance]
    B --> C[Microsoft Graph]
    C --> D[User and group data]
    C --> E[SharePoint sites and drives]
    C --> F[Teams and mail data]
```

## Authentication models

Microsoft Graph supports user-context access and application-context access. The difference is whether a signed-in user is part of the token evaluation.

| Model | Token represents | User sign-in | Permission type | Common use |
|---|---|---|---|---|
| delegated | app and user | yes | delegated scopes | interactive tools, web apps, desktop apps |
| app-only | app only | no | application permissions | daemons, scheduled jobs, ingestion, automation |

In delegated access, Graph evaluates both the permissions granted to the app and the rights held by the signed-in user. In app-only access, Graph evaluates the application permissions granted to the app because no user is present in the token.

```mermaid
flowchart TB
    T[Access token] --> D{Token type}
    D -->|Delegated| U[App + user identity]
    D -->|Application| A[App identity only]
    U --> G1[Graph checks delegated scopes]
    U --> G2[Graph checks user rights]
    A --> G3[Graph checks application permissions]
```

## App registration and permissions

Both models usually start with an [app registration in Entra ID](https://learn.microsoft.com/entra/identity-platform/quickstart-register-app). The difference is in the credential type and permission grant.

| Item | Delegated device-code app | App-only daemon app |
|---|---|---|
| app registration | required | required |
| client secret | not required for public-client device code flow | required for the client secret example in this page |
| sign-in user | required | not used |
| Graph permission type | delegated | application |
| admin consent | depends on the scopes | commonly required |

For delegated access, a terminal or CLI application commonly uses [device code flow](https://learn.microsoft.com/entra/identity-platform/v2-oauth2-device-code). The user signs in through a browser, Entra ID issues a token to the app, and Graph sees both the app identity and the user identity.

For app-only access, the application authenticates directly with Entra ID through the [client credentials flow](https://learn.microsoft.com/entra/identity-platform/v2-oauth2-client-creds-grant-flow). The resulting token does not contain a user context.

### Scope model

The scope strings differ between the two models.

| Access model | Scope shape in code | Example |
|---|---|---|
| delegated | explicit delegated scopes | `["User.Read", "Files.Read", "Sites.Read.All"]` |
| app-only | `.default` for the application permissions granted to the app | `["https://graph.microsoft.com/.default"]` |

For delegated access, the app asks for concrete scopes. For app-only access, `.default` means the set of Graph application permissions already granted to the app registration.

## Python SDK setup

The current Python SDK pattern combines an [Azure Identity credential](https://learn.microsoft.com/python/api/overview/azure/identity-readme?view=azure-python) with [`GraphServiceClient`](https://learn.microsoft.com/graph/sdks/create-client?tabs=Python). The client is async-first, so Graph calls are awaited.

```bash
uv add msgraph-sdk azure-identity
```

```python
from msgraph import GraphServiceClient
```

The main credential classes used in this page are:

| Credential class | Import path | Access model |
|---|---|---|
| `DeviceCodeCredential` | `from azure.identity import DeviceCodeCredential` | delegated |
| `ClientSecretCredential` | `from azure.identity.aio import ClientSecretCredential` | app-only |

The examples in this page use async Graph SDK calls. `GraphServiceClient` request methods are awaited, while the credential object supplies tokens to the client.

## Delegated access with device code flow

This section covers a terminal-style application that signs in a user and then calls Graph in that user context.

### Flow shape

In device code flow, the application requests a device code, the user authenticates in a browser, and the application receives a delegated access token.

```mermaid
sequenceDiagram
    participant App as Python CLI
    participant Entra as Entra ID
    participant User as User
    participant Graph as Microsoft Graph

    App->>Entra: Request device code for delegated scopes
    Entra-->>App: User code and verification URL
    App-->>User: Show code and URL
    User->>Entra: Sign in and grant consent
    Entra-->>App: Access token
    App->>Graph: Call /me and other delegated endpoints
    Graph-->>App: Data allowed by app scopes and user rights
```

### Delegated token semantics

In the normal delegated pattern, the application does not exchange the user token for an app-only token. The result of the delegated OAuth flow is already the Graph access token used for Graph calls. That token represents:

- the application that requested the token
- the signed-in user
- the delegated scopes granted to the application

The application then sends that delegated token directly to Microsoft Graph.

```mermaid
flowchart LR
    A[User signs in] --> B[Entra ID issues delegated Graph token]
    B --> C[Application sends token to Graph]
    C --> D[Graph evaluates scopes and user rights]
```

An app-only token is a separate token type obtained through the client credentials flow. It is used for background services and automation when no signed-in user participates in the request.

The main delegated variants are:

| Pattern | Token used to call Graph | Typical use |
|---|---|---|
| client app calling Graph directly | delegated Graph access token | CLI tools, desktop apps, web apps |
| API calling Graph on behalf of the signed-in user | delegated downstream Graph token | middle-tier APIs using the [on-behalf-of flow](https://learn.microsoft.com/entra/identity-platform/v2-oauth2-on-behalf-of-flow) |
| background process | app-only Graph token | daemons, schedulers, ingestion |

In the on-behalf-of pattern, the API still does not convert the user context into an app-only token. It exchanges one delegated token for another delegated token scoped to the downstream API. The user context remains part of the downstream token.

### Registration settings

For a delegated CLI application, the registration usually needs:

- an [app registration in Entra ID](https://learn.microsoft.com/entra/identity-platform/quickstart-register-app)
- delegated [Microsoft Graph permissions](https://learn.microsoft.com/graph/permissions-reference) such as `User.Read`, `Files.Read`, and `Sites.Read.All`
- [public-client support](https://learn.microsoft.com/entra/identity-platform/scenario-desktop-app-registration) for device code or other public-client sign-in flows

No client secret is required for the device code example in this page. The app registration is still required because Entra ID must know which application is requesting the token and which scopes it may request.

### Complete delegated example

This example signs in a user, reads the signed-in user profile, resolves a SharePoint team site by path, and lists the root folder of the default document library.

```python
import asyncio
import os

from azure.identity import DeviceCodeCredential
from msgraph import GraphServiceClient

TENANT_ID = os.environ["TENANT_ID"]
CLIENT_ID = os.environ["CLIENT_ID"]
SHAREPOINT_HOSTNAME = os.environ["SHAREPOINT_HOSTNAME"]      # contoso.sharepoint.com
TEAM_SITE_PATH = os.environ["TEAM_SITE_PATH"]                # /teams/PlatformTeam

SCOPES = ["User.Read", "Files.Read", "Sites.Read.All"]


async def main() -> None:
    credential = DeviceCodeCredential(
        tenant_id=TENANT_ID,
        client_id=CLIENT_ID,
    )
    client = GraphServiceClient(credentials=credential, scopes=SCOPES)

    me = await client.me.get()
    print(f"Signed in as: {me.display_name} <{me.user_principal_name}>")

    site = await (
        client.sites
        .by_site_id(SHAREPOINT_HOSTNAME)
        .get_by_path_with_path(TEAM_SITE_PATH)
        .get()
    )
    print(f"Resolved site: {site.display_name}")
    print(f"Site ID: {site.id}")

    drive = await client.sites.by_site_id(site.id).drive.get()
    print(f"Default document library drive ID: {drive.id}")

    children = await (
        client.drives
        .by_drive_id(drive.id)
        .items
        .by_drive_item_id("root")
        .children
        .get()
    )

    print("Root items:")
    for item in children.value:
        kind = "folder" if item.folder else "file"
        print(f"- {kind}: {item.name} ({item.id})")


if __name__ == "__main__":
    asyncio.run(main())
```

Set the required variables before running the script.

### Bash

```bash
export TENANT_ID="<tenant-guid>"
export CLIENT_ID="<app-client-id>"
export SHAREPOINT_HOSTNAME="contoso.sharepoint.com"
export TEAM_SITE_PATH="/teams/PlatformTeam"
uv run python delegated_graph.py
```

### PowerShell

```powershell
$env:TENANT_ID="<tenant-guid>"
$env:CLIENT_ID="<app-client-id>"
$env:SHAREPOINT_HOSTNAME="contoso.sharepoint.com"
$env:TEAM_SITE_PATH="/teams/PlatformTeam"
uv run python delegated_graph.py
```

### Delegated access notes

Several Graph rules follow from the token model:

| Topic | Delegated behavior |
|---|---|
| `/me` endpoint | available because the token contains a signed-in user |
| site and file access | limited by both delegated scopes and the user's actual access to the SharePoint content |
| client secret | not required for device code flow |
| consent | depends on the delegated scopes being requested |

### Delegated tokens for documents and object access

The delegated Graph token can be used directly for documents, sites, drives, and drive items when the delegated scopes include the required file or site permissions.

| Resource area | Common delegated scopes | Example endpoint shape |
|---|---|---|
| signed-in user profile | `User.Read` | `/me` |
| SharePoint sites | `Sites.Read.All` | `/sites/{site-id}` |
| files and folders | `Files.Read` or `Files.Read.All` | `/drives/{drive-id}/items/{item-id}` |
| file download | `Files.Read` or `Files.Read.All` | `/drives/{drive-id}/items/{item-id}/content` |

For document access, the same delegated token is sent to Graph. Graph then checks both:

- whether the token contains the required delegated scope
- whether the signed-in user is actually allowed to access that site, library, folder, or file

That means a token can contain `Files.Read` or `Sites.Read.All` and still receive an access-denied response if the user does not have access to the target content in SharePoint or OneDrive.

### Delegated permission inspection

Permission inspection in delegated access depends on the object type. Graph can expose some permission-related data, but it is not a single universal effective-permission endpoint for every workload.

| Goal | Graph pattern | Result shape |
|---|---|---|
| inspect the signed-in user's directory groups | [`/me/memberOf`](https://learn.microsoft.com/graph/api/user-list-memberof?view=graph-rest-1.0) | directory roles and group membership references |
| inspect sharing permissions on a file or folder | [`driveItem` permissions](https://learn.microsoft.com/graph/api/driveitem-list-permissions?view=graph-rest-1.0) | sharing links and item permission objects |
| test whether the user can access a document | list, read, or download with the delegated token | success or access denied from Graph |

For SharePoint and OneDrive files, the most reliable authorization check is often the Graph operation itself:

- list the site or folder
- read the item metadata
- download the file content

If the delegated token has the scope and the user has access, the operation succeeds. If either condition is missing, Graph returns an authorization failure.

The `driveItem` permission APIs describe permissions or sharing entries on that item, but they do not always represent the full effective access picture by themselves. Effective access can also depend on inheritance, site membership, Microsoft 365 group membership, SharePoint groups, and broader site configuration.

### MSAL in delegated access

[MSAL for Python](https://learn.microsoft.com/entra/msal/python/) is the lower-level Microsoft authentication library for OAuth 2.0 and OpenID Connect token acquisition against Entra ID. In delegated access, MSAL is commonly used when the application needs direct control over sign-in flow selection, token acquisition, or token cache handling.

The relationship between the libraries in Python is:

| Library | Main role |
|---|---|
| [`msal`](https://learn.microsoft.com/entra/msal/python/) | acquire Entra ID tokens through OAuth and OIDC flows |
| [`azure-identity`](https://learn.microsoft.com/python/api/overview/azure/identity-readme?view=azure-python) | provide Azure SDK-style credential objects |
| [`msgraph-sdk`](https://learn.microsoft.com/graph/sdks/sdks-overview) | call Microsoft Graph through generated request builders |

For delegated user-context applications, both approaches are valid:

- `azure-identity` integrates directly with `GraphServiceClient`
- `msal` acquires the token directly and the application then sends that token to Graph

In both cases, the token still represents the signed-in user and the application. MSAL does not change the Graph permission model. It changes how the token is acquired and managed in the client application.

In Python, the fully recommended Microsoft Graph SDK path is usually:

- `azure-identity` for the credential
- `msgraph-sdk` for Graph API calls

MSAL remains useful when the application needs direct control over OAuth details or explicit token-cache handling. For standard SDK-based Graph client code, `azure-identity` integrates more directly with `GraphServiceClient`.

### Python client choice in one view

The Python authentication and Graph libraries fit different layers in the call path.

| Approach | Main libraries | Typical use |
|---|---|---|
| generated Graph client | `azure-identity` + `msgraph-sdk` | Python applications that want typed request builders and Graph SDK patterns |
| direct token acquisition plus HTTP calls | `msal` + `requests` | applications that need direct control over token acquisition and then call Graph REST endpoints directly |

The two approaches can be mixed in one application, but the concepts stay separate:

- MSAL acquires tokens from Entra ID
- `azure-identity` exposes credential objects used by SDK clients
- `msgraph-sdk` calls Graph APIs

### Delegated access with MSAL device code flow

This example uses [MSAL device code flow](https://learn.microsoft.com/entra/identity-platform/v2-oauth2-device-code) for a terminal application. The user signs in through the browser, Entra ID returns a delegated access token, and the Python script uses that token to call Graph as the signed-in user through direct REST requests.

```bash
uv add msal requests
```

```python
import os

import msal
import requests

TENANT_ID = os.environ["TENANT_ID"]
CLIENT_ID = os.environ["CLIENT_ID"]
SHAREPOINT_HOSTNAME = os.environ["SHAREPOINT_HOSTNAME"]      # contoso.sharepoint.com
TEAM_SITE_PATH = os.environ["TEAM_SITE_PATH"]                # /teams/PlatformTeam

AUTHORITY = f"https://login.microsoftonline.com/{TENANT_ID}"
SCOPES = ["User.Read", "Files.Read", "Sites.Read.All"]


def main() -> None:
    app = msal.PublicClientApplication(
        client_id=CLIENT_ID,
        authority=AUTHORITY,
    )

    flow = app.initiate_device_flow(scopes=SCOPES)
    if "user_code" not in flow:
        raise RuntimeError(f"Device flow initialization failed: {flow}")

    print(flow["message"])

    result = app.acquire_token_by_device_flow(flow)
    if "access_token" not in result:
        raise RuntimeError(f"Token acquisition failed: {result}")

    token = result["access_token"]

    me_response = requests.get(
        "https://graph.microsoft.com/v1.0/me",
        headers={"Authorization": f"Bearer {token}"},
        timeout=30,
    )
    me_response.raise_for_status()
    me = me_response.json()
    print(f"Signed in as: {me['displayName']} <{me.get('userPrincipalName', '')}>")

    site_response = requests.get(
        (
            "https://graph.microsoft.com/v1.0/"
            f"sites/{SHAREPOINT_HOSTNAME}:{TEAM_SITE_PATH}"
        ),
        headers={"Authorization": f"Bearer {token}"},
        timeout=30,
    )
    site_response.raise_for_status()
    site = site_response.json()
    print(f"Resolved site: {site['displayName']}")
    print(f"Site ID: {site['id']}")


if __name__ == "__main__":
    main()
```

### Bash

```bash
export TENANT_ID="<tenant-guid>"
export CLIENT_ID="<app-client-id>"
export SHAREPOINT_HOSTNAME="contoso.sharepoint.com"
export TEAM_SITE_PATH="/teams/PlatformTeam"
uv run python delegated_graph_msal.py
```

### PowerShell

```powershell
$env:TENANT_ID="<tenant-guid>"
$env:CLIENT_ID="<app-client-id>"
$env:SHAREPOINT_HOSTNAME="contoso.sharepoint.com"
$env:TEAM_SITE_PATH="/teams/PlatformTeam"
uv run python delegated_graph_msal.py
```

The same delegated rules still apply:

- the app registration is still required
- a client secret is still not required for this public-client flow
- Graph still evaluates both the delegated scopes and the user's actual rights
- `/me` works because the token contains a signed-in user

### Recommended SDK equivalent of the same delegated flow

The equivalent fully SDK-based pattern in Python uses `DeviceCodeCredential` from `azure-identity` together with `GraphServiceClient`. This is the usual choice when the goal is to stay on the recommended Graph SDK path instead of making raw HTTP calls after token acquisition.

```bash
uv add msgraph-sdk azure-identity
```

```python
import asyncio
import os

from azure.identity import DeviceCodeCredential
from msgraph import GraphServiceClient

TENANT_ID = os.environ["TENANT_ID"]
CLIENT_ID = os.environ["CLIENT_ID"]
SHAREPOINT_HOSTNAME = os.environ["SHAREPOINT_HOSTNAME"]      # contoso.sharepoint.com
TEAM_SITE_PATH = os.environ["TEAM_SITE_PATH"]                # /teams/PlatformTeam

SCOPES = ["User.Read", "Files.Read", "Sites.Read.All"]


async def main() -> None:
    credential = DeviceCodeCredential(
        tenant_id=TENANT_ID,
        client_id=CLIENT_ID,
    )
    client = GraphServiceClient(credentials=credential, scopes=SCOPES)

    me = await client.me.get()
    print(f"Signed in as: {me.display_name} <{me.user_principal_name}>")

    site = await (
        client.sites
        .by_site_id(SHAREPOINT_HOSTNAME)
        .get_by_path_with_path(TEAM_SITE_PATH)
        .get()
    )
    print(f"Resolved site: {site.display_name}")
    print(f"Site ID: {site.id}")


if __name__ == "__main__":
    asyncio.run(main())
```

The delegated authorization model is identical in both variants:

- the token still represents the app and the signed-in user
- Graph still evaluates delegated scopes and the user's rights
- the difference is only the client layer used after token acquisition

The practical choice is:

| Goal | Typical Python choice |
|---|---|
| direct control over token acquisition and raw REST calls | `msal` + `requests` |
| recommended Graph SDK client path | `azure-identity` + `msgraph-sdk` |

## App-only access with client credentials

This section covers a background process that calls Graph without a signed-in user.

### Flow shape

In the client credentials flow, the application authenticates directly to Entra ID and receives an app-only token.

```mermaid
sequenceDiagram
    participant App as Python service
    participant Entra as Entra ID
    participant Graph as Microsoft Graph

    App->>Entra: Client ID + client secret + .default scope
    Entra-->>App: App-only access token
    App->>Graph: Call application-permission endpoints
    Graph-->>App: Data allowed by app permissions
```

### Registration settings

For the client secret example in this page, the registration needs:

- an [app registration in Entra ID](https://learn.microsoft.com/entra/identity-platform/quickstart-register-app)
- a [client secret](https://learn.microsoft.com/entra/identity-platform/quickstart-register-app#add-credentials)
- [Graph application permissions](https://learn.microsoft.com/graph/permissions-reference) such as `User.Read.All`, `Files.Read.All`, or `Sites.Read.All`, depending on the API calls
- [admin consent](https://learn.microsoft.com/entra/identity-platform/v2-admin-consent) for the application permissions

Because no user is present, Graph does not evaluate user rights from a signed-in principal. The permission boundary is the set of Graph application permissions granted to the app.

### Complete app-only example

This example resolves a SharePoint team site by path, lists the root folder of the default document library, and reads a specific user object by UPN.

```python
import asyncio
import os

from azure.identity.aio import ClientSecretCredential
from msgraph import GraphServiceClient

TENANT_ID = os.environ["TENANT_ID"]
CLIENT_ID = os.environ["CLIENT_ID"]
CLIENT_SECRET = os.environ["CLIENT_SECRET"]
TARGET_USER_UPN = os.environ["TARGET_USER_UPN"]              # user@contoso.com
SHAREPOINT_HOSTNAME = os.environ["SHAREPOINT_HOSTNAME"]      # contoso.sharepoint.com
TEAM_SITE_PATH = os.environ["TEAM_SITE_PATH"]                # /teams/PlatformTeam

SCOPES = ["https://graph.microsoft.com/.default"]


async def main() -> None:
    credential = ClientSecretCredential(
        tenant_id=TENANT_ID,
        client_id=CLIENT_ID,
        client_secret=CLIENT_SECRET,
    )
    client = GraphServiceClient(credentials=credential, scopes=SCOPES)

    user = await client.users.by_user_id(TARGET_USER_UPN).get()
    print(f"Target user: {user.display_name} <{user.user_principal_name}>")

    site = await (
        client.sites
        .by_site_id(SHAREPOINT_HOSTNAME)
        .get_by_path_with_path(TEAM_SITE_PATH)
        .get()
    )
    print(f"Resolved site: {site.display_name}")

    drive = await client.sites.by_site_id(site.id).drive.get()

    children = await (
        client.drives
        .by_drive_id(drive.id)
        .items
        .by_drive_item_id("root")
        .children
        .get()
    )

    print("Root items:")
    for item in children.value:
        kind = "folder" if item.folder else "file"
        print(f"- {kind}: {item.name} ({item.id})")

    await credential.close()


if __name__ == "__main__":
    asyncio.run(main())
```

### Bash

```bash
export TENANT_ID="<tenant-guid>"
export CLIENT_ID="<app-client-id>"
export CLIENT_SECRET="<client-secret>"
export TARGET_USER_UPN="user@contoso.com"
export SHAREPOINT_HOSTNAME="contoso.sharepoint.com"
export TEAM_SITE_PATH="/teams/PlatformTeam"
uv run python app_only_graph.py
```

### PowerShell

```powershell
$env:TENANT_ID="<tenant-guid>"
$env:CLIENT_ID="<app-client-id>"
$env:CLIENT_SECRET="<client-secret>"
$env:TARGET_USER_UPN="user@contoso.com"
$env:SHAREPOINT_HOSTNAME="contoso.sharepoint.com"
$env:TEAM_SITE_PATH="/teams/PlatformTeam"
uv run python app_only_graph.py
```

### App-only access notes

The app-only model has a different endpoint and permission shape from delegated access.

| Topic | App-only behavior |
|---|---|
| `/me` endpoint | not available because no signed-in user exists in the token |
| user lookup | use `/users/{id}` |
| scope in code | `.default` |
| content access | controlled by granted Graph application permissions |

For a web application that calls Graph in the signed-in user context, the usual delegated pattern is the [authorization code flow](https://learn.microsoft.com/entra/identity-platform/v2-oauth2-auth-code-flow). That flow keeps the same delegated model described earlier, but the browser redirect and callback replace the device-code prompt used by terminal applications.

## Delegated and app-only comparison

The two models map to different operational patterns.

| Area | Delegated access | App-only access |
|---|---|---|
| token subject | user and app | app only |
| sign-in requirement | interactive user sign-in | none |
| secret requirement | not required for device code flow | required in the client secret example |
| permission string in code | explicit delegated scopes | `.default` |
| Graph evaluates | app scopes and user rights | application permissions |
| common endpoint example | `/me` | `/users/{id}` |
| common workload | interactive tools and user-driven apps | services and background jobs |

## SharePoint team-site file access

This section focuses on the Graph objects involved when a [Microsoft Teams team stores files in SharePoint](https://learn.microsoft.com/graph/api/resources/sharepoint?view=graph-rest-1.0).

### Site, drive, and file model

A team site in SharePoint appears in Graph as a [`site`](https://learn.microsoft.com/graph/api/resources/site?view=graph-rest-1.0). The default Documents library is exposed as [`site.drive`](https://learn.microsoft.com/graph/api/resources/site?view=graph-rest-1.0), and files and folders inside that library appear as [`driveItem`](https://learn.microsoft.com/graph/api/resources/driveitem?view=graph-rest-1.0) objects.

| Graph object | Meaning in SharePoint |
|---|---|
| site | SharePoint site collection or site |
| drive | document library |
| drive item | file or folder in the library |

```mermaid
flowchart TD
    T[Teams team] --> S[SharePoint team site]
    S --> D[Default document library]
    D --> F1[Folder]
    D --> F2[File]
    D --> F3[Subfolder]
```

### Resolving the site

The site can be addressed in several forms through the [site resource model](https://learn.microsoft.com/graph/api/resources/site?view=graph-rest-1.0) and the [get site API](https://learn.microsoft.com/graph/api/site-get?view=graph-rest-1.0):

| Form | Example |
|---|---|
| site ID | `contoso.sharepoint.com,siteCollectionId,siteId` |
| hostname plus server-relative path | `contoso.sharepoint.com` and `/teams/PlatformTeam` |
| group root site | the Microsoft 365 group root site for the team |

In the Python SDK, a team site path can be resolved from the SharePoint hostname and the server-relative path.

```python
site = await (
    client.sites
    .by_site_id("contoso.sharepoint.com")
    .get_by_path_with_path("/teams/PlatformTeam")
    .get()
)
```

After the site is resolved, the default document library can be accessed through [`site.drive`](https://learn.microsoft.com/graph/api/resources/site?view=graph-rest-1.0).

```python
drive = await client.sites.by_site_id(site.id).drive.get()
```

### Listing and downloading files

The default document library drive can then be used for [file and folder operations](https://learn.microsoft.com/graph/api/driveitem-list-children?view=graph-rest-1.0). The root folder is addressed by the synthetic item ID `root`.

```python
children = await (
    client.drives
    .by_drive_id(drive.id)
    .items
    .by_drive_item_id("root")
    .children
    .get()
)

for item in children.value:
    print(item.name, item.id)
```

Downloading file content uses the [file item's content endpoint](https://learn.microsoft.com/graph/api/driveitem-get-content?view=graph-rest-1.0) and the file item's ID.

```python
content = await (
    client.drives
    .by_drive_id(drive.id)
    .items
    .by_drive_item_id("<file-item-id>")
    .content
    .get()
)

with open("downloaded-file.bin", "wb") as handle:
    handle.write(content)
```

The overall access path is:

```mermaid
flowchart LR
    A[Hostname + team site path] --> B[Graph site]
    B --> C[site.drive]
    C --> D[root drive item]
    D --> E[children]
    E --> F[file item]
    F --> G[file content]
```

### Permission mapping for SharePoint file access

The required permissions depend on both the access model and the operation.

| Operation | Delegated scope example | Application permission example |
|---|---|---|
| resolve a site by path | `Sites.Read.All` | `Sites.Read.All` |
| list drive items | `Files.Read` or `Files.Read.All` | `Files.Read.All` |
| download file content | `Files.Read` or `Files.Read.All` | `Files.Read.All` |

In delegated access, the user must also have access to the site and files in SharePoint. In app-only access, the application permission grant controls the Graph authorization boundary.

## Flow selection summary

These patterns map directly to the common Graph access choices.

| Scenario | Graph access model | Python credential class |
|---|---|---|
| terminal tool acting as the signed-in employee | delegated | `DeviceCodeCredential` |
| web app calling Graph for the signed-in user | delegated | authorization code flow credential path |
| daemon reading tenant data on a schedule | app-only | `ClientSecretCredential` |
| service reading files from a SharePoint team site without user interaction | app-only | `ClientSecretCredential` |

The core distinction is stable across workloads: delegated access carries a user into Graph authorization, while app-only access does not. SharePoint team-share files fit the same model because Teams file storage is exposed through SharePoint sites, drives, and drive items in Microsoft Graph.
