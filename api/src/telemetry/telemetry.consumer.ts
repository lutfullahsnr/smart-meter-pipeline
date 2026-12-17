import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Consumer, EachMessagePayload, Kafka, logLevel } from 'kafkajs';
import { MetersService } from '../meters/meters.service';
import { TelemetryMessageDto } from './telemetry-message.dto';

@Injectable()
export class TelemetryConsumer implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TelemetryConsumer.name);
  private readonly consumer: Consumer;
  private readonly topic: string;

  constructor(
    config: ConfigService,
    private readonly metersService: MetersService, // DI: başka modülden (MetersModule) gelen servis
  ) {
    const kafka = new Kafka({
      clientId: 'telemetry-api',
      brokers: config.getOrThrow<string>('KAFKA_BROKERS').split(','),
      logLevel: logLevel.WARN,
    });
    // ⭐ groupId: Aynı groupId ile çalışan tüm instance'lar partition'ları aralarında PAYLAŞIR.
    this.consumer = kafka.consumer({ groupId: config.getOrThrow<string>('KAFKA_GROUP_ID') });
    this.topic = config.getOrThrow<string>('KAFKA_TOPIC');
  }

  // Lifecycle hook: Nest, uygulama açılırken bunu otomatik çağırır
  async onModuleInit(): Promise<void> {
    await this.consumer.connect();

    // fromBeginning: Bu grubun daha önce kaydedilmiş bir offset'i YOKSA en baştan oku.
    // Varsa, kaldığı yerden devam eder (offset Kafka'da grup adına saklanır).
    await this.consumer.subscribe({ topic: this.topic, fromBeginning: true });

    // Gruba katılınca bu instance'a hangi partition'ların verildiğini logla (rebalance'ı görmek için)
    this.consumer.on(this.consumer.events.GROUP_JOIN, ({ payload }) => {
      const partitions = payload.memberAssignment[this.topic] ?? [];
      this.logger.log(`Gruba katıldı → bana atanan partition'lar: [${partitions.join(', ')}]`);
    });

    await this.consumer.run({
      // Her mesaj için çağrılır. Bu fonksiyon başarıyla biterse offset commit edilir
      // ("bu mesajı işledim"). Hata fırlatırsa commit edilmez → mesaj tekrar gelir (at-least-once).
      eachMessage: (payload) => this.handleMessage(payload),
    });
  }

  // Lifecycle hook: uygulama kapanırken bağlantıyı düzgünce kapat → grup hemen rebalance olur
  async onModuleDestroy(): Promise<void> {
    await this.consumer.disconnect();
  }

  private async handleMessage({ partition, message }: EachMessagePayload): Promise<void> {
    const where = `p${partition}#${message.offset}`;
    const result = await parseMessage(message.value?.toString());

    if (!result.ok) {
      // Bozuk mesaj: hata FIRLATMIYORUZ. Fırlatsaydık aynı bozuk mesaj sonsuza kadar tekrar gelirdi
      // ("poison pill"). Logla ve geç. (Adım 6: bunları ayrı bir DLQ topic'ine taşıyacağız.)
      this.logger.warn(`${where} geçersiz mesaj atlandı: ${result.reason}`);
      return;
    }

    const msg = result.value;
    // Veritabanı hatası olursa burada hata fırlar → offset commit edilmez → mesaj tekrar işlenir. ✅
    const inserted = await this.metersService.saveReading({
      meterId: msg.meterId,
      voltage: msg.voltage,
      current: msg.current,
      powerKw: msg.powerKw,
      timestamp: new Date(msg.timestamp),
    });

    this.logger.log(`${where} ${msg.meterId} ${inserted ? 'kaydedildi' : 'TEKRAR mesaj, yok sayıldı'}`);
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

  // ValidationPipe'ın HTTP'de otomatik yaptığını burada elle yapıyoruz
  const dto = plainToInstance(TelemetryMessageDto, json);
  const errors = await validate(dto, { whitelist: true });
  if (errors.length > 0) {
    // Her alan için sadece ilk kuralı yaz: "meterId: meterId must be a string; ..."
    const reasons = errors.map((e) => Object.values(e.constraints ?? {})[0] ?? e.property);
    return { ok: false, reason: reasons.join('; ') };
  }
  return { ok: true, value: dto };
}
