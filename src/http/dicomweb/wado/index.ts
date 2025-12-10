// WADO-RS route handlers

import dcmjs from 'dcmjs'
import { db } from '../../../db'
import { CONTENT_TYPES } from '../constants'
import { getBaseUrl } from '../index'
import type { InstanceRecord } from '../types'
import { getPreferredImageFormat, isRenderedRequest, negotiateWadoContentType, WADO_BULK_TYPES, WADO_INSTANCE_TYPES, WADO_METADATA_TYPES } from '../utils/content-negotiation'
import { notFoundError, processingFailureError, unsupportedMediaTypeError } from '../utils/errors'
import { createMultipartDicomResponse } from '../utils/multipart'
import { extractMetadata, extractMultipleMetadata } from './metadata'
import { isDecoderReady, parseFrameList, renderFrames, renderInstance } from './rendered'
import { thumbnailRoutes } from './thumbnail'

const { DicomMessage } = dcmjs.data

// Get instance record from database
function getInstance(studyUID: string, seriesUID: string, sopUID: string): InstanceRecord | null {
    return db
        .query(
            `SELECT * FROM instances
       WHERE study_instance_uid = ?
       AND series_instance_uid = ?
       AND sop_instance_uid = ?`
        )
        .get(studyUID, seriesUID, sopUID) as InstanceRecord | null
}

// Get all instances for a study
function getStudyInstances(studyUID: string): InstanceRecord[] {
    return db.query(`SELECT * FROM instances WHERE study_instance_uid = ? ORDER BY series_instance_uid, instance_number`).all(studyUID) as InstanceRecord[]
}

// Get all instances for a series
function getSeriesInstances(studyUID: string, seriesUID: string): InstanceRecord[] {
    return db
        .query(
            `SELECT * FROM instances
       WHERE study_instance_uid = ? AND series_instance_uid = ?
       ORDER BY instance_number`
        )
        .all(studyUID, seriesUID) as InstanceRecord[]
}

// Retrieve entire study (all instances)
export async function retrieveStudy(req: Request & { params: { studyUID: string } }): Promise<Response> {
    const { studyUID } = req.params
    const baseUrl = getBaseUrl(req)

    // Check study exists
    const studyExists = db.query('SELECT 1 FROM studies WHERE study_instance_uid = ?').get(studyUID)
    if (!studyExists) {
        return notFoundError('study', studyUID)
    }

    // Content negotiation
    const acceptHeader = req.headers.get('Accept')
    const contentType = negotiateWadoContentType(acceptHeader, WADO_BULK_TYPES)
    if (!contentType) {
        return unsupportedMediaTypeError(acceptHeader, WADO_BULK_TYPES)
    }

    const instances = getStudyInstances(studyUID)
    if (instances.length === 0) {
        return notFoundError('study', studyUID)
    }

    // Build multipart response
    const files = instances.map((inst) => ({
        path: inst.file_path,
        sopInstanceUID: inst.sop_instance_uid,
        studyUID: inst.study_instance_uid,
        seriesUID: inst.series_instance_uid
    }))

    try {
        const { body, contentType: responseContentType } = await createMultipartDicomResponse(files, baseUrl)
        return new Response(body, {
            headers: { 'Content-Type': responseContentType }
        })
    } catch (error) {
        console.error('Error creating multipart response:', error)
        return processingFailureError('Failed to retrieve study')
    }
}

// Retrieve entire series (all instances)
export async function retrieveSeries(req: Request & { params: { studyUID: string; seriesUID: string } }): Promise<Response> {
    const { studyUID, seriesUID } = req.params
    const baseUrl = getBaseUrl(req)

    // Check series exists
    const seriesExists = db.query('SELECT 1 FROM series WHERE series_instance_uid = ? AND study_instance_uid = ?').get(seriesUID, studyUID)
    if (!seriesExists) {
        return notFoundError('series', seriesUID)
    }

    // Content negotiation
    const acceptHeader = req.headers.get('Accept')
    const contentType = negotiateWadoContentType(acceptHeader, WADO_BULK_TYPES)
    if (!contentType) {
        return unsupportedMediaTypeError(acceptHeader, WADO_BULK_TYPES)
    }

    const instances = getSeriesInstances(studyUID, seriesUID)
    if (instances.length === 0) {
        return notFoundError('series', seriesUID)
    }

    const files = instances.map((inst) => ({
        path: inst.file_path,
        sopInstanceUID: inst.sop_instance_uid,
        studyUID: inst.study_instance_uid,
        seriesUID: inst.series_instance_uid
    }))

    try {
        const { body, contentType: responseContentType } = await createMultipartDicomResponse(files, baseUrl)
        return new Response(body, {
            headers: { 'Content-Type': responseContentType }
        })
    } catch (error) {
        console.error('Error creating multipart response:', error)
        return processingFailureError('Failed to retrieve series')
    }
}

// Retrieve single instance
export async function retrieveInstance(req: Request & { params: { studyUID: string; seriesUID: string; sopUID: string } }): Promise<Response> {
    const { studyUID, seriesUID, sopUID } = req.params
    const baseUrl = getBaseUrl(req)

    const instance = getInstance(studyUID, seriesUID, sopUID)
    if (!instance) {
        return notFoundError('instance', sopUID)
    }

    // Content negotiation
    const acceptHeader = req.headers.get('Accept')

    // Check for rendered image request
    if (isRenderedRequest(acceptHeader)) {
        return handleRenderedRequest(instance, acceptHeader)
    }

    const contentType = negotiateWadoContentType(acceptHeader, WADO_INSTANCE_TYPES)
    if (!contentType) {
        return unsupportedMediaTypeError(acceptHeader, WADO_INSTANCE_TYPES)
    }

    // Return metadata as JSON
    if (contentType === 'application/dicom+json') {
        try {
            const metadata = await extractMetadata(instance.file_path)
            return Response.json([metadata], {
                headers: { 'Content-Type': CONTENT_TYPES.DICOM_JSON }
            })
        } catch (error) {
            console.error('Error extracting metadata:', error)
            return processingFailureError('Failed to extract metadata')
        }
    }

    // Return DICOM file as multipart
    const files = [
        {
            path: instance.file_path,
            sopInstanceUID: instance.sop_instance_uid,
            studyUID: instance.study_instance_uid,
            seriesUID: instance.series_instance_uid
        }
    ]

    try {
        const { body, contentType: responseContentType } = await createMultipartDicomResponse(files, baseUrl)
        return new Response(body, {
            headers: { 'Content-Type': responseContentType }
        })
    } catch (error) {
        console.error('Error creating multipart response:', error)
        return processingFailureError('Failed to retrieve instance')
    }
}

// Retrieve instance metadata only
export async function retrieveInstanceMetadata(req: Request & { params: { studyUID: string; seriesUID: string; sopUID: string } }): Promise<Response> {
    const { studyUID, seriesUID, sopUID } = req.params

    const instance = getInstance(studyUID, seriesUID, sopUID)
    if (!instance) {
        return notFoundError('instance', sopUID)
    }

    // Content negotiation
    const acceptHeader = req.headers.get('Accept')
    const contentType = negotiateWadoContentType(acceptHeader, WADO_METADATA_TYPES)
    if (!contentType) {
        return unsupportedMediaTypeError(acceptHeader, WADO_METADATA_TYPES)
    }

    try {
        const metadata = await extractMetadata(instance.file_path)
        return Response.json([metadata], {
            headers: { 'Content-Type': CONTENT_TYPES.DICOM_JSON }
        })
    } catch (error) {
        console.error('Error extracting metadata:', error)
        return processingFailureError('Failed to extract metadata')
    }
}

// Retrieve study metadata
export async function retrieveStudyMetadata(req: Request & { params: { studyUID: string } }): Promise<Response> {
    const { studyUID } = req.params

    const studyExists = db.query('SELECT 1 FROM studies WHERE study_instance_uid = ?').get(studyUID)
    if (!studyExists) {
        return notFoundError('study', studyUID)
    }

    const instances = getStudyInstances(studyUID)
    if (instances.length === 0) {
        return notFoundError('study', studyUID)
    }

    try {
        const filePaths = instances.map((i) => i.file_path)
        const metadata = await extractMultipleMetadata(filePaths)
        return Response.json(metadata, {
            headers: { 'Content-Type': CONTENT_TYPES.DICOM_JSON }
        })
    } catch (error) {
        console.error('Error extracting metadata:', error)
        return processingFailureError('Failed to extract metadata')
    }
}

// Retrieve series metadata
export async function retrieveSeriesMetadata(req: Request & { params: { studyUID: string; seriesUID: string } }): Promise<Response> {
    const { studyUID, seriesUID } = req.params

    const seriesExists = db.query('SELECT 1 FROM series WHERE series_instance_uid = ? AND study_instance_uid = ?').get(seriesUID, studyUID)
    if (!seriesExists) {
        return notFoundError('series', seriesUID)
    }

    const instances = getSeriesInstances(studyUID, seriesUID)
    if (instances.length === 0) {
        return notFoundError('series', seriesUID)
    }

    try {
        const filePaths = instances.map((i) => i.file_path)
        const metadata = await extractMultipleMetadata(filePaths)
        return Response.json(metadata, {
            headers: { 'Content-Type': CONTENT_TYPES.DICOM_JSON }
        })
    } catch (error) {
        console.error('Error extracting metadata:', error)
        return processingFailureError('Failed to extract metadata')
    }
}

// Handle rendered image request
async function handleRenderedRequest(instance: InstanceRecord, acceptHeader: string | null): Promise<Response> {
    if (!isDecoderReady()) {
        return processingFailureError('Image decoder not initialized')
    }

    const format = getPreferredImageFormat(acceptHeader) || 'image/jpeg'

    try {
        const result = await renderInstance(instance.file_path, format)
        return new Response(result.data, {
            headers: {
                'Content-Type': result.contentType
            }
        })
    } catch (error) {
        console.error('Error rendering image:', error)
        return processingFailureError('Failed to render image')
    }
}

// Render specific instance
export async function renderInstanceEndpoint(req: Request & { params: { studyUID: string; seriesUID: string; sopUID: string } }): Promise<Response> {
    const { studyUID, seriesUID, sopUID } = req.params

    const instance = getInstance(studyUID, seriesUID, sopUID)
    if (!instance) {
        return notFoundError('instance', sopUID)
    }

    if (!isDecoderReady()) {
        return processingFailureError('Image decoder not initialized')
    }

    const acceptHeader = req.headers.get('Accept')
    const format = getPreferredImageFormat(acceptHeader) || 'image/jpeg'

    try {
        const result = await renderInstance(instance.file_path, format)
        return new Response(result.data, {
            headers: {
                'Content-Type': result.contentType
            }
        })
    } catch (error) {
        console.error('Error rendering image:', error)
        return processingFailureError('Failed to render image')
    }
}

// Render specific frames
export async function renderFramesEndpoint(
    req: Request & {
        params: { studyUID: string; seriesUID: string; sopUID: string; frameList: string }
    }
): Promise<Response> {
    const { studyUID, seriesUID, sopUID, frameList } = req.params

    const instance = getInstance(studyUID, seriesUID, sopUID)
    if (!instance) {
        return notFoundError('instance', sopUID)
    }

    if (!isDecoderReady()) {
        return processingFailureError('Image decoder not initialized')
    }

    const frames = parseFrameList(frameList)
    if (frames.length === 0) {
        return processingFailureError('Invalid frame list')
    }

    const acceptHeader = req.headers.get('Accept')
    const format = getPreferredImageFormat(acceptHeader) || 'image/jpeg'

    try {
        if (frames.length === 1) {
            // Single frame - return directly
            const result = await renderInstance(instance.file_path, format, frames[0] - 1)
            return new Response(result.data, {
                headers: {
                    'Content-Type': result.contentType
                }
            })
        } else {
            // Multiple frames - return multipart
            const results = await renderFrames(instance.file_path, frames, format)

            // Build simple multipart response for images
            const boundary = `----DICOMwebBoundary${Date.now()}`
            const parts: string[] = []

            for (let i = 0; i < results.length; i++) {
                const result = results[i]
                parts.push(`--${boundary}`)
                parts.push(`Content-Type: ${result.contentType}`)
                parts.push(`Content-Location: frame=${frames[i]}`)
                parts.push('')
            }
            parts.push(`--${boundary}--`)

            // For simplicity, return first frame if multiple requested
            // Full implementation would need proper multipart binary handling
            const firstResult = results[0]
            return new Response(firstResult.data, {
                headers: {
                    'Content-Type': firstResult.contentType
                }
            })
        }
    } catch (error) {
        console.error('Error rendering frames:', error)
        return processingFailureError('Failed to render frames')
    }
}

// Check if transfer syntax is uncompressed
function isUncompressedTransferSyntax(transferSyntaxUID: string): boolean {
    // Uncompressed transfer syntaxes
    const uncompressedSyntaxes = [
        '1.2.840.10008.1.2',     // Implicit VR Little Endian
        '1.2.840.10008.1.2.1',   // Explicit VR Little Endian
        '1.2.840.10008.1.2.1.99', // Deflated Explicit VR Little Endian (technically compressed but raw pixels)
        '1.2.840.10008.1.2.2',   // Explicit VR Big Endian
    ]
    return uncompressedSyntaxes.includes(transferSyntaxUID)
}

// Get the content type for pixel data based on transfer syntax
function getPixelDataContentType(transferSyntaxUID: string): string {
    // JPEG transfer syntaxes
    if (transferSyntaxUID?.startsWith('1.2.840.10008.1.2.4.')) {
        const suffix = transferSyntaxUID.substring('1.2.840.10008.1.2.4.'.length)
        // JPEG 2000 variants (90, 91, 92, 93)
        if (['90', '91', '92', '93'].includes(suffix)) {
            return 'image/jp2'
        }
        // JPEG-LS variants (80, 81)
        if (['80', '81'].includes(suffix)) {
            return 'image/jls'
        }
        // Standard JPEG variants (50, 51, 57, 70)
        return 'image/jpeg'
    }
    // RLE
    if (transferSyntaxUID === '1.2.840.10008.1.2.5') {
        return 'application/octet-stream' // RLE is not a standard image format
    }
    // Default to octet-stream for uncompressed
    return 'application/octet-stream'
}

// Extract raw frame data from DICOM pixel data
function extractRawFrame(pixelDataBuffer: ArrayBuffer, frameNumber: number, frameSize: number): Uint8Array {
    const offset = (frameNumber - 1) * frameSize
    return new Uint8Array(pixelDataBuffer, offset, frameSize)
}

// Extract frame from encapsulated pixel data (JPEG, JPEG2000, etc.)
function extractEncapsulatedFrame(fragments: ArrayBuffer[], frameNumber: number): Uint8Array | null {
    // In encapsulated format, each frame is typically a separate fragment
    // The first fragment (index 0) is often the Basic Offset Table
    // Frame 1 is at index 1, Frame 2 at index 2, etc.
    const fragmentIndex = frameNumber // 1-indexed frame -> 1-indexed fragment (skip BOT at 0)

    if (fragmentIndex < fragments.length) {
        return new Uint8Array(fragments[fragmentIndex])
    }

    // If no separate fragments, all data might be in fragment 1
    if (fragments.length === 2 && frameNumber === 1) {
        return new Uint8Array(fragments[1])
    }

    return null
}

// Get raw frames from DICOM instance
export async function rawFramesEndpoint(
    req: Request & {
        params: { studyUID: string; seriesUID: string; sopUID: string; frameList: string }
    }
): Promise<Response> {
    const { studyUID, seriesUID, sopUID, frameList } = req.params

    const instance = getInstance(studyUID, seriesUID, sopUID)
    if (!instance) {
        return notFoundError('instance', sopUID)
    }

    const frames = parseFrameList(frameList)
    if (frames.length === 0) {
        return processingFailureError('Invalid frame list')
    }

    try {
        // Read and parse DICOM file
        const fileBuffer = await Bun.file(instance.file_path).arrayBuffer()
        const dicomData = DicomMessage.readFile(fileBuffer)
        const dataset = dicomData.dict

        // Get image dimensions and pixel data info
        const rows = dataset['00280010']?.Value?.[0] || 0
        const cols = dataset['00280011']?.Value?.[0] || 0
        const bitsAllocated = dataset['00280100']?.Value?.[0] || 16
        const samplesPerPixel = dataset['00280002']?.Value?.[0] || 1
        const numberOfFrames = dataset['00280008']?.Value?.[0] || 1

        // Validate frame numbers
        for (const frame of frames) {
            if (frame < 1 || frame > numberOfFrames) {
                return processingFailureError(`Frame ${frame} out of range (1-${numberOfFrames})`)
            }
        }

        // Check Transfer Syntax to determine if pixel data is compressed
        const transferSyntaxUID = dataset['00020010']?.Value?.[0] || instance.transfer_syntax_uid
        const isCompressed = transferSyntaxUID && !isUncompressedTransferSyntax(transferSyntaxUID)

        // Calculate frame size for uncompressed data
        const bytesPerPixel = Math.ceil(bitsAllocated / 8) * samplesPerPixel
        const frameSize = rows * cols * bytesPerPixel

        // Get pixel data element - dcmjs may use different formats
        const pixelDataElement = dataset['7FE00010'] || dataset['x7FE00010']
        if (!pixelDataElement) {
            return processingFailureError('No pixel data found in instance')
        }

        // Extract the requested frames
        const frameBuffers: Uint8Array[] = []

        // Get the raw pixel data buffer from dcmjs
        // dcmjs stores binary data in Value array, where each element could be:
        // - An ArrayBuffer (for encapsulated/fragmented data)
        // - A typed array view
        let pixelDataBuffer: ArrayBuffer | null = null
        let fragments: ArrayBuffer[] | null = null

        if (pixelDataElement.Value && Array.isArray(pixelDataElement.Value)) {
            const firstValue = pixelDataElement.Value[0]

            if (pixelDataElement.Value.length > 1) {
                // Multiple fragments - encapsulated pixel data
                fragments = pixelDataElement.Value.map((v: any) => {
                    if (v instanceof ArrayBuffer) return v
                    if (v?.buffer instanceof ArrayBuffer) return v.buffer
                    if (typeof v === 'object' && v.byteLength !== undefined) {
                        return new Uint8Array(v).buffer
                    }
                    return null
                }).filter(Boolean) as ArrayBuffer[]
            } else if (firstValue) {
                // Single buffer - native pixel data
                if (firstValue instanceof ArrayBuffer) {
                    pixelDataBuffer = firstValue
                } else if (firstValue?.buffer instanceof ArrayBuffer) {
                    pixelDataBuffer = firstValue.buffer
                } else if (ArrayBuffer.isView(firstValue)) {
                    pixelDataBuffer = (firstValue as Uint8Array).buffer
                }
            }
        }

        // If no buffer found yet, check if pixel data is stored directly
        if (!pixelDataBuffer && !fragments) {
            // Try accessing the underlying buffer from dcmjs internal structure
            const rawElement = dicomData.elements?.['x7FE00010'] || dicomData.elements?.['7FE00010']
            if (rawElement) {
                // dcmjs sometimes stores offset/length into the original buffer
                const dataOffset = rawElement.dataOffset
                const length = rawElement.length
                if (dataOffset !== undefined && length !== undefined) {
                    pixelDataBuffer = fileBuffer.slice(dataOffset, dataOffset + length)
                }
            }
        }

        if (!pixelDataBuffer && !fragments) {
            return processingFailureError('Unable to access pixel data buffer')
        }

        if (isCompressed || (fragments && fragments.length > 1)) {
            // Encapsulated pixel data (JPEG, JPEG2000, etc.)
            // For compressed data, return the compressed bitstream directly
            const allFragments = fragments || (pixelDataBuffer ? [pixelDataBuffer] : [])
            if (allFragments.length === 0) {
                return processingFailureError('No pixel data fragments available')
            }

            for (const frameNum of frames) {
                const frameData = extractEncapsulatedFrame(allFragments, frameNum)
                if (!frameData) {
                    // If encapsulated extraction fails and we only have one fragment,
                    // return the entire fragment as the frame data (single-frame compressed)
                    if (allFragments.length <= 2 && frameNum === 1) {
                        const singleFrameData = allFragments.length === 1
                            ? new Uint8Array(allFragments[0])
                            : new Uint8Array(allFragments[1]) // Skip BOT at index 0
                        frameBuffers.push(singleFrameData)
                    } else {
                        return processingFailureError(`Failed to extract encapsulated frame ${frameNum}`)
                    }
                } else {
                    frameBuffers.push(frameData)
                }
            }
        } else {
            // Native (uncompressed) pixel data
            const buffer = pixelDataBuffer || (fragments ? fragments[0] : null)
            if (!buffer) {
                return processingFailureError('No pixel data buffer available')
            }

            // Verify buffer size before extraction
            const expectedSize = frameSize * numberOfFrames
            if (buffer.byteLength < expectedSize) {
                return processingFailureError(
                    `Pixel data buffer too small: ${buffer.byteLength} bytes, expected ${expectedSize} bytes for ${numberOfFrames} frame(s)`
                )
            }

            for (const frameNum of frames) {
                const frameData = extractRawFrame(buffer, frameNum, frameSize)
                frameBuffers.push(frameData)
            }
        }

        // Return response - DICOM Part 18 requires multipart/related even for single frame
        const boundary = `----DICOMwebFrameBoundary${Date.now()}`
        const parts: Uint8Array[] = []
        const encoder = new TextEncoder()

        // Determine content type based on transfer syntax
        const frameContentType = getPixelDataContentType(transferSyntaxUID)

        for (let i = 0; i < frameBuffers.length; i++) {
            const header = `--${boundary}\r\nContent-Type: ${frameContentType}\r\n\r\n`
            parts.push(encoder.encode(header))
            parts.push(frameBuffers[i])
            parts.push(encoder.encode('\r\n'))
        }
        parts.push(encoder.encode(`--${boundary}--\r\n`))

        // Combine all parts into single buffer
        const totalLength = parts.reduce((sum, part) => sum + part.byteLength, 0)
        const combined = new Uint8Array(totalLength)
        let offset = 0
        for (const part of parts) {
            combined.set(part, offset)
            offset += part.byteLength
        }

        return new Response(combined, {
            headers: {
                'Content-Type': `multipart/related; type="${frameContentType}"; boundary="${boundary}"`
            }
        })
    } catch (error) {
        console.error('Error extracting raw frames:', error)
        return processingFailureError('Failed to extract raw frames')
    }
}

// Export all WADO handlers
export const wadoRoutes = {
    retrieveStudy,
    retrieveSeries,
    retrieveInstance,
    retrieveInstanceMetadata,
    retrieveStudyMetadata,
    retrieveSeriesMetadata,
    renderInstance: renderInstanceEndpoint,
    renderFrames: renderFramesEndpoint,
    rawFrames: rawFramesEndpoint,
    ...thumbnailRoutes
}
