<!-- tags: mongodb, dotnet, csharp -->
# MongoDB BSON dump and restore in ASP.NET

A [MongoDB](https://www.mongodb.com/docs/) collection can be exported and imported through an [ASP.NET Core](https://learn.microsoft.com/aspnet/core/) API without converting documents to JSON. The API can stream raw [BSON](https://bsonspec.org/) documents directly from MongoDB to the HTTP response, and the restore path can read the same BSON stream back into MongoDB in batches.

This pattern keeps the transfer format close to the database wire format and avoids the extra CPU and payload size of JSON serialization.

The examples in this post describe a **custom HTTP BSON transfer format** for one application, not the archive format used by `mongodump` and `mongorestore`. The flow is:

- server exports one collection as a stream of concatenated BSON documents
- client saves or forwards that stream
- server restores by reading the same concatenated BSON document stream back

The code examples below use one consistent sample path:

- `scopeId = "sample-scope"`
- `collectionName = "SampleCollection"`
- response file name `SampleCollection-page-2.bson`

## Binary BSON and JSON

MongoDB stores documents as [BSON](https://bsonspec.org/). A dump endpoint that reads `RawBsonDocument` values and writes their raw BSON bytes to the response avoids these extra steps:

- materializing each document into a higher-level object model
- converting BSON to JSON text
- parsing JSON again during restore

The result is a compact stream of concatenated BSON documents. Each BSON document starts with a 4-byte length header, so the restore side can read one document at a time from a continuous stream.

## API shape

A controller can expose four endpoints. The HTTP API shape follows normal [ASP.NET Core Web API](https://learn.microsoft.com/aspnet/core/web-api/) controller patterns:

- `POST /api/data/dump-collection` for binary BSON export
- `POST /api/data/restore-collection` for binary BSON import
- `POST /api/data/dump-collection-index` for index metadata export
- `POST /api/data/restore-collection-index` for index metadata import

The data path below focuses only on the binary BSON dump and restore flow.

## Transfer contract in one view

The dump and restore examples rely on one simple binary contract:

```text
[ bson document 1 ][ bson document 2 ][ bson document 3 ] ...
```

Each BSON document already contains its own 4-byte length prefix, so the restore side can read one document at a time from the continuous stream without an extra envelope format.

## Dump

Dumping MongoDB data fast.

### Dump endpoint

The controller accepts a request with a study or tenant identifier, a collection name, and an optional filter object. The response body is streamed as `application/octet-stream`.

```csharp
using Microsoft.AspNetCore.Mvc;
using Microsoft.Net.Http.Headers;

[ApiController]
[Route("api/data")]
public sealed class DataTransferController : ControllerBase
{
    private readonly IDataExportService exportService;

    public DataTransferController(IDataExportService exportService)
    {
        this.exportService = exportService;
    }

    [HttpPost("dump-collection")]
    public async Task DumpCollection([FromBody] DumpCollectionRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);
        ArgumentException.ThrowIfNullOrWhiteSpace(request.ScopeId);
        ArgumentException.ThrowIfNullOrWhiteSpace(request.CollectionName);

        Response.StatusCode = StatusCodes.Status200OK;
        Response.Headers.Append(
            HeaderNames.ContentDisposition,
            $"attachment; filename=\"{request.CollectionName}.bson\"");
        Response.Headers.Append(HeaderNames.ContentType, "application/octet-stream");

        await this.exportService.DumpCollectionAsync(
            request.ScopeId,
            request.CollectionName,
            Response.Body,
            request.Filter,
            cancellationToken);

        await Response.Body.FlushAsync(cancellationToken);
    }
}
```

A matching request model can stay small:

```csharp
public sealed record DumpCollectionRequest
{
    public string ScopeId { get; init; } = string.Empty;

    public string CollectionName { get; init; } = string.Empty;

    public DumpCollectionFilter? Filter { get; init; }
}

public sealed record DumpCollectionFilter
{
    public string? Query { get; init; }

    public string? Sort { get; init; }

    public string? Projection { get; init; }

    public PageInfo? PageInfo { get; init; }

    public List<string>? AggregationSteps { get; init; }
}

public sealed record PageInfo
{
    public int Page { get; init; } = 1;

    public int PageSize { get; init; } = 1000;

    public int GetSkipCount() => (this.Page - 1) * this.PageSize;
}
```

### Streaming raw BSON from MongoDB

The export service reads `RawBsonDocument` values from MongoDB and writes each document directly to the output stream by using the [MongoDB .NET/C# driver](https://www.mongodb.com/docs/drivers/csharp/current/).

```csharp
using MongoDB.Bson;
using MongoDB.Driver;

public const string CollectionFileContentType = "application/octet-stream";

public sealed class MongoCollectionTransferService : IDataExportService
{
    private readonly IMongoClient mongoClient;

    public MongoCollectionTransferService(IMongoClient mongoClient)
    {
        this.mongoClient = mongoClient;
    }

    public async Task DumpCollectionAsync(
        string scopeId,
        string collectionName,
        Stream outputStream,
        DumpCollectionFilter? filter,
        CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(scopeId);
        ArgumentException.ThrowIfNullOrWhiteSpace(collectionName);
        ArgumentNullException.ThrowIfNull(outputStream);

        filter ??= new DumpCollectionFilter();

        var database = this.mongoClient.GetDatabase(GetDatabaseName(scopeId));
        var collection = database.GetCollection<RawBsonDocument>(collectionName);
        var query = new BsonDocument();
        var options = new FindOptions<RawBsonDocument, RawBsonDocument>();
        PipelineDefinition<RawBsonDocument, RawBsonDocument> pipeline = new List<BsonDocument>();
        var useAggregation = false;

        if (filter.AggregationSteps is { Count: > 0 })
        {
            useAggregation = true;
            pipeline = filter.AggregationSteps.Select(BsonDocument.Parse).ToList();
        }
        else
        {
            if (!string.IsNullOrWhiteSpace(filter.Query))
            {
                query = BsonDocument.Parse(filter.Query);
            }

            var sort = string.IsNullOrWhiteSpace(filter.Sort)
                ? Builders<RawBsonDocument>.Sort.Ascending("_id")
                : BsonDocument.Parse(filter.Sort);
            var projection = string.IsNullOrWhiteSpace(filter.Projection)
                ? new BsonDocument()
                : BsonDocument.Parse(filter.Projection);

            options = new FindOptions<RawBsonDocument, RawBsonDocument>
            {
                Sort = sort,
                Projection = projection,
                AllowDiskUse = true
            };

            if (filter.PageInfo is not null)
            {
                options.Skip = filter.PageInfo.GetSkipCount();
                options.Limit = filter.PageInfo.PageSize;
            }
        }

        using var cursor = useAggregation
            ? await collection.AggregateAsync(pipeline, cancellationToken: cancellationToken)
            : await collection.FindAsync(query, options, cancellationToken);

        await WriteCursorAsBinaryBsonAsync(cursor, outputStream, cancellationToken);
    }

    private static async Task WriteCursorAsBinaryBsonAsync(
        IAsyncCursor<RawBsonDocument> cursor,
        Stream outputStream,
        CancellationToken cancellationToken)
    {
        while (await cursor.MoveNextAsync(cancellationToken))
        {
            foreach (var document in cursor.Current)
            {
                await outputStream.WriteAsync(document.Slice.AsMemory(), cancellationToken);
            }
        }
    }

    private static string GetDatabaseName(string scopeId) => $"app_{scopeId}";
}
```

### Dump path performance

The export path is efficient for two reasons:

- MongoDB is queried as `RawBsonDocument`, so the driver does not need to deserialize into application DTOs.
- The API writes the raw BSON bytes to the HTTP response stream, so there is no JSON conversion step.

The response body is therefore a sequence of BSON documents:

$$
stream = doc_1 || doc_2 || ... || doc_n
$$

Each BSON document begins with a 32-bit little-endian length field, as defined by the [BSON specification](https://bsonspec.org/spec.html). That header makes the stream self-delimiting. The restore side can read 4 bytes, determine the document length, then read exactly the remaining bytes for that document.

The important contract is that the dump side and restore side both work with the same raw concatenated BSON stream. There is no JSON document envelope and no MongoDB CLI archive header.

## Restore

Restoring MongoDB data fast with minimal memory.

### Restore endpoint

The restore endpoint accepts the binary request body as a stream. Collection name and restore options can be passed in headers or in a request envelope. The example below keeps the request body as raw BSON and uses headers for control values.

```csharp
using Microsoft.AspNetCore.Mvc;

[ApiController]
[Route("api/data")]
public sealed class DataRestoreController : ControllerBase
{
    private readonly IDataRestoreService restoreService;

    public DataRestoreController(IDataRestoreService restoreService)
    {
        this.restoreService = restoreService;
    }

    [DisableRequestSizeLimit]
    [HttpPost("restore-collection")]
    public async Task<RestoreCollectionResult> RestoreCollection(CancellationToken cancellationToken)
    {
        var scopeId = Request.Headers["x-scope-id"].ToString();
        var collectionName = Request.Headers["x-collection-name"].ToString();
        var dropCollection = bool.TryParse(Request.Headers["x-drop-collection"], out var drop) && drop;
        var bypassValidation = !bool.TryParse(Request.Headers["x-bypass-validation"], out var bypass) || bypass;
        var batchSize = int.TryParse(Request.Headers["x-batch-size"], out var parsedBatchSize)
            ? parsedBatchSize
            : 1000;

        ArgumentException.ThrowIfNullOrWhiteSpace(scopeId);
        ArgumentException.ThrowIfNullOrWhiteSpace(collectionName);

        return await this.restoreService.InsertCollectionAsync(
            scopeId,
            collectionName,
            dropCollection,
            Request.Body,
            batchSizeMax: batchSize,
            bypassDocumentValidation: bypassValidation,
            cancellationToken: cancellationToken);
    }
}
```

That means the restore endpoint expects exactly the same binary body shape that the dump endpoint emits.

### Reading BSON documents from the request stream

The restore service reads one BSON document at a time by using the BSON length prefix. It then inserts documents in batches through the [MongoDB .NET/C# driver](https://www.mongodb.com/docs/drivers/csharp/current/).

```csharp
using System.Diagnostics;
using MongoDB.Bson;
using MongoDB.Bson.Serialization;
using MongoDB.Driver;

public sealed class MongoCollectionRestoreService : IDataRestoreService
{
    private readonly IMongoClient mongoClient;

    public MongoCollectionRestoreService(IMongoClient mongoClient)
    {
        this.mongoClient = mongoClient;
    }

    public async Task<RestoreCollectionResult> InsertCollectionAsync(
        string scopeId,
        string collectionName,
        bool dropCollection,
        Stream rawDataStream,
        int batchSizeMax = 1000,
        int batchSizeBytesMax = 1024 * 1024 * 16 * 8,
        bool bypassDocumentValidation = true,
        CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(scopeId);
        ArgumentException.ThrowIfNullOrWhiteSpace(collectionName);
        ArgumentNullException.ThrowIfNull(rawDataStream);

        const int maxDocumentSize = 1024 * 1024 * 16;

        batchSizeMax = Math.Clamp(batchSizeMax, 1, 1_000_000);
        batchSizeBytesMax = (int)Math.Clamp(batchSizeBytesMax, 1024, maxDocumentSize * 16L);

        var result = new RestoreCollectionResult
        {
            IsAppend = !dropCollection
        };
        var timer = Stopwatch.StartNew();
        var database = this.mongoClient.GetDatabase(GetDatabaseName(scopeId));

        if (dropCollection)
        {
            await database.DropCollectionAsync(collectionName, cancellationToken);
        }

        var collection = database.GetCollection<RawBsonDocument>(collectionName);
        var insertOptions = new InsertManyOptions
        {
            IsOrdered = false,
            BypassDocumentValidation = bypassDocumentValidation
        };
        var batch = new List<RawBsonDocument>(batchSizeMax);
        long batchSizeBytes = 0;
        var buffer = new byte[maxDocumentSize];

        async Task FlushBatchAsync()
        {
            if (batch.Count == 0)
            {
                return;
            }

            await collection.InsertManyAsync(batch, insertOptions, cancellationToken);
            result.BatchCount++;
            batch.Clear();
            batchSizeBytes = 0;
        }

        try
        {
            while (true)
            {
                await ReadExactlyAsync(rawDataStream, buffer, 0, 4, cancellationToken);

                var length = BitConverter.ToInt32(buffer, 0);
                if (length < 4 || length > maxDocumentSize)
                {
                    throw new InvalidDataException($"Invalid BSON document length: {length}.");
                }

                await ReadExactlyAsync(rawDataStream, buffer, 4, length - 4, cancellationToken);

                var document = (RawBsonDocument)BsonSerializer.Deserialize(
                    buffer.AsSpan(0, length).ToArray(),
                    typeof(RawBsonDocument));

                result.DocumentCount++;

                if (batchSizeMax == 1)
                {
                    await collection.InsertOneAsync(document, cancellationToken: cancellationToken);
                    continue;
                }

                var clone = CloneRawBsonDocument(document);
                batch.Add(clone);
                batchSizeBytes += clone.Slice.Length;

                if (batch.Count >= batchSizeMax || batchSizeBytes >= batchSizeBytesMax)
                {
                    await FlushBatchAsync();
                }
            }
        }
        catch (EndOfStreamException)
        {
            await FlushBatchAsync();
        }

        timer.Stop();
        result.TimeSeconds = timer.Elapsed.TotalSeconds;
        return result;
    }

    private static async Task ReadExactlyAsync(
        Stream stream,
        byte[] buffer,
        int offset,
        int count,
        CancellationToken cancellationToken)
        => await stream.ReadExactlyAsync(buffer.AsMemory(offset, count), cancellationToken);

    private static RawBsonDocument CloneRawBsonDocument(RawBsonDocument document)
    {
        var cloneBytes = new byte[document.Slice.Length];
        ((ByteBufferSlice)document.Slice).GetBytes(0, cloneBytes, 0, cloneBytes.Length);
        return new RawBsonDocument(cloneBytes);
    }

    private static string GetDatabaseName(string scopeId) => $"app_{scopeId}";
}

public sealed record RestoreCollectionResult
{
    public bool IsAppend { get; set; }

    public long DocumentCount { get; set; }

    public long BatchCount { get; set; }

    public double TimeSeconds { get; set; }
}
```

### Restore path memory use

The restore loop reuses one fixed buffer sized to the MongoDB maximum document size, which is 16 MiB. For batched inserts it then creates one independent byte array per document that is added to the batch.

The important point is that the active read buffer is reused for every document. The code does not keep a second full working copy of the current document beyond the cloned bytes that must survive until `InsertManyAsync` runs.

For the per-document read path, the working memory is bounded by roughly:

$$
memory <= 2 × maxDocumentSize
$$

That is one reusable input buffer plus one cloned document buffer. Batch memory is then controlled separately by `batchSizeBytesMax`.

### The driver clone hack is important

A direct `RawBsonDocument` created from the shared read buffer cannot be added to a batch and then followed by the next read. The next read overwrites the same byte array.

The implementation therefore performs an explicit byte copy before adding the document to the batch.

```csharp
// hack: document and future reads share the same byte[] buffer
// RawBsonDocument.DeepClone() cannot clone that correctly
// RawBsonDocument.Clone() and DeepClone() behave the same here
var cloneBytes = new byte[document.Slice.Length];
((ByteBufferSlice)document.Slice).GetBytes(0, cloneBytes, 0, cloneBytes.Length);
var clone = new RawBsonDocument(cloneBytes);
```

This workaround matters because the batch must own stable bytes until MongoDB driver insertion completes.

### Client example for dump and read

The following example shows how a [C#](https://learn.microsoft.com/dotnet/csharp/) client can call the dump endpoint, save the response stream directly to a file, or read BSON documents from the stream.

```csharp
using System.Net.Http;
using System.Text;

using var client = new HttpClient();
client.DefaultRequestHeaders.Add("x-api-key", "token:...");

var json = """
{
  "scopeId": "sample-scope",
  "collectionName": "SampleCollection",
  "filter": {
    "pageInfo": {
      "page": 2,
      "pageSize": 10000
    }
  }
}
""";

using var httpContent = new StringContent(json, Encoding.UTF8, "application/json");
using var response = await client.PostAsync("https://example-host/api/data/dump-collection", httpContent);
response.EnsureSuccessStatusCode();

using var stream = await response.Content.ReadAsStreamAsync();
await using var file = File.Create("SampleCollection-page-2.bson");
await stream.CopyToAsync(file);
```

If the client wants to read documents instead of saving the stream, it can deserialize BSON documents one after another until the stream ends.

```csharp
using System.Buffers.Binary;
using System.Text;
using MongoDB.Bson;

using var client = new HttpClient();
client.DefaultRequestHeaders.Add("x-api-key", "token:...");

var json = """
{
  "scopeId": "sample-scope",
  "collectionName": "SampleCollection",
  "filter": {
    "pageInfo": {
      "page": 2,
      "pageSize": 10000
    }
  }
}
""";

using var httpContent = new StringContent(json, Encoding.UTF8, "application/json");
using var response = await client.PostAsync("https://example-host/api/data/dump-collection", httpContent);
response.EnsureSuccessStatusCode();

using var stream = await response.Content.ReadAsStreamAsync();
var lengthBuffer = new byte[4];

try
{
    while (true)
    {
        await stream.ReadExactlyAsync(lengthBuffer, 0, 4);
        var length = BinaryPrimitives.ReadInt32LittleEndian(lengthBuffer);
        if (length < 5)
        {
            throw new InvalidDataException($"Invalid BSON document length: {length}.");
        }

        var documentBytes = new byte[length];
        Array.Copy(lengthBuffer, 0, documentBytes, 0, 4);
        await stream.ReadExactlyAsync(documentBytes, 4, length - 4);

        var document = new RawBsonDocument(documentBytes);
        Console.WriteLine(document.ToJson());
    }
}
catch (EndOfStreamException)
{
    Console.WriteLine("Done");
}
```

### Client example for restore

The restore call can upload the same binary BSON file as the request body by using [`HttpClient`](https://learn.microsoft.com/dotnet/api/system.net.http.httpclient).

```csharp
using System.Net.Http.Headers;

using var client = new HttpClient();
client.DefaultRequestHeaders.Add("x-api-key", "token:...");
client.DefaultRequestHeaders.Add("x-scope-id", "sample-scope");
client.DefaultRequestHeaders.Add("x-collection-name", "SampleCollection");
client.DefaultRequestHeaders.Add("x-drop-collection", "true");
client.DefaultRequestHeaders.Add("x-batch-size", "1000");

await using var file = File.OpenRead("SampleCollection-page-2.bson");
using var content = new StreamContent(file);
content.Headers.ContentType = new MediaTypeHeaderValue(CollectionFileContentType);

using var response = await client.PostAsync("https://example-host/api/data/restore-collection", content);
response.EnsureSuccessStatusCode();

var resultJson = await response.Content.ReadAsStringAsync();
Console.WriteLine(resultJson);
```

## Index export and restore

Collection data is only one part of a full transfer. Index definitions can be handled separately through companion endpoints such as:

- `dump-collection-index`
- `restore-collection-index`

The binary document stream contains document payload only, while index metadata is transferred through a separate request and recreated after the data load.

## Common reading path

When reading this design:

1. identify the dump request contract: scope, collection, and optional filter
2. identify the binary response contract: concatenated BSON documents only
3. identify the restore request contract: same binary stream plus control headers
4. identify the per-document read loop based on the BSON length prefix
5. identify the batch insert boundary and why cloned bytes are needed before `InsertManyAsync`
6. identify that index metadata is transferred separately from document payload

## Summary

A binary BSON dump and restore API in ASP.NET Core can stay efficient by:

- querying MongoDB as `RawBsonDocument`
- streaming raw BSON bytes directly to the HTTP response
- using the BSON 4-byte length header to parse a continuous request stream during restore
- reusing one fixed read buffer on import
- cloning document bytes explicitly before batched inserts because `RawBsonDocument` can otherwise share the same backing buffer

This approach keeps the transfer format compact and allows high-throughput export and import without a JSON conversion step.
