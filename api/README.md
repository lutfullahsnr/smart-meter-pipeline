# api

NestJS service of the [Smart Meter Telemetry Pipeline](../README.md): Kafka consumer, anomaly detection and REST API.

```bash
npm ci
npm run start:dev   # needs the infrastructure: `docker compose up -d` in the repository root
npm test            # unit tests, no external services needed
npm run build       # compiles to dist/
```

Configuration is read from `../.env` (see [`.env.example`](../.env.example)).
