<!-- tags: packer, aws, azure, ami, vm-images, nginx, iac -->
# Using Packer to build VM images on AWS and Azure

[HashiCorp Packer](https://developer.hashicorp.com/packer/docs) builds machine images from a declared template. The same build model can create an [Amazon Machine Image](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/AMIs.html) on [AWS](https://docs.aws.amazon.com/) or a managed image on [Azure](https://learn.microsoft.com/azure/virtual-machines/managed-images-overview).

This note shows two minimal but complete examples:

- one [AWS](https://docs.aws.amazon.com/) build based on an [Amazon Linux](https://docs.aws.amazon.com/linux/al2023/ug/what-is-amazon-linux.html) image that installs [Nginx](https://nginx.org/)
- one [Azure](https://learn.microsoft.com/azure/virtual-machines/) build based on an Ubuntu marketplace image that installs [Nginx](https://nginx.org/)

In both examples, the custom image bakes in a small static Nginx page.

## Quick mental model

| Concept | Meaning | Practical rule |
|---|---|---|
| source image | existing image used as the starting point | pick a stable publisher/owner and filter it narrowly |
| builder | Packer plugin block that creates the image in one cloud | use one builder per cloud target |
| provisioner | step that changes the temporary VM during the build | use it to install packages and place files in the image |
| temporary build VM | short-lived VM Packer starts from the source image | it exists only during image creation |
| artifact | image produced by the build | on AWS this is a region-scoped AMI; on Azure this can be a region-scoped managed image |
| variables | input values such as region, image name, and resource group | keep environment-specific values outside the main template |

## Packer flow in one view

```mermaid
graph TD
    A[Packer template] --> B[packer init]
    B --> C[packer validate]
    C --> D[packer build]
    D --> E[Temporary VM from base image]
    E --> F[Provisioners install nginx and write page]
    F --> G[AWS AMI or Azure managed image]
```

The important split is:

- **source image** provides the base operating system
- **provisioners** apply image customization
- **artifact** is the reusable VM image produced at the end

Region scope also matters:

- on **AWS**, an AMI exists in one region unless it is copied to another region
- on **Azure**, a managed image is also a regional resource; broader distribution typically uses an image replication path such as [Azure Compute Gallery](https://learn.microsoft.com/azure/virtual-machines/azure-compute-gallery)

## Minimal repository layout

```text
packer/
  aws-nginx.pkr.hcl
  azure-nginx.pkr.hcl
```

## Prerequisites

Install:

- [Packer](https://developer.hashicorp.com/packer/install)
- [AWS CLI](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html) for the AWS example
- [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli) for the Azure example

Authentication model:

- AWS example: authenticated [AWS CLI](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-quickstart.html) credentials with permission to create temporary EC2 resources and register AMIs
- Azure example: authenticated [`az login`](https://learn.microsoft.com/cli/azure/reference-index#az-login) session with permission to create temporary build resources and write the managed image into a resource group

## 1. Discover a base image on AWS

For a minimal AWS example, use an [Amazon Linux 2023](https://docs.aws.amazon.com/linux/al2023/ug/what-is-amazon-linux.html) AMI owned by Amazon account `137112412989`.

List recent matching images:

```bash
aws ec2 describe-images \
  --owners 137112412989 \
  --filters "Name=name,Values=al2023-ami-2023*-x86_64" \
  --query "sort_by(Images, &CreationDate)[-5:].{Name:Name,ImageId:ImageId,CreationDate:CreationDate}" \
  --output table
```

That query shows candidate base AMIs. The Packer template below uses `source_ami_filter` so the build resolves the most recent matching image at build time instead of hard-coding one AMI ID.

## 2. Minimal AWS Packer template

`aws-nginx.pkr.hcl`

```hcl
packer {
  required_plugins {
    amazon = {
      version = ">= 1.3.0"
      source  = "github.com/hashicorp/amazon"
    }
  }
}

variable "aws_region" {
  type    = string
  default = "eu-west-1"
}

variable "image_name" {
  type    = string
  default = "nginx-demo-al2023"
}

source "amazon-ebs" "nginx" {
  region        = var.aws_region
  instance_type = "t3.micro"
  ssh_username  = "ec2-user"
  ami_name      = "${var.image_name}-{{timestamp}}"

  source_ami_filter {
    filters = {
      name                = "al2023-ami-2023*-x86_64"
      root-device-type    = "ebs"
      virtualization-type = "hvm"
    }
    owners      = ["137112412989"]
    most_recent = true
  }
}

build {
  name = "aws-nginx-image"
  sources = [
    "source.amazon-ebs.nginx"
  ]

  provisioner "shell" {
    inline = [
      "sudo dnf update -y",
      "sudo dnf install -y nginx",
      "echo '<html><body><h1>AWS nginx image built by Packer</h1></body></html>' | sudo tee /usr/share/nginx/html/index.html",
      "sudo systemctl enable nginx"
    ]
  }
}
```

This template does four main things:

- resolves the latest matching Amazon Linux source AMI
- starts a temporary EC2 instance from that AMI
- installs `nginx` and writes a custom page
- creates a new AMI from the modified instance

The [`amazon-ebs`](https://developer.hashicorp.com/packer/integrations/hashicorp/amazon/latest/components/builder/ebs) builder is the AWS component that creates the AMI through an EBS-backed temporary instance.

## 3. Build and inspect the AWS image

Initialize plugins:

```bash
packer init ./aws-nginx.pkr.hcl
```

Validate the template:

```bash
packer validate ./aws-nginx.pkr.hcl
```

Build the image:

```bash
packer build \
  -var "aws_region=eu-west-1" \
  -var "image_name=nginx-demo-al2023" \
  ./aws-nginx.pkr.hcl
```

The build output ends with the new AMI ID.

List the created image:

```bash
aws ec2 describe-images \
  --owners self \
  --filters "Name=name,Values=nginx-demo-al2023-*" \
  --query "Images[].{Name:Name,ImageId:ImageId,CreationDate:CreationDate,State:State}" \
  --output table
```

Run a VM from the custom AMI:

```bash
aws ec2 run-instances \
  --image-id ami-xxxxxxxxxxxxxxxxx \
  --instance-type t3.micro \
  --security-group-ids sg-xxxxxxxxxxxxxxxxx \
  --subnet-id subnet-xxxxxxxxxxxxxxxxx \
  --associate-public-ip-address \
  --tag-specifications "ResourceType=instance,Tags=[{Key=Name,Value=nginx-demo-from-ami}]"
```

That command uses the AMI produced by Packer as the VM source image for a new EC2 instance.

## 4. Discover a base image on Azure

For Azure, the minimal starting point is usually a [marketplace image reference](https://learn.microsoft.com/azure/virtual-machines/linux/cli-ps-findimage). The example below uses Canonical Ubuntu 22.04 LTS.

List matching offers and SKUs:

```bash
az vm image list-skus \
  --location westeurope \
  --publisher Canonical \
  --offer 0001-com-ubuntu-server-jammy \
  --output table
```

Show one complete image URN:

```bash
az vm image show \
  --location westeurope \
  --urn Canonical:0001-com-ubuntu-server-jammy:22_04-lts-gen2:latest
```

That URN is the source image reference for the Azure Packer template.

## 5. Minimal Azure Packer template

Create a resource group first for the resulting managed image:

```bash
az group create --name rg-packer-images --location westeurope
```

`azure-nginx.pkr.hcl`

```hcl
packer {
  required_plugins {
    azure = {
      version = ">= 2.2.0"
      source  = "github.com/hashicorp/azure"
    }
  }
}

variable "location" {
  type    = string
  default = "westeurope"
}

variable "resource_group_name" {
  type    = string
  default = "rg-packer-images"
}

variable "image_name" {
  type    = string
  default = "nginx-demo-ubuntu"
}

source "azure-arm" "nginx" {
  location                          = var.location
  managed_image_name                = "${var.image_name}-${formatdate("YYYYMMDDhhmmss", timestamp())}"
  managed_image_resource_group_name = var.resource_group_name
  os_type                           = "Linux"
  vm_size                           = "Standard_B1s"

  image_publisher = "Canonical"
  image_offer     = "0001-com-ubuntu-server-jammy"
  image_sku       = "22_04-lts-gen2"

  use_azure_cli_auth = true
}

build {
  name = "azure-nginx-image"
  sources = [
    "source.azure-arm.nginx"
  ]

  provisioner "shell" {
    inline = [
      "sudo apt-get update",
      "sudo apt-get install -y nginx",
      "echo '<html><body><h1>Azure nginx image built by Packer</h1></body></html>' | sudo tee /var/www/html/index.nginx-debian.html",
      "sudo systemctl enable nginx"
    ]
  }
}
```

This template does the Azure equivalent of the AWS build:

- starts from a marketplace Ubuntu image
- launches a temporary Azure VM for the build
- installs `nginx` and writes a custom page
- captures the result as a managed image in the target resource group

The [`azure-arm`](https://developer.hashicorp.com/packer/integrations/hashicorp/azure/latest/components/builder/arm) builder handles the temporary build resources and the final managed image artifact.

## 6. Build and inspect the Azure image

Initialize plugins:

```bash
packer init ./azure-nginx.pkr.hcl
```

Validate the template:

```bash
packer validate ./azure-nginx.pkr.hcl
```

Build the image:

```bash
packer build \
  -var "location=westeurope" \
  -var "resource_group_name=rg-packer-images" \
  -var "image_name=nginx-demo-ubuntu" \
  ./azure-nginx.pkr.hcl
```

The build output ends with the managed image name created in the target resource group.

List the created image:

```bash
az image list \
  --resource-group rg-packer-images \
  --query "[].{Name:name,Id:id,Location:location}" \
  --output table
```

Create a VM from the custom managed image:

```bash
az vm create \
  --resource-group rg-packer-images \
  --name vm-nginx-from-image \
  --image nginx-demo-ubuntu-20260522103000 \
  --admin-username azureuser \
  --generate-ssh-keys
```

That command uses the Packer-produced managed image as the source for a new Azure VM.

## 7. CLI-driven base image lookup vs hard-coded image IDs

The two examples use different source-image lookup shapes because the cloud APIs expose them differently:

- **AWS** usually resolves a source AMI by owner plus name filter
- **Azure** usually resolves a marketplace source image by publisher, offer, SKU, and version

Equivalent mapping:

| Concern | AWS | Azure |
|---|---|---|
| source image identity | AMI owner plus AMI filter | publisher, offer, SKU, version |
| runtime build resource | temporary EC2 instance | temporary Azure VM |
| final artifact | region-scoped AMI | region-scoped managed image |
| CLI inspection path | `aws ec2 describe-images` | `az vm image ...` and `az image ...` |

## 8. What the provisioners change

The example customization is intentionally small:

- install `nginx`
- replace the default web page with one short HTML file
- enable the `nginx` service for VM boot

The exact file path differs by distribution:

- on the AWS Amazon Linux example: `/usr/share/nginx/html/index.html`
- on the Azure Ubuntu example: `/var/www/html/index.nginx-debian.html`

That keeps the main Packer behavior visible:

- base image selection
- temporary build VM creation
- provisioning steps
- final image capture

## 9. Main commands in one sequence

AWS sequence:

```bash
aws ec2 describe-images --owners 137112412989 ...
packer init ./aws-nginx.pkr.hcl
packer validate ./aws-nginx.pkr.hcl
packer build ./aws-nginx.pkr.hcl
aws ec2 describe-images --owners self ...
aws ec2 run-instances --image-id ami-...
```

Azure sequence:

```bash
az login
az group create --name rg-packer-images --location westeurope
az vm image list-skus --location westeurope --publisher Canonical --offer 0001-com-ubuntu-server-jammy
packer init ./azure-nginx.pkr.hcl
packer validate ./azure-nginx.pkr.hcl
packer build ./azure-nginx.pkr.hcl
az image list --resource-group rg-packer-images
az vm create --resource-group rg-packer-images --image <managed-image-name> ...
```

## Main boundaries

Keep these layers separate:

- **base image lookup**: AWS CLI or Azure CLI commands that identify the starting image
- **Packer template**: builder, variables, and provisioners
- **image artifact**: AMI or managed image produced by the build
- **VM deployment**: later `aws ec2 run-instances` or `az vm create` commands that consume that image

That separation is the main reason one image build can be reused across multiple later VM deployments.