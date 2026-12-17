# Smart Meter Telemetry Pipeline

🇹🇷 [Türkçe sürüm](README.tr.md)

An event-driven backend that ingests readings from smart electricity meters through **Apache Kafka**, stores them in **PostgreSQL**, caches the latest reading per meter in **Redis**, detects voltage and power anomalies, and serves everything through a **NestJS** REST API.

Built with **TypeScript (strict)**, **NestJS**, **Kafka (KRaft)**, **PostgreSQL**, **Redis** and **Docker Compose**.

---

## Architecture

```mermaid
flowchart LR
    SIM["Simulator<br/>15 meters, every 5 s"] -- "key = meterId" --> K[("Kafka<br/>meter.telemetry<br/>3 partitions")]
    K -- "group: telemetry-ingestor" --> C["NestJS consumer<br/>validate → store → detect"]
    C -- "invalid message" --> DLQ[("Kafka<br/>meter.telemetry.dlq")]
    C -- "INSERT … ON CONFLICT DO NOTHING" --> PG[("PostgreSQL<br/>meter_readings<br/>meter_anomalies")]
    C -- "SET if newer, TTL 300 s" --> R[("Redis<br/>meter:{id}:latest")]
    API["NestJS REST API"] -- "1. GET (cache-aside)" --> R
    API -- "2. on miss" --> PG
    U(["Client"]) -- "HTTP" --> API
```

| Component | Responsibility |
|-----------|----------------|
| `simulator/` | Produces realistic readings (`meterId`, `voltage`, `current`, `powerKw`, `timestamp`) for 15 meters every 5 seconds. ~2 % of readings are deliberate anomalies. |
| Kafka | Decouples producers from the backend. The message key is `meterId`, so all readings of one meter land in the same partition and keep their order. |
| `api/` – consumer | Validates each message, stores it idempotently, updates the cache and records anomalies. Invalid messages go to a dead letter queue. |
| `api/` – REST | `latest` reads Redis first (cache-aside), `history` and `anomalies` read PostgreSQL. |

---

## Quick start

**Requirements:** Docker Desktop. For local development also Node.js 24.

```bash
git clone <this-repo>
cd smart-meter-pipeline
cp .env.example .env            # PowerShell: Copy-Item .env.example .env

# Whole system with one command: Kafka, PostgreSQL, Redis, API, simulator
docker compose --profile app up -d --build
```

After ~30 seconds:

```bash
curl http://localhost:3000/meters/METER-001/latest
curl "http://localhost:3000/meters/METER-001/history?limit=5"
curl http://localhost:3000/meters/METER-001/anomalies
docker compose logs -f api     # watch anomalies being detected
```

Stop with `docker compose --profile app down` (add `-v` only if you want to delete all data).

### Local development

Run only the infrastructure in Docker and the apps on your machine (hot reload):

```bash
docker compose up -d                      # Kafka, PostgreSQL, Redis only
cd api && npm ci && npm run start:dev     # terminal 1
cd simulator && npm ci && npm start       # terminal 2
```

Set `LOG_VERBOSE=true` before starting the API to log every consumed message with its partition and offset.

---

## REST API

| Endpoint | Description | Source |
|----------|-------------|--------|
| `GET /meters/:id/latest` | Most recent reading. `404` if the meter has no readings. Response header `X-Cache: HIT \| MISS`. | Redis → PostgreSQL |
| `GET /meters/:id/history` | Readings, newest first. | PostgreSQL |
| `GET /meters/:id/anomalies` | Detected anomalies, newest first. | PostgreSQL |

`history` and `anomalies` accept the same validated query parameters:

| Parameter | Type | Default | Rule |
|-----------|------|---------|------|
| `limit` | integer | 10 | 1 – 100 |
| `from` | ISO 8601 date | – | `recorded_at >= from` |
| `to` | ISO 8601 date | – | `recorded_at <= to` |

Invalid parameters return `400` with every violated rule, for example `?limit=abc`:

```json
{ "statusCode": 400, "error": "Bad Request",
  "message": ["limit must not be greater than 100", "limit must not be less than 1", "limit must be an integer number"] }
```

Example `GET /meters/METER-001/anomalies?limit=1`:

```json
[{ "meterId": "METER-001", "type": "OVERVOLTAGE", "value": 266.8, "threshold": 253,
   "timestamp": "2026-12-17T12:28:18.696Z" }]
```

### Anomaly rules

Thresholds follow EN 50160 (230 V ± 10 % on low-voltage networks) and a typical 32 A residential fuse:

| Type | Condition |
|------|-----------|
| `OVERVOLTAGE` | voltage > 253 V |
| `UNDERVOLTAGE` | voltage < 207 V |
| `POWER_SPIKE` | power > 7.4 kW (230 V × 32 A) |

---

## Data model

```sql
meter_readings  (id BIGINT IDENTITY, meter_id, voltage_v, current_a, power_kw,
                 recorded_at TIMESTAMPTZ,   -- when the meter measured
                 ingested_at TIMESTAMPTZ,   -- when we received it
                 UNIQUE (meter_id, recorded_at))

meter_anomalies (id BIGINT IDENTITY, meter_id, type CHECK (...), value, threshold,
                 recorded_at, detected_at,
                 UNIQUE (meter_id, recorded_at, type))
```

The schema is created by versioned **migrations** (`api/src/migrations/`) that run on startup; TypeORM `synchronize` is off.

---

## Design decisions

**Message key = `meterId`.** Kafka guarantees order only within a partition. Keying by meter keeps each meter's readings in order and on a single consumer, which is what makes the "latest reading" cache safe without locks.

**At-least-once delivery + idempotent writes.** Offsets are committed only after a message is processed, so a crash causes redelivery, never loss. Every write is idempotent (`UNIQUE` constraint + `ON CONFLICT DO NOTHING`), so a redelivered message is harmless. Anomaly detection runs even for duplicates, because the previous attempt may have crashed after storing the reading but before storing the anomaly.

**Two kinds of consumer errors.** Transient errors (database unavailable) are thrown, so the message is retried. Permanent errors (malformed JSON, schema violations) would block the partition forever (a *poison pill*), so the original message is moved to `meter.telemetry.dlq` with headers describing the reason and the original partition and offset.

**Validation ≠ anomaly.** Validation rejects messages that are structurally wrong or physically impossible. A 265 V reading is valid data, so it is stored, and flagged as an anomaly.

**Cache-aside with a fail-open cache.** `latest` reads Redis first and falls back to PostgreSQL on a miss, then fills the cache. Redis commands fail fast (`enableOfflineQueue: false`), so a Redis outage only makes the API slower, never unavailable. The consumer writes PostgreSQL first and Redis second, and only overwrites the cache with a newer reading. The 300 s TTL only matters when a meter goes silent. `history` is deliberately not cached: its many parameter combinations would make invalidation hard for little gain, since the index already makes it fast.

**Composite index for time-series reads.** `UNIQUE (meter_id, recorded_at)` doubles as a B-tree index for "last N readings of a meter". Measured locally on 300 000 rows: **0.07 ms** (`Index Scan Backward`) vs **15 ms** with index scans disabled.

**Graceful degradation and shutdown.** The consumer connects in the background and retries every 5 s, so the REST API starts even when Kafka is down. Shutdown hooks let the consumer leave its group immediately instead of after the session timeout.

| Component down | Behaviour |
|----------------|-----------|
| Redis | API keeps working from PostgreSQL (`X-Cache: MISS`). |
| Kafka | API keeps serving stored data. Messages wait in Kafka, and the consumer catches up when it returns. |
| PostgreSQL | API returns errors. The consumer does not commit offsets, so no data is lost. |

---

## Tests

```bash
cd api && npm test
```

16 unit tests, ~2 s, no external services needed:

- **Anomaly rules:** each rule, boundary values (exactly 253 V is normal) and multiple anomalies at once. The rules are a pure function, so they need no mocks.
- **Cache-aside (`MetersService`):** a hit never touches the database, a miss reads the database and fills the cache, a duplicate message does not touch the cache. The repository and cache are replaced through Nest's dependency injection.
- **`LatestReadingCache`:** an older reading never overwrites a newer one, and Redis errors degrade to a miss.

The Kafka → PostgreSQL → Redis flow, the consumer-group rebalance, the DLQ and the Kafka/Redis outage behaviour were verified end to end against the real containers.

---

## Project structure

```
├── docker-compose.yml           # infrastructure + "app" profile
├── simulator/src/
│   ├── meter.ts                 # one simulated meter (random walk + anomalies)
│   └── index.ts                 # Kafka producer, batched sends keyed by meterId
└── api/src/
    ├── meters/                  # REST endpoints, cache-aside, TypeORM entity, DTO
    ├── anomalies/               # rules (pure function), storage, REST endpoint
    ├── telemetry/               # Kafka consumer, message validation, DLQ
    ├── redis/                   # Redis client provider (DI token)
    └── migrations/              # versioned SQL schema
```

---

## Useful commands

```bash
# Consumer group: partition assignment and lag
docker exec smp-kafka /opt/kafka/bin/kafka-consumer-groups.sh --bootstrap-server localhost:9092 --describe --group telemetry-ingestor

# Read the dead letter queue with its headers
docker exec smp-kafka /opt/kafka/bin/kafka-console-consumer.sh --bootstrap-server localhost:9092 --topic meter.telemetry.dlq --from-beginning --property print.headers=true

# Anomalies per type
docker exec smp-postgres psql -U meter -d telemetry -c "SELECT type, count(*) FROM meter_anomalies GROUP BY type;"

# Watch Redis commands live
docker exec -it smp-redis redis-cli MONITOR
```

---

## Limitations and next steps

- **Partitioning:** with 15 keys and 3 partitions the hash distribution is uneven (10 / 3 / 2 meters per partition). More partitions would spread the load better as the number of consumers grows.
- **Kafka client:** `kafkajs` is easy to learn but no longer actively maintained. `@confluentinc/kafka-javascript` offers a compatible API for production use.
- **Integration tests:** automate the end-to-end checks with Testcontainers.
- **Scale:** partition `meter_readings` by time or use TimescaleDB once the table reaches hundreds of millions of rows.
- **Operations:** health and readiness endpoints, metrics (consumer lag, DLQ size) with alerts, a DLQ replay tool, authentication.
