<!-- tags: helm, kubernetes, aks, eks, gateway-api, python, docker, kustomize, yaml -->
# Helm chart for a Python app on AKS and EKS

Minimal [Helm](https://helm.sh/docs/) chart structure for a Python Docker application with two services:

- `ui`: web frontend container
- `api`: Python API container

Traffic enters through [Gateway API](https://gateway-api.sigs.k8s.io/) and is split by path:

- `/` -> `ui`
- `/api` -> `api`

The same chart renders for [Azure AKS](https://learn.microsoft.com/azure/aks/what-is-aks) and [Amazon EKS](https://docs.aws.amazon.com/eks/latest/userguide/what-is-eks.html). The cluster-specific changes stay in [values files](https://helm.sh/docs/chart_template_guide/values_files/).

## Quick mental model

| Concept | Meaning | Practical rule |
|---|---|---|
| chart | package of templates, defaults, and metadata | one chart can render the full app set |
| values | environment-specific input data | AKS and EKS differences stay here |
| template | parameterized Kubernetes manifest | one template expands into concrete YAML during render |
| release | installed chart instance in a cluster | the same chart can be installed multiple times with different names or values |
| Gateway | traffic entry point owned by the cluster gateway controller | it exposes one hostname and listener set |
| HTTPRoute | application routing rules attached to a Gateway | it maps `/` and `/api` to different services |
| Kustomize overlay | patch layer over base YAML | it changes raw manifests without introducing a package format |

## Helm flow in one view

```mermaid
graph TD
    A[Chart.yaml + templates + values files] --> B[helm template or helm upgrade]
    B --> C[ConfigMap]
    B --> D[UI Deployment]
    B --> E[API Deployment]
    B --> F[UI Service]
    B --> G[API Service]
    B --> H[Gateway]
    B --> I[HTTPRoute]
    H --> I
    I --> J["/ -> ui service"]
    I --> K["/api -> api service"]
```

The important split is:

- **chart** defines object structure
- **values files** define environment-specific data
- **gateway controller in the cluster** provides the `GatewayClass`

[Helm templates](https://helm.sh/docs/chart_template_guide/getting_started/) use [Go templates](https://pkg.go.dev/text/template) with Helm functions and objects layered on top.

## Example application shape

Minimal repository layout:

```text
python-app/
  chart/
    Chart.yaml
    values.yaml
    values-aks.yaml
    values-eks.yaml
    templates/
      _helpers.tpl
      configmap.yaml
      deployment-ui.yaml
      deployment-api.yaml
      services.yaml
      gateway.yaml
```

Application assumptions:

- the `ui` container listens on port `8501`
- the `api` container listens on port `8000`
- the `ui` calls the API through `/api`
- the cluster already has Gateway API CRDs and a working `GatewayClass`

## 1. Chart metadata and default values

`[Chart.yaml](https://helm.sh/docs/topics/charts/#the-chart-file-structure)`

```yaml
apiVersion: v2
name: python-app
description: UI and API Python application with Gateway API routing
type: application
version: 0.1.0
appVersion: "1.0.0"
```

`Chart.yaml` is the chart identity file. In this example it declares:

- chart API format: `v2`
- chart package name: `python-app`
- chart package version: `0.1.0`
- application version label: `1.0.0`

The chart version tracks the chart package itself. The app version is metadata about the application image version or release line.

`[values.yaml](https://helm.sh/docs/chart_template_guide/values_files/)`

```yaml
nameOverride: ""

image:
  ui:
    repository: ghcr.io/example/python-ui
    tag: "1.0.0"
    pullPolicy: IfNotPresent
  api:
    repository: ghcr.io/example/python-api
    tag: "1.0.0"
    pullPolicy: IfNotPresent

replicaCount:
  ui: 2
  api: 1

service:
  ui:
    port: 80
    targetPort: 8501
  api:
    port: 80
    targetPort: 8000

config:
  ui:
    apiBaseUrl: /api
  api:
    appEnv: production
    logLevel: info

gateway:
  enabled: true
  className: azure-alb-external
  hostname: pyapp.example.com
  listener:
    name: http
    port: 80
```

`values.yaml` provides the default input data for the templates. In this example it defines:

- image repositories and tags for `ui` and `api`
- independent replica counts for both workloads
- Service ports and container target ports
- runtime configuration exposed through one ConfigMap
- Gateway API listener and hostname settings

`values-aks.yaml`

```yaml
gateway:
  className: azure-alb-external
  hostname: pyapp.aks.example.com

replicaCount:
  ui: 2
  api: 2
```

`values-eks.yaml`

```yaml
gateway:
  className: alb
  hostname: pyapp.eks.example.com

replicaCount:
  ui: 3
  api: 2
```

Those files keep the template logic unchanged while changing only:

- `gateway.className`
- hostname
- image tags if needed
- replica counts
- environment variables

This is the main Helm pattern in the example:

- keep Kubernetes object structure in templates
- keep cluster or environment differences in values files

AKS and EKS therefore reuse the same `Deployment`, `Service`, `Gateway`, and `HTTPRoute` templates.

## 2. Shared helpers

`templates/_helpers.tpl`

```gotemplate
{{- define "python-app.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{- define "python-app.fullname" -}}
{{- printf "%s-%s" .Release.Name (include "python-app.name" .) | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{- define "python-app.labels" -}}
app.kubernetes.io/name: {{ include "python-app.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ .Chart.Name }}-{{ .Chart.Version | replace "+" "_" }}
{{- end -}}
```

This helper file centralizes naming and labels so the same strings do not have to be repeated in every template. Helm commonly keeps reusable named templates in `_helpers.tpl`; the functions in this example come from the [template function list](https://helm.sh/docs/chart_template_guide/function_list/).

The three helpers here do different jobs:

- `python-app.name` resolves the base app name
- `python-app.fullname` builds a release-specific object name such as `demo-python-app`
- `python-app.labels` emits the common labels reused by all objects

That keeps object names consistent across `Deployment`, `Service`, `ConfigMap`, `Gateway`, and `HTTPRoute`.

## 3. Configuration

`templates/configmap.yaml`

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: {{ include "python-app.fullname" . }}-config
  labels:
    {{- include "python-app.labels" . | nindent 4 }}
data:
  UI_API_BASE_URL: {{ .Values.config.ui.apiBaseUrl | quote }}
  API_APP_ENV: {{ .Values.config.api.appEnv | quote }}
  API_LOG_LEVEL: {{ .Values.config.api.logLevel | quote }}
```

This keeps image content separate from runtime configuration through a [ConfigMap](https://kubernetes.io/docs/concepts/configuration/configmap/).

The example stores three non-secret settings:

- the path the UI uses to call the API
- the API environment name
- the API log level

The deployments then read those keys into container environment variables. Secret values such as passwords or tokens would normally move to a `Secret` instead of this `ConfigMap`.

## 4. UI and API workloads

`templates/deployment-ui.yaml`

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ include "python-app.fullname" . }}-ui
  labels:
    {{- include "python-app.labels" . | nindent 4 }}
    app.kubernetes.io/component: ui
spec:
  replicas: {{ .Values.replicaCount.ui }}
  selector:
    matchLabels:
      app.kubernetes.io/instance: {{ .Release.Name }}
      app.kubernetes.io/component: ui
  template:
    metadata:
      labels:
        app.kubernetes.io/instance: {{ .Release.Name }}
        app.kubernetes.io/component: ui
    spec:
      containers:
        - name: ui
          image: "{{ .Values.image.ui.repository }}:{{ .Values.image.ui.tag }}"
          imagePullPolicy: {{ .Values.image.ui.pullPolicy }}
          ports:
            - containerPort: {{ .Values.service.ui.targetPort }}
          env:
            - name: API_BASE_URL
              valueFrom:
                configMapKeyRef:
                  name: {{ include "python-app.fullname" . }}-config
                  key: UI_API_BASE_URL
```

This UI deployment example does four main things:

- creates `ui` pod replicas from `.Values.replicaCount.ui`
- pulls the UI image from the configured repository and tag
- exposes the UI container port
- injects the API base URL from the ConfigMap

`templates/deployment-api.yaml`

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ include "python-app.fullname" . }}-api
  labels:
    {{- include "python-app.labels" . | nindent 4 }}
    app.kubernetes.io/component: api
spec:
  replicas: {{ .Values.replicaCount.api }}
  selector:
    matchLabels:
      app.kubernetes.io/instance: {{ .Release.Name }}
      app.kubernetes.io/component: api
  template:
    metadata:
      labels:
        app.kubernetes.io/instance: {{ .Release.Name }}
        app.kubernetes.io/component: api
    spec:
      containers:
        - name: api
          image: "{{ .Values.image.api.repository }}:{{ .Values.image.api.tag }}"
          imagePullPolicy: {{ .Values.image.api.pullPolicy }}
          ports:
            - containerPort: {{ .Values.service.api.targetPort }}
          env:
            - name: APP_ENV
              valueFrom:
                configMapKeyRef:
                  name: {{ include "python-app.fullname" . }}-config
                  key: API_APP_ENV
            - name: LOG_LEVEL
              valueFrom:
                configMapKeyRef:
                  name: {{ include "python-app.fullname" . }}-config
                  key: API_LOG_LEVEL
```

Both workloads are standard [Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/). Replica count is now a values-driven variable:

- `.Values.replicaCount.ui`
- `.Values.replicaCount.api`

The API deployment follows the same pattern as the UI deployment, but injects API-specific settings. The template pair shows the usual Helm tradeoff:

- separate files keep each workload easy to read
- shared helpers keep naming and labels consistent
- values keep the repeated variable data outside the template body

## 5. Services

`templates/services.yaml`

```yaml
apiVersion: v1
kind: Service
metadata:
  name: {{ include "python-app.fullname" . }}-ui
  labels:
    {{- include "python-app.labels" . | nindent 4 }}
    app.kubernetes.io/component: ui
spec:
  selector:
    app.kubernetes.io/instance: {{ .Release.Name }}
    app.kubernetes.io/component: ui
  ports:
    - name: http
      port: {{ .Values.service.ui.port }}
      targetPort: {{ .Values.service.ui.targetPort }}
---
apiVersion: v1
kind: Service
metadata:
  name: {{ include "python-app.fullname" . }}-api
  labels:
    {{- include "python-app.labels" . | nindent 4 }}
    app.kubernetes.io/component: api
spec:
  selector:
    app.kubernetes.io/instance: {{ .Release.Name }}
    app.kubernetes.io/component: api
  ports:
    - name: http
      port: {{ .Values.service.api.port }}
      targetPort: {{ .Values.service.api.targetPort }}
```

The services provide stable backend names for [Gateway API](https://gateway-api.sigs.k8s.io/) routing through normal [Kubernetes Services](https://kubernetes.io/docs/concepts/services-networking/service/).

In this example:

- the `ui` Service forwards port `80` to container port `8501`
- the `api` Service forwards port `80` to container port `8000`

The route objects send traffic to Services, not directly to pods. That keeps routing stable while pods scale or restart behind the service selectors.

## 6. Gateway API objects

`templates/gateway.yaml`

```yaml
{{- if .Values.gateway.enabled }}
apiVersion: gateway.networking.k8s.io/v1
kind: Gateway
metadata:
  name: {{ include "python-app.fullname" . }}
  labels:
    {{- include "python-app.labels" . | nindent 4 }}
spec:
  gatewayClassName: {{ .Values.gateway.className }}
  listeners:
    - name: {{ .Values.gateway.listener.name }}
      protocol: HTTP
      port: {{ .Values.gateway.listener.port }}
      hostname: {{ .Values.gateway.hostname | quote }}
      allowedRoutes:
        namespaces:
          from: Same
---
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: {{ include "python-app.fullname" . }}
  labels:
    {{- include "python-app.labels" . | nindent 4 }}
spec:
  parentRefs:
    - name: {{ include "python-app.fullname" . }}
      sectionName: {{ .Values.gateway.listener.name }}
  hostnames:
    - {{ .Values.gateway.hostname | quote }}
  rules:
    - matches:
        - path:
            type: PathPrefix
            value: /api
      backendRefs:
        - name: {{ include "python-app.fullname" . }}-api
          port: {{ .Values.service.api.port }}
    - matches:
        - path:
            type: PathPrefix
            value: /
      backendRefs:
        - name: {{ include "python-app.fullname" . }}-ui
          port: {{ .Values.service.ui.port }}
{{- end }}
```

The chart does not create a `GatewayClass`. That class is supplied by the platform controller already installed in the cluster.

The two Gateway API objects split responsibilities:

- `Gateway` defines the listener, hostname, and gateway class
- `HTTPRoute` defines how request paths map to backend services

The rules in this example mean:

- requests to `/api` go to the API Service
- all other paths beginning with `/` go to the UI Service

That is a common shape for a frontend and backend served behind one hostname.

Platform examples from the surrounding AKS and EKS notes:

- AKS example `gatewayClassName`: `azure-alb-external`
- EKS example `gatewayClassName`: `alb`

## 7. Debug, render, and deploy commands

Check chart structure first with [`helm lint`](https://helm.sh/docs/helm/helm_lint/):

```bash
helm lint ./chart
```

This catches common chart problems such as invalid template syntax, missing values, or malformed chart metadata before anything is rendered or installed.

Render locally with [`helm template`](https://helm.sh/docs/helm/helm_template/):

```bash
helm template demo ./chart -f ./chart/values-aks.yaml
helm template demo ./chart -f ./chart/values-eks.yaml
```

Render with extra debug output:

```bash
helm template demo ./chart -f ./chart/values-aks.yaml --debug
```

That is the usual first step when a template does not expand as expected. It shows the rendered manifests together with more template evaluation context.

Install or upgrade on AKS with [`helm upgrade --install`](https://helm.sh/docs/helm/helm_upgrade/):

```bash
helm upgrade --install demo ./chart \
  --namespace apps \
  --create-namespace \
  -f ./chart/values-aks.yaml
```

Install or upgrade on EKS:

```bash
helm upgrade --install demo ./chart \
  --namespace apps \
  --create-namespace \
  -f ./chart/values-eks.yaml
```

Preview the release against the cluster without changing objects:

```bash
helm upgrade --install demo ./chart \
  --namespace apps \
  --create-namespace \
  -f ./chart/values-aks.yaml \
  --dry-run \
  --debug
```

That command is useful when the chart renders correctly locally but cluster-targeted values, naming, or object shape still need inspection before apply.

Inspect a deployed release:

```bash
helm list -n apps
helm status demo -n apps
helm get values demo -n apps
helm get manifest demo -n apps
```

Those commands answer different questions:

- `helm list` shows releases in the namespace
- `helm status` shows the current release state
- `helm get values` shows the values used for the deployed release
- `helm get manifest` shows the rendered manifests stored for that release

The chart package stays the same. The values file changes the rendered manifests.

The command examples show the normal Helm flow:

1. `helm lint` checks the chart structure
2. `helm template` or `helm upgrade --dry-run --debug` inspects what will be rendered
3. `helm upgrade --install` applies the release
4. `helm status` and `helm get ...` inspect the deployed release

## 8. Package the chart for a Helm repository

Create a packaged chart archive with [`helm package`](https://helm.sh/docs/helm/helm_package/):

```bash
mkdir -p ./dist
helm package ./chart --destination ./dist
```

That produces a versioned archive such as:

```text
dist/python-app-0.1.0.tgz
```

Inspect the packaged chart if needed:

```bash
helm show chart ./dist/python-app-0.1.0.tgz
helm show values ./dist/python-app-0.1.0.tgz
```

Those commands confirm the package metadata and the packaged default values without installing the chart.

If the repository is a static HTTP chart repository, generate or update the repository index with [`helm repo index`](https://helm.sh/docs/helm/helm_repo_index/):

```bash
helm repo index ./dist --url https://example.github.io/charts
```

That writes an `index.yaml` file beside the `.tgz` package. A minimal published chart repository therefore contains:

```text
dist/
  index.yaml
  python-app-0.1.0.tgz
```

Clients can then add and use that repository:

```bash
helm repo add example https://example.github.io/charts
helm repo update
helm search repo example
helm install demo example/python-app -n apps --create-namespace
```

In repository terms, the flow is:

- `helm package` creates the distributable chart archive
- `helm repo index` creates the repository metadata file
- the web server or static site serves both files
- clients run `helm repo add` and `helm install` against that repository

## Equivalent raw YAML and `kubectl kustomize`

The same application can be expressed without Helm by using [Kustomize](https://kustomize.io/) overlays over raw Kubernetes YAML:

```text
kustomize/
  base/
    kustomization.yaml
    configmap.yaml
    deployment-ui.yaml
    deployment-api.yaml
    services.yaml
    gateway.yaml
  overlays/
    aks/
      kustomization.yaml
      patch-gateway.yaml
      patch-replicas.yaml
    eks/
      kustomization.yaml
      patch-gateway.yaml
      patch-replicas.yaml
```

`base/kustomization.yaml`

```yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
namespace: apps
resources:
  - configmap.yaml
  - deployment-ui.yaml
  - deployment-api.yaml
  - services.yaml
  - gateway.yaml
```

The Kustomize base is the equivalent of the common Helm template set. It contains the shared manifests before AKS- or EKS-specific changes are applied.

`base/gateway.yaml`

```yaml
apiVersion: gateway.networking.k8s.io/v1
kind: Gateway
metadata:
  name: python-app
spec:
  gatewayClassName: placeholder
  listeners:
    - name: http
      protocol: HTTP
      port: 80
      hostname: placeholder.example.com
      allowedRoutes:
        namespaces:
          from: Same
---
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: python-app
spec:
  parentRefs:
    - name: python-app
      sectionName: http
  hostnames:
    - placeholder.example.com
  rules:
    - matches:
        - path:
            type: PathPrefix
            value: /api
      backendRefs:
        - name: python-app-api
          port: 80
    - matches:
        - path:
            type: PathPrefix
            value: /
      backendRefs:
        - name: python-app-ui
          port: 80
```

The base Gateway manifest uses placeholder values because the environment-specific overlay patches those fields later.

`overlays/aks/kustomization.yaml`

```yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
resources:
  - ../../base
patchesStrategicMerge:
  - patch-gateway.yaml
  - patch-replicas.yaml
```

This overlay says:

- start from the common base
- patch gateway-specific values for AKS
- patch replica counts for AKS

`overlays/aks/patch-gateway.yaml`

```yaml
apiVersion: gateway.networking.k8s.io/v1
kind: Gateway
metadata:
  name: python-app
spec:
  gatewayClassName: azure-alb-external
  listeners:
    - name: http
      hostname: pyapp.aks.example.com
---
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: python-app
spec:
  hostnames:
    - pyapp.aks.example.com
```

This patch changes only the fields that differ from the base:

- gateway class name
- hostname on the listener
- hostname on the route

`overlays/aks/patch-replicas.yaml`

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: python-app-ui
spec:
  replicas: 2
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: python-app-api
spec:
  replicas: 2
```

The replica patch is the Kustomize equivalent of Helm values for `replicaCount`.

`overlays/eks/patch-gateway.yaml`

```yaml
apiVersion: gateway.networking.k8s.io/v1
kind: Gateway
metadata:
  name: python-app
spec:
  gatewayClassName: alb
  listeners:
    - name: http
      hostname: pyapp.eks.example.com
---
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: python-app
spec:
  hostnames:
    - pyapp.eks.example.com
```

`overlays/eks/patch-replicas.yaml`

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: python-app-ui
spec:
  replicas: 3
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: python-app-api
spec:
  replicas: 2
```

Render or apply with [`kubectl kustomize`](https://kubernetes.io/docs/reference/kubectl/generated/kubectl_kustomize/) and [`kubectl apply -k`](https://kubernetes.io/docs/tasks/manage-kubernetes-objects/kustomization/):

```bash
kubectl kustomize overlays/aks
kubectl apply -k overlays/aks

kubectl kustomize overlays/eks
kubectl apply -k overlays/eks
```

This path keeps the manifests explicit and patch-oriented. The operational difference from Helm is that Kustomize does not define chart metadata, release state, or template functions. It starts from raw YAML and applies overlays to it.

## Helm vs raw YAML vs Kustomize

| Approach | Main unit | Variable mechanism | AKS/EKS change point | Operational shape |
|---|---|---|---|---|
| raw YAML | one manifest file per object | manual edits or duplicate files | copy and edit manifests | explicit but repetitive |
| Kustomize | base manifests plus overlays | patches and generated config | overlay patches | no chart package, patch-oriented |
| Helm | chart plus values files | templating and values | values files | packaged release model |

Equivalent difference in this example:

- **raw YAML** duplicates `Gateway`, `HTTPRoute`, and replica settings per environment
- **Kustomize** keeps a common base and patches AKS and EKS differences
- **Helm** keeps one template set and injects AKS and EKS data through values

## Main boundaries

The example stays smaller when these boundaries remain separate:

- **image build**: Dockerfile and CI pipeline
- **chart**: Kubernetes object structure
- **values files**: replica counts, image tags, hostnames, gateway class names
- **cluster platform**: Gateway controller and `GatewayClass`

That separation is the main reason the same chart can target both AKS and EKS without changing template structure.