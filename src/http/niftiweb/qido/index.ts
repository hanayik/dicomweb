// NIfTI QIDO route handlers

import { db } from '../../../db'
import { CONTENT_TYPE_JSON } from '../constants'
import { getBaseUrl } from '../index'
import type { NiftiSeriesJson, NiftiSeriesRecord, NiftiStudyJson, NiftiStudyRecord } from '../types'
import { notFoundError, processingError } from '../utils/errors'
import { getDatatypeName } from '../utils/nifti-reader'
import { buildSeriesQuery, buildStudyQuery, parseNiftiQidoParams } from './query-builder'

// Convert study record to JSON response
function studyToJson(study: NiftiStudyRecord & { series_count: number }, baseUrl: string): NiftiStudyJson {
    return {
        studyUID: study.study_uid,
        patientId: study.patient_id,
        patientName: study.patient_name,
        studyDate: study.study_date,
        studyDescription: study.study_description,
        accessionNumber: study.accession_number,
        seriesCount: study.series_count,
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

// Search studies
export async function searchStudies(req: Request): Promise<Response> {
    const url = new URL(req.url)
    const baseUrl = getBaseUrl(req)

    const params = parseNiftiQidoParams(url)
    const { sql, params: queryParams } = buildStudyQuery(params)

    try {
        const studies = db.query(sql).all(...queryParams) as (NiftiStudyRecord & { series_count: number })[]

        const results: NiftiStudyJson[] = studies.map((study) => studyToJson(study, baseUrl))

        return Response.json(results, {
            headers: { 'Content-Type': CONTENT_TYPE_JSON }
        })
    } catch (error) {
        console.error('NIfTI QIDO study search error:', error)
        return processingError('Failed to execute study search')
    }
}

// Search series within a study
export async function searchSeries(req: Request & { params: { studyUID: string } }): Promise<Response> {
    const { studyUID } = req.params
    const url = new URL(req.url)
    const baseUrl = getBaseUrl(req)

    // Verify study exists
    const studyExists = db.query('SELECT 1 FROM nifti_studies WHERE study_uid = ?').get(studyUID)
    if (!studyExists) {
        return notFoundError('study', studyUID)
    }

    const params = parseNiftiQidoParams(url)
    const { sql, params: queryParams } = buildSeriesQuery(studyUID, params)

    try {
        const seriesList = db.query(sql).all(...queryParams) as NiftiSeriesRecord[]

        const results: NiftiSeriesJson[] = seriesList.map((series) => seriesToJson(series, baseUrl))

        return Response.json(results, {
            headers: { 'Content-Type': CONTENT_TYPE_JSON }
        })
    } catch (error) {
        console.error('NIfTI QIDO series search error:', error)
        return processingError('Failed to execute series search')
    }
}

// Export all QIDO handlers
export const qidoRoutes = {
    searchStudies,
    searchSeries
}
