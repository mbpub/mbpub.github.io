<!-- tags: copilot, azure, foundry, deepseek, tools -->

# Using GitHub Copilot CLI with Azure Foundry Models

[Azure Foundry](https://learn.microsoft.com/azure/ai-foundry/) can expose several related endpoint families. The main differences are host family, REST surface, and where the selected deployment or model is carried for each request.

In the table below, `<deployment-id>` means the deployment alias used in requests. In Azure Foundry, a `<deployment-id>` such as `gpt-5.4-deployment` refers to a deployment backed by an underlying `<model-id>` such as `gpt-5.4`. `<model-id>` means that underlying model identifier behind the deployment.

| Family | How `<deployment-id>` or `<model-id>` is passed | Explanation | Docs | Example URLs |
| --- | --- | --- | --- | --- |
| OpenAI-compatible v1 | **Body**: pass `"model": "<deployment-id>"`. In this family, the `model` field carries the deployment name rather than a deployment segment in the URL. | OpenAI-style `/openai/v1/...` surface for tools and SDKs that expect OpenAI-compatible endpoints. This family includes `/responses`, `/chat/completions`, `/embeddings`, `/evals`, and `/fine_tuning/alpha/graders/`. | [Azure OpenAI in Microsoft Foundry Models v1 API](https://learn.microsoft.com/en-us/azure/foundry/openai/api-version-lifecycle)<br>[Azure OpenAI REST API reference](https://learn.microsoft.com/en-us/rest/api/microsoft-foundry/azureopenai/chat?view=rest-microsoft-foundry-v1-preview&preserve-view=true) | `https://<your-resource>.services.ai.azure.com/openai/v1/`<hr>`https://<your-resource>.openai.azure.com/openai/v1/responses`<hr>`https://<your-resource>.openai.azure.com/openai/v1/chat/completions` |
| Anthropic-compatible Messages API | **Body**: pass `"model": "auto"` or `"model": "<deployment-id>"`. The selector stays in the request body rather than in the URL. | Anthropic-style Messages surface for Claude models. Microsoft Learn documents this as `Messages API` at `/anthropic/v1/messages`. In the Foundry model router docs it is resource-only, works with Claude models, and uses the `x-api-key` header rather than `api-key`. | [Model router overview](https://learn.microsoft.com/en-us/azure/foundry/openai/concepts/model-router)<br>[Use the Messages API](https://learn.microsoft.com/en-us/azure/foundry/openai/how-to/model-router-apis#use-the-messages-api) | `https://<your-resource>.services.ai.azure.com/anthropic/v1/messages` |
| Azure-native Responses API | **Body**: pass `"model": "<deployment-id>"`. The preview reference documents `model` as the deployment name for the request. | Azure-native Responses route on the `cognitiveservices.azure.com` host. This surface uses `api-version` in the query string rather than the v1 base path format. | [Azure OpenAI REST API preview reference](https://learn.microsoft.com/en-us/azure/ai-services/openai/reference-preview-latest) | `https://<your-resource>.cognitiveservices.azure.com/openai/responses?api-version=2025-04-01-preview` |
| Azure AI Model Inference | **Body**: on Foundry model resource endpoints, pass the deployment alias as `model`, for example `"model": "<deployment-id>"`. The generic REST reference also shows relative operation paths such as `POST /chat/completions`, which omit the full endpoint prefix. | Azure AI Model Inference surface on `services.ai.azure.com`. This family covers chat completions, model info, text embeddings, and image embeddings. The Foundry endpoints documentation defines deployments as aliases for model access and states that requests use the deployment name. | [Endpoints for Microsoft Foundry Models](https://learn.microsoft.com/en-us/azure/foundry/foundry-models/concepts/endpoints)<br>[Azure AI Model Inference REST API](https://learn.microsoft.com/en-us/rest/api/microsoft-foundry/modelinference/) | `https://<your-resource>.services.ai.azure.com/models/chat/completions?api-version=2024-05-01-preview` |
| Deployment-scoped Azure OpenAI | **URL path**: pass the deployment in the route itself, for example `/openai/deployments/<deployment-id>/chat/completions?api-version=2024-02-01`. | Classic Azure OpenAI surface on `openai.azure.com` with deployment selection in the URL path. This family covers chat completions, embeddings, and other deployment-scoped operations documented in the Azure OpenAI references. | [Azure OpenAI REST API reference](https://learn.microsoft.com/en-us/azure/ai-services/openai/reference)<br>[Azure OpenAI REST API preview reference](https://learn.microsoft.com/en-us/azure/ai-services/openai/reference-preview-latest) | `https://<your-resource>.openai.azure.com/openai/deployments/<deployment-id>`<hr>`https://<your-resource>.openai.azure.com/openai/deployments/<deployment-id>/chat/completions?api-version=2024-02-01` |

`services.ai.azure.com` and `cognitiveservices.azure.com` are Azure AI Foundry or Azure AI Services endpoint families. `openai.azure.com` is the Azure OpenAI resource family. The `/openai/deployments/<deployment-id>/...` routes are deployment-oriented Azure OpenAI endpoints. The `/openai/v1/...` surface is OpenAI-compatible, `/anthropic/v1/...` is Anthropic-compatible, and the `...?api-version=...` routes are Azure-native REST endpoints.

For request routing, the main distinction is whether the selector is carried in the body or in the URL path. On `/openai/v1/...` routes, on the Azure-native `/openai/responses?api-version=...` route, and on Foundry model resource endpoints, the request body carries a `model` field. In the Azure documentation for these families, that `model` value is the deployment name, for example:

```json
{
	"model": "<deployment-id>",
	"messages": [
		{ "role": "user", "content": "Hello" }
	]
}
```

On `/anthropic/v1/messages`, the request body also carries a `model` field. In the model router documentation, that field is `auto` or a model router deployment name. On `/openai/deployments/<deployment-id>/...` endpoints, the deployment is identified in the URL path. The request body then carries the conversation, generation parameters, and other operation fields instead of a deployment selector. For Azure AI Model Inference, Microsoft Learn describes deployments as aliases for model access and states that the deployment name is used in requests on the Foundry resource endpoint. The generic REST reference also shows relative operation examples such as `POST /chat/completions`; those examples omit the full endpoint prefix, which makes the selector placement less obvious at first reading.

## Using providers.json

The `$HOME/.copilot/providers.json` [file](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-config-dir-reference#providersjson) can define an Azure provider and model mapping:

```json
{
	"providers": [
		{
			"name": "my-provider",
			"type": "azure",
			"baseUrl": "https://<your-resource>.services.ai.azure.com/openai/v1/",
			"apiKeyCommand": "sh -lc 'printf %s \"$MY_AZURE_COPILOT_API_KEY\"'",
			"wireApi": "responses"
		}
	],
	"models": [
		{
			"id": "my-model",
			"provider": "my-provider",
			"wireModel": "<deployment-id>",
			"modelId": "<model-id>",
			"capabilities": {
				"supports": {
					"vision": true,
					"toolCalls": true,
					"streaming": true
				}
			}
		}
	]
}
```

The `apiKey` field can be used directly instead of `apiKeyCommand`. The `apiKeyCommand` example above is Bash-specific.

Copilot reads `providers.json` from its default location. It can also be set explicitly with `export COPILOT_PROVIDERS_CONFIG="$HOME/.copilot/providers.json"`. When `COPILOT_PROVIDERS_CONFIG` is set, that file takes precedence over the `COPILOT_PROVIDER_*` environment variables shown in the next section.

Select the model with `--model my-provider/my-model` on the command line or with the `/model` command inside Copilot CLI.

## Using Environment Variables

Environment variables can configure the same connection for a single model. This covers the basic settings but not the full `providers.json` surface:

```bash
export COPILOT_PROVIDER_BASE_URL=https://<your-resource>.services.ai.azure.com/
export COPILOT_PROVIDER_TYPE=azure
export COPILOT_PROVIDER_API_KEY=...
export COPILOT_PROVIDER_WIRE_API=responses
export COPILOT_MODEL=<deployment-id>
```

## Other Settings

Related runtime settings include the following:

```bash
export COPILOT_OFFLINE=true
```

To start `copilot` with client telemetry disabled:

```bash
copilot --disable-client-telemetry "$@"
```

## Bashrc

The following `~/.bashrc` helper functions wrap the same settings for Git Bash on Windows. They define `cop1` and `cop2` side by side:

```bash
cop1() {

export COPILOT_PROVIDER_BASE_URL=https://<your-resource>.services.ai.azure.com/
export COPILOT_PROVIDER_TYPE=azure
export COPILOT_PROVIDER_API_KEY="..."
export COPILOT_PROVIDER_WIRE_API=responses
export COPILOT_MODEL=<deployment-id>

export COPILOT_OFFLINE=true

copilot --disable-client-telemetry --allow-all-urls "$@"
}
```

The `providers.json` variant is:

```bash
cop2() {

export COPILOT_OFFLINE=true
export MY_AZURE_COPILOT_API_KEY="..."
export COPILOT_PROVIDERS_CONFIG="${2:-$HOME/.copilot/providers.json}"

copilot --disable-client-telemetry --allow-all-urls --model my-provider/my-model "$@"
}
```

## Appendix: DeepSeek via the OpenAI Responses API

[DeepSeek documents](https://api-docs.deepseek.com/guides/responses_api/) an OpenAI-compatible Responses API with `base_url` set to `https://api.deepseek.com`. Copilot CLI documents `openai` as the provider type for OpenAI-compatible endpoints and `responses` as the wire API for Responses-based providers.

For `providers.json`, the same pattern works with a normal OpenAI-compatible provider:

```json
{
	"providers": [
		{
			"name": "deepseek",
			"type": "openai",
			"baseUrl": "https://api.deepseek.com",
			"apiKeyCommand": "sh -lc 'printf %s \"$DEEPSEEK_API_KEY\"'",
			"wireApi": "responses"
		}
	],
	"models": [
		{
			"id": "deepseek-flash",
			"provider": "deepseek",
			"wireModel": "deepseek-flash",
			"modelId": "deepseek-flash",
			"capabilities": {
				"supports": {
					"vision": true,
					"toolCalls": true,
					"streaming": true
				}
			}
		}
	]
}
```

The same setup with environment variables is:

```bash
export COPILOT_PROVIDER_BASE_URL=https://api.deepseek.com
export COPILOT_PROVIDER_TYPE=openai
export COPILOT_PROVIDER_API_KEY=...
export COPILOT_PROVIDER_WIRE_API=responses
export COPILOT_MODEL=deepseek-flash
```

Select the model with `--model deepseek/deepseek-flash` when using `providers.json`, or with `COPILOT_MODEL=deepseek-flash` when using environment variables.

DeepSeek also documents `deepseek-v4-pro` on the same Responses API endpoint. For that model, replace `deepseek-flash` with `deepseek-v4-pro`. The DeepSeek Responses API guide documents image input for `deepseek-flash`.

## Appendix: Docker SBX for Copilot CLI

[Docker Sandboxes](https://docs.docker.com/ai/sandboxes/) provides an `sbx` CLI for running tools such as Copilot inside a containerized sandbox. The Docker documentation for installation, the Copilot agent page, credentials, environment files, and settings is:

- [Install Docker Sandboxes](https://docs.docker.com/ai/sandboxes/install/)
- [Copilot with Docker Sandboxes](https://docs.docker.com/ai/sandboxes/agents/copilot/)
- [Configure credentials and secrets](https://docs.docker.com/ai/sandboxes/configuration/credentials/)
- [Use environment files](https://docs.docker.com/ai/sandboxes/configuration/environment-files/)
- [Configure settings](https://docs.docker.com/ai/sandboxes/configuration/settings/)
- [Use sandboxes and workspaces](https://docs.docker.com/ai/sandboxes/usage/)

On Windows, the setup starts by enabling the Hypervisor Platform feature in PowerShell:

```powershell
Enable-WindowsOptionalFeature -Online -FeatureName HypervisorPlatform -All
```

The remaining setup is done from Bash. This installs the GitHub CLI and Docker Sandboxes CLI, authenticates GitHub, stores a `github` secret for the sandbox from `gh auth token`, creates or signs in to the Docker sandbox environment, and runs Copilot inside the sandbox:

```bash
export DO_NOT_TRACK=true
export GH_TELEMETRY=false

winget install GitHub.cli
gh auth login

winget install -h Docker.sbx
sbx settings set telemetry.disabled true
sbx daemon restart

sbx secret set github --command 'gh auth token'
sbx

cd /path/to/project
sbx run copilot
```

Docker documents `telemetry.disabled` as the setting that disables usage analytics for the local `sbx` CLI and daemon, including the MCP gateway. The CLI uses the setting on the next invocation, and the daemon applies it after restart.

Sandboxed Copilot can receive configuration through secrets, direct environment variables, or a shell env file passed to `sbx run`. Docker also documents [`sbxenv.yaml` environment files](https://docs.docker.com/ai/sandboxes/configuration/environment-files/) for declaring workspace mounts and sandbox settings. Together, these make it possible to keep the Copilot process isolated while still passing provider configuration such as Azure Foundry endpoint and model settings into the container.

When Copilot should use an external model provider instead of a sandbox-local model endpoint, the Docker sandbox local model server can be disabled before restarting the daemon:

```bash
sbx settings set model.server.enabled false
sbx daemon restart

sbx run --env-file /path/to/copilot.env copilot
```

With the local model server disabled, Copilot uses the provider configuration passed into the sandbox. For Azure Foundry, the same environment variables from the earlier section can be placed in an env file and then injected with `--env-file`:

```bash
COPILOT_PROVIDER_BASE_URL=https://<your-resource>.services.ai.azure.com/
COPILOT_PROVIDER_TYPE=azure
COPILOT_PROVIDER_API_KEY=...
COPILOT_PROVIDER_WIRE_API=responses
COPILOT_MODEL=<deployment-id>
```

The sandbox can then run Copilot with that configuration:

```bash
sbx run --env-file /path/to/copilot.env copilot
```

For one-off values, `sbx run --env ... copilot` can be used instead of `--env-file`. Persistent secret values can be stored with `sbx secret set ...` as documented in the Docker Sandboxes credentials documentation.

`providers.json` also works in a sandbox, but sandboxes do not automatically use user-level host configuration. A host file such as `~/.copilot/providers.json` is therefore not picked up unless that file is made available inside the sandbox and `COPILOT_PROVIDERS_CONFIG` points to its in-sandbox path. When `providers.json` uses `apiKeyCommand`, that command runs inside the sandbox, so any referenced environment variables or helper commands must also exist inside the sandbox.

Docker documents that `sbx run` mounts the current directory when no workspace path is passed, and that additional directories can be mounted as extra workspaces. That makes two straightforward layouts possible:

1. Put `providers.json` in the primary mounted project and set `COPILOT_PROVIDERS_CONFIG` to that project-local path.
2. Mount a separate config directory read-only and set `COPILOT_PROVIDERS_CONFIG` to the mounted target path inside the sandbox.

For example, this mounts a separate config directory at `/workspace/copilot-config` and then points Copilot at `providers.json` from that location:

```bash
sbx run --env COPILOT_PROVIDERS_CONFIG=/workspace/copilot-config/providers.json \
  copilot /path/to/project /path/to/copilot-config:/workspace/copilot-config:ro \
  -- --model my-provider/my-model
```

The same sandbox launch can also be driven by a plain shell env file:

```bash
MY_AZURE_COPILOT_API_KEY=...
COPILOT_PROVIDERS_CONFIG=/workspace/copilot-config/providers.json
```

and then:

```bash
sbx run --env-file /path/to/copilot.env \
  copilot /path/to/project /path/to/copilot-config:/workspace/copilot-config:ro \
  -- --model my-provider/my-model
```

For files outside the initial project directory, Docker `sbx` documents two relevant rules:

1. The first workspace passed to `sbx run` is the primary workspace and the agent starts there. Additional directories can be mounted alongside it, optionally read-only, and can be assigned a different target path inside the sandbox.
2. The `sbxenv.yaml` format documented by Docker exposes the same idea through `workspace` and `additionalWorkspaces`, and Docker documents keeping that file outside mounted directories unless it is intentionally shared read-only from the workspace root.

