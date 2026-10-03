<!-- tags: azure, bicep, devops, iac -->
# Azure Bicep

[Bicep](https://learn.microsoft.com/azure/azure-resource-manager/bicep/overview) structure for medium and large Azure deployments, with module boundaries, parameter files, loops, and deployment flow.

```mermaid
graph TD
    M[main.bicep] --> N[network.bicep]
    M --> K[keyVault.bicep]
    M --> A[appService.bicep]
    M --> T[trafficManager.bicep]

    N --> O1[subnetIds]
    K --> O2[vaultUri]
    A --> O3[siteId]
    A --> O4[defaultHostName]

    O1 --> A
    O2 --> A
    O3 --> T
    O4 --> T
```

## Core model

- Keep `main.bicep` thin and focused on composition.
- Put reusable infrastructure into modules.
- Keep environment differences in `.bicepparam` files.
- Treat modules as contracts: clear inputs, minimal outputs.
- Model repeated things as data, then loop over them.
- Separate long-lived shared resources from app-specific resources.

### Project split

```text
infra/
  main.bicep
  main.dev.bicepparam
  main.prod.bicepparam
  modules/
    network.bicep
    appService.bicep
    keyVault.bicep
    trafficManager.bicep
  shared/
    naming.bicep
    tags.bicep
```

Separation:

- **foundation**: VNet, subnets, DNS, monitoring, shared Key Vault
- **application**: plan, web app, identity, config, private endpoints
- **integration**: Traffic Manager, certificates, external bindings, role assignments

### Bad split vs cleaner split

A common failure mode is one large `main.bicep` that owns everything:

- VNet
- subnets
- NSGs
- Key Vault
- App Service Plan
- Web App
- private endpoints
- Traffic Manager
- role assignments
- monitoring resources

That structure makes review harder, mixes ownership boundaries, and increases deployment blast radius.

A cleaner split is:

- `main.bicep`: composition only
- `network.bicep`: VNet, subnets, NSGs
- `keyVault.bicep`: vault lifecycle and vault settings
- `appService.bicep`: plan, site, identity, app settings, VNet integration
- `trafficManager.bicep`: public routing and endpoints
- optional `auth.bicep` or `monitoring.bicep` for separate lifecycle concerns

The module split aligns boundaries with responsibility and change cadence.

## Template design

This section separates caller inputs, derived values, and module contracts in a Bicep-based deployment structure.

### Parameters vs variables vs outputs

- **param**: caller decides it
- **var**: derived inside the file
- **output**: downstream contract

```bicep
param location string = resourceGroup().location
param environment string
param appName string
param tags object = {}

var prefix = 'acme-${environment}-${appName}'
var commonTags = union({
  env: environment
  workload: appName
  managedBy: 'bicep'
}, tags)

output resourcePrefix string = prefix
```

If the caller chooses it, make it a parameter. If it is computed, keep it as a variable.

### Thin `main.bicep`

The entry file mostly wires modules together.

```bicep
targetScope = 'resourceGroup'

param location string = resourceGroup().location
param environment string
param appName string
param certificateSecretName string
param tags object = {}

var prefix = 'acme-${environment}-${appName}'
var subnetConfig = [
  {
    name: 'public-edge'
    cidr: '10.40.1.0/24'
    delegation: ''
    privateEndpoints: false
  }
  {
    name: 'private-app'
    cidr: '10.40.2.0/24'
    delegation: 'Microsoft.Web/serverFarms'
    privateEndpoints: false
  }
  {
    name: 'private-endpoints'
    cidr: '10.40.3.0/24'
    delegation: ''
    privateEndpoints: true
  }
]

module network './modules/network.bicep' = {
  name: 'network-${environment}'
  params: {
    location: location
    vnetName: '${prefix}-vnet'
    addressSpace: '10.40.0.0/16'
    subnets: subnetConfig
    tags: tags
  }
}

module keyVault './modules/keyVault.bicep' = {
  name: 'kv-${environment}'
  params: {
    location: location
    keyVaultName: take(replace('${prefix}-kv', '-', ''), 24)
    tags: tags
  }
}

module app './modules/appService.bicep' = {
  name: 'app-${environment}'
  params: {
    location: location
    planName: '${prefix}-plan'
    siteName: '${prefix}-web'
    integrationSubnetId: network.outputs.subnetIds['private-app']
    keyVaultUri: keyVault.outputs.vaultUri
    certificateSecretName: certificateSecretName
    tags: tags
  }
}

module traffic './modules/trafficManager.bicep' = {
  name: 'tm-${environment}'
  params: {
    profileName: '${prefix}-tm'
    endpointName: 'primary'
    targetResourceId: app.outputs.siteId
    targetHostName: app.outputs.defaultHostName
    tags: tags
  }
}
```

If `main.bicep` contains every detail, it is oversized.

### Module boundaries

- `network.bicep`: VNet, subnets, maybe NSGs
- `keyVault.bicep`: vault and vault-level settings
- `appService.bicep`: plan, site, identity, app settings, VNet integration
- `trafficManager.bicep`: public routing and endpoints

One module should own one infrastructure responsibility.

## Module composition

This section shows how the main file passes data between modules and how repeated infrastructure is modeled as structured input.

### VNet and subnet modeling

For public/private subnet layouts, define subnet intent as data and loop over it.

```bicep
var subnetConfig = [
  {
    name: 'public-edge'
    cidr: '10.40.1.0/24'
    delegation: ''
    privateEndpoints: false
  }
  {
    name: 'private-app'
    cidr: '10.40.2.0/24'
    delegation: 'Microsoft.Web/serverFarms'
    privateEndpoints: false
  }
  {
    name: 'private-endpoints'
    cidr: '10.40.3.0/24'
    delegation: ''
    privateEndpoints: true
  }
]
```

Effects:

- easy to review
- easy to extend
- environment overrides are simpler
- loops stay clean

Example network module shape:

```bicep
param location string
param vnetName string
param addressSpace string
param subnets array
param tags object = {}

resource vnet 'Microsoft.Network/virtualNetworks@2024-05-01' = {
  name: vnetName
  location: location
  tags: tags
  properties: {
    addressSpace: {
      addressPrefixes: [
        addressSpace
      ]
    }
    subnets: [for subnet in subnets: {
      name: subnet.name
      properties: {
        addressPrefix: subnet.cidr
        delegations: empty(subnet.delegation) ? [] : [
          {
            name: 'delegation'
            properties: {
              serviceName: subnet.delegation
            }
          }
        ]
        privateEndpointNetworkPolicies: contains(subnet, 'privateEndpoints') && subnet.privateEndpoints ? 'Disabled' : 'Enabled'
      }
    }]
  }
}

output subnetIds object = { for subnet in subnets: subnet.name: resourceId('Microsoft.Network/virtualNetworks/subnets', vnet.name, subnet.name) }
```

### App Service pattern

Keep these together in one module:

- App Service Plan
- Web App
- managed identity
- app settings
- VNet integration

```bicep
param location string
param planName string
param siteName string
param integrationSubnetId string
param keyVaultUri string
param certificateSecretName string
param tags object = {}

resource plan 'Microsoft.Web/serverfarms@2024-04-01' = {
  name: planName
  location: location
  tags: tags
  sku: {
    name: 'P1v3'
    tier: 'PremiumV3'
  }
}

resource site 'Microsoft.Web/sites@2024-04-01' = {
  name: siteName
  location: location
  tags: tags
  identity: {
    type: 'SystemAssigned'
  }
  properties: {
    serverFarmId: plan.id
    httpsOnly: true
    virtualNetworkSubnetId: integrationSubnetId
    siteConfig: {
      minTlsVersion: '1.2'
      ftpsState: 'Disabled'
      appSettings: [
        {
          name: 'CERT_SECRET_URI'
          value: '${keyVaultUri}secrets/${certificateSecretName}'
        }
      ]
    }
  }
}

output siteId string = site.id
output defaultHostName string = site.properties.defaultHostName
output principalId string = site.identity.principalId
```

Certificate detail can vary, but the boundary stays stable: the app module consumes a secret reference and Key Vault stays separate.

A typical deployment flow is:

1. validate or build `main.bicep`
2. load the selected `.bicepparam` file
3. deploy `main.bicep`
4. network module returns subnet IDs
5. Key Vault module returns the vault URI
6. app module consumes subnet and vault outputs
7. traffic module points public routing to the app outputs

The path from entry file to deployed endpoint stays easy to follow.

### Key Vault pattern

Keep Key Vault separate when lifecycle boundaries differ. It often has a longer lifecycle than one app.

```bicep
param location string
param keyVaultName string
param tags object = {}

resource kv 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: keyVaultName
  location: location
  tags: tags
  properties: {
    tenantId: subscription().tenantId
    sku: {
      family: 'A'
      name: 'standard'
    }
    enableRbacAuthorization: true
    enablePurgeProtection: true
    softDeleteRetentionInDays: 90
    publicNetworkAccess: 'Disabled'
  }
}

output vaultUri string = kv.properties.vaultUri
```

Role assignments can be defined there or in a separate auth module.

### Loops

Loop cases:

- subnets
- NSG rules
- app settings
- role assignments
- repeated module instances per region

Example:

```bicep
param principalIds array
param roleDefinitionId string
param scopeResourceId string

resource scopeResource 'Microsoft.KeyVault/vaults@2023-07-01' existing = {
  name: last(split(scopeResourceId, '/'))
}

resource roleAssignments 'Microsoft.Authorization/roleAssignments@2022-04-01' = [for principalId in principalIds: {
  name: guid(scopeResourceId, principalId, roleDefinitionId)
  scope: scopeResource
  properties: {
    principalId: principalId
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roleDefinitionId)
    principalType: 'ServicePrincipal'
  }
}]
```

If every loop item needs special branching, the data model is likely incorrect.

### Existing and external resources

Use `existing` when the resource is not created here.

```bicep
param existingVnetName string

resource existingVnet 'Microsoft.Network/virtualNetworks@2024-05-01' existing = {
  name: existingVnetName
}

output existingVnetId string = existingVnet.id
```

External inputs:

- existing VNet
- existing DNS zone
- existing Log Analytics workspace
- existing Key Vault secret or certificate
- pipeline-provided values

Keep those explicit as parameters. Do not hide environment-specific values deep inside modules.

### `.bicepparam` files

Parameter files carry much of the maintainability.

```bicep
using './main.bicep'

param environment = 'prod'
param appName = 'portal'
param certificateSecretName = 'portal-tls-cert'
param tags = {
  env: 'prod'
  costCenter: 'shared-platform'
  owner: 'web-team'
}
```

Parameter files should answer:

- region
- CIDRs
- SKUs
- DNS names
- external resource IDs
- mandatory tags

## Deployment workflow

This section covers file roles, parameter usage, and the command flow used to validate and deploy the template set.

### File responsibilities

| File | Owns |
|---|---|
| `main.bicep` | composition, module wiring, minimal outputs |
| `network.bicep` | VNet, subnets, NSGs |
| `keyVault.bicep` | vault lifecycle and vault settings |
| `appService.bicep` | plan, site, identity, app settings, VNet integration |
| `trafficManager.bicep` | public routing and endpoints |
| `.bicepparam` files | environment-specific inputs |

### Azure CLI commands

Transpile Bicep to ARM JSON:

```bash
az bicep build \
  --file .\infra\main.bicep \
  --outfile .\infra\main.json
```

Compile a `.bicepparam` file to JSON parameters:

```bash
bicep build-params .\infra\main.prod.bicepparam \
  --outfile .\infra\main.prod.parameters.json
```

Decompile ARM JSON back to Bicep:

```bash
az bicep decompile \
  --file .\infra\main.json
```

These commands inspect the generated ARM template without changing the source file layout.

Validate or preview before deploying:

```bash
az bicep build --file .\infra\main.bicep
az deployment group what-if \
  --resource-group rg-acme-prod \
  --template-file .\infra\main.bicep \
  --parameters .\infra\main.prod.bicepparam
```

A common deployment rhythm is:

1. build or validate the Bicep file
2. run `what-if`
3. inspect whether resources are created, updated, or replaced
4. deploy only after the preview looks correct

This is especially useful when the deployment includes networking, identities, private endpoints, or shared platform resources.

Create or update a resource-group deployment:

```bash
az deployment group create \
  --resource-group rg-acme-prod \
  --template-file .\infra\main.bicep \
  --parameters .\infra\main.prod.bicepparam
```

Subscription-scope deployment:

```bash
az deployment sub create \
  --location westeurope \
  --template-file .\infra\main.bicep \
  --parameters .\infra\main.prod.bicepparam
```

Delete is not a Bicep command by itself; delete the resource group or deploy in complete mode.

Delete the whole resource group:

```bash
az group delete --name rg-acme-prod --yes --no-wait
```

Use complete mode when Azure should remove resources not present in the template:

```bash
az deployment group create \
  --resource-group rg-acme-prod \
  --mode Complete \
  --template-file .\infra\main.bicep \
  --parameters .\infra\main.prod.bicepparam
```

Complete mode requires a tightly controlled deployment scope.

## Operations and review

This section groups the operational checks that keep the template set consistent during review and later changes.

### Naming and conventions

Centralize these early:

- prefix pattern
- tag merge pattern
- location strategy
- resource abbreviations
- output naming

The goal is predictability.

### Frequent failure modes

- giant `main.bicep`
- modules with too many booleans
- environment-specific branching inside reusable modules
- outputs exposing too much internal detail
- hidden dependencies on naming conventions instead of outputs
- shared security resources mixed into app modules

### Quick review checklist

- Is `main.bicep` mostly composition?
- Does each module own one responsibility?
- Are parameters true inputs?
- Are outputs minimal and necessary?
- Are loops driven by clean data?
- Are external resources clearly marked?
- Are environment differences visible in `.bicepparam` files?
- Are Key Vault and role assignments isolated enough?

## Summary

For larger Bicep projects:

- keep the entry file thin
- keep module boundaries clean
- model repeated infrastructure as data
- separate shared resources such as Key Vault
- keep parameter files explicit
- keep outputs explicit
- split deployments by ownership and cadence

With that structure, a VNet + public/private subnets + App Service + Traffic Manager + certificate + separate Key Vault setup remains understandable.

