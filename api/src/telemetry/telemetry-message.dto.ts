import { IsISO8601, IsNotEmpty, IsNumber, IsString, Max, MaxLength, Min } from 'class-validator';

// Kafka'dan gelen mesajın kuralları. Simülatördeki TelemetryMessage ile aynı sözleşme.
//
// Dikkat: Validation ≠ Anomali tespiti.
//  - Validation: "Bu mesaj fiziksel olarak MÜMKÜN mü, şekli doğru mu?" (değilse çöp → atla)
//  - Anomali:    "Mesaj geçerli ama değerler ANORMAL mi?" (265 V geçerli bir ölçümdür, ama alarm gerektirir → Adım 6)
const FINITE = { allowNaN: false, allowInfinity: false };

export class TelemetryMessageDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(32) // veritabanındaki VARCHAR(32) ile uyumlu
  meterId: string;

  @IsNumber(FINITE)
  @Min(0)
  @Max(1000)
  voltage: number;

  @IsNumber(FINITE)
  @Min(0)
  @Max(1000)
  current: number;

  @IsNumber(FINITE)
  @Min(0)
  powerKw: number;

  @IsISO8601({ strict: true }) // "2026-12-17T10:00:00.000Z" gibi
  timestamp: string;
}
