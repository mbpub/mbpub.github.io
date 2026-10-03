<!-- tags: azure, graphapi, entraid, python, sharepoint -->
# Microsoft Graph API with the Python SDK

Microsoft Graph is the unified API surface for [Microsoft 365 and Entra ID data](https://learn.microsoft.com/graph/overview) such as users, groups, mail, calendars, Teams, OneDrive, and SharePoint. In Python, the current SDK combines [`azure-identity`](https://learn.microsoft.com/python/api/overview/azure/identity-readme?view=azure-python) credentials with [`msgraph-sdk`](https://learn.microsoft.com/graph/sdks/sdks-overview) request builders and an async `GraphServiceClient`.

For raw request inspection and endpoint exploration, [Microsoft Graph Explorer](https://developer.microsoft.com/graph/graph-explorer) provides an interactive Graph client in the browser. Its reference material is in [Use Graph Explorer to try Microsoft Graph APIs](https://learn.microsoft.com/graph/graph-explorer/graph-explorer-overview).

The Python SDK source repositories are [`msgraph-sdk-python`](https://github.com/microsoftgraph/msgraph-sdk-python) and [`msgraph-sdk-python-core`](https://github.com/microsoftgraph/msgraph-sdk-python-core).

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

The workload map describes the Graph resource families. The Python SDK layer used to reach those resources is smaller and is organized around credentials, the Graph client, generated request builders, and generated model types.

### Main Python SDK classes and relationships

The examples in this page use concrete Azure Identity credentials that supply tokens to `GraphServiceClient`. `GraphServiceClient` is the main client class that application code instantiates, but most of the fluent surface used after that point is generated from the Graph description.

The SDK also has an important sync-versus-async split. The Graph client used in this page is async-first, so Graph calls are awaited and the matching Azure Identity credentials come from `azure.identity.aio`. When code uses synchronous REST calls such as `requests`, the matching credential import comes from `azure.identity` instead.

The practical shape of the SDK is:

| SDK part | Role in the call path | Typical examples |
|---|---|---|
| Azure Identity credential classes | obtain and refresh tokens | `DeviceCodeCredential`, `ClientSecretCredential`, `AuthorizationCodeCredential` |
| `GraphServiceClient` | root client entry point created by application code | `client = GraphServiceClient(...)` |
| generated request builders | expose Graph resource paths through the fluent API | `client.me`, `client.users`, `client.sites`, `.by_site_id(...)`, `.drive` |
| generated operation methods | execute HTTP operations on the current builder | `.get()`, `.post()`, `.patch()`, `.delete()` |
| generated request configuration and query parameter classes | carry headers, query parameters, and request options | per-operation `...RequestConfiguration` and `...QueryParameters` types |
| generated models and response types | represent request bodies and parsed responses | `User`, `Site`, `Drive`, `DriveItem`, collection response types |

In code, the call chain usually starts at `GraphServiceClient`, moves through generated builders such as `client.sites.by_site_id(site_id).drive`, and ends at an operation method such as `.get()`. The returned JSON payload is then mapped into generated model or response classes.

```mermaid
flowchart LR
    subgraph Auth[Authentication layer]
        T[TokenCredential interface]
        D[DeviceCodeCredential]
        C[ClientSecretCredential]
        A[AuthorizationCodeCredential]
        D --> T
        C --> T
        A --> T
    end

    subgraph Client[Graph SDK layer]
        G[GraphServiceClient<br/>root client entry point]
        R[Generated request builders<br/>client.me / client.users / client.sites]
        O[Generated operation methods<br/>get post patch delete]
        Q[Generated request configuration<br/>and query parameter classes]
        M[Generated models and response types]
    end

    subgraph Api[Graph service]
        X[Microsoft Graph REST endpoints]
    end

    T -->|supplies access tokens| G
    G -->|starts fluent path| R
    R -->|path selection such as by_site_id and drive| R
    R -->|invokes| O
    O -->|optional headers query params options| Q
    O -->|serializes bodies and parses responses with| M
    O -->|sends HTTP request to| X
    X -->|returns payloads mapped into| M
```

#### Kiota-generated client shape

The current Python SDK is largely generated rather than hand-written. Microsoft Graph uses [Kiota](https://learn.microsoft.com/openapi/kiota/overview) to generate request builders, operation methods, and model classes from the Graph description. That generation model explains several SDK patterns that appear throughout this page:

| Pattern | Why it exists |
|---|---|
| long builder names such as `UsersRequestBuilder` | generated types mirror Graph path structure |
| `to_get_request_information()` | a builder can emit a reusable `RequestInformation` object before sending |
| `with_url(...)` | the builder can continue from a raw service-provided URL such as `@odata.nextLink` |
| per-operation request configuration types | query parameters and headers are generated from the operation description |

```python
request_info = client.users.to_get_request_information()
print(request_info.http_method)

page = await client.users.get()
if page and page.odata_next_link:
    next_page = await client.users.with_url(page.odata_next_link).get()
```

In that pattern, the same builder can either construct a request object or execute the request directly. The raw REST path still exists underneath the fluent surface, which is why features such as pagination, delta tracking, and batch requests often connect back to `RequestInformation` or `with_url(...)`.

#### API versions and the beta SDK

Microsoft Graph has two API versions: [`v1.0`](https://learn.microsoft.com/graph/api/overview?view=graph-rest-1.0) for generally available APIs and [`beta`](https://learn.microsoft.com/graph/api/overview?view=graph-rest-beta) for preview APIs that can change. The main `msgraph-sdk` package targets the v1.0 metadata. For preview-only APIs, Microsoft publishes a separate [`msgraph-beta-sdk`](https://pypi.org/project/msgraph-beta-sdk/) package and the corresponding [`msgraph-beta-sdk-python`](https://github.com/microsoftgraph/msgraph-beta-sdk-python) repository.

```bash
uv add msgraph-beta-sdk azure-identity
```

```python
from azure.identity.aio import DeviceCodeCredential
from msgraph_beta import GraphServiceClient

credential = DeviceCodeCredential(
    tenant_id=TENANT_ID,
    client_id=CLIENT_ID,
)
client = GraphServiceClient(credential, scopes=["User.Read"])
```

The version choice is both an endpoint choice and a client-shape choice. A beta-only property or action might not exist in the v1.0-generated Python package at all, so the beta package is the clearer fit when the code is intentionally targeting preview Graph surface. The beta endpoint is intended for development and evaluation rather than production use.

#### Middleware pipeline and request adapters

The Graph Python client sends requests through a request adapter and an HTTP middleware pipeline. The default pipeline already includes core behaviors such as authentication, redirect handling, retry handling, and telemetry. Custom behavior is added by creating an HTTP client with middleware and then passing that through a `GraphRequestAdapter`. The reference walkthrough for this pattern is in [Customize the Microsoft Graph SDK service client](https://learn.microsoft.com/graph/sdks/customize-client?tabs=Python).

```python
from kiota_authentication_azure.azure_identity_authentication_provider import (
    AzureIdentityAuthenticationProvider,
)
from kiota_http.middleware.middleware import BaseMiddleware
from msgraph import GraphServiceClient
from msgraph.graph_request_adapter import GraphRequestAdapter
from msgraph_core import GraphClientFactory


class PrintUrlMiddleware(BaseMiddleware):
    async def send(self, request, transport):
        print(request.method, request.url)
        return await super().send(request, transport)


auth_provider = AzureIdentityAuthenticationProvider(credential, scopes=SCOPES)
middleware = GraphClientFactory.get_default_middleware(options=None)
middleware.append(PrintUrlMiddleware())
http_client = GraphClientFactory.create_with_custom_middleware(middleware)
adapter = GraphRequestAdapter(auth_provider, http_client)
client = GraphServiceClient(request_adapter=adapter)
```

That structure is where cross-cutting HTTP behavior lives. Authentication is not hard-coded into each generated request builder. The builders construct request information, while the adapter and middleware pipeline handle transport concerns.

#### National clouds and base URLs

Graph is not only the global `https://graph.microsoft.com` endpoint. The SDK core layer also exposes [`NationalClouds`](https://learn.microsoft.com/graph/deployments) and `APIVersion` values so the client can target sovereign environments such as US Government, DoD, or China. The SDK-specific guidance is in [Access national cloud deployments with the Microsoft Graph SDKs](https://learn.microsoft.com/graph/sdks/national-clouds?tabs=Python).

```python
from kiota_authentication_azure.azure_identity_authentication_provider import (
    AzureIdentityAuthenticationProvider,
)
from msgraph import GraphServiceClient
from msgraph.graph_request_adapter import GraphRequestAdapter
from msgraph_core import APIVersion, GraphClientFactory, NationalClouds

SCOPES = ["https://graph.microsoft.us/.default"]

auth_provider = AzureIdentityAuthenticationProvider(credential, scopes=SCOPES)
http_client = GraphClientFactory.create_with_default_middleware(
    api_version=APIVersion.v1,
    host=NationalClouds.US_GOV,
)
adapter = GraphRequestAdapter(auth_provider, http_client)
adapter.base_url = "https://graph.microsoft.us/v1.0"
client = GraphServiceClient(request_adapter=adapter)
```

In that pattern, both the token audience and the Graph service root change together. A global `https://graph.microsoft.com/.default` scope is not interchangeable with `https://graph.microsoft.us/.default`, and access tokens issued for one cloud are not reusable against another cloud.

The same generated request configuration layer also carries Graph query options. In Graph, options such as `$filter`, `$select`, `$top`, and the pagination links returned as `@odata.nextLink` follow the [OData system query option model](https://learn.microsoft.com/odata/concepts/queryoptions-overview), with Graph-specific behavior documented in [Customize Microsoft Graph responses with query parameters](https://learn.microsoft.com/graph/query-parameters).

#### Query parameters, OData options, and pagination

The Python SDK does not build a separate query DSL for Graph filters. OData expressions are still written as Graph filter strings, while the SDK supplies typed request configuration and query parameter objects that place those values into the request URL.

```python
from msgraph.generated.users.users_request_builder import UsersRequestBuilder

query = UsersRequestBuilder.UsersRequestBuilderGetQueryParameters(
    filter="accountEnabled eq true",
    select=["id", "displayName", "mail"],
    top=25,
)

request_config = UsersRequestBuilder.UsersRequestBuilderGetRequestConfiguration(
    query_parameters=query,
)

users = await client.users.get(request_configuration=request_config)
```

In that pattern:

| Graph query option | SDK handling |
|---|---|
| `$filter` | passed as an OData filter string such as `"accountEnabled eq true"` |
| `$select` | passed as a list of property names such as `["id", "displayName"]` |
| `$top` | passed as an integer page-size hint |
| `@odata.nextLink` | exposed on collection responses as `odata_next_link` when another page exists |

`$select` changes the returned payload shape rather than the builder path. Only the selected properties are requested from Graph, so code that reads optional properties from the model needs to account for fields that were not selected.

Pagination is response-driven. A collection call returns the current page in `.value`, and Graph includes `@odata.nextLink` when another page is available. The SDK surfaces that link as `odata_next_link`.

```python
from msgraph.generated.users.users_request_builder import UsersRequestBuilder

query = UsersRequestBuilder.UsersRequestBuilderGetQueryParameters(
    select=["id", "displayName"],
    top=10,
)

request_config = UsersRequestBuilder.UsersRequestBuilderGetRequestConfiguration(
    query_parameters=query,
)

page = await client.users.get(request_configuration=request_config)

while page:
    for user in page.value or []:
        print(user.display_name)

    if not page.odata_next_link:
        break

    page = await client.users.with_url(page.odata_next_link).get()
```

That paging loop follows the server-provided next link directly. When Graph uses a skip token or another continuation token internally, the token stays inside the next-link URL rather than being built manually in application code.

#### Advanced directory queries and special headers

Some Graph directory queries need more than ordinary OData parameters. For advanced query capabilities such as certain `$filter` operators, `$search`, or reliable directory-object counting, Graph requires the `ConsistencyLevel: eventual` header and, for many cases, `$count=true`.

```python
from kiota_abstractions.base_request_configuration import RequestConfiguration
from msgraph.generated.users.users_request_builder import UsersRequestBuilder

query = UsersRequestBuilder.UsersRequestBuilderGetQueryParameters(
    filter="accountEnabled ne true",
    count=True,
    select=["id", "displayName"],
)

request_config = RequestConfiguration(query_parameters=query)
request_config.headers.add("ConsistencyLevel", "eventual")

users = await client.users.get(request_configuration=request_config)
print(users.odata_count)
```

In that pattern, the SDK still carries query parameters through the generated query-parameter class, but the advanced-query requirement is expressed through a request header on the generic `RequestConfiguration`. The Graph rules for this behavior are documented in [Advanced query capabilities on Microsoft Entra ID objects](https://learn.microsoft.com/graph/aad-advanced-queries?tabs=http) and [Use the `$search` query parameter in Microsoft Graph APIs](https://learn.microsoft.com/graph/search-query-parameter).

#### Delta tracking and change tokens

For resources that support Graph delta query, the Python SDK exposes generated `.delta` builders and delta response types. The tracking state is still Graph's delta token rather than an SDK-managed local cache. The application is responsible for persisting the final `odata_delta_link` and for merging returned changes into its own local state.

The response pattern is different from ordinary pagination:

| Response field | Meaning |
|---|---|
| `odata_next_link` | more pages remain in the current delta session |
| `odata_delta_link` | current sync is complete; save this URL and use it for the next tracking round |

The usual flow is:

1. call the delta endpoint without a prior token
2. keep following `odata_next_link` until the response returns `odata_delta_link`
3. save the final `odata_delta_link`
4. later, call that saved URL to get only changes since the previous sync

```python
async def sync_users(delta_link: str | None = None) -> str:
    if delta_link:
        page = await client.users.delta.with_url(delta_link).get()
    else:
        page = await client.users.delta.get()

    latest_delta_link = None

    while page:
        for user in page.value or []:
            print(user.id, user.display_name)

        if page.odata_delta_link:
            latest_delta_link = page.odata_delta_link
            break

        if not page.odata_next_link:
            raise RuntimeError("Delta query returned neither nextLink nor deltaLink")

        page = await client.users.delta.with_url(page.odata_next_link).get()

    if latest_delta_link is None:
        raise RuntimeError("Delta query finished without a deltaLink")

    return latest_delta_link
```

In that pattern, the SDK handles the delta endpoint through generated builders and response models, but it does not store the token between runs. The saved `odata_delta_link` is the tracking checkpoint. Graph encodes the state token and the original query shape into that URL, so later requests should reuse the returned URL directly instead of rebuilding the delta request manually. Graph delta behavior is documented in [Use delta query to track changes in Microsoft Graph data](https://learn.microsoft.com/graph/delta-query-overview).

Delta merge logic is resource-specific. Some resources can return removed objects instead of only active objects, so the local-state merge step has to account for deletes and tombstones in addition to ordinary creates and updates.

For directory-style delta responses, a removed object can appear through `additional_data` with an `@removed` payload instead of as a normal active object shape:

```python
for user in page.value or []:
    removed = user.additional_data.get("@removed") if user.additional_data else None
    if removed:
        print(f"remove local copy of {user.id}: {removed}")
    else:
        print(f"upsert local copy of {user.id}")
```

Delta results can also be eventually consistent. A just-written change might not appear immediately in the next delta page because of replication delays. In that case, the next-link or delta-link URL is retried later rather than replaced with a new query shape.

#### Change notifications versus delta query

Delta query and change notifications solve related but different synchronization problems:

| Pattern | What it provides | Typical follow-up |
|---|---|---|
| delta query | pull-based changed state since the previous checkpoint | merge the returned objects into local state |
| change notifications | push-style alert that something changed | fetch the changed object or start a delta round |

Change notifications are event-driven and subscription-based, while delta query is state-tracking and checkpoint-based. A common pattern is to use notifications as the trigger and delta query as the state-reconciliation step. The service overview is in [Change notifications in Microsoft Graph](https://learn.microsoft.com/graph/change-notifications-overview).

#### HTTP batch requests

The Python SDK also supports Graph HTTP batching through the `/$batch` endpoint. In the current SDK layout, the batch helpers come from `msgraph-core`, while `GraphServiceClient` still provides the `.batch.post(...)` entry point that sends the combined request.

The main helper types are:

| Batch helper | Role |
|---|---|
| `BatchRequestItem` | one request inside the batch |
| `BatchRequestContent` | one concrete batch payload |
| `BatchRequestContentCollection` | a collection that can span multiple concrete batches |
| `BatchResponseContent` | parsed batch response container |

Microsoft Graph JSON batching has a maximum of **20 requests per batch**. In the Python core package, `BatchRequestContent.MAX_REQUESTS` is `20`. When application code uses `BatchRequestContentCollection`, requests beyond that limit are split into additional batches before execution.

The REST and SDK batch behavior is documented in [Combine multiple HTTP requests using JSON batching](https://learn.microsoft.com/graph/json-batching) and [Use the Microsoft Graph SDKs to batch requests](https://learn.microsoft.com/graph/sdks/batch-requests?tabs=Python).

```python
from msgraph.generated.models.user import User
from msgraph_core.requests.batch_request_content import BatchRequestContent
from msgraph_core.requests.batch_request_item import BatchRequestItem

me_request = client.me.to_get_request_information()
users_request = client.users.to_get_request_information()

me_step = BatchRequestItem(request_information=me_request)
users_step = BatchRequestItem(request_information=users_request)

batch = BatchRequestContent({
    me_step.id: me_step,
    users_step.id: users_step,
})

response = await client.batch.post(batch_request_content=batch)

me = response.get_response_by_id(me_step.id, User)
status_codes = response.get_response_status_codes()
```

The request builders still produce ordinary `RequestInformation` objects first. Those request objects are then packed into a batch payload and sent as one HTTP call to Graph. Each subrequest keeps its own response ID and status code inside the batch result, so individual failures are inspected per request rather than only at the outer HTTP response level. When more than 20 requests need to be grouped, `BatchRequestContentCollection` is the helper that splits them into multiple concrete `BatchRequestContent` payloads before posting them.

#### Error handling and HTTP 429 rate limits

The Python SDK raises `APIError` for failed Graph calls. In the generated Graph models, many service-side failures are represented as `ODataError`, which means the exception can carry both the parsed Graph error payload and the HTTP metadata such as status code and response headers.

```python
from kiota_abstractions.api_error import APIError

try:
    me = await client.me.get()
except APIError as e:
    print(f"status={e.response_status_code}")
    print(f"message={e}")
```

For throttling, Microsoft Graph returns **HTTP 429** and usually includes a `Retry-After` header. The current async Graph client uses Kiota's default middleware pipeline, which already includes a retry handler for `429`, `503`, and `504`. If those automatic retries are exhausted, the application still receives an `APIError`, so explicit handling is still needed at the call site.

```python
import asyncio
import random
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime

from kiota_abstractions.api_error import APIError


async def get_users_with_429_handling() -> None:
    for attempt in range(5):
        try:
            users = await client.users.get()
            for user in users.value or []:
                print(user.display_name)
            return
        except APIError as e:
            if e.response_status_code != 429:
                raise

            retry_after = (e.response_headers or {}).get("Retry-After")
            if retry_after and retry_after.isdigit():
                delay_seconds = int(retry_after)
            elif retry_after:
                retry_at = parsedate_to_datetime(retry_after)
                delay_seconds = max(
                    1,
                    int((retry_at - datetime.now(timezone.utc)).total_seconds()),
                )
            else:
                delay_seconds = min(60, (2 ** attempt) + random.uniform(0, 1))

            await asyncio.sleep(delay_seconds)

    raise RuntimeError("Graph request remained throttled after repeated retries")
```

In that pattern, the `Retry-After` value is treated as the server-provided wait time before the next attempt. When that header is absent, the fallback delay uses exponential backoff with a small jitter term. A `429` response means the caller is sending requests faster than the service currently allows. The usual corrections are lower concurrency, fewer repeated polling calls, smaller request bursts, or a longer delay between page-fetch loops. Graph-specific throttling behavior is documented in [Microsoft Graph throttling guidance](https://learn.microsoft.com/graph/throttling) and the broader service error model is described in [Microsoft Graph errors](https://learn.microsoft.com/graph/errors).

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

### Minimal Entra setup checklists

The setup path differs slightly between delegated CLI tools, delegated web apps, and app-only background services.

#### Delegated CLI application

For a terminal application that uses device code flow:

1. create an [app registration](https://learn.microsoft.com/entra/identity-platform/quickstart-register-app)
2. record the **Application (client) ID** and **Directory (tenant) ID**
3. under **API permissions**, add delegated Microsoft Graph permissions such as `User.Read`, `Files.Read`, and `Sites.Read.All`
4. under **Authentication**, enable the public-client flow setting used for desktop or mobile applications
5. grant consent if the selected scopes require it in the tenant
6. use the tenant ID and client ID in the Python script

#### Delegated web application

For a web application that uses authorization code flow:

1. create an [app registration](https://learn.microsoft.com/entra/identity-platform/quickstart-register-app)
2. record the **Application (client) ID** and **Directory (tenant) ID**
3. under **Authentication**, add a **Web** platform redirect URI such as `http://localhost:8000/callback` or the deployed HTTPS callback
4. under **API permissions**, add delegated Microsoft Graph permissions required by the application
5. create a client secret if the web app is acting as a confidential client
6. grant consent if the selected scopes require it in the tenant
7. use the tenant ID, client ID, redirect URI, and client secret if applicable in the application configuration

#### App-only background service

For a daemon or scheduled process that uses client credentials flow:

1. create an [app registration](https://learn.microsoft.com/entra/identity-platform/quickstart-register-app)
2. record the **Application (client) ID** and **Directory (tenant) ID**
3. create a client secret or configure a certificate credential
4. under **API permissions**, add Graph application permissions such as `User.Read.All`, `Files.Read.All`, or `Sites.Read.All`
5. grant [admin consent](https://learn.microsoft.com/entra/identity-platform/v2-admin-consent) for those application permissions
6. use the tenant ID, client ID, and client secret or certificate settings in the application configuration

### Scope model

The scope strings differ between the two models.

| Access model | Scope shape in code | Example |
|---|---|---|
| delegated | explicit delegated scopes | `["User.Read", "Files.Read", "Sites.Read.All"]` |
| app-only | `.default` for the application permissions granted to the app | `["https://graph.microsoft.com/.default"]` |

For delegated access, the app asks for concrete scopes. For app-only access, `.default` means the set of Graph application permissions already granted to the app registration.

### Permission and scope terminology

The same Graph capability is often described through both permission language and scope language, so the terms need to stay separate.

| Term | Meaning | Example |
|---|---|---|
| permission | the access right configured on the app registration for Microsoft Graph | `User.Read`, `Files.Read`, `User.Read.All` |
| delegated permission | a Graph permission used when a signed-in user is present | `User.Read`, `Files.Read`, `Sites.Read.All` |
| application permission | a Graph permission used when the app acts without a signed-in user | `User.Read.All`, `Files.Read.All`, `Sites.Read.All` |
| scope string | the value sent in a delegated token request | `User.Read` |
| `.default` scope | special scope value that means "use the application permissions already granted to this app for this resource" | `https://graph.microsoft.com/.default` |

In the **App registrations -> API permissions** page, values such as `User.Read` are shown as **Microsoft Graph permissions**. They appear under either **Delegated permissions** or **Application permissions** depending on the access model.

In delegated flows, values such as `User.Read` are also the scope strings sent to Entra ID during token acquisition. In app-only flows, the code usually does not send individual application permission names as scopes. It sends `.default`, and Entra ID issues a token containing the already granted Graph application permissions.

The code shape is different even when both calls ultimately target Microsoft Graph:

```python
delegated_scopes = ["User.Read", "Files.Read"]
delegated_client = GraphServiceClient(
    credentials=delegated_credential,
    scopes=delegated_scopes,
)

app_only_scopes = ["https://graph.microsoft.com/.default"]
app_only_client = GraphServiceClient(
    credentials=app_only_credential,
    scopes=app_only_scopes,
)
```

In that example, the delegated client asks for concrete scopes, while the app-only client asks for the Graph resource's `.default` application-permission set.

### Permission selection guide

Permission selection becomes simpler when it starts from the operation being implemented.

| Operation | Delegated permission example | Application permission example |
|---|---|---|
| read the signed-in user profile | `User.Read` | not applicable for `/me` |
| read another user object | `User.ReadBasic.All` or broader delegated directory permission depending on the call | `User.Read.All` |
| resolve a SharePoint site | `Sites.Read.All` | `Sites.Read.All` |
| list files in a drive | `Files.Read` or `Files.Read.All` | `Files.Read.All` |
| download file content | `Files.Read` or `Files.Read.All` | `Files.Read.All` |
| read mailbox data | mail delegated permissions for the selected endpoint | mail application permissions for the selected endpoint |

The smallest useful permission set is determined by both the Graph endpoint and the access model. In delegated access, the user must still have rights over the target object even when the delegated scope is present.

### Permission grants versus resource authorization

Graph permissions and target-resource authorization are related but separate checks. The app registration determines what the application is allowed to ask Graph to do. The target workload still decides whether the specific object can be accessed in that context.

| Layer | Example question |
|---|---|
| app permission grant | does the token contain `Files.Read.All` or `Mail.Send`? |
| workload authorization | can this user or app actually access this SharePoint file, mailbox, or site? |

That distinction matters most in workloads that already have their own authorization model, such as SharePoint, OneDrive, and Exchange. A valid token with a Graph permission can still receive access denied if the underlying site, document library, file, or mailbox is not available to that principal.

```python
from kiota_abstractions.api_error import APIError

try:
    item = await (
        client.drives
        .by_drive_id(DRIVE_ID)
        .items
        .by_drive_item_id(ITEM_ID)
        .get()
    )
    print(item.name)
except APIError as e:
    if e.response_status_code == 403:
        print("Token is valid, but the target workload denied access to this item")
    else:
        raise
```

In that pattern, the Graph client can be authenticated and scoped correctly while the target SharePoint or OneDrive object still rejects access at the workload-authorization layer.

## Python SDK setup

The current Python SDK pattern combines an [Azure Identity credential](https://learn.microsoft.com/python/api/overview/azure/identity-readme?view=azure-python) with [`GraphServiceClient`](https://learn.microsoft.com/graph/sdks/create-client?tabs=Python). The client is async-first, so Graph calls are awaited.

```bash
uv add msgraph-sdk azure-identity
```

```python
from msgraph import GraphServiceClient
```

The main credential classes used in this page are:

| Credential class | Async SDK import path used in this page | Access model |
|---|---|---|
| `DeviceCodeCredential` | `from azure.identity.aio import DeviceCodeCredential` | delegated |
| `ClientSecretCredential` | `from azure.identity.aio import ClientSecretCredential` | app-only |

The examples in this page use async Graph SDK calls. `GraphServiceClient` request methods are awaited, while the credential object supplies tokens to the client. For synchronous REST examples that use `requests`, the corresponding credential import comes from `azure.identity` instead of `azure.identity.aio`.

### Project bootstrap with uv

A minimal Python project can be created with `uv` and then extended with one of the examples in this page.

```bash
mkdir graph-python-sample
cd graph-python-sample
uv init
uv add msgraph-sdk azure-identity
```

For the MSAL example, add the alternate dependencies instead:

```bash
uv add msal requests
```

A small starting layout is:

```text
graph-python-sample/
├─ pyproject.toml
├─ delegated_graph.py
├─ delegated_graph_msal.py
└─ app_only_graph.py
```

The scripts in this page read settings from environment variables so they can run without an additional configuration file.

### Credential handling and secret storage

Credential handling differs by access model.

| Access model | Typical secret material |
|---|---|
| delegated device code | no client secret in the sample flow |
| delegated web app | client secret or certificate for confidential-client setups |
| app-only daemon | client secret or certificate |

For local development, environment variables are enough for first tests. For shared or deployed environments, client secrets belong in a secret store such as a CI secret manager, [Azure Key Vault](https://learn.microsoft.com/azure/key-vault/general/overview), or another managed secret system. The public-client delegated flow used in the CLI example avoids storing a client secret because the sign-in is interactive and the app is not acting as a confidential client.

### Token persistence and reuse

Access tokens can be reused until they expire. The standard implementation pattern is to let the authentication library manage that lifecycle instead of manually handling raw bearer tokens.

| Item | Typical handling |
|---|---|
| access token | short-lived token used for Graph calls |
| refresh token | longer-lived token used by the client library to obtain a new access token |
| token cache | local or server-side storage used by the authentication library |

The practical patterns are:

| Scenario | Typical persistence pattern |
|---|---|
| MSAL public-client app | persist the MSAL token cache if the app needs sign-in reuse across runs |
| MSAL confidential web app | keep tokens in a server-side session or server-side token cache |
| `azure-identity` with Graph SDK | let the credential acquire and refresh tokens as needed for the running process |
| app-only daemon | reacquire the app token when needed or rely on the credential object during process lifetime |

The main rule is:

- reuse the access token while it is valid
- refresh or reacquire it through the library when it expires
- persist the token cache or session state when cross-request or cross-process reuse is required

Persisting only the raw access token is usually not the most complete pattern because it expires quickly and does not by itself represent the full token lifecycle. In delegated flows, long-lived reuse is usually implemented through a token cache managed by MSAL or through server-side session and token handling in the web application.

### Token refresh behavior in the libraries

The best-practice pattern is simple:

- keep the credential object or token cache, not only the raw access token
- let the library get a fresh token when the current one expires
- keep manual token handling to the smallest possible surface

| Library path | Best-practice refresh model |
|---|---|
| `azure-identity` + Graph SDK | keep the credential object alive and let it refresh automatically |
| MSAL | call MSAL again and let its token cache satisfy the request silently when possible |

For `azure-identity` with `GraphServiceClient`, no manual refresh step is usually needed while the process is running. The credential object acquires and refreshes tokens for SDK requests.

Minimal SDK pattern:

```python
import asyncio
import os

from azure.identity.aio import DeviceCodeCredential
from msgraph import GraphServiceClient

TENANT_ID = os.environ["TENANT_ID"]
CLIENT_ID = os.environ["CLIENT_ID"]
SCOPES = ["User.Read"]


async def main() -> None:
    credential = DeviceCodeCredential(
        tenant_id=TENANT_ID,
        client_id=CLIENT_ID,
    )
    client = GraphServiceClient(credentials=credential, scopes=SCOPES)

    # No manual refresh call is needed here. The credential supplies tokens
    # for each request and refreshes them when required.
    me = await client.me.get()
    print(me.display_name)

    another_call = await client.me.get()
    print(another_call.user_principal_name)

    await credential.close()


if __name__ == "__main__":
    asyncio.run(main())
```

For MSAL, a small amount of application logic is usually still present: call MSAL again when a token is needed, try silent acquisition first, and only fall back to interactive sign-in when silent acquisition cannot return a token.

Minimal MSAL pattern:

```python
import os

import msal

TENANT_ID = os.environ["TENANT_ID"]
CLIENT_ID = os.environ["CLIENT_ID"]

AUTHORITY = f"https://login.microsoftonline.com/{TENANT_ID}"
SCOPES = ["User.Read"]


def get_access_token(app: msal.PublicClientApplication) -> str:
    accounts = app.get_accounts()

    if accounts:
        result = app.acquire_token_silent(scopes=SCOPES, account=accounts[0])
        if result and "access_token" in result:
            return result["access_token"]

    flow = app.initiate_device_flow(scopes=SCOPES)
    if "user_code" not in flow:
        raise RuntimeError(f"Device flow initialization failed: {flow}")

    print(flow["message"])

    result = app.acquire_token_by_device_flow(flow)
    if "access_token" not in result:
        raise RuntimeError(f"Token acquisition failed: {result}")

    return result["access_token"]


def main() -> None:
    app = msal.PublicClientApplication(
        client_id=CLIENT_ID,
        authority=AUTHORITY,
    )

    access_token = get_access_token(app)
    print(access_token[:20])


if __name__ == "__main__":
    main()
```

In this pattern, `acquire_token_silent` is the first step. When the MSAL cache can satisfy the request, it returns a usable token without prompting the user again. When it cannot, the code falls back to device code flow.

### Persisting the MSAL token cache

When a public-client application needs sign-in reuse across runs, [`msal.SerializableTokenCache`](https://learn.microsoft.com/entra/msal/python/advanced/msal-python-token-cache-serialization) is the usual way to persist the MSAL cache instead of storing only a raw access token.

```python
import atexit
import os
from pathlib import Path

import msal

TENANT_ID = os.environ["TENANT_ID"]
CLIENT_ID = os.environ["CLIENT_ID"]

AUTHORITY = f"https://login.microsoftonline.com/{TENANT_ID}"
SCOPES = ["User.Read"]
CACHE_PATH = Path(".msal-cache.json")


def build_app() -> msal.PublicClientApplication:
    cache = msal.SerializableTokenCache()

    if CACHE_PATH.exists():
        cache.deserialize(CACHE_PATH.read_text())

    def save_cache() -> None:
        if cache.has_state_changed:
            CACHE_PATH.write_text(cache.serialize())

    atexit.register(save_cache)

    return msal.PublicClientApplication(
        client_id=CLIENT_ID,
        authority=AUTHORITY,
        token_cache=cache,
    )
```

With that cache attached to the app instance, later calls to `get_accounts()` and `acquire_token_silent(...)` can reuse the persisted MSAL state on the next run.

### Persisting the azure.identity token cache

`azure.identity` has its own caching model. It caches tokens in memory by default for the life of the credential object, and supported credentials can also persist tokens across runs when configured with [`TokenCachePersistenceOptions`](https://learn.microsoft.com/python/api/azure-identity/azure.identity.tokencachepersistenceoptions?view=azure-python).

For a delegated device-code application, the minimal persistent-cache pattern is:

```python
from azure.identity import (
    DeviceCodeCredential,
    TokenCachePersistenceOptions,
)

cache_options = TokenCachePersistenceOptions(name="graph-python-sample")

credential = DeviceCodeCredential(
    tenant_id=tenant_id,
    client_id=client_id,
    cache_persistence_options=cache_options,
)
```

For `azure.identity` with `GraphServiceClient`, the best-practice pattern is:

- keep using the credential object
- let the credential acquire and refresh tokens for SDK requests
- use `TokenCachePersistenceOptions` when sign-in reuse across runs is required

For delegated user flows that need silent sign-in after restart, the broader `azure.identity` pattern can also include persisting an [authentication record](https://learn.microsoft.com/python/api/azure-identity/azure.identity.authenticationrecord?view=azure-python) together with the token cache.

For app-only client credentials flow, the same best practice applies: keep using the credential object or library call path and let it reacquire a fresh app token when needed instead of persisting raw bearer tokens yourself.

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

from azure.identity.aio import DeviceCodeCredential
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

    await credential.close()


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

### Delegated web application flow

The same delegated authorization model also applies to browser-based web applications. The main difference is the token acquisition flow.

```mermaid
sequenceDiagram
    participant Browser as Browser
    participant WebApp as Python web app
    participant Entra as Entra ID
    participant Graph as Microsoft Graph

    Browser->>WebApp: Open protected route
    WebApp-->>Browser: Redirect to Entra ID
    Browser->>Entra: User signs in
    Entra-->>Browser: Redirect back with authorization code
    Browser->>WebApp: Send callback request
    WebApp->>Entra: Exchange code for delegated token
    Entra-->>WebApp: Delegated token
    WebApp->>Graph: Call Graph as the signed-in user
    Graph-->>WebApp: Data allowed by scopes and user rights
```

For a web application, the usual delegated pattern is the [authorization code flow](https://learn.microsoft.com/entra/identity-platform/v2-oauth2-auth-code-flow). The app registration needs a web redirect URI, and confidential-client web apps usually also need a client secret or certificate. The resulting Graph token is still a delegated token that carries the signed-in user context.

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

The SDK can demonstrate both inspection patterns directly:

```python
member_of = await client.me.member_of.get()
for obj in member_of.value or []:
    print(obj.id, obj.odata_type)

permissions = await (
    client.drives
    .by_drive_id(DRIVE_ID)
    .items
    .by_drive_item_id(ITEM_ID)
    .permissions
    .get()
)

for permission in permissions.value or []:
    print(permission.id, permission.roles)
```

In that example, `member_of` shows the signed-in user's direct directory memberships, while `permissions` shows permission entries attached to a specific file or folder. Neither call is a universal effective-permission answer for all Graph workloads.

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

### MSAL application classes

MSAL exposes two main client application classes in Python through [`PublicClientApplication`](https://learn.microsoft.com/python/api/msal/msal.application.publicclientapplication?view=msal-py-latest) and [`ConfidentialClientApplication`](https://learn.microsoft.com/python/api/msal/msal.application.confidentialclientapplication?view=msal-py-latest).

| MSAL class | Typical flow types | Typical application type |
|---|---|---|
| `PublicClientApplication` | device code, interactive user sign-in | CLI tools, desktop apps, other public clients |
| `ConfidentialClientApplication` | authorization code, client credentials, on-behalf-of | web apps, APIs, daemons, background services |

The distinction is whether the application can safely hold a credential such as a client secret or certificate. Public clients do not keep a confidential credential. Confidential clients do.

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

### MSAL PublicClientApplication device code flow

This example uses `PublicClientApplication` with [device code flow](https://learn.microsoft.com/entra/identity-platform/v2-oauth2-device-code) for a terminal application. The user signs in through the browser, Entra ID returns a delegated access token, and the Python script uses that token to call Graph as the signed-in user through direct REST requests.

In the device-flow response, `flow["verification_uri"]` is the browser URL the user opens to complete sign-in. The same response also includes the short code the user enters there, usually in `flow["user_code"]`. MSAL also prepares `flow["message"]`, which combines those values into a ready-to-print instruction string.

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

    # The flow dictionary contains the verification URL in flow["verification_uri"],
    # the short user-entered code in flow["user_code"], and a ready-to-print
    # combined instruction string in flow["message"].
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

### MSAL ConfidentialClientApplication authorization code flow

`ConfidentialClientApplication` is commonly used by backend web applications that receive an authorization code on a callback endpoint and exchange it for a delegated token.

In this flow, the callback is the web application's redirect URI endpoint such as `/callback`. After the user signs in at Entra ID, the browser is redirected back to that application endpoint with an authorization code. The backend code on that callback route then exchanges the code for tokens. MSAL returns that token response as a Python dictionary, and the delegated Graph access token is read from `result["access_token"]`.

The method flow in the example is:

```mermaid
flowchart TD
    A[1. GET /login -> login_route] --> B[2. login_redirect_example]
    B --> C[3. build_sign_in_url]
    C --> D[Browser redirect to Entra ID]
    D --> E[Entra ID sign-in]
    E --> F[4. Redirect to GET /callback -> callback_route]
    F --> G[5. callback_example]
    G --> H[6. exchange_code_for_token]
    H --> I[Delegated access token]
    I --> J[7. call_graph_me]
    J --> K[Graph /me response]
```

```bash
uv add msal requests
```

```python
import os

import msal
import requests

TENANT_ID = os.environ["TENANT_ID"]
CLIENT_ID = os.environ["CLIENT_ID"]
CLIENT_SECRET = os.environ["CLIENT_SECRET"]
REDIRECT_URI = os.environ["REDIRECT_URI"]                   # http://localhost:8000/callback

AUTHORITY = f"https://login.microsoftonline.com/{TENANT_ID}"
SCOPES = ["User.Read", "Files.Read", "Sites.Read.All"]


def build_msal_app() -> msal.ConfidentialClientApplication:
    return msal.ConfidentialClientApplication(
        client_id=CLIENT_ID,
        authority=AUTHORITY,
        client_credential=CLIENT_SECRET,
    )


# 1. Route entry point example for GET /login.
def login_route() -> str:
    return login_redirect_example()


# 2. Login helper example: send the browser to the Entra ID sign-in URL.
def login_redirect_example() -> str:
    # The state value is bound to the browser session and validated on callback.
    state = "replace-with-request-bound-state"
    return build_sign_in_url(state)


# 3. Build the browser redirect URL that sends the user to Entra ID sign-in.
def build_sign_in_url(state: str) -> str:
    app = build_msal_app()
    return app.get_authorization_request_url(
        scopes=SCOPES,
        state=state,
        redirect_uri=REDIRECT_URI,
    )


# 4. Route entry point example for GET /callback?code=...
def callback_route(query_params: dict[str, str]) -> str:
    auth_code = query_params["code"]
    return callback_example(auth_code)


# 5. Callback helper example: receive the auth code on the REDIRECT_URI endpoint
#    and get the delegated token.
def callback_example(auth_code: str) -> str:
    token_result = exchange_code_for_token(auth_code)
    # MSAL returns the delegated Graph token in token_result["access_token"].
    access_token = token_result["access_token"]
    me = call_graph_me(access_token)
    return f"Signed in as: {me['displayName']} <{me.get('userPrincipalName', '')}>"


# 6. After Entra ID redirects the browser to the REDIRECT_URI callback with `code`,
#    the backend callback handler exchanges that code for tokens and receives
#    a result dictionary containing token_result["access_token"].
def exchange_code_for_token(auth_code: str) -> dict:
    app = build_msal_app()
    result = app.acquire_token_by_authorization_code(
        code=auth_code,
        scopes=SCOPES,
        redirect_uri=REDIRECT_URI,
    )
    if "access_token" not in result:
        raise RuntimeError(f"Token acquisition failed: {result}")
    return result


# 7. Use the delegated access token returned by MSAL to call Microsoft Graph.
def call_graph_me(access_token: str) -> dict:
    response = requests.get(
        "https://graph.microsoft.com/v1.0/me",
        headers={"Authorization": f"Bearer {access_token}"},
        timeout=30,
    )
    response.raise_for_status()
    return response.json()
```

In a web framework, the entry points are the route handlers:

- `login_route()` handles the login-start endpoint such as `GET /login`
- `callback_route()` handles the redirect URI endpoint such as `GET /callback?code=...`

Those route handlers call the helper methods in sequence:

- `login_route()` -> `login_redirect_example()` -> `build_sign_in_url()`
- `callback_route()` -> `callback_example()` -> `exchange_code_for_token()` -> `call_graph_me()`

The browser is redirected to Entra ID from the login route. After sign-in, Entra ID redirects the browser back to the redirect URI route with the authorization code in the query string. The callback route then exchanges that code for the delegated token.

### MSAL ConfidentialClientApplication client credentials flow

The same `ConfidentialClientApplication` class is also used for app-only access through the client credentials flow.

```bash
uv add msal requests
```

```python
import os

import msal
import requests

TENANT_ID = os.environ["TENANT_ID"]
CLIENT_ID = os.environ["CLIENT_ID"]
CLIENT_SECRET = os.environ["CLIENT_SECRET"]
TARGET_USER_UPN = os.environ["TARGET_USER_UPN"]             # user@contoso.com

AUTHORITY = f"https://login.microsoftonline.com/{TENANT_ID}"
SCOPES = ["https://graph.microsoft.com/.default"]


def main() -> None:
    app = msal.ConfidentialClientApplication(
        client_id=CLIENT_ID,
        authority=AUTHORITY,
        client_credential=CLIENT_SECRET,
    )

    result = app.acquire_token_for_client(scopes=SCOPES)
    if "access_token" not in result:
        raise RuntimeError(f"Token acquisition failed: {result}")

    token = result["access_token"]

    response = requests.get(
        f"https://graph.microsoft.com/v1.0/users/{TARGET_USER_UPN}",
        headers={"Authorization": f"Bearer {token}"},
        timeout=30,
    )
    response.raise_for_status()
    user = response.json()
    print(f"Target user: {user['displayName']} <{user.get('userPrincipalName', '')}>")


if __name__ == "__main__":
    main()
```

This client-credentials pattern is app-only. It does not produce a delegated user token, and it does not support `/me`. The token returned by `acquire_token_for_client` is the application token later sent to Graph.

### Recommended SDK equivalent of the same delegated flow

The equivalent fully SDK-based pattern in Python uses `azure-identity` together with `GraphServiceClient`. The recommended delegated SDK path differs slightly between public-client and confidential-client applications.

| Client type | Typical delegated SDK path |
|---|---|
| public client | `DeviceCodeCredential` or another public-client credential from `azure-identity` |
| confidential client | [`AuthorizationCodeCredential`](https://learn.microsoft.com/python/api/azure-identity/azure.identity.aio.authorizationcodecredential?view=azure-python) with a client secret or certificate-backed confidential setup |

#### Recommended SDK public-client equivalent

```bash
uv add msgraph-sdk azure-identity
```

```python
import asyncio
import os

from azure.identity.aio import DeviceCodeCredential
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

    await credential.close()


if __name__ == "__main__":
    asyncio.run(main())
```

#### Recommended SDK confidential-client equivalent

For a backend web application, the delegated SDK equivalent uses the authorization code received on the redirect URI callback together with `AuthorizationCodeCredential`.

```bash
uv add msgraph-sdk azure-identity
```

```python
import asyncio
import os

from azure.identity.aio import AuthorizationCodeCredential
from msgraph import GraphServiceClient

TENANT_ID = os.environ["TENANT_ID"]
CLIENT_ID = os.environ["CLIENT_ID"]
CLIENT_SECRET = os.environ["CLIENT_SECRET"]
REDIRECT_URI = os.environ["REDIRECT_URI"]                   # http://localhost:8000/callback

SCOPES = ["User.Read", "Files.Read", "Sites.Read.All"]


async def callback_route(query_params: dict[str, str]) -> str:
    auth_code = query_params["code"]

    credential = AuthorizationCodeCredential(
        tenant_id=TENANT_ID,
        client_id=CLIENT_ID,
        authorization_code=auth_code,
        redirect_uri=REDIRECT_URI,
        client_secret=CLIENT_SECRET,
    )
    client = GraphServiceClient(credentials=credential, scopes=SCOPES)

    me = await client.me.get()
    await credential.close()
    return f"Signed in as: {me.display_name} <{me.user_principal_name}>"


if __name__ == "__main__":
    raise RuntimeError("This example is intended to run inside a web callback route.")
```

The delegated authorization model is identical in the MSAL and SDK variants:

- the token still represents the app and the signed-in user
- Graph still evaluates delegated scopes and the user's rights
- the difference is only the client layer used after token acquisition

The practical choice is:

| Goal | Typical Python choice |
|---|---|
| direct control over token acquisition and raw REST calls | `msal` + `requests` |
| recommended Graph SDK public-client path | `azure-identity` + `msgraph-sdk` with `DeviceCodeCredential` |
| recommended Graph SDK confidential-client path | `azure-identity` + `msgraph-sdk` with `AuthorizationCodeCredential` |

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

    # The async credential keeps network resources open until closed.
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

### Finding the SharePoint hostname and team-site path

The hostname and team-site path usually come from an existing SharePoint or Teams URL.

| Example URL | Hostname | Team-site path |
|---|---|---|
| `https://contoso.sharepoint.com/sites/ArchitectureTeam/Shared%20Documents/Forms/AllItems.aspx` | `contoso.sharepoint.com` | `/sites/ArchitectureTeam` |
| `https://contoso.sharepoint.com/teams/PlatformTeam/Shared%20Documents/Forms/AllItems.aspx` | `contoso.sharepoint.com` | `/teams/PlatformTeam` |

The rule is:

- take the URL host as `SHAREPOINT_HOSTNAME`
- keep the site portion that starts with `/sites/...` or `/teams/...`
- remove the document library and file browser suffix such as `/Shared%20Documents/...`

That extracted site path is the value used in Graph site resolution.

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

## Sending email with attachments

This section covers the Graph objects, endpoints, and Python call pattern used to send an Outlook message that includes an attachment.

### Message and attachment model

Mail sending in Graph is centered on the [`message`](https://learn.microsoft.com/graph/api/resources/message?view=graph-rest-1.0) resource and the [`sendMail`](https://learn.microsoft.com/graph/api/user-sendmail?view=graph-rest-1.0) action. File content is carried as a [`fileAttachment`](https://learn.microsoft.com/graph/api/resources/fileattachment?view=graph-rest-1.0) when the attachment is included directly in the JSON request body.

| Graph object | Meaning in mail sending |
|---|---|
| message | subject, body, recipients, and attachments |
| recipient | `toRecipients`, `ccRecipients`, or `bccRecipients` entry |
| fileAttachment | attached file content sent inline as base64 |
| sendMail action | operation that submits the message to Exchange Online |

```mermaid
flowchart LR
    A[Sender mailbox] --> B[Graph message]
    B --> C[Recipients]
    B --> D[Message body]
    B --> E[fileAttachment]
    B --> F[sendMail action]
    F --> G[Exchange Online delivery pipeline]
```

### Endpoint shape by access model

The endpoint depends on whether the token represents a signed-in user or only the application.

| Access model | Typical endpoint | Meaning |
|---|---|---|
| delegated | `POST /me/sendMail` | send from the signed-in user's mailbox |
| delegated for another mailbox | `POST /users/{user-id-or-upn}/sendMail` | send from another mailbox when the delegated permission and mailbox rights allow it |
| app-only | `POST /users/{user-id-or-upn}/sendMail` | send from the selected mailbox in application context |

`/me/sendMail` is only valid when a signed-in user exists in the token. App-only flows use a concrete user mailbox path such as `/users/alex@contoso.com/sendMail`.

### Small file attachment example in Python

For small attachments, the message and the file attachment can be sent in one JSON request. The attachment bytes are base64-encoded into `contentBytes`.

```bash
uv add azure-identity requests
```

```python
import base64
import mimetypes
import os
from pathlib import Path

import requests
from azure.identity import DeviceCodeCredential

TENANT_ID = os.environ["TENANT_ID"]
CLIENT_ID = os.environ["CLIENT_ID"]
RECIPIENT = os.environ["RECIPIENT"]                        # user@contoso.com
ATTACHMENT_PATH = Path(os.environ["ATTACHMENT_PATH"])      # ./report.txt

SCOPES = ["Mail.Send"]


def main() -> None:
    credential = DeviceCodeCredential(
        tenant_id=TENANT_ID,
        client_id=CLIENT_ID,
    )
    token = credential.get_token(*SCOPES).token

    content_type, _ = mimetypes.guess_type(ATTACHMENT_PATH.name)
    if content_type is None:
        content_type = "application/octet-stream"

    attachment_bytes = ATTACHMENT_PATH.read_bytes()

    payload = {
        "message": {
            "subject": "Graph API attachment example",
            "body": {
                "contentType": "Text",
                "content": "This message was sent through Microsoft Graph.",
            },
            "toRecipients": [
                {
                    "emailAddress": {
                        "address": RECIPIENT,
                    }
                }
            ],
            "attachments": [
                {
                    "@odata.type": "#microsoft.graph.fileAttachment",
                    "name": ATTACHMENT_PATH.name,
                    "contentType": content_type,
                    "contentBytes": base64.b64encode(attachment_bytes).decode("ascii"),
                }
            ],
        },
        "saveToSentItems": True,
    }

    response = requests.post(
        "https://graph.microsoft.com/v1.0/me/sendMail",
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
        },
        json=payload,
        timeout=30,
    )
    response.raise_for_status()
    print("Mail submitted.")


if __name__ == "__main__":
    main()
```

The same message body shape is used with app-only access. The endpoint changes from `/me/sendMail` to `/users/{user-id-or-upn}/sendMail`, and the token is obtained through the app-only client credentials flow with `Mail.Send` application permission.

### Large attachment flow

Large attachments use a different Graph pattern. Instead of sending the full file inline in one `sendMail` request, the application creates a draft message, creates an [attachment upload session](https://learn.microsoft.com/graph/outlook-large-attachments?view=graph-rest-1.0), uploads the file in chunks, and then sends the draft.

```mermaid
sequenceDiagram
    participant App as Python application
    participant Graph as Microsoft Graph
    participant Mailbox as Exchange Online mailbox

    App->>Graph: POST /me/messages
    Graph-->>App: Draft message ID
    App->>Graph: POST /me/messages/{id}/attachments/createUploadSession
    Graph-->>App: Upload URL
    App->>Graph: PUT file chunks to upload URL
    Graph-->>App: Attachment upload complete
    App->>Graph: POST /me/messages/{id}/send
    Graph-->>Mailbox: Submit message for delivery
```

The Graph objects involved in that flow are:

| Step | Graph resource or action |
|---|---|
| create the draft | `POST /me/messages` or `POST /users/{id}/messages` |
| open upload session | `attachment/createUploadSession` on the draft message |
| upload content | `PUT` requests to the returned upload URL |
| send the prepared draft | `POST /me/messages/{id}/send` or `POST /users/{id}/messages/{id}/send` |

The same flow can be expressed through the SDK as a draft-message call, an attachment upload session, and a final send:

```python
from pathlib import Path

from msgraph.generated.models.attachment_item import AttachmentItem
from msgraph.generated.models.attachment_type import AttachmentType
from msgraph.generated.models.message import Message
from msgraph_core.tasks.large_file_upload import LargeFileUploadTask
from msgraph.generated.users.item.messages.item.attachments.create_upload_session.create_upload_session_post_request_body import (
    CreateUploadSessionPostRequestBody,
)

ATTACHMENT_PATH = Path("large-attachment.zip")

draft_message = Message(
    subject="Quarterly package",
)

draft = await client.me.messages.post(draft_message)

upload_body = CreateUploadSessionPostRequestBody()
upload_body.attachment_item = AttachmentItem(
    attachment_type=AttachmentType.File,
    name=ATTACHMENT_PATH.name,
    size=ATTACHMENT_PATH.stat().st_size,
)

upload_session = await (
    client.me
    .messages
    .by_message_id(draft.id)
    .attachments
    .create_upload_session
    .post(upload_body)
)

with ATTACHMENT_PATH.open("rb") as file_stream:
    task = LargeFileUploadTask(
        upload_session=upload_session,
        request_adapter=client.request_adapter,
        stream=file_stream,
    )
    await task.upload()

await client.me.messages.by_message_id(draft.id).send.post()
```

That example focuses on the upload-session sequence itself. The message body, recipients, and HTML or text body content are still part of the normal draft `Message` object created at the first step.

### Permission mapping for mail sending

The permission shape changes with the sender context.

| Operation | Delegated permission example | Application permission example |
|---|---|---|
| send from the signed-in user's mailbox | `Mail.Send` | not applicable to `/me` |
| send from another mailbox in delegated access | `Mail.Send.Shared` plus the mailbox rights required by Exchange | not applicable |
| send from a specific mailbox in app-only access | not applicable | `Mail.Send` |

## OneDrive file and folder access

This section covers the Graph objects and Python call pattern used to list folders and files in OneDrive and to download a selected file.

### Drive and drive item model

In Graph, a OneDrive account is exposed as a [`drive`](https://learn.microsoft.com/graph/api/resources/drive?view=graph-rest-1.0). Files and folders inside that drive are represented as [`driveItem`](https://learn.microsoft.com/graph/api/resources/driveitem?view=graph-rest-1.0) objects.

| Graph object | Meaning in OneDrive |
|---|---|
| drive | a user's OneDrive container |
| drive item with `folder` facet | folder in OneDrive |
| drive item with `file` facet | file in OneDrive |
| `root` drive item | top-level folder of the drive |

```mermaid
flowchart TD
    A[User OneDrive] --> B[Drive]
    B --> C[root drive item]
    C --> D[Folder]
    C --> E[File]
    D --> F[Child folder]
    D --> G[Child file]
```

### Endpoint shape by access model

The resource path depends on which drive is being accessed.

| Access target | Typical endpoint shape | Meaning |
|---|---|---|
| signed-in user's OneDrive root | `GET /me/drive/root/children` | list top-level items in the signed-in user's drive |
| signed-in user's OneDrive item by path | `GET /me/drive/root:/Documents/report.txt:/content` | download a file by path |
| specific user's OneDrive | `GET /users/{user-id-or-upn}/drive/...` | access another user's drive when permissions allow it |

The `/me/drive/...` path is only valid for delegated access with a signed-in user. App-only access uses a concrete user path such as `/users/alex@contoso.com/drive/root/children`.

### Path-based drive access

Drive item IDs are stable identifiers for follow-up operations, while path-based access is often the simpler first lookup shape when the application already knows the folder or file path. Graph path syntax such as `root:/Documents/report.txt:/content` is still available from the SDK by continuing with a raw URL through `with_url(...)`.

```python
content = await (
    client.drives
    .by_drive_id(DRIVE_ID)
    .root
    .content
    .with_url(
        f"https://graph.microsoft.com/v1.0/drives/{DRIVE_ID}"
        "/root:/Documents/report.txt:/content"
    )
    .get()
)

with open("report.txt", "wb") as handle:
    handle.write(content)
```

In that pattern, the SDK builder still executes the request, but the raw path-based URL is supplied directly. That is useful for Graph path syntaxes that are more naturally expressed as URLs than as nested generated builder segments.

### Listing folders and files in Python

The Graph SDK can list the root folder or any child folder through the drive and drive item builders using the [list children operation](https://learn.microsoft.com/graph/api/driveitem-list-children?view=graph-rest-1.0). A folder is identified by the presence of the `folder` facet, while a file is identified by the `file` facet.

```bash
uv add msgraph-sdk azure-identity
```

```python
import asyncio
import os

from azure.identity.aio import DeviceCodeCredential
from msgraph import GraphServiceClient

TENANT_ID = os.environ["TENANT_ID"]
CLIENT_ID = os.environ["CLIENT_ID"]
SCOPES = ["Files.Read"]


async def main() -> None:
    credential = DeviceCodeCredential(
        tenant_id=TENANT_ID,
        client_id=CLIENT_ID,
    )
    client = GraphServiceClient(credentials=credential, scopes=SCOPES)

    children = await client.me.drive.root.children.get()

    print("Root items:")
    for item in children.value:
        if item.folder:
            kind = "folder"
        elif item.file:
            kind = "file"
        else:
            kind = "item"
        print(f"- {kind}: {item.name} ({item.id})")

    await credential.close()


if __name__ == "__main__":
    asyncio.run(main())
```

The same pattern can be applied to a subfolder by switching from `root.children` to a concrete folder item ID:

```python
children = await (
    client.me
    .drive
    .items
    .by_drive_item_id("<folder-item-id>")
    .children
    .get()
)
```

### Downloading a file

File content is returned from the [`driveItem content endpoint`](https://learn.microsoft.com/graph/api/driveitem-get-content?view=graph-rest-1.0). The SDK path uses the file item's ID and the `.content.get()` operation.

```python
import asyncio
import os
from pathlib import Path

from azure.identity.aio import DeviceCodeCredential
from msgraph import GraphServiceClient

TENANT_ID = os.environ["TENANT_ID"]
CLIENT_ID = os.environ["CLIENT_ID"]
FILE_ITEM_ID = os.environ["FILE_ITEM_ID"]                  # item id returned by the listing call
OUTPUT_PATH = Path(os.environ["OUTPUT_PATH"])              # ./downloaded.bin

SCOPES = ["Files.Read"]


async def main() -> None:
    credential = DeviceCodeCredential(
        tenant_id=TENANT_ID,
        client_id=CLIENT_ID,
    )
    client = GraphServiceClient(credentials=credential, scopes=SCOPES)

    content = await (
        client.me
        .drive
        .items
        .by_drive_item_id(FILE_ITEM_ID)
        .content
        .get()
    )

    OUTPUT_PATH.write_bytes(content)
    print(f"Downloaded to {OUTPUT_PATH}")

    await credential.close()


if __name__ == "__main__":
    asyncio.run(main())
```

The overall access path is:

```mermaid
flowchart LR
    A[Signed-in user] --> B["/me/drive"]
    B --> C[root or folder drive item]
    C --> D[children]
    D --> E[file drive item]
    E --> F[content]
```

### Large file uploads and upload sessions

For larger files, Graph uses an upload-session pattern instead of a single request body. The application first creates an upload session and then uploads the file in ranges. The Python core package includes `LargeFileUploadTask` to manage those chunked PUT requests. The same pattern applies to OneDrive and to SharePoint document libraries because both are exposed through drives and drive items.

```python
from pathlib import Path

from msgraph.generated.drives.item.items.item.create_upload_session.create_upload_session_post_request_body import (
    CreateUploadSessionPostRequestBody,
)
from msgraph.generated.models.drive_item import DriveItem
from msgraph.generated.models.drive_item_uploadable_properties import (
    DriveItemUploadableProperties,
)
from msgraph_core.tasks.large_file_upload import LargeFileUploadTask

FILE_PATH = Path("large-report.zip")
PARENT_FOLDER_ITEM_ID = "<target-folder-item-id>"

upload_body = CreateUploadSessionPostRequestBody()
upload_body.item = DriveItemUploadableProperties(
    name=FILE_PATH.name,
    file_size=FILE_PATH.stat().st_size,
)

upload_session = await (
    client.me
    .drive
    .items
    .by_drive_item_id(PARENT_FOLDER_ITEM_ID)
    .create_upload_session
    .post(upload_body)
)

with FILE_PATH.open("rb") as file_stream:
    task = LargeFileUploadTask(
        upload_session=upload_session,
        request_adapter=client.request_adapter,
        stream=file_stream,
        parsable_factory=DriveItem,
    )
    result = await task.upload()

uploaded_item = result.item_response
```

That pattern is used when the file should be transferred in resumable chunks rather than in one request. The REST and SDK guidance is in [driveItem createUploadSession](https://learn.microsoft.com/graph/api/driveitem-createuploadsession?view=graph-rest-1.0) and [Upload large files using the Microsoft Graph SDKs](https://learn.microsoft.com/graph/sdks/large-file-upload?tabs=Python).

If an upload is interrupted after the session has already been created, the same task object can continue from the service-reported next byte range:

```python
task = LargeFileUploadTask(
    upload_session=upload_session,
    request_adapter=client.request_adapter,
    stream=file_stream,
    parsable_factory=DriveItem,
)

resumed_result = await task.resume()
```

That resume path uses the `nextExpectedRanges` information returned by the upload session. The upload session remains the checkpoint object for the transfer until it expires or is canceled.

### Permission mapping for OneDrive access

The required permissions depend on whether the code reads only the signed-in user's drive or a different user's drive in application context.

| Operation | Delegated permission example | Application permission example |
|---|---|---|
| list the signed-in user's drive items | `Files.Read` | not applicable to `/me` |
| download a file from the signed-in user's drive | `Files.Read` | not applicable to `/me` |
| read another user's drive in delegated access | `Files.Read.All` or another broader delegated file permission required by the endpoint | not applicable |
| read a user's drive in app-only access | not applicable | `Files.Read.All` |

## Common failure patterns

A first implementation usually fails on tenant configuration, permission shape, or endpoint selection rather than on the Python code itself.

| Symptom | Common cause | Typical correction |
|---|---|---|
| `invalid_grant` or sign-in failure | wrong tenant, expired sign-in, wrong redirect URI, or unsupported flow configuration | verify tenant ID, redirect URI, and the selected OAuth flow |
| consent or permission error | required delegated or application permission missing | add the permission on the app registration and grant consent where required |
| access denied on a file or site in delegated access | the user lacks rights to the SharePoint content | verify the user's actual site, folder, or file access |
| `/me` fails in app-only flow | `/me` requires a signed-in user | use `/users/{id}` or another app-only compatible endpoint |
| app-only token works but returns too little data | wrong application permission set | verify the Graph application permissions granted to the app |
| site lookup fails | wrong SharePoint hostname or site path | derive the hostname and `/sites/...` or `/teams/...` path from the actual SharePoint URL |
| Graph call fails with scope-related error | delegated scopes and app-only `.default` usage mixed incorrectly | use explicit delegated scopes for delegated flow and `.default` for app-only flow |

These failures are usually diagnosed by checking four things in order:

1. token type: delegated or app-only
2. endpoint compatibility with that token type
3. app registration permissions and consent state
4. target-object access rights, especially for SharePoint content

Read-after-write behavior can also be affected by replication timing. A create or update operation can succeed and still not appear immediately in the next list, search, or delta response. That pattern is usually handled with a short retry delay and by reusing the same continuation or delta URL when the workload supports one.

The diagnostic branch in Python is usually a small `APIError` check around the Graph call:

```python
from kiota_abstractions.api_error import APIError

try:
    me = await client.me.get()
    print(me.display_name)
except APIError as e:
    if e.response_status_code == 401:
        print("Authentication or token acquisition issue")
    elif e.response_status_code == 403:
        print("Permission grant or target-resource authorization issue")
    elif e.response_status_code == 404:
        print("Object ID, path, or endpoint shape issue")
    elif e.response_status_code == 429:
        print("Throttling; retry after backoff")
    else:
        raise
```

That branch does not replace the detailed service error payload, but it helps separate authentication, authorization, lookup, and throttling failures before inspecting workload-specific details.

## Flow selection summary

These patterns map directly to the common Graph access choices.

| Scenario | Graph access model | Typical Python auth path |
|---|---|---|
| terminal tool acting as the signed-in employee | delegated | `DeviceCodeCredential` |
| web app calling Graph for the signed-in user | delegated | authorization code flow with backend token exchange |
| daemon reading tenant data on a schedule | app-only | `ClientSecretCredential` |
| service reading files from a SharePoint team site without user interaction | app-only | `ClientSecretCredential` |

The core distinction is stable across workloads: delegated access carries a user into Graph authorization, while app-only access does not. SharePoint team-share files fit the same model because Teams file storage is exposed through SharePoint sites, drives, and drive items in Microsoft Graph.
