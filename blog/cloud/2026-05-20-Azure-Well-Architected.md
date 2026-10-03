<!-- tags: azure, architecture -->

# Azure Well Architected Framework Parts

![](./images/azure-well-architected.jpg)

The diagram shows a sample Azure landing zone and workload layout aligned with the [Azure Well-Architected Framework](https://learn.microsoft.com/azure/well-architected/). The image can be read as six component groups: shared platform services, application workloads, data services, security and operations, connectivity and edge entry points, and legacy integration.

Each section below expands one labeled area from the image into concrete Azure services.

## Component map from the diagram

Main Azure components used in architecture layer.

### Shared platform services

This area represents the cross-workload foundation that sits behind multiple applications and subscriptions.

- [Microsoft Entra ID](https://learn.microsoft.com/entra/fundamentals/whatis) for workforce identity, application registrations, and tenant-wide access control.
- [Management groups](https://learn.microsoft.com/azure/governance/management-groups/overview) and [subscriptions](https://learn.microsoft.com/azure/cloud-adoption-framework/ready/azure-best-practices/initial-subscriptions) for governance and billing boundaries.
- [Azure Policy](https://learn.microsoft.com/azure/governance/policy/overview) and [Azure RBAC](https://learn.microsoft.com/azure/role-based-access-control/overview) for allowed configuration and authorization scope.
- [Azure Monitor](https://learn.microsoft.com/azure/azure-monitor/overview) and [Log Analytics workspaces](https://learn.microsoft.com/azure/azure-monitor/logs/log-analytics-workspace-overview) for shared observability.
- [Azure Key Vault](https://learn.microsoft.com/azure/key-vault/general/overview) for shared secrets, keys, and certificates.
- [Hub-and-spoke virtual network patterns](https://learn.microsoft.com/azure/architecture/reference-architectures/hybrid-networking/hub-spoke), often paired with [Azure Firewall](https://learn.microsoft.com/azure/firewall/overview), [Private DNS](https://learn.microsoft.com/azure/dns/private-dns-privatednszone), and central routing.

In the diagram, this layer is the platform boundary that the rest of the application estate depends on.

### Application workloads

This area represents the workload-specific runtime components that serve users or process business actions.

- [App Service](https://learn.microsoft.com/azure/app-service/overview) for web apps and APIs.
- [Azure Kubernetes Service (AKS)](https://learn.microsoft.com/azure/aks/what-is-aks) and [Azure Container Apps](https://learn.microsoft.com/azure/container-apps/overview) for containerized workloads.
- [Azure Functions](https://learn.microsoft.com/azure/azure-functions/functions-overview) for event-driven background work.
- [Virtual Machines](https://learn.microsoft.com/azure/virtual-machines/overview) and [Virtual Machine Scale Sets](https://learn.microsoft.com/azure/virtual-machine-scale-sets/overview) for workloads that remain VM-based.
- [Application Gateway](https://learn.microsoft.com/azure/application-gateway/overview), [Load Balancer](https://learn.microsoft.com/azure/load-balancer/load-balancer-overview), or internal routing components in front of the runtime tier.

This is the part of the image where scaling, release flow, runtime isolation, and fault handling are visible as workload concerns rather than platform concerns.

### Data services

This area represents the stateful services attached to the workloads.

- [Azure SQL Database](https://learn.microsoft.com/azure/azure-sql/database/sql-database-paas-overview) and [SQL Managed Instance](https://learn.microsoft.com/azure/azure-sql/managed-instance/sql-managed-instance-paas-overview) for relational data.
- [Azure Database for PostgreSQL flexible server](https://learn.microsoft.com/azure/postgresql/flexible-server/overview) and [Azure Database for MySQL flexible server](https://learn.microsoft.com/azure/mysql/flexible-server/overview) for open-source relational engines.
- [Storage accounts](https://learn.microsoft.com/azure/storage/common/storage-account-overview) with [Blob Storage](https://learn.microsoft.com/azure/storage/blobs/storage-blobs-introduction), [Files](https://learn.microsoft.com/azure/storage/files/storage-files-introduction), or [Queues](https://learn.microsoft.com/azure/storage/queues/storage-queues-introduction).
- [Azure Cache for Redis](https://learn.microsoft.com/azure/azure-cache-for-redis/cache-overview) for distributed caching.
- [Service Bus](https://learn.microsoft.com/azure/service-bus-messaging/service-bus-messaging-overview) and [Event Hubs](https://learn.microsoft.com/azure/event-hubs/event-hubs-about) for asynchronous messaging and event ingestion.
- [Azure Cosmos DB](https://learn.microsoft.com/azure/cosmos-db/introduction) where globally distributed document or key-value patterns are part of the design.

In the diagram, this layer is separate from the runtime layer so storage, messaging, and data protection boundaries stay explicit.

### Security and operations

This area represents the controls that observe, protect, and operate the environment.

- [Microsoft Defender for Cloud](https://learn.microsoft.com/azure/defender-for-cloud/defender-for-cloud-introduction) for posture management and workload protection.
- [Microsoft Sentinel](https://learn.microsoft.com/azure/sentinel/overview) for SIEM and SOAR scenarios.
- [Azure Monitor](https://learn.microsoft.com/azure/azure-monitor/overview), [Application Insights](https://learn.microsoft.com/azure/azure-monitor/app/app-insights-overview), and [Log Analytics](https://learn.microsoft.com/azure/azure-monitor/logs/log-analytics-workspace-overview) for telemetry, traces, and alerts.
- [Azure Backup](https://learn.microsoft.com/azure/backup/backup-overview) and [Azure Site Recovery](https://learn.microsoft.com/azure/site-recovery/site-recovery-overview) for data protection and recovery workflows.
- [Azure Update Manager](https://learn.microsoft.com/azure/update-manager/overview) and [Azure Automation](https://learn.microsoft.com/azure/automation/overview) for patching and operational tasks.

This part of the image exists across the other layers rather than inside only one workload.

### Connectivity and edge entry points

This area represents ingress, egress, and hybrid connectivity paths.

- [Azure Front Door](https://learn.microsoft.com/azure/frontdoor/front-door-overview) for global entry, edge acceleration, and WAF integration.
- [Application Gateway](https://learn.microsoft.com/azure/application-gateway/overview) and [Web Application Firewall](https://learn.microsoft.com/azure/web-application-firewall/overview) for regional HTTP ingress.
- [Azure Load Balancer](https://learn.microsoft.com/azure/load-balancer/load-balancer-overview) for layer 4 traffic distribution.
- [Azure DDoS Protection](https://learn.microsoft.com/azure/ddos-protection/ddos-protection-overview) for public endpoint protection.
- [VPN Gateway](https://learn.microsoft.com/azure/vpn-gateway/vpn-gateway-about-vpngateways), [ExpressRoute](https://learn.microsoft.com/azure/expressroute/expressroute-introduction), and [Virtual WAN](https://learn.microsoft.com/azure/virtual-wan/virtual-wan-about) for private and branch connectivity.
- [Private Link](https://learn.microsoft.com/azure/private-link/private-link-overview) for private access to platform services.

In the diagram, this is the boundary where public traffic, private traffic, and cross-network trust relationships are separated.

### Legacy integration

This area represents systems that remain outside the target landing-zone model but still participate in end-to-end flows.

- existing virtual machine estates
- older line-of-business systems
- on-premises dependencies connected through [VPN Gateway](https://learn.microsoft.com/azure/vpn-gateway/vpn-gateway-about-vpngateways) or [ExpressRoute](https://learn.microsoft.com/azure/expressroute/expressroute-introduction)
- controlled interfaces exposed through APIs, queues, or integration services such as [Service Bus](https://learn.microsoft.com/azure/service-bus-messaging/service-bus-messaging-overview)

In the image, this area marks a boundary between the modernized Azure platform layout and the systems that still need staged migration or constrained integration.

## Mapping the diagram to Azure Well-Architected pillars

The same image can also be read through the Azure Well-Architected pillars.

| Pillar | What the diagram shows | Typical Azure services in that part of the design |
| --- | --- | --- |
| Reliability | workload isolation, separate data tier, controlled dependencies, recovery boundaries | [Azure Backup](https://learn.microsoft.com/azure/backup/backup-overview), [Site Recovery](https://learn.microsoft.com/azure/site-recovery/site-recovery-overview), [Load Balancer](https://learn.microsoft.com/azure/load-balancer/load-balancer-overview), [AKS](https://learn.microsoft.com/azure/aks/what-is-aks) |
| Security | segmented networks, identity boundaries, central policy, private access paths | [Microsoft Entra ID](https://learn.microsoft.com/entra/fundamentals/whatis), [Azure Policy](https://learn.microsoft.com/azure/governance/policy/overview), [Key Vault](https://learn.microsoft.com/azure/key-vault/general/overview), [Private Link](https://learn.microsoft.com/azure/private-link/private-link-overview), [Defender for Cloud](https://learn.microsoft.com/azure/defender-for-cloud/defender-for-cloud-introduction) |
| Cost optimization | separation between shared baseline services and workload-specific services | [Azure Monitor](https://learn.microsoft.com/azure/azure-monitor/overview), [App Service](https://learn.microsoft.com/azure/app-service/overview), [Container Apps](https://learn.microsoft.com/azure/container-apps/overview), [Storage accounts](https://learn.microsoft.com/azure/storage/common/storage-account-overview) |
| Operational excellence | shared monitoring, governance, deployment boundaries, and incident visibility | [Log Analytics](https://learn.microsoft.com/azure/azure-monitor/logs/log-analytics-workspace-overview), [Application Insights](https://learn.microsoft.com/azure/azure-monitor/app/app-insights-overview), [Azure Automation](https://learn.microsoft.com/azure/automation/overview), [Update Manager](https://learn.microsoft.com/azure/update-manager/overview) |
| Performance efficiency | edge routing, runtime scaling, and fit-for-purpose data services | [Azure Front Door](https://learn.microsoft.com/azure/frontdoor/front-door-overview), [Application Gateway](https://learn.microsoft.com/azure/application-gateway/overview), [AKS](https://learn.microsoft.com/azure/aks/what-is-aks), [Azure Cache for Redis](https://learn.microsoft.com/azure/azure-cache-for-redis/cache-overview), [Event Hubs](https://learn.microsoft.com/azure/event-hubs/event-hubs-about) |

## Network zones visible in the diagram

The diagram also implies a layered network split. In Azure terms, those zones often map to these subnet or connectivity boundaries:

- `AzureFirewallSubnet` for central inspection with [Azure Firewall](https://learn.microsoft.com/azure/firewall/overview)
- `GatewaySubnet` for [VPN Gateway](https://learn.microsoft.com/azure/vpn-gateway/vpn-gateway-about-vpngateways) or [ExpressRoute Gateway](https://learn.microsoft.com/azure/expressroute/expressroute-about-virtual-network-gateways)
- `AppGatewaySubnet` for [Application Gateway](https://learn.microsoft.com/azure/application-gateway/overview)
- workload subnets for web, API, worker, or cluster node traffic
- private endpoint subnets for storage, SQL, Key Vault, and other platform services reached through [Private Link](https://learn.microsoft.com/azure/private-link/private-link-overview)
- management subnets for bastion, automation, or operations tooling
