# Akıllı Sayaç Telemetri Hattı

🇬🇧 [English version](README.md)

Akıllı elektrik sayaçlarından gelen okumaları **Apache Kafka** üzerinden alan, **PostgreSQL**'e kaydeden, her sayacın son okumasını **Redis**'te önbelleğe alan, gerilim ve güç anomalilerini tespit eden ve bunların hepsini bir **NestJS** REST API'si ile sunan olay güdümlü (event-driven) bir backend.

Kullanılan teknolojiler: **TypeScript (strict)**, **NestJS**, **Kafka (KRaft)**, **PostgreSQL**, **Redis** ve **Docker Compose**.

---

## Mimari

```mermaid
flowchart LR
    SIM["Simülatör<br/>15 sayaç, 5 sn'de bir"] -- "key = meterId" --> K[("Kafka<br/>meter.telemetry<br/>3 partition")]
    K -- "group: telemetry-ingestor" --> C["NestJS consumer<br/>doğrula → kaydet → tespit et"]
    C -- "geçersiz mesaj" --> DLQ[("Kafka<br/>meter.telemetry.dlq")]
    C -- "INSERT … ON CONFLICT DO NOTHING" --> PG[("PostgreSQL<br/>meter_readings<br/>meter_anomalies")]
    C -- "daha yeniyse SET, TTL 300 sn" --> R[("Redis<br/>meter:{id}:latest")]
    API["NestJS REST API"] -- "1. GET (cache-aside)" --> R
    API -- "2. MISS ise" --> PG
    U(["İstemci"]) -- "HTTP" --> API
```

| Bileşen | Görevi |
|---------|--------|
| `simulator/` | 15 sayaç için her 5 saniyede bir gerçekçi okuma (`meterId`, `voltage`, `current`, `powerKw`, `timestamp`) üretir. Okumaların ~%2'si kasıtlı anomalidir. |
| Kafka | Üreticileri backend'den ayırır. Mesaj anahtarı `meterId` olduğu için bir sayacın tüm okumaları aynı partition'a düşer ve sıraları korunur. |
| `api/`: consumer | Her mesajı doğrular, idempotent olarak kaydeder, cache'i günceller ve anomalileri kaydeder. Geçersiz mesajlar dead letter queue'ya gider. |
| `api/`: REST | `latest` önce Redis'e bakar (cache-aside). `history` ve `anomalies` PostgreSQL'den okur. |

---

## Hızlı başlangıç

**Gereksinimler:** Docker Desktop. Yerel geliştirme için ayrıca Node.js 24.

```bash
git clone <bu-repo>
cd smart-meter-pipeline
cp .env.example .env            # PowerShell: Copy-Item .env.example .env

# Tüm sistem tek komutla: Kafka, PostgreSQL, Redis, API, simülatör
docker compose --profile app up -d --build
```

Yaklaşık 30 saniye sonra:

```bash
curl http://localhost:3000/meters/METER-001/latest
curl "http://localhost:3000/meters/METER-001/history?limit=5"
curl http://localhost:3000/meters/METER-001/anomalies
docker compose logs -f api     # anomalilerin tespit edilişini izle
```

Durdurmak için `docker compose --profile app down` (tüm verileri silmek istemiyorsan `-v` ekleme).

### Yerel geliştirme

Sadece altyapıyı Docker'da, uygulamaları kendi makinende (hot reload ile) çalıştır:

```bash
docker compose up -d                      # sadece Kafka, PostgreSQL, Redis
cd api && npm ci && npm run start:dev     # terminal 1
cd simulator && npm ci && npm start       # terminal 2
```

API'yi başlatmadan önce `LOG_VERBOSE=true` ayarlarsan, işlenen her mesaj partition ve offset bilgisiyle loglanır.

---

## REST API

| Endpoint | Açıklama | Kaynak |
|----------|----------|--------|
| `GET /meters/:id/latest` | En son okuma. Sayacın okuması yoksa `404`. Cevap başlığı: `X-Cache: HIT \| MISS`. | Redis → PostgreSQL |
| `GET /meters/:id/history` | Okumalar, en yeniden eskiye. | PostgreSQL |
| `GET /meters/:id/anomalies` | Tespit edilen anomaliler, en yeniden eskiye. | PostgreSQL |

`history` ve `anomalies` aynı doğrulanmış sorgu parametrelerini kabul eder:

| Parametre | Tip | Varsayılan | Kural |
|-----------|-----|------------|-------|
| `limit` | tam sayı | 10 | 1 – 100 |
| `from` | ISO 8601 tarih | – | `recorded_at >= from` |
| `to` | ISO 8601 tarih | – | `recorded_at <= to` |

Geçersiz parametreler, ihlal edilen tüm kurallarla birlikte `400` döner. Örneğin `?limit=abc`:

```json
{ "statusCode": 400, "error": "Bad Request",
  "message": ["limit must not be greater than 100", "limit must not be less than 1", "limit must be an integer number"] }
```

Örnek `GET /meters/METER-001/anomalies?limit=1`:

```json
[{ "meterId": "METER-001", "type": "OVERVOLTAGE", "value": 266.8, "threshold": 253,
   "timestamp": "2026-12-17T12:28:18.696Z" }]
```

### Anomali kuralları

Eşikler EN 50160 standardına (alçak gerilim şebekesinde 230 V ±%10) ve tipik 32 A'lik konut sigortasına dayanır:

| Tür | Koşul |
|-----|-------|
| `OVERVOLTAGE` | gerilim > 253 V |
| `UNDERVOLTAGE` | gerilim < 207 V |
| `POWER_SPIKE` | güç > 7.4 kW (230 V × 32 A) |

---

## Veri modeli

```sql
meter_readings  (id BIGINT IDENTITY, meter_id, voltage_v, current_a, power_kw,
                 recorded_at TIMESTAMPTZ,   -- sayacın ölçüm anı
                 ingested_at TIMESTAMPTZ,   -- bize ulaştığı an
                 UNIQUE (meter_id, recorded_at))

meter_anomalies (id BIGINT IDENTITY, meter_id, type CHECK (...), value, threshold,
                 recorded_at, detected_at,
                 UNIQUE (meter_id, recorded_at, type))
```

Şema, açılışta çalışan versiyonlu **migration**'larla (`api/src/migrations/`) oluşturulur. TypeORM `synchronize` kapalıdır.

---

## Tasarım kararları

**Mesaj anahtarı = `meterId`.** Kafka sıra garantisini sadece partition içinde verir. Sayaca göre anahtarlamak, her sayacın okumalarını sıralı ve tek bir consumer'da tutar. "Son okuma" cache'ini kilit (lock) kullanmadan güvenli kılan da budur.

**At-least-once teslim + idempotent yazma.** Offset'ler ancak mesaj işlendikten sonra commit edilir. Böylece bir çökme veri kaybına değil, mesajın tekrar teslimine yol açar. Her yazma işlemi idempotent olduğu için (`UNIQUE` kısıtı + `ON CONFLICT DO NOTHING`) tekrar gelen mesaj zararsızdır. Anomali tespiti tekrar mesajlarda da çalışır, çünkü önceki deneme okuma kaydedildikten sonra ama anomali kaydedilmeden önce çökmüş olabilir.

**Consumer'da iki tür hata.** Geçici hatalar (veritabanına erişilemiyor) fırlatılır ve mesaj tekrar denenir. Kalıcı hatalar (bozuk JSON, şemaya uymayan veri) ise partition'ı sonsuza kadar kilitlerdi (*poison pill*). Bu yüzden orijinal mesaj, hata sebebini ve orijinal partition ile offset'i anlatan header'larla birlikte `meter.telemetry.dlq` topic'ine taşınır.

**Validation ≠ anomali.** Validation, yapısal olarak hatalı ya da fiziksel olarak imkânsız mesajları reddeder. 265 V'luk bir okuma ise geçerli bir veridir: kaydedilir ve anomali olarak işaretlenir.

**Fail-open cache ile Cache-Aside.** `latest` önce Redis'e bakar. MISS olursa PostgreSQL'e gider, ardından cache'i doldurur. Redis komutları beklemeden hata verir (`enableOfflineQueue: false`). Böylece Redis'in çökmesi API'yi sadece yavaşlatır, kullanılamaz hale getirmez. Consumer önce PostgreSQL'e, sonra Redis'e yazar ve cache'i yalnızca daha yeni bir okumayla günceller. 300 saniyelik TTL ancak bir sayaç susarsa devreye girer. `history` bilinçli olarak cache'lenmez: çok sayıdaki parametre kombinasyonu invalidation'ı zorlaştırırdı, kazanç ise az olurdu, çünkü index bu sorguyu zaten hızlı yapıyor.

**Zaman serisi okumaları için composite index.** `UNIQUE (meter_id, recorded_at)` kısıtı, "bir sayacın son N okuması" sorgusu için aynı zamanda B-tree index görevi görür. Yerelde 300.000 satır üzerinde ölçüldü: **0,07 ms** (`Index Scan Backward`), index taraması kapatıldığında ise **15 ms**.

**Graceful degradation ve shutdown.** Consumer Kafka'ya arka planda bağlanır ve 5 saniyede bir yeniden dener. Böylece Kafka çökmüş olsa bile REST API açılır. Shutdown hook'ları sayesinde consumer, session timeout'u beklemeden gruptan hemen ayrılır.

| Çöken bileşen | Davranış |
|---------------|----------|
| Redis | API PostgreSQL'den çalışmaya devam eder (`X-Cache: MISS`). |
| Kafka | API kayıtlı veriyi sunmaya devam eder. Mesajlar Kafka'da bekler, consumer geri gelince yetişir. |
| PostgreSQL | API hata döner. Consumer offset commit etmez, bu yüzden veri kaybolmaz. |

---

## Testler

```bash
cd api && npm test
```

16 unit test, ~2 saniye, hiçbir dış servise ihtiyaç duymaz:

- **Anomali kuralları:** her kural, sınır değerler (tam 253 V normaldir) ve aynı anda birden fazla anomali. Kurallar saf fonksiyon olduğu için mock gerekmez.
- **Cache-Aside (`MetersService`):** HIT veritabanına hiç gitmez, MISS veritabanından okuyup cache'i doldurur, tekrar mesaj cache'e dokunmaz. Repository ve cache, Nest'in dependency injection'ı ile sahteleriyle değiştirilir.
- **`LatestReadingCache`:** eski bir okuma yenisinin üzerine asla yazılmaz, Redis hataları MISS'e dönüşür.

Kafka → PostgreSQL → Redis akışı, consumer group rebalance'ı, DLQ ve Kafka/Redis kesintilerindeki davranış gerçek container'lar üzerinde uçtan uca doğrulandı.

---

## Proje yapısı

```
├── docker-compose.yml           # altyapı + "app" profili
├── simulator/src/
│   ├── meter.ts                 # tek bir sanal sayaç (random walk + anomaliler)
│   └── index.ts                 # Kafka producer, meterId anahtarlı toplu gönderim
└── api/src/
    ├── meters/                  # REST endpoint'leri, cache-aside, TypeORM entity, DTO
    ├── anomalies/               # kurallar (saf fonksiyon), kayıt, REST endpoint
    ├── telemetry/               # Kafka consumer, mesaj doğrulama, DLQ
    ├── redis/                   # Redis istemci provider'ı (DI token)
    └── migrations/              # versiyonlu SQL şeması
```

---

## Faydalı komutlar

```bash
# Consumer group: partition ataması ve lag
docker exec smp-kafka /opt/kafka/bin/kafka-consumer-groups.sh --bootstrap-server localhost:9092 --describe --group telemetry-ingestor

# Dead letter queue'yu header'larıyla oku
docker exec smp-kafka /opt/kafka/bin/kafka-console-consumer.sh --bootstrap-server localhost:9092 --topic meter.telemetry.dlq --from-beginning --property print.headers=true

# Türe göre anomali sayısı
docker exec smp-postgres psql -U meter -d telemetry -c "SELECT type, count(*) FROM meter_anomalies GROUP BY type;"

# Redis komutlarını canlı izle
docker exec -it smp-redis redis-cli MONITOR
```

---

## Sınırlamalar ve sonraki adımlar

- **Partition dağılımı:** 15 anahtar ve 3 partition ile hash dağılımı dengesiz (partition başına 10 / 3 / 2 sayaç). Consumer sayısı arttıkça daha fazla partition yükü daha iyi dağıtır.
- **Kafka istemcisi:** `kafkajs` öğrenmesi kolay ama artık aktif olarak geliştirilmiyor. Production için `@confluentinc/kafka-javascript` uyumlu bir API sunuyor.
- **Integration testleri:** uçtan uca kontrolleri Testcontainers ile otomatikleştirmek.
- **Ölçek:** tablo yüz milyonlarca satıra ulaştığında `meter_readings`'i zamana göre partition'lamak ya da TimescaleDB kullanmak.
- **Operasyon:** health/readiness endpoint'leri, metrikler (consumer lag, DLQ boyutu) ve alarmlar, bir DLQ replay aracı, kimlik doğrulama.
