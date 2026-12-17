import { Kafka, logLevel, Partitioners } from 'kafkajs';
import { SimulatedMeter } from './meter';

// Ayarlar: ortam değişkeninden okunur, yoksa varsayılan kullanılır
const BROKERS = (process.env.KAFKA_BROKERS ?? 'localhost:9092').split(',');
const TOPIC = process.env.KAFKA_TOPIC ?? 'meter.telemetry';
const METER_COUNT = Number(process.env.METER_COUNT ?? 15);
const INTERVAL_MS = Number(process.env.INTERVAL_MS ?? 5000);

const kafka = new Kafka({
  clientId: 'meter-simulator',
  brokers: BROKERS,
  logLevel: logLevel.WARN,
});

// DefaultPartitioner: Java istemcisiyle aynı murmur2 hash'ini kullanır →
// aynı key, Adım 1'deki konsol producer'ıyla aynı partition'a düşer.
const producer = kafka.producer({ createPartitioner: Partitioners.DefaultPartitioner });

// METER-001 ... METER-015
const meters = Array.from(
  { length: METER_COUNT },
  (_, i) => new SimulatedMeter(`METER-${String(i + 1).padStart(3, '0')}`),
);

async function tick(): Promise<void> {
  const now = new Date();
  const readings = meters.map((meter) => meter.read(now));

  // 15 okumayı TEK istekte (batch) gönder: ağ trafiği açısından çok daha verimli
  await producer.send({
    topic: TOPIC,
    messages: readings.map((r) => ({
      key: r.meterId, // ⭐ aynı sayaç → hep aynı partition → sıra korunur
      value: JSON.stringify(r),
    })),
  });

  // API'deki eşiklerle aynı (api/src/anomalies/anomaly-rules.ts): 253 V / 207 V / 7.4 kW
  const anomalies = readings.filter((r) => r.voltage > 253 || r.voltage < 207 || r.powerKw > 7.4);
  console.log(
    `[${now.toISOString()}] ${readings.length} okuma gönderildi` +
      (anomalies.length ? `  ⚠️  anomali: ${anomalies.map((a) => a.meterId).join(', ')}` : ''),
  );
}

async function main(): Promise<void> {
  await producer.connect();
  console.log(`Kafka'ya bağlandı (${BROKERS.join(', ')}) → topic: ${TOPIC}, ${METER_COUNT} sayaç, her ${INTERVAL_MS} ms`);

  await tick();
  const timer = setInterval(() => {
    tick().catch((err: unknown) => console.error('Gönderim hatası:', err));
  }, INTERVAL_MS);

  // Ctrl+C → bağlantıyı düzgünce kapat (graceful shutdown)
  const shutdown = async (): Promise<void> => {
    clearInterval(timer);
    await producer.disconnect();
    console.log('Simülatör durduruldu.');
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

main().catch((err: unknown) => {
  console.error('Simülatör başlatılamadı:', err);
  process.exit(1);
});
