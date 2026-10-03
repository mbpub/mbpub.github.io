
<!-- tags: aws, cloudformation, devops, iac -->
# AWS CloudFormation

[AWS CloudFormation](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/Welcome.html) structure for medium and large AWS deployments, with stack boundaries, nested stacks, parameter files, and deployment flow.

```mermaid
graph TD
    R[Root Stack] --> N[network.yaml]
    R --> A[app.yaml]
    R --> C[acm.yaml]
    R --> T[traffic.yaml]

    N --> O1[VpcId]
    N --> O2[Public and Private Subnets]
    C --> O3[CertificateArn]

    O1 --> A
    O2 --> A
    O3 --> A
    A --> O4[AlbDnsName]
    O4 --> T
```

## Core structure

- Keep the root stack thin and focused on composition.
- Push reusable infrastructure into nested stacks or modules.
- Keep environment differences in parameter files or pipeline inputs.
- Treat each stack as a contract: clear parameters, minimal outputs.
- Model repeated infrastructure as data where possible.
- Separate long-lived shared resources from app-specific resources.

### Project split

```text
infra/
  root.yaml
  params/
    dev.json
    prod.json
  stacks/
    network.yaml
    app.yaml
    acm.yaml
    traffic.yaml
  shared/
    naming.md
    tags.md
```

Example separation:

- **foundation**: VPC, subnets, route tables, shared certificates, DNS, logging
- **application**: load balancer, ECS or EC2 app layer, security groups, IAM roles, config
- **integration**: Route 53, CloudFront, cross-stack permissions, external endpoints

### Bad split vs cleaner split

A common failure mode is one large template that owns everything:

- VPC
- subnets
- NAT
- ALB
- ECS service or EC2 app layer
- ACM certificate
- Route 53 records
- secrets
- alarms

That structure makes review harder, increases blast radius, and mixes resources with different ownership and change cadence.

A cleaner split is:

- `root.yaml`: composition only
- `network.yaml`: VPC, subnets, routes, NAT, IGW
- `app.yaml`: ALB, target groups, security groups, ECS service or EC2 app layer
- `acm.yaml`: certificate lifecycle
- `traffic.yaml`: Route 53, CloudFront, routing layer
- `secrets.yaml`: shared secrets or configuration references

Stack boundaries stay aligned with responsibility and lifecycle.

## Template design

This section separates deployer inputs, static lookups, conditional branches, and exported stack outputs.

### Parameters vs mappings vs conditions vs outputs

- **Parameters**: caller decides it
- **Mappings**: static lookup tables
- **Conditions**: environment or feature switches
- **Outputs**: downstream contract

```yaml
Parameters:
  Environment:
    Type: String
  AppName:
    Type: String
  VpcCidr:
    Type: String

Mappings:
  EnvToInstance:
    dev:
      Size: t3.small
    prod:
      Size: t3.large

Outputs:
  NamePrefix:
    Value: !Sub acme-${Environment}-${AppName}
```

Rule of thumb: if the deployer should choose it, make it a parameter. If it is a stable lookup, use a mapping. If it is a deployment toggle, use a condition.

### Thin root stack

The root stack should mostly wire nested stacks together.

```yaml
AWSTemplateFormatVersion: '2010-09-09'
Description: Root stack

Parameters:
  Environment:
    Type: String
  AppName:
    Type: String
  CertificateArn:
    Type: String

Resources:
  NetworkStack:
    Type: AWS::CloudFormation::Stack
    Properties:
      TemplateURL: https://example-bucket.s3.amazonaws.com/stacks/network.yaml
      Parameters:
        Environment: !Ref Environment
        AppName: !Ref AppName

  AppStack:
    Type: AWS::CloudFormation::Stack
    Properties:
      TemplateURL: https://example-bucket.s3.amazonaws.com/stacks/app.yaml
      Parameters:
        Environment: !Ref Environment
        AppName: !Ref AppName
        PrivateSubnetA: !GetAtt NetworkStack.Outputs.PrivateSubnetA
        PrivateSubnetB: !GetAtt NetworkStack.Outputs.PrivateSubnetB
        PublicSubnetA: !GetAtt NetworkStack.Outputs.PublicSubnetA
        PublicSubnetB: !GetAtt NetworkStack.Outputs.PublicSubnetB
        VpcId: !GetAtt NetworkStack.Outputs.VpcId
        CertificateArn: !Ref CertificateArn

Outputs:
  AlbDnsName:
    Value: !GetAtt AppStack.Outputs.AlbDnsName
```

If the root stack contains every resource, it is too fat.

### Stack boundaries

- `network.yaml`: VPC, public/private subnets, route tables, NAT, IGW
- `acm.yaml`: certificate creation or validation support
- `app.yaml`: ALB, target groups, ECS service or EC2 app layer, security groups
- `traffic.yaml`: Route 53, CloudFront, failover or routing layer

Boundary rule: one stack should own one infrastructure responsibility.

## Stack composition

This section shows how the stack set is divided into network, application, and routing responsibilities.

### VPC and subnet modeling

For public/private subnet layouts, keep the intent obvious:

- public subnets for ALB or edge resources
- private app subnets for compute
- optional isolated subnets for data

Example network shape:

```yaml
Resources:
  Vpc:
    Type: AWS::EC2::VPC
    Properties:
      CidrBlock: 10.40.0.0/16
      EnableDnsSupport: true
      EnableDnsHostnames: true

  PublicSubnetA:
    Type: AWS::EC2::Subnet
    Properties:
      VpcId: !Ref Vpc
      CidrBlock: 10.40.1.0/24
      AvailabilityZone: !Select [0, !GetAZs '']

  PublicSubnetB:
    Type: AWS::EC2::Subnet
    Properties:
      VpcId: !Ref Vpc
      CidrBlock: 10.40.2.0/24
      AvailabilityZone: !Select [1, !GetAZs '']

  PrivateSubnetA:
    Type: AWS::EC2::Subnet
    Properties:
      VpcId: !Ref Vpc
      CidrBlock: 10.40.11.0/24
      AvailabilityZone: !Select [0, !GetAZs '']

  PrivateSubnetB:
    Type: AWS::EC2::Subnet
    Properties:
      VpcId: !Ref Vpc
      CidrBlock: 10.40.12.0/24
      AvailabilityZone: !Select [1, !GetAZs '']
```

Keep the network stack responsible for network outputs, not app behavior.

### Example architecture pattern

A compact production-style example is:

- one VPC with public and private subnets
- public ALB in public subnets
- app service in private subnets, for example ECS service or EC2 Auto Scaling group
- ACM certificate handled separately
- Route 53 or CloudFront in front for routing
- shared secrets in Secrets Manager or SSM Parameter Store

A typical flow is:

1. upload nested templates such as `network.yaml`, `app.yaml`, and `traffic.yaml` to S3
2. deploy `root.yaml` with the environment parameter file
3. root stack creates the network stack first
4. network outputs such as `VpcId` and subnet IDs flow into the app stack
5. certificate input flows into the app stack from parameters or a separate certificate stack
6. app stack returns outputs such as `AlbDnsName`
7. traffic stack maps DNS or edge routing to the app output

The deployment path stays understandable from pipeline input to final endpoint.

The AWS equivalent of “separate Key Vault module” is a separate stack for:

- ACM certificate
- Secrets Manager secrets
- Route 53 hosted zone integration

### App stack pattern

These resources can stay together in one stack:

- ALB
- listeners
- target groups
- security groups
- ECS service or EC2 app layer
- IAM role for the app

```yaml
Resources:
  AlbSecurityGroup:
    Type: AWS::EC2::SecurityGroup
    Properties:
      GroupDescription: ALB ingress
      VpcId: !Ref VpcId

  AppSecurityGroup:
    Type: AWS::EC2::SecurityGroup
    Properties:
      GroupDescription: App ingress from ALB
      VpcId: !Ref VpcId

  Alb:
    Type: AWS::ElasticLoadBalancingV2::LoadBalancer
    Properties:
      Scheme: internet-facing
      Subnets:
        - !Ref PublicSubnetA
        - !Ref PublicSubnetB
      SecurityGroups:
        - !Ref AlbSecurityGroup

  HttpsListener:
    Type: AWS::ElasticLoadBalancingV2::Listener
    Properties:
      LoadBalancerArn: !Ref Alb
      Port: 443
      Protocol: HTTPS
      Certificates:
        - CertificateArn: !Ref CertificateArn
      DefaultActions:
        - Type: forward
          TargetGroupArn: !Ref AppTargetGroup
```

The exact compute layer can vary, but the boundary is stable: app stack consumes network outputs and certificate inputs, but does not own the certificate lifecycle.

### Separate certificate and secret stacks

Keep certificate and secret management separate when lifecycle boundaries differ. They often have a longer lifecycle than one app deployment.

Typical separate stacks:

- `acm.yaml`
- `secrets.yaml`
- `dns.yaml`

Ownership stays cleaner and blast radius is reduced.

### Conditions

Conditions are available, but easy to overuse.

Example cases:

- create NAT only in prod
- enable extra alarms only in prod
- optional bastion host
- optional WAF association

```yaml
Conditions:
  IsProd: !Equals [!Ref Environment, prod]

Resources:
  NatGateway:
    Type: AWS::EC2::NatGateway
    Condition: IsProd
    Properties:
      AllocationId: !GetAtt NatEip.AllocationId
      SubnetId: !Ref PublicSubnetA
```

If every resource has conditions, the template is probably doing too much.

### Cross-stack references

Use outputs for contracts between stacks.

```yaml
Outputs:
  VpcId:
    Value: !Ref Vpc
  PublicSubnetA:
    Value: !Ref PublicSubnetA
  PrivateSubnetA:
    Value: !Ref PrivateSubnetA
```

Use explicit stack outputs instead of hidden naming assumptions.

### Existing and external resources

Typical external inputs:

- existing hosted zone
- existing ACM certificate
- existing KMS key
- existing Secrets Manager secret
- pipeline-provided image tag or artifact version

Keep those explicit as parameters. Do not bury environment-specific values deep inside templates.

### Parameter files

A lot of maintainability comes from boring parameter files.

```json
[
  {
    "ParameterKey": "Environment",
    "ParameterValue": "prod"
  },
  {
    "ParameterKey": "AppName",
    "ParameterValue": "portal"
  },
  {
    "ParameterKey": "CertificateArn",
    "ParameterValue": "arn:aws:acm:eu-west-1:123456789012:certificate/abcd-1234"
  }
]
```

Parameter files should answer:

- region
- CIDRs
- instance sizes
- certificate ARN
- hosted zone IDs
- mandatory tags

### Stack responsibilities

| Stack | Owns |
|---|---|
| `root.yaml` | composition, nested stack wiring, minimal outputs |
| `network.yaml` | VPC, subnets, route tables, NAT, internet gateway |
| `app.yaml` | ALB, listeners, target groups, security groups, ECS or EC2 app layer |
| `acm.yaml` | certificate creation or validation support |
| `traffic.yaml` | Route 53, CloudFront, routing layer |
| `secrets.yaml` | shared secrets, configuration references, secret lifecycle |

## Deployment workflow

This section covers the command sequence and file handling used to package and deploy the stack set.

### AWS CLI commands

Validate the template:

```bash
aws cloudformation validate-template \
  --template-body file://infra/root.yaml
```

Create a stack:

```bash
aws cloudformation create-stack \
  --stack-name acme-prod \
  --template-body file://infra/root.yaml \
  --parameters file://infra/params/prod.json \
  --capabilities CAPABILITY_NAMED_IAM
```

Update a stack:

```bash
aws cloudformation update-stack \
  --stack-name acme-prod \
  --template-body file://infra/root.yaml \
  --parameters file://infra/params/prod.json \
  --capabilities CAPABILITY_NAMED_IAM
```

Create a change set first when you want a safer review step:

```bash
aws cloudformation create-change-set \
  --stack-name acme-prod \
  --change-set-name review-001 \
  --template-body file://infra/root.yaml \
  --parameters file://infra/params/prod.json \
  --capabilities CAPABILITY_NAMED_IAM
```

A common deployment rhythm is:

1. validate the template
2. create a change set
3. inspect whether resources are updated in place or replaced
4. execute only after the review looks correct

This is especially useful when the stack contains load balancers, security groups, IAM resources, or stateful infrastructure.

Delete a stack:

```bash
aws cloudformation delete-stack --stack-name acme-prod
```

For nested stacks, deletion order and retention policies can matter.

## Operations and review

This section groups the review checks and operating habits that keep the stack set predictable over time.

### Naming and conventions

Centralize these early:

- prefix pattern
- tag strategy
- stack naming
- output naming
- environment naming

The goal is predictability, not cleverness.

### Frequent failure modes

- giant root template
- too many conditions in one stack
- app and shared security resources mixed together
- outputs exposing too much internal detail
- hidden dependencies on naming conventions instead of outputs
- environment-specific logic buried deep in templates

### Quick review checklist

- Is the root stack mostly composition?
- Does each stack own one responsibility?
- Are parameters true inputs?
- Are outputs minimal and necessary?
- Are conditions limited and understandable?
- Are external resources clearly parameterized?
- Are environment differences visible in parameter files?
- Are certificates, secrets, and DNS isolated enough?

## Summary

For bigger CloudFormation projects, the habits that matter most are:

- thin root stack
- clean stack boundaries
- explicit outputs
- boring parameter files
- limited conditions
- separate shared resources such as certificates and secrets
- deployment split by ownership and cadence

That set of boundaries keeps a VPC + public/private subnets + ALB + app layer + certificate + separate shared stacks setup understandable.
