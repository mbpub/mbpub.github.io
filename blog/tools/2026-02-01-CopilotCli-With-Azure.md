<!-- tags: copilot, azure, foundry, tools -->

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
