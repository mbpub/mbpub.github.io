<!-- tags: azure, container-apps, containers, postgres -->
# Azure Container Apps

[Azure Container Apps](https://learn.microsoft.com/azure/container-apps/overview) runs containerized applications without managing Kubernetes nodes directly. It supports HTTP services, background workers, revisions, autoscaling, [custom domains and certificates](https://learn.microsoft.com/azure/container-apps/custom-domains-certificates), [managed identities](https://learn.microsoft.com/azure/container-apps/managed-identity), [virtual network integration](https://learn.microsoft.com/azure/container-apps/vnet-custom), and [Azure Monitor / Application Insights](https://learn.microsoft.com/azure/container-apps/log-monitoring).

A common split is:

- one public frontend container app
- one private backend container app
- one or more worker container apps for background processing
- shared platform services such as [Azure Container Registry](https://learn.microsoft.com/azure/container-registry/container-registry-intro), [Key Vault](https://learn.microsoft.com/azure/key-vault/general/overview), [Azure Storage](https://learn.microsoft.com/azure/storage/common/storage-account-overview), and [Azure Database for PostgreSQL flexible server](https://learn.microsoft.com/azure/postgresql/flexible-server/overview)

## Quick mental model

| Concept | Meaning | Typical rule |
|---|---|---|
| managed environment | shared Container Apps runtime boundary | use one environment for apps that share network, logging, and internal communication boundaries |
| container app | one independently deployed service | use one app per service with its own ingress, identity, scale, and revision lifecycle |
| revision | versioned snapshot of one container app configuration | use for rollout, rollback, and traffic shifting |
| replica | running instance of one revision | use scaling to change replica count, not app structure |
| ingress | HTTP entry for a container app | use external ingress for public entry, internal ingress for environment-only access |
| secret | configuration value stored in the app configuration | use for connection strings, keys, and Key Vault references |
| managed identity | Azure AD identity for the app | use for ACR pulls and access to Key Vault, Storage, and other Azure services |

### Environment, app, revision, and replica

These boundaries are the most important Container Apps concepts to keep separate:

- **environment**: shared hosting boundary for multiple container apps
- **app**: one independently configured service inside that environment
- **revision**: one version of an app's template and configuration
- **replica**: one running copy of a revision

Read the scaling model as:

1. deploy a container app
2. create one revision from its current image and template
3. run one or more replicas of that revision
4. create a new revision when the app definition changes

That means:

- several services usually means several **apps**
- rollout versions usually means several **revisions**
- more capacity usually means more **replicas**

### Request flow in one view

For the frontend/backend example:

1. the browser reaches the frontend app through external ingress
2. the frontend calls the backend through the backend app's internal ingress address
3. the backend uses managed identity and private networking for Key Vault, Storage, and PostgreSQL
4. workers process background tasks without public ingress

The public boundary is the frontend ingress. Database and secret access stay behind the backend and worker boundaries.

## Application shape

### Example application layout

Assume an application split into:

- `frontend`: public [Node.js](https://nodejs.org/en) [Express](https://expressjs.com/) app in Docker, image stored in ACR
- `backend`: private Python HTTP API, image stored in ACR
- `worker`: background processor, image stored in ACR

In [Azure Container Apps environments](https://learn.microsoft.com/azure/container-apps/environment), these are usually deployed as separate container apps. Separate apps have their own ingress, scaling rules, revision history, secrets, and identity.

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

### Images in Azure Container Registry

Use [Azure Container Registry](https://learn.microsoft.com/azure/container-registry/container-registry-intro) for application images. Container Apps can pull from ACR with admin credentials, registry username/password secrets, or a [managed identity](https://learn.microsoft.com/azure/container-apps/managed-identity-image-pull). Managed identity keeps registry access out of application configuration.

Example registry section:

```yaml
configuration:
  registries:
    - server: myacr.azurecr.io
      identity: system
```

The container app identity then needs the `AcrPull` role on the registry.

## Application examples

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

If multiple public apps share one entry point, place [Azure Front Door](https://learn.microsoft.com/azure/frontdoor/front-door-overview) or [Application Gateway](https://learn.microsoft.com/azure/application-gateway/overview) in front and route by host or path.

### Access to Key Vault

Use a [managed identity](https://learn.microsoft.com/azure/container-apps/managed-identity) for the container app and grant it access to [Key Vault](https://learn.microsoft.com/azure/key-vault/general/overview). Container Apps also supports [Key Vault references for secrets](https://learn.microsoft.com/azure/container-apps/manage-secrets#reference-secret-from-key-vault).

Typical pattern:

- enable system-assigned or user-assigned identity
- grant `Key Vault Secrets User` or equivalent data-plane access
- reference secrets from Key Vault or fetch them in application code

Example secret reference:

```yaml
configuration:
  secrets:
    - name: db-password
      keyVaultUrl: https://my-kv.vault.azure.net/secrets/db-password
      identity: system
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

### Mount Azure Files in the backend app

For shared files, use [Azure Files](https://learn.microsoft.com/azure/storage/files/storage-files-introduction) and mount the share into the backend container. In Container Apps, the storage is defined on the managed environment and then mounted by the app template.

Typical cases:

- uploaded documents shared across replicas
- generated reports written by the backend and read later
- import or export folders processed by workers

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

## Runtime and operations

### Internal service discovery

Container Apps provides internal service-to-service communication inside the environment. For multi-app systems, keep service names stable and pass the backend base URL through environment variables or service configuration.

Example:

```yaml
env:
  - name: BACKEND_BASE_URL
    value: https://<backend-internal-fqdn>
```

The exact internal hostname depends on the environment and app name. Keep it in configuration or deployment outputs rather than hardcoding it in code.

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

For workers:

- disable external ingress
- scale from queue length, events, or [KEDA-based rules](https://learn.microsoft.com/azure/container-apps/scale-app)
- keep long-running background processing outside the frontend app

## Deployment examples

### Azure CLI deployment example

A minimal [Azure CLI](https://learn.microsoft.com/cli/azure/what-is-azure-cli) flow for the frontend/backend split is:

```bash
az group create -n rg-aca-demo -l westeurope
az acr create -n myacrdemo123 -g rg-aca-demo --sku Basic
az monitor log-analytics workspace create -g rg-aca-demo -n log-aca-demo
az containerapp env create \
  -g rg-aca-demo \
  -n aca-env-demo \
  -l westeurope \
  --logs-workspace-id <workspace-id> \
  --logs-workspace-key <workspace-key>

az containerapp create \
  -g rg-aca-demo \
  -n frontend-app \
  --environment aca-env-demo \
  --image myacrdemo123.azurecr.io/node-frontend:2026-09-21 \
  --target-port 8080 \
  --ingress external \
  --registry-server myacrdemo123.azurecr.io \
  --min-replicas 2 \
  --max-replicas 5 \
  --env-vars BACKEND_BASE_URL=https://<backend-internal-fqdn>

az storage account create -n stacademo123 -g rg-aca-demo -l westeurope --sku Standard_LRS
az storage share-rm create --storage-account stacademo123 -g rg-aca-demo -n backendfiles --quota 100
az containerapp env storage set \
  -g rg-aca-demo \
  -n aca-env-demo \
  --storage-name backendfiles \
  --azure-file-account-name stacademo123 \
  --azure-file-account-key <storage-key> \
  --azure-file-share-name backendfiles \
  --access-mode ReadWrite

az containerapp create \
  -g rg-aca-demo \
  -n backend-app \
  --environment aca-env-demo \
  --image myacrdemo123.azurecr.io/python-backend:2026-09-21 \
  --target-port 8080 \
  --ingress internal \
  --registry-server myacrdemo123.azurecr.io \
  --min-replicas 2 \
  --max-replicas 10 \
  --yaml backend-app.yaml
```

The backend YAML can then include the Azure Files volume mount:

```yaml
properties:
  template:
    containers:
      - name: backend
        image: myacrdemo123.azurecr.io/python-backend:2026-09-21
        volumeMounts:
          - volumeName: shared-files
            mountPath: /mnt/shared
    volumes:
      - name: shared-files
        storageType: AzureFile
        storageName: backendfiles
```

For production, add managed identity, VNet integration, secrets, registry role assignments, and private endpoints before deploying the application images.

### Bicep deployment example

A minimal [Bicep](https://learn.microsoft.com/azure/azure-resource-manager/bicep/overview) shape for one environment and two apps is:

```bicep
param location string = resourceGroup().location
param envName string = 'aca-env-demo'
param frontendName string = 'frontend-app'
param backendName string = 'backend-app'
param acrLoginServer string = 'myacrdemo123.azurecr.io'
param storageAccountName string = 'stacademo123'
param fileShareName string = 'backendfiles'
@secure()
param storageAccountKey string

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

resource managedEnv 'Microsoft.App/managedEnvironments@2024-03-01' = {
  name: envName
  location: location
  properties: {
    storages: [
      {
        name: 'backendfiles'
        azureFile: {
          accountName: storage.name
          accountKey: storageAccountKey
          shareName: fileShareName
          accessMode: 'ReadWrite'
        }
      }
    ]
  }
}

resource frontend 'Microsoft.App/containerApps@2024-03-01' = {
  name: frontendName
  location: location
  identity: {
    type: 'SystemAssigned'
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
          identity: 'system'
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
              value: 'https://<backend-internal-fqdn>'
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
    type: 'SystemAssigned'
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
          identity: 'system'
        }
      ]
    }
    template: {
      containers: [
        {
          name: 'backend'
          image: '${acrLoginServer}/python-backend:2026-09-21'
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
```

This example shows the app shape only. Production deployments usually add Log Analytics, VNet integration, secrets, custom domains, certificates, and role assignments in the same deployment.

### Terraform deployment example

A minimal [Terraform](https://developer.hashicorp.com/terraform/docs) shape can provision the resource group, Container Apps environment, and both apps. The AzureRM provider documents [Container Apps resources](https://registry.terraform.io/providers/hashicorp/azurerm/latest/docs/resources/container_app) and [managed environments](https://registry.terraform.io/providers/hashicorp/azurerm/latest/docs/resources/container_app_environment).

```hcl
provider "azurerm" {
  features {}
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
    type = "SystemAssigned"
  }

  registry {
    server   = "myacrdemo123.azurecr.io"
    identity = "System"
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
        value = "https://<backend-internal-fqdn>"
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
    type = "SystemAssigned"
  }

  registry {
    server   = "myacrdemo123.azurecr.io"
    identity = "System"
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

This example shows the application resources only. Production Terraform usually also includes ACR, role assignments, VNet integration, private DNS, Key Vault, Storage, PostgreSQL, and monitoring resources.

## Design guidance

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

## Summary

Azure Container Apps fits a split-service deployment where each service is packaged as a container image and deployed independently. A public frontend app can terminate HTTPS with a custom domain, while a private backend app stays on internal ingress inside a VNet-connected environment. Managed identities provide access to ACR, Key Vault, Storage, and PostgreSQL-related secrets or endpoints. Log Analytics and Application Insights cover platform and application observability, and revisions provide controlled deployment updates.
