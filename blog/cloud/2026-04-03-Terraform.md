<!-- tags: cloud, terraform, aws, iac -->
# Terraform on AWS

[Terraform](https://developer.hashicorp.com/terraform/docs) structure, [AWS provider](https://registry.terraform.io/providers/hashicorp/aws/latest/docs) usage, modules, and state boundaries.

## Quick mental model

| Concept | Meaning | Practical rule |
|---|---|---|
| root module | directory where `terraform plan` and `terraform apply` run | this is the main apply boundary |
| reusable module | called unit of Terraform code below a root module | use it to package one clear infrastructure concern |
| provider | plugin that talks to an external API such as AWS | configure credentials and region at the root, then pass aliases explicitly when needed |
| backend | where Terraform stores state | backend choice affects collaboration, locking, and recovery |
| state | Terraform's record of managed objects | state defines what Terraform believes it owns |
| variable | input into a root module or reusable module | use for environment-specific values, not for copying discovered IDs by hand |
| output | published value from a stack or module | expose only what another stack or caller actually needs |
| data source | read-only lookup of existing infrastructure | use for external/shared infrastructure or provider-native discovery |

## Terraform flow in one view

The normal flow is:

```text
[root module + variables + provider + backend] -> [terraform init] -> [terraform plan] -> [state comparison] -> [terraform apply] -> [AWS resources + updated state]
```

Practical rule:

- the **provider** talks to AWS
- the **backend** stores state
- the **root module** defines the apply boundary
- **modules** organize the configuration inside that boundary

## Part 1: Terraform basics

[Terraform](https://developer.hashicorp.com/terraform/docs) is an infrastructure-as-code tool that describes infrastructure in declarative configuration files. Instead of manually creating cloud resources, you define the desired state and Terraform plans and applies the changes needed to reach it.

For [AWS](https://docs.aws.amazon.com/), Terraform manages networking, [IAM](https://docs.aws.amazon.com/IAM/latest/UserGuide/introduction.html), compute, databases, [DNS](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/Welcome.html), and supporting platform resources in a repeatable way.

```text
[.tf files] -> [terraform plan] -> [execution plan] -> [terraform apply] -> [AWS resources]
```

## Part 2: Main Terraform concepts

A Terraform configuration is built from a few core concepts that appear in almost every project.

### Provider

A provider is the plugin that knows how to talk to an external platform. In this context, the main provider is [`hashicorp/aws`](https://registry.terraform.io/providers/hashicorp/aws/latest/docs), which maps Terraform resources and data sources to AWS APIs.

### Resource

A resource declares something Terraform should create or manage. Examples in AWS include [VPCs](https://docs.aws.amazon.com/vpc/latest/userguide/what-is-amazon-vpc.html), subnets, security groups, [IAM roles](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_roles.html), and [EC2 instances](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/concepts.html).

### Data source

A data source reads information that already exists. It lets Terraform reference existing AWS resources without creating them. The pattern is documented in the [Terraform language data sources reference](https://developer.hashicorp.com/terraform/language/data-sources).

### Variable

Variables make configurations reusable by moving environment-specific values out of the main logic. Typical examples are region, CIDR ranges, instance sizes, and naming prefixes.

### Output

Outputs expose selected values from a stack or module. They are especially important when one Terraform stack needs to pass values to another.

### Module

A module is a reusable unit of Terraform code. Modules are the main way to keep larger AWS configurations structured and maintainable, as described in the [Terraform modules documentation](https://developer.hashicorp.com/terraform/language/modules).

### Backend

A backend tells Terraform where state is stored. The backend is not the AWS provider. It is the state-storage mechanism Terraform uses before and after planning and applying.

That distinction matters because:

- the **provider** manages resources
- the **backend** stores state for those resources

## Part 3: AWS provider basics

The [AWS provider](https://registry.terraform.io/providers/hashicorp/aws/latest/docs) defines which region and credentials context Terraform uses.

Minimal example:

```hcl
terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

provider "aws" {
  region = var.aws_region
}
```

Provider configuration is often kept minimal, while environment-specific values come from variables, backend configuration, or CI/CD runtime settings.

### Provider vs backend vs variables

These are easy to mix together:

- **provider**: how Terraform talks to AWS
- **backend**: where Terraform keeps state
- **variables**: values passed into the configuration logic

Example:

- `region = var.aws_region` belongs to provider configuration
- S3 state location belongs to backend configuration
- instance size, CIDR, or environment name belong in variables

Those layers serve different purposes even when they all appear in the same root module directory.

## Part 4: Effective Terraform code structure

A Terraform layout should reduce blast radius, keep ownership boundaries clear, and make plans easier to understand. One common mistake is putting everything into one giant root module.

### Split by environment and by stack

Instead of splitting only by environment, also split by concern or lifecycle. This creates smaller apply boundaries and makes dependencies clearer.

Stack groups:

- `network`
- `platform`
- `data`
- `services`

Example:

```text
terraform/
  modules/
    vpc/
    ecs_cluster/
    app_service/
    rds/

  envs/
    dev/
      network/
        main.tf
        outputs.tf
        terraform.tfvars
      platform/
        main.tf
        outputs.tf
        terraform.tfvars
      services/
        app1/
          main.tf
          terraform.tfvars
        app2/
          main.tf
          terraform.tfvars

    staging/
      network/
      platform/
      services/

    prod/
      network/
      platform/
      services/
```

This pattern gives separate `terraform apply` boundaries and avoids turning every change into a full-environment deployment.

### Benefits of this structure

Different AWS layers change at different speeds. VPC and subnet design changes less often than application services. Splitting by lifecycle keeps low-change infrastructure stable and reduces risk during frequent service updates.

## Part 5: Modules and root modules

A root module is the Terraform code in the directory where you run Terraform. Reusable modules sit below that and are called from root modules.

### Root module

The root module mainly wires together providers, variables, backend settings, and reusable modules. It stays thin and focused on composition.

### Reusable module

A reusable module should own one clear concern, such as a VPC, ECS service, RDS instance group, or shared IAM pattern. Modules should expose only the inputs and outputs that consumers actually need.

### Module boundaries

Module boundaries follow infrastructure responsibilities. Common module examples are:

- VPC and subnet layout
- ECS or EKS cluster
- application service
- RDS database
- ALB or shared ingress layer
- IAM role patterns

### Avoid giant generic modules

A module that tries to do everything becomes hard to reason about and hard to reuse. Several focused modules are easier to manage than one oversized abstraction.

### Module contract in one view

A module should have a small contract:

- **inputs** through variables
- **owned resources** inside the module
- **outputs** that callers actually need

That is the same design idea as a stack contract:

- caller passes values in
- module creates or reads what it owns
- module returns only the values the caller must use later

## Part 6: State and apply boundaries

Terraform state is the record of what Terraform manages. State design matters because it defines the scope of plans, applies, and failures.

### Keep separate state where lifecycle differs

One design rule is to split stacks where lifecycle differs.

Example:

- VPC changes rarely
- app services change often

Pattern:

- keep VPC in its own state
- keep platform resources in their own state
- keep app services in separate states when needed

Risky giant applies are avoided and the blast radius of mistakes is reduced.

### Example state keys

```text
dev/network/terraform.tfstate
dev/platform/terraform.tfstate
dev/services/app1/terraform.tfstate
dev/services/app2/terraform.tfstate
```

The same pattern can be repeated for `staging` and `prod`.

### Backend configuration example

One common AWS pattern is an S3 backend per environment and stack key:

```hcl
terraform {
  backend "s3" {
    bucket = "my-tf-state"
    key    = "dev/network/terraform.tfstate"
    region = "us-east-1"
  }
}
```

That backend location is part of the state boundary. Changing the key usually means changing which state file that root module reads and writes.

## Part 7: Reusing values between stacks

When one stack depends on another, the clean Terraform-native pattern is to expose outputs from the producing stack and read them from the consuming stack.

### Stack 1: network outputs

The network stack should output only the values other stacks truly need.

```hcl
output "vpc_id" {
  value = module.vpc.vpc_id
}

output "private_subnet_ids" {
  value = module.vpc.private_subnet_ids
}

output "public_subnet_ids" {
  value = module.vpc.public_subnet_ids
}
```

### Stack 2: consuming remote state

A consuming stack can read those outputs through [`terraform_remote_state`](https://developer.hashicorp.com/terraform/language/state/remote-state-data).

```hcl
data "terraform_remote_state" "network" {
  backend = "s3"

  config = {
    bucket = "my-tf-state"
    key    = "dev/network/terraform.tfstate"
    region = "us-east-1"
  }
}

module "app1" {
  source = "../../../modules/app_service"

  vpc_id             = data.terraform_remote_state.network.outputs.vpc_id
  private_subnet_ids = data.terraform_remote_state.network.outputs.private_subnet_ids
}
```

This is cleaner than manually copying IDs into variables.

### Outputs vs tfvars

Keep these two roles separate:

- **outputs** publish values produced by Terraform
- **tfvars** provide input values chosen by the operator or pipeline

Practical rule:

- do not copy a VPC ID from one stack output into another stack's `terraform.tfvars`
- publish the VPC ID as an output and read it through `terraform_remote_state` or a provider data source

### Common lower-layer outputs

Only output values that other stacks actually need, such as:

- `vpc_id`
- subnet IDs
- security group IDs
- route table IDs when needed
- load balancer DNS names
- cluster names or ARNs
- database endpoint, subnet group name, and security group IDs

Do not expose every internal detail unless another stack truly depends on it.

## Part 8: Remote state vs data sources

Terraform has two common ways to connect stacks or existing infrastructure.

### Use `terraform_remote_state` when

- the resource is created by Terraform in another stack
- you want an explicit contract through outputs
- you want less fragile lookups

### Use provider data sources when

- the resource is not managed by Terraform in your stack layout
- the resource is shared externally
- you have stable naming or tagging conventions

Minimal AWS data source example from the [AWS provider data source documentation](https://registry.terraform.io/providers/hashicorp/aws/latest/docs/data-sources/vpc):

```hcl
data "aws_vpc" "main" {
  tags = {
    Name = "dev-main-vpc"
  }
}
```

In Terraform-only environments, remote state is a cleaner dependency model.

### `terraform_remote_state` vs provider data source

Use them for different dependency types:

| Pattern | Best fit |
|---|---|
| `terraform_remote_state` | another Terraform-managed stack intentionally publishes outputs |
| provider data source | existing or external infrastructure should be discovered from the provider API |

That boundary helps avoid fragile conventions when a direct stack contract already exists.

## Part 9: Dependency order

For each environment, dependency order:

1. `network`
2. `platform`
3. `data`
4. `services/app1`
5. `services/app2`

Typical flow:

- `platform` reads from `network`
- `data` often reads from `network`
- `services` read from `network` and sometimes `platform`
- `services` do not create their own networking

Dependency flow stays one-way and circular design is avoided.

## Part 10: AWS stack pattern

An AWS-oriented structure defines ownership clearly per stack.

### `network`

Owns:

- VPC
- subnets
- NAT
- route tables
- base security groups

Outputs:

- VPC ID
- subnet IDs

### `platform`

Owns:

- [ECS](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/Welcome.html) or [EKS](https://docs.aws.amazon.com/eks/latest/userguide/getting-started.html) cluster
- shared [Application Load Balancer](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/introduction.html)
- shared [IAM roles](https://docs.aws.amazon.com/IAM/latest/UserGuide/id_roles.html)
- service discovery
- shared DNS wiring

Inputs:

- VPC and subnet IDs from `network`

Outputs:

- cluster ARN or name
- shared security group IDs
- ALB listener ARNs
- namespace IDs

### `services/app1`

Owns:

- task definition or deployment
- target groups if app-specific
- app security groups
- [autoscaling](https://docs.aws.amazon.com/autoscaling/ec2/userguide/what-is-amazon-ec2-auto-scaling.html)
- app secret wiring

Inputs:

- VPC and subnets from `network`
- cluster and listeners from `platform`

Shared infrastructure stays separate from fast-changing application stacks.

## Part 11: Example service stack wiring

A service stack often reads from both network and platform state.

```hcl
data "terraform_remote_state" "network" {
  backend = "s3"
  config = {
    bucket = "my-tf-state"
    key    = "dev/network/terraform.tfstate"
    region = "us-east-1"
  }
}

data "terraform_remote_state" "platform" {
  backend = "s3"
  config = {
    bucket = "my-tf-state"
    key    = "dev/platform/terraform.tfstate"
    region = "us-east-1"
  }
}

module "app1" {
  source = "../../../../modules/app_service"

  vpc_id             = data.terraform_remote_state.network.outputs.vpc_id
  private_subnet_ids = data.terraform_remote_state.network.outputs.private_subnet_ids

  cluster_name = data.terraform_remote_state.platform.outputs.cluster_name
  listener_arn = data.terraform_remote_state.platform.outputs.listener_arn
}
```

## Part 12: Working with multiple providers

Real Terraform setups sometimes need more than one provider configuration. This can mean different AWS regions, different AWS accounts, or mixing AWS with another provider such as [Cloudflare](https://developers.cloudflare.com/terraform/), [Kubernetes](https://registry.terraform.io/providers/hashicorp/kubernetes/latest/docs), or [`random`](https://registry.terraform.io/providers/hashicorp/random/latest/docs).

### Multiple provider configurations in one project

One common case is one default AWS provider plus one aliased AWS provider for another region.

```hcl
provider "aws" {
  region = "us-east-1"
}

provider "aws" {
  alias  = "west"
  region = "us-west-2"
}
```

Resources use the default provider unless you specify another one.

```hcl
resource "aws_s3_bucket" "east_logs" {
  bucket = "my-east-logs-bucket"
}

resource "aws_s3_bucket" "west_logs" {
  provider = aws.west
  bucket   = "my-west-logs-bucket"
}
```

### Multiple AWS accounts

Another common case is using different credentials or roles for different AWS accounts.

```hcl
provider "aws" {
  region = "us-east-1"
}

provider "aws" {
  alias  = "shared"
  region = "us-east-1"

  assume_role {
    role_arn = "arn:aws:iam::123456789012:role/TerraformRole"
  }
}
```

This is used when one stack needs to read or manage resources in a shared services account.

### Passing providers into modules

If a module should use a non-default provider, pass it explicitly.

```hcl
module "shared_dns" {
  source = "../../modules/dns"

  providers = {
    aws = aws.shared
  }
}
```

This is important because otherwise the module may use the default provider unexpectedly.

### Provider ownership rule

Keep provider configuration in root modules. Reusable modules should describe resources, inputs, and outputs, while callers decide which provider instance the module should use.

### Mixed providers in one root module

Terraform can also combine different provider types in one root module.

Example:

- `aws` for infrastructure
- `cloudflare` for DNS
- `kubernetes` for in-cluster objects
- `random` for generated values

```hcl
terraform {
  required_providers {
    aws = {
      source = "hashicorp/aws"
    }
    random = {
      source = "hashicorp/random"
    }
  }
}
```

Then resources from each provider can be used together in one dependency graph.

### Rules for multiple providers

- keep one clear default provider when possible
- use aliases for extra regions or accounts
- pass aliased providers explicitly into modules
- name aliases clearly, such as `west`, `shared`, or `dns`
- avoid making provider selection hard to follow

### Common use cases

Examples include:

- ACM certificate in `us-east-1` for CloudFront, while the main stack is elsewhere
- Route53 or shared DNS in a separate AWS account
- reading shared network data from another account
- creating AWS infrastructure and then configuring Kubernetes resources against the created cluster

### Common mistake

A frequent mistake is assuming a module will automatically use the intended aliased provider. If the provider matters, wire it explicitly in the module call.

## Part 13: Anti-patterns to avoid

### Copy-pasting IDs into tfvars

This is brittle and manual.

```hcl
vpc_id     = "vpc-123"
subnet_ids = ["subnet-1", "subnet-2"]
```

### One huge root module for everything

This usually causes:

- slow plans
- risky applies
- unclear ownership boundaries

### Circular dependencies

A bad example is when platform depends on services while services also depend on platform. Keep dependency flow one-way.

### Over-splitting too early

Too many tiny states can also become hard to manage. For smaller setups, two or three layers are enough:

- `network`
- `platform`
- `services`

### Treating backend and state as an afterthought

If state layout is unclear, apply boundaries are unclear too. Decide early:

- which directory is one root module
- which backend key belongs to that root module
- which stacks may read its outputs

## Part 14: Working with Terraform state in practice

State is one of the most important operational parts of Terraform. It tells Terraform what it already manages and is the basis for planning changes safely.

### State importance

[Terraform state](https://developer.hashicorp.com/terraform/language/state) is used to:

- map resources in code to real infrastructure
- detect drift and planned changes
- store resource attributes and dependencies
- let Terraform know what it should update, replace, or destroy

If state is lost, corrupted, or shared badly, Terraform can no longer reason safely about the infrastructure.

### Local state vs remote state

Local state is usually a file such as:

```text
terraform.tfstate
```

This is acceptable for small local experiments, but for team or production use, remote state is the standard choice.

Common remote state goals, as described in the [backend overview](https://developer.hashicorp.com/terraform/language/backend), are:

- one shared source of truth
- locking to avoid concurrent apply operations
- versioning and recovery
- separation by environment and stack

### State vs infrastructure

State is not the infrastructure itself. It is Terraform's record of infrastructure.

That is why these cases differ:

- deleting a resource in AWS changes infrastructure first and state becomes stale
- removing a resource from state changes Terraform's record but does not delete the real resource
- changing backend location changes where Terraform reads that record from

### State handling rules

- do not edit state files by hand unless no lower-risk path exists
- do not keep one giant state for everything
- use separate state per environment and stack boundary
- protect remote state storage with access control and backups
- use locking where the backend supports it

### Common state inspection commands

List resources in state:

```bash
terraform state list
```

Show one resource from state:

```bash
terraform state show aws_vpc.main
```

Show outputs:

```bash
terraform output
```

### Common state operations

Sometimes code and state need controlled repair.

Move a resource address in state after refactoring:

```bash
terraform state mv aws_instance.old aws_instance.new
```

Remove a resource from state without deleting the real object:

```bash
terraform state rm aws_instance.example
```

Import an existing real object into Terraform state:

```bash
terraform import aws_s3_bucket.logs my-existing-bucket
```

These commands can make direct state changes and should be used carefully, especially in shared environments.

### Drift and refresh thinking

If someone changes infrastructure outside Terraform, state and real infrastructure can diverge.

Common signs of drift:

- unexpected plan output
- Terraform wants to recreate or modify something you thought was unchanged
- attributes differ from what the code suggests

The first step:

```bash
terraform plan
```

Read the plan carefully before applying anything.

### State locking

In team environments, two people must not apply against the same state at the same time.

That is why remote backends with locking are important. The exact locking mechanism depends on the backend, but the operational goal is always the same: only one writer at a time.

### State backup and recovery mindset

Practice:

- keep remote state versioned when possible
- know where the authoritative backend is
- know how to restore a previous version if state is damaged
- treat state access as sensitive because it may contain important infrastructure details

## Part 15: External data sources

Terraform also supports external data sources for cases where Terraform needs input from an external script or program.

### External data purpose

The [`external` data source](https://registry.terraform.io/providers/hashicorp/external/latest/docs/data-sources/external) runs an external program and reads JSON output from it.

This is used when:

- a value must be computed by a script
- Terraform needs to query a system that has no suitable provider data source
- you need a small bridge to existing tooling

### Important caution

External data sources should not become the default solution.

Use normal provider data sources first. Use `external` only when no provider-native alternative exists.

### Minimal example

```hcl
data "external" "example" {
  program = ["bash", "${path.module}/get_value.sh"]

  query = {
    environment = var.environment
  }
}

output "external_value" {
  value = data.external.example.result.value
}
```

The external program must return JSON on stdout, for example:

```json
{"value":"abc123"}
```

### Behavior

Terraform sends the `query` object to the external program and expects a JSON object back in `result`.

That means the script should:

- read input from stdin
- perform the lookup or calculation
- print valid JSON to stdout
- exit with a non-zero code on failure

### Example use cases

Examples include:

- reading a value from an internal inventory system
- converting naming input into a derived identifier
- bridging to a legacy script during migration
- looking up data from a custom API when no provider exists

### Cautions for external data

- keep scripts deterministic
- avoid side effects because data sources should read, not mutate
- make sure output is valid JSON
- keep the script fast, because it runs during plan and apply
- document the dependency clearly so others know why Terraform needs that script

### Provider-native data

If AWS already has a provider data source such as `aws_vpc`, `aws_subnets`, or `aws_ami`, use it instead of `external`.

Provider-native data sources are easier to understand, easier to test, and less fragile than shell-script bridges.

## Part 16: Main Terraform commands

This is not a full command reference, but these are the commands that appear most often in normal Terraform work.

- `terraform init`
- `terraform fmt`
- `terraform validate`
- `terraform plan`
- `terraform apply`
- `terraform destroy`
- `terraform output`
- `terraform state list`

These commands cover initialization, formatting, validation, planning, applying, and basic state inspection.

## Part 17: Minimal end-to-end stack flow

The shortest practical Terraform path is:

1. choose one root module directory such as `envs/dev/network`
2. configure its backend so it has one clear state location
3. configure the AWS provider for the intended account and region
4. pass environment-specific inputs through variables or `terraform.tfvars`
5. run `terraform init`, `terraform plan`, and then `terraform apply`
6. expose only required outputs for later stacks
7. let downstream stacks read those outputs through `terraform_remote_state` or provider data sources

That path keeps creation, ownership, and cross-stack dependency flow explicit.

## Part 18: Common reading path

When reading an unfamiliar Terraform setup:

1. identify the root module directory where plan/apply runs
2. identify the backend and state key for that root module
3. identify which provider instances and aliases the root module configures
4. identify which modules the root calls and what each one owns
5. identify which inputs come from variables, remote state, or provider data sources
6. identify which outputs form contracts to other stacks
7. identify the actual apply boundary and blast radius of a change

## Part 19: Final structure summary

For AWS environments such as `dev`, `staging`, and `prod`, use both dimensions:

- split by environment
- split by stack

Like this:

```text
envs/dev/network
envs/dev/platform
envs/dev/services/app1
envs/staging/network
envs/prod/network
```

Then connect stacks with:

- outputs in the producing stack
- `terraform_remote_state` in the consuming stack

This balances reuse, safety, and maintainability.

## Appendix: Minimal object map

| Concept | Main role |
| --- | --- |
| Provider | Connects Terraform to AWS APIs |
| Resource | Declares managed infrastructure |
| Data source | Reads existing infrastructure |
| Variable | Parameterizes configuration |
| Output | Exposes values to users or other stacks |
| Module | Reusable Terraform building block |
| Root module | Entry point where Terraform runs |
| Provider alias | Selects an alternate provider configuration |
| State | Record of managed infrastructure |
| Remote state | Reads outputs from another stack |
| External data source | Reads JSON values from an external program |

## Appendix: Short cheat sheet

- Terraform is declarative infrastructure as code
- AWS provider is the main provider in AWS projects
- Root modules compose reusable modules
- Split by environment and by stack
- Keep state boundaries aligned with lifecycle and ownership
- Use outputs plus `terraform_remote_state` between stacks
- Use provider aliases for extra regions or accounts
- Treat state as critical operational data
- Use `external` data sources only when provider-native data is not enough
- Use focused modules instead of giant generic ones
- Avoid copying IDs manually into variables
- Keep dependency flow one-way
- `terraform plan` before `terraform apply`

