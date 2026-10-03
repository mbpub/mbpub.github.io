<!-- tags: azure-functions, dotnet, mongodb, csharp, aspnetcore -->
# Durable-style orchestration with ASP.NET Core and MongoDB

[Azure Durable Functions](https://learn.microsoft.com/azure/azure-functions/durable/durable-functions-overview) use storage-backed state and queues to coordinate long-running work. The same execution model can be reproduced in an [ASP.NET Core](https://learn.microsoft.com/aspnet/core/) service by storing orchestration state in [MongoDB](https://www.mongodb.com/docs/) and exposing two HTTP endpoints:

- one endpoint to start work
- one endpoint to poll work status

This pattern is useful when the runtime is hosted as a regular ASP.NET Core application and MongoDB is available as the durable store.

The code examples below follow one consistent sample flow:

- `POST /api/runtime/tasks/run-calculation` starts one calculation task
- the input body is stored as raw JSON in MongoDB
- the background executor deserializes that JSON into one typed request object
- the final result is written back as JSON into the same task document

## Runtime contract and state

Modeling durable functions as a HTTP server runtime.

### Durable-style HTTP contract

The minimal HTTP contract follows the same shape as a durable HTTP starter described in the [Durable Functions HTTP features documentation](https://learn.microsoft.com/azure/azure-functions/durable/durable-functions-http-features):

- `POST /api/runtime/tasks/{taskName}` starts a task and returns `202 Accepted`
- `GET /api/runtime/tasks/{id}` returns the current state for polling

The start endpoint returns a polling URL in the `Location` header and a retry hint in `Retry-After`.

### Runtime model

The runtime keeps one [MongoDB document](https://www.mongodb.com/docs/manual/core/document/) per orchestration request. That document is both the queue record and the durable state record.

A minimal state model looks like this:

```csharp
using MongoDB.Bson;
using MongoDB.Bson.Serialization.Attributes;

public const string RuntimeTasksCollectionName = "runtimeTasks";

public enum TaskRunStatus
{
    Started = 0,
    Success = 1,
    Failure = 2,
}

[BsonIgnoreExtraElements]
public sealed class RuntimeTaskDocument
{
    [BsonId]
    public ObjectId Id { get; set; }

    public string WorkerInstanceId { get; set; } = string.Empty;

    public string TaskName { get; set; } = string.Empty;

    public string? TaskCategory { get; set; }

    public string Input { get; set; } = "{}";

    public DateTime CreatedTimeUtc { get; set; }

    public DateTime LastUpdateTimeUtc { get; set; }

    public TaskRunStatus Status { get; set; }

    public string? Output { get; set; }
}
```

This document contains the durable state needed for polling:

- task identity
- input payload
- current status
- final output
- timestamps
- worker instance ownership

The input and output are stored as JSON strings so the runtime contract stays generic, while individual task handlers can still deserialize typed payloads when they execute.

### Start and poll endpoints

A controller can expose the durable-style API directly.

```csharp
using System.Globalization;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc;

[ApiController]
[Route("api/runtime/tasks")]
public sealed class TaskRuntimeController : ControllerBase
{
    private readonly ITaskRuntimeService runtimeService;

    public TaskRuntimeController(ITaskRuntimeService runtimeService)
    {
        this.runtimeService = runtimeService;
    }

    [HttpPost("{taskName}")]
    public async Task<IActionResult> StartTask(
        string taskName,
        [FromBody] JsonElement input,
        [FromQuery] string? taskCategory,
        CancellationToken cancellationToken)
    {
        var result = await this.runtimeService.StartTaskAsync(
            taskName,
            input.GetRawText(),
            taskCategory,
            this.GetBaseUrl(),
            cancellationToken);

        Response.Headers.Location = result.PollUrl;
        Response.Headers.RetryAfter = result.RetryAfterSeconds.ToString(CultureInfo.InvariantCulture);

        return StatusCode(StatusCodes.Status202Accepted, result.Body);
    }

    [HttpGet("{id}")]
    public async Task<IActionResult> PollTask(string id, CancellationToken cancellationToken)
    {
        var result = await this.runtimeService.PollTaskAsync(id, this.GetBaseUrl(), cancellationToken);

        if (!string.IsNullOrEmpty(result.PollUrl))
        {
            Response.Headers.Location = result.PollUrl;
        }

        if (result.RetryAfterSeconds > 0)
        {
            Response.Headers.RetryAfter = result.RetryAfterSeconds.ToString(CultureInfo.InvariantCulture);
        }

        return StatusCode(result.StatusCode, result.Body);
    }

    private string GetBaseUrl() => $"{Request.Scheme}://{Request.Host}{Request.PathBase}";
}
```

## MongoDB-backed execution model

This section explain use of MongoDB as queue storage for durable functions state.

### Queue and durable state in one MongoDB collection

The queue implementation inserts a MongoDB document first, then starts background execution. That insert is the durable handoff point. The collection access pattern uses the [MongoDB .NET/C# driver](https://www.mongodb.com/docs/drivers/csharp/current/).

```csharp
using MongoDB.Bson;
using MongoDB.Driver;

public sealed class MongoTaskQueue : ITaskQueue
{
    private readonly IMongoCollection<RuntimeTaskDocument> collection;
    private readonly IBackgroundTaskRunner runner;
    private readonly string workerInstanceId;

    public MongoTaskQueue(
        IMongoDatabase database,
        IBackgroundTaskRunner runner,
        IWorkerInstanceIdProvider workerInstanceIdProvider)
    {
        this.collection = database.GetCollection<RuntimeTaskDocument>(RuntimeTasksCollectionName);
        this.runner = runner;
        this.workerInstanceId = workerInstanceIdProvider.Current;
    }

    public async Task<EnqueueResult> EnqueueAsync(
        string taskName,
        string input,
        string? taskCategory,
        CancellationToken cancellationToken = default)
    {
        var now = DateTime.UtcNow;
        var document = new RuntimeTaskDocument
        {
            TaskName = taskName,
            TaskCategory = taskCategory,
            Input = input,
            CreatedTimeUtc = now,
            LastUpdateTimeUtc = now,
            WorkerInstanceId = this.workerInstanceId,
            Status = TaskRunStatus.Started
        };

        await this.collection.InsertOneAsync(document, cancellationToken: cancellationToken);

        try
        {
            var started = this.runner.Start(new TaskExecutionContext
            {
                TaskId = document.Id.ToString(),
                TaskName = taskName,
                Input = input,
                TaskCategory = taskCategory
            });

            if (!started)
            {
                throw new InvalidOperationException($"Task runner failed to start '{taskName}'.");
            }
        }
        catch
        {
            await this.collection.DeleteOneAsync(x => x.Id == document.Id, cancellationToken);
            throw;
        }

        return new EnqueueResult
        {
            Id = document.Id.ToString()
        };
    }

    public async Task<RuntimeTaskDocument?> GetAsync(string id, CancellationToken cancellationToken = default)
    {
        if (!ObjectId.TryParse(id, out var objectId))
        {
            return null;
        }

        return await this.collection.Find(x => x.Id == objectId).FirstOrDefaultAsync(cancellationToken);
    }

    public async Task<bool> UpdateAsync(
        string id,
        TaskRunStatus status,
        string output,
        CancellationToken cancellationToken = default)
    {
        if (!ObjectId.TryParse(id, out var objectId))
        {
            return false;
        }

        var update = Builders<RuntimeTaskDocument>.Update
            .Set(x => x.Status, status)
            .Set(x => x.Output, output)
            .Set(x => x.LastUpdateTimeUtc, DateTime.UtcNow);

        var result = await this.collection.UpdateOneAsync(
            x => x.Id == objectId,
            update,
            cancellationToken: cancellationToken);

        return result.ModifiedCount > 0;
    }
}

public sealed record EnqueueResult
{
    public string Id { get; init; } = string.Empty;
}
```

The important contract is:

- MongoDB stores one generic runtime document
- `TaskName` decides which handler runs
- `Input` and `Output` stay as JSON strings at the runtime boundary
- task-specific code owns typed deserialization inside the executor

### Durable state in this pattern

The durable state is the MongoDB document itself.

After the initial insert, the runtime can be restarted and the task record still exists with:

- `Started`, `Success`, or `Failure`
- the original input
- the latest heartbeat time
- the final output when completed

The poll endpoint does not depend on in-memory state. It reads the current task document from MongoDB and returns the current orchestration state.

That is the core durable property.

### Poll response mapping

The poll endpoint can map MongoDB state to a Durable Functions style response. JSON payloads in the example use [`System.Text.Json`](https://learn.microsoft.com/dotnet/standard/serialization/system-text-json/overview).

```csharp
using System.Net;
using System.Text.Json;

public sealed class TaskRuntimeService : ITaskRuntimeService
{
    private readonly ITaskQueue queue;

    public TaskRuntimeService(ITaskQueue queue)
    {
        this.queue = queue;
    }

    public async Task<StartTaskResponse> StartTaskAsync(
        string taskName,
        string input,
        string? taskCategory,
        string baseUrl,
        CancellationToken cancellationToken)
    {
        var queued = await this.queue.EnqueueAsync(taskName, input, taskCategory, cancellationToken);
        var pollUrl = $"{baseUrl}/api/runtime/tasks/{queued.Id}";

        return new StartTaskResponse
        {
            PollUrl = pollUrl,
            RetryAfterSeconds = 3,
            Body = JsonSerializer.Serialize(new
            {
                id = queued.Id,
                runtimeStatus = "Started",
                statusQueryGetUri = pollUrl
            })
        };
    }

    public async Task<PollTaskResponse> PollTaskAsync(string id, string baseUrl, CancellationToken cancellationToken)
    {
        var task = await this.queue.GetAsync(id, cancellationToken);
        if (task is null)
        {
            return new PollTaskResponse
            {
                StatusCode = (int)HttpStatusCode.NotFound,
                Body = JsonSerializer.Serialize(new { message = "Task not found." })
            };
        }

        var pollUrl = $"{baseUrl}/api/runtime/tasks/{id}";
        var isRunning = task.Status == TaskRunStatus.Started;
        var runtimeStatus = task.Status switch
        {
            TaskRunStatus.Started => "Running",
            TaskRunStatus.Success => "Completed",
            TaskRunStatus.Failure => "Failed",
            _ => "Unknown"
        };

        return new PollTaskResponse
        {
            StatusCode = isRunning ? (int)HttpStatusCode.Accepted : (int)HttpStatusCode.OK,
            PollUrl = isRunning ? pollUrl : string.Empty,
            RetryAfterSeconds = isRunning ? 3 : 0,
            Body = JsonSerializer.Serialize(new
            {
                id,
                runtimeStatus,
                createdTime = task.CreatedTimeUtc,
                lastUpdatedTime = task.LastUpdateTimeUtc,
                output = task.Output
            })
        };
    }
}

public sealed record StartTaskResponse
{
    public string PollUrl { get; init; } = string.Empty;

    public int RetryAfterSeconds { get; init; }

    public string Body { get; init; } = string.Empty;
}

public sealed record PollTaskResponse
{
    public int StatusCode { get; init; }

    public string PollUrl { get; init; } = string.Empty;

    public int RetryAfterSeconds { get; init; }

    public string Body { get; init; } = string.Empty;
}
```

### Background execution

The queue record is inserted before background execution starts. The worker then updates the same MongoDB document when the task finishes. The background work example uses [`Task.Run`](https://learn.microsoft.com/dotnet/api/system.threading.tasks.task.run) for a minimal in-process runner.

```csharp
using System.Text.Json;

public sealed class BackgroundTaskRunner : IBackgroundTaskRunner
{
    private readonly IServiceScopeFactory scopeFactory;

    public BackgroundTaskRunner(IServiceScopeFactory scopeFactory)
    {
        this.scopeFactory = scopeFactory;
    }

    public bool Start(TaskExecutionContext context)
    {
        _ = Task.Run(async () =>
        {
            using var scope = this.scopeFactory.CreateScope();
            var queue = scope.ServiceProvider.GetRequiredService<ITaskQueue>();
            var executor = scope.ServiceProvider.GetRequiredService<ITaskExecutor>();

            try
            {
                var output = await executor.ExecuteAsync(
                    context.TaskName,
                    context.Input,
                    context.TaskCategory);

                await queue.UpdateAsync(context.TaskId, TaskRunStatus.Success, output);
            }
            catch (Exception ex)
            {
                var error = JsonSerializer.Serialize(new
                {
                    error = ex.Message,
                    detail = ex.ToString()
                });

                await queue.UpdateAsync(context.TaskId, TaskRunStatus.Failure, error);
            }
        });

        return true;
    }
}

public sealed record TaskExecutionContext
{
    public string TaskId { get; init; } = string.Empty;

    public string TaskName { get; init; } = string.Empty;

    public string Input { get; init; } = string.Empty;

    public string? TaskCategory { get; init; }
}
```

### One coherent task contract

The runtime becomes easier to follow when one concrete task shape stays consistent across the start request, executor, MongoDB state, and final poll response.

For example, `run-calculation` can use one typed request and one typed result:

```csharp
public sealed record RunCalculationRequest(
    string StudyId,
    string InputPath);

public sealed record RunCalculationResult(
    string StudyId,
    string OutputPath,
    int ProcessedItems,
    string Status);
```

The runtime still stores raw JSON, but the executor can deserialize to the typed contract for that one task name.

```csharp
using System.Text.Json;

public sealed class TaskExecutor : ITaskExecutor
{
    public Task<string> ExecuteAsync(string taskName, string input, string? taskCategory)
    {
        return taskName switch
        {
            "run-calculation" => this.ExecuteCalculationAsync(input, taskCategory),
            _ => throw new InvalidOperationException($"Unknown task '{taskName}'.")
        };
    }

    private Task<string> ExecuteCalculationAsync(string input, string? taskCategory)
    {
        var request = JsonSerializer.Deserialize<RunCalculationRequest>(input)
            ?? throw new InvalidOperationException("Input payload is missing or invalid.");

        var result = new RunCalculationResult(
            StudyId: request.StudyId,
            OutputPath: $"output/{request.StudyId}.json",
            ProcessedItems: 42,
            Status: $"Completed in category '{taskCategory ?? "default"}'");

        return Task.FromResult(JsonSerializer.Serialize(result));
    }
}
```

That keeps the runtime generic without making every task payload untyped all the way through the implementation.

## Operations and performance

The durable function runtime must be performant to handle function execution state look up, in any machine node, in the case of horizontal scaling of the runtime.

### Performance characteristics

This design is efficient because the runtime does only a few MongoDB operations per task:

- one `InsertOneAsync` when the task is accepted
- one `UpdateOneAsync` when the task completes or fails
- repeated `Find` operations only from polling clients

The queue and the durable state share the same document, so there is no second persistence layer and no state copy between queue storage and orchestration storage.

The hot path is short:

1. write one task document
2. return `202 Accepted`
3. run work in the background
4. update one task document

Latency stays low on the start endpoint.

### Heartbeats and stale task cleanup

A worker instance can periodically update `LastUpdateTimeUtc` for all tasks it currently owns. That acts as a heartbeat. The periodic execution pattern can be implemented with an [ASP.NET Core hosted service](https://learn.microsoft.com/aspnet/core/fundamentals/host/hosted-services).

```csharp
public async Task<long> HeartbeatAsync(string workerInstanceId, CancellationToken cancellationToken = default)
{
    var update = Builders<RuntimeTaskDocument>.Update
        .Set(x => x.LastUpdateTimeUtc, DateTime.UtcNow);

    var result = await this.collection.UpdateManyAsync(
        x => x.WorkerInstanceId == workerInstanceId && x.Status == TaskRunStatus.Started,
        update,
        cancellationToken: cancellationToken);

    return result.ModifiedCount;
}

public async Task<long> DeleteExpiredAsync(int keepMinutes, CancellationToken cancellationToken = default)
{
    var cutoff = DateTime.UtcNow.AddMinutes(-keepMinutes);
    var result = await this.collection.DeleteManyAsync(
        x => x.LastUpdateTimeUtc < cutoff,
        cancellationToken);

    return result.DeletedCount;
}
```

The runtime has two operational properties:

- active tasks can be detected by recent heartbeat timestamps
- old completed or abandoned tasks can be removed by age

### Minimal client example

A client can use the same pattern as Durable Functions HTTP polling: start once, then poll until the runtime reports completion.

```csharp
using System.Net;
using System.Text;
using System.Text.Json;

using var client = new HttpClient
{
    BaseAddress = new Uri("https://example-host")
};

var requestJson = """
{
  "studyId": "sample-study",
  "inputPath": "input/data.json"
}
""";

using var content = new StringContent(requestJson, Encoding.UTF8, "application/json");
using var startResponse = await client.PostAsync(
    "/api/runtime/tasks/run-calculation?taskCategory=default",
    content);

if (startResponse.StatusCode != HttpStatusCode.Accepted)
{
    throw new InvalidOperationException(await startResponse.Content.ReadAsStringAsync());
}

var pollUrl = startResponse.Headers.Location
    ?? throw new InvalidOperationException("Missing poll URL.");

while (true)
{
    using var pollResponse = await client.GetAsync(pollUrl);
    var body = await pollResponse.Content.ReadAsStringAsync();
    using var json = JsonDocument.Parse(body);
    var runtimeStatus = json.RootElement.GetProperty("runtimeStatus").GetString();

    if (runtimeStatus == "Completed")
    {
        Console.WriteLine(json.RootElement.GetProperty("output").GetString());
        break;
    }

    if (runtimeStatus == "Failed")
    {
        throw new InvalidOperationException(body);
    }

    var retryAfter = pollResponse.Headers.RetryAfter?.Delta ?? TimeSpan.FromSeconds(3);
    await Task.Delay(retryAfter);
}
```

### MongoDB indexes

The runtime benefits from a small set of indexes on the task collection.

```csharp
await collection.Indexes.CreateManyAsync(new[]
{
    new CreateIndexModel<RuntimeTaskDocument>(
        Builders<RuntimeTaskDocument>.IndexKeys.Ascending(x => x.LastUpdateTimeUtc)),
    new CreateIndexModel<RuntimeTaskDocument>(
        Builders<RuntimeTaskDocument>.IndexKeys
            .Ascending(x => x.WorkerInstanceId)
            .Ascending(x => x.Status)),
    new CreateIndexModel<RuntimeTaskDocument>(
        Builders<RuntimeTaskDocument>.IndexKeys
            .Ascending(x => x.TaskName)
            .Ascending(x => x.CreatedTimeUtc)),
});
```

These indexes support:

- polling by `_id`
- heartbeat updates by worker instance and status
- cleanup by last update time
- operational inspection by task name and creation time

## Common reading path

When reading this runtime design:

1. identify the durable HTTP contract: start endpoint and poll endpoint
2. identify the MongoDB task document that stores both queue state and durable state
3. identify the handoff point where `InsertOneAsync` succeeds before background execution starts
4. identify the typed task contract used by one concrete executor path such as `run-calculation`
5. identify the final status update that writes `Success` or `Failure` plus JSON output back into the same document
6. identify the operational helpers: heartbeat, cleanup, and indexes

### Notes on payload handling

The original implementation also supports protected payload storage for queued input. The core durable pattern does not depend on that detail. The essential part is that the runtime stores enough request data in MongoDB to resume polling and to complete the background task update.

## Summary

A durable-style runtime can be implemented in ASP.NET Core with MongoDB by treating one MongoDB document as both:

- the queue entry
- the orchestration state record

The result is the same practical behavior as a storage-backed durable HTTP workflow:

- start work with `202 Accepted`
- return a poll URL
- keep state outside process memory
- survive process restarts
- update final status and output in durable storage

The implementation stays small because MongoDB already provides the persistence needed for queueing, polling, heartbeats, and cleanup.
