<!-- tags: azure, iam -->
# Azure Users, Entra ID, and RBAC with Azure CLI

Azure users, groups, roles, managed identities, and [Azure RBAC](https://learn.microsoft.com/azure/role-based-access-control/overview) with the [Azure CLI](https://learn.microsoft.com/cli/azure/).

## Quick mental model

| Concept | Meaning | Typical rule |
|---|---|---|
| tenant | Microsoft Entra directory boundary | users, groups, app registrations, service principals, and managed identities live here as identity objects |
| subscription | Azure resource and billing boundary | Azure RBAC is commonly assigned here or below it |
| scope | place where Azure RBAC applies | use management group, subscription, resource group, or resource scope as narrowly as possible |
| user | human identity in Entra ID | use for people, not application runtime access |
| group | Entra membership container | assign RBAC to groups when many users need the same access |
| service principal | application identity in the tenant | use for automation or app access when managed identity is not available |
| managed identity | Azure-managed service principal for an Azure resource | use when the workload runs on a supported Azure service |
| Azure RBAC role | permission definition on Azure resources | use to grant control-plane or data-plane permissions at the required scope |

## Authentication vs authorization

Keep these two steps separate:

- **authentication** answers which user, app, or managed identity signed in or got a token
- **authorization** answers what that identity may do at the selected Azure scope

Examples:

- `az login` is authentication into a tenant context
- `az role assignment create` is authorization configuration
- a token from `ClientSecretCredential` is authentication material
- a `Storage Blob Data Contributor` assignment is authorization

That distinction helps when a command succeeds in logging in but still fails with insufficient permissions.

## Tenant objects vs Azure resource permissions

Two different systems are involved in this page:

- **Microsoft Entra ID** stores identity objects such as users, groups, app registrations, service principals, and managed identities
- **Azure RBAC** grants permissions on Azure resource scopes such as subscriptions, resource groups, and resources

Practical rule:

- `az ad user`, `az ad group`, `az ad sp`, `az ad app` work with tenant identity objects
- `az role assignment`, `az role definition` work with Azure resource authorization

That is why creating a user or service principal does not automatically grant access to Azure resources.

## Prereqs

Before doing any identity or RBAC work, sign in with the [Azure CLI](https://learn.microsoft.com/cli/azure/) and select the correct subscription. Running commands in the wrong tenant or subscription context is thereby avoided.

```bash
az login
az account set --subscription "<subscription-id-or-name>"
```

Get current subscription info:

```bash
az account show --output table
```

### Subscription context vs tenant context

Azure CLI commands often use both contexts:

- **tenant context** decides which Entra directory the identity lookup runs against
- **subscription context** decides which Azure resource scope later RBAC commands default to

When the wrong object appears or a role assignment is created in the wrong place, the current tenant and subscription are usually the first checks.

## 1. Get logged-in user ID

One first step is identifying who is currently authenticated. That is useful when checking permissions, troubleshooting access, or using the current object ID in later commands through the [Azure CLI account context](https://learn.microsoft.com/cli/azure/account?view=azure-cli-latest).

### Object ID of signed-in user

This returns the Entra object ID of the currently signed-in user through [`az ad signed-in-user`](https://learn.microsoft.com/cli/azure/ad/signed-in-user?view=azure-cli-latest). That ID is needed for role assignments or identity lookups.

```bash
az ad signed-in-user show --query id -o tsv
```

### Show full signed-in user

This returns the full user object for the signed-in account through [`az ad signed-in-user`](https://learn.microsoft.com/cli/azure/ad/signed-in-user?view=azure-cli-latest). It includes more than just the ID, such as display name, UPN, and other directory properties.

```bash
az ad signed-in-user show
```

### Get signed-in username

This shows the username from the current [Azure account context](https://learn.microsoft.com/cli/azure/account?view=azure-cli-latest). It confirms which account is active in the CLI session.

```bash
az account show --query user.name -o tsv
```

## 2. Get a user ID

User lookups are a [Microsoft Entra ID](https://learn.microsoft.com/entra/fundamentals/whatis) task. A frequent input is a UPN or email address, with the object ID used in later automation.

### By UPN/email

This looks up a user by UPN or email through [`az ad user`](https://learn.microsoft.com/cli/azure/ad/user?view=azure-cli-latest) and returns the object ID. The object ID is used in RBAC assignments.

```bash
az ad user show --id user@contoso.com --query id -o tsv
```

### List users

This lists users in the [tenant](https://learn.microsoft.com/entra/fundamentals/whatis) in a table format. In large tenants, more targeted queries may be needed.

```bash
az ad user list --output table
```

### Create user

This creates a new [Entra user account](https://learn.microsoft.com/entra/fundamentals/how-to-create-delete-users). In many organizations this is restricted to administrators or delegated identity teams.

```bash
az ad user create \
 --display-name "Test User" \
 --password "TempP@ssw0rd123!" \
 --user-principal-name "testuser@contoso.onmicrosoft.com" \
 --force-change-password-next-sign-in true
```

Notes:
- Creating users requires sufficient Entra permissions.
- In many orgs this is blocked unless you’re an admin.

## 3. Create a group

Groups let you assign permissions once and manage membership separately. This separates membership changes from [Azure RBAC](https://learn.microsoft.com/azure/role-based-access-control/overview) assignment changes.

### Create group

This creates a new [Entra group](https://learn.microsoft.com/entra/fundamentals/how-to-manage-groups) with a display name and mail nickname. The group can later be used for membership management and RBAC assignments.

```bash
az ad group create \
 --display-name "app-readers" \
 --mail-nickname "app-readers"
```

### Get group ID

This returns the object ID of the group through [`az ad group`](https://learn.microsoft.com/cli/azure/ad/group?view=azure-cli-latest). That ID is used when adding members or assigning roles.

```bash
az ad group show --group "app-readers" --query id -o tsv
```

### List groups

This lists groups in the tenant through [`az ad group`](https://learn.microsoft.com/cli/azure/ad/group?view=azure-cli-latest). It can be used for inspection or confirming that a group was created successfully.

```bash
az ad group list --output table
```

### Add user to group

This example first resolves the user ID and group ID, then adds the user as a member through [`az ad group member`](https://learn.microsoft.com/cli/azure/ad/group/member?view=azure-cli-latest). This pattern appears in group-based access automation.

```bash
USER_ID=$(az ad user show --id user@contoso.com --query id -o tsv)
GROUP_ID=$(az ad group show --group "app-readers" --query id -o tsv)

az ad group member add --group "$GROUP_ID" --member-id "$USER_ID"
```

### List group members

This lists the members of a group through [`az ad group member`](https://learn.microsoft.com/cli/azure/ad/group/member?view=azure-cli-latest). It is used for validation after adding users or troubleshooting access inherited through group membership.

```bash
az ad group member list --group "$GROUP_ID" --output table
```

## 4. List roles

[Azure RBAC](https://learn.microsoft.com/azure/role-based-access-control/overview) roles define what actions a principal can perform on Azure resources. Before assigning a role, inspect the available built-in definitions.

### Scope model in one view

Azure RBAC is evaluated at a scope:

- management group
- subscription
- resource group
- individual resource

Inheritance flows downward. A role assigned at subscription scope usually applies to child resource groups and resources unless another boundary or service-specific model changes the result.

### Azure RBAC built-in roles

This lists [built-in Azure RBAC roles](https://learn.microsoft.com/azure/role-based-access-control/built-in-roles) in table format. It gives a broad overview of the roles available in the current environment.

```bash
az role definition list --output table
```

### Filter one role

This returns the full JSON definition for a specific role through [`az role definition`](https://learn.microsoft.com/cli/azure/role/definition?view=azure-cli-latest). It can be used to inspect allowed actions or compare roles in detail.

```bash
az role definition list --name "Reader" --output json
```

### Common roles

These are some of the most frequently used built-in roles:
- Reader
- Contributor
- Owner
- User Access Administrator
- Storage Blob Data Reader
- Storage Blob Data Contributor

### Control plane vs data plane

This distinction matters for many Azure services:

- **control plane**: managing the Azure resource itself
- **data plane**: reading or modifying the data inside that service

Examples:

- `Reader` on a storage account is control-plane visibility
- `Storage Blob Data Reader` is data-plane blob access
- `Reader` on a PostgreSQL server is not the same as database login rights

That is why many data-access examples in this page use data-plane roles instead of only generic resource roles.

## 5. Assign a role

Role assignment is where Entra identities and Azure RBAC come together. You first identify the principal, then assign a role at the correct scope.

### First get subscription ID

This stores the current subscription ID in a variable from the [Azure account context](https://learn.microsoft.com/cli/azure/account?view=azure-cli-latest). It is reused in later scope definitions.

```bash
SUB_ID=$(az account show --query id -o tsv)
```

### Assign Reader role to a user at subscription scope

This grants the [Reader role](https://learn.microsoft.com/azure/role-based-access-control/built-in-roles/general#reader) to a user across the whole subscription through [`az role assignment create`](https://learn.microsoft.com/cli/azure/role/assignment?view=azure-cli-latest#az-role-assignment-create). This is a broad scope.

```bash
USER_ID=$(az ad user show --id user@contoso.com --query id -o tsv)

az role assignment create \
 --assignee-object-id "$USER_ID" \
 --assignee-principal-type User \
 --role "Reader" \
 --scope "/subscriptions/$SUB_ID"
```

### Assign role to a group

Assigning a role to a group through [`az role assignment create`](https://learn.microsoft.com/cli/azure/role/assignment?view=azure-cli-latest#az-role-assignment-create) separates membership changes from RBAC assignment changes. Membership can change over time without changing the RBAC assignment itself.

```bash
GROUP_ID=$(az ad group show --group "app-readers" --query id -o tsv)

az role assignment create \
 --assignee-object-id "$GROUP_ID" \
 --assignee-principal-type Group \
 --role "Reader" \
 --scope "/subscriptions/$SUB_ID"
```

### Assign role at resource group scope

This grants [Contributor](https://learn.microsoft.com/azure/role-based-access-control/built-in-roles/privileged#contributor) at the resource group level instead of the whole subscription. Resource group scope is narrower than subscription scope.

```bash
RG="my-rg"

az role assignment create \
 --assignee-object-id "$GROUP_ID" \
 --assignee-principal-type Group \
 --role "Contributor" \
 --scope "/subscriptions/$SUB_ID/resourceGroups/$RG"
```

Practical rule:

- start as narrow as possible
- use subscription scope only when the identity really needs broad access
- prefer group assignments for people and managed identity or service principal assignments for workloads

### List role assignments for a principal

This lists the [RBAC assignments](https://learn.microsoft.com/cli/azure/role/assignment?view=azure-cli-latest) for a given principal. It can be used for auditing or checking whether a role assignment already exists.

```bash
az role assignment list --assignee "$USER_ID" --output table
```

## 6. Create a User Assigned Managed Identity (UAMI)

A [User Assigned Managed Identity](https://learn.microsoft.com/entra/identity/managed-identities-azure-resources/overview) is an Azure-managed identity resource that can be attached to workloads. Azure manages the identity lifecycle.

### Service principal vs managed identity

These are related but different patterns:

| Identity type | Practical fit |
|---|---|
| service principal | application or automation identity that may run outside Azure or where explicit secret/certificate auth is acceptable |
| system-assigned managed identity | identity tied to one Azure resource lifecycle |
| user-assigned managed identity | reusable managed identity that can be attached to multiple supported Azure resources |

Practical rule:

- use **managed identity** for workloads running on supported Azure services
- use a **service principal** when the workload runs outside Azure or needs a more general application identity model

### Create UAMI

This creates a user-assigned managed identity in a resource group and region. The identity can later be attached to supported Azure resources.

```bash
RG="my-rg"
LOCATION="eastus"
UAMI_NAME="my-uami"

az identity create \
 --name "$UAMI_NAME" \
 --resource-group "$RG" \
 --location "$LOCATION"
```

### Get UAMI details

This returns the full managed identity resource through [`az identity show`](https://learn.microsoft.com/cli/azure/identity?view=azure-cli-latest). It can be used to inspect all properties after creation.

```bash
az identity show \
 --name "$UAMI_NAME" \
 --resource-group "$RG"
```

### Get UAMI principal ID

The principal ID is the identity object used in [RBAC assignments](https://learn.microsoft.com/azure/role-based-access-control/overview). This is the value used when granting permissions.

```bash
az identity show \
 --name "$UAMI_NAME" \
 --resource-group "$RG" \
 --query principalId -o tsv
```

### Get UAMI resource ID

The resource ID identifies the managed identity resource itself. This is needed when attaching the identity to [Azure services that support managed identities](https://learn.microsoft.com/entra/identity/managed-identities-azure-resources/overview).

```bash
az identity show \
 --name "$UAMI_NAME" \
 --resource-group "$RG" \
 --query id -o tsv
```

### Attach managed identities to App Service and Function App

The next step after creating a managed identity is attaching it to a workload. [Azure App Service](https://learn.microsoft.com/azure/app-service/overview) and [Azure Functions](https://learn.microsoft.com/azure/azure-functions/functions-overview) support both system-assigned and user-assigned managed identities.

### Enable a system-assigned identity on App Service

This enables a system-assigned managed identity on the web app resource. Azure creates and manages the backing service principal for that app.

```bash
az webapp identity assign \
 --name "your-app-name" \
 --resource-group "your-resource-group"
```

### Enable a system-assigned identity on Function App

This enables a system-assigned managed identity on the function app resource. The identity lifecycle is tied to that function app.

```bash
az functionapp identity assign \
 --name "your-function-name" \
 --resource-group "your-resource-group"
```

### Attach a user-assigned identity to App Service

This attaches an existing user-assigned managed identity to an App Service app. The identity resource is created separately and then referenced by its resource ID.

```bash
az identity create \
 --name "search-app-identity" \
 --resource-group "your-resource-group"

az webapp identity assign \
 --name "your-app-name" \
 --resource-group "your-resource-group" \
 --identities "/subscriptions/{subscription-id}/resourceGroups/{resource-group}/providers/Microsoft.ManagedIdentity/userAssignedIdentities/search-app-identity"
```

### Attach a user-assigned identity to Function App

This uses the same user-assigned managed identity pattern for a Function App. A single user-assigned identity can be attached to multiple supported Azure resources.

```bash
az functionapp identity assign \
 --name "your-function-name" \
 --resource-group "your-resource-group" \
 --identities "/subscriptions/{subscription-id}/resourceGroups/{resource-group}/providers/Microsoft.ManagedIdentity/userAssignedIdentities/search-app-identity"
```

### Assign a role to UAMI

This grants a data-plane role to the managed identity at resource group scope through [`az role assignment create`](https://learn.microsoft.com/cli/azure/role/assignment?view=azure-cli-latest#az-role-assignment-create). This pattern appears in storage, [Key Vault](https://learn.microsoft.com/azure/key-vault/general/overview), and other service access.

```bash
UAMI_PRINCIPAL_ID=$(az identity show \
 --name "$UAMI_NAME" \
 --resource-group "$RG" \
 --query principalId -o tsv)

az role assignment create \
 --assignee-object-id "$UAMI_PRINCIPAL_ID" \
 --assignee-principal-type ServicePrincipal \
 --role "Storage Blob Data Contributor" \
 --scope "/subscriptions/$SUB_ID/resourceGroups/$RG"
```

## 7. Create a service principal (SP)

A [service principal](https://learn.microsoft.com/entra/identity-platform/app-objects-and-service-principals) is an identity used by applications, scripts, or automation. Service principals are used in many environments.

### Create SP with Contributor at subscription scope

This creates a service principal and immediately assigns a role through [`az ad sp create-for-rbac`](https://learn.microsoft.com/cli/azure/ad/sp?view=azure-cli-latest#az-ad-sp-create-for-rbac). This can grant broad permissions.

```bash
az ad sp create-for-rbac \
 --name "my-app-sp" \
 --role "Contributor" \
 --scopes "/subscriptions/$SUB_ID"
```

This is practical for quick experiments, but broad subscription-scope Contributor access is usually wider than a production application needs.

This returns:
- `appId`
- `password`
- `tenant`

### Create SP without role assignment

This creates the service principal without assigning RBAC permissions yet through [`az ad sp create-for-rbac`](https://learn.microsoft.com/cli/azure/ad/sp?view=azure-cli-latest#az-ad-sp-create-for-rbac). This separates identity creation from authorization.

```bash
az ad sp create-for-rbac --name "my-app-sp2" --skip-assignment
```

### Get SP by appId

This looks up a service principal by application ID through [`az ad sp`](https://learn.microsoft.com/cli/azure/ad/sp?view=azure-cli-latest). It can be used when the app registration identifier is already known and the corresponding service principal object is needed.

```bash
az ad sp show --id "<appId>"
```

### List service principals

This lists service principals in the tenant through [`az ad sp`](https://learn.microsoft.com/cli/azure/ad/sp?view=azure-cli-latest). In larger environments, the result set can be large and additional filtering may be needed.

```bash
az ad sp list --output table
```

### Assign a role to SP later

This resolves the service principal object ID and then assigns a [Reader role](https://learn.microsoft.com/azure/role-based-access-control/built-in-roles/general#reader). This pattern is used when the service principal was created earlier without permissions.

```bash
SP_OBJECT_ID=$(az ad sp show --id "<appId>" --query id -o tsv)

az role assignment create \
 --assignee-object-id "$SP_OBJECT_ID" \
 --assignee-principal-type ServicePrincipal \
 --role "Reader" \
 --scope "/subscriptions/$SUB_ID"
```

## 8. Create an app registration

The [app registration](https://learn.microsoft.com/entra/identity-platform/quickstart-register-app) can be created first and the service principal can be created separately. Separate control over the application object lifecycle is therefore possible.

### Create app

This creates an [Entra app registration](https://learn.microsoft.com/entra/identity-platform/quickstart-register-app). The app object represents the application definition, while the service principal represents its identity in the tenant.

```bash
az ad app create --display-name "my-app"
```

### Get app ID

This retrieves the application ID for the app registration through [`az ad app`](https://learn.microsoft.com/cli/azure/ad/app?view=azure-cli-latest). That value is used when creating or looking up the related service principal.

```bash
az ad app list --display-name "my-app" --query "[0].appId" -o tsv
```

### Create SP for that app

This creates a [service principal](https://learn.microsoft.com/entra/identity-platform/app-objects-and-service-principals) for the existing app registration. This is the next step when the application needs an identity in the tenant.

```bash
APP_ID=$(az ad app list --display-name "my-app" --query "[0].appId" -o tsv)

az ad sp create --id "$APP_ID"
```

## 9. Python `azure.identity` credential patterns

Python Azure SDK clients accept a credential object from [`azure.identity`](https://learn.microsoft.com/python/api/overview/azure/identity-readme?view=azure-python). The credential determines which identity gets a token and how that token is obtained.

### `DefaultAzureCredential`

`DefaultAzureCredential` is a chained credential. It tries multiple authentication sources in order, such as environment-based service principal configuration, local developer sign-in sources such as Azure CLI, and managed identity when the same code runs on a supported Azure resource.

```python
from azure.identity import DefaultAzureCredential
from azure.storage.blob import BlobServiceClient

credential = DefaultAzureCredential()

blob_service = BlobServiceClient(
    account_url="https://mystorageaccount.blob.core.windows.net",
    credential=credential,
)

token = credential.get_token("https://storage.azure.com/.default")
```

For a user-assigned managed identity, the managed identity client ID can be pinned so the chain selects that identity on the Azure host:

```python
import os

from azure.identity import DefaultAzureCredential

credential = DefaultAzureCredential(
    managed_identity_client_id=os.environ["AZURE_CLIENT_ID"]
)
```

### `InteractiveBrowserCredential`

`InteractiveBrowserCredential` signs in a user through the browser. It is typically used from a developer workstation or another interactive environment where a person is present to complete the sign-in flow.

```python
from azure.identity import InteractiveBrowserCredential
from azure.storage.blob import BlobServiceClient

credential = InteractiveBrowserCredential()

blob_service = BlobServiceClient(
    account_url="https://mystorageaccount.blob.core.windows.net",
    credential=credential,
)

containers = [item["name"] for item in blob_service.list_containers()]
```

### `ClientSecretCredential`

`ClientSecretCredential` authenticates a service principal with tenant ID, client ID, and client secret. This is a non-interactive application pattern for environments where managed identity is not available.

```python
import os

from azure.identity import ClientSecretCredential

credential = ClientSecretCredential(
    tenant_id=os.environ["AZURE_TENANT_ID"],
    client_id=os.environ["AZURE_CLIENT_ID"],
    client_secret=os.environ["AZURE_CLIENT_SECRET"],
)

token = credential.get_token("https://storage.azure.com/.default")
```

The FastAPI example later in this page expands this pattern for Blob Storage, Azure Files, and Azure Database for PostgreSQL.

### `CertificateCredential`

`CertificateCredential` authenticates a service principal with a certificate instead of a client secret. The principal still comes from an app registration or service principal, but the credential material is the certificate private key rather than a shared secret.

```python
import os

from azure.identity import CertificateCredential

credential = CertificateCredential(
    tenant_id=os.environ["AZURE_TENANT_ID"],
    client_id=os.environ["AZURE_CLIENT_ID"],
    certificate_path="/path/to/certificate.pem",
)

token = credential.get_token("https://management.azure.com/.default")
```

### `ManagedIdentityCredential`

`ManagedIdentityCredential` gets tokens from the managed identity endpoint exposed to a supported Azure resource. With a system-assigned identity, the resource's own identity is used. With a user-assigned identity, the target identity is selected by client ID.

System-assigned managed identity:

```python
from azure.identity import ManagedIdentityCredential
from azure.storage.blob import BlobServiceClient

credential = ManagedIdentityCredential()

blob_service = BlobServiceClient(
    account_url="https://mystorageaccount.blob.core.windows.net",
    credential=credential,
)
```

User-assigned managed identity:

```python
import os

from azure.identity import ManagedIdentityCredential

credential = ManagedIdentityCredential(
    client_id=os.environ["AZURE_CLIENT_ID"]
)

token = credential.get_token("https://storage.azure.com/.default")
```

The managed identity must already be enabled on the Azure resource, and the identity must already have the required Azure RBAC or service-specific permissions.

## 10. FastAPI app: use `client_id` and `client_secret` for Azure access

A Python FastAPI app can use a [service principal](https://learn.microsoft.com/entra/identity-platform/app-objects-and-service-principals) together with [`ClientSecretCredential`](https://learn.microsoft.com/python/api/azure-identity/azure.identity.clientsecretcredential?view=azure-python) to get tokens for Azure resources. The app uses the tenant ID, client ID, and client secret issued for the app registration or service principal.

### Environment variables

This pattern usually keeps the secret in environment variables or a secret store and passes only configuration into the app process.

```bash
export AZURE_TENANT_ID="<tenant-id>"
export AZURE_CLIENT_ID="<app-or-sp-client-id>"
export AZURE_CLIENT_SECRET="<client-secret>"
export AZURE_STORAGE_ACCOUNT="mystorageaccount"
export PGHOST="my-pg.postgres.database.azure.com"
export PGDATABASE="appdb"
export PGUSER="my-app-sp"
```

`PGUSER` should match the PostgreSQL principal name created for the service principal.

### Minimal FastAPI example

This example uses one [client secret credential](https://learn.microsoft.com/python/api/azure-identity/azure.identity.clientsecretcredential?view=azure-python) for [Azure Blob Storage](https://learn.microsoft.com/azure/storage/blobs/storage-blobs-introduction), [Azure Files](https://learn.microsoft.com/azure/storage/files/storage-files-introduction), and [Azure Database for PostgreSQL Flexible Server with Microsoft Entra authentication](https://learn.microsoft.com/azure/postgresql/flexible-server/security-entra-configure).

```python
import os

import psycopg
from fastapi import FastAPI
from azure.identity import ClientSecretCredential
from azure.storage.blob import BlobServiceClient
from azure.storage.fileshare import ShareServiceClient

app = FastAPI()

credential = ClientSecretCredential(
    tenant_id=os.environ["AZURE_TENANT_ID"],
    client_id=os.environ["AZURE_CLIENT_ID"],
    client_secret=os.environ["AZURE_CLIENT_SECRET"],
)

blob_service = BlobServiceClient(
    account_url=f"https://{os.environ['AZURE_STORAGE_ACCOUNT']}.blob.core.windows.net",
    credential=credential,
)

share_service = ShareServiceClient(
    account_url=f"https://{os.environ['AZURE_STORAGE_ACCOUNT']}.file.core.windows.net",
    credential=credential,
)


def open_pg_connection():
    token = credential.get_token(
        "https://ossrdbms-aad.database.windows.net/.default"
    ).token
    return psycopg.connect(
        host=os.environ["PGHOST"],
        dbname=os.environ["PGDATABASE"],
        user=os.environ["PGUSER"],
        password=token,
        sslmode="require",
    )


@app.get("/azure-check")
def azure_check():
    container_names = [item["name"] for item in blob_service.list_containers()]
    share_names = [item["name"] for item in share_service.list_shares()]

    with open_pg_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("select current_user")
            current_user = cur.fetchone()[0]

    return {
        "blob_containers": container_names,
        "file_shares": share_names,
        "db_user": current_user,
    }
```

This pattern requires Python packages such as `fastapi`, `uvicorn`, `azure-identity`, `azure-storage-blob`, `azure-storage-file-share`, and `psycopg`.

### Give the service principal rights to blobs

For [Azure Blob Storage data access](https://learn.microsoft.com/azure/storage/blobs/authorize-access-azure-active-directory), the service principal needs a blob data role at the required scope. Common examples are `Storage Blob Data Reader` and `Storage Blob Data Contributor`.

```bash
SP_OBJECT_ID=$(az ad sp show --id "$APP_ID" --query id -o tsv)
STORAGE_ID=$(az storage account show --name "$AZURE_STORAGE_ACCOUNT" --resource-group "$RG" --query id -o tsv)

az role assignment create \
 --assignee-object-id "$SP_OBJECT_ID" \
 --assignee-principal-type ServicePrincipal \
 --role "Storage Blob Data Contributor" \
 --scope "$STORAGE_ID"
```

### Give the service principal rights to Azure Files shares

For [Azure Files](https://learn.microsoft.com/azure/storage/files/storage-files-introduction), the service principal also needs a file-share data role. For SDK or REST-based access, one example is `Storage File Data Privileged Contributor`. Narrower scope at the share level is possible, but storage account scope is a common starting point.

```bash
az role assignment create \
 --assignee-object-id "$SP_OBJECT_ID" \
 --assignee-principal-type ServicePrincipal \
 --role "Storage File Data Privileged Contributor" \
 --scope "$STORAGE_ID"
```

If the app mounts Azure Files over SMB instead of using the SDK, the authorization model differs from the REST data plane pattern shown here.

### Give the service principal rights to Azure Database for PostgreSQL

For [Azure Database for PostgreSQL Flexible Server](https://learn.microsoft.com/azure/postgresql/flexible-server/overview), Azure RBAC on the server resource and SQL permissions inside the database are separate. A role assignment such as `Reader` on the server is control-plane access only. Database access for the service principal requires [Microsoft Entra authentication](https://learn.microsoft.com/azure/postgresql/flexible-server/security-entra-configure) and database-level grants.

First configure an Entra admin on the server:

```bash
az postgres flexible-server ad-admin create \
 --resource-group "$RG" \
 --server-name "my-pg-server" \
 --display-name "<entra-admin-name>" \
 --object-id "<entra-admin-object-id>"
```

Then, as that Entra admin, create or map the database principal for the service principal and grant database rights in PostgreSQL:

```sql
GRANT CONNECT ON DATABASE appdb TO "my-app-sp";
GRANT USAGE ON SCHEMA public TO "my-app-sp";
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "my-app-sp";
ALTER DEFAULT PRIVILEGES IN SCHEMA public
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO "my-app-sp";
```

The FastAPI app then uses the Entra access token from `ClientSecretCredential` as the PostgreSQL password, as shown in the Python example above.

## 11. ID lookups

These lookups retrieve IDs used in scripts and identity or [RBAC](https://learn.microsoft.com/azure/role-based-access-control/overview) troubleshooting.

### Get tenant ID

This returns the current [tenant ID](https://learn.microsoft.com/entra/fundamentals/whatis). It is used when configuring authentication or cross-checking the active directory context.

```bash
az account show --query tenantId -o tsv
```

### Get resource group ID

This returns the full resource ID of a [resource group](https://learn.microsoft.com/azure/azure-resource-manager/management/manage-resource-groups-cli). It is used when building scope strings or automation scripts.

```bash
az group show --name my-rg --query id -o tsv
```

### Get current account object details

These commands show the current [Azure account context](https://learn.microsoft.com/cli/azure/account?view=azure-cli-latest) and the signed-in Entra user object. Together they confirm both subscription and identity context.

```bash
az account show
az ad signed-in-user show
```

## 12. Clean up examples

Cleanup commands remove identities and objects that were created for testing or validation through the same [Azure CLI](https://learn.microsoft.com/cli/azure/) command surface.

### Delete group

```bash
az ad group delete --group "$GROUP_ID"
```

### Delete user

```bash
az ad user delete --id user@contoso.com
```

### Delete UAMI

```bash
az identity delete --name "$UAMI_NAME" --resource-group "$RG"
```

### Delete service principal

```bash
az ad sp delete --id "<appId-or-objectId>"
```

### Delete app registration

```bash
az ad app delete --id "<appId>"
```

## Common gotchas

Azure identity work mixes [Entra](https://learn.microsoft.com/entra/fundamentals/whatis) concepts with [Azure RBAC](https://learn.microsoft.com/azure/role-based-access-control/overview) concepts. Keeping the distinction clear simplifies CLI usage.

- **Entra ID permissions** are separate from Azure subscription RBAC.
- `az role assignment create` is for **Azure RBAC**.
- `az ad user/group/sp/app ...` works against **Microsoft Entra ID**.
- Creating users/apps/SPs may require admin privileges.
- Managed identities remove the need to store service principal secrets for supported Azure workloads.
- Azure resource roles and service data roles are often separate.
- The current tenant and current subscription can both be wrong independently.

## Common reading path

When reading an unfamiliar Azure identity setup:

1. identify the tenant and current subscription
2. identify whether the principal is a user, group, service principal, or managed identity
3. identify the object ID or client ID actually used by later commands
4. identify the RBAC scope: subscription, resource group, or resource
5. identify whether the needed permission is control-plane or data-plane
6. check whether group membership or workload identity indirection is part of the path

## Appendix: Minimal cheat sheet

This appendix keeps [Azure CLI](https://learn.microsoft.com/cli/azure/) commands in a compact form for quick reuse.

```bash
# logged-in user object id
az ad signed-in-user show --query id -o tsv

# user object id
az ad user show --id user@contoso.com --query id -o tsv

# create group
az ad group create --display-name app-readers --mail-nickname app-readers

# get group id
az ad group show --group app-readers --query id -o tsv

# add user to group
az ad group member add --group <group-id> --member-id <user-id>

# assign Reader role
az role assignment create \
 --assignee-object-id <object-id> \
 --assignee-principal-type User \
 --role Reader \
 --scope /subscriptions/<sub-id>

# create uami
az identity create -g my-rg -n my-uami

# create service principal
az ad sp create-for-rbac --name my-sp --role Reader --scopes /subscriptions/<sub-id>
```

## Appendix: Can `az ad sp create-for-rbac` create a role?

A follow-up question is whether a [custom Azure RBAC role](https://learn.microsoft.com/azure/role-based-access-control/custom-roles) can be created inline while creating a service principal. The answer is no, but [`az ad sp create-for-rbac`](https://learn.microsoft.com/cli/azure/ad/sp?view=azure-cli-latest#az-ad-sp-create-for-rbac) can assign an existing role.

### Capabilities of `create-for-rbac`

It can:
- create a **service principal**
- optionally **assign an existing Azure RBAC role**

Example:
```bash
az ad sp create-for-rbac \
 --name my-sp \
 --role Reader \
 --scopes /subscriptions/<sub-id>
```

### Limitations of `create-for-rbac`

It **cannot define a new custom role** as part of that command.

So if by “create a role” you mean a **custom Azure RBAC role**, the flow is:

1. **Create the custom role definition**
2. **Then** run `create-for-rbac` using that role name

### Example

#### 1. Create a custom role JSON
```json
{
 "Name": "MyCustomReader",
 "IsCustom": true,
 "Description": "Custom read-only role",
 "Actions": [
    "Microsoft.Resources/subscriptions/resourceGroups/read"
 ],
 "NotActions": [],
 "DataActions": [],
 "NotDataActions": [],
 "AssignableScopes": [
    "/subscriptions/<sub-id>"
 ]
}
```

Save as `role.json`.

#### 2. Create the role
```bash
az role definition create --role-definition role.json
```

#### 3. Use it with `create-for-rbac`
```bash
az ad sp create-for-rbac \
 --name my-sp \
 --role MyCustomReader \
 --scopes /subscriptions/<sub-id>
```

### Skip role assignment during creation

This command skips role assignment during creation:

```bash
az ad sp create-for-rbac --name my-sp --skip-assignment
```

Then assign the custom role later:

```bash
az role assignment create \
 --assignee <appId-or-objectId> \
 --role MyCustomReader \
 --scope /subscriptions/<sub-id>
```

### Important distinction

`create-for-rbac` uses **Azure RBAC roles**, not Entra directory roles.

So:
- **Azure RBAC role**: Reader, Contributor, custom subscription/resource roles → **yes**
- **Entra role**: User Administrator, Global Administrator, etc. → **no**, not via `create-for-rbac`

