import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RedisModule } from '../redis/redis.module';
import { LatestReadingCache } from './latest-reading.cache';
import { MeterReadingEntity } from './meter-reading.entity';
import { MetersController } from './meters.controller';
import { MetersService } from './meters.service';

@Module({
  imports: [
    // forFeature: bu modülde MeterReadingEntity için bir Repository'yi DI'a kaydeder
    TypeOrmModule.forFeature([MeterReadingEntity]),
    // REDIS_CLIENT token'ını kullanabilmek için (LatestReadingCache ihtiyaç duyuyor)
    RedisModule,
  ],
  controllers: [MetersController],
  providers: [MetersService, LatestReadingCache],
  // exports: başka modüllerin (TelemetryModule) MetersService'i inject edebilmesi için
  exports: [MetersService],
})
export class MetersModule {}
