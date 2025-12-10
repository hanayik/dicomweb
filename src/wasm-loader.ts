// Embed the dcmjs-imaging WebAssembly module at compile time
// This allows the compiled Bun executable to work without requiring fs access
//
// In dev mode (bun run dev): Use native fs to load wasm from node_modules
// In compiled mode (single executable): Use embedded wasm via data URL

// Import wasm file path - Bun will embed the file and return a path
import wasmPath from '../node_modules/dcmjs-imaging/build/dcmjs-native-codecs.wasm' with { type: 'file' }

// Detect if running as a compiled Bun executable
// In compiled mode, the main script path will be inside $bunfs (Bun's virtual filesystem)
const isCompiledExecutable = import.meta.path.includes('$bunfs') || import.meta.path.includes('/$bunfs/')

// Variable to hold the loaded wasm buffer (only used in compiled mode)
let wasmBuffer: Buffer | null = null

// Load the embedded wasm file (for compiled mode)
async function loadWasmBuffer(): Promise<Buffer> {
    if (wasmBuffer) return wasmBuffer

    // Use Bun.file which works with embedded files in compiled executables
    const file = Bun.file(wasmPath)
    const arrayBuffer = await file.arrayBuffer()
    wasmBuffer = Buffer.from(arrayBuffer)
    return wasmBuffer
}

// Store embedded wasm path for direct access
export const embeddedWasmPath = wasmPath

// Only set up shims and load wasm buffer in compiled mode
if (isCompiledExecutable) {
    // Eagerly load the wasm buffer
    await loadWasmBuffer()

    // Shim globalThis.require to handle Node modules that dcmjs-imaging tries to use
    // In compiled Bun executables, require() doesn't work for built-in modules
    const originalRequire = (globalThis as any).require
    ;(globalThis as any).require = (moduleName: string) => {
        if (moduleName === 'fs') {
            // Return a mock fs that serves the embedded wasm bytes
            return {
                readFileSync: (path: string) => {
                    if (path.includes('dcmjs-native-codecs.wasm') || path.startsWith('data:')) {
                        // For sync operations, we need the buffer to be loaded
                        if (!wasmBuffer) {
                            throw new Error('WASM not yet loaded - use async initialization')
                        }
                        return wasmBuffer
                    }
                    throw new Error(`fs.readFileSync not available for: ${path}`)
                },
                existsSync: (path: string) => {
                    return path.includes('dcmjs-native-codecs.wasm')
                },
                promises: {
                    readFile: async (path: string) => {
                        if (path.includes('dcmjs-native-codecs.wasm') || path.startsWith('data:')) {
                            return await loadWasmBuffer()
                        }
                        throw new Error(`fs.promises.readFile not available for: ${path}`)
                    }
                }
            }
        }
        if (moduleName === 'path') {
            // Return a minimal path implementation
            return {
                resolve: (...parts: string[]) => parts.join('/'),
                join: (...parts: string[]) => parts.join('/'),
                dirname: (p: string) => p.split('/').slice(0, -1).join('/'),
                basename: (p: string) => p.split('/').pop() || ''
            }
        }
        if (originalRequire) {
            return originalRequire(moduleName)
        }
        throw new Error(`Cannot require module: ${moduleName}`)
    }
}

// Export the appropriate wasm path/URL based on mode
// - Compiled mode: data URL with embedded wasm bytes
// - Dev mode: undefined (let dcmjs-imaging use its default path resolution)
export const wasmDataUrl: string | undefined = isCompiledExecutable ? `data:application/wasm;base64,${wasmBuffer!.toString('base64')}` : undefined
