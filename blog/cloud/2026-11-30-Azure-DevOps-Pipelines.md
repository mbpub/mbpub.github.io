<!-- tags: azure, azure-devops -->
# Azure DevOps Pipelines

[Azure DevOps YAML pipelines](https://learn.microsoft.com/azure/devops/pipelines/?view=azure-devops) let the build and deployment process live in source control, evolve with the application, and stay reviewable like any other code. For small projects a single pipeline file is often enough, but once a solution grows it helps to think in terms of [**stages**](https://learn.microsoft.com/azure/devops/pipelines/process/stages?view=azure-devops), [**jobs**](https://learn.microsoft.com/azure/devops/pipelines/process/phases?view=azure-devops), [**steps**](https://learn.microsoft.com/azure/devops/pipelines/yaml-schema/steps?view=azure-pipelines), [**artifacts**](https://learn.microsoft.com/azure/devops/pipelines/artifacts/pipeline-artifacts?view=azure-devops), and [**templates**](https://learn.microsoft.com/azure/devops/pipelines/process/templates?view=azure-devops).

This page focuses on YAML pipeline structure: how to split work into multiple stages, what runs in parallel, how to pass results forward, how to reuse templates from the repository, and how to connect minimal .NET and Python build-and-deploy flows to Azure App Service.

```mermaid
flowchart LR
    A[Build stage] --> B[Test stage]
    A --> C[Package artifact]
    B --> D[Deploy Dev environment]
    C --> D
    D --> E[Approval / checks]
    E --> F[Deploy Prod environment]

    subgraph BuildStage[Build stage jobs]
      A1[Restore]
      A2[Build]
      A3[Publish artifact]
      A1 --> A2 --> A3
    end

    subgraph TestStage[Test stage jobs]
      T1[Unit tests]
      T2[Lint]
    end
```

## Core concepts

A YAML pipeline is usually organized like this:

- **Stages** group major phases such as Build, Test, Deploy-Dev, and Deploy-Prod.
- **Jobs** run inside a stage. Jobs in the same stage can run in parallel unless dependencies say otherwise.
- **Steps** are the individual tasks or scripts inside a job.
- **Artifacts** are files published by one job or stage and downloaded later.
- **Templates** let you reuse YAML from other files instead of repeating the same job or step definitions.

A common structure is:

```text
stage -> jobs -> steps
```

### Quick mental model

| Concept | Meaning | Typical rule |
|---|---|---|
| stage | major phase such as Build or Deploy | use for one release boundary or lifecycle phase |
| job | unit of work scheduled on an agent | jobs in the same stage may run in parallel |
| deployment job | environment-aware deployment job | use when deployment history, checks, or approvals matter |
| step | task or script inside one job | steps in one job run sequentially |
| artifact | file bundle passed between jobs or stages | use for packages, reports, and deployable output |
| template | reusable YAML from another file | use to remove duplication without hiding the pipeline shape |
| variable | runtime value or predefined pipeline value | use for values read during execution |
| parameter | compile-time template input | use when the YAML structure or template expansion must change |

### Parameters vs variables in one view

This distinction is one of the most important Azure DevOps pipeline boundaries.

| Mechanism | Evaluated when | Typical use |
|---|---|---|
| template parameter `${{ parameters.name }}` | before the run is expanded | choose template shape, job names, static inputs |
| template expression `${{ variables.name }}` | compile time during template expansion | include or omit YAML blocks |
| runtime variable `$(name)` | during job execution | task inputs, script values, predefined build variables |
| runtime expression `$[ ... ]` | at runtime before a job or stage starts | output-variable mapping and conditional runtime values |

Rule of thumb:

- use **parameters** when the YAML structure must change
- use **variables** when a value is consumed during execution
- use **artifacts** for files
- use **output variables** only for small values

### Minimal end-to-end flow

The smallest useful pipeline pattern is:

1. build once
2. publish one artifact
3. download that artifact in a deployment job
4. deploy the same package to the target environment

That pattern is the base for most larger pipelines in this page.

## A minimal multi-stage structure

A common starting point is:

1. **Build** the application
2. **Test** it
3. **Package** the deployable output
4. **Deploy** to a lower environment
5. **Deploy** to production after approval or branch conditions

Minimal example:

```yaml
trigger:
  branches:
    include:
      - main

pool:
  vmImage: ubuntu-latest

stages:
  - stage: Build
    displayName: Build and package
    jobs:
      - job: BuildWeb
        steps:
          - checkout: self

          - script: |
              echo "Restore / build / publish here"
              mkdir -p $(Build.ArtifactStagingDirectory)/webapp
              echo "demo package" > $(Build.ArtifactStagingDirectory)/webapp/readme.txt
            displayName: Build app

          - task: ArchiveFiles@2
            displayName: Create deployment zip
            inputs:
              rootFolderOrFile: $(Build.ArtifactStagingDirectory)/webapp
              includeRootFolder: false
              archiveType: zip
              archiveFile: $(Build.ArtifactStagingDirectory)/webapp.zip
              replaceExistingArchive: true

          - publish: $(Build.ArtifactStagingDirectory)/webapp.zip
            artifact: webapp

  - stage: DeployDev
    displayName: Deploy to Dev
    dependsOn: Build
    condition: succeeded()
    jobs:
      - deployment: DeployToDev
        environment: dev
        strategy:
          runOnce:
            deploy:
              steps:
                - download: current
                  artifact: webapp

                - task: AzureWebApp@1
                  displayName: Deploy to Azure App Service
                  inputs:
                    azureSubscription: my-service-connection
                    appType: webAppLinux
                    appName: my-dev-app-service
                    package: $(Pipeline.Workspace)/webapp/webapp.zip

  - stage: DeployProd
    displayName: Deploy to Prod
    dependsOn: DeployDev
    condition: and(succeeded(), eq(variables['Build.SourceBranch'], 'refs/heads/main'))
    jobs:
      - deployment: DeployToProd
        environment: prod
        strategy:
          runOnce:
            deploy:
              steps:
                - download: current
                  artifact: webapp

                - task: AzureWebApp@1
                  inputs:
                    azureSubscription: my-service-connection
                    appType: webAppLinux
                    appName: my-prod-app-service
                    package: $(Pipeline.Workspace)/webapp/webapp.zip
```

This is already a real multi-stage pipeline:

- Build produces one artifact
- Dev deployment consumes it
- Prod deployment reuses the exact same artifact
- Prod waits for Dev because of `dependsOn: DeployDev`

### Normal jobs vs deployment jobs

Two common job types appear in YAML pipelines:

- **job**: generic build, test, packaging, or script execution
- **deployment**: deployment-focused job tied to an [environment](https://learn.microsoft.com/azure/devops/pipelines/process/environments?view=azure-devops)

Use a normal job for:

- restore
- build
- test
- lint
- packaging

Use a deployment job for:

- deploying to App Service
- deploying to Kubernetes
- running environment-scoped deployment history
- triggering environment approvals or checks

That is why the examples in this page build in normal jobs and deploy in deployment jobs.

## Parallel execution

Parallelism in Azure DevOps is mostly about **jobs** and **stages without dependencies**.

### Jobs in the same stage

If two jobs are in the same stage and neither depends on the other, Azure DevOps can run them in parallel if your agent capacity allows it.

```yaml
stages:
  - stage: Test
    jobs:
      - job: UnitTests
        steps:
          - script: echo "Run unit tests"

      - job: Lint
        steps:
          - script: echo "Run linting"
```

Here `UnitTests` and `Lint` can run at the same time.

### Stages can also run in parallel

If stages do not depend on each other, they may also run in parallel.

```yaml
stages:
  - stage: Build
    jobs:
      - job: Build
        steps:
          - script: echo "Build"

  - stage: SecurityScan
    dependsOn: []
    jobs:
      - job: Scan
        steps:
          - script: echo "Scan"
```

`dependsOn: []` removes the default sequential dependency, so `SecurityScan` does not wait for the previous stage.

### Automatic non-parallel behavior

- Steps inside one job run sequentially.
- A stage waits for the stages it depends on.
- A job waits for jobs it depends on.
- Deployment jobs may also be serialized by environment checks, approvals, or exclusive locks.

Actual concurrency also depends on how many Microsoft-hosted or self-hosted parallel jobs your organization has.

## Multi-stage pipeline structure

A common structure keeps each stage responsible for one clear outcome.

For example:

- **Build**: restore dependencies, compile, package, publish artifact
- **Validate**: unit tests, linting, security checks
- **DeployDev**: deploy artifact to a development slot or app
- **DeployTest**: integration tests against deployed app
- **DeployProd**: production deployment after checks

A common rule is:

- produce deployable files once
- deploy the same artifact everywhere
- avoid rebuilding separately for each environment

Drift between Dev, Test, and Prod is reduced.

## Using templates from code

Templates are YAML files stored in the repository. They are the normal way to avoid repeating the same steps or jobs across pipelines.

Templates are expanded before runtime. That is why template inputs use `parameters` and expressions such as `${{ parameters.artifactName }}` rather than runtime syntax like `$(artifactName)`.

A common layout is:

```text
.azure-pipelines/
  azure-pipelines.yml
  templates/
    build-webapp.yml
    deploy-appservice.yml
```

Main pipeline:

```yaml
trigger:
  - main

stages:
  - stage: Build
    jobs:
      - template: .azure-pipelines/templates/build-webapp.yml
        parameters:
          artifactName: webapp

  - stage: DeployDev
    dependsOn: Build
    jobs:
      - template: .azure-pipelines/templates/deploy-appservice.yml
        parameters:
          environmentName: dev
          azureSubscription: my-service-connection
          appName: my-dev-app-service
          artifactName: webapp
```

Example job template:

```yaml
parameters:
  artifactName: ''

jobs:
  - job: BuildWeb
    steps:
      - checkout: self
      - script: |
          mkdir -p $(Build.ArtifactStagingDirectory)/site
          echo "hello" > $(Build.ArtifactStagingDirectory)/site/index.html
        displayName: Build site

      - task: ArchiveFiles@2
        inputs:
          rootFolderOrFile: $(Build.ArtifactStagingDirectory)/site
          includeRootFolder: false
          archiveType: zip
          archiveFile: $(Build.ArtifactStagingDirectory)/${{ parameters.artifactName }}.zip
          replaceExistingArchive: true

      - publish: $(Build.ArtifactStagingDirectory)/${{ parameters.artifactName }}.zip
        artifact: ${{ parameters.artifactName }}
```

Example deployment template:

```yaml
parameters:
  environmentName: ''
  azureSubscription: ''
  appName: ''
  artifactName: ''

jobs:
  - deployment: Deploy_${{ parameters.environmentName }}
    environment: ${{ parameters.environmentName }}
    strategy:
      runOnce:
        deploy:
          steps:
            - download: current
              artifact: ${{ parameters.artifactName }}

            - task: AzureWebApp@1
              inputs:
                azureSubscription: ${{ parameters.azureSubscription }}
                appType: webAppLinux
                appName: ${{ parameters.appName }}
                package: $(Pipeline.Workspace)/${{ parameters.artifactName }}/${{ parameters.artifactName }}.zip
```

### Template types

Azure DevOps supports several template shapes:

- **step templates** for repeated step blocks
- **job templates** for repeated jobs
- **stage templates** for repeated stage definitions
- **variable templates** for shared variable sets

Use the smallest template that removes duplication without hiding too much logic.

### Template parameter example

The example templates in this page use compile-time parameters:

```yaml
- template: .azure-pipelines/templates/deploy-appservice.yml
  parameters:
    environmentName: dev
    appName: my-dev-app-service
```

and then consume them like this:

```yaml
environment: ${{ parameters.environmentName }}
appName: ${{ parameters.appName }}
```

That substitution happens before the pipeline runs. By contrast, values such as `$(Build.ArtifactStagingDirectory)` are runtime variables resolved while the job executes on the agent.

## Referring to templates in another repository

Templates do not have to live in the same repository. You can reference them through `resources.repositories`.

```yaml
resources:
  repositories:
    - repository: pipelineTemplates
      type: git
      name: SharedProject/shared-pipeline-templates

stages:
  - template: stages/build-and-test.yml@pipelineTemplates
    parameters:
      runIntegrationTests: false
```

This is commonly used when many repositories share the same pipeline standards.

## Passing results between stages

There are two common cases:

1. pass **files** forward
2. pass **small values** such as flags, version numbers, or computed names

### Passing files with artifacts

Artifacts are the standard way to move build output between stages.

Producer:

```yaml
- publish: $(Build.ArtifactStagingDirectory)/webapp.zip
  artifact: webapp
```

Consumer:

```yaml
- download: current
  artifact: webapp
```

Use artifacts for:

- deployment packages
- generated configuration bundles
- test result bundles
- reports you want later stages to inspect

### Passing values with output variables

For small values, use [output variables](https://learn.microsoft.com/azure/devops/pipelines/process/set-variables-scripts?view=azure-devops).

```yaml
stages:
  - stage: Build
    jobs:
      - job: SetVersion
        steps:
          - bash: |
              echo "##vso[task.setvariable variable=packageVersion;isOutput=true]1.2.$(Build.BuildId)"
            name: versionStep

  - stage: Deploy
    dependsOn: Build
    variables:
      packageVersionFromBuild: $[ stageDependencies.Build.SetVersion.outputs['versionStep.packageVersion'] ]
    jobs:
      - job: ShowVersion
        steps:
          - script: echo "Version is $(packageVersionFromBuild)"
```

Use output variables for:

- semantic version strings
- feature flags decided during the run
- names of generated resources
- booleans such as whether a deployment should happen

Do not use output variables for:

- zip packages
- test result files
- generated directories
- anything that should be downloaded later

Those belong in artifacts instead.

## Using results from a different pipeline

If one pipeline produces artifacts and another pipeline consumes them, use **pipeline resources**.

```yaml
resources:
  pipelines:
    - pipeline: webappBuild
      source: WebApp-CI
      trigger: true

stages:
  - stage: Deploy
    jobs:
      - job: Deploy
        steps:
          - download: webappBuild
            artifact: webapp

          - script: ls -R $(Pipeline.Workspace)
```

This lets a deployment pipeline consume artifacts from a separate CI pipeline.

Typical pattern:

- pipeline A builds and publishes artifact
- pipeline B is triggered by pipeline A completion
- pipeline B downloads the published artifact and deploys it

This is often cleaner than putting every concern into one very large pipeline.

## Stage dependencies vs pipeline resources

Use **stage dependencies** when everything belongs to one pipeline run.

Use **pipeline resources** when:

- build and deployment are intentionally separate pipelines
- multiple deployment pipelines consume the same build output
- one shared CI pipeline feeds several downstream pipelines

## Conditions and branch control

[Conditions](https://learn.microsoft.com/azure/devops/pipelines/process/conditions?view=azure-devops) are how you keep one YAML file flexible.

Examples:

```yaml
condition: succeeded()
condition: and(succeeded(), eq(variables['Build.SourceBranch'], 'refs/heads/main'))
condition: and(succeeded(), ne(variables['Build.Reason'], 'PullRequest'))
```

Common uses:

- deploy only from `main`
- skip production deployment for pull requests
- run expensive stages only when earlier validation passed

### Trigger, condition, and approval boundaries

These mechanisms solve different problems:

- **trigger / pr**: decide when a pipeline run starts
- **condition**: decide whether a stage, job, or step runs inside an existing pipeline run
- **environment approval/check**: decide whether a deployment job may proceed to an environment

Typical flow:

- `trigger` starts the run on `main`
- `condition` skips production deployment for pull requests
- `prod` environment approval pauses the deployment job until approval is granted

## .NET example

A minimal .NET multi-stage pipeline often restores, publishes, archives the published output, and then deploys the same zip package.

```yaml
trigger:
  branches:
    include:
      - main

pool:
  vmImage: ubuntu-latest

variables:
  buildConfiguration: Release

stages:
  - stage: Build
    jobs:
      - job: BuildDotNet
        steps:
          - task: UseDotNet@2
            inputs:
              packageType: sdk
              version: 8.0.x

          - script: dotnet restore
            displayName: Restore

          - script: dotnet publish src/MyWebApp/MyWebApp.csproj -c $(buildConfiguration) -o $(Build.ArtifactStagingDirectory)/publish
            displayName: Publish app

          - task: ArchiveFiles@2
            inputs:
              rootFolderOrFile: $(Build.ArtifactStagingDirectory)/publish
              includeRootFolder: false
              archiveType: zip
              archiveFile: $(Build.ArtifactStagingDirectory)/webapp.zip
              replaceExistingArchive: true

          - publish: $(Build.ArtifactStagingDirectory)/webapp.zip
            artifact: webapp

  - stage: DeployDev
    dependsOn: Build
    jobs:
      - deployment: DeployDotNetDev
        environment: dev
        strategy:
          runOnce:
            deploy:
              steps:
                - download: current
                  artifact: webapp

                - task: AzureWebApp@1
                  inputs:
                    azureSubscription: my-service-connection
                    appType: webApp
                    appName: my-dotnet-dev-app
                    package: $(Pipeline.Workspace)/webapp/webapp.zip
```

This fits ASP.NET Core apps deployed as zip packages to App Service.

## Python example

For Python, the pipeline usually installs dependencies, optionally runs tests, packages the application, and deploys the zip artifact.

```yaml
trigger:
  branches:
    include:
      - main

pool:
  vmImage: ubuntu-latest

stages:
  - stage: Build
    jobs:
      - job: BuildPython
        steps:
          - task: UsePythonVersion@0
            inputs:
              versionSpec: '3.12'

          - script: |
              python -m pip install --upgrade pip
              pip install -r requirements.txt
            displayName: Install dependencies

          - script: |
              mkdir -p $(Build.ArtifactStagingDirectory)/app
              cp -R . $(Build.ArtifactStagingDirectory)/app
            displayName: Prepare package

          - task: ArchiveFiles@2
            inputs:
              rootFolderOrFile: $(Build.ArtifactStagingDirectory)/app
              includeRootFolder: false
              archiveType: zip
              archiveFile: $(Build.ArtifactStagingDirectory)/pythonapp.zip
              replaceExistingArchive: true

          - publish: $(Build.ArtifactStagingDirectory)/pythonapp.zip
            artifact: pythonapp

  - stage: DeployDev
    dependsOn: Build
    jobs:
      - deployment: DeployPythonDev
        environment: dev
        strategy:
          runOnce:
            deploy:
              steps:
                - download: current
                  artifact: pythonapp

                - task: AzureWebApp@1
                  inputs:
                    azureSubscription: my-service-connection
                    appType: webAppLinux
                    appName: my-python-dev-app
                    package: $(Pipeline.Workspace)/pythonapp/pythonapp.zip
```

For real Python web apps, you would usually also add tests and make sure the App Service runtime matches the application stack.

## Approvals and environments

Azure DevOps environments provide deployment history, checks, and approvals around deployment jobs.

A deployment job can target an environment like this:

```yaml
- stage: DeployProd
  dependsOn: DeployDev
  condition: and(succeeded(), eq(variables['Build.SourceBranch'], 'refs/heads/main'))
  jobs:
    - deployment: DeployToProd
      environment: prod
      strategy:
        runOnce:
          deploy:
            steps:
              - download: current
                artifact: webapp

              - task: AzureWebApp@1
                inputs:
                  azureSubscription: my-service-connection
                  appType: webAppLinux
                  appName: my-prod-app-service
                  package: $(Pipeline.Workspace)/webapp/webapp.zip
```

The approval itself is usually configured on the **environment** in Azure DevOps, not directly inside the YAML file.

Typical environment checks include:

- manual approval before deployment
- business-hours restrictions
- branch control
- exclusive lock
- external checks or REST-based validation

A common pattern is:

- `dev` environment deploys automatically
- `test` may run checks or smoke tests
- `prod` requires approval before the deployment job starts

The pipeline YAML stays minimal while governance moves to the environment configuration.

## Retaining a YAML pipeline run

Classic release pipelines and YAML pipelines do not expose the same retention boundary.

In a YAML pipeline, a stage is part of one pipeline run. Retention is applied to the **run**, not to an individual stage. A stage can trigger the retention action, but it does not become a separately retained unit.

If a specific deployment stage must keep the current run beyond the normal retention policy, add a step in that stage that creates a **retention lease** for the current run by using the Azure DevOps Build REST API. A lease valid for more than 36500 days is shown by Azure DevOps as retaining the run indefinitely.

Example:

```yaml
- stage: DeployProd
  dependsOn: DeployDev
  condition: and(succeeded(), eq(variables['Build.SourceBranch'], 'refs/heads/main'))
  jobs:
    - deployment: DeployToProd
      environment: prod
      strategy:
        runOnce:
          deploy:
            steps:
              - download: current
                artifact: webapp

              - task: AzureWebApp@1
                inputs:
                  azureSubscription: my-service-connection
                  appType: webAppLinux
                  appName: my-prod-app-service
                  package: $(Pipeline.Workspace)/webapp/webapp.zip

              - pwsh: |
                  $uri = "$(System.CollectionUri)$(System.TeamProject)/_apis/build/retention/leases?api-version=7.1"
                  $body = @(
                    @{
                      definitionId = [int]"$(System.DefinitionId)"
                      runId = [int]"$(Build.BuildId)"
                      daysValid = 36501
                      ownerId = "deploy-prod"
                      protectPipeline = $false
                    }
                  ) | ConvertTo-Json -Depth 5

                  Invoke-RestMethod `
                    -Uri $uri `
                    -Method Post `
                    -Headers @{ Authorization = "Bearer $env:SYSTEM_ACCESSTOKEN" } `
                    -ContentType "application/json" `
                    -Body $body
                displayName: Retain current run
                env:
                  SYSTEM_ACCESSTOKEN: $(System.AccessToken)
```

This pattern keeps the entire pipeline run, including its logs, metadata, and artifacts that belong to that run. It does not retain only the `DeployProd` stage in isolation.

### Common reading path

When reading an unfamiliar Azure DevOps pipeline:

1. start at the root `trigger`, `pr`, and top-level `variables`
2. identify stage order and `dependsOn`
3. identify which jobs are normal jobs and which are deployment jobs
4. inspect artifact publish and download points
5. inspect template references and the parameters passed into them
6. inspect `condition` expressions and environment names
7. inspect service connections and deployment task inputs

## Azure App Service deployment notes

For Azure App Service, a common minimal flow is:

1. build the app
2. create a zip package
3. publish it as a pipeline artifact
4. deploy it with `AzureWebApp@1`

You usually need:

- an Azure service connection in Azure DevOps
- an existing App Service
- the correct `appType`, such as `webApp` or `webAppLinux`

If you use deployment slots, the deployment stage can target a slot first and then swap.

Minimal slot example:

```yaml
- task: AzureWebApp@1
  inputs:
    azureSubscription: my-service-connection
    appType: webAppLinux
    appName: my-prod-app-service
    deployToSlotOrASE: true
    resourceGroupName: my-rg
    slotName: staging
    package: $(Pipeline.Workspace)/webapp/webapp.zip
```

If the deployment target is AWS instead of Azure, the AWS-specific pipeline tasks come from the [AWS Toolkit for Azure DevOps](https://marketplace.visualstudio.com/items?itemName=AmazonWebServices.aws-vsts-tools) extension.

## A common pattern for real projects

A maintainable setup often looks like this:

- one main pipeline file in the repo root or `.azure-pipelines/`
- one build template
- one deploy template
- one variable template per environment if needed
- one artifact produced once and reused everywhere

For example:

```text
.azure-pipelines/
  azure-pipelines.yml
  templates/
    build-dotnet.yml
    deploy-appservice.yml
  variables/
    dev.yml
    prod.yml
```

The entry pipeline stays readable while repeated details move into templates.

## Common mistakes

- rebuilding separately in each deployment stage
- mixing template parameters and runtime variables as if they resolved at the same time
- passing files with variables instead of artifacts
- putting too much logic into one giant script step
- hiding everything in templates until the main pipeline becomes hard to read
- assuming stages or jobs run in parallel without checking dependencies and agent limits
- deploying directly from a build job when you really need a deployment stage with environment controls

## Summary

For Azure DevOps YAML pipelines, common habits are:

- split the pipeline into clear stages
- let independent jobs run in parallel where it helps
- publish artifacts once and reuse them
- use output variables for small computed values
- use templates to remove repetition, either from the same repo or a shared one
- use pipeline resources when another pipeline should consume the build result
- keep deployment logic explicit, especially for Azure App Service

The result is a pipeline that is easier to review, easier to extend, and less likely to drift between environments.

