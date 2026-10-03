<!-- tags: azure, architecture -->

# Reading an Azure architecture through the Well-Architected Framework

![](./images/azure-well-architected.jpg)

The image above shows a sample Azure landing zone and workload layout that can be read through the [Azure Well-Architected Framework](https://learn.microsoft.com/azure/well-architected/). A useful way to read this kind of diagram is not as a list of Azure services, but as a set of design decisions: where governance sits, where workloads run, how data is separated, how traffic enters, and how operations and security apply across the whole estate.

The same architecture can therefore be viewed through six decision areas:

- shared platform foundation
- workload runtime
- data and messaging
- security and operations
- connectivity and edge
- legacy or external integration

## Quick mental model

| Decision lens | Main question | Typical Azure concern |
| --- | --- | --- |
| shared platform foundation | what rules and shared services apply before workloads are deployed | identity, policy, RBAC, secrets, baseline monitoring, landing zone network shape |
| workload runtime | where does application code run and how does it scale or release | App Service, AKS, Container Apps, Functions, VMs |
| data and messaging | where does state live and how do workloads communicate asynchronously | SQL, PostgreSQL, MySQL, Storage, Redis, Service Bus, Event Hubs, Cosmos DB |
| security and operations | how is the environment observed, protected, patched, and recovered | Defender for Cloud, Sentinel, Monitor, Backup, Site Recovery, Update Manager |
| connectivity and edge | how does traffic enter and how are trust boundaries enforced | Front Door, Application Gateway, Load Balancer, DDoS Protection, VPN, ExpressRoute, Private Link |
| legacy and external integration | which systems remain partially outside the target model | on-premises estates, older VM workloads, constrained external systems |

## How to use the Well-Architected view

This page is most useful when the framework is treated as a **decision filter**, not as a scoring checklist.

Practical rules:

- read each box in the diagram as an **ownership boundary**
- check which pillar pressures each decision area the most
- expect tradeoffs, because a design that improves one pillar can complicate another
- use the framework to ask what must be true for the design to keep working in production

Example:

- moving more services behind **Private Link** can improve security, but it changes DNS, routing, and operational troubleshooting
- choosing **AKS** over **App Service** can improve runtime flexibility, but it increases platform operational ownership
- centralizing more controls in the landing zone can improve governance consistency, but it can also slow workload-specific change paths

## How to read the diagram

The diagram becomes easier to understand when each area is read in terms of responsibility.

The shared platform foundation defines identity, governance, policy, secrets, and baseline observability for multiple subscriptions and workloads. The workload layer contains the application runtimes that serve users or process events. The data layer holds the stateful services that those runtimes depend on. The connectivity layer controls how traffic enters, leaves, and crosses network boundaries. Security and operations apply across all of those layers. Legacy integration marks the systems that still participate in the end-to-end flow without being fully inside the target landing-zone model.

This view matters because Azure architecture diagrams are usually about dependency boundaries as much as they are about individual services.

## Pillars in one view

The Well-Architected pillars become clearer when translated into design questions:

| Pillar | Design question |
| --- | --- |
| Reliability | what happens when a dependency, zone, region, or operator action fails |
| Security | who can reach, change, or extract data from each layer |
| Cost optimization | which shared and workload-specific services are justified by actual usage |
| Operational excellence | how changes, incidents, telemetry, and recovery are handled repeatedly |
| Performance efficiency | whether the runtime, network path, and data design fit the load pattern |

That framing keeps the pillars attached to runtime and operational behavior instead of reading them as abstract labels.

## A simple interaction view

The diagram below shows one simplified way the main areas interact. It is not intended as a full deployment blueprint. It shows how governance, traffic flow, workloads, data services, and operational controls typically connect in a multi-workload Azure environment.

```mermaid
flowchart TD
    ID[Identity and governance]
    EDGE[Connectivity and edge]
    RUN[Application workloads]
    DATA[Data and messaging]
    OPS[Security and operations]
    LEG[Legacy and external integration]

    ID --> RUN
    ID --> DATA
    EDGE --> RUN
    RUN --> DATA
    LEG --> EDGE
    LEG --> DATA
    OPS --> ID
    OPS --> EDGE
    OPS --> RUN
    OPS --> DATA
```

## Decision area 1: shared platform foundation

This part of the architecture defines the control plane and baseline rules that the workloads inherit.

- [Microsoft Entra ID](https://learn.microsoft.com/entra/fundamentals/whatis) establishes identity for users, groups, and applications.
- [Management groups](https://learn.microsoft.com/azure/governance/management-groups/overview) and [subscriptions](https://learn.microsoft.com/azure/cloud-adoption-framework/ready/azure-best-practices/initial-subscriptions) define governance and billing boundaries.
- [Azure Policy](https://learn.microsoft.com/azure/governance/policy/overview) and [Azure RBAC](https://learn.microsoft.com/azure/role-based-access-control/overview) determine what can be deployed and who can manage it.
- [Azure Key Vault](https://learn.microsoft.com/azure/key-vault/general/overview) centralizes secrets, keys, and certificates.
- [Azure Monitor](https://learn.microsoft.com/azure/azure-monitor/overview) and [Log Analytics workspaces](https://learn.microsoft.com/azure/azure-monitor/logs/log-analytics-workspace-overview) provide baseline telemetry and shared query capability.
- [Hub-and-spoke virtual network patterns](https://learn.microsoft.com/azure/architecture/reference-architectures/hybrid-networking/hub-spoke), often combined with [Azure Firewall](https://learn.microsoft.com/azure/firewall/overview), [Private DNS](https://learn.microsoft.com/azure/dns/private-dns-privatednszone), and central routing, define the baseline network shape.

In Well-Architected terms, this area mainly affects security, operational excellence, and cost control because it determines inheritance, visibility, and reuse across workloads.

## Decision area 2: workload runtime

This part of the architecture determines where the application code runs and how runtime isolation, scaling, and release flow are handled.

- [App Service](https://learn.microsoft.com/azure/app-service/overview) provides managed web app and API hosting.
- [Azure Kubernetes Service (AKS)](https://learn.microsoft.com/azure/aks/what-is-aks) and [Azure Container Apps](https://learn.microsoft.com/azure/container-apps/overview) provide container-based runtime models.
- [Azure Functions](https://learn.microsoft.com/azure/azure-functions/functions-overview) provides event-driven execution for background or reactive workloads.
- [Virtual Machines](https://learn.microsoft.com/azure/virtual-machines/overview) and [Virtual Machine Scale Sets](https://learn.microsoft.com/azure/virtual-machine-scale-sets/overview) support VM-based workloads that remain outside a fully managed platform model.
- [Application Gateway](https://learn.microsoft.com/azure/application-gateway/overview), [Load Balancer](https://learn.microsoft.com/azure/load-balancer/load-balancer-overview), or internal routing components direct traffic to the runtime tier.

This area is where performance efficiency, reliability, release safety, and operational ownership become visible as workload concerns.

## Decision area 3: data and messaging

This part of the architecture defines how state, cache, storage, and asynchronous communication are handled.

- [Azure SQL Database](https://learn.microsoft.com/azure/azure-sql/database/sql-database-paas-overview) and [SQL Managed Instance](https://learn.microsoft.com/azure/azure-sql/managed-instance/sql-managed-instance-paas-overview) provide managed relational data services.
- [Azure Database for PostgreSQL flexible server](https://learn.microsoft.com/azure/postgresql/flexible-server/overview) and [Azure Database for MySQL flexible server](https://learn.microsoft.com/azure/mysql/flexible-server/overview) provide open-source relational engines.
- [Storage accounts](https://learn.microsoft.com/azure/storage/common/storage-account-overview) with [Blob Storage](https://learn.microsoft.com/azure/storage/blobs/storage-blobs-introduction), [Files](https://learn.microsoft.com/azure/storage/files/storage-files-introduction), or [Queues](https://learn.microsoft.com/azure/storage/queues/storage-queues-introduction) separate storage patterns by access model.
- [Azure Cache for Redis](https://learn.microsoft.com/azure/azure-cache-for-redis/cache-overview) provides low-latency caching.
- [Service Bus](https://learn.microsoft.com/azure/service-bus-messaging/service-bus-messaging-overview) and [Event Hubs](https://learn.microsoft.com/azure/event-hubs/event-hubs-about) provide asynchronous messaging and event ingestion.
- [Azure Cosmos DB](https://learn.microsoft.com/azure/cosmos-db/introduction) supports globally distributed document or key-value patterns.

This area is easier to reason about when it stays explicit in the diagram because data protection, consistency, throughput, retention, and recovery all follow different rules from stateless compute.

## Decision area 4: security and operations

This area crosses the rest of the architecture instead of sitting inside only one box. Its purpose is to observe, protect, patch, and recover the environment.

- [Microsoft Defender for Cloud](https://learn.microsoft.com/azure/defender-for-cloud/defender-for-cloud-introduction) provides posture management and workload protection.
- [Microsoft Sentinel](https://learn.microsoft.com/azure/sentinel/overview) provides SIEM and SOAR capabilities.
- [Azure Monitor](https://learn.microsoft.com/azure/azure-monitor/overview), [Application Insights](https://learn.microsoft.com/azure/azure-monitor/app/app-insights-overview), and [Log Analytics](https://learn.microsoft.com/azure/azure-monitor/logs/log-analytics-workspace-overview) provide metrics, traces, alerts, and central log analysis.
- [Azure Backup](https://learn.microsoft.com/azure/backup/backup-overview) and [Azure Site Recovery](https://learn.microsoft.com/azure/site-recovery/site-recovery-overview) provide data protection and recovery orchestration.
- [Azure Update Manager](https://learn.microsoft.com/azure/update-manager/overview) and [Azure Automation](https://learn.microsoft.com/azure/automation/overview) support patching and operational tasks.

This part of the architecture is where reliability, security, and operational excellence overlap. Telemetry, incident handling, patching, and recovery boundaries all depend on it.

## Decision area 5: connectivity and edge

This area determines how requests enter the environment, how network trust is enforced, and how hybrid paths reach Azure services.

- [Azure Front Door](https://learn.microsoft.com/azure/frontdoor/front-door-overview) provides global entry, acceleration, and edge routing with WAF integration.
- [Application Gateway](https://learn.microsoft.com/azure/application-gateway/overview) and [Web Application Firewall](https://learn.microsoft.com/azure/web-application-firewall/overview) provide regional HTTP ingress and application-layer inspection.
- [Azure Load Balancer](https://learn.microsoft.com/azure/load-balancer/load-balancer-overview) provides layer 4 traffic distribution.
- [Azure DDoS Protection](https://learn.microsoft.com/azure/ddos-protection/ddos-protection-overview) protects public endpoints.
- [VPN Gateway](https://learn.microsoft.com/azure/vpn-gateway/vpn-gateway-about-vpngateways), [ExpressRoute](https://learn.microsoft.com/azure/expressroute/expressroute-introduction), and [Virtual WAN](https://learn.microsoft.com/azure/virtual-wan/virtual-wan-about) provide private and branch connectivity patterns.
- [Private Link](https://learn.microsoft.com/azure/private-link/private-link-overview) provides private access to platform services.

This area is important because many architecture decisions that appear to be about application design are actually constrained by ingress, private access, segmentation, and hybrid connectivity choices.

## Decision area 6: legacy and external integration

Many real architectures include systems that still participate in the flow without fitting neatly into the target landing-zone model.

Typical examples include:

- existing virtual machine estates
- older line-of-business systems
- on-premises dependencies connected through [VPN Gateway](https://learn.microsoft.com/azure/vpn-gateway/vpn-gateway-about-vpngateways) or [ExpressRoute](https://learn.microsoft.com/azure/expressroute/expressroute-introduction)
- controlled interfaces exposed through APIs, queues, or integration services such as [Service Bus](https://learn.microsoft.com/azure/service-bus-messaging/service-bus-messaging-overview)

This area matters because migration state affects security boundaries, operational responsibility, and failure handling. In many architectures, the main complexity comes less from the cloud-native part than from the systems that remain partially outside it.

## Compact mapping table

The table below keeps the same architecture readable as a quick reference.

| Decision area | Main concern in the architecture | Typical Azure services |
| --- | --- | --- |
| Shared platform foundation | identity, governance, policy, secrets, baseline telemetry | [Microsoft Entra ID](https://learn.microsoft.com/entra/fundamentals/whatis), [Management groups](https://learn.microsoft.com/azure/governance/management-groups/overview), [Subscriptions](https://learn.microsoft.com/azure/cloud-adoption-framework/ready/azure-best-practices/initial-subscriptions), [Azure Policy](https://learn.microsoft.com/azure/governance/policy/overview), [Azure RBAC](https://learn.microsoft.com/azure/role-based-access-control/overview), [Key Vault](https://learn.microsoft.com/azure/key-vault/general/overview), [Azure Monitor](https://learn.microsoft.com/azure/azure-monitor/overview) |
| Workload runtime | application hosting, scaling, release, runtime isolation | [App Service](https://learn.microsoft.com/azure/app-service/overview), [AKS](https://learn.microsoft.com/azure/aks/what-is-aks), [Azure Container Apps](https://learn.microsoft.com/azure/container-apps/overview), [Azure Functions](https://learn.microsoft.com/azure/azure-functions/functions-overview), [Virtual Machines](https://learn.microsoft.com/azure/virtual-machines/overview) |
| Data and messaging | relational data, storage, cache, queues, event ingestion | [Azure SQL Database](https://learn.microsoft.com/azure/azure-sql/database/sql-database-paas-overview), [SQL Managed Instance](https://learn.microsoft.com/azure/azure-sql/managed-instance/sql-managed-instance-paas-overview), [Azure Database for PostgreSQL](https://learn.microsoft.com/azure/postgresql/flexible-server/overview), [Azure Database for MySQL](https://learn.microsoft.com/azure/mysql/flexible-server/overview), [Storage accounts](https://learn.microsoft.com/azure/storage/common/storage-account-overview), [Azure Cache for Redis](https://learn.microsoft.com/azure/azure-cache-for-redis/cache-overview), [Service Bus](https://learn.microsoft.com/azure/service-bus-messaging/service-bus-messaging-overview), [Event Hubs](https://learn.microsoft.com/azure/event-hubs/event-hubs-about), [Azure Cosmos DB](https://learn.microsoft.com/azure/cosmos-db/introduction) |
| Security and operations | posture, telemetry, alerting, patching, recovery | [Defender for Cloud](https://learn.microsoft.com/azure/defender-for-cloud/defender-for-cloud-introduction), [Microsoft Sentinel](https://learn.microsoft.com/azure/sentinel/overview), [Application Insights](https://learn.microsoft.com/azure/azure-monitor/app/app-insights-overview), [Log Analytics](https://learn.microsoft.com/azure/azure-monitor/logs/log-analytics-workspace-overview), [Azure Backup](https://learn.microsoft.com/azure/backup/backup-overview), [Site Recovery](https://learn.microsoft.com/azure/site-recovery/site-recovery-overview), [Update Manager](https://learn.microsoft.com/azure/update-manager/overview), [Azure Automation](https://learn.microsoft.com/azure/automation/overview) |
| Connectivity and edge | ingress, segmentation, private access, hybrid connectivity | [Azure Front Door](https://learn.microsoft.com/azure/frontdoor/front-door-overview), [Application Gateway](https://learn.microsoft.com/azure/application-gateway/overview), [Web Application Firewall](https://learn.microsoft.com/azure/web-application-firewall/overview), [Azure Load Balancer](https://learn.microsoft.com/azure/load-balancer/load-balancer-overview), [Azure DDoS Protection](https://learn.microsoft.com/azure/ddos-protection/ddos-protection-overview), [VPN Gateway](https://learn.microsoft.com/azure/vpn-gateway/vpn-gateway-about-vpngateways), [ExpressRoute](https://learn.microsoft.com/azure/expressroute/expressroute-introduction), [Virtual WAN](https://learn.microsoft.com/azure/virtual-wan/virtual-wan-about), [Private Link](https://learn.microsoft.com/azure/private-link/private-link-overview) |
| Legacy and external integration | staged migration, hybrid dependencies, constrained interfaces | [VPN Gateway](https://learn.microsoft.com/azure/vpn-gateway/vpn-gateway-about-vpngateways), [ExpressRoute](https://learn.microsoft.com/azure/expressroute/expressroute-introduction), [Service Bus](https://learn.microsoft.com/azure/service-bus-messaging/service-bus-messaging-overview) |

## Mapping the architecture to Well-Architected pillars

The same diagram also maps cleanly to the main Azure Well-Architected pillars.

| Pillar | How it appears in the architecture | Typical Azure services in that concern area |
| --- | --- | --- |
| Reliability | workload isolation, dependency boundaries, recovery mechanisms, controlled ingress | [Azure Backup](https://learn.microsoft.com/azure/backup/backup-overview), [Site Recovery](https://learn.microsoft.com/azure/site-recovery/site-recovery-overview), [Load Balancer](https://learn.microsoft.com/azure/load-balancer/load-balancer-overview), [AKS](https://learn.microsoft.com/azure/aks/what-is-aks) |
| Security | identity boundaries, policy inheritance, secrets handling, private access paths | [Microsoft Entra ID](https://learn.microsoft.com/entra/fundamentals/whatis), [Azure Policy](https://learn.microsoft.com/azure/governance/policy/overview), [Key Vault](https://learn.microsoft.com/azure/key-vault/general/overview), [Private Link](https://learn.microsoft.com/azure/private-link/private-link-overview), [Defender for Cloud](https://learn.microsoft.com/azure/defender-for-cloud/defender-for-cloud-introduction) |
| Cost optimization | separation of shared services from workload-specific services, fit-for-purpose runtime choice | [Azure Monitor](https://learn.microsoft.com/azure/azure-monitor/overview), [App Service](https://learn.microsoft.com/azure/app-service/overview), [Azure Container Apps](https://learn.microsoft.com/azure/container-apps/overview), [Storage accounts](https://learn.microsoft.com/azure/storage/common/storage-account-overview) |
| Operational excellence | central telemetry, governance, patching, recovery, incident visibility | [Log Analytics](https://learn.microsoft.com/azure/azure-monitor/logs/log-analytics-workspace-overview), [Application Insights](https://learn.microsoft.com/azure/azure-monitor/app/app-insights-overview), [Azure Automation](https://learn.microsoft.com/azure/automation/overview), [Update Manager](https://learn.microsoft.com/azure/update-manager/overview) |
| Performance efficiency | edge routing, workload scaling, cache and messaging choices, data-service fit | [Azure Front Door](https://learn.microsoft.com/azure/frontdoor/front-door-overview), [Application Gateway](https://learn.microsoft.com/azure/application-gateway/overview), [AKS](https://learn.microsoft.com/azure/aks/what-is-aks), [Azure Cache for Redis](https://learn.microsoft.com/azure/azure-cache-for-redis/cache-overview), [Event Hubs](https://learn.microsoft.com/azure/event-hubs/event-hubs-about) |

## Tradeoffs that the framework makes visible

A useful architecture reading should also expose the tensions between pillars.

Common examples in this diagram shape:

- **more isolation** improves security and reliability boundaries, but often increases cost and operational complexity
- **more shared platform services** improve consistency and governance, but can create central dependencies and change coordination overhead
- **more private connectivity** reduces public exposure, but makes DNS and network troubleshooting more complex
- **more flexible runtime platforms** can improve performance fit, but usually increase operational ownership
- **more messaging and asynchronous flow** improves decoupling, but adds observability and failure-handling complexity

That is often the practical value of the framework: it makes the cost of each architectural gain easier to see.

## Common review path

When reading a landing zone or workload diagram through the Well-Architected lens:

1. identify the shared governance and identity boundaries first
2. identify the runtime boundary for each workload and who owns it operationally
3. identify the stateful dependencies and the recovery expectations for each one
4. identify how traffic enters, where it is inspected, and where private access begins
5. identify which services provide telemetry, alerting, patching, and recovery orchestration
6. identify the systems that still sit partly outside the target platform model
7. identify the main tradeoffs rather than assuming every pillar can be optimized independently

## Network zones implied by the diagram

The architecture also suggests a layered network model. In Azure terms, those boundaries often map to subnet or connectivity areas such as:

```mermaid
flowchart LR
    INTERNET[Internet]
    ONPREM[On-premises and branch networks]
    FRONT[Azure Front Door]
    APPGW[AppGatewaySubnet]
    FIREWALL[AzureFirewallSubnet]
    GATEWAY[GatewaySubnet]
    WORKLOAD[Workload subnets]
    PRIVATE[Private endpoint subnets]
    MGMT[Management subnets]
    PLATFORM[SQL, Storage, Key Vault, and other platform services]

    INTERNET --> FRONT
    FRONT --> APPGW
    APPGW --> FIREWALL
    FIREWALL --> WORKLOAD
    ONPREM --> GATEWAY
    GATEWAY --> FIREWALL
    WORKLOAD --> PRIVATE
    PRIVATE --> PLATFORM
    MGMT --> WORKLOAD
    MGMT --> PRIVATE
```

- `AzureFirewallSubnet` for central inspection with [Azure Firewall](https://learn.microsoft.com/azure/firewall/overview)
- `GatewaySubnet` for [VPN Gateway](https://learn.microsoft.com/azure/vpn-gateway/vpn-gateway-about-vpngateways) or [ExpressRoute Gateway](https://learn.microsoft.com/azure/expressroute/expressroute-about-virtual-network-gateways)
- `AppGatewaySubnet` for [Application Gateway](https://learn.microsoft.com/azure/application-gateway/overview)
- workload subnets for web, API, worker, or cluster node traffic
- private endpoint subnets for storage, SQL, Key Vault, and other platform services reached through [Private Link](https://learn.microsoft.com/azure/private-link/private-link-overview)
- management subnets for bastion, automation, or operations tooling

## Closing view

An Azure architecture diagram becomes more useful when it is read as a set of interacting design decisions rather than as a static inventory of services. The shared platform foundation sets the rules, the connectivity layer controls trust boundaries, the workloads run inside those boundaries, the data layer holds state and message flow, and security and operations span all of them. That is the point at which the Well-Architected Framework becomes practical: the pillars stop being abstract categories and become visible design constraints inside the diagram itself.
