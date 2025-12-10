// NIfTI metadata retrieval

import { db } from '../../../db'
import { CONTENT_TYPE_JSON } from '../constants'
import { getBaseUrl } from '../index'
import type { NiftiSeriesJson, NiftiSeriesRecord, NiftiStudyJson, NiftiStudyRecord } from '../types'
import { notFoundError } from '../utils/errors'
import { getDatatypeName } from '../utils/nifti-reader'

// Convert study record to JSON response
function studyToJson(study: NiftiStudyRecord, seriesCount: number, baseUrl: string): NiftiStudyJson {
    return {
        studyUID: study.study_uid,
        patientId: study.patient_id,
        patientName: study.patient_name,
        studyDate: study.study_date,
        studyDescription: study.study_description,
        accessionNumber: study.accession_number,
        seriesCount,
        retrieveURL: `${baseUrl}/studies/${study.study_uid}`
    }
}

// Convert series record to JSON response
function seriesToJson(series: NiftiSeriesRecord, baseUrl: string): NiftiSeriesJson {
    return {
        seriesUID: series.series_uid,
        studyUID: series.study_uid,
        modality: series.modality,
        seriesNumber: series.series_number,
        seriesDescription: series.series_description,
        dimensions: {
            x: series.dim_x,
            y: series.dim_y,
            z: series.dim_z,
            t: series.dim_t
        },
        voxelSize: {
            x: series.pix_dim_x,
            y: series.pix_dim_y,
            z: series.pix_dim_z
        },
        datatype: series.datatype,
        datatypeName: getDatatypeName(series.datatype),
        isCompressed: series.is_compressed === 1,
        originalFilename: series.original_filename,
        retrieveURL: `${baseUrl}/studies/${series.study_uid}/series/${series.series_uid}`
    }
}

// Get study metadata
export async function retrieveStudyMetadata(req: Request & { params: { studyUID: string } }): Promise<Response> {
    const { studyUID } = req.params
    const baseUrl = getBaseUrl(req)

    // Get study
    const study = db.query('SELECT * FROM nifti_studies WHERE study_uid = ?').get(studyUID) as NiftiStudyRecord | null

    if (!study) {
        return notFoundError('study', studyUID)
    }

    // Get series count
    const countResult = db.query('SELECT COUNT(*) as count FROM nifti_series WHERE study_uid = ?').get(studyUID) as { count: number }

    const result = studyToJson(study, countResult.count, baseUrl)

    return Response.json(result, {
        headers: { 'Content-Type': CONTENT_TYPE_JSON }
    })
}

// Get series metadata
export async function retrieveSeriesMetadata(req: Request & { params: { studyUID: string; seriesUID: string } }): Promise<Response> {
    const { studyUID, seriesUID } = req.params
    const baseUrl = getBaseUrl(req)

    // Get series
    const series = db.query('SELECT * FROM nifti_series WHERE study_uid = ? AND series_uid = ?').get(studyUID, seriesUID) as NiftiSeriesRecord | null

    if (!series) {
        return notFoundError('series', seriesUID)
    }

    const result = seriesToJson(series, baseUrl)

    return Response.json(result, {
        headers: { 'Content-Type': CONTENT_TYPE_JSON }
    })
}

// Export metadata handlers
export const metadataRoutes = {
    retrieveStudyMetadata,
    retrieveSeriesMetadata
}
