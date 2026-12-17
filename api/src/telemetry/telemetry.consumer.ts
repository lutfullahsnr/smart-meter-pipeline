import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Consumer, EachMessagePayload, Kafka, KafkaMessage, logLevel, Partitioners, Producer } from 'kafkajs';
import { AnomaliesService } from '../anomalies/anomalies.service';
import { MetersService } from '../meters/meters.service';
import { TelemetryMessageDto } from './telemetry-message.dto';

const RETRY_DELAY_MS = 5000;

@Injectable()
export class TelemetryConsumer implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(TelemetryConsumer.name);
  private readonly consumer: Consumer;
  private readonly dlqProducer: Producer; // bozuk mesajları DLQ topic'ine taşımak için
  private readonly topic: string;
  private readonly dlqTopic: string;
  private stopping = false;

  constructor(
    config: ConfigService,
    private readonly metersService: MetersService,
    private readonly anomaliesService: AnomaliesService,
  ) {
    const kafka = new Kafka({
      clientId: 'telemetry-api',
      brokers: config.getOrThrow<string>('KAFKA_BROKERS').split(','),
      logLevel: logLevel.NOTHING, // bağlantı hatalarını kendimiz, daha okunur şekilde logluyoruz
      retry: { retries: 3 },
    });
    // ⭐ groupId: Aynı groupId ile çalışan tüm instance'lar partition'ları aralarında PAYLAŞIR.
    this.consumer = kafka.consumer({ groupId: config.getOrThrow<string>('KAFKA_GROUP_ID') });
    this.dlqProducer = kafka.producer({ createPartitioner: Partitioners.DefaultPartitioner });
    this.topic = config.getOrThrow<string>('KAFKA_TOPIC');
    this.dlqTopic = `${this.topic}.dlq`; // meter.telemetry → meter.telemetry.dlq
  }

  // Lifecycle hook: uygulama tamamen açıldıktan SONRA çağrılır.
  // Kafka'ya bağlanmayı BEKLEMİYORUZ (void): Kafka çökmüş olsa bile REST API açılır ve
  // /latest, /history istekleri PostgreSQL + Redis'ten cevaplanmaya devam eder (graceful degradation).
  onApplicationBootstrap(): void {
    void this.startWithRetry();
  }

  private async startWithRetry(): Promise<void> {
    while (!this.stopping) {
      try {
        await this.start();
        return;
      } catch (err) {
        this.logger.error(`Kafka'ya bağlanılamadı (${(err as Error).message}). ${RETRY_DELAY_MS / 1000} sn sonra tekrar denenecek.`);
        await this.consumer.disconnect().catch(() => undefined);
        await sleep(RETRY_DELAY_MS);
      }
    }
  }

  private async start(): Promise<void> {
    await this.dlqProducer.connect();
    await this.consumer.connect();
    // fromBeginning: Bu grubun daha önce kaydedilmiş bir offset'i YOKSA en baştan oku.
    await this.consumer.subscribe({ topic: this.topic, fromBeginning: true });

    this.consumer.on(this.consumer.events.GROUP_JOIN, ({ payload }) => {
      const partitions = payload.memberAssignment[this.topic] ?? [];
      this.logger.log(`Gruba katıldı → bana atanan partition'lar: [${partitions.join(', ')}]`);
    });

    // eachMessage başarıyla biterse offset commit edilir; hata fırlatırsa mesaj tekrar gelir (at-least-once)
    await this.consumer.run({ eachMessage: (payload) => this.handleMessage(payload) });
    this.logger.log(`Kafka consumer çalışıyor (topic: ${this.topic}, DLQ: ${this.dlqTopic})`);
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    await this.consumer.disconnect();
    await this.dlqProducer.disconnect();
  }

  private async handleMessage({ partition, message }: EachMessagePayload): Promise<void> {
    const where = `p${partition}#${message.offset}`;
    const result = await parseMessage(message.value?.toString());

    if (!result.ok) {
      // Bozuk mesaj ("poison pill"): tekrar denemek düzeltmez. DLQ'ya taşı, kaybolmasın, incelenebilsin.
      // DLQ'ya gönderim başarısız olursa hata fırlar → offset commit edilmez → mesaj tekrar denenir.
      await this.sendToDlq(message, partition, result.reason);
      this.logger.warn(`${where} geçersiz mesaj DLQ'ya taşındı: ${result.reason}`);
      return;
    }

    const msg = result.value;
    const reading = {
      meterId: msg.meterId,
      voltage: msg.voltage,
      current: msg.current,
      powerKw: msg.powerKw,
      timestamp: new Date(msg.timestamp),
    };

    const inserted = await this.metersService.saveReading(reading);

    // ⚠️ inserted false olsa bile (tekrar mesaj) anomali kontrolünü ATLAMIYORUZ:
    // önceki denemede okuma kaydedilip anomali kaydedilemeden çökülmüş olabilir.
    // Anomali tablosu da kendi UNIQUE kısıtıyla idempotent, iki kez yazılmaz.
    await this.anomaliesService.checkAndRecord(reading);

    this.logger.verbose(`${where} ${msg.meterId} ${inserted ? 'kaydedildi' : 'TEKRAR mesaj, yok sayıldı'}`);
  }

  private async sendToDlq(message: KafkaMessage, partition: number, reason: string): Promise<void> {
    await this.dlqProducer.send({
      topic: this.dlqTopic,
      messages: [
        {
          key: message.key,
          value: message.value, // orijinal içerik DEĞİŞTİRİLMEDEN
          // Header'lar: mesajın neden ve nereden geldiğini anlatan üst bilgi
          headers: {
            'x-error-reason': reason,
            'x-original-topic': this.topic,
            'x-original-partition': String(partition),
            'x-original-offset': message.offset,
            'x-failed-at': new Date().toISOString(),
          },
        },
      ],
    });
  }
}

type ParseResult = { ok: true; value: TelemetryMessageDto } | { ok: false; reason: string };

// Adım 2'deki ders: dış dünyadan gelen veriye güvenme. Kafka mesajı da "dış dünya"dır.
async function parseMessage(raw: string | undefined): Promise<ParseResult> {
  if (!raw) return { ok: false, reason: 'boş mesaj' };

  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { ok: false, reason: `JSON değil: ${raw.slice(0, 80)}` };
  }

  const dto = plainToInstance(TelemetryMessageDto, json);
  const errors = await validate(dto, { whitelist: true });
  if (errors.length > 0) {
    // Alan hiç yoksa "eksik" yaz; varsa ama hatalıysa ilk kural mesajını yaz
    const reasons = errors.map((e) =>
      e.value === undefined ? `${e.property} eksik` : (Object.values(e.constraints ?? {})[0] ?? e.property),
    );
    return { ok: false, reason: reasons.join('; ') };
  }
  return { ok: true, value: dto };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
