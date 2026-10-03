<!-- tags: sql, duckdb, timeseries -->
# Multi-Temporal Time Series in SQL

A time-series stores values that change over time. In this model, each data point is not defined only by the business time of the value. It is also defined by when that value entered the source system and when it became visible in the analytics database. The series is therefore multi-temporal.

This post describes a SQL model for multi-temporal time-series in [DuckDB](https://duckdb.org/). The structure is append-only, supports recomputation of past values, and allows queries such as: what did the system know about January and February when the viewport was March, and what changed when the viewport moved to April.

## Quick mental model

| Timestamp | Meaning | Practical question it answers |
| --- | --- | --- |
| `ValueTime` | business time of the fact | which month, day, or instant is this value about |
| `CreatedTime` | source-system creation or correction time | which source version is newer for the same business-time point |
| `ViewportTime` | warehouse visibility time | from which analytical observation point was this row visible |

The model therefore separates three different questions:

1. **what time is the value about**
2. **when did the source produce this version**
3. **when did the warehouse know about it**

## Multi-temporal model

In many analytical systems, past values are not fixed forever. A later import can correct a value for a past month. A deletion can be represented after the original value was already visible. A missing value can later become known. The database therefore needs to preserve multiple versions of the same business-time point.

The model uses three UTC timestamps:

- `ValueTime`: when the value belongs in the domain timeline.
- `CreatedTime`: when the value first existed in the original source system.
- `ViewportTime`: when the value became visible in the analytics database.

`ValueTime` answers *what time the value is about*. `ViewportTime` answers *from which observation point that value was visible in the warehouse*. `CreatedTime` provides a stable ordering for multiple source versions of the same business-time point.

### Why both `CreatedTime` and `ViewportTime` exist

Those two timestamps can differ.

For example:

- a source system may create a corrected February value on **2026-03-28**
- that corrected row may reach the warehouse only on **2026-04-02**

In that case:

- `CreatedTime = 2026-03-28`
- `ViewportTime = 2026-04-02`

The source version is newer than the earlier February value, but an analytical query with a March viewport must still not see it because it was not yet visible in the warehouse.

## Viewport time

Viewport time makes it possible to query the same historical range from different observation points.

For example, the range `[Jan, Feb]` can be queried from a March viewport and again from an April viewport. The business period is the same, but the visible values may differ because April imports may have corrected January or February.

The attached sketch can be summarized as two axes of interpretation:

- the horizontal axis is the business timeline, represented by `ValueTime`
- the observation point is chosen by `ViewportTime`

### Compact diagram

```text
Business timeline (ValueTime)  --->
Jan -------- Feb -------- Mar -------- Apr

Viewport = Mar  -> query what was visible up to Mar
Viewport = Apr  -> query what was visible up to Apr

Same business range: [Jan, Feb]
Different visible answers are possible because later imports can
append newer versions for Jan or Feb.
```

As a diagram:

```mermaid
graph LR
    J[Jan value] --> F[Feb value]
    F --> M[Mar viewport]
    F --> A[Apr viewport]
    M --> R1[Visible answer for Jan-Feb as of Mar]
    A --> R2[Visible answer for Jan-Feb as of Apr]
    C[Later correction for Feb] --> A
```

This is the reason for the term multi-temporal time-series: one timeline describes the domain value, and another timeline describes when that value was visible for analysis.

## One concrete example

For one entity and one business month, the raw table can contain several rows:

| EntityId | ValueTime | CreatedTime | ViewportTime | IsDeleted | Value |
| --- | --- | --- | --- | --- | --- |
| E1 | 2026-02-01 | 2026-03-05 | 2026-03-06 | false | `{"amount": 10}` |
| E1 | 2026-02-01 | 2026-03-28 | 2026-04-02 | false | `{"amount": 12}` |
| E1 | 2026-02-01 | 2026-04-10 | 2026-04-11 | true | `null` |

Interpretation:

- as of a **March viewport**, the visible February value is `10`
- as of an **early April viewport**, the visible February value is `12`
- as of a **later April viewport**, the February point is logically deleted

The business month never changed. What changed is the visible version of that month.

## Entity and dimension model

The schema is star-like. `Entities` stores the core objects. Dimensions store attributes for those entities. A dimension can contain values for many entities, and each entity can have many rows in the same dimension over time.

Entity types can also form a hierarchy, and entities themselves can form a parent-child hierarchy.

```sql
CREATE TABLE EntityTypes (
    _id VARCHAR PRIMARY KEY,
    ParentTypeId VARCHAR,
    Name VARCHAR NOT NULL,
    FOREIGN KEY (ParentTypeId) REFERENCES EntityTypes(_id)
);

CREATE TABLE Entities (
    _id VARCHAR PRIMARY KEY,
    EntityTypeId VARCHAR NOT NULL,
    ExternalKey VARCHAR,
    ValueTime TIMESTAMP,
    CreatedTime TIMESTAMP,
    ViewportTime TIMESTAMP,
    ParentId VARCHAR,
    FOREIGN KEY (EntityTypeId) REFERENCES EntityTypes(_id),
    FOREIGN KEY (ParentId) REFERENCES Entities(_id)
);
```

A dimension table stores the time-varying values. The `Value` column is JSON so the same pattern can store different attribute shapes.

`IsDeleted` marks a logical deletion. `IsMissing` marks that the record exists as a known missing point rather than as a concrete value.

### Main relation diagram

We show here one dimension `EntityName`. There could be more such dimension tables.

```mermaid
erDiagram
    EntityTypes ||--o{ EntityTypes : parent_of
    EntityTypes ||--o{ Entities : classifies
    Entities ||--o{ Entities : parent_of
    Entities ||--o{ EntityName : has_values

    EntityTypes {
        varchar _id PK
        varchar ParentTypeId FK
        varchar Name
    }

    Entities {
        varchar _id PK
        varchar EntityTypeId FK
        varchar ExternalKey
        timestamp ValueTime
        timestamp CreatedTime
        timestamp ViewportTime
        varchar ParentId FK
    }

    EntityName {
        varchar _id PK
        varchar EntityId FK
        varchar ExternalKey
        timestamp ValueTime
        timestamp CreatedTime
        timestamp ViewportTime
        boolean IsDeleted
        boolean IsMissing
        json Value
    }
```

The `EntityName` dimension table:

```sql
CREATE TABLE EntityName (
    _id VARCHAR PRIMARY KEY,
    EntityId VARCHAR NOT NULL,
    ExternalKey VARCHAR,
    ValueTime TIMESTAMP NOT NULL,
    CreatedTime TIMESTAMP NOT NULL,
    ViewportTime TIMESTAMP NOT NULL,
    IsDeleted BOOLEAN,
    IsMissing BOOLEAN,
    Value JSON,
    FOREIGN KEY (EntityId) REFERENCES Entities(_id)
);
```

## Append-only writes

The model never updates or deletes existing dimension rows. Every change is appended as a new row.

For one `EntityId`, the sequence can look like this:

- create: append a row with `ValueTime = V1`, `CreatedTime = C1`
- update: append another row with `ValueTime = V1`, `CreatedTime = C2`, where `C2 > C1`
- delete: append another row for the same point with `IsDeleted = true`
- undelete: append another row for the same point with `IsDeleted = false`

This preserves the full history of corrections and visibility changes. It also keeps writes idempotent in distributed ingestion flows because repeated imports can still collapse to the latest visible version during query time.

## Time-series views

A raw dimension table contains all appended versions. Queries usually need a reduced view that keeps only the latest row for each `(EntityId, ValueTime)` pair.

### First view: latest version per business-time point

```sql
CREATE OR REPLACE VIEW EntityName_Ts AS
SELECT DISTINCT ON (EntityId, ValueTime) *
FROM EntityName
ORDER BY
    EntityId,
    ValueTime,
    CreatedTime DESC,
    ViewportTime DESC,
    _id DESC;
```

This ordering means:

1. group rows by entity and business time
2. prefer the newest source version by `CreatedTime`
3. if needed, prefer the newest warehouse-visible version by `ViewportTime`
4. use `_id` as a final stable tie-breaker

### Second view: latest business-time point per entity

```sql
CREATE OR REPLACE VIEW EntityName_Last AS
SELECT DISTINCT ON (EntityId) *
FROM EntityName_Ts
ORDER BY EntityId, ValueTime DESC, CreatedTime DESC, ViewportTime DESC, _id DESC;
```

`EntityName_Ts` is the time-series view. `EntityName_Last` is the current latest point per entity after the time-series reduction.

## Querying by business cutoff and viewport time

Two filters are useful:

- business cutoff time: restrict the business timeline with `ValueTime <= ValueCutoffTime`
- viewport time: restrict visible warehouse knowledge with `ViewportTime <= ViewportTimeParameter`

A study that only needs the business timeline can use only `ValueCutoffTime`. An application that must reproduce what was visible at a past observation point needs both filters.

Example: query the range `[Jan, Feb]` as it was visible from a March viewport.

```sql
WITH visible_rows AS (
    SELECT *
    FROM EntityName
    WHERE ValueTime >= TIMESTAMP '2026-01-01 00:00:00'
      AND ValueTime <  TIMESTAMP '2026-03-01 00:00:00'
      AND ViewportTime <= TIMESTAMP '2026-03-31 23:59:59'
), resolved_rows AS (
    SELECT DISTINCT ON (EntityId, ValueTime) *
    FROM visible_rows
    ORDER BY
        EntityId,
        ValueTime,
        CreatedTime DESC,
        ViewportTime DESC,
        _id DESC
)
SELECT *
FROM resolved_rows
WHERE COALESCE(IsDeleted, FALSE) = FALSE;
```

If the same query is executed with an April viewport, the result can differ even though the requested business range is unchanged.

## Filtering order

For one entity, multiple rows can exist for the same `ValueTime`. Those rows represent different versions of the same business-time point. The reduction to one row per `(EntityId, ValueTime)` must happen before applying filters that depend on the resolved state, such as `IsDeleted` or `IsMissing`.

If `IsDeleted` is filtered too early, an older non-deleted row can survive even though the latest resolved row marks that point as deleted. The correct sequence is:

1. restrict by time windows such as `ValueTime` and `ViewportTime`
2. resolve the latest row per `(EntityId, ValueTime)`
3. apply semantic filters such as `IsDeleted` and `IsMissing`

## Example interpretation

Assume an entity has a February value loaded in March. In April, a corrected February value arrives. Both rows remain in the table.

- Query with `ViewportTime <= March`: the March-visible February value is returned.
- Query with `ViewportTime <= April`: the corrected February value is returned.

The business month is still February in both cases because `ValueTime` did not change. What changed is the observation point from which the warehouse is asked to answer.

## Summary

A multi-temporal time-series model stores more than one notion of time for each data point. In this DuckDB pattern:

- `ValueTime` represents the domain timeline
- `CreatedTime` orders source versions
- `ViewportTime` reproduces warehouse visibility over time
- append-only writes preserve corrections, deletions, undeletions, and recomputation history
- SQL views reduce raw appended rows into stable time-series and latest-value projections

This structure allows one database to answer both current analytical questions and historical questions about what was visible from earlier observation points.
 