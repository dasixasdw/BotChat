/** Emscripten 单文件 WASM 模块的运行时接口（由 emcc EXPORTED_RUNTIME_METHODS 提供）。 */
export interface PolarLacWasmRuntime {
  cwrap(
    name: string,
    returnType: 'number' | null,
    argTypes: string[],
  ): (...args: number[]) => number;
  readonly HEAPU8: Uint8Array;
  _malloc(size: number): number;
  _free(ptr: number): void;
}

declare const createPolarLacModule: (
  options?: Record<string, unknown>,
) => Promise<PolarLacWasmRuntime>;

export default createPolarLacModule;
