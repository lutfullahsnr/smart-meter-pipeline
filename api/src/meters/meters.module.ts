import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MeterReadingEntity } from './meter-reading.entity';
import { MetersController } from './meters.controller';
import { MetersService } from './meters.service';

@Module({
  // forFeature: bu modülde MeterReadingEntity için bir Repository'yi DI'a kaydeder
  imports: [TypeOrmModule.forFeature([MeterReadingEntity])],
  controllers: [MetersController],
  providers: [MetersService],
  // exports: başka modüllerin (TelemetryModule) MetersService'i inject edebilmesi için
  exports: [MetersService],
})
export class MetersModule {}
