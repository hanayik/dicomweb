// NIfTI file reading and slice rendering utilities

import * as nifti from 'nifti-reader-js'
import sharp from 'sharp'
import { gunzipSync } from 'zlib'

export interface NiftiHeader {
    dims: number[]
    pixDims: number[]
    datatypeCode: number
}

export interface NiftiImage {
    header: NiftiHeader
    data: ArrayBuffer
}

export type SlicePlane = 'axial' | 'coronal' | 'sagittal'

// Read NIfTI file (handles .nii and .nii.gz)
export async function readNifti(filePath: string): Promise<NiftiImage> {
    let fileData = Buffer.from(await Bun.file(filePath).arrayBuffer())

    // Check if the file is gzipped
    if (filePath.endsWith('.gz')) {
        fileData = Buffer.from(gunzipSync(fileData))
    }

    // Parse NIFTI
    const arrayBuffer = fileData.buffer.slice(fileData.byteOffset, fileData.byteOffset + fileData.byteLength)

    if (!nifti.isCompressed(arrayBuffer) && !nifti.isNIFTI(arrayBuffer)) {
        throw new Error('Not a valid NIFTI file')
    }

    const header = nifti.readHeader(arrayBuffer)
    if (!header) {
        throw new Error('Failed to read NIFTI header')
    }

    const imageData = nifti.readImage(header, arrayBuffer)
    if (!imageData) {
        throw new Error('Failed to read NIFTI image data')
    }

    return {
        header: {
            dims: header.dims,
            pixDims: header.pixDims,
            datatypeCode: header.datatypeCode
        },
        data: imageData
    }
}

// Read only the header from a NIfTI file (faster for metadata queries)
export async function readNiftiHeader(filePath: string): Promise<NiftiHeader> {
    let fileData = Buffer.from(await Bun.file(filePath).arrayBuffer())

    if (filePath.endsWith('.gz')) {
        fileData = Buffer.from(gunzipSync(fileData))
    }

    const arrayBuffer = fileData.buffer.slice(fileData.byteOffset, fileData.byteOffset + fileData.byteLength)

    if (!nifti.isCompressed(arrayBuffer) && !nifti.isNIFTI(arrayBuffer)) {
        throw new Error('Not a valid NIFTI file')
    }

    const header = nifti.readHeader(arrayBuffer)
    if (!header) {
        throw new Error('Failed to read NIFTI header')
    }

    return {
        dims: header.dims,
        pixDims: header.pixDims,
        datatypeCode: header.datatypeCode
    }
}

// Determine best plane for thumbnail based on pixDims (highest resolution plane)
export function getBestPlane(header: NiftiHeader): SlicePlane {
    const [, dimX, dimY, dimZ] = header.dims
    const [, pixX, pixY, pixZ] = header.pixDims

    // Calculate physical size of each plane
    const axialSize = (dimX || 0) * (pixX || 1) * (dimY || 0) * (pixY || 1) // XY plane (Z slices)
    const coronalSize = (dimX || 0) * (pixX || 1) * (dimZ || 0) * (pixZ || 1) // XZ plane (Y slices)
    const sagittalSize = (dimY || 0) * (pixY || 1) * (dimZ || 0) * (pixZ || 1) // YZ plane (X slices)

    if (axialSize >= coronalSize && axialSize >= sagittalSize) {
        return 'axial'
    } else if (coronalSize >= sagittalSize) {
        return 'coronal'
    }
    return 'sagittal'
}

// Get the number of slices for a given plane
export function getSliceCount(header: NiftiHeader, plane: SlicePlane): number {
    const dims = header.dims
    switch (plane) {
        case 'axial':
            return dims[3] || 0
        case 'coronal':
            return dims[2] || 0
        case 'sagittal':
            return dims[1] || 0
    }
}

// Get dimensions for a slice in a given plane
export function getSliceDimensions(header: NiftiHeader, plane: SlicePlane): { width: number; height: number } {
    const [, nx, ny, nz] = header.dims
    switch (plane) {
        case 'axial':
            return { width: nx || 0, height: ny || 0 }
        case 'coronal':
            return { width: nx || 0, height: nz || 0 }
        case 'sagittal':
            return { width: ny || 0, height: nz || 0 }
    }
}

function normalizeToUint8(data: Float32Array | Float64Array | Int16Array | Uint8Array, min: number, max: number): Uint8Array {
    const normalized = new Uint8Array(data.length)
    const range = max - min || 1

    for (let i = 0; i < data.length; i++) {
        normalized[i] = Math.round((((data[i] ?? 0) - min) / range) * 255)
    }

    return normalized
}

// Extract and render a slice to an image buffer
export async function renderSlice(
    niftiImage: NiftiImage,
    plane: SlicePlane,
    sliceIndex: number,
    format: 'image/jpeg' | 'image/png' = 'image/jpeg',
    quality: number = 90
): Promise<Buffer> {
    const { header, data: imageData } = niftiImage
    const dims = header.dims
    const nx = dims[1] || 0
    const ny = dims[2] || 0
    const nz = dims[3] || 0

    // Validate slice number
    const maxSlice = getSliceCount(header, plane)
    if (sliceIndex < 0 || sliceIndex >= maxSlice) {
        throw new Error(`Slice ${sliceIndex} out of range. Valid range: 0-${maxSlice - 1}`)
    }

    // Create typed array based on data type
    let typedArray: Float32Array | Float64Array | Int16Array | Uint8Array

    switch (header.datatypeCode) {
        case nifti.NIFTI1.TYPE_UINT8:
            typedArray = new Uint8Array(imageData)
            break
        case nifti.NIFTI1.TYPE_INT16:
            typedArray = new Int16Array(imageData)
            break
        case nifti.NIFTI1.TYPE_FLOAT32:
            typedArray = new Float32Array(imageData)
            break
        case nifti.NIFTI1.TYPE_FLOAT64:
            typedArray = new Float64Array(imageData)
            break
        case nifti.NIFTI1.TYPE_RGB24:
            typedArray = new Uint8Array(imageData)
            break
        default:
            throw new Error(`Unsupported data type: ${header.datatypeCode}`)
    }

    const isRGB = header.datatypeCode === nifti.NIFTI1.TYPE_RGB24
    const pixelStride = isRGB ? 3 : 1

    let width: number, height: number
    const sliceData: number[] = []
    const rgbData: number[] = []

    switch (plane) {
        case 'sagittal': // X (YZ plane)
            width = ny
            height = nz
            for (let k = 0; k < nz; k++) {
                for (let j = 0; j < ny; j++) {
                    const index = (sliceIndex + j * nx + k * nx * ny) * pixelStride
                    if (isRGB) {
                        rgbData.push(typedArray[index] || 0)
                        rgbData.push(typedArray[index + 1] || 0)
                        rgbData.push(typedArray[index + 2] || 0)
                    } else {
                        sliceData.push(typedArray[index] || 0)
                    }
                }
            }
            break
        case 'coronal': // Y (XZ plane)
            width = nx
            height = nz
            for (let k = 0; k < nz; k++) {
                for (let i = 0; i < nx; i++) {
                    const index = (i + sliceIndex * nx + k * nx * ny) * pixelStride
                    if (isRGB) {
                        rgbData.push(typedArray[index] || 0)
                        rgbData.push(typedArray[index + 1] || 0)
                        rgbData.push(typedArray[index + 2] || 0)
                    } else {
                        sliceData.push(typedArray[index] || 0)
                    }
                }
            }
            break
        case 'axial': // Z (XY plane)
            width = nx
            height = ny
            for (let j = 0; j < ny; j++) {
                for (let i = 0; i < nx; i++) {
                    const index = (i + j * nx + sliceIndex * nx * ny) * pixelStride
                    if (isRGB) {
                        rgbData.push(typedArray[index] || 0)
                        rgbData.push(typedArray[index + 1] || 0)
                        rgbData.push(typedArray[index + 2] || 0)
                    } else {
                        sliceData.push(typedArray[index] || 0)
                    }
                }
            }
            break
    }

    // Create RGBA buffer for sharp
    const rgba = new Uint8Array(width * height * 4)

    if (isRGB) {
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const srcIdx = (y * width + x) * 3
                const dstIdx = ((height - 1 - y) * width + x) * 4
                rgba[dstIdx] = rgbData[srcIdx] || 0
                rgba[dstIdx + 1] = rgbData[srcIdx + 1] || 0
                rgba[dstIdx + 2] = rgbData[srcIdx + 2] || 0
                rgba[dstIdx + 3] = 255
            }
        }
    } else {
        const min = Math.min(...sliceData)
        const max = Math.max(...sliceData)
        const normalizedData = normalizeToUint8(new Float32Array(sliceData), min, max)

        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const srcIdx = y * width + x
                const dstIdx = ((height - 1 - y) * width + x) * 4
                const value = normalizedData[srcIdx] || 0
                rgba[dstIdx] = value
                rgba[dstIdx + 1] = value
                rgba[dstIdx + 2] = value
                rgba[dstIdx + 3] = 255
            }
        }
    }

    // Use sharp to create image
    let sharpInstance = sharp(Buffer.from(rgba), {
        raw: { width, height, channels: 4 }
    })

    if (format === 'image/jpeg') {
        return sharpInstance.jpeg({ quality }).toBuffer()
    }
    return sharpInstance.png().toBuffer()
}

// Generate thumbnail with viewport scaling
export async function generateThumbnail(
    filePath: string,
    viewport?: { width: number; height: number },
    format: 'image/jpeg' | 'image/png' = 'image/jpeg',
    quality: number = 90,
    plane?: SlicePlane,
    sliceIndex?: number
): Promise<Buffer> {
    const niftiImage = await readNifti(filePath)
    const selectedPlane = plane || getBestPlane(niftiImage.header)

    // Get middle slice if not specified
    const sliceCount = getSliceCount(niftiImage.header, selectedPlane)
    const selectedSlice = sliceIndex !== undefined ? sliceIndex : Math.floor(sliceCount / 2)

    // Render the slice
    let imageBuffer = await renderSlice(niftiImage, selectedPlane, selectedSlice, format, quality)

    // Resize if viewport specified
    if (viewport) {
        imageBuffer = await sharp(imageBuffer)
            .resize(viewport.width, viewport.height, {
                fit: 'inside',
                withoutEnlargement: true
            })
            .toBuffer()
    }

    return imageBuffer
}

// Map NIfTI datatype code to human-readable name
export function getDatatypeName(datatypeCode: number): string {
    const datatypeNames: Record<number, string> = {
        [nifti.NIFTI1.TYPE_UINT8]: 'UINT8',
        [nifti.NIFTI1.TYPE_INT16]: 'INT16',
        [nifti.NIFTI1.TYPE_INT32]: 'INT32',
        [nifti.NIFTI1.TYPE_FLOAT32]: 'FLOAT32',
        [nifti.NIFTI1.TYPE_FLOAT64]: 'FLOAT64',
        [nifti.NIFTI1.TYPE_RGB24]: 'RGB24',
        [nifti.NIFTI1.TYPE_INT8]: 'INT8',
        [nifti.NIFTI1.TYPE_UINT16]: 'UINT16',
        [nifti.NIFTI1.TYPE_UINT32]: 'UINT32'
    }
    return datatypeNames[datatypeCode] || `UNKNOWN(${datatypeCode})`
}
