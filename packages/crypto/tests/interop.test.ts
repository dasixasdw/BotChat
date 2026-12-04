// 跨语言互操作测试（Python → TypeScript 方向）。
// 反向（TypeScript → Python）由服务端 `apps/server/tests/unit/test_e2ee.py` 验证。
// 向量文件由双方实现各产出一半，提交于 `contracts/e2ee-interop-vectors.json`。

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { decryptMessageText, type CipherEnvelopeV2 } from '../src/index';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const VECTORS_PATH = join(REPO, 'contracts', 'e2ee-interop-vectors.json');

interface Vector {
  kem_id: string;
  alg: string;
  ts_to_py: {
    public_key_bundle: string;
    seed: string;
    plaintext: string;
    envelope: CipherEnvelopeV2;
  };
  py_to_ts: {
    public_key_bundle: string;
    secret_key: string;
    plaintext: string;
    envelope: CipherEnvelopeV2;
  };
}

interface Fixture {
  version: number;
  recipient_id: string;
  vectors: Vector[];
}

const fixture = JSON.parse(readFileSync(VECTORS_PATH, 'utf-8')) as Fixture;

describe('E2EE 跨语言互操作（Python → TypeScript）', () => {
  it('覆盖 ML-KEM-768 / 1024 两个算法', () => {
    expect(fixture.vectors.map((v) => v.kem_id).sort()).toEqual(['ml-kem-1024', 'ml-kem-768']);
  });

  it.each(fixture.vectors.map((vector) => [vector.kem_id, vector] as const))(
    'Python 加密 → TypeScript 解密（%s）',
    async (_kemId, vector) => {
      const plaintext = await decryptMessageText({
        envelope: vector.py_to_ts.envelope,
        selfId: fixture.recipient_id,
        secretKeys: { [vector.kem_id]: vector.py_to_ts.secret_key },
      });
      expect(plaintext).toBe(vector.py_to_ts.plaintext);
    },
  );
});
