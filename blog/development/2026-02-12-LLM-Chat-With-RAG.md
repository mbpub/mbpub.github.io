<!-- tags: csharp, dotnet, llm, rag, microsoft-extensions-ai, csharp -->
# Multi-model chat and local RAG with Microsoft.Extensions.AI

[Microsoft.Extensions.AI](https://learn.microsoft.com/dotnet/ai/microsoft-extensions-ai) provides common abstractions for chat and embeddings in .NET. The main interfaces are [IChatClient](https://learn.microsoft.com/dotnet/ai/ichatclient) and [IEmbeddingGenerator](https://learn.microsoft.com/dotnet/ai/iembeddinggenerator). Providers and models can therefore be switched without rewriting the application flow.

This post shows a self-contained console design that does five things:

1. runs a multi-provider, multi-model chat loop
2. builds a local retrieval index from files in a `documents/` folder
3. indexes image files by first generating a text description and then embedding that text for retrieval
4. exposes application tools to the model through the .NET AI tool abstractions
5. connects to MCP servers so external tools can participate in the same tool-calling flow

The examples use current `Microsoft.Extensions.AI` patterns and keep provider-specific code behind small factory methods.

## Setup and configuration

Base setup of the solution.

### Packages

A minimal setup can use these packages:

```bash
dotnet add package Microsoft.Extensions.AI
dotnet add package Microsoft.Extensions.AI.OpenAI
dotnet add package Microsoft.Extensions.DataIngestion
dotnet add package Microsoft.Extensions.DataIngestion.Markdig
dotnet add package Microsoft.Extensions.VectorData.Sqlite
dotnet add package Microsoft.Extensions.Configuration
dotnet add package Microsoft.Extensions.Configuration.Json
dotnet add package Microsoft.Extensions.Configuration.UserSecrets
dotnet add package OpenAI
dotnet add package Azure.AI.OpenAI
dotnet add package Azure.Identity
dotnet add package Microsoft.ML.Tokenizers
```

The [data ingestion guidance](https://learn.microsoft.com/en-us/dotnet/ai/conceptual/data-ingestion) uses `Microsoft.Extensions.DataIngestion` to structure the extract, transform, and load flow. This post keeps the source files in `documents/` and uses a local SQLite vector database file in that same folder so the example stays local while following the current ingestion model.

### Configuration model

The console app can keep model definitions in `appsettings.json`.

```json
{
  "Models": [
    {
      "Id": "azure-gpt",
      "Provider": "AzureOpenAI",
      "Endpoint": "https://example.openai.azure.com/",
      "Model": "gpt-4o-mini",
      "ApiKey": ""
    },
    {
      "Id": "openai-gpt",
      "Provider": "OpenAI",
      "Model": "gpt-4o-mini",
      "ApiKey": ""
    },
    {
      "Id": "local-compatible",
      "Provider": "OpenAICompatible",
      "Endpoint": "http://localhost:11434/v1",
      "Model": "llama3.1",
      "ApiKey": "local"
    }
  ],
  "Embeddings": {
    "Provider": "OpenAI",
    "Model": "text-embedding-3-small",
    "ApiKey": ""
  }
}
```

The provider names are application-level values. The app maps them to concrete SDK clients.

## Chat and embeddings

Chat handling with `Microsoft.Extensions.AI`.

### Multi-provider chat client factory

The current `Microsoft.Extensions.AI` approach is to create a provider SDK client and then adapt it to `IChatClient` with `AsIChatClient()`.

```csharp
using Azure.AI.OpenAI;
using Azure.Identity;
using Microsoft.Extensions.AI;
using OpenAI;
using System.ClientModel;

public sealed record ModelDefinition(
    string Id,
    string Provider,
    string Model,
    string? Endpoint,
    string? ApiKey);

public static class ChatClientFactory
{
    public static IChatClient Create(ModelDefinition model)
    {
        return model.Provider switch
        {
            "AzureOpenAI" => CreateAzureOpenAi(model),
            "OpenAI" => CreateOpenAi(model),
            "OpenAICompatible" => CreateOpenAiCompatible(model),
            _ => throw new InvalidOperationException($"Unknown provider '{model.Provider}'.")
        };
    }

    private static IChatClient CreateAzureOpenAi(ModelDefinition model)
    {
        var endpoint = new Uri(
            model.Endpoint ?? throw new InvalidOperationException("Missing endpoint."));

        AzureOpenAIClient client = string.IsNullOrWhiteSpace(model.ApiKey)
            ? new(endpoint, new DefaultAzureCredential())
            : new(endpoint, new ApiKeyCredential(model.ApiKey));

        return client
            .GetChatClient(model.Model)
            .AsIChatClient();
    }

    private static IChatClient CreateOpenAi(ModelDefinition model)
    {
        if (string.IsNullOrWhiteSpace(model.ApiKey))
        {
            throw new InvalidOperationException("OpenAI requires an API key.");
        }

        return new OpenAIClient(model.ApiKey)
            .GetChatClient(model.Model)
            .AsIChatClient();
    }

    private static IChatClient CreateOpenAiCompatible(ModelDefinition model)
    {
        var endpoint = new Uri(
            model.Endpoint ?? throw new InvalidOperationException("Missing endpoint."));

        var client = new OpenAIClient(
            new ApiKeyCredential(model.ApiKey ?? "local"),
            new OpenAIClientOptions
            {
                Endpoint = endpoint
            });

        return client
            .GetChatClient(model.Model)
            .AsIChatClient();
    }
}
```

The console loop stays independent from the selected provider.

### Multi-model console chat loop

A simple console can let the user switch models at runtime while keeping the same chat flow.

```csharp
using Microsoft.Extensions.AI;

var models = LoadModels();
var current = models[0];
IChatClient client = ChatClientFactory.Create(current);
List<ChatMessage> history =
[
    CreateSystemMessage()
];

while (true)
{
    Console.Write($"[{current.Id}] > ");
    var input = Console.ReadLine();

    if (string.IsNullOrWhiteSpace(input))
    {
        continue;
    }

    if (input.Equals("/exit", StringComparison.OrdinalIgnoreCase))
    {
        break;
    }

    if (input.StartsWith("/model ", StringComparison.OrdinalIgnoreCase))
    {
        var id = input[7..].Trim();
        current = models.Single(m => m.Id.Equals(id, StringComparison.OrdinalIgnoreCase));
        client = ChatClientFactory.Create(current);
        history.Clear();
        history.Add(CreateSystemMessage());
        Console.WriteLine($"Switched to {current.Id}");
        continue;
    }

    history.Add(new ChatMessage(ChatRole.User, input));

    List<ChatResponseUpdate> updates = [];
    await foreach (var update in client.GetStreamingResponseAsync(history))
    {
        Console.Write(update);
        updates.Add(update);
    }

    Console.WriteLine();
    history.AddMessages(updates);
}

static ChatMessage CreateSystemMessage()
    => new(ChatRole.System, "You are a concise assistant. Use retrieved context when it is provided.");
```

The same loop works for Azure OpenAI, OpenAI, or an OpenAI-compatible local endpoint because the rest of the code only sees `IChatClient`.

### Embedding generator factory

The same pattern applies to embeddings. Create the provider client and adapt it to `IEmbeddingGenerator<string, Embedding<float>>`.

```csharp
using Azure.AI.OpenAI;
using Azure.Identity;
using Microsoft.Extensions.AI;
using OpenAI;
using System.ClientModel;

public sealed record EmbeddingDefinition(
    string Provider,
    string Model,
    string? Endpoint,
    string? ApiKey);

public static class EmbeddingFactory
{
    public static IEmbeddingGenerator<string, Embedding<float>> Create(EmbeddingDefinition config)
    {
        return config.Provider switch
        {
            "AzureOpenAI" => CreateAzureOpenAi(config),
            "OpenAI" => CreateOpenAi(config),
            "OpenAICompatible" => CreateOpenAiCompatible(config),
            _ => throw new InvalidOperationException($"Unknown provider '{config.Provider}'.")
        };
    }

    private static IEmbeddingGenerator<string, Embedding<float>> CreateAzureOpenAi(EmbeddingDefinition config)
    {
        var endpoint = new Uri(
            config.Endpoint ?? throw new InvalidOperationException("Missing endpoint."));

        AzureOpenAIClient client = string.IsNullOrWhiteSpace(config.ApiKey)
            ? new(endpoint, new DefaultAzureCredential())
            : new(endpoint, new ApiKeyCredential(config.ApiKey));

        return client
            .GetEmbeddingClient(config.Model)
            .AsIEmbeddingGenerator();
    }

    private static IEmbeddingGenerator<string, Embedding<float>> CreateOpenAi(EmbeddingDefinition config)
    {
        if (string.IsNullOrWhiteSpace(config.ApiKey))
        {
            throw new InvalidOperationException("OpenAI requires an API key.");
        }

        return new OpenAIClient(config.ApiKey)
            .GetEmbeddingClient(config.Model)
            .AsIEmbeddingGenerator();
    }

    private static IEmbeddingGenerator<string, Embedding<float>> CreateOpenAiCompatible(EmbeddingDefinition config)
    {
        var endpoint = new Uri(
            config.Endpoint ?? throw new InvalidOperationException("Missing endpoint."));

        var client = new OpenAIClient(
            new ApiKeyCredential(config.ApiKey ?? "local"),
            new OpenAIClientOptions
            {
                Endpoint = endpoint
            });

        return client
            .GetEmbeddingClient(config.Model)
            .AsIEmbeddingGenerator();
    }
}
```

## Local RAG pipeline

Handling **Retrieval-Augmented Generation (RAG)** for document files. 

### Local RAG storage model

The current [data ingestion guidance](https://learn.microsoft.com/en-us/dotnet/ai/conceptual/data-ingestion) is built around `IngestionDocument`, chunkers, processors, and writers. Instead of writing a custom JSON file, the local RAG database can be a SQLite vector store file such as `documents\vectors.db`.

A local record can keep the chunk text, source path, and embedding vector.

```csharp
using Microsoft.Extensions.VectorData;

public sealed class RagChunkRecord
{
    [VectorStoreKey]
    public required string Id { get; init; }

    [VectorStoreData]
    public required string SourcePath { get; init; }

    [VectorStoreData]
    public required string Content { get; init; }

    [VectorStoreData]
    public string? Kind { get; init; }

    [VectorStoreData]
    public string? Title { get; init; }

    [VectorStoreVector(1536)]
    public ReadOnlyMemory<float> Vector { get; init; }
}
```

The index stays local to the `documents/` folder while the sample stays aligned with the ingestion pipeline model.

### Chunking with Microsoft.Extensions.DataIngestion

The ingestion library provides chunkers that work on `IngestionDocument` content. A header-based chunker is a good fit for Markdown-heavy folders because it preserves document structure.

```csharp
using Microsoft.Extensions.DataIngestion;
using Microsoft.ML.Tokenizers;

Tokenizer tokenizer = TiktokenTokenizer.CreateForModel("gpt-4o-mini");
IngestionChunkerOptions chunkerOptions = new(tokenizer)
{
    MaxTokensPerChunk = 800,
    OverlapTokens = 100
};

IngestionChunker<string> chunker = new HeaderChunker(chunkerOptions);
```

Other chunkers can be used when the source material is page-oriented or needs different boundaries.

### Building the local index with an ingestion pipeline

The ingestion pipeline can read files from `documents/`, chunk them, generate embeddings, and write them into a local SQLite vector database.

```csharp
using Microsoft.Extensions.AI;
using Microsoft.Extensions.DataIngestion;
using Microsoft.Extensions.DataIngestion.Markdig;
using Microsoft.Extensions.VectorData;
using Microsoft.Extensions.VectorData.Sqlite;
using OpenAI;
using System.ClientModel;

public static async Task BuildIndexAsync(
    string documentsPath,
    IEmbeddingGenerator<string, Embedding<float>> embeddings,
    ILoggerFactory loggerFactory,
    CancellationToken cancellationToken = default)
{
    var databasePath = Path.Combine(documentsPath, "vectors.db");

    using SqliteVectorStore vectorStore = new(
        $"Data Source={databasePath};Pooling=false",
        new SqliteVectorStoreOptions
        {
            EmbeddingGenerator = embeddings
        });

    using VectorStoreWriter<string> writer = new(vectorStore, dimensionCount: 1536);
    using IngestionDocumentReader reader = new MarkdigReader();

    Tokenizer tokenizer = TiktokenTokenizer.CreateForModel("gpt-4o-mini");
    IngestionChunkerOptions chunkerOptions = new(tokenizer)
    {
        MaxTokensPerChunk = 800,
        OverlapTokens = 100
    };

    IngestionChunker<string> chunker = new HeaderChunker(chunkerOptions);

    using IngestionPipeline<string> pipeline = new(reader, chunker, writer, loggerFactory: loggerFactory);

    await foreach (var result in pipeline.ProcessAsync(new DirectoryInfo(documentsPath), searchPattern: "*.md", cancellationToken: cancellationToken))
    {
        Console.WriteLine($"Processed '{result.DocumentId}', succeeded: {result.Succeeded}");
    }
}
```

This follows the current extract-transform-load structure directly:

- reader: loads files into `IngestionDocument`
- chunker: splits content into retrieval-sized chunks
- writer: stores chunks and embeddings in the local vector database file

The same pattern can be repeated for `*.txt`, `*.json`, or other supported inputs.

### Searching the local vector database

At query time, embed the user question and search the local vector store for the nearest chunks.

```csharp
using Microsoft.Extensions.VectorData;
using Microsoft.Extensions.VectorData.Sqlite;

public static async Task<IReadOnlyList<RagChunkRecord>> SearchAsync(
    string documentsPath,
    string question,
    IEmbeddingGenerator<string, Embedding<float>> embeddings,
    CancellationToken cancellationToken = default)
{
    var databasePath = Path.Combine(documentsPath, "vectors.db");

    using SqliteVectorStore vectorStore = new(
        $"Data Source={databasePath};Pooling=false",
        new SqliteVectorStoreOptions
        {
            EmbeddingGenerator = embeddings
        });

    var collection = vectorStore.GetCollection<string, RagChunkRecord>("RagChunkRecord");
    var queryVector = await embeddings.GenerateVectorAsync(question, cancellationToken: cancellationToken);

    var results = new List<RagChunkRecord>();
    await foreach (var item in collection.VectorizedSearchAsync(queryVector, top: 5, cancellationToken: cancellationToken))
    {
        if (item.Record is not null)
        {
            results.Add(item.Record);
        }
    }

    return results;
}
```

### Injecting retrieved context into chat

Once the top chunks are found, add them to the prompt as context.

```csharp
public static ChatMessage BuildRagContextMessage(IReadOnlyList<RagChunkRecord> matches)
{
    var context = string.Join(
        "\n\n---\n\n",
        matches.Select(match => $"Source: {match.SourcePath}\n{match.Content}"));

    return new ChatMessage(ChatRole.System, $"""
Use the following retrieved context when it is relevant.
If the answer is not supported by the context, say so.

{context}
""");
}
```

A console command can then combine retrieval and chat:

```csharp
if (input.StartsWith("/ask ", StringComparison.OrdinalIgnoreCase))
{
    var question = input[5..].Trim();
    var matches = await SearchAsync(
        documentsPath: "documents",
        question: question,
        embeddings: embeddingClient);

    var ragHistory = new List<ChatMessage>
    {
        new(ChatRole.System, "Answer with citations to source file names when possible."),
        BuildRagContextMessage(matches),
        new(ChatRole.User, question)
    };

    await foreach (var update in client.GetStreamingResponseAsync(ragHistory))
    {
        Console.Write(update);
    }

    Console.WriteLine();
    continue;
}
```

The retrieval layer stays separate from the chat provider.

### Indexing image files through text descriptions

The [data ingestion guidance](https://learn.microsoft.com/en-us/dotnet/ai/conceptual/data-ingestion) includes document processors such as `ImageAlternativeTextEnricher`, which generate descriptive text for images before chunking and storage. For a small console sample, the same idea can be shown directly: convert the image into factual text first, then store that text in the same local vector database.

The pattern is:

1. load the image bytes
2. send the image to a multimodal chat model
3. ask for a factual description
4. store that description as a normal text chunk
5. embed the description and save it in the same local index

The [IChatClient](https://learn.microsoft.com/dotnet/ai/ichatclient) abstraction supports multimodal content, including image content.

```csharp
using Microsoft.Extensions.AI;

public static async Task<string> DescribeImageAsync(
    IChatClient visionClient,
    string imagePath,
    CancellationToken cancellationToken = default)
{
    var bytes = await File.ReadAllBytesAsync(imagePath, cancellationToken);
    var mimeType = Path.GetExtension(imagePath).ToLowerInvariant() switch
    {
        ".png" => "image/png",
        ".jpg" or ".jpeg" => "image/jpeg",
        ".webp" => "image/webp",
        _ => "application/octet-stream"
    };

    var messages = new List<ChatMessage>
    {
        new(ChatRole.System, "Describe the image factually for search indexing. Include visible objects, text, layout, and likely purpose. Do not speculate beyond visible evidence."),
        new(ChatRole.User,
        [
            new TextContent("Create a compact retrieval description for this image."),
            new DataContent(bytes, mimeType)
        ])
    };

    var response = await visionClient.GetResponseAsync(messages, cancellationToken: cancellationToken);
    return response.Text ?? string.Empty;
}
```

That description can then be indexed like any other chunk.

```csharp
using Microsoft.Extensions.VectorData;
using Microsoft.Extensions.VectorData.Sqlite;

public static async Task AddImageToIndexAsync(
    string documentsPath,
    string imagePath,
    IChatClient visionClient,
    IEmbeddingGenerator<string, Embedding<float>> embeddings,
    CancellationToken cancellationToken = default)
{
    var description = await DescribeImageAsync(visionClient, imagePath, cancellationToken);
    var vector = await embeddings.GenerateVectorAsync(description, cancellationToken: cancellationToken);
    var databasePath = Path.Combine(documentsPath, "vectors.db");

    using SqliteVectorStore vectorStore = new(
        $"Data Source={databasePath};Pooling=false",
        new SqliteVectorStoreOptions
        {
            EmbeddingGenerator = embeddings
        });

    var collection = vectorStore.GetCollection<string, RagChunkRecord>("RagChunkRecord");

    await collection.UpsertAsync(new RagChunkRecord
    {
        Id = Guid.NewGuid().ToString("n"),
        SourcePath = Path.GetRelativePath(documentsPath, imagePath),
        Content = description,
        Vector = vector,
        Kind = "image",
        Title = Path.GetFileName(imagePath)
    }, cancellationToken: cancellationToken);
}
```

Screenshots, diagrams, and scanned images become searchable through the same retrieval path as text files, while staying in the same local vector database as the text chunks.

## Tools and MCP integration

This section explains how to provide LLM with tools to invoke as needed. 

LLMs have limits how many tools you can expose per request. Usually, there is some pre-tool that decides what tools to expose to LLM in each call. 

### LLM tools and MCP support

The same console can also expose tools to the model. In the .NET AI stack, tool calling is represented through `AITool`. A model that supports tools can decide when to call one of those functions, and the application can dispatch the call and return the result back into the conversation.

A practical pattern is to keep tool execution behind a dispatcher.

```csharp
using Microsoft.Extensions.AI;

public interface IToolDispatcher
{
    IList<AITool> GetAvailableTools();
    Task<ToolDispatchResult> InvokeToolAsync(string toolName, IDictionary<string, object?> args, ToolContext context);
}

public sealed record ToolDispatchResult(string JsonResult, IReadOnlyList<AIContent>? ExtraContents = null);
```

The chat loop stays independent from the concrete tool implementations. A model configuration can also declare whether tool calling is enabled.

```csharp
public sealed record ModelDefinition(
    string Id,
    string Provider,
    string Model,
    string? Endpoint,
    string? ApiKey,
    bool SupportsTools);
```

When `SupportsTools` is true, the app can pass the available tools with the chat request and then execute any requested tool calls through the dispatcher before continuing the response loop.

### MCP servers in the same tool flow

A useful extension is MCP support. An application can connect to one or more MCP servers and surface their tools alongside local tools. Local file or RAG tools can then be combined with external capabilities exposed through the [Model Context Protocol](https://modelcontextprotocol.io/).

A console application can use this pattern in two directions:

- it can connect to configured MCP servers and expose their tools to the model
- it can also run as its own stdio MCP server and expose selected tools outward

An MCP server host in .NET can be registered with standard dependency injection and stdio transport.

```csharp
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using ModelContextProtocol.Server;

var builder = Host.CreateApplicationBuilder(args);

builder.Services
    .AddMcpServer()
    .WithStdioServerTransport()
    .WithToolsFromAssembly(typeof(MyMcpTools).Assembly);

await builder.Build().RunAsync();
```

That pattern lets a console app publish its own memory, wiki, or retrieval tools to other MCP clients.

On the client side, the current .NET guidance is to create an MCP client, list the remote tools, and pass them into `ChatOptions`. Combined with `UseFunctionInvocation()`, the chat client can use MCP tools in the same way as local tools.

```csharp
using Azure.AI.OpenAI;
using Azure.Identity;
using Microsoft.Extensions.AI;
using ModelContextProtocol.Client;

IChatClient client = new ChatClientBuilder(
    new AzureOpenAIClient(new Uri(endpoint), new DefaultAzureCredential())
        .GetChatClient("gpt-4o")
        .AsIChatClient())
    .UseFunctionInvocation()
    .Build();

var transport = new StdioClientTransport(new()
{
    Command = "dotnet",
    Arguments = ["run", "--project", "./MyMcpServer"],
    Name = "Local MCP Server"
});

McpClient mcpClient = await McpClient.CreateAsync(transport);
IList<McpClientTool> mcpTools = await mcpClient.ListToolsAsync();

ChatOptions options = new()
{
    Tools = [.. mcpTools]
};

await foreach (var update in client.GetStreamingResponseAsync("List the available MCP tools.", options))
{
    Console.Write(update);
}
```

This is useful when the same chat application needs to combine:

- local RAG search over `documents\\vectors.db`
- local application commands
- external browser, database, or service tools exposed through MCP

### Minimal tool-calling loop

The current `IChatClient` guidance includes a simpler option than a manual tool-dispatch loop: wrap the client with automatic function invocation and pass `AITool` definitions in `ChatOptions`.

A minimal end-to-end flow is:

1. create the base `IChatClient`
2. wrap it with function invocation
3. pass the available tools in `ChatOptions`
4. let the client handle tool calls and continue the response

```csharp
using Microsoft.Extensions.AI;

static string GetCurrentTime() => DateTimeOffset.UtcNow.ToString("O");

IChatClient client = ChatClientFactory.Create(currentModel);
client = new ChatClientBuilder(client)
    .UseFunctionInvocation()
    .Build();

ChatOptions options = new()
{
    Tools = [AIFunctionFactory.Create(GetCurrentTime)]
};

List<ChatMessage> messages =
[
    new(ChatRole.System, "You are a concise assistant. Use tools when needed."),
    new(ChatRole.User, "What time is it in UTC?")
];

await foreach (ChatResponseUpdate update in client.GetStreamingResponseAsync(messages, options))
{
    Console.Write(update);
}
```

This is the most compact sample for local tools because the wrapper handles the function-call round trips automatically.

If the application needs custom routing, approvals, logging, or a mix of local and remote tools, a dispatcher can still sit behind the tool definitions. In that case, the model still receives `AITool` definitions, but the invoked functions delegate into application code that decides how each tool is executed.

The same pattern works whether the tool is:

- a local calculator or file tool
- a local RAG search tool over the vector database
- an MCP-backed tool discovered from an external server

## Console usage and notes

Various implementation notes.

### Console commands

A small command set is enough:

- `/model <id>` switch chat model
- `/reindex` rebuild `documents\vectors.db`
- `/ask <question>` run RAG search and answer with context
- `/image <path>` describe one image and add it to the index
- `/exit` stop the app

Chat, indexing, and retrieval stay in one console without coupling the rest of the code to a single provider.

### Notes on current APIs

A few current points are worth keeping in mind:

- `Microsoft.Extensions.AI` is the main package for application code; `Microsoft.Extensions.AI.Abstractions` is the lower-level contract package.
- Provider SDKs are adapted with methods such as `AsIChatClient()` and `AsIEmbeddingGenerator()`.
- `GetStreamingResponseAsync()` returns `IAsyncEnumerable<ChatResponseUpdate>` and fits console streaming well.
- `GenerateVectorAsync()` is the simplest path when one text input maps to one embedding vector.
- `AITool` is the common tool abstraction for model-driven tool calling.
- A model configuration can explicitly track whether a model supports tools.
- `Microsoft.Extensions.DataIngestion` provides the current pipeline model with readers, processors, chunkers, and writers.
- `VectorStoreWriter<T>` connects ingestion output to a local or remote vector store.
- `ImageAlternativeTextEnricher` is the built-in ingestion concept for turning images into searchable text before storage.
- MCP support can extend the same tool-calling flow with tools hosted outside the process.

## Summary

`Microsoft.Extensions.AI` makes it practical to build a console app that can switch between providers and models while keeping one chat flow. The same abstraction style also works for embeddings and tools. With the current [data ingestion guidance](https://learn.microsoft.com/en-us/dotnet/ai/conceptual/data-ingestion), the local RAG path becomes a structured pipeline: read files from `documents/`, chunk them with an ingestion chunker, enrich them when needed, write them into a local SQLite vector database, and retrieve the closest chunks at question time. Image files can join the same index by first converting them into factual text descriptions and then storing those descriptions in the same vector database. If the application also exposes `AITool` functions and connects to MCP servers, the same console can combine chat, retrieval, local tools, and external tools in one model-driven workflow.
