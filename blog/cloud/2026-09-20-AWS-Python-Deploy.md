<!-- tags: aws, python, fastapi, docker, elastic-beanstalk, app-runner, ecs -->

# Deploying a Python App on AWS

A Python web application can be deployed to AWS in several ways depending on how much platform control is needed and how much infrastructure should stay managed by AWS. For a small or medium API, the most common paths are [Elastic Beanstalk](https://docs.aws.amazon.com/elasticbeanstalk/), [App Runner](https://docs.aws.amazon.com/apprunner/), and [Amazon ECS](https://docs.aws.amazon.com/ecs/). A container image can also be used as the common deployment artifact across these options.

This post uses a FastAPI example that is managed with `uv`, packaged with Docker, and prepared for AWS deployment. The focus here is the deployment shape rather than the application code.

## Quick mental model

| Concept | Meaning | Typical rule |
|---|---|---|
| source deployment | application source uploaded to the platform | use when the service builds and runs the app directly from source |
| image deployment | container image deployed from a registry | use when the same packaged runtime should move across services |
| ECR | image registry for Docker artifacts | use as the common image source for App Runner and ECS |
| runtime service | AWS service that actually runs the app | choose based on how much control over scaling, networking, and infrastructure is needed |
| platform role | IAM role the platform uses for image pull or infrastructure actions | keep separate from the application's own AWS permissions |
| application role | IAM role the running app uses for AWS API access | grant only the runtime permissions the app code needs |

### Deployment path in one view

The common container-first path is:

1. build the Docker image locally or in CI
2. push the image to ECR
3. point App Runner or ECS at that image
4. inject configuration and secrets at deploy time
5. let the running service use its own IAM role for AWS access

That separates:

- **artifact**: the Docker image
- **registry**: ECR
- **runtime**: App Runner or ECS
- **application permissions**: the role used by the running service

## Using `uv` and generating `requirements.txt`

A `uv` project keeps dependencies in `pyproject.toml` and locks exact versions in `uv.lock`. That is a good source of truth for local development, CI, and container builds.

Some AWS deployment flows still work more smoothly with a traditional `requirements.txt`, especially source-based Elastic Beanstalk deployments. In that case, `requirements.txt` can be generated from the `uv` project files instead of being maintained manually.

```bash
uv export --format requirements-txt --no-dev -o requirements.txt
```

The result is:

- `pyproject.toml` as the dependency definition
- `uv.lock` as the locked dependency set
- `requirements.txt` as a deployment artifact when needed

## Packaging the app as Docker

A Docker image is the most portable deployment unit in this set of options. A practical image for a `uv`-managed FastAPI service can use Python 3.12, install `uv`, copy `pyproject.toml` and `uv.lock`, run a frozen dependency sync, then start Gunicorn with the Uvicorn worker.

A minimal `Dockerfile` can look like this:

```dockerfile
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends curl build-essential libpq-dev \
    && rm -rf /var/lib/apt/lists/*

RUN curl -LsSf https://astral.sh/uv/install.sh | sh
ENV PATH="/root/.local/bin:${PATH}"

COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

COPY app ./app
COPY alembic ./alembic
COPY alembic.ini ./

EXPOSE 8000

CMD ["uv", "run", "gunicorn", "app.main:app", "-k", "uvicorn.workers.UvicornWorker", "-b", "0.0.0.0:8000"]
```

`--no-install-project` keeps the dependency layer valid before the application source is copied. That makes the example work more reliably for `uv` projects where the local package itself is installed only after the code exists in the image.

Build the image:

```bash
docker build -t fastapi-example .
```

Run it locally:

```bash
docker run --env-file .env -p 8000:8000 fastapi-example
```

This pattern is useful because the same image can later be pushed to [Amazon ECR](https://docs.aws.amazon.com/ecr/) and reused by App Runner or ECS.

## Configuration and IAM boundaries

Keep these concerns separate:

- **application configuration**: environment variables, database URLs, feature flags
- **secrets**: values from Secrets Manager or another secret store
- **platform image access**: permission for App Runner or ECS to pull from ECR
- **runtime AWS access**: permission for the application code to call S3, SQS, RDS-related services, or Secrets Manager

Typical split:

- Elastic Beanstalk instance profile or environment config handles runtime access for the app
- App Runner uses an access role for ECR image pull and an instance role for app AWS API calls
- ECS uses an execution role for image pull and logs, and a task role for app AWS API calls

That separation avoids mixing deployment plumbing with application permissions.

## Deploying to Elastic Beanstalk

Elastic Beanstalk is a managed application platform that provisions EC2 instances, load balancing, scaling, and deployment orchestration. It is a practical option when the goal is to deploy a Python web app without managing the lower-level AWS resources directly.

### Deployment shape

For a Python app, Elastic Beanstalk can be used in two common ways:

- source deployment using the Python platform
- container deployment using Docker

For source deployment, a `Procfile` can define the startup command, and `requirements.txt` can be generated from the `uv` project before deployment.

A minimal `Procfile` can look like this:

```text
web: gunicorn -k uvicorn.workers.UvicornWorker -w 2 -b 0.0.0.0:${PORT:-8000} app.main:app
```

Export dependencies for the Beanstalk Python platform:

```bash
uv export --format requirements-txt --no-dev -o requirements.txt
```

Example Beanstalk commands:

```bash
eb init -p python-3.12 aws-python-app
eb create aws-python-app-prod
eb deploy
```

Useful follow-up commands:

```bash
eb open
eb logs
```

Elastic Beanstalk is the most source-oriented option in this post. It can also run Docker, but the platform model still feels closest to a managed application platform rather than a registry-first container service.

### Elastic Beanstalk fit

Elastic Beanstalk fits well when the application is a standard web service and the deployment should stay close to a traditional platform-as-a-service model. It is usually simpler than ECS, but less flexible than a container-first orchestration model.

## Deploying to App Runner

App Runner is a managed service for HTTP applications and APIs. It can deploy from source or from a container image. For a Python API, it is one of the simplest AWS services when the application only needs to expose an HTTP endpoint.

### Deployment shape

For a source-based deployment, App Runner needs build and run instructions. A minimal `apprunner.yaml` can look like this:

```yaml
version: 1.0
runtime: python3
build:
  commands:
    build:
      - curl -LsSf https://astral.sh/uv/install.sh | sh
      - export PATH="$HOME/.local/bin:$PATH"
      - uv sync --frozen --no-dev
run:
  runtime-version: 3.12
  command: uv run gunicorn app.main:app -k uvicorn.workers.UvicornWorker -b 0.0.0.0:8000
  network:
    port: 8000
  env:
    - name: PYTHONUNBUFFERED
      value: "1"
```

A source-based App Runner flow can be created with the AWS CLI by pointing to a source configuration or by using an image from ECR. A common practical path is to build the image first, push it to ECR, and let App Runner run that image.

Create an ECR repository if needed:

```bash
aws ecr create-repository --repository-name fastapi-example
```

Authenticate Docker to ECR and push the image:

```bash
aws ecr get-login-password --region us-east-1 | docker login --username AWS --password-stdin 123456789012.dkr.ecr.us-east-1.amazonaws.com
docker tag fastapi-example:latest 123456789012.dkr.ecr.us-east-1.amazonaws.com/fastapi-example:latest
docker push 123456789012.dkr.ecr.us-east-1.amazonaws.com/fastapi-example:latest
```

Create the App Runner service from the image:

```bash
aws apprunner create-service \
  --service-name fastapi-example \
  --source-configuration ImageRepository="{ImageIdentifier=123456789012.dkr.ecr.us-east-1.amazonaws.com/fastapi-example:latest,ImageRepositoryType=ECR,ImageConfiguration={Port=8000}}"
```

For AWS API access from the running code, App Runner uses an instance role. Keep that separate from the ECR access path used to fetch the image.

### App Runner fit

App Runner fits well for public-facing APIs and web services where the goal is to avoid managing clusters, EC2 instances, or load balancer details. It is more focused than Elastic Beanstalk and usually simpler than ECS for a single HTTP service.

## Deploying to ECS

Amazon ECS is the container orchestration option in this set. It is a good fit when the application is already packaged as Docker and needs more control over networking, scaling, task definitions, secrets, or multi-service layouts.

### Deployment shape

For ECS on [AWS Fargate](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/AWS_Fargate.html), the application image is stored in ECR, then referenced by a task definition and service.

A minimal task definition can look like this:

```json
{
  "family": "fastapi-example",
  "networkMode": "awsvpc",
  "requiresCompatibilities": ["FARGATE"],
  "cpu": "256",
  "memory": "512",
  "executionRoleArn": "arn:aws:iam::123456789012:role/ecsTaskExecutionRole",
  "taskRoleArn": "arn:aws:iam::123456789012:role/fastapi-example-task-role",
  "containerDefinitions": [
    {
      "name": "fastapi-example",
      "image": "123456789012.dkr.ecr.us-east-1.amazonaws.com/fastapi-example:latest",
      "essential": true,
      "portMappings": [
        {
          "containerPort": 8000,
          "hostPort": 8000,
          "protocol": "tcp"
        }
      ],
      "environment": [
        {"name": "APP_NAME", "value": "fastapi-example"},
        {"name": "DEBUG", "value": "false"}
      ],
      "secrets": [
        {
          "name": "DATABASE_URL",
          "valueFrom": "arn:aws:secretsmanager:us-east-1:123456789012:secret:fastapi-example/database-url"
        }
      ],
      "logConfiguration": {
        "logDriver": "awslogs",
        "options": {
          "awslogs-group": "/ecs/fastapi-example",
          "awslogs-region": "us-east-1",
          "awslogs-stream-prefix": "ecs"
        }
      }
    }
  ]
}
```

Save that as `ecs-task-def.json`, then create the ECR repository if it does not exist:

```bash
aws ecr create-repository --repository-name fastapi-example
```

Authenticate and push the image:

```bash
aws ecr get-login-password --region us-east-1 | docker login --username AWS --password-stdin 123456789012.dkr.ecr.us-east-1.amazonaws.com
docker tag fastapi-example:latest 123456789012.dkr.ecr.us-east-1.amazonaws.com/fastapi-example:latest
docker push 123456789012.dkr.ecr.us-east-1.amazonaws.com/fastapi-example:latest
```

Register the task definition:

```bash
aws ecs register-task-definition --cli-input-json file://ecs-task-def.json
```

Create a cluster:

```bash
aws ecs create-cluster --cluster-name fastapi-example-cluster
```

Create a Fargate service:

```bash
aws ecs create-service \
  --cluster fastapi-example-cluster \
  --service-name fastapi-example-service \
  --task-definition fastapi-example \
  --desired-count 1 \
  --launch-type FARGATE \
  --network-configuration "awsvpcConfiguration={subnets=[subnet-aaa111,subnet-bbb222],securityGroups=[sg-aaa111],assignPublicIp=ENABLED}"
```

`executionRoleArn` and `taskRoleArn` have different jobs:

- **execution role**: pull image from ECR, send logs, read platform-managed secrets at startup
- **task role**: AWS permissions used by the running application code

That distinction is one of the main ECS boundaries to keep clear.

### ECS fit

ECS fits well when the deployment already uses Docker and needs explicit control over runtime resources, networking, [AWS Secrets Manager](https://docs.aws.amazon.com/secretsmanager/), and service topology. It requires more setup than App Runner or Elastic Beanstalk, but it gives a cleaner path for multi-container and production-oriented container operations.

The minimal example here uses a public IP for direct reachability. Production ECS services often place tasks in private subnets and expose them through an Application Load Balancer.

## Comparing the options

### Elastic Beanstalk

Elastic Beanstalk is close to a traditional application platform. It is suitable when the application should be deployed quickly with managed infrastructure and a familiar Python platform workflow.

### App Runner

App Runner is focused on HTTP services. It is suitable when the application is a web API and the deployment should stay simple, with minimal infrastructure management.

### ECS

ECS is the most container-oriented option in this group. It is suitable when the application should run as a managed container service with explicit control over task definitions, networking, and scaling.

## Common reading path

When reading an AWS deployment definition for a Python app:

1. identify the deployment artifact: source bundle or Docker image
2. identify whether the runtime service is Elastic Beanstalk, App Runner, or ECS
3. identify where configuration and secrets are injected
4. identify which IAM role the platform uses and which IAM role the app code uses
5. identify whether the service is directly public or fronted by a load balancer or platform URL
6. identify how new versions are published and deployed

## Practical summary

A simple decision path can look like this:

- use **Elastic Beanstalk** for a straightforward Python platform deployment
- use **App Runner** for a simple managed HTTP service
- use **ECS** for a container-first deployment with more control
- use **Docker** as the common packaging format when the same app may move between services

For a `uv`-managed project, the main practical rule is to keep `pyproject.toml` and `uv.lock` as the source of truth, and generate `requirements.txt` only when a deployment flow needs it.
