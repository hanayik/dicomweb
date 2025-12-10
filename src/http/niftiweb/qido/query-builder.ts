// NIfTI QIDO SQL query builder

import { DEFAULT_LIMIT, MAX_LIMIT } from '../constants'

export interface NiftiQueryParams {
    PatientID?: string
    PatientName?: string
    StudyDate?: string
    StudyDescription?: string
    AccessionNumber?: string
    Modality?: string
    SeriesDescription?: string
    SeriesNumber?: string
    limit?: number
    offset?: number
}

export interface QueryResult {
    sql: string
    params: (string | number)[]
}

// Field mappings for NIfTI tables
const NIFTI_STUDY_FIELDS: Record<string, string> = {
    PatientID: 'patient_id',
    PatientName: 'patient_name',
    StudyDate: 'study_date',
    StudyDescription: 'study_description',
    AccessionNumber: 'accession_number'
}

const NIFTI_SERIES_FIELDS: Record<string, string> = {
    Modality: 'modality',
    SeriesNumber: 'series_number',
    SeriesDescription: 'series_description'
}

// Convert wildcard (*) to SQL LIKE pattern (%)
function convertWildcard(value: string): string {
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
function parsePagination(queryParams: NiftiQueryParams): {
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
export function buildStudyQuery(params: NiftiQueryParams): QueryResult {
    const filters = {
        PatientID: params.PatientID,
        PatientName: params.PatientName,
        StudyDate: params.StudyDate,
        StudyDescription: params.StudyDescription,
        AccessionNumber: params.AccessionNumber
    }

    const { conditions, params: queryParams } = buildConditions(filters, NIFTI_STUDY_FIELDS)

    // Handle Modality - requires join with series
    if (params.Modality) {
        const modality = params.Modality
        if (hasWildcard(modality)) {
            conditions.push(`EXISTS (SELECT 1 FROM nifti_series se WHERE se.study_uid = s.study_uid AND se.modality LIKE ? ESCAPE '\\')`)
            queryParams.push(convertWildcard(modality))
        } else {
            conditions.push(`EXISTS (SELECT 1 FROM nifti_series se WHERE se.study_uid = s.study_uid AND se.modality = ?)`)
            queryParams.push(modality)
        }
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''

    const { limit, offset } = parsePagination(params)

    const sql = `
    SELECT s.*,
      (SELECT COUNT(*) FROM nifti_series WHERE study_uid = s.study_uid) as series_count
    FROM nifti_studies s
    ${whereClause}
    ORDER BY s.study_date DESC, s.created_at DESC
    LIMIT ? OFFSET ?
  `

    queryParams.push(limit, offset)

    return { sql, params: queryParams }
}

// Build series search query
export function buildSeriesQuery(studyUID: string, params: NiftiQueryParams): QueryResult {
    const queryParams: (string | number)[] = [studyUID]

    const filters = {
        Modality: params.Modality,
        SeriesNumber: params.SeriesNumber,
        SeriesDescription: params.SeriesDescription
    }

    const { conditions, params: filterParams } = buildConditions(filters, NIFTI_SERIES_FIELDS)

    queryParams.push(...filterParams)

    const filterClause = conditions.length > 0 ? `AND ${conditions.join(' AND ')}` : ''

    const { limit, offset } = parsePagination(params)

    const sql = `
    SELECT *
    FROM nifti_series
    WHERE study_uid = ?
    ${filterClause}
    ORDER BY series_number ASC, created_at ASC
    LIMIT ? OFFSET ?
  `

    queryParams.push(limit, offset)

    return { sql, params: queryParams }
}

// Parse QIDO query parameters from URL
export function parseNiftiQidoParams(url: URL): NiftiQueryParams {
    return {
        PatientID: url.searchParams.get('PatientID') || undefined,
        PatientName: url.searchParams.get('PatientName') || undefined,
        StudyDate: url.searchParams.get('StudyDate') || undefined,
        StudyDescription: url.searchParams.get('StudyDescription') || undefined,
        AccessionNumber: url.searchParams.get('AccessionNumber') || undefined,
        Modality: url.searchParams.get('Modality') || undefined,
        SeriesDescription: url.searchParams.get('SeriesDescription') || undefined,
        SeriesNumber: url.searchParams.get('SeriesNumber') || undefined,
        limit: url.searchParams.has('limit') ? parseInt(url.searchParams.get('limit')!, 10) : undefined,
        offset: url.searchParams.has('offset') ? parseInt(url.searchParams.get('offset')!, 10) : undefined
    }
}
