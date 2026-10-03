<!-- tags: azure, python, rag, ai-search, fastapi -->
# RAG with Azure AI Search Index, Blob Storage, and Python

This layout connects five Azure pieces into one retrieval API:

- [Azure Blob Storage](https://learn.microsoft.com/azure/storage/blobs/storage-blobs-introduction) holds the source documents
- [Azure AI Search](https://learn.microsoft.com/azure/search/search-what-is-azure-search) scans the blob container with a [blob indexer](https://learn.microsoft.com/azure/search/search-how-to-index-azure-blob-storage)
- an [Azure OpenAI embedding skill](https://learn.microsoft.com/azure/search/cognitive-search-skill-azure-openai-embedding) writes vectors into the search index
- [Azure AI Foundry](https://learn.microsoft.com/azure/ai-foundry/what-is-azure-ai-foundry) / [Azure OpenAI](https://learn.microsoft.com/azure/ai-services/openai/overview) model deployments provide chat and embeddings
- a small Python API retrieves search hits and sends grounded prompts to the chat model

The Python service uses a small custom agent-style loop instead of a hosted agent runtime. The loop stays explicit:

1. receive a question
2. embed the question
3. retrieve matching documents from Azure AI Search
4. send the retrieved context to the chat model
5. return the answer and citations

```mermaid
flowchart LR
    U[Client] --> API[FastAPI chat API]
    API --> KV[Key Vault]
    API --> EMB[Embedding deployment]
    API --> S[Azure AI Search index]
    S --> IDX[Indexer + skillset]
    IDX --> B[(Blob container)]
    API --> GPT[Chat deployment]
    GPT --> API
```

## How to study this example

This page combines one runnable base path with several later extensions. Reading it in that order makes the moving parts easier to separate.

Suggested sequence:

1. read **Core model**
2. create the Azure resources and Search objects
3. run the stateless Python API
4. test `/chat` end to end
5. add session history with PostgreSQL
6. add Entra ID bearer-token authentication
7. add container packaging and deployment

The first complete working shape is the **stateless** API:

- Blob Storage holds documents
- Azure AI Search builds the retrieval index
- the Python API answers grounded questions
- no per-user conversation history is stored yet

Everything after **Extending the API with per-user chat session history** is an application extension rather than a requirement for the first RAG flow.

### What this post assumes

The sample is easier to follow when these pieces are already familiar at a basic level:

- Azure CLI login and subscription selection
- Blob containers and uploaded files in Azure Storage
- Python virtual environments and FastAPI
- JSON request and response structure

It does **not** assume prior Azure AI Search knowledge. The Search sections explain the service, index, data source, skillset, and indexer as separate objects because that distinction is usually the first point of confusion.

### Core path vs optional extensions

| Stage | Included in the smallest working sample | Added later in this post |
|---|---|---|
| Blob document source | yes | |
| Azure AI Search index, skillset, and indexer | yes | |
| Azure OpenAI chat and embeddings | yes | |
| FastAPI `/chat` endpoint | yes | |
| Per-user session history | | yes |
| PostgreSQL persistence | | yes |
| Entra ID bearer-token validation | | yes |
| Container packaging and deployment | | yes |

If the goal is to understand one end-to-end RAG request first, stop after **Local run** and test the stateless API. Then layer in the later sections one at a time.

### Terms used throughout the post

| Term | Meaning in this post |
|---|---|
| document source | the original files in Blob Storage |
| index document | the searchable record written into Azure AI Search |
| embedding | the numeric vector generated from text |
| retrieval | the step that searches the Azure AI Search index for relevant content |
| grounding context | the retrieved text sent to the chat model with the user question |
| session history | prior user and assistant turns stored for conversation continuity |
| deployment | the named Azure OpenAI model endpoint used by code or Search skills |

## Core model

This post keeps the search document shape intentionally small: one extracted search document per blob, with one embedding vector for the extracted text content.

That choice keeps the ingestion path readable:

- Blob Storage remains the only document source
- Azure AI Search owns extraction, indexing, and retrieval storage
- the Python service stays focused on retrieval and answer generation
- [Azure Key Vault](https://learn.microsoft.com/azure/key-vault/general/overview) centralizes runtime settings so the app does not carry service keys in local files or container image layers

| Component | Responsibility | Main output |
|---|---|---|
| Blob container | source files such as PDF, Markdown, text, DOCX | blobs under `docs/` |
| Search data source | connects Azure AI Search to Blob Storage | searchable source binding |
| Search skillset | generates an embedding for extracted blob content | `content_vector` |
| Search indexer | reads blobs, extracts text, applies the skillset, writes index documents | populated `rag-documents` index |
| Search index | stores text, metadata, and vectors | retrieval surface |
| FastAPI service | embeds questions, queries the index, calls chat completion | `/chat` API |
| Key Vault | stores endpoints, keys, deployment names, and app config | runtime configuration |

### End-to-end flow

1. upload documents into a blob container
2. Azure AI Search indexer extracts `content` and metadata from each blob
3. the skillset generates `content_vector` from the extracted text
4. the Python API reads its settings from Key Vault
5. the API embeds the user question with the same embedding deployment
6. the API runs hybrid retrieval against the search index
7. the API sends the question plus retrieved context to the chat deployment
8. the API returns the answer and the source paths used as citations

The workflow can be summarized as follows:

```mermaid
flowchart LR
    A[Source documents] --> B[Blob Storage]
    B --> C[Indexer]
    C --> D[Skillset]
    D --> E[Search index]
    F[User question] --> G[Python API]
    G --> H[Embed question]
    H --> E
    E --> I[Hybrid retrieval]
    I --> G
    G --> J[Chat deployment]
    J --> K[Answer with citations]
```

This minimal shape keeps one search record per source blob. A chunked variant adds a [text split skill](https://learn.microsoft.com/azure/search/cognitive-search-skill-textsplit) and index projections, but the runtime API contract remains the same: retrieve records, build context, answer, and return citations.

The main reason for this split is responsibility separation:

- Storage is the system of record for source files
- Search is the retrieval system of record for extracted text and vectors
- the API is the orchestration layer for query-time grounding
- the chat model only sees the small context window selected at retrieval time

## Azure resources

The command set below creates:

- one resource group
- one storage account and blob container
- one Azure AI Search service
- one Key Vault
- one [Azure Container Registry](https://learn.microsoft.com/azure/container-registry/container-registry-intro)
- optionally, one [Log Analytics workspace](https://learn.microsoft.com/azure/azure-monitor/logs/log-analytics-workspace-overview) for the Container Apps path
- optionally, one [Azure Container Apps environment](https://learn.microsoft.com/azure/container-apps/environment) for the Container Apps path
- one Azure OpenAI resource that backs the Foundry model deployments

The examples use Bash syntax for Git Bash on Windows.

This resource set is deliberately broader than the pure local prototype because the final deployment path needs both build and runtime infrastructure:

- Storage and Search cover document ingestion and retrieval
- Key Vault stores the runtime contract used by the API, including service endpoints, deployment names, index names, and credentials, so those values do not have to live in local files or container image layers
- ACR covers image packaging for the containerized API
- Log Analytics gives the optional Container Apps environment a diagnostics sink
- the Azure OpenAI resource provides the model deployments used by both indexing and chat

The Key Vault entry is not only about secret storage. In this sample, it is the single runtime configuration source that the API reads when it starts. That includes secret values such as API keys and non-secret values such as deployment and index names, so the application resolves one consistent configuration shape at runtime.

An identity-based variant is also possible. When the API runs on Azure, a managed identity can read Key Vault without embedding separate service credentials into the application configuration. For Azure services that accept Microsoft Entra tokens directly, managed identity can also replace additional stored credentials. The current post keeps the explicit Key Vault-based runtime contract throughout the example, so the hosted API still reads its resolved settings from the vault even when the host itself authenticates to Key Vault through managed identity.

The article shows two later hosting options for the same container image: App Service and Container Apps. If only the App Service path is used, the Log Analytics workspace, `az containerapp env create`, and the Container Apps environment can be skipped.

### Common variables

These variables give every later command one stable naming contract. The `SUFFIX` keeps globally unique resource names predictable, which matters for storage accounts, search services, registries, and public resource namespaces.

```bash
LOCATION="westeurope"
SUFFIX="ragdemo001"

RG="rg-rag-${SUFFIX}"
STORAGE_ACCOUNT="strag${SUFFIX}"
BLOB_CONTAINER="docs"

SEARCH_SERVICE="srch-rag-${SUFFIX}"
SEARCH_INDEX="rag-documents"
SEARCH_DATASOURCE="blob-docs-datasource"
SEARCH_SKILLSET="rag-documents-skillset"
SEARCH_INDEXER="rag-documents-indexer"
SEARCH_API_VERSION="2024-07-01"

KEY_VAULT="kv-rag-${SUFFIX}"

OPENAI_ACCOUNT="aoai-rag-${SUFFIX}"
CHAT_DEPLOYMENT="gpt-5-chat"
EMBEDDING_DEPLOYMENT="text-embedding-3-large"
OPENAI_API_VERSION="2024-10-21"

ACR_NAME="acrrag${SUFFIX}"
LAW_NAME="log-rag-${SUFFIX}"
ACA_ENV="aca-env-rag-${SUFFIX}"
APP_NAME="rag-api-${SUFFIX}"
IMAGE_NAME="rag-api:2026-11-10"
```

`ACR_NAME` and `IMAGE_NAME` belong to the shared containerized API path. `ACA_ENV` and `APP_NAME` are only used by the later Container Apps deployment branch. The Python application is packaged as a Docker image, pushed to Azure Container Registry, and then pulled by the chosen Azure host during deployment. In this sample, ACR is the private image store that sits between the image build step and the running API container.

### Azure login and extensions

This step establishes the Azure CLI context before any resource creation. The `search` extension is used for the Search commands below. The `containerapp` extension is only needed when following the later Container Apps deployment path.

```bash
az login
az account set --subscription "<subscription-id>"
az extension add --name search --upgrade
az extension add --name containerapp --upgrade
```

### Resource group, storage, search, vault, registry, and optional Container Apps environment

This block builds the platform foundation first:

- the resource group is the lifecycle boundary for the whole sample
- the storage account and blob container hold the source documents
- the search service stores the retrieval index and runs the indexer
- Key Vault stores runtime configuration and secrets
- ACR stores the API container image
- Log Analytics provides the log sink required by the optional Container Apps environment
- the Container Apps environment is only needed for the later Container Apps deployment path

The SKUs stay on the smaller side because the sample is shaped for one service, one search index, and a small document corpus.

For a first Azure AI Search setup, it helps to separate the service from the objects inside it:

- `az search service create` creates the search service itself
- that service starts empty
- the index, data source, skillset, and indexer are created later inside that service

So after this block finishes, the Search service exists but it still has no retrieval schema and no indexed content.

The initial resource topology looks like this:

```mermaid
flowchart TB
    RG["$RG<br/>Resource group"]

    SA["$STORAGE_ACCOUNT<br/>Storage account<br/>Blob container: $BLOB_CONTAINER"]
    SRCH["$SEARCH_SERVICE<br/>Azure AI Search service"]
    KV["$KEY_VAULT<br/>Key Vault"]
    ACR["$ACR_NAME<br/>Azure Container Registry"]
    LAW["$LAW_NAME<br/>Log Analytics workspace"]
    ACA["$ACA_ENV<br/>Azure Container Apps environment"]
    APP["$APP_NAME<br/>Containerized Python API"]
    AOAI["$OPENAI_ACCOUNT<br/>Azure OpenAI resource"]

    RG --> SA
    RG --> SRCH
    RG --> KV
    RG --> ACR
    RG --> LAW
    RG --> ACA
    RG --> AOAI

    SA --> SRCH
    LAW --> ACA
    ACR --> APP
    ACA --> APP
    KV --> APP
    SRCH --> APP
    AOAI --> APP
```

```bash
az group create --name "$RG" --location "$LOCATION"

az storage account create \
  --name "$STORAGE_ACCOUNT" \
  --resource-group "$RG" \
  --location "$LOCATION" \
  --sku Standard_LRS \
  --kind StorageV2

az storage container create \
  --account-name "$STORAGE_ACCOUNT" \
  --name "$BLOB_CONTAINER" \
  --auth-mode login

az search service create \
  --name "$SEARCH_SERVICE" \
  --resource-group "$RG" \
  --location "$LOCATION" \
  --sku basic

az keyvault create \
  --name "$KEY_VAULT" \
  --resource-group "$RG" \
  --location "$LOCATION" \
  --enable-rbac-authorization true

az acr create \
  --name "$ACR_NAME" \
  --resource-group "$RG" \
  --location "$LOCATION" \
  --sku Basic \
  --admin-enabled true
```

The next two resources are only needed for the later Container Apps deployment path. If the application will be deployed only to App Service, skip this block.

```bash

az monitor log-analytics workspace create \
  --resource-group "$RG" \
  --workspace-name "$LAW_NAME" \
  --location "$LOCATION"

LAW_ID=$(az monitor log-analytics workspace show \
  --resource-group "$RG" \
  --workspace-name "$LAW_NAME" \
  --query customerId -o tsv)

LAW_KEY=$(az monitor log-analytics workspace get-shared-keys \
  --resource-group "$RG" \
  --workspace-name "$LAW_NAME" \
  --query primarySharedKey -o tsv)

az containerapp env create \
  --name "$ACA_ENV" \
  --resource-group "$RG" \
  --location "$LOCATION" \
  --logs-workspace-id "$LAW_ID" \
  --logs-workspace-key "$LAW_KEY"
```

### Upload documents

The upload step seeds the corpus before search objects are created. That order makes the first indexer run meaningful because the source container already contains files to extract and embed. The blob indexer can extract text from the document types supported by [Azure AI Search indexers](https://learn.microsoft.com/azure/search/search-how-to-index-azure-blob-storage#supported-document-formats), including formats such as PDF, DOCX, PPTX, XLSX, HTML, XML, JSON, CSV, and plain text.

```bash
mkdir -p sample-docs
cp -r ./documents/. ./sample-docs/

az storage blob upload-batch \
  --account-name "$STORAGE_ACCOUNT" \
  --auth-mode login \
  --destination "$BLOB_CONTAINER" \
  --source ./sample-docs
```

### Model hosting for Foundry-connected deployments

The CLI layer below creates an Azure OpenAI resource and two model deployments. In a Foundry project, these deployments can be attached or consumed as the model endpoint contract for the application. The deployment management flow follows the Azure OpenAI resource model, while the broader project and model catalog experience can be managed from Azure AI Foundry.

Two separate deployments are used because retrieval and answer generation have different jobs:

- the chat deployment handles grounded answer generation
- the embedding deployment converts both indexed content and user questions into vectors in the same vector space

Using the same embedding deployment for indexing and querying is the key consistency rule. If the index is built with one embedding model and questions are embedded with another, nearest-neighbor retrieval no longer operates over a comparable vector space.

In URL terms, the Azure OpenAI resource gives the application one base endpoint such as:

```text
https://<openai-resource-name>.openai.azure.com/
```

The deployment names are then inserted into deployment-scoped API paths. For example:

```text
https://<openai-resource-name>.openai.azure.com/openai/deployments/<chat-deployment>/chat/completions?api-version=<api-version>
https://<openai-resource-name>.openai.azure.com/openai/deployments/<embedding-deployment>/embeddings?api-version=<api-version>
```

In this sample, `<openai-resource-name>` maps to `$OPENAI_ACCOUNT`, `<chat-deployment>` maps to `$CHAT_DEPLOYMENT`, and `<embedding-deployment>` maps to `$EMBEDDING_DEPLOYMENT`.

```bash
az cognitiveservices account create \
  --name "$OPENAI_ACCOUNT" \
  --resource-group "$RG" \
  --location "$LOCATION" \
  --kind OpenAI \
  --sku S0 \
  --yes
```

Chat deployment:

```bash
az cognitiveservices account deployment create \
  --resource-group "$RG" \
  --name "$OPENAI_ACCOUNT" \
  --deployment-name "$CHAT_DEPLOYMENT" \
  --model-format OpenAI \
  --model-name gpt-5 \
  --model-version "<gpt-5-version>" \
  --sku-name Standard \
  --sku-capacity 30
```

Embedding deployment:

```bash
az cognitiveservices account deployment create \
  --resource-group "$RG" \
  --name "$OPENAI_ACCOUNT" \
  --deployment-name "$EMBEDDING_DEPLOYMENT" \
  --model-format OpenAI \
  --model-name text-embedding-3-large \
  --model-version "<embedding-model-version>" \
  --sku-name Standard \
  --sku-capacity 30
```

The exact model versions vary by region and tenant.

The sample names the deployments explicitly so the later skillset and Python code can refer to stable deployment identifiers rather than model catalog labels.

### Keys, endpoints, and Key Vault secrets

This block collects the configuration values that later steps need and moves the runtime values into Key Vault. That split keeps setup-time credentials separate from runtime configuration:

- the storage connection string is used by the search data source definition
- the search admin key is used only to create and update search objects
- the search query key is a narrower credential for the running API
- the OpenAI endpoint and key are used by both the search skillset and the Python application
- deployment names and index names are stored as configuration values alongside the secrets so the application reads one consistent configuration source

```bash
STORAGE_CONNECTION_STRING=$(az storage account show-connection-string \
  --name "$STORAGE_ACCOUNT" \
  --resource-group "$RG" \
  --query connectionString -o tsv)

SEARCH_ADMIN_KEY=$(az search admin-key show \
  --resource-group "$RG" \
  --service-name "$SEARCH_SERVICE" \
  --query primaryKey -o tsv)

SEARCH_QUERY_KEY=$(az search query-key create \
  --resource-group "$RG" \
  --service-name "$SEARCH_SERVICE" \
  --name "rag-api-query-key" \
  --query key -o tsv)

OPENAI_ENDPOINT=$(az cognitiveservices account show \
  --name "$OPENAI_ACCOUNT" \
  --resource-group "$RG" \
  --query properties.endpoint -o tsv)

OPENAI_KEY=$(az cognitiveservices account keys list \
  --name "$OPENAI_ACCOUNT" \
  --resource-group "$RG" \
  --query key1 -o tsv)

KEY_VAULT_URI=$(az keyvault show \
  --name "$KEY_VAULT" \
  --resource-group "$RG" \
  --query properties.vaultUri -o tsv)
```

Store runtime configuration:

```bash
az keyvault secret set --vault-name "$KEY_VAULT" --name openai-endpoint --value "$OPENAI_ENDPOINT"
az keyvault secret set --vault-name "$KEY_VAULT" --name openai-api-key --value "$OPENAI_KEY"
az keyvault secret set --vault-name "$KEY_VAULT" --name openai-api-version --value "$OPENAI_API_VERSION"
az keyvault secret set --vault-name "$KEY_VAULT" --name chat-deployment --value "$CHAT_DEPLOYMENT"
az keyvault secret set --vault-name "$KEY_VAULT" --name embedding-deployment --value "$EMBEDDING_DEPLOYMENT"

az keyvault secret set --vault-name "$KEY_VAULT" --name search-endpoint --value "https://${SEARCH_SERVICE}.search.windows.net"
az keyvault secret set --vault-name "$KEY_VAULT" --name search-query-key --value "$SEARCH_QUERY_KEY"
az keyvault secret set --vault-name "$KEY_VAULT" --name search-index-name --value "$SEARCH_INDEX"
```

The search admin key is only needed for index management in the setup phase. The runtime API below uses the query key from Key Vault.

That separation reduces the blast radius of the deployed API identity and configuration. The application can query the index without holding the broader admin credential that can mutate indexes, skillsets, or indexers.

For a first read of the Search security model:

- the **admin key** is the management credential for creating and changing search objects
- the **query key** is the read-oriented credential for searching an existing index

That is why the setup steps below use the admin key, while the FastAPI application only stores and uses the query key.

For orientation, the resolved values look roughly like this:

```text
KEY_VAULT_URI=https://<key-vault-name>.vault.azure.net/

openai-endpoint=https://<openai-resource-name>.openai.azure.com/
openai-api-key=<openai-api-key>
openai-api-version=<openai-api-version>
chat-deployment=<chat-deployment-name>
embedding-deployment=<embedding-deployment-name>

search-endpoint=https://<search-service-name>.search.windows.net
search-query-key=<search-query-key>
search-index-name=<search-index-name>

SEARCH_ADMIN_KEY=<search-admin-key>
STORAGE_CONNECTION_STRING=DefaultEndpointsProtocol=https;AccountName=<storage-account>;AccountKey=<storage-account-key>;EndpointSuffix=core.windows.net
```

The placeholder format is the important part here: endpoints are normal HTTPS URLs, deployment names and index names are plain strings, and the keys and connection string are opaque credential values returned by Azure.

## Search objects

The index stores extracted content, blob metadata, and one vector field.

The four search objects each own one piece of the ingestion path:

- the index defines the retrieval schema
- the data source tells Search where the blobs live
- the skillset enriches extracted content with embeddings
- the indexer coordinates extraction, enrichment, and writes into the index

### Quick mental model

For someone new to Azure AI Search, the easiest way to read the flow is:

1. **service**: the Azure AI Search instance that hosts everything
2. **index**: the searchable table-like structure that will hold the final documents
3. **data source**: the pointer to Blob Storage
4. **skillset**: the enrichment pipeline that adds embeddings
5. **indexer**: the worker that reads from the data source, applies the skillset, and writes into the index

In other words:

```text
Blob container -> data source -> indexer -> skillset -> search index
```

At query time, the Python API does not talk to the data source, skillset, or indexer. It only talks to the search index.

### Search index definition

The index schema stays minimal on purpose:

- `id` provides a stable document key
- `title` and `source_path` support citations and simple filtering
- `content` stores the extracted searchable text
- `metadata_storage_last_modified` supports operational filtering or sorting
- `content_vector` stores the embedding used for vector retrieval

The `3072` vector dimension matches the example `text-embedding-3-large` deployment. The vector field dimension has to match the actual embedding output size. The vector configuration follows the [Azure AI Search vector field and vector search model](https://learn.microsoft.com/azure/search/vector-search-how-to-create-index).

For a first mental model, an index in Azure AI Search is close to a purpose-built search schema. It is not the original blob file and it is not just an automatic mirror of Blob Storage. It is the structured searchable representation that the indexer writes into.

That means:

- blob files remain in Storage
- extracted text and searchable metadata are stored in the Search index
- vector retrieval runs against the vector field in the index, not against the original files in Blob Storage

Create a local payload file:

```bash
mkdir -p infra/search

cat > infra/search/index.json <<'EOF'
{
  "name": "rag-documents",
  "fields": [
    {
      "name": "id",
      "type": "Edm.String",
      "key": true,
      "searchable": false,
      "filterable": true,
      "sortable": true
    },
    {
      "name": "title",
      "type": "Edm.String",
      "searchable": true
    },
    {
      "name": "source_path",
      "type": "Edm.String",
      "searchable": true,
      "filterable": true
    },
    {
      "name": "content",
      "type": "Edm.String",
      "searchable": true
    },
    {
      "name": "metadata_storage_last_modified",
      "type": "Edm.DateTimeOffset",
      "filterable": true,
      "sortable": true
    },
    {
      "name": "content_vector",
      "type": "Collection(Edm.Single)",
      "searchable": true,
      "dimensions": 3072,
      "vectorSearchProfile": "rag-vector-profile"
    }
  ],
  "vectorSearch": {
    "algorithms": [
      {
        "name": "rag-hnsw",
        "kind": "hnsw"
      }
    ],
    "profiles": [
      {
        "name": "rag-vector-profile",
        "algorithm": "rag-hnsw"
      }
    ]
  }
}
EOF
```

Create the index:

```bash
az rest \
  --method PUT \
  --url "https://${SEARCH_SERVICE}.search.windows.net/indexes/${SEARCH_INDEX}?api-version=${SEARCH_API_VERSION}" \
  --headers "Content-Type=application/json" "api-key=${SEARCH_ADMIN_KEY}" \
  --body @infra/search/index.json
```

After this step, the schema exists but the index is still empty. Documents only appear after the data source, skillset, and indexer are created and the indexer runs.

### Data source

The data source object connects the search service to the blob container. It does not define how extraction works; it only defines where the source documents are located and how the service authenticates to read them. In Azure AI Search terminology, the data source is the source-system binding and the indexer is the execution layer.

For a beginner, the most important distinction is that the data source does not copy data by itself. It only tells the search service:

- which storage account and container to read
- how to authenticate to that container
- which source collection should be scanned

Nothing is indexed yet when only the data source exists.

```bash
cat > infra/search/datasource.json <<'EOF'
{
  "name": "blob-docs-datasource",
  "type": "azureblob",
  "credentials": {
    "connectionString": "__STORAGE_CONNECTION_STRING__"
  },
  "container": {
    "name": "docs"
  }
}
EOF

sed "s|__STORAGE_CONNECTION_STRING__|${STORAGE_CONNECTION_STRING}|g" \
  infra/search/datasource.json > infra/search/datasource.rendered.json

az rest \
  --method PUT \
  --url "https://${SEARCH_SERVICE}.search.windows.net/datasources/${SEARCH_DATASOURCE}?api-version=${SEARCH_API_VERSION}" \
  --headers "Content-Type=application/json" "api-key=${SEARCH_ADMIN_KEY}" \
  --body @infra/search/datasource.rendered.json
```

After this step, Azure AI Search knows where the source documents live, but it still has not read them into the index.

### Skillset

The skillset embeds the extracted blob text into `content_vector`.

This is the [AI enrichment](https://learn.microsoft.com/azure/search/cognitive-search-concept-intro) step. The search indexer first extracts text from each supported blob, then the embedding skill converts that extracted text into a vector that is written into the index.

The skill context is `/document`, which keeps this sample at one embedding per extracted document. A chunked design would add a split step and change the context to the chunk level.

This is the point where Azure AI Search moves beyond plain keyword indexing. Without the skillset, the index could still hold extracted text for lexical search. With the embedding skill, the index also gets vector data that the query path can use for semantic nearest-neighbor retrieval.

In this sample, the skillset is small:

- input: extracted document text from `/document/content`
- transformation: embedding generation through the Azure OpenAI deployment
- output: the vector written into `content_vector`
- authentication in this first version: explicit Azure OpenAI API key

```bash
cat > infra/search/skillset.json <<'EOF'
{
  "name": "rag-documents-skillset",
  "skills": [
    {
      "@odata.type": "#Microsoft.Skills.Text.AzureOpenAIEmbeddingSkill",
      "name": "#embed-document",
      "description": "Generate one embedding per extracted blob document.",
      "context": "/document",
      "resourceUri": "__OPENAI_ENDPOINT__",
      "deploymentId": "__EMBEDDING_DEPLOYMENT__",
      "modelName": "text-embedding-3-large",
      "dimensions": 3072,
      "apiKey": "__OPENAI_KEY__",
      "inputs": [
        {
          "name": "text",
          "source": "/document/content"
        }
      ],
      "outputs": [
        {
          "name": "embedding",
          "targetName": "content_vector"
        }
      ]
    }
  ]
}
EOF

sed \
  -e "s|__OPENAI_ENDPOINT__|${OPENAI_ENDPOINT}|g" \
  -e "s|__EMBEDDING_DEPLOYMENT__|${EMBEDDING_DEPLOYMENT}|g" \
  -e "s|__OPENAI_KEY__|${OPENAI_KEY}|g" \
  infra/search/skillset.json > infra/search/skillset.rendered.json

az rest \
  --method PUT \
  --url "https://${SEARCH_SERVICE}.search.windows.net/skillsets/${SEARCH_SKILLSET}?api-version=${SEARCH_API_VERSION}" \
  --headers "Content-Type=application/json" "api-key=${SEARCH_ADMIN_KEY}" \
  --body @infra/search/skillset.rendered.json
```

The `apiKey` field in the skill definition is the explicit configuration path used in this sample. An identity-based variant is also possible: Azure AI Search can call the Azure OpenAI embedding deployment through a managed identity instead of a stored key, as long as the search service identity is enabled and granted the required permission on the Azure OpenAI resource. In that model, the skill authentication moves from an embedded key value to an Azure identity and role assignment. This post keeps the key-based form because it makes the first end-to-end wiring visible in one place.

After this step, the enrichment pipeline exists, but it still does nothing until an indexer invokes it.

### Indexer

The indexer ties the previous objects together:

- it reads from the blob data source
- it writes into the target index
- it invokes the skillset during ingestion
- it maps storage metadata into the index schema

The `base64Encode` mapping on `metadata_storage_path` gives the sample a stable key derived from the blob path while staying in the string format expected by the search index.

As written, the sample indexer runs on demand. That means new or changed blobs are picked up when the indexer is run again. A scheduled refresh can be added when the retrieval corpus should rescan automatically.

For a newcomer, the indexer is the operational step that makes the rest of the setup real. Before the indexer runs:

- the source is defined
- the schema is defined
- the enrichment pipeline is defined
- but the index can still be empty

When the indexer runs, Azure AI Search performs the full ingestion path:

1. read blobs from the data source
2. extract supported text and metadata
3. invoke the skillset
4. map source fields into index fields
5. write the final documents into the search index

```bash
cat > infra/search/indexer.json <<'EOF'
{
  "name": "rag-documents-indexer",
  "dataSourceName": "blob-docs-datasource",
  "targetIndexName": "rag-documents",
  "skillsetName": "rag-documents-skillset",
  "fieldMappings": [
    {
      "sourceFieldName": "metadata_storage_path",
      "targetFieldName": "id",
      "mappingFunction": {
        "name": "base64Encode"
      }
    },
    {
      "sourceFieldName": "metadata_storage_name",
      "targetFieldName": "title"
    },
    {
      "sourceFieldName": "metadata_storage_path",
      "targetFieldName": "source_path"
    }
  ],
  "outputFieldMappings": [
    {
      "sourceFieldName": "/document/content_vector",
      "targetFieldName": "content_vector"
    }
  ],
  "parameters": {
    "configuration": {
      "dataToExtract": "contentAndMetadata",
      "parsingMode": "default"
    }
  }
}
EOF

az rest \
  --method PUT \
  --url "https://${SEARCH_SERVICE}.search.windows.net/indexers/${SEARCH_INDEXER}?api-version=${SEARCH_API_VERSION}" \
  --headers "Content-Type=application/json" "api-key=${SEARCH_ADMIN_KEY}" \
  --body @infra/search/indexer.json

az rest \
  --method POST \
  --url "https://${SEARCH_SERVICE}.search.windows.net/indexers/${SEARCH_INDEXER}/run?api-version=${SEARCH_API_VERSION}" \
  --headers "api-key=${SEARCH_ADMIN_KEY}"
```

The important part of `indexer.json` is that it does not redefine the earlier objects. It connects them by name:

- `"dataSourceName": "blob-docs-datasource"` points to the data source created earlier, which tells Search which blob container to read
- `"targetIndexName": "rag-documents"` points to the index created earlier, which defines the final searchable schema
- `"skillsetName": "rag-documents-skillset"` points to the skillset created earlier, which generates the embedding vector during ingestion

The mapping arrays connect source-side fields to index-side fields:

- `fieldMappings` moves extracted blob metadata such as `metadata_storage_name` and `metadata_storage_path` into index fields such as `title`, `source_path`, and `id`
- `outputFieldMappings` takes the skill output from `/document/content_vector` and writes it into the index field `content_vector`

Read as one connected flow, this indexer says: read from `blob-docs-datasource`, enrich with `rag-documents-skillset`, then write the final document into `rag-documents`.

```mermaid
flowchart LR
    DS["blob-docs-datasource<br/>Data source"]
    IXR["rag-documents-indexer<br/>Indexer"]
    SK["rag-documents-skillset<br/>Skillset"]
    IDX["rag-documents<br/>Search index"]

    DS --> IXR
    IXR --> SK
    SK --> IXR
    IXR --> IDX
```

After that run completes successfully, the Python API can retrieve from the `rag-documents` index.

Check indexer status:

```bash
az rest \
  --method GET \
  --url "https://${SEARCH_SERVICE}.search.windows.net/indexers/${SEARCH_INDEXER}/status?api-version=${SEARCH_API_VERSION}" \
  --headers "api-key=${SEARCH_ADMIN_KEY}"
```

### Optional scheduled re-indexing

Azure AI Search indexers can also run on a schedule instead of only on manual execution. Add a `schedule` block to the indexer definition when the blob container should be rescanned automatically.

Example with a 15-minute interval:

```json
"schedule": {
  "interval": "PT15M"
}
```

That block can be added beside `parameters` in `indexer.json`:

```json
{
  "name": "rag-documents-indexer",
  "dataSourceName": "blob-docs-datasource",
  "targetIndexName": "rag-documents",
  "skillsetName": "rag-documents-skillset",
  "schedule": {
    "interval": "PT15M"
  },
  "fieldMappings": [
    ...
  ],
  "outputFieldMappings": [
    ...
  ],
  "parameters": {
    "configuration": {
      "dataToExtract": "contentAndMetadata",
      "parsingMode": "default"
    }
  }
}
```

With that schedule in place, the indexer checks the blob container on the configured interval and reprocesses changed blobs. The scheduled option is documented in the [Azure AI Search indexer scheduling model](https://learn.microsoft.com/azure/search/search-howto-schedule-indexers).

The scheduled indexer does not change the query path. It only changes how the retrieval corpus is refreshed. The FastAPI service continues to query the same index name with the same search client.

### Blob change and deletion lifecycle

For a complete operational picture, three blob changes matter:

- a new blob is added
- an existing blob is updated
- an existing blob is deleted

With the on-demand or scheduled indexer shown above:

- new blobs are picked up on the next indexer run
- changed blobs are reprocessed on the next indexer run
- deleted blobs require an explicit deletion handling strategy if the index should remove the corresponding search documents

The sample above covers create and update flow. For deletion flow, add the deletion-detection pattern documented in [Azure AI Search indexer change and delete detection](https://learn.microsoft.com/azure/search/search-how-to-index-azure-blob-changed-deleted). Without that, a blob removed from Storage can leave an older document behind in the search index.

### When to move from one blob record to chunked indexing

The one-record-per-blob shape works for learning the object model and for small source files. It becomes less accurate when one source file is long enough that the most relevant answer is only in one section of that file.

The typical transition point is:

- one blob contains many topics
- the extracted `content` field becomes large
- retrieval should return only the relevant section rather than the whole document

At that point, move from document-level embeddings to chunk-level embeddings by adding a [Text Split skill](https://learn.microsoft.com/azure/search/cognitive-search-skill-textsplit) and projecting chunks into the index. The query path in Python stays conceptually the same, but the retrieved units become chunks rather than whole files.

The logical shape changes like this:

```mermaid
flowchart LR
    DOC["One blob document<br/>for example: handbook.pdf"]
    IDXR["rag-documents-indexer<br/>Indexer"]
    SPLIT["Text Split skill<br/>chunk 1 / chunk 2 / chunk 3"]
    EMBED["Embedding skill<br/>one vector per chunk"]
    PROJ["Index projections<br/>map chunk outputs"]
    IDX["Chunk-level search index<br/>many records from one source document"]
    API["Python API query path<br/>retrieve chunks, build context, answer"]

    DOC --> IDXR
    IDXR --> SPLIT
    SPLIT --> EMBED
    EMBED --> PROJ
    PROJ --> IDX
    IDX --> API
```

The important structural difference is that one source document no longer maps to one search record. After the split step, one blob can produce many chunk records, each with its own text span, vector, and citation metadata. In the common shape, those chunk records are written into one target search index that the API queries at runtime. The extra object is not usually a second runtime index. The main change is that index projections control how chunk-level outputs are written into the final searchable records.

A related ingestion variant appears when the source corpus contains scanned pages or image-heavy files.

#### Image documents and OCR-derived text

When source blobs are image files or documents whose readable content is primarily in rendered pages, the ingestion path can add OCR before the final JSON document is written into the search index. The goal stays the same: produce searchable text fields and, if needed, embeddings. The difference is that part of the text is derived from image pixels rather than directly from the original file format.

The logical shape looks like this:

```mermaid
flowchart LR
    DOC["Source blob<br/>for example: scan.pdf or receipt.png"]
    IDXR["rag-documents-indexer<br/>imageAction enabled"]
    NIMG["/document/normalized_images/*<br/>normalized image inputs"]
    OCR["OcrSkill<br/>targetName: img2txt"]
    MERGE["MergeSkill<br/>combine content + img2txt"]
    EMBED["Embedding skill<br/>vectorize merged text"]
    IDX["Search index JSON document<br/>content / img2txt / content_vector"]

    DOC --> IDXR
    IDXR --> NIMG
    NIMG --> OCR
    OCR --> MERGE
    MERGE --> EMBED
    MERGE --> IDX
    EMBED --> IDX
```

The indexer first has to generate normalized image inputs for the skillset:

```json
"parameters": {
  "configuration": {
    "dataToExtract": "contentAndMetadata",
    "parsingMode": "default",
    "imageAction": "generateNormalizedImages"
  }
}
```

An OCR skill can then write recognized text into an `img2txt` field:

```json
{
  "@odata.type": "#Microsoft.Skills.Vision.OcrSkill",
  "name": "#ocr-images",
  "description": "Extract printed text from normalized images.",
  "context": "/document/normalized_images/*",
  "defaultLanguageCode": "en",
  "textExtractionAlgorithm": "printed",
  "inputs": [
    {
      "name": "image",
      "source": "/document/normalized_images/*"
    }
  ],
  "outputs": [
    {
      "name": "text",
      "targetName": "img2txt"
    }
  ]
}
```

If the final searchable document should combine OCR text with the regular extracted content, a merge step can build one field for downstream embedding and retrieval:

```json
{
  "@odata.type": "#Microsoft.Skills.Text.MergeSkill",
  "name": "#merge-content-and-ocr",
  "context": "/document",
  "insertPreTag": "\n",
  "insertPostTag": "\n",
  "inputs": [
    {
      "name": "text",
      "source": "/document/content"
    },
    {
      "name": "itemsToInsert",
      "source": "/document/normalized_images/*/img2txt"
    }
  ],
  "outputs": [
    {
      "name": "mergedText",
      "targetName": "content_for_embedding"
    }
  ]
}
```

In that shape, the JSON document written into the search index can keep `img2txt` as a separate field, merge it into `content`, or embed the merged field. The runtime API contract still stays the same: retrieve records, build context, answer, and return citations.

## Python API with `uv`

The application layout below keeps the runtime contract explicit and small. The project setup is consistent with the [uv workflow](<../python/2026-03-02-Python-With-Uv.md>).

The application uses a small custom orchestration loop instead of a hosted agent runtime. That keeps every retrieval step visible in code:

- resolve configuration
- embed the question
- query Azure AI Search
- assemble a bounded context block
- call the chat deployment with that grounded context
- return the answer together with citations

### Project setup

`uv` is used here for the same reasons as in the separate Python notes:

- one project file for runtime dependencies
- one lock file for reproducible local and container installs
- one `uv run` path for local execution

The package set stays narrow:

- FastAPI and Uvicorn provide the HTTP layer
- `pydantic-settings` handles local environment loading
- `azure-identity` and `azure-keyvault-secrets` load runtime settings from Key Vault
- `azure-search-documents` handles retrieval
- `openai` handles Azure OpenAI chat and embedding calls

```bash
mkdir azure-search-rag-api
cd azure-search-rag-api

uv init
uv python install 3.12
uv python pin 3.12
uv venv

uv add fastapi uvicorn pydantic-settings openai azure-identity azure-keyvault-secrets azure-search-documents
```

Minimal layout:

```text
azure-search-rag-api/
├─ .python-version
├─ .venv/
├─ pyproject.toml
├─ uv.lock
├─ .env
├─ Dockerfile
└─ app/
   ├─ __init__.py
   ├─ main.py
   ├─ models.py
   ├─ settings.py
   ├─ clients.py
   ├─ retrieval.py
   └─ agent.py
```

### `pyproject.toml`

```toml
[project]
name = "azure-search-rag-api"
version = "0.1.0"
description = "Minimal Azure AI Search RAG API"
requires-python = ">=3.12"
dependencies = [
  "azure-identity>=1.19.0",
  "azure-keyvault-secrets>=4.9.0",
  "azure-search-documents>=11.6.0",
  "fastapi>=0.115.0",
  "openai>=1.58.1",
  "pydantic-settings>=2.6.0",
  "uvicorn>=0.32.0",
]
```

### `.env`

Only the Key Vault URI has to be present locally. The rest of the runtime contract is loaded from Key Vault.

That is the main configuration choice in this sample. Local files carry only the vault location and small non-secret overrides such as `TOP_K`, while service endpoints, deployment names, and keys stay in the vault.

```dotenv
KEY_VAULT_URI=https://kv-rag-demo.vault.azure.net/
TOP_K=5
```

### `app/settings.py`

`app/settings.py` is the local configuration boundary. It reads `.env` once and caches the result for the process lifetime.

```python
from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "azure-search-rag-api"
    key_vault_uri: str
    top_k: int = 5
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8")


@lru_cache
def get_settings() -> Settings:
    return Settings()
```

### `app/models.py`

The API models stay small:

- `ChatRequest` validates the incoming question and optional `top_k`
- `Citation` describes one returned source reference
- `ChatResponse` keeps the response contract separate from internal retrieval objects

```python
from pydantic import BaseModel, Field


class ChatRequest(BaseModel):
    question: str = Field(min_length=1)
    top_k: int | None = Field(default=None, ge=1, le=10)


class Citation(BaseModel):
    title: str
    source_path: str


class ChatResponse(BaseModel):
    answer: str
    citations: list[Citation]
```

### `app/clients.py`

`app/clients.py` resolves and caches all external service clients. The main purpose of this file is to keep authentication and service initialization out of the request handler.

The flow inside this file is:

1. read the Key Vault URI from local settings
2. create one [DefaultAzureCredential](https://learn.microsoft.com/python/api/azure-identity/azure.identity.defaultazurecredential) chain
3. read the secrets and configuration values from Key Vault
4. build the Azure OpenAI client
5. build the Azure AI Search client

The `ResolvedConfig` dataclass makes the runtime contract explicit in one place instead of scattering secret names across the rest of the code.

This [DefaultAzureCredential](https://learn.microsoft.com/python/api/azure-identity/azure.identity.defaultazurecredential) shape also fits Azure-hosted Python runtimes that expose a [managed identity](https://learn.microsoft.com/azure/active-directory/managed-identities-azure-resources/overview), including [Azure App Service](https://learn.microsoft.com/azure/app-service/overview) and Azure Container Apps. In those environments, the same code path can read Key Vault without embedding service credentials into the container image or application settings, as long as the hosting resource identity has permission to read the required secrets.

```python
from dataclasses import dataclass
from functools import lru_cache

from azure.core.credentials import AzureKeyCredential
from azure.identity import DefaultAzureCredential
from azure.keyvault.secrets import SecretClient
from azure.search.documents import SearchClient
from openai import AzureOpenAI

from app.settings import get_settings


@dataclass(frozen=True)
class ResolvedConfig:
    openai_endpoint: str
    openai_api_key: str
    openai_api_version: str
    chat_deployment: str
    embedding_deployment: str
    search_endpoint: str
    search_query_key: str
    search_index_name: str


@lru_cache
def get_credential() -> DefaultAzureCredential:
    return DefaultAzureCredential()


@lru_cache
def get_secret_client() -> SecretClient:
    settings = get_settings()
    return SecretClient(vault_url=settings.key_vault_uri, credential=get_credential())


def _read_secret(name: str) -> str:
    return get_secret_client().get_secret(name).value


@lru_cache
def get_resolved_config() -> ResolvedConfig:
    return ResolvedConfig(
        openai_endpoint=_read_secret("openai-endpoint"),
        openai_api_key=_read_secret("openai-api-key"),
        openai_api_version=_read_secret("openai-api-version"),
        chat_deployment=_read_secret("chat-deployment"),
        embedding_deployment=_read_secret("embedding-deployment"),
        search_endpoint=_read_secret("search-endpoint"),
        search_query_key=_read_secret("search-query-key"),
        search_index_name=_read_secret("search-index-name"),
    )


@lru_cache
def get_openai_client() -> AzureOpenAI:
    config = get_resolved_config()
    return AzureOpenAI(
        api_key=config.openai_api_key,
        api_version=config.openai_api_version,
        azure_endpoint=config.openai_endpoint,
    )


@lru_cache
def get_search_client() -> SearchClient:
    config = get_resolved_config()
    return SearchClient(
        endpoint=config.search_endpoint,
        index_name=config.search_index_name,
        credential=AzureKeyCredential(config.search_query_key),
    )
```

### `app/retrieval.py`

`app/retrieval.py` owns query-time retrieval. The two functions separate the two retrieval operations:

- `embed_question()` turns the user question into a vector with the same embedding deployment used at indexing time
- `retrieve_context()` sends a hybrid query to Azure AI Search and returns the fields needed for citations and grounded prompting

This file does not know anything about HTTP or final answer formatting. It only turns a question into search hits.

```python
from dataclasses import dataclass

from azure.search.documents.models import VectorizedQuery

from app.clients import get_openai_client, get_resolved_config, get_search_client


@dataclass(frozen=True)
class SearchHit:
    title: str
    source_path: str
    content: str


def embed_question(question: str) -> list[float]:
    config = get_resolved_config()
    response = get_openai_client().embeddings.create(
        model=config.embedding_deployment,
        input=question,
    )
    return response.data[0].embedding


def retrieve_context(question: str, top_k: int) -> list[SearchHit]:
    vector_query = VectorizedQuery(
        vector=embed_question(question),
        fields="content_vector",
        k_nearest_neighbors=top_k,
    )

    results = get_search_client().search(
        search_text=question,
        vector_queries=[vector_query],
        select=["title", "source_path", "content"],
        top=top_k,
    )

    return [
        SearchHit(
            title=result.get("title") or "untitled",
            source_path=result.get("source_path") or "",
            content=result.get("content") or "",
        )
        for result in results
    ]
```

The call includes both `search_text` and `vector_queries`, so lexical and vector retrieval contribute to the result set. That keeps the example aligned with the common [hybrid retrieval](https://learn.microsoft.com/azure/search/hybrid-search-overview) path in Azure AI Search.

### `app/agent.py`

`app/agent.py` is the small orchestration layer. It is called an agent here because it coordinates retrieval and model invocation, but the steps stay fully explicit rather than hidden behind a higher-level runtime.

The file does three things:

- retrieve the top matching documents
- flatten those hits into one bounded context block
- call the chat model with a system instruction that limits answers to supplied context

The system prompt is intentionally strict so the returned answer reflects indexed content rather than unsupported completion behavior.

```python
from app.clients import get_openai_client, get_resolved_config
from app.models import Citation, ChatResponse
from app.retrieval import retrieve_context
from app.settings import get_settings

SYSTEM_PROMPT = """
You answer only from the supplied search context.
If the context does not contain the answer, say that the indexed documents do not contain enough information.
Always keep the answer factual and concise.
""".strip()


def _build_context_block(question: str, top_k: int) -> tuple[str, list[Citation]]:
    hits = retrieve_context(question, top_k)
    citations = [
        Citation(title=hit.title, source_path=hit.source_path)
        for hit in hits
    ]

    parts: list[str] = []
    for index, hit in enumerate(hits, start=1):
        parts.append(
            "\n".join(
                [
                    f"[Source {index}]",
                    f"title: {hit.title}",
                    f"path: {hit.source_path}",
                    "content:",
                    hit.content,
                ]
            )
        )

    return "\n\n".join(parts), citations


def answer_question(question: str, top_k: int | None = None) -> ChatResponse:
    settings = get_settings()
    config = get_resolved_config()
    effective_top_k = top_k or settings.top_k

    context_block, citations = _build_context_block(question, effective_top_k)

    response = get_openai_client().chat.completions.create(
        model=config.chat_deployment,
        temperature=0.1,
        messages=[
            {"role": "system", "content": SYSTEM_PROMPT},
            {
                "role": "user",
                "content": "\n\n".join(
                    [
                        f"Question:\n{question}",
                        f"Retrieved context:\n{context_block}",
                    ]
                ),
            },
        ],
    )

    answer = response.choices[0].message.content or ""
    return ChatResponse(answer=answer, citations=citations)
```

### `app/main.py`

`app/main.py` stays thin on purpose. The FastAPI entrypoint wires HTTP onto the orchestration layer without repeating retrieval or model logic.

```python
from fastapi import FastAPI

from app.agent import answer_question
from app.models import ChatRequest, ChatResponse
from app.settings import get_settings

settings = get_settings()
app = FastAPI(title=settings.app_name)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/chat", response_model=ChatResponse)
def chat(request: ChatRequest) -> ChatResponse:
    return answer_question(request.question, request.top_k)
```

### Streaming tokens to a JavaScript UI

If the UI should render the answer incrementally instead of waiting for the full completion, the same API can expose a streaming endpoint. For this shape, plain HTTP streaming is usually simpler than [WebSockets](https://developer.mozilla.org/docs/Web/API/WebSockets_API):

- the client sends one question
- the server streams one answer
- the connection closes when that answer is complete

That maps directly onto the existing request-response contract. WebSockets fit better when the application also needs bidirectional realtime events, interruption messages, typing signals, or long-lived session channels.

For browser clients, one shape is a FastAPI [StreamingResponse](https://fastapi.tiangolo.com/advanced/custom-response/#streamingresponse) that emits `text/event-stream` style chunks. The browser can read those chunks with `fetch()` and a `ReadableStream`. This keeps the endpoint compatible with `POST`, which is useful for chat requests that carry JSON in the body.

#### Streaming endpoint

```python
import json
from collections.abc import Iterator

from fastapi.responses import StreamingResponse

from app.agent import _build_context_block, SYSTEM_PROMPT
from app.clients import get_openai_client, get_resolved_config
from app.models import ChatRequest
from app.settings import get_settings


def stream_answer(question: str, top_k: int | None = None) -> Iterator[str]:
    effective_top_k = top_k or get_settings().top_k
    context_block, citations = _build_context_block(question, effective_top_k)
    config = get_resolved_config()

    stream = get_openai_client().chat.completions.create(
        model=config.chat_deployment,
        temperature=0.1,
        stream=True,
        messages=[
            {"role": "system", "content": SYSTEM_PROMPT},
            {
                "role": "user",
                "content": "\n\n".join(
                    [
                        f"Question:\n{question}",
                        f"Retrieved context:\n{context_block}",
                    ]
                ),
            },
        ],
    )

    for event in stream:
        delta = event.choices[0].delta.content or ""
        if delta:
            yield f"data: {json.dumps({'type': 'token', 'value': delta})}\n\n"

    yield f"data: {json.dumps({'type': 'citations', 'value': [c.model_dump() for c in citations]})}\n\n"
    yield "data: {\"type\":\"done\"}\n\n"


@app.post("/chat/stream")
def chat_stream(request: ChatRequest) -> StreamingResponse:
    return StreamingResponse(
        stream_answer(request.question, request.top_k),
        media_type="text/event-stream",
    )
```

This keeps the RAG flow the same:

1. retrieve document context from Azure AI Search
2. start the chat completion with `stream=True`
3. forward delta tokens as they arrive
4. send citations at the end
5. send one final `done` event

#### JavaScript client example

The browser can consume the stream with `fetch()` and incremental decoding:

```javascript
async function streamChat(question) {
  const response = await fetch("/chat/stream", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question, top_k: 5 }),
  });

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) {
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    const events = buffer.split("\n\n");
    buffer = events.pop() || "";

    for (const eventText of events) {
      const line = eventText
        .split("\n")
        .find((item) => item.startsWith("data: "));

      if (!line) {
        continue;
      }

      const payload = JSON.parse(line.slice(6));

      if (payload.type === "token") {
        appendAssistantText(payload.value);
      } else if (payload.type === "citations") {
        renderCitations(payload.value);
      } else if (payload.type === "done") {
        markStreamingComplete();
      }
    }
  }
}
```

That client shape is one-way:

- the browser posts one question
- the UI appends streamed assistant text as it arrives
- citations are rendered after the final completion content

#### Streaming with persisted history

If the later PostgreSQL history extension is enabled, the same streaming pattern still works. The main difference is when the assistant message is stored:

1. stream tokens to the client while collecting them in memory on the server
2. concatenate the final assistant text after the stream ends
3. persist the completed assistant message and citations to PostgreSQL

That keeps the stored history consistent with what the UI received. If the stream is interrupted, the application can choose whether to store a partial assistant message or discard that turn.

### Main Azure AI Search Python SDK objects

The Python example above uses only the runtime query client, but the [Azure AI Search Python SDK](https://learn.microsoft.com/python/api/overview/azure/search-documents-readme) exposes several separate clients because index management, ingestion, and querying are different operations.

The main object map looks like this:

```mermaid
flowchart LR
    SVC["Azure AI Search service"]
    IDXDEF["SearchIndex<br/>schema definition"]
    DS["Search data source"]
    SK["Search skillset"]
    IXR["Search indexer"]
    DOCS["Indexed documents"]

    SIC["SearchIndexClient"]
    SIXC["SearchIndexerClient"]
    SC["SearchClient"]

    SVC --> IDXDEF
    SVC --> DS
    SVC --> SK
    SVC --> IXR
    IDXDEF --> DOCS
    DS --> IXR
    SK --> IXR
    IXR --> DOCS

    SIC --> IDXDEF
    SIXC --> DS
    SIXC --> SK
    SIXC --> IXR
    SC --> DOCS
```

The role split is:

- `SearchIndexClient`: manages index schemas such as fields, vector configuration, and semantic settings
- `SearchIndexerClient`: manages ingestion-side objects such as data sources, skillsets, and indexers
- `SearchClient`: queries one existing index and can also upload or merge documents directly in push-based ingestion flows

The most common SDK model types around those clients are:

- `SearchIndex`: the Python object that represents an index definition
- `SearchField`: one field inside that index definition
- `VectorizedQuery`: a vector query sent through `SearchClient`
- `SemanticSearch` and related semantic configuration objects: semantic ranking settings attached to the index definition

In practical terms:

- use `SearchIndexClient` when defining or changing the retrieval schema
- use `SearchIndexerClient` when wiring Blob Storage, SharePoint, skillsets, or indexers
- use `SearchClient` inside the application runtime when searching the already populated index

That is why the FastAPI sample above only needs `SearchClient`: the schema and ingestion path are created earlier, while the runtime API only reads from the finished index.

### Local run

Sign in locally so `DefaultAzureCredential` can read Key Vault:

Local execution uses the same identity-first path as the containerized version. During development, `az login` is enough for `DefaultAzureCredential` to pick up the signed-in Azure CLI identity and use it for Key Vault access.

```bash
az login
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

Example request:

```bash
curl -X POST http://127.0.0.1:8000/chat \
  -H "Content-Type: application/json" \
  -d '{
    "question": "Which files in the indexed container describe the deployment flow?"
  }'
```

At this point, the sample has reached its first complete boundary:

- source documents exist in Blob Storage
- Azure AI Search has indexed them
- the Python API can retrieve context and call the chat deployment
- one request can be answered end to end without session persistence

The remaining sections extend that base path rather than redefine it.

## Extending the API with per-user chat session history

The sample above is stateless. Each `/chat` request is grounded with Azure AI Search results, answered by the chat deployment, and then returned immediately. No conversation state is persisted between requests.

That is enough for:

- one-shot grounded questions
- server-side APIs where the caller stores conversation state
- prototypes where chat history is not yet part of the application contract

When the API should keep per-user session history, that history usually lives outside Azure AI Search. Search remains the retrieval store for documents and vectors, while a separate operational database stores users, sessions, messages, timestamps, and optional feedback.

### Storage shape for chat history

| Azure service | Data shape | Typical fit |
|---|---|---|
| [Azure Database for PostgreSQL flexible server](https://learn.microsoft.com/azure/postgresql/flexible-server/overview) | relational tables for users, sessions, messages, citations, feedback | applications that need per-user history, joins, filtering, exports, and administrative queries |
| [Azure Cosmos DB for NoSQL](https://learn.microsoft.com/azure/cosmos-db/introduction) | document-oriented session records or message documents | applications that store conversations as JSON documents, use denormalized reads, or need document TTL and multi-region patterns |
| [Azure Table Storage](https://learn.microsoft.com/azure/storage/tables/table-storage-overview) or blobs | simple key/value or archived transcript files | low-complexity transcript retention without richer relational or document query patterns |

For the current FastAPI sample, PostgreSQL extends the application model directly because chat history is naturally expressible as related tables:

- one user can have many sessions
- one session can have many messages
- one assistant message can store structured citations and later feedback

The runtime shape now looks like this:

```mermaid
flowchart LR
    U["Client"]
    API["FastAPI application"]
    KV["Key Vault"]
    SRCH["Azure AI Search<br/>retrieval corpus"]
    AOAI["Azure OpenAI<br/>chat + embeddings"]
    DB["PostgreSQL<br/>chat_sessions + chat_messages"]

    U --> API
    API --> KV
    API --> SRCH
    API --> AOAI
    API --> DB
    DB --> API
    SRCH --> API
    AOAI --> API
```

### PostgreSQL history model

A minimal relational shape can use two core tables:

- `chat_sessions`: one row per conversation
- `chat_messages`: one row per user or assistant message

If authentication is added later through Microsoft Entra ID or another identity provider, `user_id` can be the external subject identifier from the validated token. That keeps the sample from needing a local password system only to attach messages to one user.

Example schema:

```sql
CREATE TABLE chat_sessions (
    id UUID PRIMARY KEY,
    user_id TEXT NOT NULL,
    title TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE chat_messages (
    id BIGSERIAL PRIMARY KEY,
    session_id UUID NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL,
    citations JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX ix_chat_sessions_user_id_updated_at
    ON chat_sessions (user_id, updated_at DESC);

CREATE INDEX ix_chat_messages_session_id_created_at
    ON chat_messages (session_id, created_at);
```

This schema keeps the roles of the two stores separate:

- Azure AI Search stores the retrieval corpus
- PostgreSQL stores conversation state

The search index is rebuilt from source documents. The chat history tables are operational application data and should not be rebuilt from the document corpus.

### Azure PostgreSQL setup

One minimal database path is [Azure Database for PostgreSQL flexible server](https://learn.microsoft.com/azure/postgresql/flexible-server/overview), one application database, and one Key Vault secret that holds the connection string.

Example variables:

```bash
PG_SERVER="pg-rag-${SUFFIX}"
PG_DB="ragapp"
PG_ADMIN_USER="ragadmin"
PG_ADMIN_PASSWORD="<postgres-admin-password>"
```

Create the server:

```bash
az postgres flexible-server create \
  --resource-group "$RG" \
  --name "$PG_SERVER" \
  --location "$LOCATION" \
  --tier Burstable \
  --sku-name Standard_B1ms \
  --version 16 \
  --storage-size 32 \
  --admin-user "$PG_ADMIN_USER" \
  --admin-password "$PG_ADMIN_PASSWORD" \
  --public-access "<client-ip-address>"
```

Create the application database:

```bash
az postgres flexible-server db create \
  --resource-group "$RG" \
  --server-name "$PG_SERVER" \
  --database-name "$PG_DB"
```

Store the connection string in Key Vault:

```bash
PG_CONNECTION_STRING="postgresql+asyncpg://${PG_ADMIN_USER}:${PG_ADMIN_PASSWORD}@${PG_SERVER}.postgres.database.azure.com:5432/${PG_DB}?sslmode=require"

az keyvault secret set \
  --vault-name "$KEY_VAULT" \
  --name database-url \
  --value "$PG_CONNECTION_STRING"
```

At that point, the app can resolve its database configuration from the same Key Vault it already uses for Search and model settings.

### Python package additions

The base sample stays minimal and stateless. For persisted history, add async PostgreSQL access:

```bash
uv add sqlalchemy asyncpg
uv add --dev alembic
```

An extended layout can look like this:

```text
azure-search-rag-api/
└─ app/
   ├─ db.py
   ├─ history.py
   ├─ history_models.py
   └─ ...
```

### `app/db.py`

`app/db.py` builds the database engine from a Key Vault secret in the same way the other external clients are resolved.

```python
from collections.abc import AsyncIterator
from functools import lru_cache

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.clients import get_secret_client


def _read_database_url() -> str:
    return get_secret_client().get_secret("database-url").value


@lru_cache
def get_engine():
    return create_async_engine(_read_database_url(), echo=False)


@lru_cache
def get_session_factory() -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(get_engine(), expire_on_commit=False, class_=AsyncSession)


async def get_db() -> AsyncIterator[AsyncSession]:
    async with get_session_factory() as session:
        yield session
```

### Database initialization and migrations

The schema shown earlier still has to be applied to the PostgreSQL database. For a one-time prototype, the schema can be created with direct SQL execution. For an application that will evolve, [Alembic](https://alembic.sqlalchemy.org/) gives the database schema an explicit migration history.

Initialize Alembic:

```bash
uv run alembic init alembic
```

Point Alembic at the same database URL shape:

```python
# alembic/env.py
from app.clients import get_secret_client

config.set_main_option(
    "sqlalchemy.url",
    get_secret_client().get_secret("database-url").value,
)
```

Create a migration:

```bash
uv run alembic revision -m "create chat session tables"
```

Apply the schema:

```bash
uv run alembic upgrade head
```

That step closes the gap between example table definitions and an actually runnable application database.

### `app/history_models.py`

```python
import uuid
from datetime import datetime

from sqlalchemy import BigInteger, DateTime, ForeignKey, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class ChatSessionRow(Base):
    __tablename__ = "chat_sessions"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    user_id: Mapped[str] = mapped_column(String(200), index=True)
    title: Mapped[str | None] = mapped_column(String(200), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class ChatMessageRow(Base):
    __tablename__ = "chat_messages"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    session_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("chat_sessions.id", ondelete="CASCADE"),
        index=True,
    )
    role: Mapped[str] = mapped_column(String(20))
    content: Mapped[str] = mapped_column(Text)
    citations: Mapped[list[dict]] = mapped_column(JSONB, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
```

### `app/history.py`

The history layer owns session creation, message persistence, and message replay.

```python
import uuid

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.history_models import ChatMessageRow, ChatSessionRow
from app.models import Citation


async def ensure_session(
    db: AsyncSession,
    user_id: str,
    session_id: uuid.UUID | None,
) -> uuid.UUID:
    if session_id is not None:
        return session_id

    new_id = uuid.uuid4()
    db.add(ChatSessionRow(id=new_id, user_id=user_id))
    await db.flush()
    return new_id


async def append_message(
    db: AsyncSession,
    session_id: uuid.UUID,
    role: str,
    content: str,
    citations: list[Citation] | None = None,
) -> None:
    db.add(
        ChatMessageRow(
            session_id=session_id,
            role=role,
            content=content,
            citations=[citation.model_dump() for citation in citations or []],
        )
    )
    await db.execute(
        update(ChatSessionRow)
        .where(ChatSessionRow.id == session_id)
        .values(updated_at=func.now())
    )


async def load_recent_messages(
    db: AsyncSession,
    session_id: uuid.UUID,
    limit: int = 10,
) -> list[ChatMessageRow]:
    result = await db.execute(
        select(ChatMessageRow)
        .where(ChatMessageRow.session_id == session_id)
        .order_by(ChatMessageRow.created_at.desc())
        .limit(limit)
    )
    return list(reversed(result.scalars().all()))
```

### API contract changes

The request model can carry `user_id` and `session_id` in the stateless sample. In a token-based application, `user_id` usually comes from the validated access token instead of the request body.

### Authentication boundary

For a complete application, the API should not trust an arbitrary caller-supplied `user_id` string. A common Azure boundary is:

1. the caller authenticates with [Microsoft Entra ID](https://learn.microsoft.com/entra/identity/)
2. the API validates the bearer token
3. the API reads the user subject claim from the validated token
4. that claim becomes the application `user_id`

That keeps chat sessions attached to an authenticated identity rather than to a free-form request field. In the sample below, `user_id` remains in the request model only to keep the data flow visible without introducing a full authentication stack into the first example.

### Using Microsoft Entra ID bearer tokens with the FastAPI API

For a user-facing API, a common Entra-based pattern is:

1. a client application signs the user in with [Microsoft Entra ID](https://learn.microsoft.com/entra/identity/)
2. that client requests an access token for the RAG API
3. the FastAPI API validates the bearer token
4. the API reads `oid` or `sub` from the token claims
5. that claim value becomes the stable application `user_id`

This is an API protection flow rather than a browser-session flow. The API receives bearer tokens on each request and validates them directly. The separate [Azure Entra ID App Registrations](<2026-10-12-Azure-Entra-ID-Apps.md>) notes cover the broader registration model in more detail.

#### Entra app registration shape for the API

The API usually has its own app registration. That registration defines:

- the API application identity
- the expected token audience
- one or more delegated scopes such as `access_as_user`

A minimal setup is:

1. register one app for the API
2. expose a scope such as `api://<api-app-id>/access_as_user`
3. register the client application that calls the API
4. grant that client delegated permission to the API scope
5. have the client request a token for that scope

In token validation terms, the API mainly needs:

- the tenant identifier
- the expected issuer
- the expected audience

The app-registration side of that flow is covered by the [Entra app registration](https://learn.microsoft.com/entra/identity-platform/quickstart-register-app) and [Expose an API](https://learn.microsoft.com/entra/identity-platform/quickstart-configure-app-expose-web-apis) setup model.

#### Runtime configuration for token validation

These values can be stored in Key Vault or local environment variables the same way the other runtime settings are stored.

```dotenv
ENTRA_TENANT_ID=<tenant-id>
ENTRA_API_AUDIENCE=<api-app-id-or-app-id-uri>
```

The expected audience depends on how the API registration is configured. In many Entra API setups it is the API application's client ID. In others it is the Application ID URI such as `api://<api-app-id>`. The validation code should use the exact audience emitted in the access token for that API.

#### Python package additions for bearer-token validation

```bash
uv add 'pyjwt[crypto]'
```

#### `app/auth.py`

One minimal validation path uses the OpenID Connect discovery document and the tenant signing keys published by Entra ID.

```python
from functools import lru_cache

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt import PyJWKClient
from pydantic import BaseModel

from app.settings import get_settings

security = HTTPBearer(auto_error=True)


class CurrentUser(BaseModel):
    user_id: str
    name: str | None = None


@lru_cache
def get_jwks_client() -> PyJWKClient:
    settings = get_settings()
    jwks_url = (
        f"https://login.microsoftonline.com/{settings.entra_tenant_id}"
        "/discovery/v2.0/keys"
    )
    return PyJWKClient(jwks_url)


def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(security),
) -> CurrentUser:
    settings = get_settings()
    token = credentials.credentials
    issuer = f"https://login.microsoftonline.com/{settings.entra_tenant_id}/v2.0"

    try:
        signing_key = get_jwks_client().get_signing_key_from_jwt(token).key
        claims = jwt.decode(
            token,
            signing_key,
            algorithms=["RS256"],
            audience=settings.entra_api_audience,
            issuer=issuer,
        )
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid bearer token.",
        ) from exc

    return CurrentUser(
        user_id=claims.get("oid") or claims["sub"],
        name=claims.get("name"),
    )
```

The validation boundary above does three things:

- reads the tenant signing keys from the Entra metadata endpoint
- validates token signature, issuer, and audience
- converts the token claims into the application-level user object

#### `app/settings.py` additions

```python
class Settings(BaseSettings):
    app_name: str = "azure-search-rag-api"
    key_vault_uri: str
    top_k: int = 5
    entra_tenant_id: str | None = None
    entra_api_audience: str | None = None
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8")
```

#### Request model without caller-supplied `user_id`

Once the API derives the user identity from the bearer token, the request body no longer needs to carry `user_id`.

```python
import uuid

from pydantic import BaseModel, Field


class AuthenticatedChatRequest(BaseModel):
    session_id: uuid.UUID | None = None
    question: str = Field(min_length=1)
    top_k: int | None = Field(default=None, ge=1, le=10)
```

#### Protected endpoint shape

```python
from fastapi import Depends, FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import CurrentUser, get_current_user
from app.clients import get_openai_client, get_resolved_config
from app.db import get_db
from app.history import append_message, ensure_session
from app.models import AuthenticatedChatRequest, PersistedChatResponse
from app.prompting import build_context_block, build_messages

app = FastAPI()


@app.post("/chat", response_model=PersistedChatResponse)
async def chat(
    request: AuthenticatedChatRequest,
    current_user: CurrentUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> PersistedChatResponse:
    session_id = await ensure_session(db, current_user.user_id, request.session_id)
    await append_message(db, session_id, "user", request.question)

    context_block, citations = build_context_block(request.question, request.top_k or 5)
    messages = await build_messages(db, session_id, request.question, context_block)
    completion = get_openai_client().chat.completions.create(
        model=get_resolved_config().chat_deployment,
        temperature=0.1,
        messages=messages,
    )
    answer = completion.choices[0].message.content or ""

    await append_message(db, session_id, "assistant", answer, citations)
    await db.commit()

    return PersistedChatResponse(
        session_id=session_id,
        answer=answer,
        citations=citations,
    )
```

In that form, `session_id` remains client-visible so the caller can continue one conversation, but `user_id` comes only from the validated token.

#### Local token test

For a local or development test, obtain a token for the API scope and send it as a bearer token:

```bash
ACCESS_TOKEN=$(az account get-access-token \
  --scope "api://<api-app-id>/access_as_user" \
  --query accessToken -o tsv)

curl -X POST http://127.0.0.1:8000/chat \
  -H "Authorization: Bearer ${ACCESS_TOKEN}" \
  -H "Content-Type: application/json" \
  -d '{
    "question": "Summarize the indexed deployment notes."
  }'
```

That request path verifies the full authenticated boundary:

- Entra ID issues the user token
- FastAPI validates the token
- the API maps the token claim to `user_id`
- PostgreSQL stores the session under that user identity
- Azure AI Search still supplies the retrieval context for the answer

Example request and response models in `app.models.py`:

```python
import uuid

from pydantic import BaseModel, Field

# assumes the earlier `Citation` model remains in the same file


class ChatRequest(BaseModel):
    user_id: str = Field(min_length=1)
    session_id: uuid.UUID | None = None
    question: str = Field(min_length=1)
    top_k: int | None = Field(default=None, ge=1, le=10)


class PersistedChatResponse(BaseModel):
    session_id: uuid.UUID
    answer: str
    citations: list[Citation]
```

### Combining retrieval with history

The operational flow changes slightly when history is persisted:

1. resolve or create the chat session for the user
2. store the incoming user message
3. load the recent message history for that session
4. retrieve fresh document context from Azure AI Search
5. call the chat model with both recent history and retrieved context
6. store the assistant answer and citations
7. return the answer together with the `session_id`

```mermaid
flowchart TD
    U["User sends question + session_id?"]
    S["Resolve or create chat session"]
    W1["Write user message to PostgreSQL"]
    H["Load recent session history"]
    E["Embed current question"]
    R1["Run Azure AI Search retrieval"]
    C["Build prompt<br/>system + history + retrieved context + current question"]
    M["Call chat deployment"]
    W2["Write assistant answer + citations to PostgreSQL"]
    OUT["Return answer + citations + session_id"]

    U --> S
    S --> W1
    W1 --> H
    H --> E
    E --> R1
    R1 --> C
    C --> M
    M --> W2
    W2 --> OUT
```

That means Azure AI Search and PostgreSQL solve different problems in the same request:

- PostgreSQL provides continuity across turns
- Azure AI Search provides grounded external context for the current question

### History-aware prompt assembly

Persisting messages alone does not yet make the model history-aware. The stored turns have to be loaded and inserted into the chat-completion call in a bounded way.

A minimal shape is:

1. load the most recent N messages for the session
2. keep the retrieved Azure AI Search context as a separate block
3. prepend one system message that explains how history and retrieval context should be used
4. append the current user question after the history

Example assembly helper:

```python
import uuid

from openai.types.chat import ChatCompletionMessageParam
from sqlalchemy.ext.asyncio import AsyncSession

from app.history import load_recent_messages


async def build_messages(
    db: AsyncSession,
    session_id: uuid.UUID,
    question: str,
    context_block: str,
) -> list[ChatCompletionMessageParam]:
    recent_messages = await load_recent_messages(db, session_id, limit=8)

    messages: list[ChatCompletionMessageParam] = [
        {
            "role": "system",
            "content": (
                "Use the retrieved context for factual grounding. "
                "Use prior conversation turns only for continuity. "
                "If the retrieved context does not contain the answer, say so."
            ),
        }
    ]

    for item in recent_messages:
        messages.append({"role": item.role, "content": item.content})

    messages.append(
        {
            "role": "user",
            "content": "\n\n".join(
                [
                    f"Question:\n{question}",
                    f"Retrieved context:\n{context_block}",
                ]
            ),
        }
    )
    return messages
```

The important boundary is that conversation history and retrieved documents do not play the same role:

- history preserves conversational continuity
- retrieval supplies external grounded facts for the current answer

The history window should stay bounded. Otherwise the prompt can grow without limit and eventually crowd out the retrieved document context.

In code structure terms, the simplest extension is to move the earlier context-building logic out of `app.agent.py` into a shared helper such as `app.prompting.py`, so both the stateless and persisted endpoints can reuse it.

### Minimal endpoint shape with persistence

```python
from fastapi import Depends, FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from app.prompting import build_context_block, build_messages
from app.db import get_db
from app.history import append_message, ensure_session
from app.models import ChatRequest, PersistedChatResponse
from app.clients import get_openai_client, get_resolved_config

app = FastAPI()


@app.post("/chat", response_model=PersistedChatResponse)
async def chat(
    request: ChatRequest,
    db: AsyncSession = Depends(get_db),
) -> PersistedChatResponse:
    session_id = await ensure_session(db, request.user_id, request.session_id)
    await append_message(db, session_id, "user", request.question)

    context_block, citations = build_context_block(request.question, request.top_k or 5)
    messages = await build_messages(db, session_id, request.question, context_block)
    completion = get_openai_client().chat.completions.create(
        model=get_resolved_config().chat_deployment,
        temperature=0.1,
        messages=messages,
    )
    answer = completion.choices[0].message.content or ""

    await append_message(db, session_id, "assistant", answer, citations)
    await db.commit()

    return PersistedChatResponse(
        session_id=session_id,
        answer=answer,
        citations=citations,
    )
```

This keeps the retrieval path unchanged while expanding the chat-completion step to include recent persisted turns.

### When a different store changes the shape

PostgreSQL is one storage shape for session history, not a universal requirement. A different store changes the application contract:

- with Cosmos DB, a whole session can be stored as one document or one message per document
- with Blob Storage, transcripts can be archived as files but query patterns become narrower
- with Redis, recent chat state can be cached for short-lived sessions, but Redis is not usually the long-term system of record for transcript history

The RAG document corpus still belongs in Azure AI Search. The session-history store is chosen from the operational access pattern for users and conversations.

## Docker packaging

The container layout follows the same small `uv`-managed pattern used in the separate [Python with uv](<../python/2026-03-02-Python-With-Uv.md>) notes.

The container is intentionally single-stage and minimal because the application has only one process and a small dependency set.

### `Dockerfile`

This image layout is optimized for reproducible dependency installation:

- copy `pyproject.toml` and `uv.lock` first
- install the locked dependencies before copying the app code
- copy the `app/` folder after the dependency layer is built

That ordering lets Docker reuse the dependency layer when only application code changes.

```dockerfile
FROM python:3.12-slim

WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1

COPY pyproject.toml uv.lock ./
RUN pip install --no-cache-dir uv && uv sync --frozen --no-dev --no-install-project

COPY app ./app

CMD ["uv", "run", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
```

Build locally:

```bash
docker build -t azure-search-rag-api:local .
docker run --rm -p 8000:8000 \
  -e KEY_VAULT_URI="$KEY_VAULT_URI" \
  azure-search-rag-api:local
```

### Managed identity when the Python container runs on App Service

The same Docker image and Python code can run on [Azure App Service](https://learn.microsoft.com/azure/app-service/overview) instead of Container Apps. In that hosting shape, the relevant runtime difference is not the FastAPI code but the hosting identity:

- enable a system-assigned or user-assigned managed identity on the App Service app
- grant that identity Key Vault secret-read access
- keep `KEY_VAULT_URI` as the runtime locator
- let `DefaultAzureCredential` resolve the managed identity inside the hosted container

That means the code in `app/clients.py` does not need a separate App Service branch. The same `SecretClient(..., credential=DefaultAzureCredential())` path can run:

- locally through Azure CLI login
- in Container Apps through managed identity
- in App Service through managed identity

If the app also authenticates to Azure services that support Microsoft Entra tokens directly, managed identity can reduce or remove additional secret values there as well. The current post still keeps Azure AI Search query credentials and Azure OpenAI API credentials in Key Vault because that matches the explicit configuration model used throughout the example.

## App Service deployment outline

This is the first of two alternative hosting paths shown in the article. Choose either this App Service path or the later Container Apps path. Both reuse the same ACR image, keep `KEY_VAULT_URI` as the runtime locator, and use managed identity for Key Vault access.

### App Service variables

```bash
APP_SERVICE_PLAN="asp-rag-${SUFFIX}"
WEBAPP_NAME="app-rag-${SUFFIX}"
```

### Create the App Service plan and web app

Create a Linux [App Service plan](https://learn.microsoft.com/azure/app-service/overview-hosting-plans):

```bash
az appservice plan create \
  --name "$APP_SERVICE_PLAN" \
  --resource-group "$RG" \
  --location "$LOCATION" \
  --is-linux \
  --sku B1
```

Create the web app from the ACR image:

```bash
ACR_LOGIN_SERVER=$(az acr show \
  --name "$ACR_NAME" \
  --resource-group "$RG" \
  --query loginServer -o tsv)

ACR_USERNAME=$(az acr credential show \
  --name "$ACR_NAME" \
  --query username -o tsv)

ACR_PASSWORD=$(az acr credential show \
  --name "$ACR_NAME" \
  --query passwords[0].value -o tsv)

az webapp create \
  --name "$WEBAPP_NAME" \
  --resource-group "$RG" \
  --plan "$APP_SERVICE_PLAN" \
  --deployment-container-image-name "${ACR_LOGIN_SERVER}/${IMAGE_NAME}"
```

Configure the [custom container](https://learn.microsoft.com/azure/app-service/configure-custom-container) image and registry credentials:

```bash
az webapp config container set \
  --name "$WEBAPP_NAME" \
  --resource-group "$RG" \
  --docker-custom-image-name "${ACR_LOGIN_SERVER}/${IMAGE_NAME}" \
  --docker-registry-server-url "https://${ACR_LOGIN_SERVER}" \
  --docker-registry-server-user "$ACR_USERNAME" \
  --docker-registry-server-password "$ACR_PASSWORD"
```

This path reuses the same ACR image created earlier. The registry credentials above are only for the image pull. The managed identity configured below is used for Key Vault access.

### Enable managed identity and configure runtime settings

Assign a system-managed identity to the web app:

```bash
APP_SERVICE_PRINCIPAL_ID=$(az webapp identity assign \
  --name "$WEBAPP_NAME" \
  --resource-group "$RG" \
  --query principalId -o tsv)
```

Configure the application settings:

```bash
az webapp config appsettings set \
  --name "$WEBAPP_NAME" \
  --resource-group "$RG" \
  --settings KEY_VAULT_URI="$KEY_VAULT_URI" WEBSITES_PORT="8000"
```

`WEBSITES_PORT` tells App Service which port the container listens on. That matches the Uvicorn startup command in the Docker image.

### Grant Key Vault access to the App Service identity

Read the vault resource ID and grant the App Service identity read access to secrets:

```bash
KEY_VAULT_ID=$(az keyvault show \
  --name "$KEY_VAULT" \
  --resource-group "$RG" \
  --query id -o tsv)

az role assignment create \
  --assignee-object-id "$APP_SERVICE_PRINCIPAL_ID" \
  --assignee-principal-type ServicePrincipal \
  --role "Key Vault Secrets User" \
  --scope "$KEY_VAULT_ID"
```

That access grant is the step that connects the App Service managed identity to Key Vault. After it is in place, `DefaultAzureCredential()` inside the container can resolve the web app identity and use it to read the secrets referenced earlier in `app/clients.py`.

### Read the application URL

```bash
APP_SERVICE_URL=$(az webapp show \
  --name "$WEBAPP_NAME" \
  --resource-group "$RG" \
  --query defaultHostName -o tsv)

echo "https://${APP_SERVICE_URL}"
```

### App Service logs

```bash
az webapp log config \
  --name "$WEBAPP_NAME" \
  --resource-group "$RG" \
  --docker-container-logging filesystem

az webapp log tail \
  --name "$WEBAPP_NAME" \
  --resource-group "$RG"
```

That gives the App Service path the same main runtime properties as the Container Apps path:

- the container image is stored in ACR
- the Python code still uses `DefaultAzureCredential`
- `KEY_VAULT_URI` is the only required runtime locator
- Key Vault remains the source of runtime configuration and secrets

## Azure DevOps pipeline for ACR build and App Service deployment

An [Azure DevOps YAML pipeline](https://learn.microsoft.com/azure/devops/pipelines/?view=azure-devops) can build the same Docker image from an Azure DevOps repository, push it to ACR, and update the App Service container configuration to use that image.

This section fits the App Service path above:

- source code lives in an Azure DevOps Git repository
- the pipeline builds the Docker image from that repository
- ACR stores the image
- App Service pulls the image from ACR
- the App Service managed identity still reads runtime secrets from Key Vault

### Pipeline prerequisites

Before the pipeline runs, these pieces must already exist:

- the Azure resource group
- the ACR registry
- the App Service plan and web app
- the App Service managed identity
- the Key Vault role assignment for that identity
- an Azure DevOps [service connection](https://learn.microsoft.com/azure/devops/pipelines/library/service-endpoints) with permission to push to ACR and configure the web app

The pipeline deploys the application image and App Service container settings. It does not replace the earlier infrastructure-creation commands.

### Repository files

One minimal repository shape is:

```text
azure-search-rag-api/
├─ Dockerfile
├─ pyproject.toml
├─ uv.lock
├─ app/
└─ azure-pipelines.yml
```

### Pipeline variables

The YAML below assumes these values:

- `azureServiceConnection`: Azure DevOps service connection name
- `acrName`: Azure Container Registry name
- `webAppName`: target App Service web app
- `resourceGroupName`: resource group that contains the web app
- `imageRepository`: repository name inside ACR
- `keyVaultUri`: Key Vault URI passed as an App Service setting

The pipeline uses the [AzureCLI@2 task](https://learn.microsoft.com/azure/devops/pipelines/tasks/reference/azure-cli-v2?view=azure-pipelines) to run `az` commands through the Azure service connection.

### `azure-pipelines.yml`

```yaml
trigger:
  branches:
    include:
      - main

pool:
  vmImage: ubuntu-latest

variables:
  azureServiceConnection: rag-service-connection
  acrName: acrragragdemo001
  resourceGroupName: rg-rag-ragdemo001
  webAppName: app-rag-ragdemo001
  imageRepository: rag-api
  keyVaultUri: https://kv-rag-ragdemo001.vault.azure.net/
  imageTag: $(Build.SourceVersion)

stages:
  - stage: BuildAndPush
    displayName: Build and push image
    jobs:
      - job: BuildImage
        steps:
          - checkout: self

          - task: AzureCLI@2
            displayName: Build image in ACR
            inputs:
              azureSubscription: $(azureServiceConnection)
              scriptType: bash
              scriptLocation: inlineScript
              inlineScript: |
                az acr build \
                  --registry "$(acrName)" \
                  --image "$(imageRepository):$(imageTag)" \
                  .

  - stage: DeployAppService
    displayName: Deploy to App Service
    dependsOn: BuildAndPush
    condition: succeeded()
    jobs:
      - job: UpdateWebAppContainer
        steps:
          - task: AzureCLI@2
            displayName: Update App Service container image
            inputs:
              azureSubscription: $(azureServiceConnection)
              scriptType: bash
              scriptLocation: inlineScript
              inlineScript: |
                ACR_LOGIN_SERVER=$(az acr show \
                  --name "$(acrName)" \
                  --query loginServer -o tsv)

                ACR_USERNAME=$(az acr credential show \
                  --name "$(acrName)" \
                  --query username -o tsv)

                ACR_PASSWORD=$(az acr credential show \
                  --name "$(acrName)" \
                  --query passwords[0].value -o tsv)

                az webapp config container set \
                  --name "$(webAppName)" \
                  --resource-group "$(resourceGroupName)" \
                  --docker-custom-image-name "${ACR_LOGIN_SERVER}/$(imageRepository):$(imageTag)" \
                  --docker-registry-server-url "https://${ACR_LOGIN_SERVER}" \
                  --docker-registry-server-user "$ACR_USERNAME" \
                  --docker-registry-server-password "$ACR_PASSWORD"

                az webapp config appsettings set \
                  --name "$(webAppName)" \
                  --resource-group "$(resourceGroupName)" \
                  --settings KEY_VAULT_URI="$(keyVaultUri)" WEBSITES_PORT="8000"
```

### What the pipeline does

The pipeline above has two stages:

1. **BuildAndPush** runs `az acr build` against the repository content and stores the image in ACR
2. **DeployAppService** points the existing web app at the new image tag and reapplies the required App Service settings

That means the deployment boundary stays consistent with the earlier manual App Service path:

- the image stays in ACR
- App Service stays the running host
- `KEY_VAULT_URI` stays the runtime locator
- the managed identity to Key Vault relationship stays outside the pipeline YAML

### Why the pipeline does not pass Key Vault secrets directly

The pipeline configures the image reference and App Service settings, but it does not inject the underlying OpenAI, Search, or PostgreSQL secrets into the pipeline YAML. Those values remain in Key Vault and are resolved at runtime by the web app through `DefaultAzureCredential`.

That keeps the separation of responsibilities intact:

- Azure DevOps deploys image and app settings
- App Service runs the container
- Key Vault stores runtime configuration and secrets
- managed identity authorizes the app to read those secrets

### Triggering a new deployment

With the YAML above:

- a commit to `main` starts the pipeline
- the pipeline builds a new image tagged with `$(Build.SourceVersion)`
- the App Service container configuration is updated to that image tag

The web app then restarts on the new container image and continues to use the same Key Vault and managed identity configuration.

## Container Apps deployment outline

This is the second of two alternative hosting paths shown in the article. Choose either the earlier App Service path or this Container Apps path. The steps below reuse the same container image and run it in Azure Container Apps. The general deployment boundary matches the separate [Azure Container Apps](<2026-09-21-Azure-Container-Apps.md>) notes, but the app here is only one retrieval service with public HTTP ingress.

Container Apps fits this sample because the runtime shape is one small HTTP API with no cluster management in the application setup flow. ACR stores the image, the Container Apps environment hosts the service boundary, and a [managed identity](https://learn.microsoft.com/azure/container-apps/managed-identity) is used for Key Vault access.

### Build and push image

`az acr build` runs the container build close to the registry and writes the image directly into ACR. That keeps the deployment path consistent with the later Container Apps image reference.

```bash
az acr build \
  --registry "$ACR_NAME" \
  --image "$IMAGE_NAME" \
  .
```

### Create the container app

This step turns the built image into a reachable HTTP service. The command:

- points the app at the ACR image
- enables external ingress on port `8000`
- assigns a system-managed identity
- passes only `KEY_VAULT_URI` as an environment variable
- sets small CPU and memory values appropriate for one lightweight API

```bash
ACR_LOGIN_SERVER=$(az acr show \
  --name "$ACR_NAME" \
  --resource-group "$RG" \
  --query loginServer -o tsv)

ACR_USERNAME=$(az acr credential show \
  --name "$ACR_NAME" \
  --query username -o tsv)

ACR_PASSWORD=$(az acr credential show \
  --name "$ACR_NAME" \
  --query passwords[0].value -o tsv)

az containerapp create \
  --name "$APP_NAME" \
  --resource-group "$RG" \
  --environment "$ACA_ENV" \
  --image "${ACR_LOGIN_SERVER}/${IMAGE_NAME}" \
  --target-port 8000 \
  --ingress external \
  --registry-server "$ACR_LOGIN_SERVER" \
  --registry-username "$ACR_USERNAME" \
  --registry-password "$ACR_PASSWORD" \
  --system-assigned \
  --cpu 0.5 \
  --memory 1.0Gi \
  --min-replicas 1 \
  --max-replicas 3 \
  --env-vars KEY_VAULT_URI="$KEY_VAULT_URI"
```

### Allow the container app to read Key Vault secrets

The managed identity created with the container app has no Key Vault permissions by default. This role assignment gives that identity read access to vault secrets, which is what the app needs at startup and during runtime configuration refresh. Because the vault was created with RBAC enabled, the access grant is an Azure role assignment rather than a Key Vault access policy.

```bash
APP_PRINCIPAL_ID=$(az containerapp show \
  --name "$APP_NAME" \
  --resource-group "$RG" \
  --query identity.principalId -o tsv)

KEY_VAULT_ID=$(az keyvault show \
  --name "$KEY_VAULT" \
  --resource-group "$RG" \
  --query id -o tsv)

az role assignment create \
  --assignee-object-id "$APP_PRINCIPAL_ID" \
  --assignee-principal-type ServicePrincipal \
  --role "Key Vault Secrets User" \
  --scope "$KEY_VAULT_ID"

az containerapp revision restart \
  --name "$APP_NAME" \
  --resource-group "$RG"
```

Read the application URL:

```bash
APP_FQDN=$(az containerapp show \
  --name "$APP_NAME" \
  --resource-group "$RG" \
  --query properties.configuration.ingress.fqdn -o tsv)

echo "https://${APP_FQDN}"
```

## Operational checks and common failure points

The full example has four external dependencies in one request path:

- Key Vault for runtime configuration
- Azure AI Search for retrieval
- Azure OpenAI for embeddings and chat
- PostgreSQL for session history when persistence is enabled

That means the first operational checks are dependency-oriented rather than framework-oriented.

### Search ingestion checks

Check indexer status after document uploads or schema changes:

```bash
az rest \
  --method GET \
  --url "https://${SEARCH_SERVICE}.search.windows.net/indexers/${SEARCH_INDEXER}/status?api-version=${SEARCH_API_VERSION}" \
  --headers "api-key=${SEARCH_ADMIN_KEY}"
```

Look for:

- a successful last run status
- item counts that match the expected blob set
- extraction or enrichment errors for unsupported or malformed files

### Container and application logs

Read recent logs from Container Apps:

```bash
az containerapp logs show \
  --name "$APP_NAME" \
  --resource-group "$RG" \
  --follow false \
  --tail 200
```

Useful failure boundaries:

- Key Vault access denied usually means the container app identity lacks `Key Vault Secrets User`
- Search 401 or 403 usually means the wrong query key or endpoint
- OpenAI 401, 404, or deployment errors usually mean a deployment name, region, or API version mismatch
- PostgreSQL connection failures usually mean firewall, SSL, or connection-string issues

### Request tracing shape

For a production-oriented version, add one request identifier per `/chat` call and log the main stages:

1. configuration resolved
2. retrieval started and finished
3. chat completion started and finished
4. history write started and finished

That makes it easier to distinguish retrieval failures from model failures or database failures.

## Smoke checks

These checks validate the two most important runtime contracts:

- the API process is reachable
- the retrieval and answer path can execute end to end

Health endpoint:

```bash
curl "https://${APP_FQDN}/health"
```

Chat request:

```bash
curl -X POST "https://${APP_FQDN}/chat" \
  -H "Content-Type: application/json" \
  -d '{
    "question": "Summarize the documents that mention Azure AI Search.",
    "top_k": 3
  }'
```

Expected runtime behavior:

- `/health` returns `{"status":"ok"}`
- `/chat` returns an answer string plus the retrieved source paths
- after new blobs are uploaded, rerunning the indexer refreshes the retrieval corpus
- with an indexer schedule configured, changed blobs are refreshed on the configured interval
- with persisted history enabled, repeated calls with the same `session_id` reuse prior conversation turns within the bounded history window

## Notes on the minimal shape

- The search index stores one record per blob. Large source files usually move to chunked indexing with a split skill.
- The runtime API only needs the search query key. The setup phase uses the admin key for index management.
- Key Vault stores both secrets and small configuration values such as endpoint URLs and deployment names, so the container only needs `KEY_VAULT_URI`.
- The same runtime contract can move behind private ingress, APIM, or another frontend without changing the retrieval loop.

## Getting documents from SharePoint

[SharePoint Online](https://learn.microsoft.com/sharepoint/introduction) can also act as the document source for the same retrieval architecture. Two common integration shapes appear in practice: a native [Azure AI Search SharePoint Online indexer](https://learn.microsoft.com/azure/search/search-how-to-index-sharepoint-online) path and a custom [Microsoft Graph](https://learn.microsoft.com/graph/overview)-based ingestion path.

The high-level split looks like this:

```mermaid
flowchart LR
    SP["SharePoint Online<br/>sites, libraries, files"]

    subgraph Managed path
        IDX["Azure AI Search<br/>SharePoint indexer"]
        IDX2["Search index"]
    end

    subgraph Custom path
        G["Microsoft Graph"]
        ING["Custom ingestion pipeline<br/>Functions / Logic Apps / Data Factory"]
        EXT["Text extraction / chunking / embeddings / ACL mapping"]
        IDX3["Azure AI Search index"]
    end

    SP --> IDX
    IDX --> IDX2

    SP --> G
    G --> ING
    ING --> EXT
    EXT --> IDX3
```

### Native SharePoint indexer path

This path keeps the ingestion model close to the blob indexer shape shown earlier in the article:

- SharePoint Online document libraries act as the source system
- Azure AI Search crawls the source on a schedule
- metadata and extracted content are mapped into the search index
- a skillset can still be added when enrichment is needed

This shape is typically used when the source is already in SharePoint document libraries, scheduled crawling is sufficient, and standard metadata extraction is enough for the search schema. The connector model follows the [SharePoint Online indexer](https://learn.microsoft.com/azure/search/search-how-to-index-sharepoint-online) data source and indexer pattern rather than a custom ingestion service.

The main tradeoff is control. The native connector reduces custom ingestion work, but it leaves less room for custom transformations, event-driven updates, cross-site orchestration, or application-specific security shaping.

### Graph API and custom ingestion path

This path separates source access from indexing and gives the application full control over how SharePoint content becomes retrieval records. In this model, Azure AI Search is the target index, not the built-in SharePoint crawler. The source-facing layer usually reads files and metadata through [Microsoft Graph drives and driveItems](https://learn.microsoft.com/graph/api/resources/driveitem?view=graph-rest-1.0), then uses a custom pipeline to shape retrieval-ready records.

That distinction matters operationally: this is not the low-code connector path configured only through Azure AI Search objects. It usually means application code or an ingestion workflow owned by the team, for example in Azure Functions, Logic Apps, Data Factory, or another scheduled/background process.

The high-level workflow looks like this:

```mermaid
flowchart LR
    SP["SharePoint Online"]
    GR["Microsoft Graph<br/>files + metadata + permissions"]
    PIPE["Ingestion pipeline"]
    CH["Chunk documents"]
    EMB["Generate embeddings"]
    IDX["Azure AI Search<br/>chunks + metadata + ACL fields"]
    APP["Chat/search application"]

    SP --> GR
    GR --> PIPE
    PIPE --> CH
    CH --> EMB
    CH --> IDX
    EMB --> IDX
    IDX --> APP
```

In this model, the ingestion pipeline can:

- read files and metadata through Microsoft Graph
- extract text from Office documents, PDFs, and other supported formats
- split long documents into chunk-level retrieval records
- generate embeddings for those chunks
- write metadata, vectors, and security fields into Azure AI Search

One minimal Python shape for the source-facing layer is an application identity that requests a Microsoft Graph token and calls the REST API directly:

```python
import requests
from azure.identity import DefaultAzureCredential

GRAPH_SCOPE = "https://graph.microsoft.com/.default"
GRAPH_ROOT = "https://graph.microsoft.com/v1.0"


def get_graph_headers() -> dict[str, str]:
    credential = DefaultAzureCredential()
    token = credential.get_token(GRAPH_SCOPE)
    return {
        "Authorization": f"Bearer {token.token}",
        "Accept": "application/json",
    }


def list_drive_items(site_id: str, drive_id: str) -> dict:
    response = requests.get(
        f"{GRAPH_ROOT}/sites/{site_id}/drives/{drive_id}/root/children",
        headers=get_graph_headers(),
        timeout=30,
    )
    response.raise_for_status()
    return response.json()
```

The authentication boundary is the important part of that example:

- `DefaultAzureCredential` resolves the local developer identity or the hosted managed identity
- the token scope is `https://graph.microsoft.com/.default`
- the Microsoft Entra application identity still needs the required Microsoft Graph application permissions for the SharePoint data being read

The example uses direct REST calls to keep the authentication and URL shape explicit. A typed client path is also available through the [Microsoft Graph Python SDK](https://github.com/microsoftgraph/msgraph-sdk-python). That SDK fits the same identity model, but the article keeps the REST example because it makes the request flow easier to inspect when building a custom ingestion pipeline.

From that starting point, the ingestion code can continue with site discovery, drive traversal, file download, metadata reads, delta queries, and permission extraction.

For update flow, the same architecture often uses [Microsoft Graph delta queries](https://learn.microsoft.com/graph/delta-query-overview) or [change notifications](https://learn.microsoft.com/graph/change-notifications-overview) so the search index can follow SharePoint changes without full recrawls.

Typical fields in the final index shape include:

- `documentId`
- `siteId`
- `driveId`
- `itemId`
- `title`
- `path` or source URL
- `lastModifiedDateTime`
- `author`
- `content`
- `chunkText`
- `embedding`
- permission or group identifier fields used for filtering

This shape is commonly used when the retrieval layer needs custom chunking, near-real-time synchronization, cross-source aggregation, or explicit security trimming logic.

### Security and permissions

The main design boundary is authorization continuity between SharePoint and the retrieval index.

If the application must return only documents that the caller can access in SharePoint, the ingestion path has to carry that security model into Azure AI Search. In practice, that usually means:

- reading ACL or group membership information from SharePoint or Microsoft Graph
- storing principal or group identifiers in the index
- applying query-time filters based on the authenticated user

```mermaid
flowchart LR
    SP["SharePoint item"]
    GR["Microsoft Graph<br/>permissions + group membership"]
    MAP["Ingestion mapping<br/>allowedUsers / allowedGroups"]
    IDX["Azure AI Search document<br/>content + metadata + ACL fields"]
    APP["Application query"]
    USER["Authenticated user<br/>userId + groupIds"]
    FILT["Query-time security filter"]

    SP --> GR
    GR --> MAP
    MAP --> IDX
    USER --> APP
    APP --> FILT
    FILT --> IDX
```

The retrieval layer should not assume that SharePoint permissions automatically carry into Azure AI Search unless the chosen connector explicitly supports that exact security model. For the custom path, the relevant boundary is usually the application of [Microsoft Graph permissions data](https://learn.microsoft.com/graph/permissions-selected-overview) or related membership information during indexing and query-time filtering.

### Practical retrieval shape for SharePoint-backed RAG

For a chat or RAG application, the common logical structure stays the same as the blob-based flow earlier in the article:

- SharePoint remains the source of truth for files
- the ingestion layer produces searchable chunk records
- Azure AI Search stores chunk text, vectors, metadata, and security fields
- the application queries with [hybrid retrieval](https://learn.microsoft.com/azure/search/hybrid-search-overview) and can add [semantic ranking](https://learn.microsoft.com/azure/search/semantic-search-overview)
- citations point back to the original SharePoint URL

That keeps the application runtime contract unchanged even though the source system is different: retrieve records, build context, answer, and return citations.
