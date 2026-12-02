/**
 * PolarLAC KEM 的 WASM 后端加载器。
 *
 * WASM 由 PQCP PolarLAC 源码 + 最小 openHiTLS shim 编译（Emscripten，单文件 ES module），
 * 产物在 `packages/crypto/wasm/polarlac_kem.js`（SHA256 见同目录 README）。
 * 只在用户选择 PolarLAC 时动态加载，避免影响 ML-KEM 默认体积。
 */

import type { PolarLacWasmRuntime } from '../../wasm/polarlac_kem.js';
import { registerPolarLacProvider, type KemProvider } from '../kem';

interface PolarLacSpec {
  algorithm: number;
  label: 'POLARLAC-LIGHT' | 'POLARLAC-128' | 'POLARLAC-256';
}

const POLARLAC_SPECS: PolarLacSpec[] = [
  { algorithm: 6003, label: 'POLARLAC-LIGHT' },
  { algorithm: 6004, label: 'POLARLAC-128' },
  { algorithm: 6005, label: 'POLARLAC-256' },
];

let runtimePromise: Promise<PolarLacWasmRuntime> | null = null;

async function getRuntime(): Promise<PolarLacWasmRuntime> {
  if (runtimePromise === null) {
    runtimePromise = (async () => {
      const imported = await import('../../wasm/polarlac_kem.js');
      return imported.default({});
    })();
  }
  return runtimePromise;
}

function readU32(runtime: PolarLacWasmRuntime, ptr: number): number {
  return new DataView(runtime.HEAPU8.buffer, runtime.HEAPU8.byteOffset + ptr, 4).getUint32(
    0,
    true,
  );
}

function readBytes(runtime: PolarLacWasmRuntime, ptr: number, len: number): Uint8Array {
  return new Uint8Array(runtime.HEAPU8.slice(ptr, ptr + len));
}

function writeBytes(runtime: PolarLacWasmRuntime, ptr: number, bytes: Uint8Array): void {
  runtime.HEAPU8.set(bytes, ptr);
}

interface RuntimeApi {
  runtime: PolarLacWasmRuntime;
  lengths(algorithm: number): { pkLen: number; skLen: number; ctLen: number };
  keygen(algorithm: number, pkLen: number, skLen: number): {
    publicKey: Uint8Array;
    secretKey: Uint8Array;
  };
  encaps(algorithm: number, publicKey: Uint8Array, ctLen: number): {
    cipherText: Uint8Array;
    sharedSecret: Uint8Array;
  };
  decaps(algorithm: number, cipherText: Uint8Array, secretKey: Uint8Array): Uint8Array;
}

async function loadRuntimeApi(): Promise<RuntimeApi> {
  const runtime = await getRuntime();
  const plLengths = runtime.cwrap('pl_lengths', 'number', [
    'number',
    'number',
    'number',
    'number',
  ]);
  const plKeygen = runtime.cwrap('pl_keygen', 'number', [
    'number',
    'number',
    'number',
    'number',
    'number',
    'number',
    'number',
  ]);
  const plEncaps = runtime.cwrap('pl_encaps', 'number', [
    'number',
    'number',
    'number',
    'number',
    'number',
    'number',
    'number',
    'number',
    'number',
  ]);
  const plDecaps = runtime.cwrap('pl_decaps', 'number', [
    'number',
    'number',
    'number',
    'number',
    'number',
    'number',
    'number',
    'number',
  ]);

  function lengths(algorithm: number): { pkLen: number; skLen: number; ctLen: number } {
    const lenPtr = runtime._malloc(12);
    try {
      if (plLengths(algorithm, lenPtr, lenPtr + 4, lenPtr + 8) !== 0) {
        throw new Error('PolarLAC WASM: 获取参数集长度失败');
      }
      return {
        pkLen: readU32(runtime, lenPtr),
        skLen: readU32(runtime, lenPtr + 4),
        ctLen: readU32(runtime, lenPtr + 8),
      };
    } finally {
      runtime._free(lenPtr);
    }
  }

  return {
    runtime,
    lengths,
    keygen(algorithm, pkLen, skLen) {
      const pkPtr = runtime._malloc(pkLen);
      const skPtr = runtime._malloc(skLen);
      const pkLenPtr = runtime._malloc(4);
      const skLenPtr = runtime._malloc(4);
      try {
        if (plKeygen(algorithm, pkPtr, pkLen, pkLenPtr, skPtr, skLen, skLenPtr) !== 0) {
          throw new Error('PolarLAC WASM: keygen 失败');
        }
        return {
          publicKey: readBytes(runtime, pkPtr, readU32(runtime, pkLenPtr) || pkLen),
          secretKey: readBytes(runtime, skPtr, readU32(runtime, skLenPtr) || skLen),
        };
      } finally {
        runtime._free(pkPtr);
        runtime._free(skPtr);
        runtime._free(pkLenPtr);
        runtime._free(skLenPtr);
      }
    },
    encaps(algorithm, publicKey, ctLen) {
      const pkPtr = runtime._malloc(publicKey.length);
      const ctPtr = runtime._malloc(ctLen);
      const ssPtr = runtime._malloc(32);
      const ctLenPtr = runtime._malloc(4);
      const ssLenPtr = runtime._malloc(4);
      try {
        writeBytes(runtime, pkPtr, publicKey);
        runtime.HEAPU8.fill(0, ssLenPtr, ssLenPtr + 4);
        writeBytes(runtime, ssLenPtr, new Uint8Array([32, 0, 0, 0]));
        if (
          plEncaps(algorithm, pkPtr, publicKey.length, ctPtr, ctLen, ctLenPtr, ssPtr, 32, ssLenPtr) !==
          0
        ) {
          throw new Error('PolarLAC WASM: encaps 失败');
        }
        return {
          cipherText: readBytes(runtime, ctPtr, readU32(runtime, ctLenPtr) || ctLen),
          sharedSecret: readBytes(runtime, ssPtr, readU32(runtime, ssLenPtr) || 32),
        };
      } finally {
        runtime._free(pkPtr);
        runtime._free(ctPtr);
        runtime._free(ssPtr);
        runtime._free(ctLenPtr);
        runtime._free(ssLenPtr);
      }
    },
    decaps(algorithm, cipherText, secretKey) {
      const skPtr = runtime._malloc(secretKey.length);
      const ctPtr = runtime._malloc(cipherText.length);
      const ssPtr = runtime._malloc(32);
      const ssLenPtr = runtime._malloc(4);
      try {
        writeBytes(runtime, skPtr, secretKey);
        writeBytes(runtime, ctPtr, cipherText);
        writeBytes(runtime, ssLenPtr, new Uint8Array([32, 0, 0, 0]));
        if (plDecaps(algorithm, skPtr, secretKey.length, ctPtr, cipherText.length, ssPtr, 32, ssLenPtr) !== 0) {
          throw new Error('PolarLAC WASM: decaps 失败');
        }
        return readBytes(runtime, ssPtr, readU32(runtime, ssLenPtr) || 32);
      } finally {
        runtime._free(skPtr);
        runtime._free(ctPtr);
        runtime._free(ssPtr);
        runtime._free(ssLenPtr);
      }
    },
  };
}

/** 注册并返回全部 PolarLAC 参数集（LIGHT/128/256）。 */
export async function loadPolarLacProviders(): Promise<KemProvider[]> {
  const api = await loadRuntimeApi();
  return POLARLAC_SPECS.map((spec) => {
    const lengths = api.lengths(spec.algorithm);
    return registerPolarLacProvider({
      label: spec.label,
      generate: () => {
        const pair = api.keygen(spec.algorithm, lengths.pkLen, lengths.skLen);
        return pair;
      },
      encapsulate: (publicKey: Uint8Array) => api.encaps(spec.algorithm, publicKey, lengths.ctLen),
      decapsulate: (cipherText: Uint8Array, secretKey: Uint8Array) =>
        api.decaps(spec.algorithm, cipherText, secretKey),
    });
  });
}

/** 按 label 注册单个 PolarLAC 参数集（默认 256）。 */
export async function loadPolarLacProvider(
  label: 'POLARLAC-LIGHT' | 'POLARLAC-128' | 'POLARLAC-256' = 'POLARLAC-256',
): Promise<KemProvider> {
  const providers = await loadPolarLacProviders();
  const found = providers.find((provider) => provider.label === label);
  if (found === undefined) throw new Error(`未知 PolarLAC 参数集：${label}`);
  return found;
}
