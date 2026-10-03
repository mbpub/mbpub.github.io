<!-- tags: cloud, azure, networking -->
# Azure Networking (AZ-700)

Azure networking building blocks and connectivity patterns across services such as [Azure Virtual Network](https://learn.microsoft.com/azure/virtual-network/virtual-networks-overview), [Azure NAT Gateway](https://learn.microsoft.com/azure/nat-gateway/nat-overview), [Azure Private Link](https://learn.microsoft.com/azure/private-link/private-link-overview), and [Azure Virtual WAN](https://learn.microsoft.com/azure/virtual-wan/virtual-wan-about).

## Part 1: Virtual Networks (Software-Designed Networking)

At the center of [Azure networking](https://learn.microsoft.com/azure/networking/fundamentals/networking-overview) is the [Virtual Network (VNet)](https://learn.microsoft.com/azure/virtual-network/virtual-networks-overview), or VNet. It acts as the private network boundary for Azure resources and provides control over addressing, segmentation, routing, and connectivity.

### Quick mental model

| Concept | Meaning | Typical rule |
|---|---|---|
| VNet | private network boundary in Azure | start with one address plan and split traffic by subnet and route table |
| subnet | address segment inside a VNet | use separate subnets for workloads, ingress, private endpoints, and shared infrastructure roles |
| route table | next-hop decision for subnet traffic | check the route table first when a path is unclear |
| NAT Gateway | outbound-only internet path for subnet resources | use when private workloads need scalable outbound internet access |
| service endpoint | secure backbone path to supported PaaS while the service stays public | use when the service does not need a private IP in the VNet |
| private endpoint | private IP for a service inside your VNet | use when the service must be reached through private addressing |
| VNet gateway | hybrid or gateway-based transit boundary | use for VPN, ExpressRoute, and some VNet-to-VNet patterns |
| Route Server | dynamic BGP exchange with NVAs | use when manual UDR maintenance becomes heavy |
| NSG | subnet or NIC-level L3/L4 filter | use as the default traffic control closest to the workload |
| Azure Firewall | centralized managed inspection and egress/inbound control | use when routing and filtering must be centralized |

### Packet path in one view

For most troubleshooting, read the path in this order:

1. source NIC and source subnet
2. source NSG or NIC-level filtering
3. source subnet route table
4. next hop such as local route, internet, virtual appliance, VNet gateway, or private endpoint path
5. destination subnet and return path
6. destination NSG or service-side filtering
7. DNS name resolution when hostnames are involved

That order keeps routing, filtering, and name resolution as separate checks.

### Azure Virtual Network (VNET)

[Azure Virtual Network](https://learn.microsoft.com/azure/virtual-network/virtual-networks-overview) is the foundational private network in Azure. It allows definition of an address space and organization of workloads into isolated segments while still enabling controlled communication between resources.

- CIDR - Subnets
- VNET Peering
  - Gateway transit is VNet peering feature

#### CIDR and subnets

CIDR-based address planning in [Azure Virtual Network](https://learn.microsoft.com/azure/virtual-network/virtual-networks-overview) defines the IP range of the VNet. That address space is then divided into [subnets](https://learn.microsoft.com/azure/virtual-network/virtual-network-manage-subnet), which help separate workloads, apply policies, and attach networking features such as NSGs, route tables, or NAT Gateway.

Practical rule:

- keep workload subnets separate from ingress or gateway subnets
- keep private endpoints in clearly planned address space
- keep delegated subnets reserved for the Azure service that requires them

#### VNet peering

[VNet peering](https://learn.microsoft.com/azure/virtual-network/virtual-network-peering-overview) connects two VNets over the Azure backbone with low latency and high throughput. It links application, shared-services, and hub-and-spoke environments without sending traffic over the public internet.

#### Gateway transit

[Gateway transit](https://learn.microsoft.com/azure/vpn-gateway/vpn-gateway-peering-gateway-transit) is a VNet peering feature that allows one peered VNet to use the gateway in another VNet. In hub-and-spoke designs, the hub can host VPN or ExpressRoute connectivity for multiple spokes.

```mermaid
flowchart TD
    OnPrem[On-prem network]
    Hub[Hub VNet]
    Gateway[VPN Gateway or ExpressRoute Gateway]
    SpokeA[Spoke VNet A]
    SpokeB[Spoke VNet B]
    SpokeC[Spoke VNet C]

    OnPrem --> Gateway
    Gateway --> Hub
    Hub -->|VNet peering + gateway transit| SpokeA
    Hub -->|VNet peering + gateway transit| SpokeB
    Hub -->|VNet peering + gateway transit| SpokeC
```

### Public IP (PIP)

A [Public IP](https://learn.microsoft.com/azure/virtual-network/ip-services/public-ip-addresses) provides internet-reachable addressing for Azure resources that need inbound or outbound public connectivity. It is attached to services such as load balancers, firewalls, VPN gateways, or directly to selected virtual machines.

### Route Table

[Route tables](https://learn.microsoft.com/azure/virtual-network/virtual-networks-udr-overview) control how traffic leaves a subnet and where it is sent next. They are associated with one or more subnets and combine Azure defaults with custom routing logic.

- associated with one or more subnets
- Contains system routes, BGP routes, and user-defined routes (UDRs)
- System (Default) Routes (e.g. 0.0.0.0/0)
- User Defined Route (UDR)
  - Service chaining
- Forced tunneling

#### System routes

[System routes](https://learn.microsoft.com/azure/virtual-network/virtual-networks-udr-overview) are created automatically by Azure and provide default connectivity behavior. One example is the default route for `0.0.0.0/0`, which determines how internet-bound traffic is handled.

#### BGP routes

[BGP routes](https://learn.microsoft.com/azure/virtual-network/virtual-networks-udr-overview) are learned dynamically from connected gateways or route-sharing services. They reduce manual route management and are important in hybrid and advanced transit scenarios.

#### User Defined Route (UDR)

A [User Defined Route](https://learn.microsoft.com/azure/virtual-network/virtual-networks-udr-overview) lets you override Azure’s default routing behavior. UDRs are used when traffic must pass through a firewall, NVA, or on-premises network before reaching its destination.

#### Service chaining

[Service chaining](https://learn.microsoft.com/azure/virtual-network/virtual-networks-udr-overview) means directing traffic through a virtual appliance or inspection point before it continues onward. This design centralizes security controls in a hub network.

#### Forced tunneling

[Forced tunneling](https://learn.microsoft.com/azure/virtual-network/virtual-networks-udr-overview) sends outbound traffic to a specific next hop, such as on-premises or a security appliance, instead of allowing direct internet egress. It is used for centralized inspection or compliance-driven traffic control.

### Azure NAT Gateway

[Azure NAT Gateway](https://learn.microsoft.com/azure/nat-gateway/nat-overview) provides scalable outbound internet connectivity for resources in a subnet. It is associated with a subnet and is focused on outbound traffic rather than inbound publishing.

- Outbound traffic
- Associated with Subnet

```mermaid
flowchart LR
    Subnet[Private subnet workloads] --> Nat[Azure NAT Gateway]
    Nat --> Internet[Internet]
```

### NAT Gateway vs service endpoints vs private endpoints

These are different tools:

- **NAT Gateway**: private subnet to public internet for outbound access
- **service endpoint**: secure backbone access to supported Azure PaaS services while those services still use public endpoints
- **private endpoint**: private IP-based access to a service from inside the VNet

Practical reading rule:

- if the destination is a supported Azure PaaS service and private IPs are not required, check service endpoints
- if the destination must resolve and connect privately inside the VNet, check private endpoints
- if the destination is the public internet, NAT Gateway is the usual outbound answer

### Connectivity to PaaS services

Azure provides several patterns for connecting VNets securely to platform services, including [subnet delegation](https://learn.microsoft.com/azure/virtual-network/subnet-delegation-overview), [service endpoints](https://learn.microsoft.com/azure/virtual-network/virtual-network-service-endpoints-overview), and [private endpoints](https://learn.microsoft.com/azure/private-link/private-endpoint-overview). The main options differ in whether the service remains public, becomes privately reachable, or needs control over the subnet itself.

- Subnet delegation: gives a service permission to use/manage the subnet
  - Azure App Service Environment, Azure Container Instances
- Service endpoints: extends a subnet’s identity to Azure PaaS services securely
- Private endpoints: assign a service a private IP in the VNet

#### Subnet delegation

[Subnet delegation](https://learn.microsoft.com/azure/virtual-network/subnet-delegation-overview) gives a service permission to use and manage a subnet on your behalf. This is required by some Azure services, such as Azure App Service Environment and Azure Container Instances, when they need deeper integration with the VNet.

#### Service endpoints

[Service endpoints](https://learn.microsoft.com/azure/virtual-network/virtual-network-service-endpoints-overview) extend a subnet’s identity to supported Azure PaaS services securely over the Azure backbone. The service still uses its public endpoint, but access can be restricted so only selected VNets or subnets are allowed.

#### Private endpoints

[Private endpoints](https://learn.microsoft.com/azure/private-link/private-endpoint-overview) assign a service a private IP inside the VNet. The service appears as a private resource from the consumer side and is a key building block for private access to Azure PaaS offerings.

```mermaid
flowchart LR
    Client[Client in VNet] --> Dns[Private DNS resolution]
    Dns --> Pe[Private Endpoint IP]
    Pe --> Paas[Azure PaaS service]
```

### Service endpoints vs private endpoints vs delegation

These patterns solve different problems:

| Pattern | Practical fit |
|---|---|
| service endpoint | secure access to supported Azure PaaS services over Azure backbone while the service still keeps its public endpoint |
| private endpoint | private IP-based access to a specific service instance from the consumer VNet |
| subnet delegation | allow an Azure service to manage resources inside a subnet |

Practical rule:

- use **service endpoints** when network restriction to selected VNets/subnets is enough
- use **private endpoints** when the service must appear on a private IP path
- use **delegation** only when the Azure service requires control over the subnet itself

### Azure Route Server (ARS)

[Azure Route Server](https://learn.microsoft.com/azure/route-server/overview) is used with NVAs to enable dynamic routing with BGP. It simplifies route exchange and avoids the need to manually maintain many custom routes.

- used with NVAs -- Dynamic routing (BGP)
- Route-sharing: VPN Gateway, ExpressRoute, NVA

#### Route-sharing with gateways and NVAs

[Azure Route Server](https://learn.microsoft.com/azure/route-server/overview) can share routes between VPN Gateway, ExpressRoute, and NVAs. This is valuable in complex topologies where multiple routing domains need to exchange reachability information automatically.

### Virtual Network Gateway (VNET Gateway)

A [Virtual Network Gateway](https://learn.microsoft.com/azure/vpn-gateway/vpn-gateway-about-vpngateways) is an Azure-managed gateway resource that lets a VNet communicate with external networks or other VNets. It is a core component for hybrid connectivity and encrypted network-to-network communication.

- Azure-managed gateway that lets a VNet communicate with external networks or other VNets - connection unit -- resource
- VPN Gateway
  - S2S (Site-to-Site) VPN
  - P2S (Point-to-Site) VPN
  - Policy-based vs Route Based VPNs
  - VNet-to-VNet connections can also use VPN Gateway - VPN Connectivity between VNETs
- ExpressRoute Gateway

#### VPN Gateway

[VPN Gateway](https://learn.microsoft.com/azure/vpn-gateway/vpn-gateway-about-vpngateways) provides encrypted connectivity over the internet. It supports several connection models depending on whether the remote side is a site, an individual client, or another Azure VNet.

##### S2S (Site-to-Site) VPN

[Site-to-Site VPN](https://learn.microsoft.com/azure/vpn-gateway/tutorial-site-to-site-portal) connects an Azure VNet to an on-premises network through a VPN device. It is used for branch or datacenter connectivity when private dedicated circuits are not required.

##### P2S (Point-to-Site) VPN

[Point-to-Site VPN](https://learn.microsoft.com/azure/vpn-gateway/point-to-site-about) connects individual client devices to Azure. It is used by administrators, remote workers, or developers who need secure access without connecting an entire site.

##### Policy-based vs Route Based VPNs

[Policy-based and route-based VPNs](https://learn.microsoft.com/azure/vpn-gateway/vpn-gateway-about-vpngateways#route-based-and-policy-based-vpn-gateways) rely on different traffic selection and routing models. In Azure, route-based VPNs support more scenarios and larger routing-based designs.

##### VNet-to-VNet connections

[VNet-to-VNet connectivity](https://learn.microsoft.com/azure/vpn-gateway/vpn-gateway-vnet-vnet-rm-ps) can also be built with VPN Gateway. This applies when peering is not the chosen design or when encrypted gateway-based connectivity is required between VNets.

#### ExpressRoute Gateway

[ExpressRoute Gateway](https://learn.microsoft.com/azure/expressroute/expressroute-about-virtual-network-gateways) connects a VNet to an [ExpressRoute](https://learn.microsoft.com/azure/expressroute/expressroute-introduction) circuit. It is used when organizations need private, dedicated connectivity to Microsoft’s network rather than internet-based VPN transport.

```mermaid
flowchart LR
    OnPrem[On-prem network] -->|Private circuit| Er[ExpressRoute]
    Er --> Vng[VNet Gateway]
    Vng --> Vnet[Azure VNet]
```

### Local Network Gateway

A [Local Network Gateway](https://learn.microsoft.com/azure/vpn-gateway/tutorial-site-to-site-portal#local-network-gateway-and-connections) represents the on-premises VPN device or network configuration in Azure. It defines the remote side of a VPN connection so Azure knows where and how to send traffic.

- Represents the on-premises VPN device/network configuration in Azure
- Typically includes:
  - public IP of VPN device
  - on-prem address prefixes

### Azure DNS

[Azure DNS](https://learn.microsoft.com/azure/dns/dns-overview) is critical in Azure networking because connectivity is not only about routes and IPs, but also about correct name resolution. This becomes especially important when private endpoints are introduced.

- Azure Public DNS Zones
- Azure Private DNS Zones
  - Link private DNS Zone to VNET
  - Private DNS zones are linked to one or more VNets.
  - For Private Endpoint, DNS integration is especially important

#### Azure Public DNS Zones

[Azure Public DNS Zones](https://learn.microsoft.com/azure/dns/dns-overview) host internet-facing DNS records. They are used when you want Azure to manage public domain name resolution.

#### Azure Private DNS Zones

[Azure Private DNS Zones](https://learn.microsoft.com/azure/dns/private-dns-overview) provide internal name resolution for resources inside VNets. They can be linked to one or more VNets so private names resolve correctly across connected environments.

#### Private Endpoint and DNS integration

For [Private Endpoint DNS integration](https://learn.microsoft.com/azure/private-link/private-endpoint-dns), DNS design is especially important because the service should resolve to the private IP rather than the public endpoint. Without correct DNS design, traffic may still try to reach the public address and bypass the intended private path.

### Practical DNS boundary

Keep these DNS roles separate:

- **Azure Public DNS**: internet-facing names
- **Azure Private DNS Zones**: internal names inside linked VNets
- **Private Endpoint DNS**: mapping a service name to the endpoint's private IP

When routing looks correct but the hostname still fails, DNS is often the missing layer rather than the network path itself.

### Network Virtual Appliance (NVA)

A [Network Virtual Appliance](https://learn.microsoft.com/azure/architecture/reference-architectures/hybrid-networking/hub-spoke#network-virtual-appliances) is a vendor virtual appliance running in an Azure VM. It is used for firewalling, routing, inspection, or proxy scenarios where built-in Azure services are not the only requirement.

- Usually a vendor virtual appliance running in an Azure VM
- Common uses: firewall, routing, inspection, proxy

### Azure Virtual WAN (Hub)

[Azure Virtual WAN](https://learn.microsoft.com/azure/virtual-wan/virtual-wan-about) is an Azure-managed WAN architecture designed for large-scale connectivity. It brings together branch, user, and VNet connectivity into a managed hub-based model.

- Azure-managed WAN architecture: Includes:
  - Virtual WAN
  - Virtual Hub (Hub-and-Spoke VNETs)
  - Branch/VNet/user connectivity
  - Routing between hubs Hub-to-Hub) and connections

#### Virtual Hub

The [Virtual Hub](https://learn.microsoft.com/azure/virtual-wan/virtual-wan-about#virtual-hub) is the central routing point in Azure Virtual WAN. It supports hub-and-spoke connectivity and simplifies large network topologies by centralizing transit and routing behavior.

#### Hub-to-hub routing

[Hub-to-hub routing](https://learn.microsoft.com/azure/virtual-wan/virtual-wan-about) allows geographically distributed environments to communicate through Azure-managed transit. This supports connectivity across regions.

### Peering vs gateway transit vs Virtual WAN

These patterns solve different connectivity problems:

| Pattern | Practical fit |
|---|---|
| VNet peering | a small number of direct VNet-to-VNet connections |
| gateway transit | spokes using a hub VPN or ExpressRoute gateway |
| Virtual WAN | many branches, VNets, users, and large-scale managed transit |

Practical rule:

- use **peering** for a few direct VNet relationships
- use **gateway transit** when spokes should share the hub gateway
- use **Virtual WAN** when the topology becomes a larger managed transit network

### Azure Bastion

[Azure Bastion](https://learn.microsoft.com/azure/bastion/bastion-overview) provides secure RDP and SSH access to virtual machines through the Azure portal. It removes the need to expose management ports directly to the internet on each VM.

### Private Link

[Private Link](https://learn.microsoft.com/azure/private-link/private-link-overview) is the broader private connectivity model for supported services. It allows consumers to access services privately and also allows providers to publish services privately.

- Private Link Service
  - publishing your own service behind a Standard Load Balancer (ILB) to consumers over Private Link
- Private Endpoint (Subnet IP) -- what consumer sees in own VNET
  - Integration with DNS

#### Private Link Service

[Private Link Service](https://learn.microsoft.com/azure/private-link/private-link-service-overview) is used when you want to publish your own service privately to consumers. It is typically placed behind a Standard Load Balancer and exposed to other VNets or tenants through Private Link.

#### Private Endpoint (Subnet IP)

The [Private Endpoint](https://learn.microsoft.com/azure/private-link/private-endpoint-overview) is what the consumer sees in their own VNet: a private IP mapped to the target service. Service consumption therefore feels local from a networking perspective.

#### Integration with DNS

[Private Link DNS integration](https://learn.microsoft.com/azure/private-link/private-endpoint-dns) almost always depends on proper DNS integration. The private name resolution path must point clients to the private endpoint IP so traffic stays inside the intended private network path.

### Service Endpoints

[Service Endpoints](https://learn.microsoft.com/azure/virtual-network/virtual-network-service-endpoints-overview) use the same public DNS name while still securing traffic over the Azure backbone. They do not place the service directly into your private IP space.

- Use same public DNS name

### PaaS/VNet integration patterns

Different Azure platform services such as [App Service](https://learn.microsoft.com/azure/app-service/networking-features), [Azure Kubernetes Service (AKS)](https://learn.microsoft.com/azure/aks/concepts-network), and [App Service Environment](https://learn.microsoft.com/azure/app-service/environment/overview) integrate with VNets in different ways. Inbound and outbound connectivity are handled differently across services.

- App Service
  - supports VNet Integration for outbound access
  - inbound private access via Private Endpoint
- AKS
  - can use Azure CNI / kubenet and integrates deeply with VNets
- App Service Environment
  - deployed into your VNet

#### App Service

[App Service](https://learn.microsoft.com/azure/app-service/networking-features) supports VNet Integration for outbound access to private resources. For inbound private access, it can use Private Endpoint so the application is reachable without exposing a public endpoint.

#### AKS

[AKS networking](https://learn.microsoft.com/azure/aks/concepts-network) can use Azure CNI or kubenet and integrates deeply with VNets depending on the chosen networking model. This affects pod addressing, routing behavior, and how Kubernetes workloads connect to other Azure resources.

#### App Service Environment

[App Service Environment](https://learn.microsoft.com/azure/app-service/environment/overview) is deployed into your VNet and provides an isolated hosting model. It is used when stronger network isolation or enterprise integration is required.

## Part 2: Load Balancing Options

Azure offers several [traffic distribution services](https://learn.microsoft.com/azure/architecture/guide/technology-choices/load-balancing-overview). Selection depends on protocol layer, scope, and feature set. Some services work at Layer 4, some at Layer 7, and some operate globally through DNS.

### Practical entry-service choice

Use the services in this part for different reasons:

| Need | Common choice |
|---|---|
| TCP or UDP load balancing inside a region | Azure Load Balancer |
| HTTP or HTTPS app routing with WAF and TLS termination | Application Gateway |
| DNS-based global endpoint selection and failover | Traffic Manager |
| global Layer 7 reverse proxy with acceleration and WAF | Front Door |
| static or cacheable content acceleration | CDN |

Practical rule:

- start with **Application Gateway** for regional web apps that need Layer 7 routing
- start with **Load Balancer** for Layer 4 transport scenarios
- add **Traffic Manager** when DNS-based multi-region distribution is enough
- add **Front Door** when the app needs a global web entry point and edge acceleration

### Azure Load Balancer (LB)

[Azure Load Balancer](https://learn.microsoft.com/azure/load-balancer/load-balancer-overview) is a Layer 4 service for TCP and UDP traffic. It does not understand HTTP or HTTPS content, but it is efficient and widely used for distributing traffic across backend instances.

- Level 4 - no HTTP(S)
- Public Load Balancer (PLB) or Internal Load Balancer (ILB) in VNet
- Load balancing rules

#### Public Load Balancer (PLB)

A [Public Load Balancer](https://learn.microsoft.com/azure/load-balancer/load-balancer-overview) exposes workloads to the internet. It is used for public-facing services that need Layer 4 distribution.

#### Internal Load Balancer (ILB)

An [Internal Load Balancer](https://learn.microsoft.com/azure/load-balancer/load-balancer-overview) works only inside the VNet. It is used for private applications, internal tiers, and service-to-service communication.

#### Load balancing rules

[Load balancing rules](https://learn.microsoft.com/azure/load-balancer/load-balancer-overview) define how frontend traffic is mapped to backend pools and ports. They are the core configuration element that determines how traffic is distributed.

### Azure Application Gateway

[Azure Application Gateway](https://learn.microsoft.com/azure/application-gateway/overview) is a Layer 7 load balancer for web traffic. It understands HTTP and HTTPS and adds application-aware features such as TLS termination and web application firewall capabilities.

- Level 7
- TLS/SSL termination
  - KV TLS/SSL certificates
- WAF

#### TLS/SSL termination

[TLS/SSL termination](https://learn.microsoft.com/azure/application-gateway/ssl-overview) offloads certificate handling from backend applications. This simplifies certificate management and can improve operational consistency across web workloads.

#### Key Vault certificates

Application Gateway can use certificates stored in [Azure Key Vault](https://learn.microsoft.com/azure/application-gateway/key-vault-certs). Certificate lifecycle management is centralized and manual handling of secrets is reduced.

#### WAF

The [Web Application Firewall](https://learn.microsoft.com/azure/web-application-firewall/ag/ag-overview) feature protects web applications against Layer 7 attacks. It is relevant for internet-facing applications that need additional protection beyond basic network filtering.

### Traffic Manager (Profile)

[Traffic Manager](https://learn.microsoft.com/azure/traffic-manager/traffic-manager-overview) is a DNS-based global traffic distribution service, not a reverse proxy. It decides which endpoint a client should use, but the client connects directly to that endpoint.

- DNS-based global traffic distribution; not a reverse proxy
- Public DNS based - no own HTTP(S)
- does not proxy traffic
- several routing methods and health probes

#### Routing methods and health probes

[Traffic Manager routing methods and health probes](https://learn.microsoft.com/azure/traffic-manager/traffic-manager-overview) support priority, weighted, performance, and geographic distribution. Health probes help determine which endpoints are healthy enough to receive traffic.

### Azure Front Door - global

[Azure Front Door](https://learn.microsoft.com/azure/frontdoor/front-door-overview) is a global Layer 7 web entry point. It acts as a reverse proxy and adds acceleration, routing, and security features for internet-facing applications.

- Layer 7, Web
- SSL offload
- Path-based routing
- Caching
- WAF

#### SSL offload

[SSL offload in Azure Front Door](https://learn.microsoft.com/azure/frontdoor/front-door-overview) allows Front Door to handle encrypted client connections at the edge. Complexity on backend services is reduced and centralized certificate management is supported.

#### Path-based routing

[Path-based routing](https://learn.microsoft.com/azure/frontdoor/front-door-overview) sends different URL paths to different backend services. This is used for splitting APIs, web apps, and static content behind one global endpoint.

#### Caching

[Caching in Azure Front Door](https://learn.microsoft.com/azure/frontdoor/front-door-overview) improves performance by serving content closer to users. It can also reduce load on origin systems for cacheable responses.

#### WAF

Front Door includes [WAF capabilities](https://learn.microsoft.com/azure/web-application-firewall/afds/afds-overview) for protecting global web applications. It is suitable when both acceleration and security are needed at the edge.

```mermaid
flowchart LR
    User[User] --> Fd[Azure Front Door + WAF]
    Fd --> AppGw[Application Gateway]
    Fd --> AppSvc[App Service]
    Fd --> Api[API backend]
```

### Azure CDN

[Azure CDN](https://learn.microsoft.com/azure/cdn/cdn-overview) focuses on content caching and acceleration. It is designed to improve delivery of static or cacheable content through edge locations closer to end users.

- content caching and acceleration
- WAF

## Part 3: Network Security

[Network security in Azure](https://learn.microsoft.com/azure/security/fundamentals/network-overview) is layered. Some controls work at subnet or NIC level, while others provide centralized inspection, filtering, and monitoring across larger environments.

### Azure Firewall

[Azure Firewall](https://learn.microsoft.com/azure/firewall/overview) is a managed, stateful network security service deployed in a hub network in many designs. It centralizes filtering and can control both inbound and outbound traffic flows.

- Threat Intelligence
- NAT (DNAT)
- AFW Policy - Rules
  - Application FQDN
  - NAT
  - Network (IP)
- Public IP (inbound, DNAT)
- Private IP (outbound)
- Usually deployed in Hub

#### Threat Intelligence

[Threat intelligence in Azure Firewall](https://learn.microsoft.com/azure/firewall/overview) can alert on or block traffic to known malicious destinations. This adds an extra security layer beyond simple allow and deny rules.

#### NAT (DNAT)

[DNAT in Azure Firewall](https://learn.microsoft.com/azure/firewall/overview) is used to publish internal services through a public IP by translating inbound traffic. It is used when Azure Firewall fronts selected inbound application flows.

#### AFW Policy - Rules

[Azure Firewall Policy](https://learn.microsoft.com/azure/firewall-manager/policy-overview) organizes rule management in a reusable and centralized way. It helps standardize security controls across environments.

##### Application FQDN

[Application rules](https://learn.microsoft.com/azure/firewall-manager/policy-overview) can filter traffic based on fully qualified domain names. This is used when outbound access should be controlled by destination service names rather than only IP addresses.

##### NAT

[NAT rules](https://learn.microsoft.com/azure/firewall-manager/policy-overview) define how translated inbound or outbound traffic should be handled. They are important when publishing services or controlling address translation behavior.

##### Network (IP)

[Network rules](https://learn.microsoft.com/azure/firewall-manager/policy-overview) operate at the IP, port, and protocol level. They are used for traditional network filtering scenarios where application-aware matching is not required.

#### Public IP (inbound, DNAT)

The [public IP on Azure Firewall](https://learn.microsoft.com/azure/firewall/overview) is typically used for inbound traffic and DNAT scenarios. It acts as the internet-facing address for published services.

#### Private IP (outbound)

The [private IP on Azure Firewall](https://learn.microsoft.com/azure/firewall/overview) is used for outbound traffic from internal workloads. This supports centralized egress control inside the Azure network.

### NSG - Network Security Group

A [Network Security Group](https://learn.microsoft.com/azure/virtual-network/network-security-groups-overview) is a Layer 3/4 ACL-style filtering mechanism in Azure. It is a control for restricting traffic at subnet or NIC level.

- NSGs are Layer 3/4 ACL-style rules
- service tags
- Subnet or NIC (VM)
- Application Security Groups (ASGs) let you logically group NICs/VMs and reference those groups in NSG rules

#### Service tags

[Service tags](https://learn.microsoft.com/azure/virtual-network/service-tags-overview) simplify NSG rule management by representing groups of Azure service IP ranges. The need to manually maintain large address lists is reduced.

#### Subnet or NIC (VM)

[NSGs](https://learn.microsoft.com/azure/virtual-network/network-security-groups-overview) can be applied to a subnet or directly to a NIC on a VM. Filtering can therefore be broad for a segment or specific to an individual workload.

#### Application Security Groups (ASGs)

[Application Security Groups](https://learn.microsoft.com/azure/virtual-network/application-security-groups) allow logical grouping of NICs or VMs and reference those groups in NSG rules. Rules are easier to read and maintain than when relying only on raw IP addresses.

### Security boundary in one view

These controls operate at different layers:

| Control | Main layer |
|---|---|
| NSG | subnet or NIC boundary |
| ASG | logical grouping used by NSG rules |
| Azure Firewall | centralized network and application filtering boundary |
| Application Gateway WAF | Layer 7 HTTP/HTTPS boundary |
| Bastion | administrative access boundary |

Practical rule:

- start with **NSGs** for workload access control
- use **Azure Firewall** when routing and filtering must be centralized
- use **WAF** for HTTP/HTTPS application protection
- use **Bastion** for management access without public RDP or SSH on VMs

### Azure Monitor / Networking -- Network Monitor

Monitoring and diagnostics are part of network operations. [Azure Network Watcher](https://learn.microsoft.com/azure/network-watcher/network-watcher-monitoring-overview) provides several tools to observe connectivity, traffic patterns, and rule behavior.

- Network Watcher -- main diagnostics service
  - Connection Monitor
  - Traffic Analytics
  - NSG Flow logs

#### Network Watcher

[Network Watcher](https://learn.microsoft.com/azure/network-watcher/network-watcher-monitoring-overview) is the main diagnostics service for Azure networking. It provides troubleshooting and visibility features that help validate connectivity and investigate issues.

#### Connection Monitor

[Connection Monitor](https://learn.microsoft.com/azure/network-watcher/connection-monitor-overview) tracks end-to-end connectivity between defined sources and destinations. It is used for detecting reachability problems and measuring connection health over time.

#### Traffic Analytics

[Traffic Analytics](https://learn.microsoft.com/azure/network-watcher/traffic-analytics) helps analyze traffic patterns and security posture using collected flow data. It can reveal communication trends, unexpected flows, and optimization opportunities.

#### NSG Flow logs

[NSG Flow logs](https://learn.microsoft.com/azure/network-watcher/network-watcher-nsg-flow-logging-overview) record traffic decisions related to NSG processing. They are used for troubleshooting, auditing, and understanding how traffic is flowing through secured subnets.

### Common troubleshooting path

When a network path fails, a practical sequence is:

1. resolve the hostname and confirm the expected IP
2. check source subnet and route table
3. check destination subnet and return path
4. check NSGs on the subnet and NIC
5. check whether the path expects NAT, peering, gateway transit, service endpoint, or private endpoint behavior
6. check DNS zone links and private endpoint DNS records
7. check Network Watcher, Connection Monitor, and NSG flow logs

## Appendix: AZ-700 Cheat Sheet

This appendix keeps the notes in a compact revision format for [AZ-700](https://learn.microsoft.com/credentials/certifications/resources/study-guides/az-700).

### Core networking
- **[VNet](https://learn.microsoft.com/azure/virtual-network/virtual-networks-overview)**
  - Private network in Azure
  - Contains subnets
  - Supports peering
- **Subnet**
  - Segment of VNet address space
  - Can associate NSG, route table, NAT Gateway
- **[Public IP](https://learn.microsoft.com/azure/virtual-network/ip-services/public-ip-addresses)**
  - Publicly reachable IP for Azure resources

### Routing
- **Route table**
  - Associated with subnets
  - Includes system, UDR, and BGP routes
- **UDR**
  - Custom routing
  - Used for service chaining and forced tunneling
- **[Azure Route Server](https://learn.microsoft.com/azure/route-server/overview)**
  - BGP route exchange with NVAs and gateways

### Connectivity
- **[Virtual Network Gateway](https://learn.microsoft.com/azure/vpn-gateway/vpn-gateway-about-vpngateways)**
  - Managed gateway resource
  - Types: VPN Gateway, ExpressRoute Gateway
- **VPN Gateway**
  - S2S, P2S, VNet-to-VNet
  - Route-based or policy-based
- **Local Network Gateway**
  - Represents on-prem network in Azure
- **Gateway transit**
  - Peering feature to share a gateway
- **VNet peering**
  - Private Azure backbone connection between VNets
- **[Virtual WAN](https://learn.microsoft.com/azure/virtual-wan/virtual-wan-about)**
  - Managed hub-and-spoke/global transit architecture

### Outbound access
- **[NAT Gateway](https://learn.microsoft.com/azure/nat-gateway/nat-overview)**
  - Outbound internet only
  - Attached to subnet

### Private access to services
- **[Service endpoints](https://learn.microsoft.com/azure/virtual-network/virtual-network-service-endpoints-overview)**
  - Secure access to Azure PaaS over Azure backbone
  - Service still uses public endpoint
- **[Private Endpoint](https://learn.microsoft.com/azure/private-link/private-endpoint-overview)**
  - Private IP for PaaS service in your VNet
- **[Private Link](https://learn.microsoft.com/azure/private-link/private-link-overview)**
  - Private connectivity to supported services
- **[Subnet delegation](https://learn.microsoft.com/azure/virtual-network/subnet-delegation-overview)**
  - Lets Azure service manage resources in subnet

### DNS
- **[Azure DNS Public Zones](https://learn.microsoft.com/azure/dns/dns-overview)**
  - Public DNS hosting
- **[Azure DNS Private Zones](https://learn.microsoft.com/azure/dns/private-dns-overview)**
  - Private name resolution for VNets
- **Private Endpoint + DNS**
  - Usually requires private DNS integration

### Hybrid / appliances
- **NVA**
  - VM-based network appliance
  - Firewall, routing, inspection, proxy
- **[ExpressRoute](https://learn.microsoft.com/azure/expressroute/expressroute-introduction)**
  - Private dedicated connectivity to Microsoft network
- **[Bastion](https://learn.microsoft.com/azure/bastion/bastion-overview)**
  - Secure RDP/SSH over portal without public IP on VMs

### Load balancing / traffic distribution
- **[Azure Load Balancer](https://learn.microsoft.com/azure/load-balancer/load-balancer-overview)**
  - Layer 4
  - Public or internal
- **[Application Gateway](https://learn.microsoft.com/azure/application-gateway/overview)**
  - Layer 7
  - WAF, TLS termination, path-based routing
- **Traffic Manager**
  - DNS-based global traffic distribution
- **[Front Door](https://learn.microsoft.com/azure/frontdoor/front-door-overview)**
  - Global Layer 7 reverse proxy
  - WAF, TLS offload, acceleration
- **CDN**
  - Content caching and edge delivery

### Security
- **[NSG](https://learn.microsoft.com/azure/virtual-network/network-security-groups-overview)**
  - Layer 3/4 filtering
  - Applied to subnet or NIC
  - Uses service tags and ASGs
- **[ASG](https://learn.microsoft.com/azure/virtual-network/application-security-groups)**
  - Logical grouping of NICs for NSG rules
- **[Azure Firewall](https://learn.microsoft.com/azure/firewall/overview)**
  - Managed stateful firewall
  - Network, application, NAT rules
  - Often in hub network

### Monitoring
- **[Network Watcher](https://learn.microsoft.com/azure/network-watcher/network-watcher-monitoring-overview)**
  - Azure network diagnostics
- **[Connection Monitor](https://learn.microsoft.com/azure/network-watcher/connection-monitor-overview)**
  - Connectivity monitoring
- **[Traffic Analytics](https://learn.microsoft.com/azure/network-watcher/traffic-analytics)**
  - Traffic insights from logs
- **[NSG flow logs](https://learn.microsoft.com/azure/network-watcher/network-watcher-nsg-flow-logging-overview)**
  - Traffic logging for NSGs

## Appendix: Minimal Azure CLI example

This [Azure CLI](https://learn.microsoft.com/cli/azure/) example creates:

- one resource group
- one VNet
- one Application Gateway subnet
- one private subnet
- one public IP
- one Application Gateway in the dedicated gateway subnet
- one Linux VM in the private subnet

This is a minimal sample. Additional components can include NSGs, route tables, Bastion, and more detailed address planning.

### Variables

```bash
RG=rg-net-demo
LOCATION=westeurope
VNET=vnet-demo
APPGW_SUBNET=subnet-appgw
PRIV_SUBNET=subnet-private
APPGW_PIP=pip-appgw-demo
APPGW=appgw-demo
VM=vm-private-demo
ADMIN_USER=azureuser
```

### Create resource group

```bash
az group create \
  --name $RG \
  --location $LOCATION
```

### Create VNet with one application-gateway subnet and one private subnet

```bash
az network vnet create \
  --resource-group $RG \
  --name $VNET \
  --location $LOCATION \
  --address-prefix 10.10.0.0/16 \
  --subnet-name $APPGW_SUBNET \
  --subnet-prefix 10.10.1.0/24
```

Add the private subnet:

```bash
az network vnet subnet create \
  --resource-group $RG \
  --vnet-name $VNET \
  --name $PRIV_SUBNET \
  --address-prefixes 10.10.2.0/24
```

### Create a public IP for the gateway

```bash
az network public-ip create \
  --resource-group $RG \
  --name $APPGW_PIP \
  --sku Standard \
  --allocation-method Static
```

### Create an Application Gateway in the dedicated gateway subnet

Application Gateway should be placed in its own dedicated subnet. This sample uses a dedicated gateway subnet for that role.

```bash
az network application-gateway create \
  --resource-group $RG \
  --name $APPGW \
  --location $LOCATION \
  --vnet-name $VNET \
  --subnet $APPGW_SUBNET \
  --public-ip-address $APPGW_PIP \
  --sku Standard_v2 \
  --capacity 1
```

### Create a Linux VM in the private subnet

This sample creates the VM without a public IP.

```bash
az vm create \
  --resource-group $RG \
  --name $VM \
  --image Ubuntu2204 \
  --admin-username $ADMIN_USER \
  --generate-ssh-keys \
  --vnet-name $VNET \
  --subnet $PRIV_SUBNET \
  --public-ip-address ""
```

### Show created resources

Show VNet and subnets:

```bash
az network vnet show \
  --resource-group $RG \
  --name $VNET \
  --output table

az network vnet subnet list \
  --resource-group $RG \
  --vnet-name $VNET \
  --output table
```

Show Application Gateway public IP:

```bash
az network public-ip show \
  --resource-group $RG \
  --name $APPGW_PIP \
  --query ipAddress \
  --output tsv
```

Show VM NIC and private IP:

```bash
az vm list-ip-addresses \
  --resource-group $RG \
  --name $VM \
  --output table
```

### Public-side alternative

A public Load Balancer provides a public entry point at Layer 4.

Typical direction:

- public IP
- public Load Balancer in front
- backend pool with private VMs

### Notes

- Application Gateway is Layer 7 and is used for HTTP or HTTPS apps
- Azure Load Balancer is Layer 4 for TCP or UDP workloads
- Private VMs need a controlled access path such as Bastion, VPN, or a jump host
- gateway subnets and workload subnets are kept separate
- service endpoints, private endpoints, and subnet delegation solve different PaaS connectivity problems

## Appendix: Two-column service table

This table condenses the [Azure networking](https://learn.microsoft.com/azure/networking/fundamentals/networking-overview) topics covered above into a two-column reference view.

| Service | What it does / when to use it |
|---|---|
| **[VNet](https://learn.microsoft.com/azure/virtual-network/virtual-networks-overview)** | Core private network in Azure; use for isolating and organizing IP space |
| **[Subnet](https://learn.microsoft.com/azure/virtual-network/virtual-network-manage-subnet)** | Divide VNet into smaller segments; apply policies and services per segment |
| **[VNet Peering](https://learn.microsoft.com/azure/virtual-network/virtual-network-peering-overview)** | Connect VNets privately over Azure backbone; use for low-latency VNet-to-VNet connectivity |
| **[Public IP](https://learn.microsoft.com/azure/virtual-network/ip-services/public-ip-addresses)** | Gives a resource internet-reachable addressing |
| **[Route Table](https://learn.microsoft.com/azure/virtual-network/virtual-networks-udr-overview)** | Controls subnet routing; use when default routing is not enough |
| **[UDR](https://learn.microsoft.com/azure/virtual-network/virtual-networks-udr-overview)** | Custom routes; use to steer traffic through firewall/NVA or on-prem |
| **[NAT Gateway](https://learn.microsoft.com/azure/nat-gateway/nat-overview)** | Scalable outbound internet for subnet resources without inbound exposure |
| **[Azure Route Server](https://learn.microsoft.com/azure/route-server/overview)** | Dynamic BGP route exchange with NVAs; use to avoid manual route updates |
| **[Virtual Network Gateway](https://learn.microsoft.com/azure/vpn-gateway/vpn-gateway-about-vpngateways)** | Gateway resource for hybrid and cross-network connectivity |
| **[VPN Gateway](https://learn.microsoft.com/azure/vpn-gateway/vpn-gateway-about-vpngateways)** | Encrypted connectivity over internet; use for S2S, P2S, VNet-to-VNet |
| **[ExpressRoute Gateway](https://learn.microsoft.com/azure/expressroute/expressroute-about-virtual-network-gateways)** | Connect VNet to ExpressRoute circuit |
| **[Local Network Gateway](https://learn.microsoft.com/azure/vpn-gateway/tutorial-site-to-site-portal#local-network-gateway-and-connections)** | Defines the on-prem side for VPN connections |
| **[Gateway Transit](https://learn.microsoft.com/azure/vpn-gateway/vpn-gateway-peering-gateway-transit)** | Lets peered VNets share a hub gateway |
| **[ExpressRoute](https://learn.microsoft.com/azure/expressroute/expressroute-introduction)** | Private dedicated connectivity to Microsoft network; use for predictable hybrid connectivity |
| **[Virtual WAN](https://learn.microsoft.com/azure/virtual-wan/virtual-wan-about)** | Managed large-scale hub-and-spoke/global transit networking |
| **[Azure Bastion](https://learn.microsoft.com/azure/bastion/bastion-overview)** | Secure RDP/SSH to VMs through portal without public IPs |
| **[NVA](https://learn.microsoft.com/azure/architecture/reference-architectures/hybrid-networking/hub-spoke#network-virtual-appliances)** | Third-party or custom virtual appliance for firewall/routing/inspection |
| **[Subnet Delegation](https://learn.microsoft.com/azure/virtual-network/subnet-delegation-overview)** | Allows certain Azure services to deploy/manage within a subnet |
| **[Service Endpoints](https://learn.microsoft.com/azure/virtual-network/virtual-network-service-endpoints-overview)** | Secure PaaS access from VNet while service remains on public endpoint |
| **[Private Link](https://learn.microsoft.com/azure/private-link/private-link-overview)** | Private connectivity framework for supported services |
| **[Private Endpoint](https://learn.microsoft.com/azure/private-link/private-endpoint-overview)** | Assigns a PaaS service a private IP in the VNet; use for private access |
| **[Azure DNS Public Zones](https://learn.microsoft.com/azure/dns/dns-overview)** | Host public DNS domains |
| **[Azure DNS Private Zones](https://learn.microsoft.com/azure/dns/private-dns-overview)** | Private DNS for resources in VNets |
| **[Azure Load Balancer](https://learn.microsoft.com/azure/load-balancer/load-balancer-overview)** | Layer 4 load balancing for TCP/UDP workloads |
| **[Application Gateway](https://learn.microsoft.com/azure/application-gateway/overview)** | Layer 7 load balancing for web apps; use for WAF, TLS termination, path routing |
| **[Traffic Manager](https://learn.microsoft.com/azure/traffic-manager/traffic-manager-overview)** | DNS-based global endpoint selection; use for multi-region failover/distribution |
| **[Front Door](https://learn.microsoft.com/azure/frontdoor/front-door-overview)** | Global Layer 7 reverse proxy; use for web acceleration, WAF, global routing |
| **[CDN](https://learn.microsoft.com/azure/cdn/cdn-overview)** | Cache content at edge; use for static content acceleration |
| **[NSG](https://learn.microsoft.com/azure/virtual-network/network-security-groups-overview)** | Basic subnet/NIC traffic filtering with allow/deny rules |
| **[ASG](https://learn.microsoft.com/azure/virtual-network/application-security-groups)** | Group NICs logically for NSG rules |
| **[Azure Firewall](https://learn.microsoft.com/azure/firewall/overview)** | Managed centralized firewall; use for network/app/NAT filtering |
| **[Network Watcher](https://learn.microsoft.com/azure/network-watcher/network-watcher-monitoring-overview)** | Network troubleshooting and diagnostics |
| **[Connection Monitor](https://learn.microsoft.com/azure/network-watcher/connection-monitor-overview)** | End-to-end connectivity monitoring |
| **[Traffic Analytics](https://learn.microsoft.com/azure/network-watcher/traffic-analytics)** | Analyze traffic patterns and security posture from logs |
| **[NSG Flow Logs](https://learn.microsoft.com/azure/network-watcher/network-watcher-nsg-flow-logging-overview)** | Record NSG traffic decisions for analysis |

