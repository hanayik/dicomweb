// QIDO-RS route handlers

import { db } from '../../../db'
import { CONTENT_TYPES } from '../constants'
import { getBaseUrl } from '../index'
import type { DicomJsonDataset, InstanceRecord, SeriesRecord, StudyRecord } from '../types'
import { negotiateQidoContentType } from '../utils/content-negotiation'
import { filterFields, instanceToJson, seriesToJson, studyToJson } from '../utils/dicom-json'
import { badRequestError, notFoundError, unsupportedMediaTypeError } from '../utils/errors'
import { buildInstanceQuery, buildSeriesQuery, buildStudyQuery, parseQidoParams } from './query-builder'

// Search studies
export async function searchStudies(req: Request): Promise<Response> {
    const url = new URL(req.url)
    const baseUrl = getBaseUrl(req)

    // Content negotiation
    const acceptHeader = req.headers.get('Accept')
    const contentType = negotiateQidoContentType(acceptHeader)
    if (!contentType) {
        return unsupportedMediaTypeError(acceptHeader, [CONTENT_TYPES.DICOM_JSON])
    }

    const params = parseQidoParams(url)
    const { sql, params: queryParams } = buildStudyQuery(params)

    try {
        const studies = db.query(sql).all(...queryParams) as StudyRecord[]

        const results: DicomJsonDataset[] = studies.map((study) => {
            const dataset = studyToJson(study, baseUrl)
            return filterFields(dataset, params.includefield, 'study')
        })

        return Response.json(results, {
            headers: { 'Content-Type': CONTENT_TYPES.DICOM_JSON }
        })
    } catch (error) {
        console.error('QIDO study search error:', error)
        return badRequestError('Failed to execute study search')
    }
}

// Search series within a study
export async function searchSeries(req: Request & { params: { studyUID: string } }): Promise<Response> {
    const { studyUID } = req.params
    const url = new URL(req.url)
    const baseUrl = getBaseUrl(req)

    // Content negotiation
    const acceptHeader = req.headers.get('Accept')
    const contentType = negotiateQidoContentType(acceptHeader)
    if (!contentType) {
        return unsupportedMediaTypeError(acceptHeader, [CONTENT_TYPES.DICOM_JSON])
    }

    // Verify study exists
    const studyExists = db.query('SELECT 1 FROM studies WHERE study_instance_uid = ?').get(studyUID)
    if (!studyExists) {
        return notFoundError('study', studyUID)
    }

    const params = parseQidoParams(url)
    const { sql, params: queryParams } = buildSeriesQuery(studyUID, params)

    try {
        const seriesList = db.query(sql).all(...queryParams) as SeriesRecord[]

        const results: DicomJsonDataset[] = seriesList.map((series) => {
            const dataset = seriesToJson(series, baseUrl)
            return filterFields(dataset, params.includefield, 'series')
        })

        return Response.json(results, {
            headers: { 'Content-Type': CONTENT_TYPES.DICOM_JSON }
        })
    } catch (error) {
        console.error('QIDO series search error:', error)
        return badRequestError('Failed to execute series search')
    }
}

// Search instances within a series
export async function searchInstances(req: Request & { params: { studyUID: string; seriesUID: string } }): Promise<Response> {
    const { studyUID, seriesUID } = req.params
    const url = new URL(req.url)
    const baseUrl = getBaseUrl(req)

    // Content negotiation
    const acceptHeader = req.headers.get('Accept')
    const contentType = negotiateQidoContentType(acceptHeader)
    if (!contentType) {
        return unsupportedMediaTypeError(acceptHeader, [CONTENT_TYPES.DICOM_JSON])
    }

    // Verify series exists
    const seriesExists = db.query('SELECT 1 FROM series WHERE series_instance_uid = ? AND study_instance_uid = ?').get(seriesUID, studyUID)
    if (!seriesExists) {
        return notFoundError('series', seriesUID)
    }

    const params = parseQidoParams(url)
    const { sql, params: queryParams } = buildInstanceQuery(studyUID, seriesUID, params)

    try {
        const instances = db.query(sql).all(...queryParams) as InstanceRecord[]

        const results: DicomJsonDataset[] = instances.map((instance) => {
            const dataset = instanceToJson(instance, baseUrl)
            return filterFields(dataset, params.includefield, 'instance')
        })

        return Response.json(results, {
            headers: { 'Content-Type': CONTENT_TYPES.DICOM_JSON }
        })
    } catch (error) {
        console.error('QIDO instance search error:', error)
        return badRequestError('Failed to execute instance search')
    }
}

// Export all QIDO handlers
export const qidoRoutes = {
    searchStudies,
    searchSeries,
    searchInstances
}
