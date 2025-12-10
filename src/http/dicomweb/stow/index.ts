// STOW-RS route handlers

import { mkdir } from 'fs/promises'
import { join } from 'path'
import { STORAGE_PATH } from '../../../config'
import { db, preparedStatements } from '../../../db'
import { CONTENT_TYPES, FAILURE_REASONS } from '../constants'
import { getBaseUrl } from '../index'
import { createStowResponseDataset } from '../utils/dicom-json'
import { badRequestError, conflictError, processingFailureError } from '../utils/errors'
import { type ParsedDicomInstance, parseStowRequest, validateStudyUID } from './parser'

interface StowResult {
    success: Array<{
        sopClassUID: string
        sopInstanceUID: string
        retrieveURL: string
    }>
    failed: Array<{
        sopClassUID: string
        sopInstanceUID: string
        failureReason: number
    }>
    studyInstanceUID?: string
}

// Store a single DICOM instance
async function storeInstance(instance: ParsedDicomInstance, baseUrl: string): Promise<{ success: boolean; error?: string }> {
    // Check for duplicate
    const existing = db.query('SELECT 1 FROM instances WHERE sop_instance_uid = ?').get(instance.sopInstanceUID)
    if (existing) {
        return { success: false, error: 'duplicate' }
    }

    // Create directory structure
    const studyDir = join(STORAGE_PATH, instance.studyInstanceUID)
    const seriesDir = join(studyDir, instance.seriesInstanceUID)

    try {
        await mkdir(seriesDir, { recursive: true })
    } catch (error) {
        console.error('Failed to create directory:', error)
        return { success: false, error: 'storage' }
    }

    // Save file
    const filePath = join(seriesDir, `${instance.sopInstanceUID}.dcm`)

    try {
        await Bun.write(filePath, instance.data)
    } catch (error) {
        console.error('Failed to write file:', error)
        return { success: false, error: 'storage' }
    }

    // Insert into database
    try {
        preparedStatements.insertDicomMetadata({
            studyUid: instance.studyInstanceUID,
            seriesUid: instance.seriesInstanceUID,
            sopUid: instance.sopInstanceUID,
            sopClassUid: instance.sopClassUID,
            patientId: instance.patientId,
            patientName: instance.patientName,
            studyDate: instance.studyDate,
            studyTime: instance.studyTime,
            studyDesc: instance.studyDescription,
            accession: instance.accessionNumber,
            modality: instance.modality,
            seriesNum: instance.seriesNumber,
            seriesDesc: instance.seriesDescription,
            instanceNum: instance.instanceNumber,
            transferSyntaxUid: instance.transferSyntaxUID,
            filePath
        })
    } catch (error) {
        console.error('Failed to insert into database:', error)
        // Try to clean up the file
        try {
            await Bun.file(filePath).delete()
        } catch {}
        return { success: false, error: 'database' }
    }

    return { success: true }
}

// Process STOW request and store instances
async function processStowRequest(instances: ParsedDicomInstance[], baseUrl: string, expectedStudyUID?: string): Promise<StowResult> {
    const result: StowResult = {
        success: [],
        failed: []
    }

    for (const instance of instances) {
        // Validate study UID if specified
        if (expectedStudyUID && !validateStudyUID(instance, expectedStudyUID)) {
            result.failed.push({
                sopClassUID: instance.sopClassUID,
                sopInstanceUID: instance.sopInstanceUID,
                failureReason: FAILURE_REASONS.INVALID_ATTRIBUTE_VALUE
            })
            continue
        }

        const storeResult = await storeInstance(instance, baseUrl)

        if (storeResult.success) {
            const retrieveURL = `${baseUrl}/studies/${instance.studyInstanceUID}/series/${instance.seriesInstanceUID}/instances/${instance.sopInstanceUID}`
            result.success.push({
                sopClassUID: instance.sopClassUID,
                sopInstanceUID: instance.sopInstanceUID,
                retrieveURL
            })

            // Track study UID for response
            if (!result.studyInstanceUID) {
                result.studyInstanceUID = instance.studyInstanceUID
            }
        } else {
            let failureReason = FAILURE_REASONS.PROCESSING_FAILURE
            if (storeResult.error === 'duplicate') {
                failureReason = FAILURE_REASONS.DUPLICATE_SOP_INSTANCE
            }

            result.failed.push({
                sopClassUID: instance.sopClassUID,
                sopInstanceUID: instance.sopInstanceUID,
                failureReason
            })
        }
    }

    return result
}

// STOW-RS: Store instances (POST /dicomweb/studies)
export async function storeInstances(req: Request): Promise<Response> {
    const baseUrl = getBaseUrl(req)

    // Validate content type
    const contentType = req.headers.get('Content-Type')
    if (!contentType || !contentType.includes('multipart/related')) {
        return badRequestError('Content-Type must be multipart/related with type=application/dicom')
    }

    // Parse request
    let instances: ParsedDicomInstance[]
    try {
        instances = await parseStowRequest(req)
    } catch (error) {
        console.error('Failed to parse STOW request:', error)
        return badRequestError('Failed to parse multipart request')
    }

    if (instances.length === 0) {
        return badRequestError('No valid DICOM instances in request')
    }

    // Process and store instances
    const result = await processStowRequest(instances, baseUrl)

    // Build response
    const studyRetrieveURL = result.studyInstanceUID ? `${baseUrl}/studies/${result.studyInstanceUID}` : baseUrl

    const responseDataset = createStowResponseDataset(studyRetrieveURL, result.success, result.failed)

    // Determine status code
    let status = 200
    if (result.failed.length > 0 && result.success.length > 0) {
        status = 202 // Partial success
    } else if (result.failed.length > 0 && result.success.length === 0) {
        status = 409 // All failed
    }

    return Response.json(responseDataset, {
        status,
        headers: { 'Content-Type': CONTENT_TYPES.DICOM_JSON }
    })
}

// STOW-RS: Store instances to specific study (POST /dicomweb/studies/{studyUID})
export async function storeInstancesToStudy(req: Request & { params: { studyUID: string } }): Promise<Response> {
    const { studyUID } = req.params
    const baseUrl = getBaseUrl(req)

    // Validate content type
    const contentType = req.headers.get('Content-Type')
    if (!contentType || !contentType.includes('multipart/related')) {
        return badRequestError('Content-Type must be multipart/related with type=application/dicom')
    }

    // Parse request
    let instances: ParsedDicomInstance[]
    try {
        instances = await parseStowRequest(req)
    } catch (error) {
        console.error('Failed to parse STOW request:', error)
        return badRequestError('Failed to parse multipart request')
    }

    if (instances.length === 0) {
        return badRequestError('No valid DICOM instances in request')
    }

    // Process and store instances (with study UID validation)
    const result = await processStowRequest(instances, baseUrl, studyUID)

    // Build response
    const studyRetrieveURL = `${baseUrl}/studies/${studyUID}`

    const responseDataset = createStowResponseDataset(studyRetrieveURL, result.success, result.failed)

    // Determine status code
    let status = 200
    if (result.failed.length > 0 && result.success.length > 0) {
        status = 202 // Partial success
    } else if (result.failed.length > 0 && result.success.length === 0) {
        status = 409 // All failed
    }

    return Response.json(responseDataset, {
        status,
        headers: { 'Content-Type': CONTENT_TYPES.DICOM_JSON }
    })
}

// Export STOW handlers
export const stowRoutes = {
    storeInstances,
    storeInstancesToStudy
}
