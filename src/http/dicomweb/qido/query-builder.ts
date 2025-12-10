// QIDO-RS SQL query builder

import { DEFAULT_LIMIT, MAX_LIMIT, QIDO_INSTANCE_FIELDS, QIDO_SERIES_FIELDS, QIDO_STUDY_FIELDS } from '../constants'
import type { QidoQueryParams } from '../types'

export interface QueryResult {
    sql: string
    params: (string | number)[]
}

// Convert DICOM wildcard (*) to SQL LIKE pattern (%)
export function convertWildcard(value: string): string {
    // Escape existing SQL wildcards and convert DICOM wildcards
    return value.replace(/%/g, '\\%').replace(/_/g, '\\_').replace(/\*/g, '%')
}

// Check if value has wildcard
function hasWildcard(value: string): boolean {
    return value.includes('*')
}

// Build WHERE clause conditions
function buildConditions(filters: Record<string, string | undefined>, fieldMapping: Record<string, string>): { conditions: string[]; params: (string | number)[] } {
    const conditions: string[] = []
    const params: (string | number)[] = []

    for (const [param, value] of Object.entries(filters)) {
        if (value === undefined || value === '') continue

        const column = fieldMapping[param]
        if (!column) continue

        if (hasWildcard(value)) {
            conditions.push(`${column} LIKE ? ESCAPE '\\'`)
            params.push(convertWildcard(value))
        } else {
            conditions.push(`${column} = ?`)
            params.push(value)
        }
    }

    return { conditions, params }
}

// Parse and validate pagination params
function parsePagination(queryParams: QidoQueryParams): {
    limit: number
    offset: number
} {
    let limit = queryParams.limit ?? DEFAULT_LIMIT
    let offset = queryParams.offset ?? 0

    // Clamp values
    limit = Math.min(Math.max(1, limit), MAX_LIMIT)
    offset = Math.max(0, offset)

    return { limit, offset }
}

// Build study search query
export function buildStudyQuery(params: QidoQueryParams): QueryResult {
    const filters = {
        PatientID: params.PatientID,
        PatientName: params.PatientName,
        StudyDate: params.StudyDate,
        StudyDescription: params.StudyDescription,
        AccessionNumber: params.AccessionNumber,
        StudyInstanceUID: undefined // Can be added if needed
    }

    const { conditions, params: queryParams } = buildConditions(filters, QIDO_STUDY_FIELDS)

    // Handle Modality (ModalitiesInStudy) - requires join with series
    if (params.Modality) {
        const modality = params.Modality
        if (hasWildcard(modality)) {
            conditions.push(`EXISTS (SELECT 1 FROM series se WHERE se.study_instance_uid = s.study_instance_uid AND se.modality LIKE ? ESCAPE '\\')`)
            queryParams.push(convertWildcard(modality))
        } else {
            conditions.push(`EXISTS (SELECT 1 FROM series se WHERE se.study_instance_uid = s.study_instance_uid AND se.modality = ?)`)
            queryParams.push(modality)
        }
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''

    const { limit, offset } = parsePagination(params)

    const sql = `
    SELECT s.*,
      (SELECT COUNT(*) FROM series WHERE study_instance_uid = s.study_instance_uid) as series_count,
      (SELECT COUNT(*) FROM instances WHERE study_instance_uid = s.study_instance_uid) as instance_count,
      (SELECT GROUP_CONCAT(DISTINCT modality) FROM series WHERE study_instance_uid = s.study_instance_uid AND modality IS NOT NULL) as modalities_in_study
    FROM studies s
    ${whereClause}
    ORDER BY s.study_date DESC, s.created_at DESC
    LIMIT ? OFFSET ?
  `

    queryParams.push(limit, offset)

    return { sql, params: queryParams }
}

// Build series search query
export function buildSeriesQuery(studyUID: string, params: QidoQueryParams): QueryResult {
    const queryParams: (string | number)[] = [studyUID]

    const filters = {
        Modality: params.Modality,
        SeriesNumber: params.SeriesNumber,
        SeriesDescription: params.SeriesDescription
    }

    const { conditions, params: filterParams } = buildConditions(filters, QIDO_SERIES_FIELDS)

    queryParams.push(...filterParams)

    const filterClause = conditions.length > 0 ? `AND ${conditions.join(' AND ')}` : ''

    const { limit, offset } = parsePagination(params)

    const sql = `
    SELECT se.*,
      (SELECT COUNT(*) FROM instances WHERE series_instance_uid = se.series_instance_uid) as instance_count
    FROM series se
    WHERE se.study_instance_uid = ?
    ${filterClause}
    ORDER BY se.series_number ASC, se.created_at ASC
    LIMIT ? OFFSET ?
  `

    queryParams.push(limit, offset)

    return { sql, params: queryParams }
}

// Build instance search query
export function buildInstanceQuery(studyUID: string, seriesUID: string, params: QidoQueryParams): QueryResult {
    const queryParams: (string | number)[] = [studyUID, seriesUID]

    const filters = {
        SOPClassUID: params.SOPClassUID
    }

    const { conditions, params: filterParams } = buildConditions(filters, QIDO_INSTANCE_FIELDS)

    queryParams.push(...filterParams)

    const filterClause = conditions.length > 0 ? `AND ${conditions.join(' AND ')}` : ''

    const { limit, offset } = parsePagination(params)

    const sql = `
    SELECT *
    FROM instances
    WHERE study_instance_uid = ? AND series_instance_uid = ?
    ${filterClause}
    ORDER BY instance_number ASC, created_at ASC
    LIMIT ? OFFSET ?
  `

    queryParams.push(limit, offset)

    return { sql, params: queryParams }
}

// Parse includefield parameter from URL
// Handles both repeated params (?includefield=A&includefield=B) and comma-separated (?includefield=A,B)
export function parseIncludeFields(url: URL): string[] | undefined {
    const fields = url.searchParams.getAll('includefield')
    if (fields.length === 0) {
        return undefined
    }
    // Split comma-separated values and flatten
    return fields.flatMap((f) => f.split(',').map((s) => s.trim())).filter((s) => s.length > 0)
}

// Parse QIDO query parameters from URL
export function parseQidoParams(url: URL): QidoQueryParams {
    return {
        PatientID: url.searchParams.get('PatientID') || undefined,
        PatientName: url.searchParams.get('PatientName') || undefined,
        StudyDate: url.searchParams.get('StudyDate') || undefined,
        StudyDescription: url.searchParams.get('StudyDescription') || undefined,
        AccessionNumber: url.searchParams.get('AccessionNumber') || undefined,
        Modality: url.searchParams.get('Modality') || undefined,
        SeriesDescription: url.searchParams.get('SeriesDescription') || undefined,
        SeriesNumber: url.searchParams.get('SeriesNumber') || undefined,
        SOPClassUID: url.searchParams.get('SOPClassUID') || undefined,
        limit: url.searchParams.has('limit') ? parseInt(url.searchParams.get('limit')!, 10) : undefined,
        offset: url.searchParams.has('offset') ? parseInt(url.searchParams.get('offset')!, 10) : undefined,
        includefield: parseIncludeFields(url),
        fuzzymatching: url.searchParams.get('fuzzymatching')?.toLowerCase() === 'true'
    }
}
