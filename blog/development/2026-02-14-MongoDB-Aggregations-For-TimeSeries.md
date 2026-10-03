<!-- tags: mongodb, aggregation, timeseries -->
# MongoDB aggregations for time series

Assume one MongoDB collection contains one entity's time series in this shape:

```javascript
{
  _id: ObjectId("..."),
  timestamp: ISODate("2026-01-01T00:00:00Z"),
  value: 42.5
}
```

The examples below show four aggregation patterns in Mongo shell JSON:

- dense time series
- time buckets for graph reduction
- value histogram
- cumulative sum

## Quick mental model

| Pattern | Main question | Core stage |
| --- | --- | --- |
| dense time series | where are the missing time points | `$densify` + `$fill` |
| time buckets | how can many points be reduced into fewer time segments | `$bucketAuto` on `timestamp` |
| value histogram | how are values distributed numerically | `$bucketAuto` on `value` |
| cumulative sum | what is the running total over time | `$setWindowFields` |

The examples below assume:

- one collection named `series`
- one event shape `{ timestamp, value }`
- `timestamp` is stored as a MongoDB `Date`
- an index such as `{ timestamp: 1 }` exists for the shared time filter

## Shared time filter

Each pipeline starts with the same time-range filter. If one bound is not needed, that bound is omitted.

```javascript
{
  $match: {
    timestamp: {
      $gte: ISODate("<from>"),
      $lte: ISODate("<to>")
    }
  }
}
```

This stage restricts the working set first. The later aggregation stages then operate only on the selected time window.

## Dense time series

A dense-series pipeline fills missing timestamps so the series becomes continuous over the selected interval. This is useful when charting code expects evenly spaced points, such as one point per day.

```javascript
db.series.aggregate([
  {
    $match: {
      timestamp: {
        $gte: ISODate("<from>"),
        $lte: ISODate("<to>")
      }
    }
  },
  {
    $project: {
      _id: 1,
      timestamp: 1,
      value: 1
    }
  },
  {
    $set: {
      Original: true
    }
  },
  {
    $densify: {
      field: "timestamp",
      range: {
        step: 1,
        unit: "day",
        bounds: "full"
      }
    }
  },
  {
    $fill: {
      sortBy: { timestamp: 1 },
      output: {
        _id: { method: "locf" },
        value: { method: "locf" }
      }
    }
  },
  {
    $match: {
      Original: { $ne: true }
    }
  },
  {
    $sort: {
      timestamp: 1
    }
  },
  {
    $skip: 0
  },
  {
    $limit: 100
  }
])
```

`$densify` inserts the missing time points. `$fill` carries the last known value forward. The `Original` marker is then used to return only the generated dense points. The `unit` can be changed from `"day"` to another supported time unit.

If the goal is a full chart-ready series that contains both original and generated rows, remove this stage:

```javascript
{
  $match: {
    Original: { $ne: true }
  }
}
```

As written, the pipeline returns only the synthetic points added during densification.

## Time buckets

Time buckets summarize many time points into fewer buckets. This is a common shape for graph engines and chart layers that need a fixed number of segments instead of every raw point.

```javascript
db.series.aggregate([
  {
    $match: {
      timestamp: {
        $gte: ISODate("<from>"),
        $lte: ISODate("<to>")
      }
    }
  },
  {
    $bucketAuto: {
      groupBy: "$timestamp",
      buckets: 100,
      output: {
        Min: { $min: "$value" },
        Max: { $max: "$value" },
        Avg: { $avg: "$value" },
        StdDev: { $stdDevSamp: "$value" },
        Count: { $count: {} },
        TopId: {
          $top: {
            sortBy: { value: -1, timestamp: -1 },
            output: { $toString: "$_id" }
          }
        },
        BottomId: {
          $bottom: {
            sortBy: { value: -1, timestamp: -1 },
            output: { $toString: "$_id" }
          }
        }
      }
    }
  },
  {
    $project: {
      BucketStart: "$_id.min",
      BucketEnd: "$_id.max",
      Min: 1,
      Max: 1,
      Avg: 1,
      StdDev: 1,
      Count: 1,
      TopId: 1,
      BottomId: 1
    }
  }
])
```

The raw bucket result `_id` contains the time range:

```javascript
{
  min: ISODate("..."),
  max: ISODate("...")
}
```

The final `$project` stage above makes that range explicit as `BucketStart` and `BucketEnd`, which is usually easier to consume in chart or API responses.

An optional list of source document ids can be added:

```javascript
{
  Ids: { $addToSet: { $toString: "$_id" } }
}
```

## Value histogram

A histogram groups by value instead of time. This shows the distribution of numeric values across the selected interval.

```javascript
db.series.aggregate([
  {
    $match: {
      timestamp: {
        $gte: ISODate("<from>"),
        $lte: ISODate("<to>")
      }
    }
  },
  {
    $bucketAuto: {
      groupBy: "$value",
      buckets: 100,
      output: {
        Min: { $min: "$value" },
        Max: { $max: "$value" },
        Avg: { $avg: "$value" },
        StdDev: { $stdDevSamp: "$value" },
        Count: { $count: {} },
        TopId: {
          $top: {
            sortBy: { value: -1, timestamp: -1 },
            output: { $toString: "$_id" }
          }
        },
        BottomId: {
          $bottom: {
            sortBy: { value: -1, timestamp: -1 },
            output: { $toString: "$_id" }
          }
        }
      }
    }
  },
  {
    $project: {
      BucketStart: "$_id.min",
      BucketEnd: "$_id.max",
      Min: 1,
      Max: 1,
      Avg: 1,
      StdDev: 1,
      Count: 1,
      TopId: 1,
      BottomId: 1
    }
  }
])
```

This keeps the same aggregate statistics as the time-bucket pipeline, but the grouping axis is the numeric value instead of the timestamp.

## Cumulative sum

A cumulative-sum pipeline calculates the running total over time. This is the standard pattern for accumulated counts, balances, totals, and progressive measures.

```javascript
db.series.aggregate([
  {
    $match: {
      timestamp: {
        $gte: ISODate("<from>"),
        $lte: ISODate("<to>")
      }
    }
  },
  {
    $setWindowFields: {
      sortBy: { timestamp: 1 },
      output: {
        CumulativeSum: {
          $sum: "$value",
          window: {
            documents: ["unbounded", "current"]
          }
        }
      }
    }
  },
  {
    $skip: 0
  },
  {
    $limit: 100
  }
])
```

`$setWindowFields` keeps the documents in time order and computes the running total from the start of the window to the current row.

## Summary

For a simple `{ timestamp, value }` collection, these four patterns cover common time-series transformations:

| Pattern | Core stage |
| --- | --- |
| Dense time series | [`$densify`](https://www.mongodb.com/docs/manual/reference/operator/aggregation/densify/) + [`$fill`](https://www.mongodb.com/docs/manual/reference/operator/aggregation/fill/) |
| Time buckets | [`$bucketAuto`](https://www.mongodb.com/docs/manual/reference/operator/aggregation/bucketAuto/) on `timestamp` |
| Value histogram | [`$bucketAuto`](https://www.mongodb.com/docs/manual/reference/operator/aggregation/bucketAuto/) on `value` |
| Cumulative sum | [`$setWindowFields`](https://www.mongodb.com/docs/manual/reference/operator/aggregation/setWindowFields/) |
