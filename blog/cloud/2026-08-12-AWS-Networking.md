<!-- tags: cloud, aws, networking -->
# AWS Networking

AWS networking building blocks and connectivity patterns across services such as [Amazon VPC](https://docs.aws.amazon.com/vpc/), [AWS PrivateLink](https://docs.aws.amazon.com/vpc/latest/privatelink/what-is-privatelink.html), [AWS Direct Connect](https://docs.aws.amazon.com/directconnect/), and [Transit Gateway](https://docs.aws.amazon.com/vpc/latest/tgw/what-is-transit-gateway.html).

## Part 1: Virtual Networks and Connectivity

At the center of AWS networking is the [Virtual Private Cloud (VPC)](https://docs.aws.amazon.com/vpc/), or VPC. It acts as the private network boundary for AWS resources and provides control over addressing, segmentation, routing, and connectivity.

### Quick mental model

| Concept | Meaning | Typical rule |
|---|---|---|
| VPC | private network boundary in AWS | start with one address plan and split traffic by subnet and route table |
| subnet | address segment inside a VPC | use separate subnets for public entry, private workloads, and shared infrastructure roles |
| route table | next-hop decision for subnet traffic | check the route table first when a path is unclear |
| IGW | internet path for public IPv4/IPv6 patterns | use with public subnets and public IP addressing |
| NAT gateway | outbound-only IPv4 internet path for private subnets | use when private workloads need internet egress |
| gateway endpoint | private route-table-based access to S3 or DynamoDB | use before NAT for those two services |
| interface endpoint | private ENI-based access to supported services | use when workloads need private access to AWS or partner APIs |
| Transit Gateway | hub for many VPC and hybrid attachments | use when peering becomes too many-to-many |
| security group | stateful workload-level filter | use as the default traffic control closest to the workload |
| NACL | stateless subnet-level filter | use for broad subnet boundary filtering, not as the main app firewall |

### Packet path in one view

For most troubleshooting, read the path in this order:

1. source ENI and source subnet
2. source route table
3. next hop such as local route, IGW, NAT, TGW, peering, or endpoint
4. destination route path back
5. security groups
6. NACLs
7. DNS name resolution when hostnames are involved

That order keeps routing, filtering, and name resolution as separate checks.

### Amazon VPC

[Amazon VPC](https://docs.aws.amazon.com/vpc/) is the foundational private network in AWS. It allows definition of an address space and organization of workloads into isolated segments while still enabling controlled communication between resources.

- CIDR blocks
- Subnets
- VPC Peering
- Internet Gateway (IGW)
- Egress-only Internet Gateway

#### CIDR blocks and subnets

[CIDR-based address planning](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-cidr-blocks.html) defines the IP range of the VPC. That address space is then divided into [subnets](https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html), which help separate workloads, availability zones, and routing behavior.

#### Public and private subnets

A subnet is considered public when its [route table](https://docs.aws.amazon.com/vpc/latest/userguide/subnet-route-tables.html) sends internet-bound traffic to an [Internet Gateway](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Internet_Gateway.html). A subnet is considered private when it does not expose resources directly to the internet and usually relies on NAT or private connectivity for outbound access.

Practical rule:

- **public subnet** means the subnet has an internet route
- **public instance** usually also needs a public IPv4 address or another public entry point
- **private subnet** means there is no direct IGW route for instance egress

This is why an EC2 instance in a public subnet is still not internet-reachable if it has no public IP and no public load balancer in front of it.

#### VPC Peering

[VPC Peering](https://docs.aws.amazon.com/vpc/latest/peering/what-is-vpc-peering.html) connects two VPCs privately over the AWS backbone. It is commonly used to link application environments, shared services, or separate accounts without traversing the public internet.

#### Internet Gateway (IGW)

An [Internet Gateway](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Internet_Gateway.html) enables inbound and outbound internet connectivity for resources in public subnets. It is attached at the VPC level and works together with route tables and public IP addressing.

#### Egress-only Internet Gateway

An [egress-only Internet Gateway](https://docs.aws.amazon.com/vpc/latest/userguide/egress-only-internet-gateway.html) provides outbound-only internet access for IPv6 traffic. It is used when IPv6-enabled workloads need internet egress without allowing unsolicited inbound connections.

```mermaid
flowchart TD
    Internet[Internet]
    Igw[IGW or Egress-only IGW]
    Public[Public subnet\nEC2 + public IP]
    Private[Private subnet\nEC2]
    Nat[NAT Gateway]

    Internet --> Igw
    Igw --> Public
    Private --> Nat
    Nat --> Igw
```

### Elastic IP

An [Elastic IP](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/elastic-ip-addresses-eip.html) is a static public IPv4 address that can be associated with supported AWS resources. It is commonly used when a stable public address is required for NAT, bastion hosts, or externally reachable services.

### Route Tables

[Route tables](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Route_Tables.html) control how traffic leaves a subnet and where it is sent next. Each subnet is associated with a route table, and routing decisions are based on destination prefixes and next-hop targets.

- associated with one or more subnets
- Contains local routes and custom routes
- Default route examples: `0.0.0.0/0`, `::/0`
- Targets can include IGW, NAT Gateway, Transit Gateway, VPC Peering, VGW, ENI

#### Local routes

Every [VPC route table](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Route_Tables.html) includes a local route for the VPC CIDR. This route enables communication between subnets inside the same VPC.

#### Custom routes

[Custom routes](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Route_Tables.html) direct traffic to specific targets such as NAT Gateways, peering connections, Transit Gateways, or virtual appliances. They are used when default local routing is not sufficient.

#### Service chaining with appliances

[Service chaining with appliances](https://docs.aws.amazon.com/vpc/latest/userguide/route-table-options.html) means directing traffic through an inspection point such as a firewall appliance before it continues to its destination. In AWS this is often implemented with route tables, Gateway Load Balancer, or appliance subnets.

### NAT Gateway

[AWS NAT Gateway](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html) provides managed outbound internet connectivity for instances in private subnets. It is typically placed in a public subnet and used by private subnets through route table entries.

- Outbound traffic
- Typically deployed in a public subnet
- Used by private subnets

#### Public NAT Gateway

A [public NAT Gateway](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html) uses an Elastic IP and provides internet egress for private IPv4 workloads. It is the standard design for outbound-only internet access from private subnets.

```mermaid
flowchart LR
    Ec2[Private EC2] --> Rt[Route table]
    Rt --> Nat[NAT Gateway]
    Nat --> Igw[Internet Gateway]
    Igw --> Internet[Internet]
```

#### Private NAT Gateway

A [private NAT Gateway](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html) is used for private connectivity scenarios rather than internet egress. It can be used when traffic must be translated before reaching other private networks.

### NAT vs VPC endpoints

These are different tools:

- **NAT Gateway**: private subnet to public internet for IPv4 egress
- **Gateway Endpoint**: private access to S3 or DynamoDB without NAT
- **Interface Endpoint**: private access to supported AWS or partner services without NAT

Practical reading rule:

- if the destination is S3 or DynamoDB, check gateway endpoints first
- if the destination is another supported AWS API, check interface endpoints
- if the destination is the public internet, NAT is the usual IPv4 answer

### Connectivity to AWS managed services

AWS provides several patterns for connecting VPCs to managed services through [VPC endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/concepts.html). The main approaches differ in whether traffic stays private, uses public endpoints, or is routed through service-specific endpoints.

- Gateway Endpoints
  - Amazon S3
  - DynamoDB
- Interface Endpoints
  - powered by AWS PrivateLink
- VPC endpoint policies

#### Gateway Endpoints

[Gateway Endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/gateway-endpoints.html) provide private access from a VPC to supported AWS services such as Amazon S3 and DynamoDB. They are implemented through route tables and do not require public internet access.

#### Interface Endpoints

[Interface Endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/create-interface-endpoint.html) create elastic network interfaces with private IP addresses inside your subnets. They are powered by AWS PrivateLink and are used for private access to many AWS services and supported partner services.

#### VPC endpoint policies

[VPC endpoint policies](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-access.html) restrict which actions and resources are allowed through a VPC endpoint. They add another layer of control beyond IAM and resource policies.

### AWS PrivateLink

[AWS PrivateLink](https://docs.aws.amazon.com/vpc/latest/privatelink/what-is-privatelink.html) is the broader private connectivity model for supported services. It allows consumers to access services privately and also allows providers to publish services privately.

- Endpoint Service
  - publishing your own service behind a Network Load Balancer to consumers over PrivateLink
- Interface Endpoint
  - what the consumer sees in their own VPC
- Integration with DNS

#### Endpoint Service

An [endpoint service](https://docs.aws.amazon.com/vpc/latest/privatelink/privatelink-share-your-services.html) is used when you want to publish your own service privately to consumers. It is typically exposed behind a Network Load Balancer and consumed through interface endpoints.

#### Interface Endpoint

The [interface endpoint](https://docs.aws.amazon.com/vpc/latest/privatelink/create-interface-endpoint.html) is what the consumer sees in their own VPC: one or more private IP addresses mapped to the target service. Service consumption is private from a networking perspective.

#### Integration with DNS

[PrivateLink DNS integration](https://docs.aws.amazon.com/vpc/latest/privatelink/manage-dns-names.html) often depends on correct DNS integration. Private DNS can make the standard service name resolve to the private endpoint address inside the VPC.

### Peering vs Transit Gateway vs PrivateLink

These patterns solve different connectivity problems:

| Pattern | Practical fit |
|---|---|
| VPC peering | a small number of VPC-to-VPC connections with direct private routing |
| Transit Gateway | many VPCs, hybrid attachments, and centralized routing control |
| PrivateLink | private consumer-to-service access without full network transit between VPCs |

Practical rule:

- use **peering** for a few direct VPC relationships
- use **Transit Gateway** when the topology becomes a hub-and-spoke network
- use **PrivateLink** when consumers need a service, not full VPC reachability

```mermaid
flowchart LR
    Client[Client in VPC] --> Dns[Private DNS resolution]
    Dns --> Endpoint[Interface Endpoint ENI]
    Endpoint --> Service[AWS service or provider service]
```

### Site-to-Site VPN and Customer Gateway

[AWS Site-to-Site VPN](https://docs.aws.amazon.com/vpn/latest/s2svpn/VPC_VPN.html) provides encrypted connectivity between AWS and external networks over the internet. It is commonly used for branch or datacenter connectivity when dedicated private circuits are not required.

- Virtual Private Gateway (VGW) or Transit Gateway attachment
- Customer Gateway
- BGP or static routing

#### Customer Gateway

A [Customer Gateway](https://docs.aws.amazon.com/vpn/latest/s2svpn/your-cgw.html) represents the on-premises VPN device or external gateway configuration on the customer side. AWS uses it together with the VPN connection definition to establish tunnels.

#### Virtual Private Gateway (VGW)

A [Virtual Private Gateway](https://docs.aws.amazon.com/vpn/latest/s2svpn/VPC_VPN.html) is the AWS-side VPN concentrator attached to a VPC. It is used in traditional VPC-based hybrid connectivity designs.

#### BGP and static routing

[BGP and static routing](https://docs.aws.amazon.com/vpn/latest/s2svpn/vpn-static-dynamic.html) can both be used for VPN connections. BGP is generally preferred for resilience and easier route management.

### AWS Direct Connect

[AWS Direct Connect](https://docs.aws.amazon.com/directconnect/) provides private dedicated connectivity from on-premises environments to AWS. It is used when organizations need more predictable latency, bandwidth, or hybrid connectivity than internet-based VPN can provide.

- private dedicated connectivity
- private virtual interface
- public virtual interface
- transit virtual interface

#### Direct Connect Gateway

A [Direct Connect Gateway](https://docs.aws.amazon.com/directconnect/latest/UserGuide/direct-connect-gateways-intro.html) allows Direct Connect connectivity to reach multiple VPCs or Transit Gateways. It simplifies large hybrid topologies that span regions or accounts.

```mermaid
flowchart LR
    OnPrem[On-prem network] -->|Direct Connect| Dx[DX Gateway]
    Dx --> Tgw[Transit Gateway]
    Dx --> Vpc[VPC]
```

### Transit Gateway

[AWS Transit Gateway](https://docs.aws.amazon.com/vpc/latest/tgw/what-is-transit-gateway.html) is a managed transit hub for connecting VPCs, VPNs, and Direct Connect attachments. It reduces the complexity of many-to-many peering relationships and centralizes routing.

- hub-and-spoke connectivity
- VPC attachments
- VPN attachments
- Direct Connect integration
- route tables

#### Transit Gateway route tables

[Transit Gateway route tables](https://docs.aws.amazon.com/vpc/latest/tgw/tgw-route-tables.html) control how attached networks communicate with each other. They are central to segmentation and traffic flow in larger AWS environments.

```mermaid
flowchart LR
    VpcA[VPC A] --> Tgw[Transit Gateway]
    VpcB[VPC B] --> Tgw
    VpcC[VPC C] --> Tgw
    Vpn[VPN attachment] --> Tgw
```

### DNS in AWS

[Amazon Route 53](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/Welcome.html) is critical in AWS networking because connectivity depends not only on routes and IPs, but also on correct name resolution. This becomes especially important when private endpoints and hybrid DNS are introduced.

- Route 53 public hosted zones
- Route 53 private hosted zones
- Route 53 Resolver
- Resolver inbound and outbound endpoints

#### Route 53 public hosted zones

[Route 53 public hosted zones](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/AboutHZWorkingWith.html) manage internet-facing DNS records. They are used when AWS hosts authoritative DNS for public domains.

#### Route 53 private hosted zones

[Route 53 private hosted zones](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/hosted-zones-private.html) provide internal name resolution for resources inside one or more VPCs. They are commonly used for internal service discovery and private endpoint naming.

#### Route 53 Resolver

[Route 53 Resolver](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/resolver-overview-DSN-queries-to-vpc.html) handles DNS resolution inside VPCs and supports hybrid forwarding scenarios. Resolver endpoints are used when DNS queries must move between AWS and on-premises environments.

### Practical DNS boundary

Keep these DNS roles separate:

- **public hosted zone**: internet-facing names
- **private hosted zone**: internal names inside associated VPCs
- **Resolver endpoints**: DNS traffic crossing between AWS and external DNS systems

When connectivity looks correct but the hostname still fails, DNS is often the missing layer rather than routing.

### Network appliances and inspection

AWS supports third-party or custom network appliances running on EC2, often together with [Gateway Load Balancer](https://docs.aws.amazon.com/elasticloadbalancing/latest/gateway/introduction.html). These are commonly used for firewalling, routing, inspection, proxying, or advanced traffic control.

- EC2-based appliances
- Gateway Load Balancer
- appliance mode patterns

#### Gateway Load Balancer

[Gateway Load Balancer](https://docs.aws.amazon.com/elasticloadbalancing/latest/gateway/introduction.html) is designed for transparent insertion of virtual appliances into the traffic path. It is commonly used when scaling inspection appliances across multiple flows and subnets.

### Bastion and administrative access

Administrative access should be controlled separately from application traffic. AWS provides several patterns for secure management access, including [bastion hosts](https://docs.aws.amazon.com/prescriptive-guidance/latest/patterns/access-a-bastion-host-by-using-session-manager-and-amazon-ec2-instance-connect.html) and [Session Manager](https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager.html).

- Bastion host
- AWS Systems Manager Session Manager

#### Bastion host

A [bastion host](https://docs.aws.amazon.com/prescriptive-guidance/latest/patterns/access-a-bastion-host-by-using-session-manager-and-amazon-ec2-instance-connect.html) is a hardened instance used as a controlled entry point for administrative access. It is usually placed in a public subnet and tightly restricted.

#### Session Manager

[Session Manager](https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager.html) provides shell access to instances without requiring inbound SSH from the internet. It is often preferred over bastion hosts because it reduces exposed management surfaces.

## Part 2: Load Balancing and Traffic Distribution

AWS offers several [traffic distribution services](https://docs.aws.amazon.com/elasticloadbalancing/) and DNS-based routing options, and the right choice depends mainly on the protocol layer, scope, and feature set you need. Some services work at Layer 4, some at Layer 7, and some operate globally through DNS.

### Elastic Load Balancing (ELB)

[Elastic Load Balancing](https://docs.aws.amazon.com/elasticloadbalancing/) is the AWS family of managed load balancers. The main variants are Application Load Balancer, Network Load Balancer, and Gateway Load Balancer.

### Practical entry-service choice

Use the services in this part for different reasons:

| Need | Common choice |
|---|---|
| HTTP or HTTPS app routing by host or path | ALB |
| TCP, UDP, TLS pass-through, or static IP style entry | NLB |
| inspection appliance insertion | GWLB |
| global DNS routing and failover | Route 53 routing policies |
| CDN and edge caching in front of web origins | CloudFront |
| global anycast entry for TCP/UDP applications | Global Accelerator |

Practical rule:

- start with **ALB** for normal web apps
- use **NLB** when the protocol is not Layer 7 HTTP/HTTPS or when static IP semantics matter
- add **CloudFront** when edge caching or origin shielding matters
- add **Global Accelerator** when the app needs global anycast entry and faster regional failover

### Application Load Balancer (ALB)

[Application Load Balancer](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/introduction.html) is a Layer 7 load balancer for HTTP and HTTPS traffic. It understands application-level concepts such as host headers, paths, and web routing rules.

- Layer 7
- HTTP/HTTPS
- host-based routing
- path-based routing
- TLS termination
- WAF integration

#### Host-based routing

[Host-based routing](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/listener-rules.html) sends requests to different target groups based on the requested hostname. This is commonly used when multiple applications share one entry point.

#### Path-based routing

[Path-based routing](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/listener-rules.html) sends different URL paths to different target groups. This is commonly used for splitting APIs, web apps, and static content behind one load balancer.

#### TLS termination

[TLS termination](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/create-https-listener.html) offloads certificate handling from backend applications. This simplifies certificate management and centralizes HTTPS handling.

### Network Load Balancer (NLB)

[Network Load Balancer](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/introduction.html) is a Layer 4 load balancer for TCP, UDP, and TLS traffic. It is designed for high performance, static IP use cases, and low-latency transport handling.

- Layer 4
- TCP/UDP/TLS
- static IP support
- PrivateLink provider pattern

#### Static IP support

[Static IP support on NLB](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/introduction.html) can present stable IP addresses per Availability Zone. This is commonly used when clients or integrations depend on fixed addresses.

### Gateway Load Balancer (GWLB)

[Gateway Load Balancer](https://docs.aws.amazon.com/elasticloadbalancing/latest/gateway/introduction.html) is used for inserting and scaling network virtual appliances. It is not a traditional web load balancer, but a service-chaining component for inspection and security flows.

- appliance insertion
- transparent traffic steering
- inspection workloads

### Route 53 routing policies

[Route 53 routing policies](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/routing-policy.html) can distribute traffic globally through DNS responses. They do not proxy traffic, but they influence which endpoint clients connect to.

- basic routing
- weighted routing
- latency-based routing
- failover routing
- geolocation and geoproximity routing
- health checks

#### Health checks

[Route 53 health checks](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/dns-failover.html) help determine whether endpoints should continue receiving traffic. They are commonly used in failover and multi-region designs.

### Amazon CloudFront

[Amazon CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html) is AWS’s global content delivery network. It accelerates content delivery and can also act as a secure edge entry point for web applications.

- content caching and acceleration
- edge delivery
- TLS offload
- WAF integration

#### Edge caching

[Edge caching](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html) improves performance by serving content closer to users. It also reduces load on origin systems for cacheable responses.

#### Origin protection

[Origin protection with CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-restricting-access-to-origin.html) can help protect origins by reducing direct exposure and centralizing edge controls. It is often combined with WAF and origin access restrictions.

### AWS Global Accelerator

[AWS Global Accelerator](https://docs.aws.amazon.com/global-accelerator/latest/dg/what-is-global-accelerator.html) provides global anycast entry points that route traffic over the AWS backbone to healthy regional endpoints. It is commonly used when applications need fast failover and improved global path selection without relying only on DNS.

- anycast IPs
- global entry point
- health-based routing
- TCP/UDP acceleration

```mermaid
flowchart LR
    Users[Users] --> Ga[Global Accelerator]
    Ga --> AlbA[Region A ALB]
    Ga --> AlbB[Region B ALB]
```

## Part 3: Network Security

[Security in Amazon VPC](https://docs.aws.amazon.com/vpc/latest/userguide/infrastructure-security.html) is layered. Some controls work at subnet or instance level, while others provide centralized inspection, filtering, and monitoring across larger environments.

### Security Groups

[Security Groups](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-security-groups.html) are stateful virtual firewalls attached to ENIs and instances. They are one of the most common controls for restricting traffic at the workload level.

- stateful rules
- attached to ENIs/instances
- allow rules only
- inbound and outbound rules

#### Stateful behavior

Because [Security Groups are stateful](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-security-groups.html), return traffic is automatically allowed for established flows. This simplifies rule design compared to stateless filtering models.

### Network ACLs (NACLs)

[Network ACLs](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-network-acls.html) are stateless subnet-level filtering controls. They are evaluated in rule order and can explicitly allow or deny traffic.

- subnet-level
- stateless
- ordered rules
- allow and deny

#### Subnet-level filtering

[Network ACLs](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-network-acls.html) apply to all traffic entering or leaving a subnet. They are commonly used when broad subnet boundary controls are needed in addition to Security Groups.

### Security boundary in one view

These controls operate at different layers:

| Control | Main layer |
|---|---|
| security group | workload / ENI boundary |
| NACL | subnet boundary |
| AWS Network Firewall | centralized network inspection boundary |
| AWS WAF | Layer 7 HTTP/HTTPS boundary |
| Shield | DDoS protection boundary |

Practical rule:

- start with **security groups** for workload access control
- use **NACLs** when subnet-wide deny rules are needed
- use **Network Firewall** for centralized inspection and egress control
- use **WAF** for HTTP/HTTPS application protection

### AWS Network Firewall

[AWS Network Firewall](https://docs.aws.amazon.com/network-firewall/latest/developerguide/what-is-aws-network-firewall.html) is a managed network security service for centralized inspection and filtering. It is commonly used in hub-and-spoke or centralized egress architectures.

- stateful inspection
- stateless rules
- domain filtering
- Suricata-compatible rule model
- centralized deployment patterns

#### Stateless and stateful rule groups

[Stateless and stateful rule groups](https://docs.aws.amazon.com/network-firewall/latest/developerguide/firewall-rules-engines.html) are both supported by AWS Network Firewall. Different inspection strategies are therefore possible depending on performance and security requirements.

#### Domain filtering

[Domain filtering](https://docs.aws.amazon.com/network-firewall/latest/developerguide/stateful-rule-groups-domain-names.html) can restrict outbound access to selected destinations. This is commonly used when egress should be limited by destination names rather than only IP ranges.

### AWS WAF

[AWS WAF](https://docs.aws.amazon.com/waf/latest/developerguide/waf-chapter.html) protects web applications against common Layer 7 attacks. It is typically associated with CloudFront, ALB, or other supported services.

- web ACLs
- managed rules
- rate limiting
- Layer 7 protection

### Shield

[AWS Shield](https://docs.aws.amazon.com/waf/latest/developerguide/ddos-overview.html) provides protection against distributed denial-of-service attacks. Shield Standard is included automatically for many AWS services, while Shield Advanced adds more capabilities and operational support.

### VPC Flow Logs

[VPC Flow Logs](https://docs.aws.amazon.com/vpc/latest/userguide/flow-logs.html) record metadata about IP traffic flowing through network interfaces, subnets, or VPCs. They are commonly used for troubleshooting, auditing, and traffic analysis.

- VPC, subnet, or ENI scope
- accepted and rejected traffic metadata
- CloudWatch Logs or S3 destinations

### Reachability Analyzer and monitoring

Visibility and diagnostics are essential because network issues are often about understanding the actual path as much as the intended design. AWS provides several tools such as [Reachability Analyzer](https://docs.aws.amazon.com/vpc/latest/reachability/what-is-reachability-analyzer.html), [Network Access Analyzer](https://docs.aws.amazon.com/vpc/latest/network-access-analyzer/what-is-network-access-analyzer.html), and [Traffic Mirroring](https://docs.aws.amazon.com/vpc/latest/mirroring/what-is-traffic-mirroring.html) to validate connectivity and inspect traffic behavior.

- Reachability Analyzer
- Network Access Analyzer
- CloudWatch metrics
- VPC Flow Logs
- Traffic Mirroring

#### Reachability Analyzer

[Reachability Analyzer](https://docs.aws.amazon.com/vpc/latest/reachability/what-is-reachability-analyzer.html) evaluates whether a network path should be reachable based on current configuration. It is commonly used for validating routes, gateways, ACLs, and security groups.

#### Network Access Analyzer

[Network Access Analyzer](https://docs.aws.amazon.com/vpc/latest/network-access-analyzer/what-is-network-access-analyzer.html) helps identify unintended network exposure based on defined policies. It is commonly used for continuous validation of security posture.

#### Traffic Mirroring

[Traffic Mirroring](https://docs.aws.amazon.com/vpc/latest/mirroring/what-is-traffic-mirroring.html) copies network traffic from ENIs to monitoring or inspection tools. It is used for deep packet inspection, forensics, and advanced troubleshooting.

### Common troubleshooting path

When a network path fails, a practical sequence is:

1. resolve the hostname and confirm the expected IP
2. check source subnet and route table
3. check destination subnet and return path
4. check security groups
5. check NACLs
6. check whether the service expects a VPC endpoint, peering path, TGW path, or internet path
7. check Flow Logs, Reachability Analyzer, and service-specific health status

## Appendix: AWS Networking Cheat Sheet

This appendix keeps the notes in a compact revision format for [AWS networking](https://docs.aws.amazon.com/vpc/). It works well as a quick recap after reading the longer explanations above.

### Core networking
- **[VPC](https://docs.aws.amazon.com/vpc/)**
  - Private network in AWS
  - Contains subnets
  - Supports peering
- **Subnet**
  - Segment of VPC address space
  - Can be public or private
- **[Elastic IP](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/elastic-ip-addresses-eip.html)**
  - Static public IPv4 address for supported resources

### Routing
- **[Route Table](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Route_Tables.html)**
  - Associated with subnets
  - Includes local and custom routes
- **[NAT Gateway](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html)**
  - Managed outbound internet access for private subnets
- **[Transit Gateway](https://docs.aws.amazon.com/vpc/latest/tgw/what-is-transit-gateway.html)**
  - Managed transit hub for VPCs and hybrid connectivity

### Connectivity
- **[VPC Peering](https://docs.aws.amazon.com/vpc/latest/peering/what-is-vpc-peering.html)**
  - Private AWS backbone connection between VPCs
- **[Site-to-Site VPN](https://docs.aws.amazon.com/vpn/latest/s2svpn/VPC_VPN.html)**
  - Encrypted connectivity over the internet
- **[Customer Gateway](https://docs.aws.amazon.com/vpn/latest/s2svpn/your-cgw.html)**
  - Represents the external VPN device or gateway
- **[Virtual Private Gateway](https://docs.aws.amazon.com/vpn/latest/s2svpn/VPC_VPN.html)**
  - AWS-side VPN gateway for a VPC
- **[Direct Connect](https://docs.aws.amazon.com/directconnect/)**
  - Private dedicated connectivity to AWS
- **[Direct Connect Gateway](https://docs.aws.amazon.com/directconnect/latest/UserGuide/direct-connect-gateways-intro.html)**
  - Extends Direct Connect across multiple VPCs or TGWs

### Private access to services
- **[Gateway Endpoint](https://docs.aws.amazon.com/vpc/latest/privatelink/gateway-endpoints.html)**
  - Private access to S3 or DynamoDB from a VPC
- **[Interface Endpoint](https://docs.aws.amazon.com/vpc/latest/privatelink/create-interface-endpoint.html)**
  - Private IP-based access to supported services
- **[PrivateLink](https://docs.aws.amazon.com/vpc/latest/privatelink/what-is-privatelink.html)**
  - Private connectivity framework for supported services
- **[Endpoint Service](https://docs.aws.amazon.com/vpc/latest/privatelink/privatelink-share-your-services.html)**
  - Publish your own service privately through PrivateLink

### DNS
- **[Route 53 Public Hosted Zones](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/AboutHZWorkingWith.html)**
  - Public DNS hosting
- **[Route 53 Private Hosted Zones](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/hosted-zones-private.html)**
  - Private DNS for VPCs
- **[Route 53 Resolver](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/resolver-overview-DSN-queries-to-vpc.html)**
  - Hybrid DNS resolution and forwarding

### Load balancing / traffic distribution
- **[ALB](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/introduction.html)**
  - Layer 7 load balancing for HTTP/HTTPS
- **[NLB](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/introduction.html)**
  - Layer 4 load balancing for TCP/UDP/TLS
- **[GWLB](https://docs.aws.amazon.com/elasticloadbalancing/latest/gateway/introduction.html)**
  - Appliance insertion and traffic inspection
- **[Route 53](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/Welcome.html)**
  - DNS-based global endpoint selection
- **[CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html)**
  - Content caching and edge delivery
- **[Global Accelerator](https://docs.aws.amazon.com/global-accelerator/latest/dg/what-is-global-accelerator.html)**
  - Anycast global entry point over AWS backbone

### Security
- **[Security Group](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-security-groups.html)**
  - Stateful workload-level filtering
- **[NACL](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-network-acls.html)**
  - Stateless subnet-level filtering
- **[AWS Network Firewall](https://docs.aws.amazon.com/network-firewall/latest/developerguide/what-is-aws-network-firewall.html)**
  - Managed centralized network inspection
- **[AWS WAF](https://docs.aws.amazon.com/waf/latest/developerguide/waf-chapter.html)**
  - Layer 7 web protection
- **[Shield](https://docs.aws.amazon.com/waf/latest/developerguide/ddos-overview.html)**
  - DDoS protection

### Monitoring
- **[VPC Flow Logs](https://docs.aws.amazon.com/vpc/latest/userguide/flow-logs.html)**
  - Traffic metadata logging
- **[Reachability Analyzer](https://docs.aws.amazon.com/vpc/latest/reachability/what-is-reachability-analyzer.html)**
  - Path validation
- **[Network Access Analyzer](https://docs.aws.amazon.com/vpc/latest/network-access-analyzer/what-is-network-access-analyzer.html)**
  - Exposure analysis
- **[Traffic Mirroring](https://docs.aws.amazon.com/vpc/latest/mirroring/what-is-traffic-mirroring.html)**
  - Packet copy for inspection

## Appendix: Minimal AWS CLI example

This [AWS CLI](https://docs.aws.amazon.com/cli/latest/userguide/cli-chap-welcome.html) example creates:

- one VPC
- two public subnets in different Availability Zones
- one private subnet
- one Internet Gateway
- one route table for the public subnets
- one security group
- one public Application Load Balancer across the two public subnets
- one Linux EC2 instance in the private subnet

This is only a minimal sample. In real environments, you would usually also add a NAT Gateway for private subnet outbound access, separate route tables, tighter security rules, and more careful subnet design.

### Variables

```bash
REGION=eu-west-1
VPC_CIDR=10.20.0.0/16
PUBLIC_SUBNET_A_CIDR=10.20.1.0/24
PUBLIC_SUBNET_B_CIDR=10.20.3.0/24
PRIVATE_SUBNET_CIDR=10.20.2.0/24
VPC_NAME=vpc-demo
PUBLIC_SUBNET_A_NAME=subnet-public-a-demo
PUBLIC_SUBNET_B_NAME=subnet-public-b-demo
PRIVATE_SUBNET_NAME=subnet-private-demo
IGW_NAME=igw-demo
RT_NAME=rt-public-demo
SG_NAME=sg-demo
ALB_NAME=alb-demo
INSTANCE_NAME=ec2-private-demo
AMI_ID=ami-xxxxxxxxxxxxxxxxx
INSTANCE_TYPE=t3.micro
KEY_NAME=my-keypair
```

Replace `AMI_ID` and `KEY_NAME` with values valid for your account and region.

Select two Availability Zones dynamically instead of assuming fixed zone letters:

```bash
read AZ_A AZ_B <<< "$(aws ec2 describe-availability-zones \
  --region $REGION \
  --query 'AvailabilityZones[0:2].[ZoneName]' \
  --output text)"
```

### Create the VPC

```bash
VPC_ID=$(aws ec2 create-vpc \
  --region $REGION \
  --cidr-block $VPC_CIDR \
  --tag-specifications "ResourceType=vpc,Tags=[{Key=Name,Value=$VPC_NAME}]" \
  --query 'Vpc.VpcId' \
  --output text)
```

Enable DNS support and hostnames:

```bash
aws ec2 modify-vpc-attribute --region $REGION --vpc-id $VPC_ID --enable-dns-support
aws ec2 modify-vpc-attribute --region $REGION --vpc-id $VPC_ID --enable-dns-hostnames
```

### Create two public subnets and one private subnet

```bash
PUBLIC_SUBNET_A_ID=$(aws ec2 create-subnet \
  --region $REGION \
  --vpc-id $VPC_ID \
  --availability-zone $AZ_A \
  --cidr-block $PUBLIC_SUBNET_A_CIDR \
  --tag-specifications "ResourceType=subnet,Tags=[{Key=Name,Value=$PUBLIC_SUBNET_A_NAME}]" \
  --query 'Subnet.SubnetId' \
  --output text)

PUBLIC_SUBNET_B_ID=$(aws ec2 create-subnet \
  --region $REGION \
  --vpc-id $VPC_ID \
  --availability-zone $AZ_B \
  --cidr-block $PUBLIC_SUBNET_B_CIDR \
  --tag-specifications "ResourceType=subnet,Tags=[{Key=Name,Value=$PUBLIC_SUBNET_B_NAME}]" \
  --query 'Subnet.SubnetId' \
  --output text)

PRIVATE_SUBNET_ID=$(aws ec2 create-subnet \
  --region $REGION \
  --vpc-id $VPC_ID \
  --availability-zone $AZ_A \
  --cidr-block $PRIVATE_SUBNET_CIDR \
  --tag-specifications "ResourceType=subnet,Tags=[{Key=Name,Value=$PRIVATE_SUBNET_NAME}]" \
  --query 'Subnet.SubnetId' \
  --output text)
```

Enable automatic public IP assignment only on the public subnets:

```bash
aws ec2 modify-subnet-attribute \
  --region $REGION \
  --subnet-id $PUBLIC_SUBNET_A_ID \
  --map-public-ip-on-launch

aws ec2 modify-subnet-attribute \
  --region $REGION \
  --subnet-id $PUBLIC_SUBNET_B_ID \
  --map-public-ip-on-launch
```

### Create and attach an Internet Gateway

```bash
IGW_ID=$(aws ec2 create-internet-gateway \
  --region $REGION \
  --tag-specifications "ResourceType=internet-gateway,Tags=[{Key=Name,Value=$IGW_NAME}]" \
  --query 'InternetGateway.InternetGatewayId' \
  --output text)

aws ec2 attach-internet-gateway \
  --region $REGION \
  --internet-gateway-id $IGW_ID \
  --vpc-id $VPC_ID
```

### Create a public route table and associate it with the public subnets

```bash
RT_ID=$(aws ec2 create-route-table \
  --region $REGION \
  --vpc-id $VPC_ID \
  --tag-specifications "ResourceType=route-table,Tags=[{Key=Name,Value=$RT_NAME}]" \
  --query 'RouteTable.RouteTableId' \
  --output text)

aws ec2 create-route \
  --region $REGION \
  --route-table-id $RT_ID \
  --destination-cidr-block 0.0.0.0/0 \
  --gateway-id $IGW_ID

aws ec2 associate-route-table \
  --region $REGION \
  --route-table-id $RT_ID \
  --subnet-id $PUBLIC_SUBNET_A_ID

aws ec2 associate-route-table \
  --region $REGION \
  --route-table-id $RT_ID \
  --subnet-id $PUBLIC_SUBNET_B_ID
```

### Create a security group

This minimal example allows HTTP and SSH inbound. In real environments, restrict this much more carefully.

```bash
SG_ID=$(aws ec2 create-security-group \
  --region $REGION \
  --group-name $SG_NAME \
  --description "demo security group" \
  --vpc-id $VPC_ID \
  --query 'GroupId' \
  --output text)

aws ec2 authorize-security-group-ingress \
  --region $REGION \
  --group-id $SG_ID \
  --ip-permissions '[
    {"IpProtocol":"tcp","FromPort":80,"ToPort":80,"IpRanges":[{"CidrIp":"0.0.0.0/0"}]},
    {"IpProtocol":"tcp","FromPort":22,"ToPort":22,"IpRanges":[{"CidrIp":"0.0.0.0/0"}]}
  ]'
```

### Create a public Application Load Balancer

An ALB must be placed in public subnets, and a standard internet-facing ALB normally uses at least two public subnets in different Availability Zones.

```bash
aws elbv2 create-load-balancer \
  --region $REGION \
  --name $ALB_NAME \
  --subnets $PUBLIC_SUBNET_A_ID $PUBLIC_SUBNET_B_ID \
  --security-groups $SG_ID \
  --scheme internet-facing \
  --type application
```

### Launch a Linux EC2 instance in the private subnet

```bash
aws ec2 run-instances \
  --region $REGION \
  --image-id $AMI_ID \
  --instance-type $INSTANCE_TYPE \
  --key-name $KEY_NAME \
  --subnet-id $PRIVATE_SUBNET_ID \
  --security-group-ids $SG_ID \
  --tag-specifications "ResourceType=instance,Tags=[{Key=Name,Value=$INSTANCE_NAME}]"
```

This instance is in the private subnet, so it does not automatically become internet-reachable just because the VPC has an Internet Gateway.

### Show created resources

Show VPCs:

```bash
aws ec2 describe-vpcs \
  --region $REGION \
  --vpc-ids $VPC_ID \
  --output table
```

Show subnets:

```bash
aws ec2 describe-subnets \
  --region $REGION \
  --subnet-ids $PUBLIC_SUBNET_A_ID $PUBLIC_SUBNET_B_ID $PRIVATE_SUBNET_ID \
  --output table
```

Show route tables:

```bash
aws ec2 describe-route-tables \
  --region $REGION \
  --route-table-ids $RT_ID \
  --output table
```

Show load balancers:

```bash
aws elbv2 describe-load-balancers \
  --region $REGION \
  --names $ALB_NAME \
  --output table
```

Show instances:

```bash
aws ec2 describe-instances \
  --region $REGION \
  --filters "Name=tag:Name,Values=$INSTANCE_NAME" \
  --output table
```

### Notes

- public subnet usually means route to an Internet Gateway, not that every resource is automatically public
- private subnet usually needs NAT Gateway if instances need outbound internet access
- ALB is Layer 7 and commonly used for HTTP or HTTPS applications
- NLB is Layer 4 and simpler for TCP or UDP workloads
- a public subnet plus public IP is different from a private subnet plus NAT path

## Appendix: Two-column service table

This table condenses the [AWS networking](https://docs.aws.amazon.com/vpc/) topics covered above into a two-column reference view.

| Service | What it does / when to use it |
|---|---|
| **[VPC](https://docs.aws.amazon.com/vpc/)** | Core private network in AWS; use for isolating and organizing IP space |
| **[Subnet](https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html)** | Divide a VPC into smaller segments; apply routing and security per segment |
| **[VPC Peering](https://docs.aws.amazon.com/vpc/latest/peering/what-is-vpc-peering.html)** | Connect VPCs privately over AWS backbone; use for low-latency VPC-to-VPC connectivity |
| **[Internet Gateway](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Internet_Gateway.html)** | Enables internet connectivity for public subnets |
| **[Egress-only Internet Gateway](https://docs.aws.amazon.com/vpc/latest/userguide/egress-only-internet-gateway.html)** | Provides outbound-only IPv6 internet access |
| **[Elastic IP](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/elastic-ip-addresses-eip.html)** | Gives a stable public IPv4 address to supported resources |
| **[Route Table](https://docs.aws.amazon.com/vpc/latest/userguide/VPC_Route_Tables.html)** | Controls subnet routing; use when local routing is not enough |
| **[NAT Gateway](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html)** | Scalable outbound internet access for private subnets |
| **[Gateway Endpoint](https://docs.aws.amazon.com/vpc/latest/privatelink/gateway-endpoints.html)** | Private access to S3 or DynamoDB without internet traversal |
| **[Interface Endpoint](https://docs.aws.amazon.com/vpc/latest/privatelink/create-interface-endpoint.html)** | Gives private IP-based access to supported AWS or partner services |
| **[PrivateLink](https://docs.aws.amazon.com/vpc/latest/privatelink/what-is-privatelink.html)** | Private connectivity framework for supported services |
| **[Endpoint Service](https://docs.aws.amazon.com/vpc/latest/privatelink/privatelink-share-your-services.html)** | Publish your own service privately to consumers |
| **[Site-to-Site VPN](https://docs.aws.amazon.com/vpn/latest/s2svpn/VPC_VPN.html)** | Encrypted connectivity over the internet between AWS and external networks |
| **[Customer Gateway](https://docs.aws.amazon.com/vpn/latest/s2svpn/your-cgw.html)** | Defines the external VPN device or gateway |
| **[Virtual Private Gateway](https://docs.aws.amazon.com/vpn/latest/s2svpn/VPC_VPN.html)** | AWS-side VPN gateway attached to a VPC |
| **[Direct Connect](https://docs.aws.amazon.com/directconnect/)** | Private dedicated connectivity to AWS |
| **[Direct Connect Gateway](https://docs.aws.amazon.com/directconnect/latest/UserGuide/direct-connect-gateways-intro.html)** | Extends Direct Connect across multiple VPCs or transit domains |
| **[Transit Gateway](https://docs.aws.amazon.com/vpc/latest/tgw/what-is-transit-gateway.html)** | Managed large-scale hub-and-spoke transit networking |
| **[Route 53 Public Hosted Zones](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/AboutHZWorkingWith.html)** | Host public DNS domains |
| **[Route 53 Private Hosted Zones](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/hosted-zones-private.html)** | Private DNS for resources in VPCs |
| **[Route 53 Resolver](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/resolver-overview-DSN-queries-to-vpc.html)** | Hybrid DNS forwarding and resolution |
| **[Gateway Load Balancer](https://docs.aws.amazon.com/elasticloadbalancing/latest/gateway/introduction.html)** | Insert and scale network appliances transparently |
| **[Bastion Host](https://docs.aws.amazon.com/prescriptive-guidance/latest/patterns/access-a-bastion-host-by-using-session-manager-and-amazon-ec2-instance-connect.html)** | Controlled administrative entry point for instances |
| **[Session Manager](https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager.html)** | Administrative access without inbound SSH exposure |
| **[Application Load Balancer](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/introduction.html)** | Layer 7 load balancing for web apps; use for host/path routing and TLS termination |
| **[Network Load Balancer](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/introduction.html)** | Layer 4 load balancing for TCP/UDP/TLS workloads |
| **[Route 53 Routing Policies](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/routing-policy.html)** | DNS-based global endpoint selection and failover |
| **[CloudFront](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html)** | Cache content at edge; use for static and dynamic web acceleration |
| **[Global Accelerator](https://docs.aws.amazon.com/global-accelerator/latest/dg/what-is-global-accelerator.html)** | Global anycast entry point for TCP/UDP applications |
| **[Security Group](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-security-groups.html)** | Stateful workload-level traffic filtering with allow rules |
| **[Network ACL](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-network-acls.html)** | Stateless subnet boundary filtering with ordered allow/deny rules |
| **[AWS Network Firewall](https://docs.aws.amazon.com/network-firewall/latest/developerguide/what-is-aws-network-firewall.html)** | Managed centralized firewall and inspection service |
| **[AWS WAF](https://docs.aws.amazon.com/waf/latest/developerguide/waf-chapter.html)** | Web application firewall for Layer 7 protection |
| **[Shield](https://docs.aws.amazon.com/waf/latest/developerguide/ddos-overview.html)** | DDoS protection for AWS workloads |
| **[VPC Flow Logs](https://docs.aws.amazon.com/vpc/latest/userguide/flow-logs.html)** | Record traffic metadata for analysis and troubleshooting |
| **[Reachability Analyzer](https://docs.aws.amazon.com/vpc/latest/reachability/what-is-reachability-analyzer.html)** | Validate whether a network path should be reachable |
| **[Network Access Analyzer](https://docs.aws.amazon.com/vpc/latest/network-access-analyzer/what-is-network-access-analyzer.html)** | Detect unintended network exposure |
| **[Traffic Mirroring](https://docs.aws.amazon.com/vpc/latest/mirroring/what-is-traffic-mirroring.html)** | Copy packets to monitoring or inspection tools |

