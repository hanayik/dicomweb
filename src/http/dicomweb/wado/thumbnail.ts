// WADO-RS thumbnail endpoints

import { DicomImage } from 'dcmjs-imaging'
import sharp from 'sharp'
import { db } from '../../../db'
import { DEFAULT_JPEG_QUALITY } from '../constants'
import type { InstanceRecord, SeriesRecord } from '../types'
import { getPreferredImageFormat } from '../utils/content-negotiation'
import { notFoundError, processingFailureError } from '../utils/errors'
import { isDecoderReady, parseFrameList, type RenderResult } from './rendered'

// Default viewport size if not specified
const DEFAULT_THUMBNAIL_SIZE = 256

// Parse viewport query parameter (e.g., "100,100" -> { width: 100, height: 100 })
function parseViewport(viewportParam: string | null): { width: number; height: number } | null {
    if (!viewportParam) return null

    const parts = viewportParam.split(',').map((s) => parseInt(s.trim(), 10))
    if (parts.length !== 2 || isNaN(parts[0]) || isNaN(parts[1])) {
        return null
    }

    return { width: parts[0], height: parts[1] }
}

// Get middle series for a study (by series_number)
function getMiddleSeries(studyUID: string): SeriesRecord | null {
    // Get count first
    const countResult = db.query('SELECT COUNT(*) as count FROM series WHERE study_instance_uid = ?').get(studyUID) as { count: number } | null

    if (!countResult || countResult.count === 0) return null

    const offset = Math.floor(countResult.count / 2)

    return db
        .query(
            `SELECT * FROM series
       WHERE study_instance_uid = ?
       ORDER BY series_number
       LIMIT 1 OFFSET ?`
        )
        .get(studyUID, offset) as SeriesRecord | null
}

// Get middle instance for a series (by instance_number)
function getMiddleInstance(studyUID: string, seriesUID: string): InstanceRecord | null {
    // Get count first
    const countResult = db
        .query(
            `SELECT COUNT(*) as count FROM instances
       WHERE study_instance_uid = ? AND series_instance_uid = ?`
        )
        .get(studyUID, seriesUID) as { count: number } | null

    if (!countResult || countResult.count === 0) return null

    const offset = Math.floor(countResult.count / 2)

    return db
        .query(
            `SELECT * FROM instances
       WHERE study_instance_uid = ? AND series_instance_uid = ?
       ORDER BY instance_number
       LIMIT 1 OFFSET ?`
        )
        .get(studyUID, seriesUID, offset) as InstanceRecord | null
}

// Get representative instance for a study (middle instance of middle series)
function getRepresentativeInstanceForStudy(studyUID: string): InstanceRecord | null {
    const middleSeries = getMiddleSeries(studyUID)
    if (!middleSeries) return null

    return getMiddleInstance(studyUID, middleSeries.series_instance_uid)
}

// Get specific instance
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

// Render a thumbnail from a DICOM file with optional viewport scaling
async function renderThumbnail(
    filePath: string,
    format: 'image/jpeg' | 'image/png',
    viewport: { width: number; height: number } | null,
    frame: number = 0,
    quality: number = DEFAULT_JPEG_QUALITY
): Promise<RenderResult> {
    // Read the DICOM file
    const fileBuffer = await Bun.file(filePath).arrayBuffer()

    // Create DicomImage and render (without overlays for clean thumbnails)
    const dicomImage = new DicomImage(fileBuffer)
    const renderResult = dicomImage.render({ frame, renderOverlays: false })
    const { pixels, width, height } = renderResult

    // Convert to image with optional viewport scaling
    let sharpInstance = sharp(Buffer.from(pixels), {
        raw: {
            width,
            height,
            channels: 4 // RGBA
        }
    })

    // Apply viewport scaling if specified
    const targetViewport = viewport || { width: DEFAULT_THUMBNAIL_SIZE, height: DEFAULT_THUMBNAIL_SIZE }
    sharpInstance = sharpInstance.resize(targetViewport.width, targetViewport.height, {
        fit: 'inside',
        withoutEnlargement: true
    })

    let imageBuffer: Buffer
    if (format === 'image/jpeg') {
        imageBuffer = await sharpInstance.jpeg({ quality }).toBuffer()
    } else {
        imageBuffer = await sharpInstance.png().toBuffer()
    }

    return {
        data: imageBuffer,
        contentType: format,
        width: targetViewport.width,
        height: targetViewport.height
    }
}

// Study thumbnail endpoint
export async function studyThumbnail(req: Request & { params: { studyUID: string } }): Promise<Response> {
    const { studyUID } = req.params
    const url = new URL(req.url)
    const viewportParam = url.searchParams.get('viewport')

    // Check study exists
    const studyExists = db.query('SELECT 1 FROM studies WHERE study_instance_uid = ?').get(studyUID)
    if (!studyExists) {
        return notFoundError('study', studyUID)
    }

    // Get representative instance (middle instance of middle series)
    const instance = getRepresentativeInstanceForStudy(studyUID)
    if (!instance) {
        return notFoundError('study instances', studyUID)
    }

    if (!isDecoderReady()) {
        return processingFailureError('Image decoder not initialized')
    }

    const acceptHeader = req.headers.get('Accept')
    const format = getPreferredImageFormat(acceptHeader) || 'image/jpeg'
    const viewport = parseViewport(viewportParam)

    try {
        const result = await renderThumbnail(instance.file_path, format, viewport)
        return new Response(result.data, {
            headers: { 'Content-Type': result.contentType }
        })
    } catch (error) {
        console.error('Error rendering study thumbnail:', error)
        return processingFailureError('Failed to render thumbnail')
    }
}

// Series thumbnail endpoint
export async function seriesThumbnail(req: Request & { params: { studyUID: string; seriesUID: string } }): Promise<Response> {
    const { studyUID, seriesUID } = req.params
    const url = new URL(req.url)
    const viewportParam = url.searchParams.get('viewport')

    // Check series exists
    const seriesExists = db.query('SELECT 1 FROM series WHERE series_instance_uid = ? AND study_instance_uid = ?').get(seriesUID, studyUID)
    if (!seriesExists) {
        return notFoundError('series', seriesUID)
    }

    // Get middle instance of the series
    const instance = getMiddleInstance(studyUID, seriesUID)
    if (!instance) {
        return notFoundError('series instances', seriesUID)
    }

    if (!isDecoderReady()) {
        return processingFailureError('Image decoder not initialized')
    }

    const acceptHeader = req.headers.get('Accept')
    const format = getPreferredImageFormat(acceptHeader) || 'image/jpeg'
    const viewport = parseViewport(viewportParam)

    try {
        const result = await renderThumbnail(instance.file_path, format, viewport)
        return new Response(result.data, {
            headers: { 'Content-Type': result.contentType }
        })
    } catch (error) {
        console.error('Error rendering series thumbnail:', error)
        return processingFailureError('Failed to render thumbnail')
    }
}

// Instance thumbnail endpoint
export async function instanceThumbnail(req: Request & { params: { studyUID: string; seriesUID: string; sopUID: string } }): Promise<Response> {
    const { studyUID, seriesUID, sopUID } = req.params
    const url = new URL(req.url)
    const viewportParam = url.searchParams.get('viewport')

    const instance = getInstance(studyUID, seriesUID, sopUID)
    if (!instance) {
        return notFoundError('instance', sopUID)
    }

    if (!isDecoderReady()) {
        return processingFailureError('Image decoder not initialized')
    }

    const acceptHeader = req.headers.get('Accept')
    const format = getPreferredImageFormat(acceptHeader) || 'image/jpeg'
    const viewport = parseViewport(viewportParam)

    try {
        const result = await renderThumbnail(instance.file_path, format, viewport)
        return new Response(result.data, {
            headers: { 'Content-Type': result.contentType }
        })
    } catch (error) {
        console.error('Error rendering instance thumbnail:', error)
        return processingFailureError('Failed to render thumbnail')
    }
}

// Frame thumbnail endpoint
export async function frameThumbnail(
    req: Request & {
        params: { studyUID: string; seriesUID: string; sopUID: string; frameList: string }
    }
): Promise<Response> {
    const { studyUID, seriesUID, sopUID, frameList } = req.params
    const url = new URL(req.url)
    const viewportParam = url.searchParams.get('viewport')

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
    const viewport = parseViewport(viewportParam)

    try {
        // For thumbnail, just render the first requested frame
        const frame = frames[0] - 1 // Convert to 0-indexed
        const result = await renderThumbnail(instance.file_path, format, viewport, frame)
        return new Response(result.data, {
            headers: { 'Content-Type': result.contentType }
        })
    } catch (error) {
        console.error('Error rendering frame thumbnail:', error)
        return processingFailureError('Failed to render thumbnail')
    }
}

// Export all thumbnail handlers
export const thumbnailRoutes = {
    studyThumbnail,
    seriesThumbnail,
    instanceThumbnail,
    frameThumbnail
}
