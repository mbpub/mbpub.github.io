<!-- tags: azure, architecture -->

# Azure Well Architected Framework Parts

![](./images/azure-well-architected.jpg)

The diagram shows a sample Azure landing zone and workload layout aligned with the [Azure Well-Architected Framework](https://learn.microsoft.com/azure/well-architected/). It separates shared platform capabilities, workload-specific components, data services, operations, and external connectivity so each area can be governed, secured, and evolved with clear boundaries.

## Core framework areas in the diagram

### Shared platform services

Shared platform services provide the common foundation used by multiple workloads. In an Azure context this usually includes identity integration, [Azure Policy](https://learn.microsoft.com/azure/governance/policy/overview) enforcement, monitoring, secrets management, shared DNS, connectivity, and central governance controls. Keeping these capabilities in a shared layer reduces duplication and makes operational standards easier to apply consistently.

### Application workloads

Application workloads contain the business-facing services such as web applications, APIs, background processing, and integration components. In the Azure Well-Architected Framework this area is where reliability, performance efficiency, and operational excellence are applied to the runtime design, scaling model, deployment process, and failure handling of each workload.

### Data services

Data services hold the state used by the workloads, such as relational databases, [storage accounts](https://learn.microsoft.com/azure/storage/common/storage-account-overview), caches, analytics stores, and messaging backplanes. In Azure this part is evaluated through security boundaries, backup and recovery design, data replication, service tier selection, and lifecycle management so that the data platform matches workload criticality and cost targets.

### Security and operations

Security and operations span the full environment rather than a single component. This includes logging, alerting, patching, backup, access review, [Microsoft Defender for Cloud](https://learn.microsoft.com/azure/defender-for-cloud/defender-for-cloud-introduction) plans, policy compliance, and incident response processes. In Azure Well-Architected terms, these controls support security, reliability, and operational excellence across both shared and workload-specific resources.

### Connectivity and edge entry points

Connectivity and edge entry points represent the way traffic enters and leaves the environment. This commonly includes public DNS, CDN or edge protection, [Application Gateway](https://learn.microsoft.com/azure/application-gateway/overview), load balancers, VPN or [ExpressRoute](https://learn.microsoft.com/azure/expressroute/expressroute-introduction), and private connectivity to platform services. In Azure this area is designed to reduce exposure, control routing paths, and keep ingress and egress behavior predictable.

### Legacy integration

The diagram also includes a legacy area. In this context it represents systems that remain part of the end-to-end flow but are not yet modernized into the target platform model. They are usually treated as constrained dependencies with controlled interfaces, limited trust, and a migration boundary.

## Mapping to Azure Well-Architected pillars

### Reliability

Reliability is reflected in workload isolation, redundant platform services, resilient data tiers, and controlled dependency paths between components. Each part of the diagram can be reviewed for failure domains, recovery paths, and operational fallback behavior.

### Security

Security is reflected in segmentation, private access patterns, identity-based access control, secret isolation, and centralized policy enforcement. The diagram structure supports a model where shared controls are applied broadly while sensitive workload and data paths remain tightly scoped.

### Cost optimization

Cost optimization is supported by separating shared services from workload-specific services and by sizing data, compute, and network components according to actual demand. The separation makes it easier to identify which costs belong to the platform baseline and which belong to individual applications.

### Operational excellence

Operational excellence is supported by repeatable deployment boundaries, standard monitoring, and clear ownership of each layer. The diagram structure helps define which teams manage the platform, which teams manage workloads, and where operational handoffs occur.

### Performance efficiency

Performance efficiency is reflected in the placement of edge services, scalable application tiers, and fit-for-purpose data services. The separation of concerns allows each layer to be tuned independently without changing the entire environment.

## Networking layers and subnet split

A practical network design for this kind of layout usually separates components into layers with distinct routing and security rules.

### Edge layer

The edge layer contains internet-facing entry points such as [Azure Front Door](https://learn.microsoft.com/azure/frontdoor/front-door-overview), [Application Gateway](https://learn.microsoft.com/azure/application-gateway/overview), [Web Application Firewall](https://learn.microsoft.com/azure/web-application-firewall/overview), [Azure Bastion](https://learn.microsoft.com/azure/bastion/bastion-overview), or reverse proxy services. These components are placed in dedicated subnets so ingress rules, public exposure, and inspection policies stay isolated from internal application traffic.

### Application layer

The application layer contains web apps, API services, container platforms, virtual machine application tiers, and internal load balancers. When virtual networks are used directly, separate subnets can be assigned for web ingress, API services, and worker or batch processing so east-west traffic can be filtered more precisely.

### Data layer

The data layer contains databases, caches, storage private endpoints, and messaging services. This layer is usually isolated behind private endpoints or dedicated subnets with no direct internet exposure. Network security rules in this layer should allow only the application paths that are required for the workload.

### Management layer

The management layer contains jump access, monitoring agents, automation workers, domain services, and shared operational tooling. Keeping management traffic in separate subnets reduces overlap between administrative access and application data flows.

### Shared services layer

The shared services layer contains DNS resolvers, firewall services, hub connectivity, identity-related infrastructure, and other cross-workload platform components. In a [hub-and-spoke](https://learn.microsoft.com/azure/architecture/reference-architectures/hybrid-networking/hub-spoke) model these services are commonly placed in hub virtual network subnets, while application and data tiers remain in spoke virtual networks.

## Example subnet approach

A simple split can look like this:

- `AzureFirewallSubnet` or equivalent perimeter subnet for central inspection.
- `GatewaySubnet` for [VPN Gateway](https://learn.microsoft.com/azure/vpn-gateway/vpn-gateway-about-vpngateways) or [ExpressRoute Gateway](https://learn.microsoft.com/azure/expressroute/expressroute-about-virtual-network-gateways).
- `AppGatewaySubnet` for Application Gateway or WAF.
- `AzureBastionSubnet` for administrative entry.
- `web-snet` for web-facing application components.
- `api-snet` for internal APIs and service endpoints.
- `worker-snet` for background jobs and integration workers.
- `data-pe-snet` for private endpoints to storage, SQL, Key Vault, and similar services.
- `management-snet` for automation and operational tooling.

The exact split depends on the services used, but the main objective is consistent: keep ingress, application processing, data access, and management traffic in separate network zones with explicit routing and security controls.