// NIfTI rendered slice endpoints

import { db } from '../../../db'
import { DEFAULT_JPEG_QUALITY } from '../constants'
import type { NiftiSeriesRecord } from '../types'
import { invalidSliceError, notFoundError, processingError } from '../utils/errors'
import { getBestPlane, getSliceCount, readNifti, renderSlice, type SlicePlane } from '../utils/nifti-reader'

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

// Get specific series
function getSeries(studyUID: string, seriesUID: string): NiftiSeriesRecord | null {
    return db
        .query(
            `SELECT * FROM nifti_series
       WHERE study_uid = ? AND series_uid = ?`
        )
        .get(studyUID, seriesUID) as NiftiSeriesRecord | null
}

// Rendered slice endpoint
export async function renderSeriesSlice(req: Request & { params: { studyUID: string; seriesUID: string } }): Promise<Response> {
    const { studyUID, seriesUID } = req.params
    const url = new URL(req.url)
    const planeParam = url.searchParams.get('plane')
    const sliceParam = url.searchParams.get('slice')

    // Get series
    const series = getSeries(studyUID, seriesUID)
    if (!series) {
        return notFoundError('series', seriesUID)
    }

    const acceptHeader = req.headers.get('Accept')
    const format = getPreferredImageFormat(acceptHeader)

    try {
        const niftiImage = await readNifti(series.file_path)
        const plane = parsePlane(planeParam) || getBestPlane(niftiImage.header)
        const maxSlice = getSliceCount(niftiImage.header, plane)

        // Default to middle slice if not specified
        let sliceIndex = sliceParam ? parseInt(sliceParam, 10) : Math.floor(maxSlice / 2)

        // Validate slice index
        if (sliceIndex < 0 || sliceIndex >= maxSlice) {
            return invalidSliceError(plane, sliceIndex, maxSlice)
        }

        const imageBuffer = await renderSlice(niftiImage, plane, sliceIndex, format, DEFAULT_JPEG_QUALITY)

        return new Response(imageBuffer, {
            headers: {
                'Content-Type': format,
                'X-Slice-Plane': plane,
                'X-Slice-Index': String(sliceIndex),
                'X-Slice-Max': String(maxSlice)
            }
        })
    } catch (error) {
        console.error('Error rendering slice:', error)
        return processingError('Failed to render slice')
    }
}

// Export rendered handlers
export const renderedRoutes = {
    renderSeriesSlice
}
