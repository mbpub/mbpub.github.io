<!-- tags: azure, aws, bicep, cloudformation, vm, networking -->
# VM creation in Azure and AWS

Study path for a small but complete VM-based application example:

- **Part 1 Azure**: [VNet](https://learn.microsoft.com/azure/virtual-network/virtual-networks-overview), public and private subnets, [Application Gateway](https://learn.microsoft.com/azure/application-gateway/overview) or [Load Balancer](https://learn.microsoft.com/azure/load-balancer/load-balancer-overview), [VM](https://learn.microsoft.com/azure/virtual-machines/overview) or [Virtual Machine Scale Set](https://learn.microsoft.com/azure/virtual-machine-scale-sets/overview), [Private DNS zones](https://learn.microsoft.com/azure/dns/private-dns-privatednszone), [Azure Files](https://learn.microsoft.com/azure/storage/files/storage-files-introduction), [Azure Service Bus](https://learn.microsoft.com/azure/service-bus-messaging/service-bus-messaging-overview), [Azure Database for PostgreSQL Flexible Server](https://learn.microsoft.com/azure/postgresql/flexible-server/overview), [private endpoints](https://learn.microsoft.com/azure/private-link/private-endpoint-overview), [managed identity](https://learn.microsoft.com/entra/identity/managed-identities-azure-resources/overview), [Azure Key Vault](https://learn.microsoft.com/azure/key-vault/general/overview), [Application Insights](https://learn.microsoft.com/azure/azure-monitor/app/app-insights-overview), and outbound or operations resources.
- **Part 2 AWS**: [VPC](https://docs.aws.amazon.com/vpc/latest/userguide/what-is-amazon-vpc.html), public and private subnets, [Application Load Balancer](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/introduction.html) or [Network Load Balancer](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/introduction.html), [EC2](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/concepts.html) or [Auto Scaling group](https://docs.aws.amazon.com/autoscaling/ec2/userguide/auto-scaling-groups.html), [Route 53 private hosted zone](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/hosted-zones-private.html), [Amazon EFS](https://docs.aws.amazon.com/efs/latest/ug/whatisefs.html), [Amazon SQS](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/welcome.html), [Amazon RDS for PostgreSQL](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_PostgreSQL.html), [VPC endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints.html), [IAM role](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_roles.html), [AWS Secrets Manager](https://docs.aws.amazon.com/secretsmanager/latest/userguide/intro.html), [Amazon CloudWatch](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/WhatIsCloudWatch.html), and outbound or operations resources.

The reference shape is one HTTP application exposed through a public ingress tier, with compute kept in private subnets and storage or messaging reached through private network paths where the platform supports them.

```mermaid
flowchart LR
    Internet --> AzurePublicDns[Azure DNS public record]
    AzurePublicDns --> AzureEdge[Azure Application Gateway HTTPS]
    AzureEdge --> AzureVm[Azure VM / VM Scale Set]
    AzureVm --> AzureFiles[Azure Files]
    AzureVm --> AzureBus[Azure Service Bus]
    AzureVm --> AzurePg[Azure PostgreSQL]
    AzureVm --> AzureKv[Key Vault]
    AzureVm --> AzureDns[Private DNS zone]

    Internet --> AwsPublicDns[Route 53 public record]
    AwsPublicDns --> AwsEdge[AWS ALB HTTPS]
    AwsEdge --> AwsVm[AWS EC2 / Auto Scaling group]
    AwsVm --> AwsEfs[Amazon EFS]
    AwsVm --> AwsSqs[Amazon SQS]
    AwsVm --> AwsPg[AWS RDS PostgreSQL]
    AwsVm --> AwsSecrets[AWS Secrets Manager]
    AwsVm --> AwsDns[Route 53 private hosted zone]
```

## Quick mental model

| Concern | Azure term | AWS term | Typical rule |
|---|---|---|---|
| virtual network | VNet | VPC | one address space boundary for the workload |
| public subnet | subnet with public ingress resources | subnet with route to Internet Gateway | keep only edge resources there |
| private subnet | subnet for app VMs | subnet for app EC2 instances | keep compute there when traffic is fronted by a gateway or load balancer |
| VM set | Virtual Machine Scale Set | Auto Scaling group with launch template | scale identical instances from one definition |
| layer 7 ingress | Application Gateway | Application Load Balancer | use for HTTP host and path routing |
| layer 4 ingress | Load Balancer | Network Load Balancer | use for TCP or UDP forwarding |
| instance identity | managed identity | IAM role via instance profile | grant resource access without static secrets |
| private DNS | Private DNS zone | Route 53 private hosted zone | publish internal names only inside the network boundary |
| private service access | private endpoint | VPC endpoint or service-native private attachment | keep control-plane traffic off the public internet when the service supports it |
| file share | Azure Files | Amazon EFS | shared file system mounted by the VM instances |
| queue or bus | Azure Service Bus | Amazon SQS | asynchronous message handoff |
| managed relational database | Azure Database for PostgreSQL Flexible Server | Amazon RDS for PostgreSQL | keep the database private and let the VM reach it on `5432` |
| secret store | Key Vault | Secrets Manager | read application secrets through the instance identity |

## Complete example checklist

For a VM example to stay operational beyond the first boot, these pieces usually need to exist together:

| Area | Why it exists | Azure example | AWS example |
|---|---|---|---|
| address plan | isolates public and private traffic | VNet and subnets | VPC and subnets |
| ingress | accepts internet traffic | Application Gateway or public Load Balancer | ALB or NLB |
| compute | runs the application | VM or VM Scale Set | EC2 or Auto Scaling group |
| east-west and north-south filtering | controls allowed traffic | NSG | security group |
| subnet routing and outbound path | handles updates and external dependency traffic | route tables and optional NAT Gateway | route tables and NAT Gateway |
| name resolution | resolves internal service names | Private DNS zone | Route 53 private hosted zone |
| shared file storage | gives multiple instances one file namespace | Azure Files | Amazon EFS |
| messaging | decouples background work | Service Bus queue | SQS queue |
| relational database | keeps transactional application state outside the VM | PostgreSQL Flexible Server | RDS for PostgreSQL |
| private connectivity to platform services | keeps supported traffic private | private endpoints | VPC endpoints |
| identity and authorization | removes embedded credentials | managed identity and RBAC | IAM role and policy |
| application secrets | centralizes secret values | Key Vault with RBAC | Secrets Manager with IAM policy |
| backup and restore | preserves database recovery path | Flexible Server automated backups and PITR | RDS automated backups and PITR |
| public DNS and TLS | publishes the public hostname and terminates HTTPS | Azure DNS and Application Gateway certificate binding | Route 53 public record and ACM on ALB |
| scaling policy | adjusts instance count from load signals | Azure Monitor autoscale | Auto Scaling policy or target tracking |
| application telemetry | keeps request, dependency, and error visibility | Application Insights and Azure Monitor | CloudWatch Logs and CloudWatch metrics |
| bootstrap | installs packages and app configuration at first boot | cloud-init or Custom Script Extension | user data |
| health and replacement | removes failed instances from service | probes and VMSS health | target group health checks and Auto Scaling |
| operations | retains diagnostics and remote management path | Log Analytics, boot diagnostics, Bastion | CloudWatch, SSM Session Manager |

That list covers the missing pieces that usually make the example complete: security boundaries, outbound routing, identity, bootstrap, database recovery, health checks, and operational access.

## Part 1: Azure

### Target architecture

For the Azure half, the compact production-style shape is:

- one resource group
- one VNet with `agw`, `app`, `db`, and `private-endpoints` subnets
- one public Application Gateway for HTTP or HTTPS ingress
- one public DNS record for the application hostname
- one private VM or VM Scale Set in the app subnet
- one NSG per subnet or per workload boundary
- one NAT Gateway when the private VM subnet needs outbound internet access without public IPs
- one storage account with Azure Files
- one Service Bus namespace with one queue
- one Azure Database for PostgreSQL Flexible Server in a delegated subnet
- one Key Vault for application secrets
- one TLS certificate for HTTPS on Application Gateway
- private endpoints for Azure Files and Service Bus
- private DNS zones linked to the VNet
- one system-assigned managed identity on the VM or VMSS
- one autoscale setting for the VM Scale Set
- one Application Insights resource and one Log Analytics workspace for telemetry and guest logs

### Azure reading path

Read the deployment in this order:

1. VNet and subnets
2. NSGs and route tables
3. Application Gateway or Load Balancer
4. VM or VM Scale Set
5. storage and messaging resources
6. database subnet, PostgreSQL server, and private DNS
7. private endpoints and private DNS zones
8. managed identity, Key Vault access, and role assignments
9. bootstrap, Azure Files mount details, diagnostics, and telemetry
10. public DNS and HTTPS listener or certificate binding
11. autoscale settings

### Azure resource mapping

| Need | Azure resource |
|---|---|
| public HTTP entry | `Microsoft.Network/applicationGateways` |
| public TCP entry | `Microsoft.Network/loadBalancers` |
| single VM | `Microsoft.Compute/virtualMachines` |
| VM set | `Microsoft.Compute/virtualMachineScaleSets` |
| network boundary | `Microsoft.Network/virtualNetworks` |
| internal name resolution | `Microsoft.Network/privateDnsZones` |
| file share | `Microsoft.Storage/storageAccounts/fileServices/shares` |
| message queue | `Microsoft.ServiceBus/namespaces/queues` |
| relational database | `Microsoft.DBforPostgreSQL/flexibleServers` |
| private service path | `Microsoft.Network/privateEndpoints` |
| secret store | `Microsoft.KeyVault/vaults` |
| public DNS and TLS | `Microsoft.Network/dnsZones` and Application Gateway HTTPS listener configuration |
| scaling policy | `Microsoft.Insights/autoscalesettings` |
| application telemetry | `microsoft.insights/components` and `Microsoft.OperationalInsights/workspaces` |

### Azure portal direct access

Portal-based direct access to a VM usually means one of these paths:

| Access path | Azure service | Network shape | Notes |
|---|---|---|---|
| browser-based SSH or RDP from the portal | Azure Bastion | VM stays private; Bastion sits in `AzureBastionSubnet` | standard portal-native admin path for private VMs |
| browser-based serial access | Serial console | no SSH or RDP listener required, but boot diagnostics must exist | recovery path for boot, network, or SSH misconfiguration |
| remote command execution from the portal | Run command | Azure agent path from control plane to the VM agent | command execution path, not an interactive login session |
| direct SSH or RDP to public IP | VM public IP plus NSG rules | VM is directly exposed | operationally different from a private-subnet example |

For the private-subnet model in this post, the normal path is:

1. deploy [Azure Bastion](https://learn.microsoft.com/azure/bastion/bastion-overview) into a dedicated `AzureBastionSubnet`
2. keep the app VM or VM Scale Set instances without public IPs
3. allow admin access through Bastion from the portal
4. keep the [Serial Console](https://learn.microsoft.com/troubleshoot/azure/virtual-machines/windows/serial-console-windows) and [boot diagnostics](https://learn.microsoft.com/azure/virtual-machines/boot-diagnostics) available for recovery

Minimal Bastion CLI flow:

```bash
az network vnet subnet create \
  --resource-group rg-vm-demo \
  --vnet-name vnet-vm-demo \
  --name AzureBastionSubnet \
  --address-prefixes 10.40.10.0/26

az network public-ip create \
  --resource-group rg-vm-demo \
  --name pip-bastion \
  --sku Standard

az network bastion create \
  --resource-group rg-vm-demo \
  --name bastion-vm-demo \
  --public-ip-address pip-bastion \
  --vnet-name vnet-vm-demo \
  --location westeurope
```

If the example keeps one standalone VM for administration instead of only a VM Scale Set, the portal path is:

1. open the VM in the Azure portal
2. select **Connect**
3. choose **Bastion**, **Serial console**, or **Run command**

For a VM Scale Set, portal sessions target an individual instance rather than the scale set abstraction.

### Azure CLI flow

This sequence includes the missing outbound path, Application Gateway backend binding, private endpoints, and DNS zone groups. Names are shortened for readability.

```bash
az group create \
  --name rg-vm-demo \
  --location westeurope

az network vnet create \
  --resource-group rg-vm-demo \
  --name vnet-vm-demo \
  --address-prefixes 10.40.0.0/16 \
  --subnet-name snet-agw \
  --subnet-prefixes 10.40.1.0/24

az network vnet subnet create \
  --resource-group rg-vm-demo \
  --vnet-name vnet-vm-demo \
  --name snet-app \
  --address-prefixes 10.40.2.0/24

az network vnet subnet create \
  --resource-group rg-vm-demo \
  --vnet-name vnet-vm-demo \
  --name snet-private-endpoints \
  --address-prefixes 10.40.3.0/24

az network vnet subnet create \
  --resource-group rg-vm-demo \
  --vnet-name vnet-vm-demo \
  --name AzureBastionSubnet \
  --address-prefixes 10.40.10.0/26

az network public-ip create \
  --resource-group rg-vm-demo \
  --name pip-nat \
  --sku Standard

az network nat gateway create \
  --resource-group rg-vm-demo \
  --name nat-vm-demo \
  --public-ip-addresses pip-nat

az network nsg create \
  --resource-group rg-vm-demo \
  --name nsg-app

az network nsg rule create \
  --resource-group rg-vm-demo \
  --nsg-name nsg-app \
  --name allow-http-from-agw \
  --priority 100 \
  --direction Inbound \
  --access Allow \
  --protocol Tcp \
  --source-address-prefixes 10.40.1.0/24 \
  --source-port-ranges '*' \
  --destination-address-prefixes '*' \
  --destination-port-ranges 80

az network vnet subnet update \
  --resource-group rg-vm-demo \
  --vnet-name vnet-vm-demo \
  --name snet-app \
  --network-security-group nsg-app \
  --nat-gateway nat-vm-demo

az network public-ip create \
  --resource-group rg-vm-demo \
  --name pip-agw \
  --sku Standard

az network application-gateway create \
  --resource-group rg-vm-demo \
  --name agw-vm-demo \
  --sku Standard_v2 \
  --capacity 2 \
  --public-ip-address pip-agw \
  --vnet-name vnet-vm-demo \
  --subnet snet-agw

az network application-gateway address-pool create \
  --resource-group rg-vm-demo \
  --gateway-name agw-vm-demo \
  --name pool-app

az network application-gateway probe create \
  --resource-group rg-vm-demo \
  --gateway-name agw-vm-demo \
  --name probe-app \
  --protocol Http \
  --path /health

az network application-gateway http-settings create \
  --resource-group rg-vm-demo \
  --gateway-name agw-vm-demo \
  --name setting-app \
  --port 80 \
  --protocol Http \
  --probe probe-app

az vmss create \
  --resource-group rg-vm-demo \
  --name vmss-app \
  --image Ubuntu2204 \
  --instance-count 2 \
  --admin-username azureuser \
  --generate-ssh-keys \
  --vnet-name vnet-vm-demo \
  --subnet snet-app \
  --orchestration-mode Uniform \
  --assign-identity \
  --app-gateway agw-vm-demo \
  --backend-pool-name pool-app \
  --custom-data cloud-init.yaml \
  --public-ip-address ""

az storage account create \
  --resource-group rg-vm-demo \
  --name stvmdemoweu001 \
  --sku Standard_LRS \
  --kind StorageV2 \
  --public-network-access Disabled \
  --default-action Deny

az storage share-rm create \
  --resource-group rg-vm-demo \
  --storage-account stvmdemoweu001 \
  --name appshare \
  --quota 100

az servicebus namespace create \
  --resource-group rg-vm-demo \
  --name sb-vm-demo \
  --sku Premium \
  --capacity 1

az servicebus queue create \
  --resource-group rg-vm-demo \
  --namespace-name sb-vm-demo \
  --name jobs
```

Minimal `cloud-init.yaml` for the `--custom-data` file:

```yaml
#cloud-config
package_update: true
packages:
  - nginx
  - cifs-utils
write_files:
  - path: /var/www/html/index.html
    permissions: '0644'
    content: |
      vm-demo app
  - path: /var/www/html/health
    permissions: '0644'
    content: |
      ok
runcmd:
  - systemctl enable nginx
  - systemctl restart nginx
  - mkdir -p /mnt/appshare
  - printf "FILE_SHARE_HOST=stvmdemoweu001.file.core.windows.net\nSERVICEBUS_HOST=sb-vm-demo.servicebus.windows.net\n" > /etc/vm-demo.env
```

That bootstrap matches the Application Gateway backend HTTP settings on port `80` and the `/health` probe path.

Private connectivity and name resolution:

```bash
az network private-dns zone create \
  --resource-group rg-vm-demo \
  --name privatelink.file.core.windows.net

az network private-dns zone create \
  --resource-group rg-vm-demo \
  --name privatelink.servicebus.windows.net

az network private-dns link vnet create \
  --resource-group rg-vm-demo \
  --zone-name privatelink.file.core.windows.net \
  --name link-file \
  --virtual-network vnet-vm-demo \
  --registration-enabled false

az network private-dns link vnet create \
  --resource-group rg-vm-demo \
  --zone-name privatelink.servicebus.windows.net \
  --name link-bus \
  --virtual-network vnet-vm-demo \
  --registration-enabled false

STORAGE_ID=$(az storage account show \
  --resource-group rg-vm-demo \
  --name stvmdemoweu001 \
  --query id \
  --output tsv)

SERVICEBUS_ID=$(az servicebus namespace show \
  --resource-group rg-vm-demo \
  --name sb-vm-demo \
  --query id \
  --output tsv)

az network private-endpoint create \
  --resource-group rg-vm-demo \
  --name pe-files \
  --vnet-name vnet-vm-demo \
  --subnet snet-private-endpoints \
  --private-connection-resource-id "$STORAGE_ID" \
  --group-id file \
  --connection-name pe-files-conn

az network private-endpoint dns-zone-group create \
  --resource-group rg-vm-demo \
  --endpoint-name pe-files \
  --name files-zone-group \
  --private-dns-zone privatelink.file.core.windows.net \
  --zone-name files

az network private-endpoint create \
  --resource-group rg-vm-demo \
  --name pe-servicebus \
  --vnet-name vnet-vm-demo \
  --subnet snet-private-endpoints \
  --private-connection-resource-id "$SERVICEBUS_ID" \
  --group-id namespace \
  --connection-name pe-servicebus-conn

az network private-endpoint dns-zone-group create \
  --resource-group rg-vm-demo \
  --endpoint-name pe-servicebus \
  --name servicebus-zone-group \
  --private-dns-zone privatelink.servicebus.windows.net \
  --zone-name servicebus
```

Identity and access:

```bash
VMSS_PRINCIPAL_ID=$(az vmss show \
  --resource-group rg-vm-demo \
  --name vmss-app \
  --query identity.principalId \
  --output tsv)

STORAGE_ID=$(az storage account show \
  --resource-group rg-vm-demo \
  --name stvmdemoweu001 \
  --query id \
  --output tsv)

SERVICEBUS_ID=$(az servicebus namespace show \
  --resource-group rg-vm-demo \
  --name sb-vm-demo \
  --query id \
  --output tsv)

az role assignment create \
  --assignee-object-id "$VMSS_PRINCIPAL_ID" \
  --assignee-principal-type ServicePrincipal \
  --role "Storage File Data SMB Share Contributor" \
  --scope "$STORAGE_ID"

az role assignment create \
  --assignee-object-id "$VMSS_PRINCIPAL_ID" \
  --assignee-principal-type ServicePrincipal \
  --role "Azure Service Bus Data Receiver" \
  --scope "$SERVICEBUS_ID"
```

The [Bicep](https://learn.microsoft.com/azure/azure-resource-manager/bicep/overview) layout below keeps the same dependencies in one graph: NAT on the app subnet, private endpoints plus DNS zone groups, Application Gateway backend binding, and VMSS diagnostics.

### Azure Bicep structure

The same deployment reads cleanly when split like this:

```text
infra/
  main.bicep
  main.dev.bicepparam
  modules/
    network.bicep
    dns.bicep
    edge.bicep
    compute.bicep
    integrations.bicep
```

Module boundaries:

- `network.bicep`: VNet, subnets, NSGs, NAT, Bastion subnet
- `dns.bicep`: private DNS zones and VNet links
- `edge.bicep`: Application Gateway or public Load Balancer
- `compute.bicep`: VM or VM Scale Set, identity, bootstrap, diagnostics
- `integrations.bicep`: storage account, file share, Service Bus, private endpoints, DNS zone groups

Thin composition file:

```bicep
targetScope = 'resourceGroup'

param location string = resourceGroup().location
param environment string
param adminUsername string
@secure()
param adminPublicKey string

var prefix = 'vmdemo-${environment}'

module network './modules/network.bicep' = {
  name: 'network'
  params: {
    location: location
    prefix: prefix
  }
}

module dns './modules/dns.bicep' = {
  name: 'dns'
  params: {
    prefix: prefix
    vnetId: network.outputs.vnetId
  }
}

module edge './modules/edge.bicep' = {
  name: 'edge'
  params: {
    location: location
    prefix: prefix
    gatewaySubnetId: network.outputs.gatewaySubnetId
  }
}

module integrations './modules/integrations.bicep' = {
  name: 'integrations'
  params: {
    location: location
    prefix: prefix
    privateEndpointSubnetId: network.outputs.privateEndpointSubnetId
    fileZoneId: dns.outputs.fileZoneId
    busZoneId: dns.outputs.busZoneId
  }
}

module compute './modules/compute.bicep' = {
  name: 'compute'
  params: {
    location: location
    prefix: prefix
    adminUsername: adminUsername
    adminPublicKey: adminPublicKey
    appSubnetId: network.outputs.appSubnetId
    backendPoolId: edge.outputs.backendPoolId
    fileShareFqdn: integrations.outputs.fileShareFqdn
    serviceBusFqdn: integrations.outputs.serviceBusFqdn
  }
}
```

Network module excerpt:

```bicep
param location string
param prefix string

resource vnet 'Microsoft.Network/virtualNetworks@2024-05-01' = {
  name: '${prefix}-vnet'
  location: location
  properties: {
    addressSpace: {
      addressPrefixes: [
        '10.40.0.0/16'
      ]
    }
  }
}

resource appNsg 'Microsoft.Network/networkSecurityGroups@2024-05-01' = {
  name: '${prefix}-app-nsg'
  location: location
  properties: {
    securityRules: [
      {
        name: 'allow-http-from-agw'
        properties: {
          protocol: 'Tcp'
          sourcePortRange: '*'
          destinationPortRange: '80'
          sourceAddressPrefix: '10.40.1.0/24'
          destinationAddressPrefix: '*'
          access: 'Allow'
          priority: 100
          direction: 'Inbound'
        }
      }
    ]
  }
}

resource natPip 'Microsoft.Network/publicIPAddresses@2024-05-01' = {
  name: '${prefix}-nat-pip'
  location: location
  sku: {
    name: 'Standard'
  }
  properties: {
    publicIPAllocationMethod: 'Static'
  }
}

resource nat 'Microsoft.Network/natGateways@2024-05-01' = {
  name: '${prefix}-nat'
  location: location
  sku: {
    name: 'Standard'
  }
  properties: {
    publicIpAddresses: [
      {
        id: natPip.id
      }
    ]
  }
}

resource gatewaySubnet 'Microsoft.Network/virtualNetworks/subnets@2024-05-01' = {
  name: '${vnet.name}/agw'
  properties: {
    addressPrefix: '10.40.1.0/24'
  }
}

resource appSubnet 'Microsoft.Network/virtualNetworks/subnets@2024-05-01' = {
  name: '${vnet.name}/app'
  properties: {
    addressPrefix: '10.40.2.0/24'
    networkSecurityGroup: {
      id: appNsg.id
    }
    natGateway: {
      id: nat.id
    }
  }
}

resource privateEndpointSubnet 'Microsoft.Network/virtualNetworks/subnets@2024-05-01' = {
  name: '${vnet.name}/private-endpoints'
  properties: {
    addressPrefix: '10.40.3.0/24'
    privateEndpointNetworkPolicies: 'Disabled'
  }
}

resource bastionSubnet 'Microsoft.Network/virtualNetworks/subnets@2024-05-01' = {
  name: '${vnet.name}/AzureBastionSubnet'
  properties: {
    addressPrefix: '10.40.10.0/26'
  }
}

output vnetId string = vnet.id
output gatewaySubnetId string = gatewaySubnet.id
output appSubnetId string = appSubnet.id
output privateEndpointSubnetId string = privateEndpointSubnet.id
output bastionSubnetId string = bastionSubnet.id
```

DNS module excerpt:

```bicep
param prefix string
param vnetId string

resource fileZone 'Microsoft.Network/privateDnsZones@2024-06-01' = {
  name: 'privatelink.file.core.windows.net'
  location: 'global'
}

resource busZone 'Microsoft.Network/privateDnsZones@2024-06-01' = {
  name: 'privatelink.servicebus.windows.net'
  location: 'global'
}

resource fileLink 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2024-06-01' = {
  name: '${fileZone.name}/${prefix}-file-link'
  location: 'global'
  properties: {
    virtualNetwork: {
      id: vnetId
    }
    registrationEnabled: false
  }
}

resource busLink 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2024-06-01' = {
  name: '${busZone.name}/${prefix}-bus-link'
  location: 'global'
  properties: {
    virtualNetwork: {
      id: vnetId
    }
    registrationEnabled: false
  }
}

output fileZoneId string = fileZone.id
output busZoneId string = busZone.id
```

Edge module excerpt:

```bicep
param location string
param prefix string
param gatewaySubnetId string

resource publicIp 'Microsoft.Network/publicIPAddresses@2024-05-01' = {
  name: '${prefix}-agw-pip'
  location: location
  sku: {
    name: 'Standard'
  }
  properties: {
    publicIPAllocationMethod: 'Static'
  }
}

resource appGateway 'Microsoft.Network/applicationGateways@2024-05-01' = {
  name: '${prefix}-agw'
  location: location
  properties: {
    sku: {
      name: 'Standard_v2'
      tier: 'Standard_v2'
      capacity: 2
    }
    gatewayIPConfigurations: [
      {
        name: 'gw-ipcfg'
        properties: {
          subnet: {
            id: gatewaySubnetId
          }
        }
      }
    ]
    frontendIPConfigurations: [
      {
        name: 'public-frontend'
        properties: {
          publicIPAddress: {
            id: publicIp.id
          }
        }
      }
    ]
    frontendPorts: [
      {
        name: 'http-port'
        properties: {
          port: 80
        }
      }
    ]
    backendAddressPools: [
      {
        name: 'app-pool'
      }
    ]
    probes: [
      {
        name: 'app-probe'
        properties: {
          protocol: 'Http'
          path: '/health'
          interval: 30
          timeout: 30
          unhealthyThreshold: 3
          pickHostNameFromBackendHttpSettings: false
          match: {
            statusCodes: [
              '200-399'
            ]
          }
        }
      }
    ]
    backendHttpSettingsCollection: [
      {
        name: 'app-http'
        properties: {
          protocol: 'Http'
          port: 80
          requestTimeout: 30
          cookieBasedAffinity: 'Disabled'
          probe: {
            id: resourceId('Microsoft.Network/applicationGateways/probes', appGateway.name, 'app-probe')
          }
        }
      }
    ]
    httpListeners: [
      {
        name: 'http-listener'
        properties: {
          frontendIPConfiguration: {
            id: resourceId('Microsoft.Network/applicationGateways/frontendIPConfigurations', appGateway.name, 'public-frontend')
          }
          frontendPort: {
            id: resourceId('Microsoft.Network/applicationGateways/frontendPorts', appGateway.name, 'http-port')
          }
          protocol: 'Http'
        }
      }
    ]
    requestRoutingRules: [
      {
        name: 'app-rule'
        properties: {
          ruleType: 'Basic'
          priority: 100
          httpListener: {
            id: resourceId('Microsoft.Network/applicationGateways/httpListeners', appGateway.name, 'http-listener')
          }
          backendAddressPool: {
            id: resourceId('Microsoft.Network/applicationGateways/backendAddressPools', appGateway.name, 'app-pool')
          }
          backendHttpSettings: {
            id: resourceId('Microsoft.Network/applicationGateways/backendHttpSettingsCollection', appGateway.name, 'app-http')
          }
        }
      }
    ]
  }
}

output backendPoolId string = resourceId('Microsoft.Network/applicationGateways/backendAddressPools', appGateway.name, 'app-pool')
```

Compute module excerpt with VM Scale Set:

```bicep
param location string
param prefix string
param adminUsername string
@secure()
param adminPublicKey string
param appSubnetId string
param backendPoolId string
param fileShareFqdn string
param serviceBusFqdn string

var cloudInit = '''
#cloud-config
package_update: true
packages:
  - nginx
  - cifs-utils
write_files:
  - path: /var/www/html/index.html
    permissions: '0644'
    content: |
      vm-demo app
  - path: /var/www/html/health
    permissions: '0644'
    content: |
      ok
runcmd:
  - systemctl enable nginx
  - systemctl restart nginx
  - mkdir -p /mnt/appshare
  - printf "FILE_SHARE_HOST=${fileShareFqdn}\nSERVICEBUS_HOST=${serviceBusFqdn}\n" > /etc/vm-demo.env
'''

resource vmss 'Microsoft.Compute/virtualMachineScaleSets@2024-03-01' = {
  name: '${prefix}-vmss'
  location: location
  sku: {
    name: 'Standard_B2s'
    tier: 'Standard'
    capacity: 2
  }
  identity: {
    type: 'SystemAssigned'
  }
  properties: {
    overprovision: false
    singlePlacementGroup: false
    upgradePolicy: {
      mode: 'Automatic'
    }
    virtualMachineProfile: {
      diagnosticsProfile: {
        bootDiagnostics: {
          enabled: true
        }
      }
      osProfile: {
        computerNamePrefix: 'appvm'
        adminUsername: adminUsername
        customData: base64(cloudInit)
        linuxConfiguration: {
          disablePasswordAuthentication: true
          ssh: {
            publicKeys: [
              {
                path: '/home/${adminUsername}/.ssh/authorized_keys'
                keyData: adminPublicKey
              }
            ]
          }
        }
      }
      storageProfile: {
        imageReference: {
          publisher: 'Canonical'
          offer: '0001-com-ubuntu-server-jammy'
          sku: '22_04-lts-gen2'
          version: 'latest'
        }
      }
      networkProfile: {
        networkInterfaceConfigurations: [
          {
            name: 'nic'
            properties: {
              primary: true
              ipConfigurations: [
                {
                  name: 'ipconfig'
                  properties: {
                    subnet: {
                      id: appSubnetId
                    }
                    applicationGatewayBackendAddressPools: [
                      {
                        id: backendPoolId
                      }
                    ]
                  }
                }
              ]
            }
          }
        ]
      }
    }
  }
}

output principalId string = vmss.identity.principalId
```

Integration module excerpt:

```bicep
param location string
param prefix string
param privateEndpointSubnetId string
param fileZoneId string
param busZoneId string

resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: take(replace('${prefix}files', '-', ''), 24)
  location: location
  sku: {
    name: 'Standard_LRS'
  }
  kind: 'StorageV2'
  properties: {
    minimumTlsVersion: 'TLS1_2'
    publicNetworkAccess: 'Disabled'
    networkAcls: {
      defaultAction: 'Deny'
      bypass: 'AzureServices'
    }
  }
}

resource fileShare 'Microsoft.Storage/storageAccounts/fileServices/shares@2024-01-01' = {
  name: '${storage.name}/default/appshare'
}

resource bus 'Microsoft.ServiceBus/namespaces@2024-01-01' = {
  name: '${prefix}-sb'
  location: location
  sku: {
    name: 'Premium'
    tier: 'Premium'
    capacity: 1
  }
  properties: {
    publicNetworkAccess: 'Disabled'
  }
}

resource queue 'Microsoft.ServiceBus/namespaces/queues@2024-01-01' = {
  name: '${bus.name}/jobs'
}

resource filePrivateEndpoint 'Microsoft.Network/privateEndpoints@2024-05-01' = {
  name: '${prefix}-files-pe'
  location: location
  properties: {
    subnet: {
      id: privateEndpointSubnetId
    }
    privateLinkServiceConnections: [
      {
        name: 'files-conn'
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
        name: 'file-zone'
        properties: {
          privateDnsZoneId: fileZoneId
        }
      }
    ]
  }
}

resource busPrivateEndpoint 'Microsoft.Network/privateEndpoints@2024-05-01' = {
  name: '${prefix}-servicebus-pe'
  location: location
  properties: {
    subnet: {
      id: privateEndpointSubnetId
    }
    privateLinkServiceConnections: [
      {
        name: 'servicebus-conn'
        properties: {
          privateLinkServiceId: bus.id
          groupIds: [
            'namespace'
          ]
        }
      }
    ]
  }
}

resource busZoneGroup 'Microsoft.Network/privateEndpoints/privateDnsZoneGroups@2024-05-01' = {
  name: '${busPrivateEndpoint.name}/default'
  properties: {
    privateDnsZoneConfigs: [
      {
        name: 'bus-zone'
        properties: {
          privateDnsZoneId: busZoneId
        }
      }
    ]
  }
}

output fileShareFqdn string = '${storage.name}.file.core.windows.net'
output serviceBusFqdn string = '${bus.name}.servicebus.windows.net'
```

Deployment commands:

```bash
az bicep build --file .\infra\main.bicep

az deployment group what-if \
  --resource-group rg-vm-demo \
  --template-file .\infra\main.bicep \
  --parameters .\infra\main.dev.bicepparam

az deployment group create \
  --resource-group rg-vm-demo \
  --template-file .\infra\main.bicep \
  --parameters .\infra\main.dev.bicepparam
```

### Azure notes that affect the model

- Application Gateway is the layer 7 counterpart to AWS ALB.
- Azure Load Balancer is the layer 4 counterpart to AWS NLB.
- VM Scale Set is the closest Azure “VM set” concept.
- Azure portal browser-based access to private VMs is centered on Bastion, with Serial Console as the recovery path.
- Service Bus private endpoints require a Premium namespace in this model.
- Azure Files private access usually means private endpoints plus the `privatelink.file.core.windows.net` zone.
- Service Bus private access also uses private endpoints and its own private DNS zone.
- A private VM subnet often still needs an outbound path for package installation or image updates. NAT Gateway is the standard pattern when public IPs are removed from the instances.

## Part 2: AWS

### Target architecture

For the AWS half, the compact production-style shape is:

- one VPC
- two public subnets for the ALB
- two private subnets for EC2 instances
- one Auto Scaling group from one launch template
- one ALB for HTTP or HTTPS ingress
- one public DNS record for the application hostname
- one security group for the ALB and one for the app instances
- one NAT Gateway when private instances need outbound internet access
- one Route 53 private hosted zone
- one EFS file system with mount targets in the private subnets
- one SQS queue
- one single-AZ RDS for PostgreSQL instance in private subnets
- one DB subnet group and one security group for the RDS instance
- one Secrets Manager secret for application credentials or connection values
- one ACM certificate for HTTPS on the ALB
- one instance profile with IAM permissions
- VPC endpoints where service access should stay private
- one scaling policy for the Auto Scaling group
- one CloudWatch log group and metrics or alarms for observability

### AWS reading path

Read the deployment in this order:

1. VPC, subnets, Internet Gateway, route tables, NAT
2. security groups
3. ALB or NLB
4. launch template and Auto Scaling group
5. EFS and mount targets
6. RDS subnet group, security group, and PostgreSQL instance
7. SQS and VPC endpoints
8. Route 53 private and public DNS records
9. IAM role, Secrets Manager access, and user data
10. ACM certificate and HTTPS listener
11. scaling policy and CloudWatch or SSM integration

### AWS resource mapping

| Need | AWS resource |
|---|---|
| public HTTP entry | `AWS::ElasticLoadBalancingV2::LoadBalancer` with `Type: application` |
| public TCP entry | `AWS::ElasticLoadBalancingV2::LoadBalancer` with `Type: network` |
| single VM | `AWS::EC2::Instance` |
| VM set | `AWS::AutoScaling::AutoScalingGroup` plus `AWS::EC2::LaunchTemplate` |
| network boundary | `AWS::EC2::VPC` |
| internal name resolution | `AWS::Route53::HostedZone` with VPC association |
| file share | `AWS::EFS::FileSystem` and mount targets |
| queue | `AWS::SQS::Queue` |
| relational database | `AWS::RDS::DBInstance` and `AWS::RDS::DBSubnetGroup` |
| private service path | `AWS::EC2::VPCEndpoint` |
| secret store | `AWS::SecretsManager::Secret` |
| public DNS and TLS | `AWS::Route53::RecordSet`, `AWS::CertificateManager::Certificate`, and ALB HTTPS listener |
| scaling policy | `AWS::AutoScaling::ScalingPolicy` |
| application telemetry | `AWS::Logs::LogGroup` and CloudWatch alarms |

### AWS console direct access

Console-based direct access to an EC2 instance usually means one of these paths:

| Access path | AWS service | Network shape | Notes |
|---|---|---|---|
| browser-based SSH from the console | EC2 Instance Connect or EC2 Instance Connect Endpoint | public instance for direct internet path, or private instance through an endpoint | interactive shell path from the AWS console |
| browser-based shell through the management plane | AWS Systems Manager Session Manager | instance stays private; SSM agent, IAM role, and SSM endpoints or internet path required | management-plane shell without inbound SSH |
| browser-based serial access | EC2 Serial Console | instance-level recovery path | boot and login recovery path |
| direct SSH or RDP to public IP | security group plus public IP | instance is directly exposed | operationally different from a private-subnet example |

For the private-subnet model in this post, the normal path is:

1. keep the EC2 instances in private subnets
2. attach an IAM role with [AWS Systems Manager Session Manager](https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager.html) permissions
3. ensure the SSM agent can reach Systems Manager, either through NAT or [interface VPC endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/create-interface-endpoint.html)
4. open the instance in the AWS console and start a Session Manager session

For browser SSH instead of Session Manager, use an [EC2 Instance Connect Endpoint](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/connect-with-ec2-instance-connect-endpoint.html) in the VPC and target the private instance through that endpoint.

Minimal Session Manager prerequisites in CLI form:

```bash
aws iam attach-role-policy \
  --role-name ec2-vm-demo \
  --policy-arn arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore

aws ec2 create-vpc-endpoint \
  --vpc-id vpc-1234567890 \
  --service-name com.amazonaws.eu-west-1.ssm \
  --vpc-endpoint-type Interface \
  --subnet-ids subnet-private-a subnet-private-b \
  --security-group-ids sg-endpoint

aws ec2 create-vpc-endpoint \
  --vpc-id vpc-1234567890 \
  --service-name com.amazonaws.eu-west-1.ec2messages \
  --vpc-endpoint-type Interface \
  --subnet-ids subnet-private-a subnet-private-b \
  --security-group-ids sg-endpoint

aws ec2 create-vpc-endpoint \
  --vpc-id vpc-1234567890 \
  --service-name com.amazonaws.eu-west-1.ssmmessages \
  --vpc-endpoint-type Interface \
  --subnet-ids subnet-private-a subnet-private-b \
  --security-group-ids sg-endpoint
```

The AWS console path is then:

1. open the instance in the EC2 console
2. choose **Connect**
3. choose **Session Manager**, **EC2 Instance Connect**, or **EC2 Serial Console**

For an Auto Scaling group, access targets one EC2 instance created by the group rather than the group object itself.

### AWS CLI flow

The direct CLI flow is longer because VPC routing, security groups, ALB listeners, Auto Scaling, IAM, endpoints, and hosted-zone records are separate steps.

```bash
aws ec2 create-vpc \
  --cidr-block 10.50.0.0/16

aws ec2 create-subnet \
  --vpc-id vpc-1234567890 \
  --cidr-block 10.50.1.0/24 \
  --availability-zone eu-west-1a

aws ec2 create-subnet \
  --vpc-id vpc-1234567890 \
  --cidr-block 10.50.2.0/24 \
  --availability-zone eu-west-1b

aws ec2 create-subnet \
  --vpc-id vpc-1234567890 \
  --cidr-block 10.50.11.0/24 \
  --availability-zone eu-west-1a

aws ec2 create-subnet \
  --vpc-id vpc-1234567890 \
  --cidr-block 10.50.12.0/24 \
  --availability-zone eu-west-1b

aws ec2 create-internet-gateway

aws ec2 attach-internet-gateway \
  --vpc-id vpc-1234567890 \
  --internet-gateway-id igw-1234567890

aws ec2 allocate-address \
  --domain vpc

aws ec2 create-nat-gateway \
  --subnet-id subnet-public-a \
  --allocation-id eipalloc-1234567890

aws ec2 create-route-table \
  --vpc-id vpc-1234567890

aws ec2 create-route-table \
  --vpc-id vpc-1234567890

aws ec2 create-route \
  --route-table-id rtb-public \
  --destination-cidr-block 0.0.0.0/0 \
  --gateway-id igw-1234567890

aws ec2 create-route \
  --route-table-id rtb-private-a \
  --destination-cidr-block 0.0.0.0/0 \
  --nat-gateway-id nat-1234567890

aws ec2 create-route \
  --route-table-id rtb-private-b \
  --destination-cidr-block 0.0.0.0/0 \
  --nat-gateway-id nat-1234567890

aws ec2 create-route-table \
  --vpc-id vpc-1234567890

aws ec2 associate-route-table \
  --subnet-id subnet-public-a \
  --route-table-id rtb-public

aws ec2 associate-route-table \
  --subnet-id subnet-public-b \
  --route-table-id rtb-public

aws ec2 associate-route-table \
  --subnet-id subnet-private-a \
  --route-table-id rtb-private-a

aws ec2 associate-route-table \
  --subnet-id subnet-private-b \
  --route-table-id rtb-private-b

aws ec2 create-security-group \
  --group-name sg-alb \
  --description "ALB ingress" \
  --vpc-id vpc-1234567890

aws ec2 create-security-group \
  --group-name sg-app \
  --description "App ingress from ALB" \
  --vpc-id vpc-1234567890

aws ec2 create-security-group \
  --group-name sg-endpoint \
  --description "VPC endpoint ingress from app" \
  --vpc-id vpc-1234567890

aws ec2 create-security-group \
  --group-name sg-efs \
  --description "EFS ingress from app" \
  --vpc-id vpc-1234567890

aws ec2 authorize-security-group-ingress \
  --group-id sg-alb \
  --ip-permissions IpProtocol=tcp,FromPort=80,ToPort=80,IpRanges='[{CidrIp=0.0.0.0/0}]'

aws ec2 authorize-security-group-ingress \
  --group-id sg-app \
  --ip-permissions IpProtocol=tcp,FromPort=80,ToPort=80,UserIdGroupPairs='[{GroupId=sg-alb}]'

aws ec2 authorize-security-group-ingress \
  --group-id sg-endpoint \
  --ip-permissions IpProtocol=tcp,FromPort=443,ToPort=443,UserIdGroupPairs='[{GroupId=sg-app}]'

aws ec2 authorize-security-group-ingress \
  --group-id sg-efs \
  --ip-permissions IpProtocol=tcp,FromPort=2049,ToPort=2049,UserIdGroupPairs='[{GroupId=sg-app}]'

aws elbv2 create-load-balancer \
  --name alb-vm-demo \
  --type application \
  --scheme internet-facing \
  --subnets subnet-public-a subnet-public-b \
  --security-groups sg-alb

aws elbv2 create-target-group \
  --name tg-vm-demo \
  --protocol HTTP \
  --port 80 \
  --vpc-id vpc-1234567890 \
  --target-type instance \
  --health-check-path /health

aws elbv2 create-listener \
  --load-balancer-arn arn:aws:elasticloadbalancing:eu-west-1:123456789012:loadbalancer/app/alb-vm-demo/abc123 \
  --protocol HTTP \
  --port 80 \
  --default-actions Type=forward,TargetGroupArn=arn:aws:elasticloadbalancing:eu-west-1:123456789012:targetgroup/tg-vm-demo/abc123

aws efs create-file-system \
  --creation-token vm-demo-efs

aws efs create-mount-target \
  --file-system-id fs-1234567890 \
  --subnet-id subnet-private-a \
  --security-groups sg-efs

aws efs create-mount-target \
  --file-system-id fs-1234567890 \
  --subnet-id subnet-private-b \
  --security-groups sg-efs

aws sqs create-queue \
  --queue-name jobs
```

Launch template and Auto Scaling group:

```bash
aws iam create-role \
  --role-name ec2-vm-demo \
  --assume-role-policy-document file://trust-policy.json

aws iam attach-role-policy \
  --role-name ec2-vm-demo \
  --policy-arn arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore

aws iam put-role-policy \
  --role-name ec2-vm-demo \
  --policy-name sqs-app-access \
  --policy-document file://sqs-policy.json

aws iam create-instance-profile \
  --instance-profile-name ec2-vm-demo

aws iam add-role-to-instance-profile \
  --instance-profile-name ec2-vm-demo \
  --role-name ec2-vm-demo

aws ec2 create-launch-template \
  --launch-template-name lt-vm-demo \
  --launch-template-data '{
    "ImageId":"ami-xxxxxxxx",
    "InstanceType":"t3.small",
    "IamInstanceProfile":{"Name":"ec2-vm-demo"},
    "SecurityGroupIds":["sg-app"],
    "UserData":"<base64-encoded-user-data-web.sh>"
  }'

aws autoscaling create-auto-scaling-group \
  --auto-scaling-group-name asg-vm-demo \
  --launch-template LaunchTemplateName=lt-vm-demo,Version='$Latest' \
  --min-size 2 \
  --max-size 4 \
  --desired-capacity 2 \
  --vpc-zone-identifier subnet-private-a,subnet-private-b \
  --target-group-arns arn:aws:elasticloadbalancing:eu-west-1:123456789012:targetgroup/tg-vm-demo/abc123
```

Minimal `user-data-web.sh` before Base64 encoding:

```bash
#!/bin/bash
set -eux
FILE_SYSTEM_ID="<file-system-id>"
QUEUE_URL="<queue-url>"
dnf -y update || yum -y update
dnf -y install nginx amazon-efs-utils || yum -y install nginx amazon-efs-utils
mkdir -p /mnt/appshare
mount -t efs "${FILE_SYSTEM_ID}":/ /mnt/appshare
printf 'vm-demo app\n' > /usr/share/nginx/html/index.html
printf 'ok\n' > /usr/share/nginx/html/health
printf "QUEUE_URL=${QUEUE_URL}\n" > /etc/vm-demo.env
systemctl enable nginx
systemctl restart nginx
```

That bootstrap matches the ALB listener and target group on port `80`, with the health check path set to `/health`.

Private service access and DNS:

```bash
aws ec2 create-vpc-endpoint \
  --vpc-id vpc-1234567890 \
  --service-name com.amazonaws.eu-west-1.sqs \
  --vpc-endpoint-type Interface \
  --subnet-ids subnet-private-a subnet-private-b \
  --security-group-ids sg-endpoint

aws ec2 create-vpc-endpoint \
  --vpc-id vpc-1234567890 \
  --service-name com.amazonaws.eu-west-1.ssm \
  --vpc-endpoint-type Interface \
  --subnet-ids subnet-private-a subnet-private-b \
  --security-group-ids sg-endpoint

aws ec2 create-vpc-endpoint \
  --vpc-id vpc-1234567890 \
  --service-name com.amazonaws.eu-west-1.ec2messages \
  --vpc-endpoint-type Interface \
  --subnet-ids subnet-private-a subnet-private-b \
  --security-group-ids sg-endpoint

aws ec2 create-vpc-endpoint \
  --vpc-id vpc-1234567890 \
  --service-name com.amazonaws.eu-west-1.ssmmessages \
  --vpc-endpoint-type Interface \
  --subnet-ids subnet-private-a subnet-private-b \
  --security-group-ids sg-endpoint

aws route53 create-hosted-zone \
  --name internal.vm-demo.local \
  --vpc VPCRegion=eu-west-1,VPCId=vpc-1234567890 \
  --hosted-zone-config Comment="private zone",PrivateZone=true \
  --caller-reference vm-demo-001

aws route53 change-resource-record-sets \
  --hosted-zone-id Z1234567890 \
  --change-batch '{
    "Changes": [
      {
        "Action": "UPSERT",
        "ResourceRecordSet": {
          "Name": "app.internal.vm-demo.local",
          "Type": "CNAME",
          "TTL": 60,
          "ResourceRecords": [
            {
              "Value": "alb-vm-demo-123456.eu-west-1.elb.amazonaws.com"
            }
          ]
        }
      }
    ]
  }'
```

The [CloudFormation](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/Welcome.html) layout below keeps the same objects in one declarative graph: VPC routing, ALB listeners and target groups, EFS mount targets, SQS and SSM endpoints, IAM policies, and the private hosted-zone record.

### AWS CloudFormation structure

The same model reads cleanly with a thin root stack:

```text
infra/
  root.yaml
  params/
    dev.json
  stacks/
    network.yaml
    edge.yaml
    integrations.yaml
    compute.yaml
    dns.yaml
```

Stack boundaries:

- `network.yaml`: VPC, subnets, route tables, Internet Gateway, NAT, security groups
- `edge.yaml`: ALB, listeners, target groups
- `integrations.yaml`: EFS, SQS, VPC endpoints
- `compute.yaml`: launch template, Auto Scaling group, IAM role, user data
- `dns.yaml`: Route 53 private hosted zone and records

Thin root stack:

```yaml
AWSTemplateFormatVersion: '2010-09-09'
Description: VM demo root stack

Parameters:
  KeyName:
    Type: AWS::EC2::KeyPair::KeyName

Resources:
  NetworkStack:
    Type: AWS::CloudFormation::Stack
    Properties:
      TemplateURL: https://example-bucket.s3.amazonaws.com/stacks/network.yaml

  EdgeStack:
    Type: AWS::CloudFormation::Stack
    Properties:
      TemplateURL: https://example-bucket.s3.amazonaws.com/stacks/edge.yaml
      Parameters:
        VpcId: !GetAtt NetworkStack.Outputs.VpcId
        PublicSubnetA: !GetAtt NetworkStack.Outputs.PublicSubnetA
        PublicSubnetB: !GetAtt NetworkStack.Outputs.PublicSubnetB
        AlbSecurityGroupId: !GetAtt NetworkStack.Outputs.AlbSecurityGroupId

  IntegrationsStack:
    Type: AWS::CloudFormation::Stack
    Properties:
      TemplateURL: https://example-bucket.s3.amazonaws.com/stacks/integrations.yaml
      Parameters:
        VpcId: !GetAtt NetworkStack.Outputs.VpcId
        PrivateSubnetA: !GetAtt NetworkStack.Outputs.PrivateSubnetA
        PrivateSubnetB: !GetAtt NetworkStack.Outputs.PrivateSubnetB
        EfsSecurityGroupId: !GetAtt NetworkStack.Outputs.EfsSecurityGroupId
        EndpointSecurityGroupId: !GetAtt NetworkStack.Outputs.EndpointSecurityGroupId

  ComputeStack:
    Type: AWS::CloudFormation::Stack
    Properties:
      TemplateURL: https://example-bucket.s3.amazonaws.com/stacks/compute.yaml
      Parameters:
        KeyName: !Ref KeyName
        PrivateSubnetA: !GetAtt NetworkStack.Outputs.PrivateSubnetA
        PrivateSubnetB: !GetAtt NetworkStack.Outputs.PrivateSubnetB
        AppSecurityGroupId: !GetAtt NetworkStack.Outputs.AppSecurityGroupId
        TargetGroupArn: !GetAtt EdgeStack.Outputs.TargetGroupArn
        FileSystemId: !GetAtt IntegrationsStack.Outputs.FileSystemId
        QueueArn: !GetAtt IntegrationsStack.Outputs.QueueArn
        QueueUrl: !GetAtt IntegrationsStack.Outputs.QueueUrl

  DnsStack:
    Type: AWS::CloudFormation::Stack
    Properties:
      TemplateURL: https://example-bucket.s3.amazonaws.com/stacks/dns.yaml
      Parameters:
        VpcId: !GetAtt NetworkStack.Outputs.VpcId
        AlbDnsName: !GetAtt EdgeStack.Outputs.AlbDnsName

Outputs:
  AlbDnsName:
    Value: !GetAtt EdgeStack.Outputs.AlbDnsName
  AppPrivateName:
    Value: !GetAtt DnsStack.Outputs.AppPrivateName
```

Network stack excerpt:

```yaml
AWSTemplateFormatVersion: '2010-09-09'
Description: Network stack

Resources:
  Vpc:
    Type: AWS::EC2::VPC
    Properties:
      CidrBlock: 10.50.0.0/16
      EnableDnsSupport: true
      EnableDnsHostnames: true

  PublicSubnetA:
    Type: AWS::EC2::Subnet
    Properties:
      VpcId: !Ref Vpc
      CidrBlock: 10.50.1.0/24
      MapPublicIpOnLaunch: true
      AvailabilityZone: !Select [0, !GetAZs '']

  PublicSubnetB:
    Type: AWS::EC2::Subnet
    Properties:
      VpcId: !Ref Vpc
      CidrBlock: 10.50.2.0/24
      MapPublicIpOnLaunch: true
      AvailabilityZone: !Select [1, !GetAZs '']

  PrivateSubnetA:
    Type: AWS::EC2::Subnet
    Properties:
      VpcId: !Ref Vpc
      CidrBlock: 10.50.11.0/24
      AvailabilityZone: !Select [0, !GetAZs '']

  PrivateSubnetB:
    Type: AWS::EC2::Subnet
    Properties:
      VpcId: !Ref Vpc
      CidrBlock: 10.50.12.0/24
      AvailabilityZone: !Select [1, !GetAZs '']

  InternetGateway:
    Type: AWS::EC2::InternetGateway

  VpcGatewayAttachment:
    Type: AWS::EC2::VPCGatewayAttachment
    Properties:
      VpcId: !Ref Vpc
      InternetGatewayId: !Ref InternetGateway

  NatEip:
    Type: AWS::EC2::EIP
    Properties:
      Domain: vpc

  NatGateway:
    Type: AWS::EC2::NatGateway
    Properties:
      AllocationId: !GetAtt NatEip.AllocationId
      SubnetId: !Ref PublicSubnetA

  PublicRouteTable:
    Type: AWS::EC2::RouteTable
    Properties:
      VpcId: !Ref Vpc

  PublicDefaultRoute:
    Type: AWS::EC2::Route
    DependsOn: VpcGatewayAttachment
    Properties:
      RouteTableId: !Ref PublicRouteTable
      DestinationCidrBlock: 0.0.0.0/0
      GatewayId: !Ref InternetGateway

  PublicRouteAssociationA:
    Type: AWS::EC2::SubnetRouteTableAssociation
    Properties:
      RouteTableId: !Ref PublicRouteTable
      SubnetId: !Ref PublicSubnetA

  PublicRouteAssociationB:
    Type: AWS::EC2::SubnetRouteTableAssociation
    Properties:
      RouteTableId: !Ref PublicRouteTable
      SubnetId: !Ref PublicSubnetB

  PrivateRouteTableA:
    Type: AWS::EC2::RouteTable
    Properties:
      VpcId: !Ref Vpc

  PrivateRouteA:
    Type: AWS::EC2::Route
    Properties:
      RouteTableId: !Ref PrivateRouteTableA
      DestinationCidrBlock: 0.0.0.0/0
      NatGatewayId: !Ref NatGateway

  PrivateRouteAssociationA:
    Type: AWS::EC2::SubnetRouteTableAssociation
    Properties:
      RouteTableId: !Ref PrivateRouteTableA
      SubnetId: !Ref PrivateSubnetA

  PrivateRouteTableB:
    Type: AWS::EC2::RouteTable
    Properties:
      VpcId: !Ref Vpc

  PrivateRouteB:
    Type: AWS::EC2::Route
    Properties:
      RouteTableId: !Ref PrivateRouteTableB
      DestinationCidrBlock: 0.0.0.0/0
      NatGatewayId: !Ref NatGateway

  PrivateRouteAssociationB:
    Type: AWS::EC2::SubnetRouteTableAssociation
    Properties:
      RouteTableId: !Ref PrivateRouteTableB
      SubnetId: !Ref PrivateSubnetB

  AlbSecurityGroup:
    Type: AWS::EC2::SecurityGroup
    Properties:
      GroupDescription: ALB ingress from the internet
      VpcId: !Ref Vpc
      SecurityGroupIngress:
        - IpProtocol: tcp
          FromPort: 80
          ToPort: 80
          CidrIp: 0.0.0.0/0

  AppSecurityGroup:
    Type: AWS::EC2::SecurityGroup
    Properties:
      GroupDescription: app ingress from the ALB
      VpcId: !Ref Vpc
      SecurityGroupIngress:
        - IpProtocol: tcp
          FromPort: 80
          ToPort: 80
          SourceSecurityGroupId: !Ref AlbSecurityGroup

  EfsSecurityGroup:
    Type: AWS::EC2::SecurityGroup
    Properties:
      GroupDescription: EFS ingress from the app tier
      VpcId: !Ref Vpc
      SecurityGroupIngress:
        - IpProtocol: tcp
          FromPort: 2049
          ToPort: 2049
          SourceSecurityGroupId: !Ref AppSecurityGroup

  EndpointSecurityGroup:
    Type: AWS::EC2::SecurityGroup
    Properties:
      GroupDescription: VPC endpoint ingress from the app tier
      VpcId: !Ref Vpc
      SecurityGroupIngress:
        - IpProtocol: tcp
          FromPort: 443
          ToPort: 443
          SourceSecurityGroupId: !Ref AppSecurityGroup

Outputs:
  VpcId:
    Value: !Ref Vpc
  PublicSubnetA:
    Value: !Ref PublicSubnetA
  PublicSubnetB:
    Value: !Ref PublicSubnetB
  PrivateSubnetA:
    Value: !Ref PrivateSubnetA
  PrivateSubnetB:
    Value: !Ref PrivateSubnetB
  AlbSecurityGroupId:
    Value: !Ref AlbSecurityGroup
  AppSecurityGroupId:
    Value: !Ref AppSecurityGroup
  EfsSecurityGroupId:
    Value: !Ref EfsSecurityGroup
  EndpointSecurityGroupId:
    Value: !Ref EndpointSecurityGroup
```

Edge stack excerpt:

```yaml
AWSTemplateFormatVersion: '2010-09-09'
Description: Edge stack

Parameters:
  VpcId:
    Type: String
  PublicSubnetA:
    Type: String
  PublicSubnetB:
    Type: String
  AlbSecurityGroupId:
    Type: String

Resources:
  Alb:
    Type: AWS::ElasticLoadBalancingV2::LoadBalancer
    Properties:
      Type: application
      Scheme: internet-facing
      SecurityGroups:
        - !Ref AlbSecurityGroupId
      Subnets:
        - !Ref PublicSubnetA
        - !Ref PublicSubnetB

  AppTargetGroup:
    Type: AWS::ElasticLoadBalancingV2::TargetGroup
    Properties:
      Port: 80
      Protocol: HTTP
      TargetType: instance
      VpcId: !Ref VpcId
      HealthCheckPath: /health

  HttpListener:
    Type: AWS::ElasticLoadBalancingV2::Listener
    Properties:
      LoadBalancerArn: !Ref Alb
      Port: 80
      Protocol: HTTP
      DefaultActions:
        - Type: forward
          TargetGroupArn: !Ref AppTargetGroup

Outputs:
  AlbDnsName:
    Value: !GetAtt Alb.DNSName
  TargetGroupArn:
    Value: !Ref AppTargetGroup
```

Integrations stack excerpt:

```yaml
AWSTemplateFormatVersion: '2010-09-09'
Description: Integrations stack

Parameters:
  VpcId:
    Type: String
  PrivateSubnetA:
    Type: String
  PrivateSubnetB:
    Type: String
  EfsSecurityGroupId:
    Type: String
  EndpointSecurityGroupId:
    Type: String

Resources:
  FileSystem:
    Type: AWS::EFS::FileSystem
    Properties:
      Encrypted: true

  MountTargetA:
    Type: AWS::EFS::MountTarget
    Properties:
      FileSystemId: !Ref FileSystem
      SubnetId: !Ref PrivateSubnetA
      SecurityGroups:
        - !Ref EfsSecurityGroupId

  MountTargetB:
    Type: AWS::EFS::MountTarget
    Properties:
      FileSystemId: !Ref FileSystem
      SubnetId: !Ref PrivateSubnetB
      SecurityGroups:
        - !Ref EfsSecurityGroupId

  Queue:
    Type: AWS::SQS::Queue
    Properties:
      QueueName: jobs

  SqsEndpoint:
    Type: AWS::EC2::VPCEndpoint
    Properties:
      VpcId: !Ref VpcId
      ServiceName: !Sub com.amazonaws.${AWS::Region}.sqs
      VpcEndpointType: Interface
      SubnetIds:
        - !Ref PrivateSubnetA
        - !Ref PrivateSubnetB
      SecurityGroupIds:
        - !Ref EndpointSecurityGroupId

  SsmEndpoint:
    Type: AWS::EC2::VPCEndpoint
    Properties:
      VpcId: !Ref VpcId
      ServiceName: !Sub com.amazonaws.${AWS::Region}.ssm
      VpcEndpointType: Interface
      SubnetIds:
        - !Ref PrivateSubnetA
        - !Ref PrivateSubnetB
      SecurityGroupIds:
        - !Ref EndpointSecurityGroupId

  Ec2MessagesEndpoint:
    Type: AWS::EC2::VPCEndpoint
    Properties:
      VpcId: !Ref VpcId
      ServiceName: !Sub com.amazonaws.${AWS::Region}.ec2messages
      VpcEndpointType: Interface
      SubnetIds:
        - !Ref PrivateSubnetA
        - !Ref PrivateSubnetB
      SecurityGroupIds:
        - !Ref EndpointSecurityGroupId

  SsmMessagesEndpoint:
    Type: AWS::EC2::VPCEndpoint
    Properties:
      VpcId: !Ref VpcId
      ServiceName: !Sub com.amazonaws.${AWS::Region}.ssmmessages
      VpcEndpointType: Interface
      SubnetIds:
        - !Ref PrivateSubnetA
        - !Ref PrivateSubnetB
      SecurityGroupIds:
        - !Ref EndpointSecurityGroupId

Outputs:
  FileSystemId:
    Value: !Ref FileSystem
  QueueArn:
    Value: !GetAtt Queue.Arn
  QueueUrl:
    Value: !Ref Queue
```

Compute stack excerpt:

```yaml
AWSTemplateFormatVersion: '2010-09-09'
Description: Compute stack

Parameters:
  PrivateSubnetA:
    Type: String
  PrivateSubnetB:
    Type: String
  AppSecurityGroupId:
    Type: String
  TargetGroupArn:
    Type: String
  FileSystemId:
    Type: String
  QueueArn:
    Type: String
  QueueUrl:
    Type: String
  KeyName:
    Type: AWS::EC2::KeyPair::KeyName

Resources:
  AppRole:
    Type: AWS::IAM::Role
    Properties:
      AssumeRolePolicyDocument:
        Version: '2012-10-17'
        Statement:
          - Effect: Allow
            Principal:
              Service: ec2.amazonaws.com
            Action: sts:AssumeRole
      ManagedPolicyArns:
        - arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore
      Policies:
        - PolicyName: sqs-access
          PolicyDocument:
            Version: '2012-10-17'
            Statement:
              - Effect: Allow
                Action:
                  - sqs:GetQueueUrl
                  - sqs:GetQueueAttributes
                  - sqs:ReceiveMessage
                  - sqs:DeleteMessage
                  - sqs:SendMessage
                Resource: !Ref QueueArn

  AppInstanceProfile:
    Type: AWS::IAM::InstanceProfile
    Properties:
      Roles:
        - !Ref AppRole

  LaunchTemplate:
    Type: AWS::EC2::LaunchTemplate
    Properties:
      LaunchTemplateData:
        ImageId: ami-xxxxxxxx
        InstanceType: t3.small
        KeyName: !Ref KeyName
        IamInstanceProfile:
          Arn: !GetAtt AppInstanceProfile.Arn
        SecurityGroupIds:
          - !Ref AppSecurityGroupId
        UserData:
          Fn::Base64: !Sub |
            #!/bin/bash
            set -eux
            dnf -y update || yum -y update
            dnf -y install nginx amazon-efs-utils || yum -y install nginx amazon-efs-utils
            mkdir -p /mnt/appshare
            mount -t efs ${FileSystemId}:/ /mnt/appshare
            printf 'vm-demo app\n' > /usr/share/nginx/html/index.html
            printf 'ok\n' > /usr/share/nginx/html/health
            printf "QUEUE_URL=${QueueUrl}\n" > /etc/vm-demo.env
            systemctl enable nginx
            systemctl restart nginx

  AppAsg:
    Type: AWS::AutoScaling::AutoScalingGroup
    Properties:
      MinSize: '2'
      MaxSize: '4'
      DesiredCapacity: '2'
      VPCZoneIdentifier:
        - !Ref PrivateSubnetA
        - !Ref PrivateSubnetB
      LaunchTemplate:
        LaunchTemplateId: !Ref LaunchTemplate
        Version: !GetAtt LaunchTemplate.LatestVersionNumber
      TargetGroupARNs:
        - !Ref TargetGroupArn

Outputs:
  AutoScalingGroupName:
    Value: !Ref AppAsg
```

DNS stack excerpt:

```yaml
AWSTemplateFormatVersion: '2010-09-09'
Description: Private DNS stack

Parameters:
  VpcId:
    Type: String
  AlbDnsName:
    Type: String

Resources:
  PrivateZone:
    Type: AWS::Route53::HostedZone
    Properties:
      Name: internal.vm-demo.local.
      VPCs:
        - VPCId: !Ref VpcId
          VPCRegion: !Ref AWS::Region
      HostedZoneConfig:
        Comment: private zone for workload lookups

  AppRecord:
    Type: AWS::Route53::RecordSet
    Properties:
      HostedZoneId: !Ref PrivateZone
      Name: app.internal.vm-demo.local.
      Type: CNAME
      TTL: '60'
      ResourceRecords:
        - !Ref AlbDnsName

Outputs:
  AppPrivateName:
    Value: app.internal.vm-demo.local
```

Deployment commands:

```bash
aws cloudformation validate-template \
  --template-body file://infra/root.yaml

aws cloudformation package \
  --template-file infra/root.yaml \
  --s3-bucket example-bucket \
  --output-template-file infra/root.packaged.yaml

aws cloudformation create-change-set \
  --region eu-west-1 \
  --stack-name vm-demo-dev \
  --change-set-name review-001 \
  --template-body file://infra/root.packaged.yaml \
  --parameters file://infra/params/dev.json \
  --capabilities CAPABILITY_NAMED_IAM

aws cloudformation execute-change-set \
  --region eu-west-1 \
  --stack-name vm-demo-dev \
  --change-set-name review-001
```

### AWS notes that affect the model

- The AWS “VM set” concept is an Auto Scaling group backed by a launch template.
- ALB is the layer 7 counterpart to Azure Application Gateway.
- NLB is the layer 4 counterpart to Azure Load Balancer.
- AWS console browser-based access to private EC2 instances is usually Session Manager, with EC2 Instance Connect Endpoint as the SSH-oriented path.
- EFS is the closest shared file-system counterpart to Azure Files for Linux-based VM examples.
- SQS is queue-based messaging. Azure Service Bus queues overlap partially, but Service Bus topics, subscriptions, sessions, and broker features do not map one-to-one to SQS.
- SQS and Systems Manager private access use interface VPC endpoints. EFS private access is native inside the VPC through mount targets, not through a separate private endpoint resource.

## Secret retrieval through instance identity

In both clouds, the VM can read secrets from the platform secret store without embedding a credential in the application configuration. The difference is the identity object attached to the instance:

| Cloud | Secret store | VM identity | Authorization shape |
|---|---|---|---|
| Azure | [Key Vault](https://learn.microsoft.com/azure/key-vault/general/overview) | [managed identity](https://learn.microsoft.com/entra/identity/managed-identities-azure-resources/overview) | RBAC role such as `Key Vault Secrets User` on the vault or secret |
| AWS | [Secrets Manager](https://docs.aws.amazon.com/secretsmanager/latest/userguide/intro.html) | [IAM role via instance profile](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_roles_use_switch-role-ec2.html) | IAM policy allowing `secretsmanager:GetSecretValue` on the secret ARN |

The application-side flow stays small in both cases. The SDK resolves the VM identity from the platform metadata service and then calls the secret service API.

Azure role assignment for the VM Scale Set identity:

```bash
KEYVAULT_ID=$(az keyvault show \
  --resource-group rg-vm-demo \
  --name kv-vm-demo \
  --query id \
  --output tsv)

az role assignment create \
  --assignee-object-id "$VMSS_PRINCIPAL_ID" \
  --assignee-principal-type ServicePrincipal \
  --role "Key Vault Secrets User" \
  --scope "$KEYVAULT_ID"
```

Azure application code on the VM:

```python
from azure.identity import DefaultAzureCredential
from azure.keyvault.secrets import SecretClient

vault_url = "https://kv-vm-demo.vault.azure.net/"
credential = DefaultAzureCredential()
client = SecretClient(vault_url=vault_url, credential=credential)

db_password = client.get_secret("DbPassword").value
```

AWS inline policy attached to the EC2 role:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "secretsmanager:GetSecretValue"
      ],
      "Resource": "arn:aws:secretsmanager:eu-west-1:123456789012:secret:vm-demo/db-*"
    }
  ]
}
```

AWS application code on the EC2 instance:

```python
import boto3

client = boto3.client("secretsmanager", region_name="eu-west-1")
db_password = client.get_secret_value(SecretId="vm-demo/db")["SecretString"]
```

In the Azure example, `DefaultAzureCredential` uses the managed identity when the code runs on the VM or VM Scale Set. In the AWS example, the SDK uses the temporary credentials from the instance profile attached to the EC2 instance.

## Application telemetry and instance logs

The same VM example also needs one observability path for application telemetry and one for guest or instance logs.

| Cloud | Application telemetry | VM or guest logs | Typical shape |
|---|---|---|---|
| Azure | [Application Insights](https://learn.microsoft.com/azure/azure-monitor/app/app-insights-overview) | [Azure Monitor](https://learn.microsoft.com/azure/azure-monitor/overview) and [Log Analytics](https://learn.microsoft.com/azure/azure-monitor/logs/log-analytics-overview) | app sends traces, requests, dependencies, and exceptions; the VM sends guest logs and metrics through the Azure Monitor agent |
| AWS | [CloudWatch](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/WhatIsCloudWatch.html) | [CloudWatch Logs](https://docs.aws.amazon.com/AmazonCloudWatch/latest/logs/WhatIsCloudWatchLogs.html) and the [CloudWatch agent](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/Install-CloudWatch-Agent.html) | app and OS logs are shipped to log groups, and instance metrics are collected by the agent or the platform |

For this post's scope, the compact model is:

1. keep the load balancer or gateway probe on `/health`
2. write structured application logs
3. send application telemetry to Application Insights on Azure or to CloudWatch on AWS
4. ship guest logs and VM metrics through the platform monitoring agent

This is less symmetric than the secret-access example because Azure commonly separates application telemetry in Application Insights from guest log collection in Azure Monitor, while AWS uses CloudWatch for both logs and metrics.

## Public DNS and HTTPS

The web-server path is complete only after the public hostname resolves to the internet-facing gateway or load balancer and HTTPS is terminated there.

| Cloud | Public DNS | Certificate source | HTTPS termination point |
|---|---|---|---|
| Azure | [Azure DNS](https://learn.microsoft.com/azure/dns/dns-overview) or another public DNS provider with an `A` record to the Application Gateway public IP | [Key Vault certificate integration for Application Gateway](https://learn.microsoft.com/azure/application-gateway/key-vault-certs) or uploaded PFX | Application Gateway listener on port `443` |
| AWS | [Route 53 public hosted zone](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/AboutHZWorkingWith.html) with an alias record to the ALB | [AWS Certificate Manager](https://docs.aws.amazon.com/acm/latest/userguide/acm-overview.html) | ALB listener on port `443` |

Compact shape:

1. create a public DNS record for `app.example.com`
2. attach a certificate for that hostname
3. terminate HTTPS on Application Gateway or ALB
4. forward decrypted HTTP traffic to the VM instances on port `80`

That keeps the VM or VM Scale Set private while the gateway or load balancer owns the public entry point, hostname, and certificate lifecycle.

## Autoscaling rules

The VM-set example is more complete when the instance count can change from a metric instead of staying fixed.

Azure VM Scale Set autoscale with CPU-based scale-out and scale-in:

```bash
az monitor autoscale create \
  --resource-group rg-vm-demo \
  --resource vmss-app \
  --resource-type Microsoft.Compute/virtualMachineScaleSets \
  --name autoscale-vm-demo \
  --min-count 2 \
  --max-count 6 \
  --count 2

az monitor autoscale rule create \
  --resource-group rg-vm-demo \
  --autoscale-name autoscale-vm-demo \
  --condition "Percentage CPU > 70 avg 5m" \
  --scale out 1

az monitor autoscale rule create \
  --resource-group rg-vm-demo \
  --autoscale-name autoscale-vm-demo \
  --condition "Percentage CPU < 30 avg 10m" \
  --scale in 1
```

AWS Auto Scaling target tracking on average CPU:

```bash
aws autoscaling put-scaling-policy \
  --auto-scaling-group-name asg-vm-demo \
  --policy-name cpu-target-60 \
  --policy-type TargetTrackingScaling \
  --target-tracking-configuration '{
    "PredefinedMetricSpecification": {
      "PredefinedMetricType": "ASGAverageCPUUtilization"
    },
    "TargetValue": 60.0
  }'
```

These rules sit above the existing health checks. The load balancer decides whether an instance can serve traffic, while the autoscale policy decides how many instances should exist.

## Azure Files mount details on Linux

The AWS half already mounts EFS in user data. The Azure half needs one additional detail when the VM should mount the file share on Linux.

The compact Linux path in this example is:

1. keep the Azure Files endpoint private with the existing private endpoint and DNS zone
2. store the storage account key in Key Vault
3. let the VM managed identity read that secret from Key Vault
4. mount the share over SMB with `mount.cifs`

Minimal mount step after retrieving the storage account key from Key Vault:

```bash
STORAGE_ACCOUNT="stvmdemoweu001"
STORAGE_KEY="<storage-account-key-from-key-vault>"

mkdir -p /etc/smbcredentials
cat > /etc/smbcredentials/${STORAGE_ACCOUNT}.cred <<EOF
username=${STORAGE_ACCOUNT}
password=${STORAGE_KEY}
EOF
chmod 600 /etc/smbcredentials/${STORAGE_ACCOUNT}.cred

mkdir -p /mnt/appshare
mount -t cifs //${STORAGE_ACCOUNT}.file.core.windows.net/appshare /mnt/appshare \
  -o vers=3.1.1,credentials=/etc/smbcredentials/${STORAGE_ACCOUNT}.cred,serverino,nosharesock,mfsymlinks,dir_mode=0770,file_mode=0660
```

This is the simplest Linux mount pattern to pair with the rest of the post. The managed identity is used to reach Key Vault; the SMB mount itself still presents the storage account credential to Azure Files. The Linux mount details are documented in [Mount SMB Azure file share on Linux](https://learn.microsoft.com/azure/storage/files/storage-how-to-use-files-linux).

## Single-node PostgreSQL access from the VM

The same example is more complete when the application VM can reach one managed PostgreSQL server without exposing the database publicly.

| Cloud | Managed service | Private network shape | Database port |
|---|---|---|---|
| Azure | [Azure Database for PostgreSQL Flexible Server](https://learn.microsoft.com/azure/postgresql/flexible-server/overview) | delegated subnet and private DNS zone | `5432` |
| AWS | [Amazon RDS for PostgreSQL](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_PostgreSQL.html) | DB subnet group in private subnets plus security group | `5432` |

For a single-node comparison, the compact shape is:

1. keep the database without a public endpoint
2. place it in private network space reachable from the VM subnet
3. allow only the app subnet or app security group to reach `5432`
4. store the database password in Key Vault or Secrets Manager
5. let the VM resolve the private hostname through the platform DNS integration

Azure PostgreSQL Flexible Server usually uses a delegated subnet instead of a private endpoint in this pattern. The server gets a private address and publishes its name through a private DNS zone linked to the VNet.

Minimal Azure CLI shape:

```bash
az network vnet subnet create \
  --resource-group rg-vm-demo \
  --vnet-name vnet-vm-demo \
  --name snet-postgres \
  --address-prefixes 10.40.4.0/24 \
  --delegations Microsoft.DBforPostgreSQL/flexibleServers

az network private-dns zone create \
  --resource-group rg-vm-demo \
  --name vm-demo.postgres.database.azure.com

az network private-dns link vnet create \
  --resource-group rg-vm-demo \
  --zone-name vm-demo.postgres.database.azure.com \
  --name link-postgres \
  --virtual-network vnet-vm-demo \
  --registration-enabled false

az postgres flexible-server create \
  --resource-group rg-vm-demo \
  --name pgflex-vm-demo \
  --location westeurope \
  --tier Burstable \
  --sku-name Standard_B1ms \
  --version 16 \
  --storage-size 32 \
  --subnet snet-postgres \
  --vnet vnet-vm-demo \
  --private-dns-zone vm-demo.postgres.database.azure.com \
  --public-access none \
  --admin-user pgadmin \
  --admin-password "<admin-password>"
```

AWS RDS for PostgreSQL uses the VPC security model directly. The instance stays in private subnets, and the EC2 app security group is allowed to reach the database security group on `5432`.

Minimal AWS CLI shape:

```bash
aws ec2 create-security-group \
  --group-name sg-rds \
  --description "RDS ingress from app" \
  --vpc-id vpc-1234567890

aws ec2 authorize-security-group-ingress \
  --group-id sg-rds \
  --ip-permissions IpProtocol=tcp,FromPort=5432,ToPort=5432,UserIdGroupPairs='[{GroupId=sg-app}]'

aws rds create-db-subnet-group \
  --db-subnet-group-name rds-vm-demo \
  --db-subnet-group-description "private subnets for postgres" \
  --subnet-ids subnet-private-a subnet-private-b

aws rds create-db-instance \
  --db-instance-identifier rds-vm-demo \
  --engine postgres \
  --engine-version 16.4 \
  --db-instance-class db.t4g.micro \
  --allocated-storage 20 \
  --master-username pgadmin \
  --master-user-password "<admin-password>" \
  --db-subnet-group-name rds-vm-demo \
  --vpc-security-group-ids sg-rds \
  --no-publicly-accessible \
  --no-multi-az
```

Application connection settings then stay symmetrical:

```text
Azure: Host=pgflex-vm-demo.vm-demo.postgres.database.azure.com Port=5432 Database=appdb
AWS:   Host=rds-vm-demo.xxxxxx.eu-west-1.rds.amazonaws.com Port=5432 Database=appdb
```

The password belongs in Key Vault or Secrets Manager rather than in the VM bootstrap script. The VM resolves the hostname privately and opens a normal PostgreSQL connection to `5432`.

## End-to-end database smoke path

The compact infrastructure example is more useful when the VM proves the full application path: resolve the private hostname, read the database password from the secret store, check PostgreSQL readiness, and run one trivial SQL statement.

Minimal smoke-test shape from the VM:

```bash
export PGHOST="<private-postgres-host>"
export PGPORT="5432"
export PGDATABASE="appdb"
export PGUSER="appuser"
export PGPASSWORD="<database-password-from-key-vault-or-secrets-manager>"

pg_isready -h "$PGHOST" -p "$PGPORT" -d "$PGDATABASE" -U "$PGUSER"

psql "host=$PGHOST port=$PGPORT dbname=$PGDATABASE user=$PGUSER sslmode=require" \
  -c "create table if not exists healthcheck (id int primary key, checked_at timestamptz not null);" \
  -c "insert into healthcheck (id, checked_at) values (1, now()) on conflict (id) do update set checked_at = excluded.checked_at;" \
  -c "select * from healthcheck;"
```

For Azure, the VM typically reads `PGPASSWORD` from Key Vault through managed identity before running the commands. For AWS, the VM typically reads it from Secrets Manager through the EC2 role. That one smoke path proves private DNS, security rules, database availability, secret retrieval, and PostgreSQL connectivity together.

## Backup and restore settings

The single-node database example also needs one recovery path. The compact baseline is automated backups plus point-in-time restore.

| Cloud | Backup baseline | Restore shape |
|---|---|---|
| Azure | [Flexible Server backups](https://learn.microsoft.com/azure/postgresql/flexible-server/concepts-backup-restore) with defined retention | point-in-time restore to a new server |
| AWS | [RDS automated backups](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_WorkingWithAutomatedBackups.html) with defined retention | point-in-time restore to a new DB instance |

The useful minimum is:

1. set an explicit retention period
2. know the latest restorable time
3. restore to a new server or instance rather than in place
4. reconnect the VM or application only after validation

This keeps the example aligned with a recoverable single-node database instead of only a reachable one.

## Single-node database tradeoff

The PostgreSQL examples in this post are intentionally the compact single-node shape:

- **Azure**: one private PostgreSQL Flexible Server in one delegated subnet path
- **AWS**: one private RDS PostgreSQL instance with `--no-multi-az`

That keeps the example small and readable, but it is not the high-availability database shape. Multi-zone failover, reader endpoints, cross-region recovery, and larger maintenance envelopes belong to a broader database design pass.

## TLS from the edge to the VM

The ingress examples terminate public HTTPS on Application Gateway or ALB and then forward HTTP on port `80` to nginx on the VM. That is the smallest end-to-end web path in this post.

If the backend hop also needs TLS, the compact changes are:

1. install a server certificate on nginx
2. listen on `443` on the VM instead of `80`
3. change the Application Gateway backend HTTP settings or ALB target group protocol to the HTTPS backend pattern
4. keep the health probe or health check aligned with the backend protocol and certificate expectations

The public edge remains the certificate boundary that clients see first; backend re-encryption is an additional internal hop requirement.

## Rotation of secrets and certificates

The example is more operationally complete when password, key, and certificate rotation is treated as a normal change path.

The compact rule set is:

1. store database passwords, storage account keys, and similar secrets in Key Vault or Secrets Manager
2. reference them from the VM at runtime or on controlled refresh, not as hard-coded bootstrap values
3. renew or replace the public TLS certificate at Application Gateway or ALB without rebuilding the VM
4. validate the secret or certificate change with the same smoke path used for normal verification

This keeps credential lifecycle separate from VM image lifecycle.

## Private admin path to the database

Because the PostgreSQL server stays private, administration also stays on the private path. The normal compact access path is:

| Cloud | Admin entry to the VM | Database tool path |
|---|---|---|
| Azure | Bastion or Run command | run `psql` from the VM to the private Flexible Server hostname |
| AWS | Session Manager | run `psql` from the EC2 instance to the private RDS hostname |

That keeps `5432` closed to the public internet while still allowing one operator path for schema checks, ad hoc queries, and recovery validation.

## Side-by-side design rules

| Rule | Azure | AWS |
|---|---|---|
| keep compute private | VM or VMSS without public IP | EC2 or ASG in private subnets |
| keep ingress public and isolated | Application Gateway or public Load Balancer in its own subnet | ALB or NLB in public subnets |
| bind a public hostname and certificate at the edge | public DNS record and Application Gateway HTTPS listener | Route 53 public record and ALB HTTPS listener |
| scale the same image | VM Scale Set model | launch template plus Auto Scaling group |
| scale instance count from metrics | Azure Monitor autoscale | Auto Scaling target tracking or step scaling |
| use identity, not embedded secrets | managed identity | IAM role and instance profile |
| read secrets from a managed service | Key Vault through managed identity | Secrets Manager through the EC2 role |
| keep application telemetry outside the VM | Application Insights and Azure Monitor | CloudWatch and CloudWatch Logs |
| use explicit private name resolution | Private DNS zones linked to the VNet | Route 53 private hosted zone linked to the VPC |
| keep shared file access inside the network | private endpoint plus Azure Files DNS mapping, then SMB mount from the VM | EFS mount targets in app subnets and mount from user data |
| keep the relational database private | PostgreSQL Flexible Server in a delegated subnet and private DNS | RDS PostgreSQL in private subnets with an RDS security group |
| keep one recovery path for the database | automated backups and point-in-time restore | automated backups and point-in-time restore |
| keep one operator path to the database | Bastion or Run command to `psql` from the VM | Session Manager to `psql` from the EC2 instance |
| keep queue access private where supported | Service Bus private endpoint | SQS VPC endpoint |
| make health visible to the ingress tier | Application Gateway probe or Load Balancer probe | target group health checks |

## Minimal study sequence

For both clouds, the short study sequence is:

1. create the network and subnet boundary
2. attach the public ingress tier
3. place one VM in the private subnet
4. convert the single VM to a VM set
5. add shared file storage
6. add queue access
7. add a private managed PostgreSQL server
8. add private DNS and private connectivity
9. add identity, secrets, and storage mount details
10. add public DNS, HTTPS, and health checks
11. add the end-to-end database smoke path
12. add autoscaling, backups, diagnostics, telemetry, and the private admin path

That order keeps the model stable while the example grows from one instance into a small multi-instance application layout.

## Summary

The same infrastructure shape appears in both clouds:

- public ingress tier
- private compute tier
- shared file storage
- queue-based messaging
- managed PostgreSQL reachable on a private address
- secret retrieval through instance identity
- public DNS and HTTPS at the edge
- private DNS and private service access
- identity-based authorization
- backup and restore for the managed database
- autoscaling from platform metrics
- application telemetry and instance logs
- one private operator path to the VM and database
- health, bootstrap, and operations resources

The Azure implementation centers on VNet, Application Gateway, VM Scale Set, private endpoints, Private DNS zones, Azure Files, Service Bus, PostgreSQL Flexible Server, Key Vault, Azure DNS, autoscale settings, backup and restore, Bastion-based administration, and Application Insights. The AWS implementation centers on VPC, ALB, Auto Scaling group, VPC endpoints, Route 53 hosted zones, EFS, SQS, RDS PostgreSQL, Secrets Manager, scaling policies, ACM, backup and restore, Session Manager-based administration, and CloudWatch.