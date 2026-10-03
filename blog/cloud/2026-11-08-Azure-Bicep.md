<!-- tags: azure, bicep, devops, iac -->
# Azure Bicep

[Bicep](https://learn.microsoft.com/azure/azure-resource-manager/bicep/overview) structure for medium and large Azure deployments, with [module boundaries](https://learn.microsoft.com/azure/azure-resource-manager/bicep/modules), [parameter files](https://learn.microsoft.com/azure/azure-resource-manager/bicep/parameter-files), [loops](https://learn.microsoft.com/azure/azure-resource-manager/bicep/loops), and deployment flow.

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

### Quick mental model

| Concept | Meaning | Typical rule |
|---|---|---|
| `param` | input chosen by the caller | use when the caller or environment must decide the value |
| `var` | value derived inside the file | use when the value is computed from other values in the same file |
| `resource` | Azure resource declared in this file | use for resources created in the current scope |
| `module` | another Bicep file invoked from this file | use to isolate one responsibility behind a contract |
| `output` | value returned from a file or module | use for values the caller or another module must consume |
| `existing` | resource referenced but not created here | use when the deployment depends on an already existing resource |
| `.bicepparam` | environment-specific input set | use to choose values for one entry template without changing template logic |
| `targetScope` | deployment scope of the current file | set it to the scope where this file deploys resources |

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

If the caller chooses it, make it a [parameter](https://learn.microsoft.com/azure/azure-resource-manager/bicep/parameters). If it is computed, keep it as a [variable](https://learn.microsoft.com/azure/azure-resource-manager/bicep/variables).

### Minimal end-to-end example

This example shows the smallest complete path:

- one entry file
- one module
- one `.bicepparam` file
- one deployment command

Entry file:

```bicep
targetScope = 'resourceGroup'

param location string = resourceGroup().location
param environment string
param tags object = {}

module storage './modules/storage.bicep' = {
  name: 'storage-${environment}'
  params: {
    location: location
    storageAccountName: 'st${uniqueString(resourceGroup().id, environment)}'
    tags: tags
  }
}

output storageAccountId string = storage.outputs.storageAccountId
```

Module:

```bicep
// modules/storage.bicep
param location string
param storageAccountName string
param tags object = {}

resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: storageAccountName
  location: location
  tags: tags
  sku: {
    name: 'Standard_LRS'
  }
  kind: 'StorageV2'
}

output storageAccountId string = storage.id
```

Parameter file:

```bicep
using './main.bicep'

param location = 'westeurope'
param environment = 'dev'
param tags = {
  env: 'dev'
  owner: 'platform-team'
}
```

Deployment command:

```bash
az deployment group create \
  --resource-group rg-acme-dev \
  --template-file .\infra\main.bicep \
  --parameters .\infra\main.dev.bicepparam
```

Flow:

1. the command selects `main.bicep`
2. the `.bicepparam` file supplies `location`, `environment`, and `tags`
3. `main.bicep` passes values into `storage.bicep`
4. `storage.bicep` creates the storage account
5. `storage.bicep` returns `storageAccountId`
6. `main.bicep` exposes that output to the deployment result

### Thin `main.bicep`

The entry file mostly wires [modules](https://learn.microsoft.com/azure/azure-resource-manager/bicep/modules) together.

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

### Template structure and deployment flow

Two separate concerns exist:

- **template structure**: files, parameters, variables, modules, resources, outputs
- **deployment flow**: the Azure CLI command, selected scope, selected `.bicepparam` file, validation, preview, apply

Template structure answers how the files are organized and how values move between them. Deployment flow answers which scope and which input set Azure uses when the template runs.

### Module boundaries

- `network.bicep`: VNet, subnets, maybe NSGs
- `keyVault.bicep`: vault and vault-level settings
- `appService.bicep`: plan, site, identity, app settings, VNet integration
- `trafficManager.bicep`: public routing and endpoints

One module should own one infrastructure responsibility.

### Module design rules

- create a module when a resource group of changes has one ownership or lifecycle boundary
- keep the module input contract explicit with `param`
- return only values that another file must consume
- keep derived names and helper expressions inside the module or caller as `var`
- do not expose internal resource details unless another file depends on them
- do not make environment selection a chain of booleans inside the module

### Calling a module, passing parameters, and reading outputs

The [module](https://learn.microsoft.com/azure/azure-resource-manager/bicep/modules) contract has three parts:

- the caller declares the module and passes `params`
- the module file declares matching `param` inputs
- the caller reads `moduleName.outputs.outputName`

Relevant excerpt from the caller:

```bicep
param location string = resourceGroup().location
param environment string
param appName string
param tags object = {}

module keyVault './modules/keyVault.bicep' = {
  name: 'kv-${environment}'
  params: {
    location: location
    keyVaultName: 'acme${environment}kv'
    tags: tags
  }
}

module app './modules/appService.bicep' = {
  name: 'app-${environment}'
  params: {
    location: location
    siteName: 'acme-${environment}-${appName}-web'
    keyVaultUri: keyVault.outputs.vaultUri
    tags: tags
  }
}
```

Module that returns the output:

```bicep
// modules/keyVault.bicep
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
  }
}

output vaultUri string = kv.properties.vaultUri
```

Relevant excerpt from the receiving module:

```bicep
// modules/appService.bicep
param location string
param siteName string
param keyVaultUri string
param tags object = {}

resource site 'Microsoft.Web/sites@2024-04-01' = {
  name: siteName
  location: location
  tags: tags
  properties: {
    siteConfig: {
      appSettings: [
        {
          name: 'KEY_VAULT_URI'
          value: keyVaultUri
        }
      ]
    }
  }
}
```

Read the flow as:

1. `main.bicep` passes values into `keyVault.bicep`
2. `keyVault.bicep` creates the resource
3. `keyVault.bicep` exposes `vaultUri` as an output
4. `main.bicep` reads `keyVault.outputs.vaultUri`
5. `main.bicep` passes that output into the next module

That is the standard module pattern in Bicep: input [parameters](https://learn.microsoft.com/azure/azure-resource-manager/bicep/parameters) in, resources declared inside, [outputs](https://learn.microsoft.com/azure/azure-resource-manager/bicep/outputs) returned back to the caller.

## Module composition

This section shows how the main file passes data between modules and how repeated infrastructure is modeled as structured input.

### VNet and subnet modeling

For public/private subnet layouts, define subnet intent as data and [loop](https://learn.microsoft.com/azure/azure-resource-manager/bicep/loops) over it.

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

### Dependency flow

Pass dependencies through explicit [module outputs](https://learn.microsoft.com/azure/azure-resource-manager/bicep/outputs) where one module consumes values produced by another module.

Preferred pattern:

- `network.outputs.subnetIds['private-app']`
- `keyVault.outputs.vaultUri`
- `app.outputs.siteId`

That keeps dependencies visible in `main.bicep`. It avoids rebuilding resource identifiers from naming rules in multiple places and keeps module contracts inspectable from the file interface.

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
param keyVaultName string
param principalIds array
param roleDefinitionId string

resource kv 'Microsoft.KeyVault/vaults@2023-07-01' existing = {
  name: keyVaultName
}

resource roleAssignments 'Microsoft.Authorization/roleAssignments@2022-04-01' = [for principalId in principalIds: {
  name: guid(kv.id, principalId, roleDefinitionId)
  scope: kv
  properties: {
    principalId: principalId
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', roleDefinitionId)
    principalType: 'ServicePrincipal'
  }
}]
```

If every loop item needs special branching, the data model is likely incorrect.

That version keeps the example local to a known existing resource and avoids reconstructing scope from a raw resource ID string.

### Existing and external resources

Use [`existing`](https://learn.microsoft.com/azure/azure-resource-manager/bicep/existing-resource) when the resource is not created here.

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

A [`.bicepparam` file](https://learn.microsoft.com/azure/azure-resource-manager/bicep/parameter-files) is not an independent template. It points at one Bicep entry file with `using`, then assigns values to that file's parameters.

- `main.bicep` defines the parameter contract
- `main.dev.bicepparam` or `main.prod.bicepparam` supplies one environment's values
- the deployment command loads that parameter file, resolves the referenced template, and passes the resulting values into `main.bicep`
- `main.bicep` then passes selected values into modules through each module's `params` block

That means modules normally do not have their own deployed parameter files. The selected top-level `.bicepparam` file feeds the entry file, and the entry file distributes values to modules.

Boundary conditions:

- a `.bicepparam` file selects values, not resources
- a `.bicepparam` file does not replace template logic
- a value in a `.bicepparam` file is visible only to the file referenced by `using`
- child modules see that value only when the caller forwards it in the module `params` block

```bicep
using './main.bicep'

param location = 'westeurope'
param environment = 'prod'
param appName = 'portal'
param certificateSecretName = 'portal-tls-cert'
param tags = {
  env: 'prod'
  costCenter: 'shared-platform'
  owner: 'web-team'
}
```

The mapping is name-based:

- `param environment = 'prod'` in `main.prod.bicepparam` sets `param environment string` in `main.bicep`
- `param tags = { ... }` sets `param tags object = {}` in `main.bicep`
- if `main.bicep` has a defaulted parameter and the `.bicepparam` file omits it, the default stays in effect

For example, with the relevant part of an entry file:

```bicep
param location string = resourceGroup().location
param environment string
param appName string
param certificateSecretName string
param tags object = {}

module app './modules/appService.bicep' = {
  name: 'app-${environment}'
  params: {
    location: location
    siteName: 'acme-${environment}-${appName}-web'
    certificateSecretName: certificateSecretName
    tags: tags
  }
}
```

and this parameter file:

```bicep
using './main.bicep'

param location = 'westeurope'
param environment = 'prod'
param appName = 'portal'
param certificateSecretName = 'portal-tls-cert'
param tags = {
  env: 'prod'
  owner: 'web-team'
}
```

the deployment path is:

1. Azure CLI reads `main.prod.bicepparam`
2. `using './main.bicep'` selects the template to deploy
3. the parameter values are bound to `main.bicep`
4. `main.bicep` passes `location`, `certificateSecretName`, and `tags` to `appService.bicep`
5. the module receives only the values explicitly forwarded to it

This forwarding step is the important boundary. A value in a `.bicepparam` file is not automatically visible in every module. It becomes visible to a module only if `main.bicep` passes it there.

For environment splits, a common layout is:

```text
infra/
  main.bicep
  main.dev.bicepparam
  main.test.bicepparam
  main.prod.bicepparam
```

Example:

```bicep
// main.dev.bicepparam
using './main.bicep'

param location = 'westeurope'
param environment = 'dev'
param appName = 'portal'
param certificateSecretName = 'portal-dev-tls-cert'
param tags = {
  env: 'dev'
  owner: 'web-team'
}
```

```bicep
// main.prod.bicepparam
using './main.bicep'

param location = 'westeurope'
param environment = 'prod'
param appName = 'portal'
param certificateSecretName = 'portal-prod-tls-cert'
param tags = {
  env: 'prod'
  owner: 'web-team'
  costCenter: 'shared-platform'
}
```

With that structure, template logic stays in `main.bicep` and modules, while environment selection stays in the command that chooses the `.bicepparam` file.

Parameter files should answer:

- region
- CIDRs
- SKUs
- DNS names
- external resource IDs
- mandatory tags

## Deployment workflow

This section covers file roles, parameter usage, and the command flow used to validate and deploy the template set.

### Scope model

The entry file's [`targetScope`](https://learn.microsoft.com/azure/azure-resource-manager/bicep/deploy-to-resource-group#deployment-scopes) and the deployment command must align.

Resource-group scope:

```bicep
targetScope = 'resourceGroup'
```

```bash
az deployment group create \
  --resource-group rg-acme-prod \
  --template-file .\infra\main.bicep \
  --parameters .\infra\main.prod.bicepparam
```

Subscription scope:

```bicep
targetScope = 'subscription'
```

```bash
az deployment sub create \
  --location westeurope \
  --template-file .\infra\main.bicep \
  --parameters .\infra\main.prod.bicepparam
```

The file scope controls which resource types and scope functions are valid inside that file.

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

Transpile Bicep to ARM JSON with [`az bicep build`](https://learn.microsoft.com/azure/azure-resource-manager/bicep/bicep-cli#build):

```bash
az bicep build \
  --file .\infra\main.bicep \
  --outfile .\infra\main.json
```

Compile a `.bicepparam` file to JSON parameters with [`az bicep build-params`](https://learn.microsoft.com/azure/azure-resource-manager/bicep/bicep-cli#build-params):

```bash
az bicep build-params \
  --file .\infra\main.prod.bicepparam \
  --outfile .\infra\main.prod.parameters.json
```

Decompile ARM JSON back to Bicep with [`az bicep decompile`](https://learn.microsoft.com/azure/azure-resource-manager/bicep/bicep-cli#decompile):

```bash
az bicep decompile \
  --file .\infra\main.json
```

These commands inspect the generated ARM template without changing the source file layout.

Validate or preview before deploying with [`what-if`](https://learn.microsoft.com/azure/azure-resource-manager/templates/deploy-what-if):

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

In that flow, the selected `.bicepparam` file is the environment switch. Changing

- `.\infra\main.dev.bicepparam`
- `.\infra\main.prod.bicepparam`

changes the input set for the same `main.bicep` template without changing module code.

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

### Common reading path

When reading an unfamiliar Bicep deployment:

1. start at `main.bicep`
2. identify top-level `param` inputs
3. identify called modules and the values passed into each `params` block
4. inspect module `output` values that feed later modules
5. inspect the selected `.bicepparam` file for environment-specific inputs
6. inspect the deployment command to confirm scope and chosen parameter file

### Naming and conventions

Centralize these early:

- prefix pattern
- tag merge pattern
- location strategy
- resource abbreviations
- output naming

The goal is predictability.

Examples in this file rely on Azure naming constraints. The Key Vault example uses `take(replace('${prefix}-kv', '-', ''), 24)` because Key Vault names have a restricted character set and length limit.

### Frequent failure modes

- giant `main.bicep`
- modules with too many booleans
- environment-specific branching inside reusable modules
- outputs exposing too much internal detail
- hidden dependencies on naming conventions instead of outputs
- shared security resources mixed into app modules

### Anti-patterns and cleaner forms

| Anti-pattern | Cleaner form |
|---|---|
| one large entry file owns every resource | keep `main.bicep` on composition and move responsibilities into modules |
| module outputs expose many internal details | expose only values another file consumes |
| environment selection happens through booleans inside modules | keep environment input in `.bicepparam` files and pass explicit values |
| downstream modules rebuild resource IDs from names | pass outputs from the producing module |
| raw resource ID strings are split and reconstructed repeatedly | use `existing` resources or explicit outputs |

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

