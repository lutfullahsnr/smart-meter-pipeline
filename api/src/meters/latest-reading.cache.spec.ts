import { LatestReadingCache } from './latest-reading.cache';
import type { MeterReading } from './meter-reading.interface';

const at = (iso: string): MeterReading => ({
  meterId: 'METER-001',
  voltage: 230,
  current: 5,
  powerKw: 1.15,
  timestamp: new Date(iso),
});

describe('LatestReadingCache', () => {
  // Sahte Redis istemcisi: sadece kullandığımız iki komut
  const redis = { get: jest.fn(), set: jest.fn() };
  // Nest kullanmadan, constructor'a doğrudan sahte nesneyi veriyoruz (DI'ı elle yapmak)
  const cache = new LatestReadingCache(redis as never);

  beforeEach(() => jest.resetAllMocks());

  it('setIfNewer: daha YENİ okuma cache\'teki eskisinin üzerine yazar', async () => {
    redis.get.mockResolvedValue(JSON.stringify(at('2026-12-17T10:00:00Z')));

    await cache.setIfNewer(at('2026-12-17T10:00:05Z'));

    expect(redis.set).toHaveBeenCalledWith('meter:METER-001:latest', expect.any(String), 'EX', 300);
  });

  it('setIfNewer: daha ESKİ okuma cache\'teki tazesini EZMEZ', async () => {
    redis.get.mockResolvedValue(JSON.stringify(at('2026-12-17T10:00:05Z')));

    await cache.setIfNewer(at('2026-12-17T10:00:00Z'));

    expect(redis.set).not.toHaveBeenCalled();
  });

  it('get: Redis hata verirse null döner, hata FIRLATMAZ (fail-open)', async () => {
    redis.get.mockRejectedValue(new Error('ECONNREFUSED'));

    await expect(cache.get('METER-001')).resolves.toBeNull();
  });

  it('get: JSON\'daki timestamp metnini Date nesnesine geri çevirir', async () => {
    redis.get.mockResolvedValue(JSON.stringify(at('2026-12-17T10:00:00Z')));

    const result = await cache.get('METER-001');

    expect(result?.timestamp).toBeInstanceOf(Date);
  });
});
