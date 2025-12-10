// NIfTI STOW route handlers

import { mkdir } from 'fs/promises'
import { join } from 'path'
import { NIFTI_STORAGE_PATH } from '../../../config'
import { db, niftiPreparedStatements } from '../../../db'
import { CONTENT_TYPE_JSON, DEFAULT_MODALITY } from '../constants'
import { getBaseUrl } from '../index'
import { duplicateSeriesError, invalidNiftiError, missingFileError, processingError } from '../utils/errors'
import { generateSeriesUID, generateStudyUID } from '../utils/uid-generator'
import { type ParsedNiftiUpload, parseNiftiUploadRequest } from './parser'

interface StoreResult {
    success: boolean
    studyUID: string
    seriesUID: string
    retrieveURL: string
    error?: string
}

// Store a NIfTI file
async function storeNiftiFile(parsed: ParsedNiftiUpload, baseUrl: string, expectedStudyUID?: string): Promise<StoreResult> {
    // Generate or use provided UIDs
    const studyUID = expectedStudyUID || parsed.metadata.studyUID || generateStudyUID()
    const seriesUID = parsed.metadata.seriesUID || generateSeriesUID()

    // Check for duplicate series
    const existing = db.query('SELECT 1 FROM nifti_series WHERE series_uid = ?').get(seriesUID)
    if (existing) {
        return {
            success: false,
            studyUID,
            seriesUID,
            retrieveURL: '',
            error: 'duplicate'
        }
    }

    // Create directory structure
    const studyDir = join(NIFTI_STORAGE_PATH, studyUID)

    try {
        await mkdir(studyDir, { recursive: true })
    } catch (error) {
        console.error('Failed to create directory:', error)
        return {
            success: false,
            studyUID,
            seriesUID,
            retrieveURL: '',
            error: 'storage'
        }
    }

    // Determine file extension
    const extension = parsed.file.isCompressed ? '.nii.gz' : '.nii'
    const filePath = join(studyDir, `${seriesUID}${extension}`)

    // Save file
    try {
        await Bun.write(filePath, parsed.file.data)
    } catch (error) {
        console.error('Failed to write file:', error)
        return {
            success: false,
            studyUID,
            seriesUID,
            retrieveURL: '',
            error: 'storage'
        }
    }

    // Insert into database
    try {
        const dims = parsed.header.dims
        const pixDims = parsed.header.pixDims

        niftiPreparedStatements.insertNiftiMetadata({
            studyUid: studyUID,
            seriesUid: seriesUID,
            patientId: parsed.metadata.patientId,
            patientName: parsed.metadata.patientName,
            studyDate: parsed.metadata.studyDate,
            studyDescription: parsed.metadata.studyDescription,
            accessionNumber: parsed.metadata.accessionNumber,
            modality: parsed.metadata.modality || DEFAULT_MODALITY,
            seriesNumber: parsed.metadata.seriesNumber,
            seriesDescription: parsed.metadata.seriesDescription,
            dimX: dims[1] || 0,
            dimY: dims[2] || 0,
            dimZ: dims[3] || 0,
            dimT: dims[4] || undefined,
            pixDimX: pixDims[1] || 1,
            pixDimY: pixDims[2] || 1,
            pixDimZ: pixDims[3] || 1,
            datatype: parsed.header.datatypeCode,
            isCompressed: parsed.file.isCompressed,
            filePath,
            originalFilename: parsed.file.filename
        })
    } catch (error) {
        console.error('Failed to insert into database:', error)
        // Try to clean up the file
        try {
            await Bun.file(filePath).delete()
        } catch {}
        return {
            success: false,
            studyUID,
            seriesUID,
            retrieveURL: '',
            error: 'database'
        }
    }

    const retrieveURL = `${baseUrl}/studies/${studyUID}/series/${seriesUID}`

    return {
        success: true,
        studyUID,
        seriesUID,
        retrieveURL
    }
}

// STOW: Store NIfTI file (POST /niftiweb/studies)
export async function storeNifti(req: Request): Promise<Response> {
    const baseUrl = getBaseUrl(req)

    // Validate content type
    const contentType = req.headers.get('Content-Type')
    if (!contentType || !contentType.includes('multipart/form-data')) {
        return Response.json(
            {
                error: {
                    code: 'BAD_REQUEST',
                    message: 'Content-Type must be multipart/form-data'
                }
            },
            { status: 400, headers: { 'Content-Type': CONTENT_TYPE_JSON } }
        )
    }

    // Parse request
    let parsed: ParsedNiftiUpload
    try {
        parsed = await parseNiftiUploadRequest(req)
    } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error'
        if (message === 'No file provided') {
            return missingFileError()
        }
        return invalidNiftiError(message)
    }

    // Store the file
    const result = await storeNiftiFile(parsed, baseUrl)

    if (!result.success) {
        if (result.error === 'duplicate') {
            return duplicateSeriesError(result.seriesUID)
        }
        return processingError(result.error || 'Unknown error')
    }

    return Response.json(
        {
            status: 'success',
            studyUID: result.studyUID,
            seriesUID: result.seriesUID,
            retrieveURL: result.retrieveURL
        },
        { status: 200, headers: { 'Content-Type': CONTENT_TYPE_JSON } }
    )
}

// STOW: Store NIfTI file to specific study (POST /niftiweb/studies/{studyUID})
export async function storeNiftiToStudy(req: Request & { params: { studyUID: string } }): Promise<Response> {
    const { studyUID } = req.params
    const baseUrl = getBaseUrl(req)

    // Validate content type
    const contentType = req.headers.get('Content-Type')
    if (!contentType || !contentType.includes('multipart/form-data')) {
        return Response.json(
            {
                error: {
                    code: 'BAD_REQUEST',
                    message: 'Content-Type must be multipart/form-data'
                }
            },
            { status: 400, headers: { 'Content-Type': CONTENT_TYPE_JSON } }
        )
    }

    // Parse request
    let parsed: ParsedNiftiUpload
    try {
        parsed = await parseNiftiUploadRequest(req)
    } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error'
        if (message === 'No file provided') {
            return missingFileError()
        }
        return invalidNiftiError(message)
    }

    // Store the file (with study UID constraint)
    const result = await storeNiftiFile(parsed, baseUrl, studyUID)

    if (!result.success) {
        if (result.error === 'duplicate') {
            return duplicateSeriesError(result.seriesUID)
        }
        return processingError(result.error || 'Unknown error')
    }

    return Response.json(
        {
            status: 'success',
            studyUID: result.studyUID,
            seriesUID: result.seriesUID,
            retrieveURL: result.retrieveURL
        },
        { status: 200, headers: { 'Content-Type': CONTENT_TYPE_JSON } }
    )
}

// Export STOW handlers
export const stowRoutes = {
    storeNifti,
    storeNiftiToStudy
}
