import { ValidationPipe, type LogLevel } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule, ObserveInstrument } from './app.module';

// Her Kafka mesajı için bir log satırı (verbose) varsayılan olarak kapalı: anomali uyarıları kaybolmasın.
// Görmek için PowerShell'de: $env:LOG_VERBOSE='true'; npm run start:dev
const logLevels: LogLevel[] =
  process.env.LOG_VERBOSE === 'true' ? ['log', 'warn', 'error', 'debug', 'verbose'] : ['log', 'warn', 'error'];

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    instrument: ObserveInstrument,
    logger: logLevels,
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true, // DTO'da tanımlı olmayan alanları at (güvenlik)
      transform: true, // "2" → 2 dönüşümünü yap, DTO sınıfının örneğini oluştur
    }),
  );
  // Ctrl+C (SIGINT) / SIGTERM geldiğinde onModuleDestroy & onApplicationShutdown hook'larını çalıştır.
  // Bu olmadan consumer gruptan düzgünce ayrılamaz, Redis bağlantısı kapanmaz.
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 3000);
}
void bootstrap();
