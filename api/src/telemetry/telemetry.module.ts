import { Module } from '@nestjs/common';
import { MetersModule } from '../meters/meters.module';
import { TelemetryConsumer } from './telemetry.consumer';

@Module({
  // MetersModule'ü import ediyoruz çünkü consumer, MetersService.saveReading'i kullanıyor.
  // Bunun çalışması için MetersModule'ün MetersService'i "exports" etmesi gerekir.
  imports: [MetersModule],
  providers: [TelemetryConsumer],
})
export class TelemetryModule {}
