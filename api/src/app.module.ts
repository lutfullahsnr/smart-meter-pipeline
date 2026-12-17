import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { createObserveModule } from '@nestjs/observe';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { MetersModule } from './meters/meters.module';
import { CreateMeterReadings1765900000000 } from './migrations/1765900000000-create-meter-readings';
import { CreateMeterAnomalies1765990000000 } from './migrations/1765990000000-create-meter-anomalies';
import { AnomaliesModule } from './anomalies/anomalies.module';
import { TelemetryModule } from './telemetry/telemetry.module';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    // Distributed tracing, auto-correlated logs, request/job metrics, error
    // telemetry, alarms, and more — out of the box. Sign up at https://observe.nestjs.com,
    // then run `npx @nestjs/observe link` to write your key pair into .env.
    ObserveModule.forRoot({
      appKey: process.env.OBSERVE_APP_KEY ?? 'YOUR_APP_KEY',
      appSecret: process.env.OBSERVE_APP_SECRET ?? 'YOUR_APP_SECRET',
      serviceId: 'api',
    }),

    // .env dosyasını okur. isGlobal: her modül ConfigService'i import etmeden kullanabilir.
    // Uygulama api/ klasöründen çalıştığı için .env bir üst klasörde.
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '../.env' }),

    // Veritabanı bağlantısı. forRootAsync: ayarları ConfigService hazır olduktan SONRA oku.
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        host: config.getOrThrow<string>('POSTGRES_HOST'), // getOrThrow: değişken yoksa uygulama hiç açılmaz
        port: Number(config.getOrThrow<string>('POSTGRES_PORT')),
        username: config.getOrThrow<string>('POSTGRES_USER'),
        password: config.getOrThrow<string>('POSTGRES_PASSWORD'),
        database: config.getOrThrow<string>('POSTGRES_DB'),
        autoLoadEntities: true, // forFeature ile kaydedilen entity'leri otomatik bul
        synchronize: false, // ASLA true değil: tabloyu entity'ye göre "düzeltirken" veri silebilir
        migrations: [CreateMeterReadings1765900000000, CreateMeterAnomalies1765990000000],
        migrationsRun: true, // uygulama açılırken çalışmamış migration'ları çalıştır
      }),
    }),

    MetersModule,
    AnomaliesModule,
    TelemetryModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
