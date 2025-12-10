// NIfTI thumbnail endpoints

import { db } from '../../../db'
import { DEFAULT_JPEG_QUALITY, DEFAULT_THUMBNAIL_SIZE } from '../constants'
import type { NiftiSeriesRecord, Viewport } from '../types'
import { invalidSliceError, notFoundError, processingError } from '../utils/errors'
import { generateThumbnail, getBestPlane, getSliceCount, readNiftiHeader, type SlicePlane } from '../utils/nifti-reader'

// Parse viewport query parameter (e.g., "100,100" -> { width: 100, height: 100 })
function parseViewport(viewportParam: string | null): Viewport | null {
    if (!viewportParam) return null

    const parts = viewportParam.split(',').map((s) => parseInt(s.trim(), 10))
    if (parts.length !== 2 || isNaN(parts[0]) || isNaN(parts[1])) {
        return null
    }

    return { width: parts[0], height: parts[1] }
}

// Parse plane query parameter
function parsePlane(planeParam: string | null): SlicePlane | undefined {
    if (!planeParam) return undefined
    const lower = planeParam.toLowerCase()
    if (lower === 'axial' || lower === 'coronal' || lower === 'sagittal') {
        return lower
    }
    return undefined
}

// Get preferred image format from Accept header
function getPreferredImageFormat(acceptHeader: string | null): 'image/jpeg' | 'image/png' {
    if (!acceptHeader) return 'image/jpeg'
    if (acceptHeader.includes('image/png')) return 'image/png'
    return 'image/jpeg'
}

// Get middle series for a study
function getMiddleSeries(studyUID: string): NiftiSeriesRecord | null {
    const countResult = db.query('SELECT COUNT(*) as count FROM nifti_series WHERE study_uid = ?').get(studyUID) as { count: number } | null

    if (!countResult || countResult.count === 0) return null

    const offset = Math.floor(countResult.count / 2)

    return db
        .query(
            `SELECT * FROM nifti_series
       WHERE study_uid = ?
       ORDER BY series_number
       LIMIT 1 OFFSET ?`
        )
        .get(studyUID, offset) as NiftiSeriesRecord | null
}

// Get specific series
function getSeries(studyUID: string, seriesUID: string): NiftiSeriesRecord | null {
    return db
        .query(
            `SELECT * FROM nifti_series
       WHERE study_uid = ? AND series_uid = ?`
        )
        .get(studyUID, seriesUID) as NiftiSeriesRecord | null
}

// Study thumbnail endpoint
export async function studyThumbnail(req: Request & { params: { studyUID: string } }): Promise<Response> {
    const { studyUID } = req.params
    const url = new URL(req.url)
    const viewportParam = url.searchParams.get('viewport')
    const planeParam = url.searchParams.get('plane')
    const sliceParam = url.searchParams.get('slice')

    // Check study exists
    const studyExists = db.query('SELECT 1 FROM nifti_studies WHERE study_uid = ?').get(studyUID)
    if (!studyExists) {
        return notFoundError('study', studyUID)
    }

    // Get representative series (middle series by series_number)
    const series = getMiddleSeries(studyUID)
    if (!series) {
        return notFoundError('study', studyUID)
    }

    const acceptHeader = req.headers.get('Accept')
    const format = getPreferredImageFormat(acceptHeader)
    const viewport = parseViewport(viewportParam) || {
        width: DEFAULT_THUMBNAIL_SIZE,
        height: DEFAULT_THUMBNAIL_SIZE
    }
    const plane = parsePlane(planeParam)
    const sliceIndex = sliceParam ? parseInt(sliceParam, 10) : undefined

    // Validate slice index if provided
    if (sliceIndex !== undefined) {
        try {
            const header = await readNiftiHeader(series.file_path)
            const selectedPlane = plane || getBestPlane(header)
            const maxSlice = getSliceCount(header, selectedPlane)
            if (sliceIndex < 0 || sliceIndex >= maxSlice) {
                return invalidSliceError(selectedPlane, sliceIndex, maxSlice)
            }
        } catch (error) {
            console.error('Error reading NIfTI header:', error)
            return processingError('Failed to read NIfTI file')
        }
    }

    try {
        const imageBuffer = await generateThumbnail(series.file_path, viewport, format, DEFAULT_JPEG_QUALITY, plane, sliceIndex)

        return new Response(imageBuffer, {
            headers: { 'Content-Type': format }
        })
    } catch (error) {
        console.error('Error rendering study thumbnail:', error)
        return processingError('Failed to render thumbnail')
    }
}

// Series thumbnail endpoint
export async function seriesThumbnail(req: Request & { params: { studyUID: string; seriesUID: string } }): Promise<Response> {
    const { studyUID, seriesUID } = req.params
    const url = new URL(req.url)
    const viewportParam = url.searchParams.get('viewport')
    const planeParam = url.searchParams.get('plane')
    const sliceParam = url.searchParams.get('slice')

    // Get series
    const series = getSeries(studyUID, seriesUID)
    if (!series) {
        return notFoundError('series', seriesUID)
    }

    const acceptHeader = req.headers.get('Accept')
    const format = getPreferredImageFormat(acceptHeader)
    const viewport = parseViewport(viewportParam) || {
        width: DEFAULT_THUMBNAIL_SIZE,
        height: DEFAULT_THUMBNAIL_SIZE
    }
    const plane = parsePlane(planeParam)
    const sliceIndex = sliceParam ? parseInt(sliceParam, 10) : undefined

    // Validate slice index if provided
    if (sliceIndex !== undefined) {
        try {
            const header = await readNiftiHeader(series.file_path)
            const selectedPlane = plane || getBestPlane(header)
            const maxSlice = getSliceCount(header, selectedPlane)
            if (sliceIndex < 0 || sliceIndex >= maxSlice) {
                return invalidSliceError(selectedPlane, sliceIndex, maxSlice)
            }
        } catch (error) {
            console.error('Error reading NIfTI header:', error)
            return processingError('Failed to read NIfTI file')
        }
    }

    try {
        const imageBuffer = await generateThumbnail(series.file_path, viewport, format, DEFAULT_JPEG_QUALITY, plane, sliceIndex)

        return new Response(imageBuffer, {
            headers: { 'Content-Type': format }
        })
    } catch (error) {
        console.error('Error rendering series thumbnail:', error)
        return processingError('Failed to render thumbnail')
    }
}

// Export all thumbnail handlers
export const thumbnailRoutes = {
    studyThumbnail,
    seriesThumbnail
}
