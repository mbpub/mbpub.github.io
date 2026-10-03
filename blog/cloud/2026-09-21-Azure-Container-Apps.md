<!-- tags: azure, container-apps, containers, postgres -->
# Azure Container Apps

[Azure Container Apps](https://learn.microsoft.com/azure/container-apps/overview) runs containerized applications without managing Kubernetes nodes directly. It supports HTTP services, background workers, revisions, autoscaling, [custom domains and certificates](https://learn.microsoft.com/azure/container-apps/custom-domains-certificates), [managed identities](https://learn.microsoft.com/azure/container-apps/managed-identity), [virtual network integration](https://learn.microsoft.com/azure/container-apps/vnet-custom), and [Azure Monitor / Application Insights](https://learn.microsoft.com/azure/container-apps/log-monitoring).

A common split is:

- one public frontend container app
- one private backend container app
- one or more worker container apps for background processing
- shared platform services such as [Azure Container Registry](https://learn.microsoft.com/azure/container-registry/container-registry-intro), [Key Vault](https://learn.microsoft.com/azure/key-vault/general/overview), [Azure Storage](https://learn.microsoft.com/azure/storage/common/storage-account-overview), and [Azure Database for PostgreSQL flexible server](https://learn.microsoft.com/azure/postgresql/flexible-server/overview)

## Quick mental model

| Concept | Meaning | Related Kubernetes concept | Typical rule |
|---|---|---|---|
| managed environment | shared Container Apps runtime boundary | cluster or shared namespace boundary, depending on which aspect is being compared | use one environment for apps that share network, logging, and internal communication boundaries |
| container app | one independently deployed service | deployment plus service, in the common HTTP case | use one app per service with its own ingress, identity, scale, and revision lifecycle |
| revision | versioned snapshot of one container app configuration | deployment rollout state or ReplicaSet-like version boundary | use for rollout, rollback, and traffic shifting |
| replica | running instance of one revision | pod replica | use scaling to change replica count, not app structure |
| ingress | HTTP entry for a container app | service plus ingress route | use external ingress for public entry, internal ingress for environment-only access |
| secret | configuration value stored in the app configuration | Secret | use for connection strings, keys, and Key Vault references |
| managed identity | Azure AD identity for the app | service account plus external cloud identity binding, depending on the cluster setup | use for ACR pulls and access to Key Vault, Storage, and other Azure services |

### Environment, app, revision, and replica

These boundaries are the most important Container Apps concepts to keep separate:

- **environment**: shared hosting boundary for multiple container apps
- **app**: one independently configured service inside that environment
- **revision**: one version of an app's template and configuration
- **replica**: one running copy of a revision

The relation is:

- one **environment** can host many **apps**
- each **app** belongs to exactly one environment
- apps in the same environment share the same Container Apps runtime boundary
- apps do **not** become one deployment unit just because they share an environment

That means the environment is the shared platform layer, while each app still has its own image, revision history, scaling settings, secrets, identity, and ingress rules.

```mermaid
flowchart TD
    Env[managed environment: aca-env-demo] --> Frontend[container app: frontend-app]
    Env --> Backend[container app: backend-app]

    Frontend --> FrontendRev[revision: frontend-app rev 1]
    Backend --> BackendRev[revision: backend-app rev 7]

    FrontendRev --> FrontendReplica1[replica]
    FrontendRev --> FrontendReplica2[replica]
    BackendRev --> BackendReplica[replica]

    FrontendReplica1 --> FrontendMain[container: frontend]
    BackendReplica --> InitContainer[init container: db migration or setup]
    BackendReplica --> BackendMain[container: backend]
    BackendReplica --> Sidecar[sidecar container: proxy or helper]
```

Read the diagram as containment and execution scope:

- the **environment** is the shared hosting boundary
- each **app** has its own revision history
- each **revision** can have one or more replicas
- each **replica** runs the containers defined for that app template

If an app uses more than one container, those containers run together inside each replica of that app. If the app defines an init container, it runs as part of that app startup sequence rather than as a separate app.

Read the scaling model as:

1. deploy a container app
2. create one revision from its current image and template
3. run one or more replicas of that revision
4. create a new revision when the app definition changes

That means:

- several services usually means several **apps**
- rollout versions usually means several **revisions**
- more capacity usually means more **replicas**

### What apps in the same environment share

Apps in the same environment share:

- the same managed environment resource
- the same environment-level VNet attachment
- the same internal service-to-service boundary
- the same Log Analytics destination and environment-level platform integration

Apps in the same environment do **not** automatically share:

- identities
- secrets
- revision lifecycle
- replica count
- ingress exposure

```mermaid
flowchart TD
    Env[managed environment: aca-env-demo]

    Env --> SharedVnet[shared VNet attachment]
    Env --> SharedLogs[shared Log Analytics destination]
    Env --> SharedBoundary[shared internal service boundary]

    Env --> Frontend[container app: frontend-app]
    Env --> Backend[container app: backend-app]

    Frontend --> FrontendIngress[its own ingress settings]
    Frontend --> FrontendIdentity[its own identity]
    Frontend --> FrontendSecrets[its own secrets]
    Frontend --> FrontendRevisions[its own revisions and scale]

    Backend --> BackendIngress[its own ingress settings]
    Backend --> BackendIdentity[its own identity]
    Backend --> BackendSecrets[its own secrets]
    Backend --> BackendRevisions[its own revisions and scale]
```

This is why `frontend-app` and `backend-app` can live in the same environment and VNet boundary, while still keeping separate ingress, separate scaling, and separate configuration.

### Request flow in one view

For the frontend/backend example:

1. the browser reaches the frontend app through external ingress
2. the frontend calls the backend through the backend app's internal ingress address
3. the backend uses managed identity and private networking for Key Vault, Storage, and PostgreSQL
4. workers process background tasks without public ingress

```mermaid
flowchart LR
    Browser[browser] --> Frontend[frontend-app external ingress]
    Frontend --> Backend[backend-app internal ingress]
    Backend --> KeyVault[Key Vault]
    Backend --> Storage[Azure Storage]
    Backend --> Postgres[PostgreSQL]
    Worker[worker-app no public ingress] --> Backend
```

The public boundary is the frontend ingress. Database and secret access stay behind the backend and worker boundaries.

## Application shape

This section moves from the high-level deployment split to the application-level design choices inside that environment: how to divide services into separate apps, when to place more than one container in one app, and how those choices affect ingress, scaling, identity, and rollout behavior.

### Example application layout

Assume an application split into:

- `frontend`: public [Node.js](https://nodejs.org/en) [Express](https://expressjs.com/) app in Docker, image stored in ACR
- `backend`: private Python HTTP API, image stored in ACR
- `worker`: background processor, image stored in ACR

In [Azure Container Apps environments](https://learn.microsoft.com/azure/container-apps/environment), these are usually deployed as separate container apps. Separate apps have their own ingress, scaling rules, revision history, secrets, and identity.

When the environment is VNet-integrated, that VNet attachment is shared by all apps in that environment. The apps do not each attach to the VNet separately. Instead, the environment is the network anchor, and the apps inherit that shared network reachability through the environment.

### Reading a Container App YAML definition

The YAML snippets in this post are usually **Container Apps resource fragments**, not standalone files. Read them as the `properties`, `configuration`, or `template` parts of a Container App definition. The official YAML shape is documented in Microsoft Learn for [Container Apps resource definitions](https://learn.microsoft.com/azure/container-apps/azure-resource-manager-api-spec).

In practice, one complete Container App YAML definition usually contains:

- top-level resource metadata such as `type`, `location`, and `identity`
- `properties.managedEnvironmentId` to place the app in one Container Apps environment
- `properties.configuration` for ingress, registries, secrets, and revision-related settings
- `properties.template` for the workload itself: containers, environment variables, probes, volumes, and scale settings

One such YAML file defines **one Container App resource**. It can contain several **containers** inside `template.containers`, but it does not usually define several different Container Apps at once. If the deployment has `frontend-app`, `backend-app`, and `worker-app`, that normally means three app definitions, whether those are stored as three YAML files or generated from a larger infrastructure template.

The inner workload shape looks familiar to **Kubernetes** in the places where containers are described: image, environment variables, probes, resources, and volume mounts are still attached to container entries. The main difference is where the variability points sit. In Kubernetes, those concerns are usually spread across several resource types such as `Deployment`, `Service`, `Ingress`, `Secret`, and sometimes `HorizontalPodAutoscaler`. In Container Apps, more of that app-level behavior is gathered into one resource definition under `configuration` and `template`, while the shared environment, private networking, and some storage registration stay outside the app definition.

Azure CLI can also help read and apply that shape:

```bash
az containerapp show \
  --resource-group rg-aca-demo \
  --name backend-app \
  --output yaml

az containerapp update \
  --resource-group rg-aca-demo \
  --name backend-app \
  --yaml backend-app.yaml
```

The `show` output is useful for inspection and comparison. A hand-maintained YAML file is usually cleaner for deployment because live output can include generated or environment-specific values that are not meant to be edited directly.

### One service per app as the default

The normal starting point is:

- one HTTP entry service per container app
- one background worker per container app
- one sidecar only when it must stay in the same replica as the main container

That default keeps scaling, identity, and revision behavior easier to reason about.

### One app with more than one container

A single container app can run more than one container in the same replica. This is the closest Container Apps concept to multiple containers in one pod. Use it when containers must share the same lifecycle, local network namespace, and storage mounts.

Typical cases:

- main app container plus a lightweight sidecar
- app container plus a local proxy
- app container plus a log or metrics helper

Example with a Node.js Express container and a sidecar:

```yaml
properties:
  managedEnvironmentId: /subscriptions/.../resourceGroups/rg-app/providers/Microsoft.App/managedEnvironments/aca-env
  configuration:
    ingress:
      external: false
      targetPort: 8080
  template:
    containers:
      - name: api
        image: myacr.azurecr.io/node-frontend:2026-09-21
        resources:
          cpu: 0.5
          memory: 1Gi
        env:
          - name: PORT
            value: "8080"
      - name: proxy
        image: myacr.azurecr.io/internal-proxy:2026-09-21
        resources:
          cpu: 0.25
          memory: 0.5Gi
    scale:
      minReplicas: 1
      maxReplicas: 5
```

Both containers run inside each replica of the same app. If the app scales to 3 replicas, both containers run 3 times.

### Several replicas and several apps

Container Apps scales by replicas. A replica is the running unit for one container app revision. To run several independent services, create several container apps. To run several copies of one service, increase replica count through [scale rules](https://learn.microsoft.com/azure/container-apps/scale-app).

Example split:

- `frontend-app`: external ingress enabled, min 2 replicas
- `backend-app`: internal ingress only, min 2 replicas
- `worker-app`: no HTTP ingress, scale from queue length or events

```mermaid
flowchart LR
    User[User Browser] --> Frontend[frontend-app external ingress]
    Frontend --> Backend[backend-app internal ingress]
    Backend --> Pg[(Azure Database for PostgreSQL)]
    Backend --> Kv[Key Vault]
    Backend --> Blob[Azure Storage]
    Worker[worker-app] --> Backend
```

The frontend stays public while the backend stays reachable only inside the environment or connected network.

## Platform integration

This section covers the Azure services that usually sit around the apps themselves: image registry access, secret storage, private networking to platform services, shared file storage, and database connectivity.

```mermaid
flowchart LR
    ACR[Azure Container Registry]
    Env[Container Apps environment]
    Frontend[frontend-app]
    Backend[backend-app]
    Worker[worker-app]
    KV[Key Vault]
    Storage[Azure Storage]
    PG[PostgreSQL]
    Logs[Log Analytics]

    ACR --> Frontend
    ACR --> Backend
    ACR --> Worker

    Env --> Frontend
    Env --> Backend
    Env --> Worker
    Env --> Logs

    Backend --> KV
    Backend --> Storage
    Backend --> PG
    Worker --> Storage
    Worker --> PG
```

### Images in Azure Container Registry

Use [Azure Container Registry](https://learn.microsoft.com/azure/container-registry/container-registry-intro) for application images. Container Apps can pull from ACR with admin credentials, registry username/password secrets, or a [managed identity](https://learn.microsoft.com/azure/container-apps/managed-identity-image-pull). Managed identity keeps registry access out of application configuration.

Example registry section:

```yaml
configuration:
  registries:
    - server: myacr.azurecr.io
      identity: /subscriptions/.../resourceGroups/rg-app/providers/Microsoft.ManagedIdentity/userAssignedIdentities/uami-aca-demo
```

The container app identity then needs the `AcrPull` role on the registry.

For a self-contained deployment, create the user-assigned identity first, grant it the required roles, and then attach that identity to each app. In the example below, the same `uami-aca-demo` identity is used for both ACR pulls and Key Vault secret resolution.

Example role assignment flow for the same shared identity used later by `frontend-app` and `backend-app`:

```bash
az identity create \
  --name uami-aca-demo \
  --resource-group rg-aca-demo \
  --location westeurope

APP_IDENTITY_ID=$(az identity show \
  --name uami-aca-demo \
  --resource-group rg-aca-demo \
  --query id \
  --output tsv)

APP_IDENTITY_PRINCIPAL_ID=$(az identity show \
  --name uami-aca-demo \
  --resource-group rg-aca-demo \
  --query principalId \
  --output tsv)

ACR_ID=$(az acr show \
  --name myacrdemo123 \
  --resource-group rg-aca-demo \
  --query id \
  --output tsv)

KEY_VAULT_ID=$(az keyvault show \
  --name my-kv \
  --resource-group rg-aca-demo \
  --query id \
  --output tsv)

az role assignment create \
  --assignee-object-id "$APP_IDENTITY_PRINCIPAL_ID" \
  --assignee-principal-type ServicePrincipal \
  --role AcrPull \
  --scope "$ACR_ID"

az role assignment create \
  --assignee-object-id "$APP_IDENTITY_PRINCIPAL_ID" \
  --assignee-principal-type ServicePrincipal \
  --role "Key Vault Secrets User" \
  --scope "$KEY_VAULT_ID"
```

## Application examples

This section turns the earlier structure into concrete app-level examples: a minimal frontend, a public/private split, platform service access, storage mounts, and database connectivity.

### Minimal Express frontend

A minimal frontend container can be a small [Express](https://expressjs.com/) server that serves static files and proxies API calls to the internal backend URL.

```javascript
const express = require("express");
const path = require("path");

const app = express();
const port = process.env.PORT || 8080;
const backendBaseUrl = process.env.BACKEND_BASE_URL;

app.use(express.static(path.join(__dirname, "public")));

app.get("/api/health", async (_req, res) => {
  const response = await fetch(`${backendBaseUrl}/health`);
  const body = await response.text();
  res.status(response.status).send(body);
});

app.listen(port, () => {
  console.log(`frontend listening on ${port}`);
});
```

Minimal Dockerfile:

```dockerfile
FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
ENV PORT=8080
EXPOSE 8080
CMD ["node", "server.js"]
```

### Public frontend and private backend

For a frontend/backend split:

- enable external ingress on the frontend app
- enable internal ingress on the backend app
- place the environment in a [virtual network](https://learn.microsoft.com/azure/container-apps/vnet-custom)
- keep database and private endpoints in private subnets
- use private DNS for private platform endpoints when needed

For this example, the VNet layout is:

- `vnet-aca-demo`: shared virtual network for the application platform
- `snet-aca-infra`: subnet delegated to the Container Apps environment infrastructure
- `snet-private-endpoints`: subnet for private endpoints such as Key Vault and Storage
- `snet-postgres`: delegated subnet for PostgreSQL private access

The separation matters because the Container Apps environment and private endpoints are different networking objects. The environment needs its own infrastructure subnet, while private endpoints for Key Vault, Blob, or Files are placed in a private-endpoints subnet in the same VNet.

The first VNet example creates only the subnets needed to explain the environment and private endpoint split. The later end-to-end deployment example adds `snet-postgres` to the same VNet when the PostgreSQL server is introduced.

Example VNet setup:

```bash
az network vnet create \
  --resource-group rg-aca-demo \
  --name vnet-aca-demo \
  --location westeurope \
  --address-prefixes 10.20.0.0/16 \
  --subnet-name snet-aca-infra \
  --subnet-prefixes 10.20.0.0/23

az network vnet subnet create \
  --resource-group rg-aca-demo \
  --vnet-name vnet-aca-demo \
  --name snet-private-endpoints \
  --address-prefixes 10.20.2.0/24

az network vnet subnet update \
  --resource-group rg-aca-demo \
  --vnet-name vnet-aca-demo \
  --name snet-private-endpoints \
  --disable-private-endpoint-network-policies true

ACA_INFRA_SUBNET_ID=$(az network vnet subnet show \
  --resource-group rg-aca-demo \
  --vnet-name vnet-aca-demo \
  --name snet-aca-infra \
  --query id \
  --output tsv)
```

The Container Apps environment can then be created on `snet-aca-infra`, while later private endpoint examples use `snet-private-endpoints` and PostgreSQL private access uses `snet-postgres`.

Example ingress settings:

```yaml
frontend:
  configuration:
    ingress:
      external: true
      targetPort: 8080
backend:
  configuration:
    ingress:
      external: false
      targetPort: 8080
```

The backend can then be called by its internal Container Apps endpoint from the frontend or from other apps in the same environment.

The exact backend URL is environment-specific. Treat it as deployment-time configuration, not as a hardcoded string pattern.

Internal ingress and private networking are related but different concepts:

- **internal ingress** means the app is reachable only inside the Container Apps environment boundary
- **private endpoint / VNet access** means the app can reach private Azure service endpoints such as Key Vault, Storage, or PostgreSQL

An app can use internal ingress without using private endpoints, and it can use private endpoints even though the app itself is not exposed publicly. In this example, `backend-app` uses both: internal ingress for app-to-app traffic and private network paths for platform services.

### Custom domain and TLS

For public HTTP traffic, use [custom domains and managed certificates](https://learn.microsoft.com/azure/container-apps/custom-domains-managed-certificates) or bring your own certificate. The usual flow is:

1. create the container app with external ingress
2. create DNS records for the domain
3. bind the custom domain to the app
4. attach a managed certificate or uploaded certificate
5. route traffic over HTTPS

Typical DNS records:

- `CNAME` from `app.example.com` to the Container Apps endpoint for subdomains
- `TXT` record for domain validation
- apex-domain handling through supported DNS patterns or a fronting service when needed

For an uploaded certificate on the public `frontend-app`, a practical flow is:

1. read the default Container Apps hostname for `frontend-app`
2. create the public DNS records for `app.example.com`
3. upload the certificate into `aca-env-demo`
4. bind the hostname and certificate to `frontend-app`

Example Azure CLI flow with a `.pfx` certificate:

```bash
FRONTEND_FQDN=$(az containerapp show \
  --name frontend-app \
  --resource-group rg-aca-demo \
  --query properties.configuration.ingress.fqdn \
  --output tsv)

az network dns record-set cname set-record \
  --resource-group rg-dns-demo \
  --zone-name example.com \
  --record-set-name app \
  --cname "$FRONTEND_FQDN"

az network dns record-set txt add-record \
  --resource-group rg-dns-demo \
  --zone-name example.com \
  --record-set-name asuid.app \
  --value "<domain-validation-id>"

az containerapp env certificate upload \
  --resource-group rg-aca-demo \
  --name aca-env-demo \
  --certificate-file .\certs\app-example-com.pfx \
  --certificate-password "<pfx-password>"

az containerapp hostname bind \
  --resource-group rg-aca-demo \
  --name frontend-app \
  --hostname app.example.com \
  --environment aca-env-demo \
  --certificate app-example-com
```

In this flow, the uploaded certificate lives on the Container Apps environment and the hostname binding lives on the app. The DNS records point the public name at the app ingress, while the certificate provides the TLS material used for that hostname.

If multiple public apps share one entry point, place [Azure Front Door](https://learn.microsoft.com/azure/frontdoor/front-door-overview) or [Application Gateway](https://learn.microsoft.com/azure/application-gateway/overview) in front and let that edge layer decide which Container App receives the request.

Typical patterns:

- **host-based routing**: `app.example.com` goes to `frontend-app`, while `api.example.com` goes to another public app
- **path-based routing**: `example.com/` goes to `frontend-app`, while `example.com/api/*` goes to a public API app

That pattern is useful when:

- several public apps should appear under one domain family
- TLS certificates and WAF policy should be managed at one shared edge
- the Container Apps stay as independent backends while the edge service owns the public routing table

In that topology, Front Door or Application Gateway becomes the public entry point. Each public Container App stays a backend target, and direct app hostnames can be left as platform hostnames or used only for validation and operations.

### Access to Key Vault

Use a [managed identity](https://learn.microsoft.com/azure/container-apps/managed-identity) for the container app and grant it access to [Key Vault](https://learn.microsoft.com/azure/key-vault/general/overview). Container Apps also supports [Key Vault references for secrets](https://learn.microsoft.com/azure/container-apps/manage-secrets#reference-secret-from-key-vault).

Typical pattern:

- precreate a user-assigned identity or enable a system-assigned identity
- grant `Key Vault Secrets User` or equivalent data-plane access
- reference secrets from Key Vault or fetch them in application code

The usual setup flow is:

1. create or choose the managed identity
2. grant that identity access to the vault
3. store the secret in Key Vault
4. reference the secret from the container app configuration

The same shared user-assigned identity can be used for both ACR pulls and Key Vault references when both apps need the same access boundary.

Example with the `uami-aca-demo` identity:

```bash
APP_IDENTITY_ID=$(az identity show \
  --name uami-aca-demo \
  --resource-group rg-aca-demo \
  --query id \
  --output tsv)

az keyvault secret set \
  --vault-name my-kv \
  --name postgres-admin-password \
  --value "<postgres-admin-password>"

az containerapp secret set \
  --name backend-app \
  --resource-group rg-aca-demo \
  --secrets postgres-admin-password="keyvaultref:https://my-kv.vault.azure.net/secrets/postgres-admin-password,identityref:${APP_IDENTITY_ID}"
```

With this pattern, the secret value stays in Key Vault. The container app stores a reference to the secret URI plus the user-assigned identity resource ID to use when resolving it.

Example secret reference:

```yaml
configuration:
  secrets:
    - name: postgres-admin-password
      keyVaultUrl: https://my-kv.vault.azure.net/secrets/postgres-admin-password
      identity: /subscriptions/.../resourceGroups/rg-app/providers/Microsoft.ManagedIdentity/userAssignedIdentities/uami-aca-demo
```

### Access to Azure Storage

For [Azure Storage](https://learn.microsoft.com/azure/storage/common/storage-account-overview), use managed identity where the SDK supports it. Grant roles such as:

- `Storage Blob Data Contributor`
- `Storage Queue Data Contributor`
- `Storage Table Data Contributor`

When storage must stay private:

- use a private endpoint for the storage account
- link the required [private DNS zone](https://learn.microsoft.com/azure/private-link/private-endpoint-dns)
- place the Container Apps environment in a VNet that can resolve and reach that endpoint

The same private endpoint model also applies to Key Vault. The Container Apps environment stays in a VNet, the target service gets a private endpoint in that network, and a private DNS zone resolves the public service hostname to the private IP.

Example setup for Key Vault and Blob Storage private access:

```bash
az network private-dns zone create \
  --resource-group rg-aca-demo \
  --name privatelink.vaultcore.azure.net

az network private-dns zone create \
  --resource-group rg-aca-demo \
  --name privatelink.blob.core.windows.net

az network private-dns link vnet create \
  --resource-group rg-aca-demo \
  --zone-name privatelink.vaultcore.azure.net \
  --name link-kv \
  --virtual-network vnet-aca-demo \
  --registration-enabled false

az network private-dns link vnet create \
  --resource-group rg-aca-demo \
  --zone-name privatelink.blob.core.windows.net \
  --name link-blob \
  --virtual-network vnet-aca-demo \
  --registration-enabled false

KEY_VAULT_ID=$(az keyvault show \
  --name my-kv \
  --resource-group rg-aca-demo \
  --query id \
  --output tsv)

STORAGE_ID=$(az storage account show \
  --name stacademo123 \
  --resource-group rg-aca-demo \
  --query id \
  --output tsv)

az network private-endpoint create \
  --resource-group rg-aca-demo \
  --name pe-kv \
  --vnet-name vnet-aca-demo \
  --subnet snet-private-endpoints \
  --private-connection-resource-id "$KEY_VAULT_ID" \
  --group-id vault \
  --connection-name pe-kv-conn

az network private-endpoint dns-zone-group create \
  --resource-group rg-aca-demo \
  --endpoint-name pe-kv \
  --name kv-zone-group \
  --private-dns-zone privatelink.vaultcore.azure.net \
  --zone-name kv

az network private-endpoint create \
  --resource-group rg-aca-demo \
  --name pe-blob \
  --vnet-name vnet-aca-demo \
  --subnet snet-private-endpoints \
  --private-connection-resource-id "$STORAGE_ID" \
  --group-id blob \
  --connection-name pe-blob-conn

az network private-endpoint dns-zone-group create \
  --resource-group rg-aca-demo \
  --endpoint-name pe-blob \
  --name blob-zone-group \
  --private-dns-zone privatelink.blob.core.windows.net \
  --zone-name blob
```

For Azure Files mounts, the storage private endpoint group changes from `blob` to `file`, and the private DNS zone changes from `privatelink.blob.core.windows.net` to `privatelink.file.core.windows.net`.

### Mount Azure Files in the backend app

For shared files, use [Azure Files](https://learn.microsoft.com/azure/storage/files/storage-files-introduction) and mount the share into the backend container. In Container Apps, the storage is defined on the managed environment and then mounted by the app template.

Typical cases:

- uploaded documents shared across replicas
- generated reports written by the backend and read later
- import or export folders processed by workers

The Azure Files flow is different from Blob SDK access. The share is registered on the Container Apps environment with a storage account key, and the app template mounts that registered storage by name.

That split is another important boundary:

- the **managed environment** stores the Azure Files registration
- the **container app** chooses whether to mount that registered storage

Registering `backendfiles` on `aca-env-demo` does not mount it into every app automatically. Each app still opts in through its own `volumes` and `volumeMounts` configuration.

Example setup using the same storage account and VNet objects from the earlier storage section:

```bash
az storage share-rm create \
  --storage-account stacademo123 \
  --resource-group rg-aca-demo \
  --name backendfiles \
  --quota 100

az network private-dns zone create \
  --resource-group rg-aca-demo \
  --name privatelink.file.core.windows.net

az network private-dns link vnet create \
  --resource-group rg-aca-demo \
  --zone-name privatelink.file.core.windows.net \
  --name link-files \
  --virtual-network vnet-aca-demo \
  --registration-enabled false

STORAGE_ID=$(az storage account show \
  --name stacademo123 \
  --resource-group rg-aca-demo \
  --query id \
  --output tsv)

STORAGE_KEY=$(az storage account keys list \
  --account-name stacademo123 \
  --resource-group rg-aca-demo \
  --query "[0].value" \
  --output tsv)

az network private-endpoint create \
  --resource-group rg-aca-demo \
  --name pe-files \
  --vnet-name vnet-aca-demo \
  --subnet snet-private-endpoints \
  --private-connection-resource-id "$STORAGE_ID" \
  --group-id file \
  --connection-name pe-files-conn

az network private-endpoint dns-zone-group create \
  --resource-group rg-aca-demo \
  --endpoint-name pe-files \
  --name files-zone-group \
  --private-dns-zone privatelink.file.core.windows.net \
  --zone-name files

az containerapp env storage set \
  --resource-group rg-aca-demo \
  --name aca-env-demo \
  --storage-name backendfiles \
  --azure-file-account-name stacademo123 \
  --azure-file-account-key "$STORAGE_KEY" \
  --azure-file-share-name backendfiles \
  --access-mode ReadWrite
```

After the environment storage is registered, `backend-app` can mount `backendfiles` in its template.

Example mount target inside the backend container:

```yaml
template:
  containers:
    - name: backend
      image: myacr.azurecr.io/python-backend:2026-09-21
      volumeMounts:
        - volumeName: shared-files
          mountPath: /mnt/shared
  volumes:
    - name: shared-files
      storageType: AzureFile
      storageName: backendfiles
```

The Azure file share itself is still an Azure Storage resource. The backend app then reads and writes files under `/mnt/shared` like a normal filesystem path.

For private access:

- keep the storage account behind a private endpoint when required
- keep the Container Apps environment in a VNet that can reach the storage private endpoint
- store the storage key in a secret when key-based mounting is used
- use Blob or Queue SDK access with managed identity for object or queue operations, and use Azure Files mounts only where a shared filesystem is required

### Access to Azure Database for PostgreSQL

For [Azure Database for PostgreSQL flexible server](https://learn.microsoft.com/azure/postgresql/flexible-server/overview), the private pattern is:

- deploy PostgreSQL with [private access / VNet integration](https://learn.microsoft.com/azure/postgresql/flexible-server/concepts-networking-private)
- place it in a delegated subnet or use the supported private networking model
- keep the backend app in a Container Apps environment connected to the same VNet or a peered VNet
- use private DNS resolution for the database hostname
- keep the frontend app public only at ingress; database access stays backend-only

```mermaid
flowchart LR
    Internet[Internet] --> Frontend[frontend-app external]
    Frontend --> Backend[backend-app internal]
    Backend --> Pg[(PostgreSQL private access)]
    Backend --> Kv[Key Vault private endpoint]
    Backend --> St[Storage private endpoint]
```

The frontend does not need direct database access. Only the backend identity and network path need access to PostgreSQL.

In this model, PostgreSQL Flexible Server uses a delegated subnet rather than a private endpoint. The server name still looks like a normal PostgreSQL Flexible Server hostname, but the linked private DNS zone resolves it to a private address inside `vnet-aca-demo`.

Example setup using the same `vnet-aca-demo` network and `backend-app` service shape:

```bash
az network vnet subnet create \
  --resource-group rg-aca-demo \
  --vnet-name vnet-aca-demo \
  --name snet-postgres \
  --address-prefixes 10.20.3.0/24 \
  --delegations Microsoft.DBforPostgreSQL/flexibleServers

az network private-dns zone create \
  --resource-group rg-aca-demo \
  --name aca-demo.postgres.database.azure.com

az network private-dns link vnet create \
  --resource-group rg-aca-demo \
  --zone-name aca-demo.postgres.database.azure.com \
  --name link-postgres \
  --virtual-network vnet-aca-demo \
  --registration-enabled false

az postgres flexible-server create \
  --resource-group rg-aca-demo \
  --name pg-aca-demo \
  --location westeurope \
  --vnet vnet-aca-demo \
  --subnet snet-postgres \
  --private-dns-zone aca-demo.postgres.database.azure.com \
  --tier Burstable \
  --sku-name Standard_B1ms \
  --storage-size 32 \
  --version 16 \
  --admin-user acaadmin \
  --admin-password "<postgres-admin-password>"

az postgres flexible-server db create \
  --resource-group rg-aca-demo \
  --server-name pg-aca-demo \
  --database-name appdb

az keyvault secret set \
  --vault-name my-kv \
  --name postgres-admin-password \
  --value "<postgres-admin-password>"
```

The backend app can then read:

- host: `pg-aca-demo.postgres.database.azure.com`
- database: `appdb`
- user: `acaadmin`
- password: Key Vault reference such as `postgres-admin-password` or another secret source

## Runtime and operations

This section covers how the apps behave after deployment: internal service discovery, startup dependencies, revisions, observability, health checks, and scaling behavior.

### Internal service discovery

Container Apps provides internal service-to-service communication inside the environment. For multi-app systems, keep service names stable and pass the backend base URL through environment variables or service configuration.

The important boundary is the environment itself. Apps in the same environment can call each other through internal ingress and environment-scoped hostnames. Apps in different environments do not get that same built-in internal routing relationship automatically, even if both environments are connected to VNets.

That is why the example keeps `frontend-app` and `backend-app` in the same `aca-env-demo` environment:

- `frontend-app` reaches `backend-app` over the environment's internal routing path
- `backend-app` reaches private endpoints and PostgreSQL through the environment's shared VNet connectivity
- both apps stay separate deployment units even though they share that environment boundary

Example:

```yaml
env:
  - name: BACKEND_BASE_URL
    value: https://<backend-internal-fqdn>
```

The exact internal hostname depends on the environment and app name. Keep it in configuration or deployment outputs rather than hardcoding it in code.

After `backend-app` is deployed, the internal FQDN can be read with Azure CLI and passed into `frontend-app`:

```bash
BACKEND_FQDN=$(az containerapp show \
  --name backend-app \
  --resource-group rg-aca-demo \
  --query properties.configuration.ingress.fqdn \
  --output tsv)
```

### Startup dependencies between apps

Container Apps does not provide a cross-app startup ordering rule where one app waits for another app to become ready before it starts. Separate apps are deployed and scaled independently.

For cases where the frontend depends on the backend, the usual pattern is:

- deploy or update the backend first
- expose a stable backend health endpoint
- configure the frontend to retry backend connections during startup and at runtime
- fail readiness or return a degraded response until the backend becomes reachable

That means dependency handling usually lives in the deployment flow and in application behavior, not in an environment-level startup dependency setting. The Azure DevOps example later in this post follows that model by updating `backend-app` first, then reading `BACKEND_FQDN`, then updating `frontend-app`.

### Revisions and deployment flow

[Revisions](https://learn.microsoft.com/azure/container-apps/revisions) allow versioned deployments. For HTTP apps, use single revision mode for straightforward cutover or multiple revision mode for controlled traffic splitting.

Typical deployment flow:

1. build Docker images
2. push images to ACR
3. deploy or update the container app revision
4. validate health and logs
5. shift traffic when multiple revisions are used

### Logging, metrics, and Application Insights

Container Apps integrates with [Azure Monitor](https://learn.microsoft.com/azure/azure-monitor/overview) and [Log Analytics](https://learn.microsoft.com/azure/azure-monitor/logs/log-analytics-workspace-overview). For application telemetry, use [Application Insights](https://learn.microsoft.com/azure/azure-monitor/app/app-insights-overview) in the application code.

Typical split:

- platform logs and console output go to Log Analytics
- request traces, dependencies, exceptions, and custom events go to Application Insights

Node.js example for the frontend:

```javascript
const appInsights = require("applicationinsights");

appInsights.setup(process.env.APPLICATIONINSIGHTS_CONNECTION_STRING).start();

const client = appInsights.defaultClient;
client.trackEvent({ name: "frontend-started" });
```

For production, keep the Application Insights connection string in a secret or Key Vault reference rather than in source code.

### Health, scaling, and background work

For HTTP services:

- expose a stable health endpoint
- set realistic startup and readiness behavior
- scale on HTTP concurrency or custom rules

For Container Apps, the practical health model is:

- **startup probe**: gives the container time to boot before normal health checks become strict
- **readiness probe**: decides when the replica is ready to receive traffic
- **liveness probe**: detects a stuck or broken process and lets the platform restart it

The application usually provides lightweight endpoints such as:

- `/healthz` for a basic process check
- `/readyz` for traffic readiness

A readiness endpoint should return success only when the app can serve requests with its required local initialization complete. If the app depends on another service, the readiness response can stay unhealthy or degraded until that dependency is reachable.

Example probe shape in a Container App template:

```yaml
template:
  containers:
    - name: backend
      image: myacrdemo123.azurecr.io/python-backend:2026-09-21
      probes:
        - type: Startup
          httpGet:
            path: /healthz
            port: 8080
          initialDelaySeconds: 5
          periodSeconds: 10
        - type: Readiness
          httpGet:
            path: /readyz
            port: 8080
          initialDelaySeconds: 5
          periodSeconds: 10
        - type: Liveness
          httpGet:
            path: /healthz
            port: 8080
          initialDelaySeconds: 15
          periodSeconds: 30
```

The exact thresholds depend on the application startup time and failure mode. Slow startup usually needs a more tolerant startup probe, while readiness should reflect when the app can actually accept traffic.

For workers:

- disable external ingress
- scale from queue length, events, or [KEDA-based rules](https://learn.microsoft.com/azure/container-apps/scale-app)
- keep long-running background processing outside the frontend app

## Deployment examples

Before running the deployment example, sign in with `az login`, select the target subscription if needed, install the Container Apps extension, and register the required resource providers.

```bash
az extension add --name containerapp --upgrade
az provider register --namespace Microsoft.App
az provider register --namespace Microsoft.OperationalInsights
az provider register --namespace Microsoft.ContainerRegistry
az provider register --namespace Microsoft.KeyVault
az provider register --namespace Microsoft.Storage
az provider register --namespace Microsoft.DBforPostgreSQL
```

### Azure CLI deployment example

A minimal [Azure CLI](https://learn.microsoft.com/cli/azure/what-is-azure-cli) flow for the frontend/backend split is:

The command order follows the dependency chain:

1. create the shared platform resources, network, and shared user-assigned identity
2. grant that identity ACR and Key Vault access
3. create private DNS zones, private endpoints, and PostgreSQL
4. deploy `backend-app` first with the shared identity so its internal FQDN can be read
5. deploy `frontend-app` with the same identity and `BACKEND_BASE_URL`

```bash
az group create -n rg-aca-demo -l westeurope
az acr create -n myacrdemo123 -g rg-aca-demo --sku Basic
az monitor log-analytics workspace create -g rg-aca-demo -n log-aca-demo
az keyvault create \
  --name my-kv \
  --resource-group rg-aca-demo \
  --location westeurope \
  --enable-rbac-authorization true
az identity create \
  --name uami-aca-demo \
  --resource-group rg-aca-demo \
  --location westeurope

WORKSPACE_ID=$(az monitor log-analytics workspace show \
  -g rg-aca-demo \
  -n log-aca-demo \
  --query customerId \
  --output tsv)
WORKSPACE_KEY=$(az monitor log-analytics workspace get-shared-keys \
  -g rg-aca-demo \
  -n log-aca-demo \
  --query primarySharedKey \
  --output tsv)
APP_IDENTITY_ID=$(az identity show \
  --name uami-aca-demo \
  --resource-group rg-aca-demo \
  --query id \
  --output tsv)
APP_IDENTITY_PRINCIPAL_ID=$(az identity show \
  --name uami-aca-demo \
  --resource-group rg-aca-demo \
  --query principalId \
  --output tsv)
ACR_ID=$(az acr show \
  --name myacrdemo123 \
  --resource-group rg-aca-demo \
  --query id \
  --output tsv)
KEY_VAULT_ID=$(az keyvault show \
  --name my-kv \
  --resource-group rg-aca-demo \
  --query id \
  --output tsv)

az role assignment create \
  --assignee-object-id "$APP_IDENTITY_PRINCIPAL_ID" \
  --assignee-principal-type ServicePrincipal \
  --role AcrPull \
  --scope "$ACR_ID"

az role assignment create \
  --assignee-object-id "$APP_IDENTITY_PRINCIPAL_ID" \
  --assignee-principal-type ServicePrincipal \
  --role "Key Vault Secrets User" \
  --scope "$KEY_VAULT_ID"

az network vnet create \
  -g rg-aca-demo \
  -n vnet-aca-demo \
  -l westeurope \
  --address-prefixes 10.20.0.0/16 \
  --subnet-name snet-aca-infra \
  --subnet-prefixes 10.20.0.0/23
az network vnet subnet create \
  -g rg-aca-demo \
  --vnet-name vnet-aca-demo \
  -n snet-private-endpoints \
  --address-prefixes 10.20.2.0/24
az network vnet subnet create \
  -g rg-aca-demo \
  --vnet-name vnet-aca-demo \
  -n snet-postgres \
  --address-prefixes 10.20.3.0/24 \
  --delegations Microsoft.DBforPostgreSQL/flexibleServers
az network vnet subnet update \
  -g rg-aca-demo \
  --vnet-name vnet-aca-demo \
  -n snet-private-endpoints \
  --disable-private-endpoint-network-policies true
ACA_INFRA_SUBNET_ID=$(az network vnet subnet show \
  -g rg-aca-demo \
  --vnet-name vnet-aca-demo \
  -n snet-aca-infra \
  --query id \
  --output tsv)
az containerapp env create \
  -g rg-aca-demo \
  -n aca-env-demo \
  -l westeurope \
  --logs-workspace-id "$WORKSPACE_ID" \
  --logs-workspace-key "$WORKSPACE_KEY" \
  --infrastructure-subnet-resource-id "$ACA_INFRA_SUBNET_ID"

az storage account create -n stacademo123 -g rg-aca-demo -l westeurope --sku Standard_LRS
STORAGE_KEY=$(az storage account keys list \
  --account-name stacademo123 \
  --resource-group rg-aca-demo \
  --query "[0].value" \
  --output tsv)
az storage share-rm create --storage-account stacademo123 -g rg-aca-demo -n backendfiles --quota 100
az containerapp env storage set \
  -g rg-aca-demo \
  -n aca-env-demo \
  --storage-name backendfiles \
  --azure-file-account-name stacademo123 \
  --azure-file-account-key "$STORAGE_KEY" \
  --azure-file-share-name backendfiles \
  --access-mode ReadWrite

az keyvault secret set \
  --vault-name my-kv \
  --name postgres-admin-password \
  --value "<postgres-admin-password>"

az network private-dns zone create \
  --resource-group rg-aca-demo \
  --name privatelink.vaultcore.azure.net

az network private-dns zone create \
  --resource-group rg-aca-demo \
  --name privatelink.blob.core.windows.net

az network private-dns zone create \
  --resource-group rg-aca-demo \
  --name privatelink.file.core.windows.net

az network private-dns link vnet create \
  --resource-group rg-aca-demo \
  --zone-name privatelink.vaultcore.azure.net \
  --name link-kv \
  --virtual-network vnet-aca-demo \
  --registration-enabled false

az network private-dns link vnet create \
  --resource-group rg-aca-demo \
  --zone-name privatelink.blob.core.windows.net \
  --name link-blob \
  --virtual-network vnet-aca-demo \
  --registration-enabled false

az network private-dns link vnet create \
  --resource-group rg-aca-demo \
  --zone-name privatelink.file.core.windows.net \
  --name link-files \
  --virtual-network vnet-aca-demo \
  --registration-enabled false

STORAGE_ID=$(az storage account show \
  --name stacademo123 \
  --resource-group rg-aca-demo \
  --query id \
  --output tsv)

az network private-endpoint create \
  --resource-group rg-aca-demo \
  --name pe-kv \
  --vnet-name vnet-aca-demo \
  --subnet snet-private-endpoints \
  --private-connection-resource-id "$KEY_VAULT_ID" \
  --group-id vault \
  --connection-name pe-kv-conn

az network private-endpoint dns-zone-group create \
  --resource-group rg-aca-demo \
  --endpoint-name pe-kv \
  --name kv-zone-group \
  --private-dns-zone privatelink.vaultcore.azure.net \
  --zone-name kv

az network private-endpoint create \
  --resource-group rg-aca-demo \
  --name pe-blob \
  --vnet-name vnet-aca-demo \
  --subnet snet-private-endpoints \
  --private-connection-resource-id "$STORAGE_ID" \
  --group-id blob \
  --connection-name pe-blob-conn

az network private-endpoint dns-zone-group create \
  --resource-group rg-aca-demo \
  --endpoint-name pe-blob \
  --name blob-zone-group \
  --private-dns-zone privatelink.blob.core.windows.net \
  --zone-name blob

az network private-endpoint create \
  --resource-group rg-aca-demo \
  --name pe-files \
  --vnet-name vnet-aca-demo \
  --subnet snet-private-endpoints \
  --private-connection-resource-id "$STORAGE_ID" \
  --group-id file \
  --connection-name pe-files-conn

az network private-endpoint dns-zone-group create \
  --resource-group rg-aca-demo \
  --endpoint-name pe-files \
  --name files-zone-group \
  --private-dns-zone privatelink.file.core.windows.net \
  --zone-name files

az network private-dns zone create \
  --resource-group rg-aca-demo \
  --name aca-demo.postgres.database.azure.com

az network private-dns link vnet create \
  --resource-group rg-aca-demo \
  --zone-name aca-demo.postgres.database.azure.com \
  --name link-postgres \
  --virtual-network vnet-aca-demo \
  --registration-enabled false

az postgres flexible-server create \
  --resource-group rg-aca-demo \
  --name pg-aca-demo \
  --location westeurope \
  --vnet vnet-aca-demo \
  --subnet snet-postgres \
  --private-dns-zone aca-demo.postgres.database.azure.com \
  --tier Burstable \
  --sku-name Standard_B1ms \
  --storage-size 32 \
  --version 16 \
  --admin-user acaadmin \
  --admin-password "<postgres-admin-password>"

az postgres flexible-server db create \
  --resource-group rg-aca-demo \
  --server-name pg-aca-demo \
  --database-name appdb

ACA_ENV_ID=$(az containerapp env show \
  --name aca-env-demo \
  --resource-group rg-aca-demo \
  --query id \
  --output tsv)

az containerapp create \
  -g rg-aca-demo \
  -n backend-app \
  --environment aca-env-demo \
  --yaml backend-app.yaml

BACKEND_FQDN=$(az containerapp show \
  --name backend-app \
  --resource-group rg-aca-demo \
  --query properties.configuration.ingress.fqdn \
  --output tsv)

az containerapp create \
  -g rg-aca-demo \
  -n frontend-app \
  --environment aca-env-demo \
  --yaml frontend-app.yaml
```

In this deployment shape, the platform resources are created once:

- resource group
- ACR
- Log Analytics workspace
- Key Vault
- user-assigned identity
- VNet, subnets, private DNS zones, and private endpoints
- Container Apps environment
- storage account, file share, and PostgreSQL server

The container apps are then deployed separately:

- deploy `backend-app` first because `frontend-app` needs its internal FQDN
- deploy `frontend-app` after `BACKEND_FQDN` is known

That separation keeps each app independently deployable. Later image updates can change `backend-app` or `frontend-app` without recreating the shared platform resources.

One practical way to use the YAML files is to keep template copies such as `backend-app.yaml.template` and `frontend-app.yaml.template`, then replace the placeholders before running `az containerapp create`.

Example PowerShell rendering step:

```powershell
(Get-Content .\backend-app.yaml.template -Raw).
  Replace('<aca-env-id>', $ACA_ENV_ID).
  Replace('<uami-resource-id>', $APP_IDENTITY_ID) |
  Set-Content .\backend-app.yaml
```

`backend-app.yaml` is different from the shorter YAML fragments earlier in the post. This one is intended to be saved as a real local file, for example in the current working directory, and then applied with:

```bash
az containerapp create \
  --resource-group rg-aca-demo \
  --name backend-app \
  --environment aca-env-demo \
  --yaml backend-app.yaml
```

The earlier YAML blocks under ingress, secrets, and mounts show only the relevant nested sections. This file brings those pieces together into one complete Container App definition for the backend service.

`backend-app.yaml` can carry the backend-specific configuration in one place:

The `managedEnvironmentId` and identity resource ID are environment-specific. In the CLI flow above, `ACA_ENV_ID` and `APP_IDENTITY_ID` are read before the app is created. Those values can be pasted into the YAML file or rendered into it as part of the deployment script.

```yaml
type: Microsoft.App/containerApps
location: westeurope
identity:
  type: UserAssigned
  userAssignedIdentities:
    <uami-resource-id>: {}
properties:
  managedEnvironmentId: <aca-env-id>
  configuration:
    ingress:
      external: false
      targetPort: 8080
    registries:
      - server: myacrdemo123.azurecr.io
        identity: <uami-resource-id>
    secrets:
      - name: postgres-admin-password
        keyVaultUrl: https://my-kv.vault.azure.net/secrets/postgres-admin-password
        identity: <uami-resource-id>
  template:
    containers:
      - name: backend
        image: myacrdemo123.azurecr.io/python-backend:2026-09-21
        env:
          - name: POSTGRES_HOST
            value: pg-aca-demo.postgres.database.azure.com
          - name: POSTGRES_DB
            value: appdb
          - name: POSTGRES_USER
            value: acaadmin
          - name: POSTGRES_PASSWORD
            secretRef: postgres-admin-password
        volumeMounts:
          - volumeName: shared-files
            mountPath: /mnt/shared
        resources:
          cpu: 0.5
          memory: 1Gi
    volumes:
      - name: shared-files
        storageType: AzureFile
        storageName: backendfiles
    scale:
      minReplicas: 2
      maxReplicas: 10
```

This keeps the same objects used elsewhere in the post:

- `aca-env-demo` for the managed environment
- `uami-aca-demo` for the shared user-assigned identity
- `my-kv` for secret resolution
- `pg-aca-demo` for the PostgreSQL host
- `backendfiles` for the Azure Files mount

For a full deployment, the shared user-assigned identity plus the ACR and Key Vault role assignments shown above complete the platform-side access path for this YAML.

`frontend-app.yaml` can be saved and applied in the same way:

```powershell
(Get-Content .\frontend-app.yaml.template -Raw).
  Replace('<aca-env-id>', $ACA_ENV_ID).
  Replace('<uami-resource-id>', $APP_IDENTITY_ID).
  Replace('<backend-internal-fqdn>', $BACKEND_FQDN) |
  Set-Content .\frontend-app.yaml
```

```bash
az containerapp create \
  --resource-group rg-aca-demo \
  --name frontend-app \
  --environment aca-env-demo \
  --yaml frontend-app.yaml
```

This file is usually rendered after `BACKEND_FQDN` is known, because the frontend passes requests to the backend through that internal URL.

```yaml
type: Microsoft.App/containerApps
location: westeurope
identity:
  type: UserAssigned
  userAssignedIdentities:
    <uami-resource-id>: {}
properties:
  managedEnvironmentId: <aca-env-id>
  configuration:
    ingress:
      external: true
      targetPort: 8080
    registries:
      - server: myacrdemo123.azurecr.io
        identity: <uami-resource-id>
  template:
    containers:
      - name: frontend
        image: myacrdemo123.azurecr.io/node-frontend:2026-09-21
        env:
          - name: BACKEND_BASE_URL
            value: https://<backend-internal-fqdn>
        resources:
          cpu: 0.5
          memory: 1Gi
    scale:
      minReplicas: 2
      maxReplicas: 5
```

Together, the two YAML files map cleanly to the two separately deployed services:

- `backend-app.yaml` defines the private backend app, database settings, Key Vault secret reference, and Azure Files mount
- `frontend-app.yaml` defines the public frontend app and the backend base URL it calls

The shared network, identity, storage, Key Vault, and PostgreSQL resources stay outside those per-app YAML files because they are platform resources rather than one app's template.

### Azure DevOps pipeline for app image delivery

For continuous delivery, a pipeline can build the application images and update the existing Container Apps without recreating the shared platform resources. In that model, Azure DevOps handles:

- build the backend and frontend container images
- push both images to ACR
- update `backend-app` to a new backend image
- read the backend internal FQDN
- update `frontend-app` with the new frontend image and refreshed `BACKEND_BASE_URL`

This pipeline assumes the infrastructure already exists:

- `rg-aca-demo`
- `aca-env-demo`
- `myacrdemo123`
- `backend-app`
- `frontend-app`
- `uami-aca-demo`

Example `azure-pipelines.yml`:

```yaml
trigger:
  branches:
    include:
      - main

pool:
  vmImage: ubuntu-latest

variables:
  azureServiceConnection: sc-aca-demo
  acrName: myacrdemo123
  acrLoginServer: myacrdemo123.azurecr.io
  resourceGroup: rg-aca-demo
  backendAppName: backend-app
  frontendAppName: frontend-app
  backendRepository: python-backend
  frontendRepository: node-frontend
  imageTag: $(Build.BuildId)

stages:
  - stage: Build
    jobs:
      - job: BuildImages
        steps:
          - task: Docker@2
            displayName: Build and push backend image
            inputs:
              command: buildAndPush
              containerRegistry: $(azureServiceConnection)
              repository: $(backendRepository)
              Dockerfile: backend/Dockerfile
              buildContext: backend
              tags: |
                $(imageTag)

          - task: Docker@2
            displayName: Build and push frontend image
            inputs:
              command: buildAndPush
              containerRegistry: $(azureServiceConnection)
              repository: $(frontendRepository)
              Dockerfile: frontend/Dockerfile
              buildContext: frontend
              tags: |
                $(imageTag)

  - stage: Deploy
    dependsOn: Build
    jobs:
      - job: DeployApps
        steps:
          - task: AzureCLI@2
            displayName: Update Container Apps
            inputs:
              azureSubscription: $(azureServiceConnection)
              scriptType: bash
              scriptLocation: inlineScript
              inlineScript: |
                az extension add --name containerapp --upgrade

                az containerapp update \
                  --resource-group "$(resourceGroup)" \
                  --name "$(backendAppName)" \
                  --image "$(acrLoginServer)/$(backendRepository):$(imageTag)"

                BACKEND_FQDN=$(az containerapp show \
                  --resource-group "$(resourceGroup)" \
                  --name "$(backendAppName)" \
                  --query properties.configuration.ingress.fqdn \
                  --output tsv)

                az containerapp update \
                  --resource-group "$(resourceGroup)" \
                  --name "$(frontendAppName)" \
                  --image "$(acrLoginServer)/$(frontendRepository):$(imageTag)" \
                  --set-env-vars BACKEND_BASE_URL="https://${BACKEND_FQDN}"
```

This keeps the application delivery path separate from the infrastructure path. The infrastructure pipeline or template creates the environment, identity, networking, storage, and database resources first. The application pipeline then updates only the container images and app-level runtime settings.

The backend is updated first because the frontend configuration depends on the backend hostname. If a later deployment changes only one service, the same pattern can update just that app instead of redeploying both.

### Bicep deployment example

A minimal [Bicep](https://learn.microsoft.com/azure/azure-resource-manager/bicep/overview) shape can use the same VNet, subnet, ACR, Key Vault, storage, and PostgreSQL objects as the Azure CLI examples:

The secure values stay as parameters because they normally come from a parameter file, a deployment pipeline, or another secret source rather than from the template source itself. The user-assigned identity is created inside the template so the ACR and Key Vault role assignments can be resolved before either app is deployed.

```bicep
param location string = resourceGroup().location
param envName string = 'aca-env-demo'
param frontendName string = 'frontend-app'
param backendName string = 'backend-app'
param appIdentityName string = 'uami-aca-demo'
param vnetName string = 'vnet-aca-demo'
param acaInfraSubnetName string = 'snet-aca-infra'
param privateEndpointsSubnetName string = 'snet-private-endpoints'
param postgresSubnetName string = 'snet-postgres'
param acrName string = 'myacrdemo123'
param acrLoginServer string = 'myacrdemo123.azurecr.io'
param logAnalyticsWorkspaceName string = 'log-aca-demo'
param keyVaultName string = 'my-kv'
param storageAccountName string = 'stacademo123'
param fileShareName string = 'backendfiles'
param kvPrivateDnsZoneName string = 'privatelink.vaultcore.azure.net'
param blobPrivateDnsZoneName string = 'privatelink.blob.core.windows.net'
param filePrivateDnsZoneName string = 'privatelink.file.core.windows.net'
param postgresPrivateDnsZoneName string = 'aca-demo.postgres.database.azure.com'
param postgresServerName string = 'pg-aca-demo'
param postgresAdminUser string = 'acaadmin'
param postgresDbName string = 'appdb'
@secure()
param postgresAdminPassword string

var acaInfraSubnetId = resourceId('Microsoft.Network/virtualNetworks/subnets', vnetName, acaInfraSubnetName)
var privateEndpointsSubnetId = resourceId('Microsoft.Network/virtualNetworks/subnets', vnetName, privateEndpointsSubnetName)
var postgresSubnetId = resourceId('Microsoft.Network/virtualNetworks/subnets', vnetName, postgresSubnetName)

resource vnet 'Microsoft.Network/virtualNetworks@2024-05-01' = {
  name: vnetName
  location: location
  properties: {
    addressSpace: {
      addressPrefixes: [
        '10.20.0.0/16'
      ]
    }
    subnets: [
      {
        name: acaInfraSubnetName
        properties: {
          addressPrefix: '10.20.0.0/23'
          delegations: [
            {
              name: 'aca-delegation'
              properties: {
                serviceName: 'Microsoft.App/environments'
              }
            }
          ]
        }
      }
      {
        name: privateEndpointsSubnetName
        properties: {
          addressPrefix: '10.20.2.0/24'
          privateEndpointNetworkPolicies: 'Disabled'
        }
      }
      {
        name: postgresSubnetName
        properties: {
          addressPrefix: '10.20.3.0/24'
          delegations: [
            {
              name: 'postgres-delegation'
              properties: {
                serviceName: 'Microsoft.DBforPostgreSQL/flexibleServers'
              }
            }
          ]
        }
      }
    ]
  }
}

resource acr 'Microsoft.ContainerRegistry/registries@2023-07-01' = {
  name: acrName
  location: location
  sku: {
    name: 'Basic'
  }
  properties: {}
}

resource logAnalytics 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: logAnalyticsWorkspaceName
  location: location
  properties: {
    sku: {
      name: 'PerGB2018'
    }
    retentionInDays: 30
  }
}

resource appIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: appIdentityName
  location: location
}

resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: storageAccountName
  location: location
  sku: {
    name: 'Standard_LRS'
  }
  kind: 'StorageV2'
}

resource fileService 'Microsoft.Storage/storageAccounts/fileServices@2023-05-01' = {
  name: '${storage.name}/default'
}

resource fileShare 'Microsoft.Storage/storageAccounts/fileServices/shares@2023-05-01' = {
  name: '${storage.name}/default/${fileShareName}'
}

resource keyVault 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: keyVaultName
  location: location
  properties: {
    tenantId: subscription().tenantId
    sku: {
      family: 'A'
      name: 'standard'
    }
    enableRbacAuthorization: true
  }
}

resource postgresAdminPasswordSecret 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = {
  name: '${keyVault.name}/postgres-admin-password'
  properties: {
    value: postgresAdminPassword
  }
}

resource kvZone 'Microsoft.Network/privateDnsZones@2024-06-01' = {
  name: kvPrivateDnsZoneName
  location: 'global'
}

resource blobZone 'Microsoft.Network/privateDnsZones@2024-06-01' = {
  name: blobPrivateDnsZoneName
  location: 'global'
}

resource fileZone 'Microsoft.Network/privateDnsZones@2024-06-01' = {
  name: filePrivateDnsZoneName
  location: 'global'
}

resource postgresZone 'Microsoft.Network/privateDnsZones@2024-06-01' = {
  name: postgresPrivateDnsZoneName
  location: 'global'
}

resource kvLink 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2024-06-01' = {
  name: '${kvZone.name}/link-kv'
  location: 'global'
  properties: {
    virtualNetwork: {
      id: vnet.id
    }
    registrationEnabled: false
  }
}

resource blobLink 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2024-06-01' = {
  name: '${blobZone.name}/link-blob'
  location: 'global'
  properties: {
    virtualNetwork: {
      id: vnet.id
    }
    registrationEnabled: false
  }
}

resource fileLink 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2024-06-01' = {
  name: '${fileZone.name}/link-files'
  location: 'global'
  properties: {
    virtualNetwork: {
      id: vnet.id
    }
    registrationEnabled: false
  }
}

resource postgresLink 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2024-06-01' = {
  name: '${postgresZone.name}/link-postgres'
  location: 'global'
  properties: {
    virtualNetwork: {
      id: vnet.id
    }
    registrationEnabled: false
  }
}

resource managedEnv 'Microsoft.App/managedEnvironments@2024-03-01' = {
  name: envName
  location: location
  properties: {
    appLogsConfiguration: {
      destination: 'log-analytics'
      logAnalyticsConfiguration: {
        customerId: logAnalytics.properties.customerId
        sharedKey: listKeys(logAnalytics.id, logAnalytics.apiVersion).primarySharedKey
      }
    }
    vnetConfiguration: {
      infrastructureSubnetId: acaInfraSubnetId
    }
    storages: [
      {
        name: 'backendfiles'
        azureFile: {
          accountName: storage.name
          accountKey: listKeys(storage.id, storage.apiVersion).keys[0].value
          shareName: fileShareName
          accessMode: 'ReadWrite'
        }
      }
    ]
  }
}

resource postgresServer 'Microsoft.DBforPostgreSQL/flexibleServers@2022-12-01' = {
  name: postgresServerName
  location: location
  sku: {
    name: 'Standard_B1ms'
    tier: 'Burstable'
  }
  properties: {
    version: '16'
    administratorLogin: postgresAdminUser
    administratorLoginPassword: postgresAdminPassword
    storage: {
      storageSizeGB: 32
    }
    network: {
      delegatedSubnetResourceId: postgresSubnetId
      privateDnsZoneArmResourceId: postgresZone.id
    }
  }
}

resource postgresDatabase 'Microsoft.DBforPostgreSQL/flexibleServers/databases@2022-12-01' = {
  name: '${postgresServer.name}/${postgresDbName}'
}

resource keyVaultPrivateEndpoint 'Microsoft.Network/privateEndpoints@2024-05-01' = {
  name: 'pe-kv'
  location: location
  properties: {
    subnet: {
      id: privateEndpointsSubnetId
    }
    privateLinkServiceConnections: [
      {
        name: 'pe-kv-conn'
        properties: {
          privateLinkServiceId: keyVault.id
          groupIds: [
            'vault'
          ]
        }
      }
    ]
  }
}

resource kvZoneGroup 'Microsoft.Network/privateEndpoints/privateDnsZoneGroups@2024-05-01' = {
  name: '${keyVaultPrivateEndpoint.name}/default'
  properties: {
    privateDnsZoneConfigs: [
      {
        name: 'kv'
        properties: {
          privateDnsZoneId: kvZone.id
        }
      }
    ]
  }
}

resource blobPrivateEndpoint 'Microsoft.Network/privateEndpoints@2024-05-01' = {
  name: 'pe-blob'
  location: location
  properties: {
    subnet: {
      id: privateEndpointsSubnetId
    }
    privateLinkServiceConnections: [
      {
        name: 'pe-blob-conn'
        properties: {
          privateLinkServiceId: storage.id
          groupIds: [
            'blob'
          ]
        }
      }
    ]
  }
}

resource blobZoneGroup 'Microsoft.Network/privateEndpoints/privateDnsZoneGroups@2024-05-01' = {
  name: '${blobPrivateEndpoint.name}/default'
  properties: {
    privateDnsZoneConfigs: [
      {
        name: 'blob'
        properties: {
          privateDnsZoneId: blobZone.id
        }
      }
    ]
  }
}

resource filePrivateEndpoint 'Microsoft.Network/privateEndpoints@2024-05-01' = {
  name: 'pe-files'
  location: location
  properties: {
    subnet: {
      id: privateEndpointsSubnetId
    }
    privateLinkServiceConnections: [
      {
        name: 'pe-files-conn'
        properties: {
          privateLinkServiceId: storage.id
          groupIds: [
            'file'
          ]
        }
      }
    ]
  }
}

resource fileZoneGroup 'Microsoft.Network/privateEndpoints/privateDnsZoneGroups@2024-05-01' = {
  name: '${filePrivateEndpoint.name}/default'
  properties: {
    privateDnsZoneConfigs: [
      {
        name: 'files'
        properties: {
          privateDnsZoneId: fileZone.id
        }
      }
    ]
  }
}

resource frontend 'Microsoft.App/containerApps@2024-03-01' = {
  name: frontendName
  location: location
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: {
      '${appIdentity.id}': {}
    }
  }
  properties: {
    managedEnvironmentId: managedEnv.id
    configuration: {
      ingress: {
        external: true
        targetPort: 8080
      }
      registries: [
        {
          server: acrLoginServer
          identity: appIdentity.id
        }
      ]
    }
    template: {
      containers: [
        {
          name: 'frontend'
          image: '${acrLoginServer}/node-frontend:2026-09-21'
          env: [
            {
              name: 'BACKEND_BASE_URL'
              value: 'https://${backend.properties.configuration.ingress.fqdn}'
            }
          ]
          resources: {
            cpu: json('0.5')
            memory: '1Gi'
          }
        }
      ]
      scale: {
        minReplicas: 2
        maxReplicas: 5
      }
    }
  }
}

resource backend 'Microsoft.App/containerApps@2024-03-01' = {
  name: backendName
  location: location
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: {
      '${appIdentity.id}': {}
    }
  }
  properties: {
    managedEnvironmentId: managedEnv.id
    configuration: {
      ingress: {
        external: false
        targetPort: 8080
      }
      registries: [
        {
          server: acrLoginServer
          identity: appIdentity.id
        }
      ]
      secrets: [
        {
          name: 'postgres-admin-password'
          keyVaultUrl: '${keyVault.properties.vaultUri}secrets/postgres-admin-password'
          identity: appIdentity.id
        }
      ]
    }
    template: {
      containers: [
        {
          name: 'backend'
          image: '${acrLoginServer}/python-backend:2026-09-21'
          env: [
            {
              name: 'POSTGRES_HOST'
              value: '${postgresServer.name}.postgres.database.azure.com'
            }
            {
              name: 'POSTGRES_DB'
              value: postgresDbName
            }
            {
              name: 'POSTGRES_USER'
              value: postgresAdminUser
            }
            {
              name: 'POSTGRES_PASSWORD'
              secretRef: 'postgres-admin-password'
            }
          ]
          volumeMounts: [
            {
              volumeName: 'shared-files'
              mountPath: '/mnt/shared'
            }
          ]
          resources: {
            cpu: json('0.5')
            memory: '1Gi'
          }
        }
      ]
      volumes: [
        {
          name: 'shared-files'
          storageType: 'AzureFile'
          storageName: 'backendfiles'
        }
      ]
      scale: {
        minReplicas: 2
        maxReplicas: 10
      }
    }
  }
}

resource acrPullSharedIdentity 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(acr.id, appIdentity.id, 'AcrPull')
  scope: acr
  properties: {
    principalId: appIdentity.properties.principalId
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '7f951dda-4ed3-4680-a7ca-43fe172d538d')
    principalType: 'ServicePrincipal'
  }
}

resource kvSecretsUserSharedIdentity 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(keyVault.id, appIdentity.id, 'KeyVaultSecretsUser')
  scope: keyVault
  properties: {
    principalId: appIdentity.properties.principalId
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '4633458b-17de-408a-b874-0445c86b69e6')
    principalType: 'ServicePrincipal'
  }
}
```

This example now matches the earlier CLI examples for `uami-aca-demo`, `vnet-aca-demo`, `snet-aca-infra`, `snet-private-endpoints`, `snet-postgres`, `stacademo123`, `my-kv`, `pg-aca-demo`, and `backendfiles`. It includes the shared user-assigned identity, Log Analytics, ACR, Key Vault, Blob/File private DNS and private endpoints, the VNet-connected environment, the Azure Files mount, and the key ACR and Key Vault role assignments. Custom domains, certificates, and extra application configuration still follow the same pattern but are omitted to keep the snippet bounded.

A minimal `.bicepparam` file for this example can pass the environment-specific values:

```bicep
using './main.bicep'

param location = 'westeurope'
param postgresAdminPassword = '<postgres-admin-password>'
```

### Terraform deployment example

A minimal [Terraform](https://developer.hashicorp.com/terraform/docs) shape can provision the resource group, Container Apps environment, and both apps. The AzureRM provider documents [Container Apps resources](https://registry.terraform.io/providers/hashicorp/azurerm/latest/docs/resources/container_app) and [managed environments](https://registry.terraform.io/providers/hashicorp/azurerm/latest/docs/resources/container_app_environment).

```hcl
provider "azurerm" {
  features {}
}

variable "backend_base_url" {
  type = string
}

resource "azurerm_resource_group" "main" {
  name     = "rg-aca-demo"
  location = "westeurope"
}

resource "azurerm_log_analytics_workspace" "main" {
  name                = "log-aca-demo"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  sku                 = "PerGB2018"
  retention_in_days   = 30
}

resource "azurerm_user_assigned_identity" "app" {
  name                = "uami-aca-demo"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
}

resource "azurerm_storage_account" "main" {
  name                     = "stacademo123"
  resource_group_name      = azurerm_resource_group.main.name
  location                 = azurerm_resource_group.main.location
  account_tier             = "Standard"
  account_replication_type = "LRS"
}

resource "azurerm_storage_share" "backend" {
  name                 = "backendfiles"
  storage_account_name = azurerm_storage_account.main.name
  quota                = 100
}

resource "azurerm_container_app_environment_storage" "backend" {
  name                         = "backendfiles"
  container_app_environment_id = azurerm_container_app_environment.main.id
  account_name                 = azurerm_storage_account.main.name
  share_name                   = azurerm_storage_share.backend.name
  access_key                   = azurerm_storage_account.main.primary_access_key
  access_mode                  = "ReadWrite"
}

resource "azurerm_container_app_environment" "main" {
  name                       = "aca-env-demo"
  location                   = azurerm_resource_group.main.location
  resource_group_name        = azurerm_resource_group.main.name
  log_analytics_workspace_id = azurerm_log_analytics_workspace.main.id
}

resource "azurerm_container_app" "frontend" {
  name                         = "frontend-app"
  container_app_environment_id = azurerm_container_app_environment.main.id
  resource_group_name          = azurerm_resource_group.main.name
  revision_mode                = "Single"

  identity {
    type         = "UserAssigned"
    identity_ids = [azurerm_user_assigned_identity.app.id]
  }

  registry {
    server   = "myacrdemo123.azurecr.io"
    identity = azurerm_user_assigned_identity.app.id
  }

  ingress {
    external_enabled = true
    target_port      = 8080
    traffic_weight {
      latest_revision = true
      percentage      = 100
    }
  }

  template {
    min_replicas = 2
    max_replicas = 5

    container {
      name   = "frontend"
      image  = "myacrdemo123.azurecr.io/node-frontend:2026-09-21"
      cpu    = 0.5
      memory = "1Gi"

      env {
        name  = "BACKEND_BASE_URL"
        value = var.backend_base_url
      }
    }
  }
}

resource "azurerm_container_app" "backend" {
  name                         = "backend-app"
  container_app_environment_id = azurerm_container_app_environment.main.id
  resource_group_name          = azurerm_resource_group.main.name
  revision_mode                = "Single"

  identity {
    type         = "UserAssigned"
    identity_ids = [azurerm_user_assigned_identity.app.id]
  }

  registry {
    server   = "myacrdemo123.azurecr.io"
    identity = azurerm_user_assigned_identity.app.id
  }

  ingress {
    external_enabled = false
    target_port      = 8080
    traffic_weight {
      latest_revision = true
      percentage      = 100
    }
  }

  template {
    min_replicas = 2
    max_replicas = 10

    container {
      name   = "backend"
      image  = "myacrdemo123.azurecr.io/python-backend:2026-09-21"
      cpu    = 0.5
      memory = "1Gi"

      volume_mounts {
        name = "shared-files"
        path = "/mnt/shared"
      }
    }

    volume {
      name         = "shared-files"
      storage_name = azurerm_container_app_environment_storage.backend.name
      storage_type = "AzureFile"
    }
  }
}
```

This Terraform example keeps the same shared-identity idea as the CLI and Bicep sections. `backend_base_url` is an input because the frontend usually depends on a backend hostname or output discovered earlier in the deployment flow. Production Terraform usually also includes ACR, role assignments, VNet integration, private DNS, Key Vault, Storage, PostgreSQL, and monitoring resources.

## Design guidance

This section collects the design rules that tie the earlier examples together: what a typical deployment shape looks like, which boundaries to keep separate, and how to think about revisions, secrets, and identities.

### Example deployment shape

A practical layout for the example system is:

- one Container Apps environment in a VNet
- one public `frontend-app`
- one private `backend-app`
- one private `worker-app`
- one ACR registry
- one Key Vault
- one storage account with private endpoint
- one PostgreSQL flexible server with private networking
- one Log Analytics workspace
- one Application Insights resource
- optional Front Door for global HTTPS entry

### Separation boundaries

Keep these as separate container apps instead of separate containers in one replica when they need different:

- scaling behavior
- ingress exposure
- revision rollout timing
- identity or secret scope
- CPU and memory sizing
- failure isolation

Use multiple containers in one app only when they must stay tightly coupled in the same replica.

### Revision flow and traffic model

For HTTP apps, revisions are the rollout boundary:

- a new image or template change creates a new revision
- single revision mode sends all traffic to the latest active revision
- multiple revision mode can split traffic between revisions

A useful reading rule is:

- **app** answers what service this is
- **revision** answers which version is serving traffic
- **replica** answers how many running copies exist

### Secrets and identities

Keep these concerns separate:

- use **secrets** for values the platform injects into the app
- use **Key Vault references** when the secret source should stay outside the app definition
- use **managed identity** when the application or platform must authenticate to Azure services

Example split:

- ACR image pull: managed identity with `AcrPull`
- Key Vault secret access: managed identity plus Key Vault data-plane role
- application connection string: secret or Key Vault reference
- Blob or Queue access from code: managed identity through the Azure SDK

## Common troubleshooting and debugging tips

When a deployment does not behave as expected, the fastest checks are usually:

- confirm the app revision and provisioning state
- confirm the image tag that was actually deployed
- inspect container logs and system events
- verify ingress mode, target port, and probe paths
- verify identity, role assignments, DNS resolution, and private network reachability

Typical failure patterns:

| Symptom | Common cause | First checks |
|---|---|---|
| app revision fails to start | wrong image, wrong command, missing env var, probe failure | container logs, revision status, image name and tag, probe paths |
| image pull fails | missing `AcrPull`, wrong registry identity, wrong image reference | app identity, ACR role assignment, `registries` section, image path |
| frontend cannot call backend | wrong internal FQDN, backend not ready, backend ingress mismatch | `BACKEND_BASE_URL`, backend ingress mode, backend health/readiness |
| Key Vault reference fails | wrong identity, missing `Key Vault Secrets User`, wrong secret URI | app identity, Key Vault role assignment, secret name, secret URI |
| storage access fails | missing private DNS, wrong private endpoint group, missing role or wrong key | storage private endpoint, DNS zone link, SDK role assignment, Azure Files key |
| PostgreSQL connection fails | wrong subnet/DNS/private access setup, wrong hostname, secret mismatch | PostgreSQL private DNS zone, delegated subnet, hostname, username, password secret |

Useful Azure CLI checks:

```bash
az containerapp show \
  --resource-group rg-aca-demo \
  --name backend-app \
  --output yaml

az containerapp revision list \
  --resource-group rg-aca-demo \
  --name backend-app \
  --output table

az containerapp logs show \
  --resource-group rg-aca-demo \
  --name backend-app \
  --follow
```

For networking issues, separate the problem into layers:

1. can the app start its own process and listen on the expected port
2. can the app resolve the target hostname
3. can the environment reach the private endpoint or database over the VNet path
4. does the identity have the required authorization after the network path works

That order helps avoid mixing runtime, DNS, network, and authorization failures into one investigation.

## Summary

Azure Container Apps fits a split-service deployment where each service is packaged as a container image and deployed independently. A public frontend app can terminate HTTPS with a custom domain, while a private backend app stays on internal ingress inside a VNet-connected environment. Managed identities provide access to ACR, Key Vault, Storage, and PostgreSQL-related secrets or endpoints. Log Analytics and Application Insights cover platform and application observability, and revisions provide controlled deployment updates.
