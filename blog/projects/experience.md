# Experience profile

Summary of *my* experience across cloud platforms, platform engineering, software architecture, technical leadership, and hands-on implementation. Focus is on technical scope, architectural themes, delivery responsibility, and selected representative work, while omitting customer, employer, and product-identifying details.

## Core technology profile

| Area | Focus |
| --- | --- |
| *Cloud and platform* | [Azure](https://azure.microsoft.com/), [AWS](https://aws.amazon.com/), [Kubernetes](https://kubernetes.io/), [Terraform](https://developer.hashicorp.com/terraform), [Azure DevOps](https://azure.microsoft.com/en-us/products/devops), container platforms, managed cloud services |
| *Frontend / Backend and architecture* | [.NET](https://dotnet.microsoft.com/), [JavaScript](https://developer.mozilla.org/en-US/docs/Web/JavaScript), [Python](https://www.python.org/), distributed systems, microservices, APIs, messaging, integration patterns |
| *Data* | [SQL Server](https://www.microsoft.com/en-us/sql-server), [PostgreSQL](https://www.postgresql.org/), [MongoDB](https://www.mongodb.com/), [DuckDB](https://duckdb.org/), [Oracle](https://www.oracle.com/database/), transactional and analytical workloads |
| *AI and knowledge systems* | [OpenAI](https://openai.com/), [Microsoft Agent Framework](https://learn.microsoft.com/en-us/agent-framework/), [Microsoft.Extensions.AI](https://learn.microsoft.com/en-us/dotnet/ai/microsoft-extensions-ai), [Semantic Kernel](https://learn.microsoft.com/en-us/semantic-kernel/overview/), retrieval-augmented generation, tools and agents |
| *Leadership and delivery* | Architecture, technical leadership, delivery planning, process improvement, SOPs, regulated environments |

## Role scope

- Architecture definition and modernization planning
- Technical leadership for engineering and delivery teams
- Platform and cloud operating model decisions
- CI/CD, infrastructure, deployment, and release standards
- Cross-team coordination from design through production rollout
- Combination of hands-on implementation and leadership responsibility

## Selected architecture themes

- Microservices and service decomposition
- Event-driven integration and asynchronous messaging
- Containerized runtime platforms and Kubernetes-based operations
- Infrastructure as code and GitOps-oriented delivery
- AI integration in business applications with retrieval-based patterns
- Data platform design for operational and analytical workloads

Architecture themes grouped by platform, integration, data, and AI-related concerns:

![Architecture themes across services, platforms, AI, and data](./images/themes.png)

## Technical foundation

- Background in distributed systems, software architecture, embedded software, and data-intensive applications
- Experience across .NET, JavaScript, Python, R, C / C++, Java and SQL-based systems
- Academic foundation in software architecture and distributed computing
- Work spanning product development, platform engineering, and process definition

## Certifications and publications

- Doctoral background in computer science and software architecture
- Technical publications and books in software development and architecture
- Certified IT Project Manager and Professional Scrum Master

## Representative work

The following use cases were selected to reflect my recurring responsibilities across architecture, delivery, platform engineering, and hands-on implementation.

### 1. Cloud platform modernization and SaaS delivery

Architecture and delivery work for cloud-first SaaS platforms in regulated environments.

- Evolved cloud-first SaaS platforms in regulated environments.
- Shifted delivery from tightly coupled application structures toward service-oriented and microservice-based architectures.
- Defined target architecture, delivery approach, and implementation standards across application, data, and operations layers.
- Combined hands-on engineering with technical leadership across planning, prioritization, architecture decisions, and delivery execution.

**Technology focus**

- [Microsoft Azure](https://azure.microsoft.com/) for application hosting, integration, and platform services.
- [.NET](https://dotnet.microsoft.com/) for backend services and distributed application components.
- [Azure Functions](https://learn.microsoft.com/en-us/azure/azure-functions/), messaging, and API-based integration patterns for asynchronous workflows.
- Container-based deployment models for service isolation and operational consistency.

**Delivery outcomes**

- Improved scalability, release consistency, and service-level separation for multi-team delivery.
- Reduced friction between product change, infrastructure change, and operational rollout.
- Established a clearer path for incremental modernization instead of large replacement programs.

From one VM with Windows Services, single-node [MongoDB](https://www.mongodb.com/) and [RabbitMQ](https://www.rabbitmq.com/) without replication, to Azure native [App Service](https://learn.microsoft.com/en-us/azure/app-service/overview), [Azure Functions](https://learn.microsoft.com/en-us/azure/azure-functions/), [Azure Service Bus](https://learn.microsoft.com/en-us/azure/service-bus-messaging/service-bus-messaging-overview), and [MongoDB Atlas](https://www.mongodb.com/products/platform/atlas-database) on Azure:  

![Transition from VM-based SaaS hosting to Azure managed services](./images/saas.jpg)

---

### 2. Kubernetes, containers, and platform operations

Container platform work focused on runtime consistency, deployment standardization, and operational control.

- Designed and supported containerized workloads for cloud-native application delivery.
- Applied Kubernetes-based runtime models for service deployment, scaling, and operational standardization.
- Used platform patterns across managed container services and Kubernetes environments in multiple clouds.
- Structured deployment models to support repeatable releases, environment consistency, and controlled change.

**Technology focus**

- [Kubernetes](https://kubernetes.io/) and managed Kubernetes services.
- [Docker](https://www.docker.com/)-based packaging and container image workflows.
- [Helm](https://helm.sh/) and [Kustomize](https://kustomize.io/) for deployment templating and environment overlays.
- GitOps-oriented deployment patterns with [Argo CD](https://argo-cd.readthedocs.io/).
- [Azure Container Apps](https://learn.microsoft.com/en-us/azure/container-apps/overview) and [Azure Container Registry](https://learn.microsoft.com/en-us/azure/container-registry/container-registry-intro) for managed container delivery scenarios.

**Delivery outcomes**

- Standardized deployment and runtime practices across services and environments.
- Improved traceability of infrastructure and deployment changes.
- Supported more predictable operations for distributed systems with growing service counts.

From [Azure DevOps](https://azure.microsoft.com/en-us/products/devops) via [Terraform](https://developer.hashicorp.com/terraform) and [Kustomize](https://kustomize.io/) for [Kubernetes](https://kubernetes.io/) manifests, deploying to [Amazon EKS](https://aws.amazon.com/eks/):

![Deployment flow from Azure DevOps and Terraform to Amazon EKS](../cloud/images/aws-eks.jpg)

---

### 3. AI-assisted and knowledge-based application features

AI integration work focused on connecting language models, domain knowledge, and application workflows.

- Implemented AI-supported application capabilities in business software contexts.
- Applied retrieval-augmented and tool-assisted patterns to connect language models with domain data and application workflows.
- Evaluated and integrated AI components as part of broader platform architecture rather than isolated prototypes.
- Focused on practical integration into existing systems, delivery processes, and operational constraints.

**Technology focus**

- [OpenAI](https://openai.com/)-based integrations.
- [Microsoft Agent Framework](https://learn.microsoft.com/en-us/agent-framework/) / [Microsoft.Extensions.AI](https://learn.microsoft.com/en-us/dotnet/ai/microsoft-extensions-ai) / [Semantic Kernel](https://learn.microsoft.com/en-us/semantic-kernel/overview/) and agent / tool orchestration patterns.
- Retrieval-augmented generation approaches for domain-specific knowledge access.

**Delivery outcomes**

- Added AI-supported workflows to existing software platforms.
- Improved access to structured and semi-structured knowledge within application processes.
- Established implementation patterns that could be extended without redesigning the surrounding platform.

From domain knowledge sources through retrieval and orchestration to AI-supported application responses:

![Retrieval-augmented AI application flow with knowledge sources and model interaction](./images/ai.png)

---

### 4. Technical leadership and engineering organization

Technical leadership work spanning architecture, delivery coordination, and direct engineering contribution.

- Led engineering teams with responsibility across architecture, planning, prioritization, and delivery.
- Operated at the intersection of product direction, technical implementation, and operational execution.
- Supported teams through modernization programs, architectural change, and process improvement.
- Combined leadership responsibilities with direct contribution in design and implementation.

**Leadership focus**

- Technical direction for cloud and distributed systems.
- Delivery planning and prioritization.
- Engineering process definition and continuous improvement.
- Cross-team coordination for architecture and platform change.
- Agile team support, including Scrum-based ways of working.

**Delivery outcomes**

- Improved alignment between architecture decisions and delivery execution.
- Increased delivery predictability through clearer technical and process structures.
- Supported teams in adopting modern cloud, platform, and engineering practices.

From planning and implementation through testing, release, and operations feedback loops:

![Software delivery lifecycle across planning, implementation, testing, and operations](./images/sdlc.png)
