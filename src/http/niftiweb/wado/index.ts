// NIfTI WADO route handlers

import { db } from '../../../db'
import { CONTENT_TYPE_JSON, CONTENT_TYPE_NIFTI } from '../constants'
import type { NiftiSeriesRecord } from '../types'
import { notFoundError, processingError } from '../utils/errors'
import { metadataRoutes } from './metadata'
import { renderedRoutes } from './rendered'
import { thumbnailRoutes } from './thumbnail'

// Retrieve study (returns all series files as multipart or list of URLs)
export async function retrieveStudy(req: Request & { params: { studyUID: string } }): Promise<Response> {
    const { studyUID } = req.params

    // Check study exists
    const studyExists = db.query('SELECT 1 FROM nifti_studies WHERE study_uid = ?').get(studyUID)
    if (!studyExists) {
        return notFoundError('study', studyUID)
    }

    // Get all series in study
    const seriesList = db.query('SELECT * FROM nifti_series WHERE study_uid = ? ORDER BY series_number').all(studyUID) as NiftiSeriesRecord[]

    if (seriesList.length === 0) {
        return notFoundError('study', studyUID)
    }

    // For now, return a JSON list of series info with download URLs
    // A full implementation could return multipart/related with all files
    const url = new URL(req.url)
    const baseUrl = `${url.protocol}//${url.host}/niftiweb`

    const result = seriesList.map((series) => ({
        seriesUID: series.series_uid,
        downloadURL: `${baseUrl}/studies/${studyUID}/series/${series.series_uid}`,
        filename: series.original_filename || `${series.series_uid}.nii${series.is_compressed ? '.gz' : ''}`
    }))

    return Response.json(result, {
        headers: { 'Content-Type': CONTENT_TYPE_JSON }
    })
}

// Retrieve series (returns the NIfTI file)
export async function retrieveSeries(req: Request & { params: { studyUID: string; seriesUID: string } }): Promise<Response> {
    const { studyUID, seriesUID } = req.params

    // Get series
    const series = db.query('SELECT * FROM nifti_series WHERE study_uid = ? AND series_uid = ?').get(studyUID, seriesUID) as NiftiSeriesRecord | null

    if (!series) {
        return notFoundError('series', seriesUID)
    }

    try {
        const file = Bun.file(series.file_path)
        const exists = await file.exists()

        if (!exists) {
            console.error('NIfTI file not found on disk:', series.file_path)
            return processingError('File not found on disk')
        }

        const buffer = await file.arrayBuffer()
        const filename = series.original_filename || `${series.series_uid}.nii${series.is_compressed ? '.gz' : ''}`

        return new Response(buffer, {
            headers: {
                'Content-Type': CONTENT_TYPE_NIFTI,
                'Content-Disposition': `attachment; filename="${filename}"`,
                'Content-Length': String(buffer.byteLength)
            }
        })
    } catch (error) {
        console.error('Error retrieving NIfTI file:', error)
        return processingError('Failed to retrieve file')
    }
}

// Export all WADO handlers
export const wadoRoutes = {
    // Retrieve
    retrieveStudy,
    retrieveSeries,

    // Metadata
    ...metadataRoutes,

    // Thumbnails
    ...thumbnailRoutes,

    // Rendered
    ...renderedRoutes
}
