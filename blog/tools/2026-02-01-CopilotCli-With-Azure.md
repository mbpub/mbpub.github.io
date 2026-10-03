<!-- tags: copilot, azure, foundry, deepseek, tools -->

# Using GitHub Copilot CLI with Azure Foundry Models

We will use [GitHub Copilot CLI](https://docs.github.com/en/copilot/how-tos/copilot-cli/set-up-copilot-cli/install-copilot-cli) locally in offline mode `COPILOT_OFFLINE=true` with external Azure Foundry models. In [offline mode](https://docs.github.com/en/copilot/how-tos/copilot-cli/set-up-copilot-cli/authenticate-copilot-cli#offline-mode), no login to GutHub is needed.

## Understanding Azure Foundry Model URLs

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

Environment variables can configure the same connection for a single model. This covers the basic settings but not the full `providers.json` surface. Capability flags such as vision can also be exposed through environment variables:

```bash
export COPILOT_PROVIDER_BASE_URL=https://<your-resource>.services.ai.azure.com/
export COPILOT_PROVIDER_TYPE=azure
export COPILOT_PROVIDER_API_KEY=...
export COPILOT_PROVIDER_WIRE_API=responses
export COPILOT_PROVIDER_VISION=true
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
export COPILOT_PROVIDER_VISION=true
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
export COPILOT_PROVIDER_VISION=true
export COPILOT_MODEL=deepseek-flash
```

Select the model with `--model deepseek/deepseek-flash` when using `providers.json`, or with `COPILOT_MODEL=deepseek-flash` when using environment variables.

DeepSeek also documents `deepseek-v4-pro` on the same Responses API endpoint. For that model, replace `deepseek-flash` with `deepseek-v4-pro`. The DeepSeek Responses API guide documents image input for `deepseek-flash`.

## Appendix: Using Hax with Azure OpenAI-compatible endpoints

The [Hax provider documentation](https://usehax.dev/man/hax-providers.7.html) states that for an OpenAI-shaped endpoint elsewhere, such as Azure OpenAI-compatible `/openai/v1/...` endpoints, Hax uses either a custom provider in `config.json` or the one-off `openai-compatible` provider. The examples below use the `openai.azure.com` host family; the same pattern also applies to `services.ai.azure.com` when that resource exposes `/openai/v1`.

For a persistent setup, add a custom provider to `config.json`:

```json
{
  "providers": {
    "azure-foundry": {
      "display_name": "Azure Foundry",
      "api": "openai-responses",
      "base_url": "https://<your-resource>.openai.azure.com/openai/v1",
      "api_key_env": "AZURE_OPENAI_API_KEY",
      "system_message": "developer"
    }
  }
}
```

With that provider configured, select the Azure deployment name as the model:

```bash
export AZURE_OPENAI_API_KEY=...
hax --provider=azure-foundry --model=<deployment-id>
```

The same documentation also defines a one-off `openai-compatible` provider for quick tests and scripts. For Azure OpenAI-compatible Responses endpoints, set the base URL, API key, and Responses dialect explicitly:

```bash
export HAX_PROVIDER=openai-compatible
export HAX_OPENAI_DISPLAY_NAME="Azure Foundry"
export HAX_OPENAI_BASE_URL="https://<your-resource>.openai.azure.com/openai/v1"
export HAX_OPENAI_API_KEY=...
export HAX_OPENAI_API=responses
export HAX_OPENAI_SYSTEM_MESSAGE=developer
export HAX_MODEL=<deployment-id>

hax
```

In both configurations, `<deployment-id>` is the Azure deployment alias passed as the OpenAI-compatible `model` value. Hax documents `system_message=developer` for proxies in front of OpenAI models so the system prompt is sent in the developer-message form used by recent GPT models.

To get `@`+TAB work in `hax` we need to install `fxf`

```bash
sudo apt install fzf
```

And to avoid `Failed to open /dev/tty` if used with `inclus`, we need to use:

```bash
incus exec -t copilot-dev -- runuser -l dev -c 'script -q -c "bash -ic hax" /dev/null'
```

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

Given we are using GitHub Copilot CLI with `COPILOT_OFFLINE=true`, we do **not** need to login to GitHub and copy `gt auth token`  as `sbx secret`. The remaining setup is done from Git Bash:

```bash
export DO_NOT_TRACK=true

winget install -h Docker.sbx
sbx settings set telemetry.disabled true
sbx settings set clipboard.imagePaste true
sbx daemon restart

sbx

cd /path/to/project
# we need to set env variables before we run this
# sbx run copilot
```

> Docker documents `telemetry.disabled` as the setting that disables usage analytics for the local `sbx` CLI and daemon, including the MCP gateway. The CLI uses the setting on the next invocation, and the daemon applies it after restart.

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
COPILOT_PROVIDER_VISION=true
COPILOT_MODEL=<deployment-id>
COPILOT_OFFLINE=true
```

The sandbox can then run Copilot with that configuration:

```bash
sbx run --env-file /path/to/copilot.env copilot
```

For one-off values, `sbx run --env ... copilot` can be used instead of `--env-file`. Persistent secret values can be stored with `sbx secret set ...` as documented in the Docker Sandboxes credentials documentation. Te following can be added to `~/.bashrc`:

```bash
cop3() {

  sbx run \
    --env COPILOT_PROVIDER_BASE_URL=https://<your-resource>.services.ai.azure.com/ \
    --env COPILOT_PROVIDER_TYPE=azure \
    --env COPILOT_PROVIDER_API_KEY="${AZURE_OPENAI_API_KEY}" \
    --env COPILOT_PROVIDER_WIRE_API=responses \
    --env COPILOT_PROVIDER_VISION=true \
    --env COPILOT_MODEL=<deployment-id> \
    --env COPILOT_OFFLINE=true \
    copilot . -- --disable-client-telemetry
}
```

The `providers.json` also works in a sandbox, but sandboxes do not automatically use user-level host configuration. A host file such as `~/.copilot/providers.json` is therefore not picked up unless that file is made available inside the sandbox and `COPILOT_PROVIDERS_CONFIG` points to its in-sandbox path. When `providers.json` uses `apiKeyCommand`, that command runs inside the sandbox, so any referenced environment variables or helper commands must also exist inside the sandbox.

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

## Appendix: Incus in WSL2 from a VS Code Terminal

[Incus](https://linuxcontainers.org/incus/docs/main/) can provide a Linux container runtime while VS Code remains the editor and terminal frontend on Windows. In this layout, Incus runs inside WSL2, the project directory is mounted into the container, and Copilot CLI runs inside that container.

When the source tree is stored on the Windows filesystem, the container can mount the WSL view of that path, for example `/mnt/c/Users/you/project`. Access through `/mnt/c/...` is typically slower than the native Linux filesystem, but the mount path still works when the repository must remain on Windows storage.

### 1) Launch a container in WSL2

From a WSL2 shell:

```bash
incus launch images:ubuntu/24.04 copilot-dev

# open root shell in container
incus exec copilot-dev -- bash

```

### 2) Create a non-root user in the container

In that root shell, the `dev` user can be created with a home directory and an empty password. The account remains a normal non-`sudo` user for daily Copilot work:

```bash
useradd -m dev
passwd -d dev
```

Create the container-local `/workspace` directory and assign that directory itself to `dev`:

```bash
mkdir -p /workspace
chown dev:dev /workspace
```

### 3) Install Node.js and base tools in the container

From the root shell, install the required packages first:

```bash
apt update
apt install -y curl git unzip build-essential ripgrep jq
```

Then switch to `dev` and install Node.js in the user account with `fnm`. The Node.js download page lists current installation routes:

```bash
su - dev
curl -o- https://fnm.vercel.app/install | bash
source ~/.bashrc
fnm install --use 26
```

Verify the runtime:

```bash
node -v
npm -v
```

### 4) Install GitHub Copilot CLI

The current npm package shown in the GitHub installation documentation is:

```bash
npm install -g @github/copilot
```

Then start the CLI with:

```bash
copilot
```

If a specific environment needs a different install route, check the current GitHub Copilot CLI installation documentation for that platform.

### 5) Export Copilot CLI environment variables inside the container

The same Azure provider variables from the earlier sections can be exported inside the Incus container before starting Copilot CLI:

```bash
export COPILOT_PROVIDER_BASE_URL=https://<your-resource>.services.ai.azure.com/
export COPILOT_PROVIDER_TYPE=azure
export COPILOT_PROVIDER_API_KEY=...
export COPILOT_PROVIDER_WIRE_API=responses
export COPILOT_PROVIDER_VISION=true
export COPILOT_MODEL=<deployment-id>
export COPILOT_OFFLINE=true
```

Then start Copilot CLI in that shell:

```bash
copilot --disable-client-telemetry
```

After the project directory is mounted, the same variables can be injected from WSL2 while still running Copilot CLI as `dev`:

```bash
incus exec copilot-dev -- su - dev -c "bash -lc 'export COPILOT_PROVIDER_BASE_URL=https://<your-resource>.services.ai.azure.com/ && export COPILOT_PROVIDER_TYPE=azure && export COPILOT_PROVIDER_API_KEY=... && export COPILOT_PROVIDER_WIRE_API=responses && export COPILOT_PROVIDER_VISION=true && export COPILOT_MODEL=<deployment-id> && export COPILOT_OFFLINE=true && cd /workspace/project && copilot --disable-client-telemetry'"
```

For repeated use, the same exports can be appended to `~/.bashrc` inside the container:

```bash
cat >> ~/.bashrc <<'"'"'EOF'"'"'
export COPILOT_PROVIDER_BASE_URL=https://<your-resource>.services.ai.azure.com/
export COPILOT_PROVIDER_TYPE=azure
export COPILOT_PROVIDER_API_KEY=...
export COPILOT_PROVIDER_WIRE_API=responses
export COPILOT_PROVIDER_VISION=true
export COPILOT_MODEL=<deployment-id>
export COPILOT_OFFLINE=true
EOF
```

After reloading the shell, Copilot CLI starts with the same provider settings from any shell in that container.

### 6) Create a named snapshot and restore a clean container

Incus snapshots capture the container state. A named snapshot can be created after the base packages, Node.js, and Copilot CLI are installed, and then restored later to return the container to that state.

Create a named snapshot from WSL2:

```bash
incus snapshot create copilot-dev clean-base
```

List snapshots:

```bash
incus snapshot list copilot-dev
```

After the project directory is mounted, work in the container with Copilot:

```bash
incus exec copilot-dev -- su - dev -c 'cd /workspace/project && copilot'
```

Restore the named snapshot when the container filesystem needs to return to the saved state:

```bash
incus snapshot restore copilot-dev clean-base
```

Start the container again if needed and reopen the shell:

```bash
incus start copilot-dev
incus exec copilot-dev -- su - dev
```

When the project directory is mounted from `/mnt/c/...`, restoring the snapshot resets the container root filesystem and container configuration, but it does not revert changes made in the mounted project directory on the host filesystem. If the `/workspace/project` disk device was added after the snapshot was created, add that device again from WSL2 before returning to the mounted repository. For a clean working tree on a mounted repository, the repository itself also needs to be reset separately. That can be done with Git inside the mounted project or by keeping the repository inside the container filesystem instead of on a Windows-backed mount.

> If the saved base state needs to be replaced:
>
> ```bash
> incus stop copilot-dev --force
> incus snapshot restore copilot-dev clean-base
>
> incus start copilot-dev
> incus exec copilot-dev -- su - dev
> # edit as needed ...
>
> # ensure the mounted project device is absent before saving the base snapshot
> incus config device remove copilot-dev project  # only if it exists
>
> incus stop copilot-dev --force
> incus snapshot delete copilot-dev clean-base
> incus snapshot create copilot-dev clean-base
> incus start copilot-dev
> ```

To view space used in disk by incus images use in WSL:

```bash
sudo du -sh /var/lib/incus/storage-pools
```

### 7) Mount the project folder into the container

For a Windows path such as `C:\Users\you\project`, the corresponding WSL2 path is `/mnt/c/Users/you/project`.

Add the mount from WSL2:

```bash
incus config device add copilot-dev project disk source=/mnt/c/Users/you/project path=/workspace/project
```

Verify that the files are visible:

```bash
incus exec copilot-dev -- ls -la /workspace/project
```

When `/workspace/project` points at Windows-backed files, ownership and permission behavior can still reflect the mounted filesystem rather than standard Linux ownership.

### 8) Use the container from the VS Code terminal

Two terminal flows are common from VS Code after the project path is mounted.

#### Option A: VS Code connected to WSL2

Open VS Code on Windows, connect with the Remote - WSL extension, open the WSL workspace, and run:

```bash
incus exec copilot-dev -- su - dev
cd /workspace/project
copilot
```

#### Option B: Open a shell directly as the container user

From the VS Code WSL terminal:

```bash
incus exec copilot-dev -- su - dev
cd /workspace/project
```

### 9) Add a helper alias in WSL2

In the WSL2 shell:

```bash
alias cdev='incus exec copilot-dev -- su - dev'
```

Then enter the container and work in the mounted project:

```bash
cdev
cd /workspace/project
copilot
```

The same pattern also works as a one-shot command:

```bash
incus exec copilot-dev -- su - dev -c 'cd /workspace/project && copilot'
```

In this layout, the `dev` account is a normal non-`sudo` user, so `copilot --yolo` does not cross into container root privileges by itself. The approval bypass still applies to every action available to `dev`, including edits in `/workspace/project` and other user-writable paths. Because `/workspace/project` is a bind mount, writes there apply directly to the host copy of the repository.

### Helper script: restore, remount, and start Copilot CLI

The default flow below only replaces the mounted project path and starts Copilot CLI. Snapshot restore is available as an explicit `--restore` option for cases where the container filesystem needs to return to `clean-base` before the session starts. Arguments after `--` are passed through to `copilot`, so flags such as `--yolo` can be forwarded explicitly.

```bash
#!/usr/bin/env bash
set -euo pipefail

CONTAINER="copilot-dev"
SNAPSHOT="clean-base"
DEVICE_NAME="project"
CONTAINER_PATH="/workspace/project"

restore_first=false
target_input=""
copilot_args=()

while [[ $# -gt 0 ]]; do
  case "$1" in
    --restore)
      restore_first=true
      shift
      ;;
    --)
      shift
      copilot_args=("$@")
      break
      ;;
    -*)
      echo "Unknown option: $1" >&2
      echo "Usage: $0 [--restore] [project-path] [-- copilot-args...]" >&2
      exit 1
      ;;
    *)
      if [[ -n "$target_input" ]]; then
        echo "Usage: $0 [--restore] [project-path] [-- copilot-args...]" >&2
        exit 1
      fi
      target_input="$1"
      shift
      ;;
  esac
done

if [[ -z "$target_input" ]]; then
  target_input="$(pwd -P)"
  read -r -p "Mount current directory '$target_input' into ${CONTAINER}:${CONTAINER_PATH}? [y/N] " reply
  [[ "$reply" =~ ^[Yy]$ ]] || exit 0
fi

if ! target_dir="$(readlink -f -- "$target_input")"; then
  echo "Unable to resolve path: $target_input" >&2
  exit 1
fi

if [[ ! -d "$target_dir" ]]; then
  echo "Directory not found: $target_dir" >&2
  exit 1
fi

incus info "$CONTAINER" >/dev/null

if "$restore_first"; then
  incus stop "$CONTAINER" --force >/dev/null 2>&1 || true
  incus snapshot restore "$CONTAINER" "$SNAPSHOT"
fi

while IFS= read -r device_name; do
  [[ -n "$device_name" ]] || continue
  incus config device remove "$CONTAINER" "$device_name" >/dev/null 2>&1
done < <(
  incus config device show "$CONTAINER" | awk -v target_path="$CONTAINER_PATH" '
    /^[^[:space:]].*:$/ {
      if (device_name != "" && type == "disk" && path == target_path) {
        print device_name
      }
      device_name = substr($1, 1, length($1) - 1)
      type = ""
      path = ""
      next
    }
    /^[[:space:]]+type:[[:space:]]*/ { type = $2; next }
    /^[[:space:]]+path:[[:space:]]*/ { path = $2; next }
    END {
      if (device_name != "" && type == "disk" && path == target_path) {
        print device_name
      }
    }
  '
)

incus config device add "$CONTAINER" "$DEVICE_NAME" disk source="$target_dir" path="$CONTAINER_PATH" >/dev/null 2>&1
incus start "$CONTAINER" >/dev/null 2>&1 || true

cmd='cd /workspace/project && copilot --disable-client-telemetry'
for arg in "${copilot_args[@]}"; do
  printf -v cmd '%s %q' "$cmd" "$arg"
done

incus exec "$CONTAINER" -- su - dev -c "bash -lc $(printf '%q' "$cmd")"
```

Run the script from WSL2 with an explicit path:

```bash
./copilot-incus.sh /mnt/c/Users/you/project
```

Run it without arguments to use the current working directory after confirmation:

```bash
./copilot-incus.sh
```

Include snapshot restore only when the container should return to the saved base state first:

```bash
./copilot-incus.sh --restore /mnt/c/Users/you/project
```

Pass Copilot CLI arguments through to `copilot` after `--`:

```bash
./copilot-incus.sh /mnt/c/Users/you/project -- --yolo
```

### 10) Common problems

The main failure cases in this layout are npm global install permissions, Windows-backed filesystem performance, mount-driven file permission differences, and terminal-only authentication flows.

#### npm global install permission errors

If `npm install -g` fails with permission errors, installation can run as root, or npm can use a user-scoped prefix:

```bash
mkdir -p ~/.npm-global
npm config set prefix '~/.npm-global'
echo 'export PATH="$HOME/.npm-global/bin:$PATH"' >> ~/.bashrc
source ~/.bashrc
```

Then retry the installation.

#### Windows-mounted path is slow

This is expected for `/mnt/c/...` compared with the native Linux filesystem.

#### File permissions look unusual

This is also expected on Windows-backed paths mounted into Linux environments.

#### Copilot authentication fails in a pure terminal flow

Authentication may require browser-based GitHub login, device code flow, or prior GitHub CLI authentication.

### 11) Minimal command set

Replace `you` and the project path as needed:

```bash
incus launch images:ubuntu/24.04 copilot-dev
incus exec copilot-dev -- bash -lc 'apt update && apt install -y curl git unzip build-essential ripgrep jq'
incus exec copilot-dev -- bash
```

Then inside the container:

```bash
useradd -m dev
passwd -d dev
mkdir -p /workspace
chown dev:dev /workspace
apt update
apt install -y curl git unzip build-essential ripgrep jq
su - dev
curl -o- https://fnm.vercel.app/install | bash
source /home/dev/.bashrc
fnm install --use 26
npm install -g @github/copilot
```

Back in WSL2:

```bash
exit
incus config device add copilot-dev project disk source=/mnt/c/Users/you/project path=/workspace/project
incus exec copilot-dev -- su - dev
cd /workspace/project
copilot
```

## Appendix: Using Charm Crush

[Charm Crush](https://github.com/charmbracelet/crush) can be configured to use the same Azure Foundry endpoint family. On Windows, one installation layout is to keep the binary and local language servers under `C:\tools\crush` and keep the user config in `C:\Users\<user>\.config\crush\crushrc`.

A minimal provider and model setup in `crushrc` is:

```bash
provider add foundry \
  --name "Azure Foundry" \
  --type responses \
  --base-url "https://<your-resource>.openai.azure.com/openai/v1/" \
  --api-key "$AZURE_OPENAI_API_KEY"

model add foundry/<deployment-id> \
  --name "<deployment-id>" \
  --context-window 128000 \
  --supports-images true \
  --reasoning-effort medium
```

That can be followed by local options and manual LSP registration:

```bash
option debug false
option debug-lsp false
option ui images true
option ui mouse true
option ui diff unified

option metrics false
option default-providers false
option provider-auto-update false
option attribution-trailer-style co-authored-by none
option attribution-generated-with false

permissions allow ls grep rg jq find

if [[ -n "$MSYSTEM" ]]; then
    # Running with Git for Windows environment
    option coreutils system
fi

LSP_DIR="C:/tools/crush/lsp"
WEB_BIN="$LSP_DIR/web/node_modules/.bin"

option auto-lsp false

lsp add csharp \
  --command "$LSP_DIR/csharp/csharp-ls.exe" \
  --filetypes cs \
  --filetypes csx \
  --root-markers "*.sln" \
  --root-markers "*.csproj"

lsp add python \
  --command cmd \
  --args /c \
  --args "$WEB_BIN/pyright-langserver.cmd" \
  --args --stdio \
  --filetypes py \
  --filetypes pyi \
  --root-markers pyproject.toml \
  --root-markers requirements.txt

lsp add typescript \
  --command cmd \
  --args /c \
  --args "$WEB_BIN/typescript-language-server.cmd" \
  --args --stdio \
  --filetypes js \
  --filetypes jsx \
  --filetypes mjs \
  --filetypes cjs \
  --filetypes ts \
  --filetypes tsx \
  --root-markers package.json \
  --root-markers tsconfig.json

lsp add html \
  --command cmd \
  --args /c \
  --args "$WEB_BIN/vscode-html-language-server.cmd" \
  --args --stdio \
  --filetypes html \
  --filetypes htm

lsp add css \
  --command cmd \
  --args /c \
  --args "$WEB_BIN/vscode-css-language-server.cmd" \
  --args --stdio \
  --filetypes css \
  --filetypes scss \
  --filetypes less
```

For a Windows-local setup, the C# language server can be installed with:

```powershell
dotnet tool install csharp-ls --tool-path "C:\tools\crush\lsp\csharp"
```

For the web-oriented language servers, create a package directory and install the packages under `lsp/web`:

```bash
mkdir -p /c/tools/crush/lsp/web
cd /c/tools/crush/lsp/web
npm init -y
npm install pyright typescript typescript-language-server vscode-langservers-extracted
```

A Git Bash helper function in `~/.bashrc` can wrap the telemetry-related environment variables and the local executable path:

```bash
crush1() {
  export DO_NOT_TRACK=1
  
  /c/tools/crush/crush.exe "$@"
}
```

### Clipboard image paste

Crush keybindings are hardcoded and in image paste is `ctrl+v` which Windows Terminal also uses, so it does not work. I had to patch it locally to use another shortcut, using `crush` to edit own code.

```go
// internal\ui\model\keys.go

// old
km.Editor.PasteImage = key.NewBinding(
		key.WithKeys("ctrl+v"),
		key.WithHelp("ctrl+v", "paste image from clipboard"),
	)

// new
km.Editor.PasteImage = key.NewBinding(
		key.WithKeys("alt+i"),
		key.WithHelp("alt+i", "paste image from clipboard"),
	)
```

### DeepSeek in `crushrc`

The same `crushrc` file can define a DeepSeek provider and assign default small and large models:

```bash
# ==========================================
# DEEPSEEK API PROVIDER
# ==========================================

provider add deepseek \
  --name "DeepSeek" \
  --type completions \
  --base-url "https://api.deepseek.com/v1" \
  --api-key "${DEEPSEEK_API_KEY:?DEEPSEEK_API_KEY is not set}"

# ==========================================
# DEEPSEEK FLASH
# V4.1 Flash
# ==========================================

model add deepseek/deepseek-flash \
  --name "DeepSeek V4.1 Flash" \
  --context-window 1000000 \
  --default-max-tokens 32768 \
  --thinking toggleable \
  --supports-images true \
  --reasoning-effort medium

# ==========================================
# DEEPSEEK PRO
# V4 Pro
# ==========================================

model add deepseek/deepseek-v4-pro \
  --name "DeepSeek V4 Pro" \
  --context-window 1000000 \
  --default-max-tokens 32768 \
  --thinking toggleable

# ==========================================
# DEFAULT MODEL SELECTION
# ==========================================

# Main coding agent
model large deepseek/deepseek-v4-pro

# Smaller / faster tasks
model small deepseek/deepseek-flash
```

