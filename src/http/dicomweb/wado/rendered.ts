// WADO-RS rendered image output using dcmjs-imaging

import { DicomImage, NativePixelDecoder } from 'dcmjs-imaging'
import sharp from 'sharp'
import { wasmDataUrl } from '../../../wasm-loader'
import { DEFAULT_JPEG_QUALITY } from '../constants'

let decoderInitialized = false

// Initialize the native pixel decoder (call once at startup)
export async function initializeDecoder(): Promise<void> {
    if (decoderInitialized) return

    try {
        // In compiled mode, wasmDataUrl contains the embedded wasm as a data URL
        // In dev mode, wasmDataUrl is undefined and we let dcmjs-imaging use default path resolution
        const options = wasmDataUrl ? { webAssemblyModulePathOrUrl: wasmDataUrl } : undefined
        await NativePixelDecoder.initializeAsync(options)
        decoderInitialized = true
        console.log('DICOM image decoder initialized')
    } catch (error) {
        console.error('Failed to initialize DICOM image decoder:', error)
        throw error
    }
}

// Check if decoder is ready
export function isDecoderReady(): boolean {
    return decoderInitialized
}

export interface RenderResult {
    data: Buffer
    contentType: 'image/jpeg' | 'image/png'
    width: number
    height: number
}

// Render a DICOM instance to an image
export async function renderInstance(filePath: string, format: 'image/jpeg' | 'image/png', frame?: number, quality?: number): Promise<RenderResult> {
    // Read the DICOM file
    const fileBuffer = await Bun.file(filePath).arrayBuffer()

    // Create DicomImage and render
    const dicomImage = new DicomImage(fileBuffer)

    const renderOptions: { frame?: number; renderOverlays?: boolean } = {
        renderOverlays: false
    }
    if (frame !== undefined && frame >= 0) {
        renderOptions.frame = frame
    }

    const renderResult = dicomImage.render(renderOptions)
    const { pixels, width, height } = renderResult

    // Convert RGBA pixels to image format using sharp
    const imageBuffer = await convertToImage(pixels, width, height, format, quality ?? DEFAULT_JPEG_QUALITY)

    return {
        data: imageBuffer,
        contentType: format,
        width,
        height
    }
}

// Render specific frames from a multi-frame DICOM instance
export async function renderFrames(filePath: string, frameNumbers: number[], format: 'image/jpeg' | 'image/png', quality?: number): Promise<RenderResult[]> {
    const fileBuffer = await Bun.file(filePath).arrayBuffer()
    const dicomImage = new DicomImage(fileBuffer)

    const results: RenderResult[] = []

    for (const frame of frameNumbers) {
        const renderResult = dicomImage.render({ frame: frame - 1, renderOverlays: false }) // Frames are 1-indexed in DICOM
        const { pixels, width, height } = renderResult

        const imageBuffer = await convertToImage(pixels, width, height, format, quality ?? DEFAULT_JPEG_QUALITY)

        results.push({
            data: imageBuffer,
            contentType: format,
            width,
            height
        })
    }

    return results
}

// Convert RGBA pixel data to JPEG or PNG
async function convertToImage(pixels: Uint8Array, width: number, height: number, format: 'image/jpeg' | 'image/png', quality: number): Promise<Buffer> {
    const sharpInstance = sharp(Buffer.from(pixels), {
        raw: {
            width,
            height,
            channels: 4 // RGBA
        }
    })

    if (format === 'image/jpeg') {
        return sharpInstance.jpeg({ quality }).toBuffer()
    } else {
        return sharpInstance.png().toBuffer()
    }
}

// Parse frame list from URL (e.g., "1,2,3" or "1-5")
export function parseFrameList(frameListStr: string): number[] {
    const frames: number[] = []

    for (const part of frameListStr.split(',')) {
        if (part.includes('-')) {
            // Range: "1-5"
            const [start, end] = part.split('-').map((s) => parseInt(s.trim(), 10))
            if (!isNaN(start) && !isNaN(end) && start <= end) {
                for (let i = start; i <= end; i++) {
                    frames.push(i)
                }
            }
        } else {
            // Single frame
            const frame = parseInt(part.trim(), 10)
            if (!isNaN(frame) && frame > 0) {
                frames.push(frame)
            }
        }
    }

    return frames
}
