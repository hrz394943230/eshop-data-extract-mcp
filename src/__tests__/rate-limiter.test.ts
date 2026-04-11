import { describe, it, expect } from 'vitest';
import { RateLimiter } from '../api/rate-limiter.js';

describe('RateLimiter', () => {
  it('并发不超过限制', async () => {
    const limiter = new RateLimiter(2);
    let concurrent = 0;
    let maxConcurrent = 0;

    const task = () =>
      limiter.run(async () => {
        concurrent++;
        maxConcurrent = Math.max(maxConcurrent, concurrent);
        await new Promise((r) => setTimeout(r, 50));
        concurrent--;
        return 'done';
      });

    await Promise.all([task(), task(), task(), task(), task()]);
    expect(maxConcurrent).toBe(2);
  });

  it('所有任务都能完成', async () => {
    const limiter = new RateLimiter(1);
    const results: number[] = [];

    await Promise.all(
      [1, 2, 3].map((n) =>
        limiter.run(async () => {
          results.push(n);
        }),
      ),
    );

    expect(results).toHaveLength(3);
    expect(results.sort()).toEqual([1, 2, 3]);
  });

  it('任务抛错后释放槽位', async () => {
    const limiter = new RateLimiter(1);

    await expect(
      limiter.run(async () => {
        throw new Error('fail');
      }),
    ).rejects.toThrow('fail');

    // 槽位应已释放，后续任务能正常执行
    const result = await limiter.run(async () => 'ok');
    expect(result).toBe('ok');
  });

  it('返回任务的返回值', async () => {
    const limiter = new RateLimiter(3);
    const result = await limiter.run(async () => 42);
    expect(result).toBe(42);
  });

  it('并发数为 1 时串行执行', async () => {
    const limiter = new RateLimiter(1);
    const order: number[] = [];

    await Promise.all([
      limiter.run(async () => { order.push(1); }),
      limiter.run(async () => { order.push(2); }),
      limiter.run(async () => { order.push(3); }),
    ]);

    expect(order).toEqual([1, 2, 3]);
  });
});
