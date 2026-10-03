<!-- tags: copilot, azure, foundry, deepseek, tools -->

# Using GitHub Copilot CLI with Azure Foundry Models

[Azure Foundry](https://learn.microsoft.com/azure/ai-foundry/) can expose both of the following endpoint forms:

```
https://<your-hub-id>.services.ai.azure.com/
https://<your-hub-id>.openai.azure.com/openai/v1
```

In Azure Foundry, a `<deployment-id>` such as `gpt-5.4-deployment` refers to a deployment backed by an underlying `<model-id>` such as `gpt-5.4`.

## Using providers.json

The `$HOME/.copilot/providers.json` [file](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-config-dir-reference#providersjson) can define an Azure provider and model mapping:

```json
{
	"providers": [
		{
			"name": "my-provider",
			"type": "azure",
			"baseUrl": "https://<your-hub-id>.services.ai.azure.com/openai/v1/",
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
export COPILOT_PROVIDER_BASE_URL=https://<your-hub-id>.services.ai.azure.com/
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

export COPILOT_PROVIDER_BASE_URL=https://<your-hub-id>.services.ai.azure.com/
export COPILOT_PROVIDER_TYPE=azure
export COPILOT_PROVIDER_API_KEY="..."
export COPILOT_PROVIDER_WIRE_API=responses
export COPILOT_MODEL=<deployment-id>

export COPILOT_OFFLINE=true

copilot --disable-client-telemetry "$@"
}
```

The `providers.json` variant is:

```bash
cop2() {

export COPILOT_OFFLINE=true
export MY_AZURE_COPILOT_API_KEY="..."
export COPILOT_PROVIDERS_CONFIG="${2:-$HOME/.copilot/providers.json}"

copilot --disable-client-telemetry --model my-provider/my-model "$@"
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
COPILOT_PROVIDER_BASE_URL=https://<your-hub-id>.services.ai.azure.com/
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

