import { ValidationPipe } from '@nestjs/common';                 // ←
import { NestFactory } from '@nestjs/core';
import { AppModule, ObserveInstrument } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    instrument: ObserveInstrument,
  });
  app.useGlobalPipes(                                            // ←
    new ValidationPipe({
      whitelist: true,  // DTO'da tanımlı olmayan alanları at (güvenlik)
      transform: true,  // "2" → 2 dönüşümünü yap, DTO sınıfının örneğini oluştur
    }),
  );
  await app.listen(process.env.PORT ?? 3000);
}
void bootstrap();