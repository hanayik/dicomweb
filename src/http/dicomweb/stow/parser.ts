// STOW-RS request parsing utilities

import dcmjs from 'dcmjs'
import type { MultipartPart } from '../types'
import { parseMultipartRequest } from '../utils/multipart'

const { DicomMessage } = dcmjs.data

export interface ParsedDicomInstance {
    studyInstanceUID: string
    seriesInstanceUID: string
    sopInstanceUID: string
    sopClassUID: string
    patientId?: string
    patientName?: string
    studyDate?: string
    studyTime?: string
    studyDescription?: string
    accessionNumber?: string
    modality?: string
    seriesNumber?: number
    seriesDescription?: string
    instanceNumber?: number
    transferSyntaxUID?: string
    data: ArrayBuffer
}

// Extract string value from DICOM dataset
function getString(dataset: any, tag: string): string | undefined {
    const element = dataset[tag]
    if (!element || !element.Value || element.Value.length === 0) {
        return undefined
    }
    const value = element.Value[0]
    if (typeof value === 'string') {
        return value
    }
    if (typeof value === 'object' && value.Alphabetic) {
        return value.Alphabetic
    }
    return String(value)
}

// Extract number value from DICOM dataset
function getNumber(dataset: any, tag: string): number | undefined {
    const element = dataset[tag]
    if (!element || !element.Value || element.Value.length === 0) {
        return undefined
    }
    const value = element.Value[0]
    if (typeof value === 'number') {
        return value
    }
    const num = Number(value)
    return isNaN(num) ? undefined : num
}

// Parse a DICOM instance from ArrayBuffer
export function parseDicomInstance(data: ArrayBuffer): ParsedDicomInstance {
    const dicomData = DicomMessage.readFile(data)
    const dataset = dicomData.dict
    const meta = dicomData.meta

    // Required UIDs
    const studyInstanceUID = getString(dataset, '0020000D')
    const seriesInstanceUID = getString(dataset, '0020000E')
    const sopInstanceUID = getString(dataset, '00080018')
    const sopClassUID = getString(dataset, '00080016') || getString(meta, '00020002')

    if (!studyInstanceUID || !seriesInstanceUID || !sopInstanceUID || !sopClassUID) {
        throw new Error('Missing required DICOM UIDs')
    }

    return {
        studyInstanceUID,
        seriesInstanceUID,
        sopInstanceUID,
        sopClassUID,
        patientId: getString(dataset, '00100020'),
        patientName: getString(dataset, '00100010'),
        studyDate: getString(dataset, '00080020'),
        studyTime: getString(dataset, '00080030'),
        studyDescription: getString(dataset, '00081030'),
        accessionNumber: getString(dataset, '00080050'),
        modality: getString(dataset, '00080060'),
        seriesNumber: getNumber(dataset, '00200011'),
        seriesDescription: getString(dataset, '0008103E'),
        instanceNumber: getNumber(dataset, '00200013'),
        transferSyntaxUID: getString(meta, '00020010'),
        data
    }
}

// Parse STOW-RS multipart request
export async function parseStowRequest(request: Request): Promise<ParsedDicomInstance[]> {
    const parts = await parseMultipartRequest(request)

    const instances: ParsedDicomInstance[] = []

    for (const part of parts) {
        const contentType = part.headers['content-type']?.toLowerCase() || ''

        // Only process DICOM parts
        if (!contentType.includes('application/dicom')) {
            continue
        }

        try {
            const instance = parseDicomInstance(part.data)
            instances.push(instance)
        } catch (error) {
            console.error('Failed to parse DICOM instance:', error)
            // Continue processing other instances
        }
    }

    return instances
}

// Validate that instance belongs to expected study (for /studies/{studyUID} endpoint)
export function validateStudyUID(instance: ParsedDicomInstance, expectedStudyUID: string): boolean {
    return instance.studyInstanceUID === expectedStudyUID
}
