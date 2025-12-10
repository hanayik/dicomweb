// WADO-RS metadata retrieval

import dcmjs from 'dcmjs'
import type { DicomJsonDataset, DicomJsonElement } from '../types'

const { DicomMessage } = dcmjs.data

// Parse DICOM file and extract full metadata as DICOM JSON
export async function extractMetadata(filePath: string): Promise<DicomJsonDataset> {
    const fileBuffer = await Bun.file(filePath).arrayBuffer()

    // Parse DICOM using dcmjs
    const dicomData = DicomMessage.readFile(fileBuffer)
    const dataset = dicomData.dict

    // Convert dcmjs format to DICOM JSON Model
    return convertToJsonModel(dataset)
}

// Convert dcmjs internal format to DICOM JSON Model
function convertToJsonModel(dataset: Record<string, any>): DicomJsonDataset {
    const result: DicomJsonDataset = {}

    for (const [tag, element] of Object.entries(dataset)) {
        // Skip private tags if needed (tags with odd group number)
        // const group = parseInt(tag.substring(0, 4), 16);
        // if (group % 2 !== 0) continue;

        const jsonElement = convertElement(element)
        if (jsonElement) {
            result[tag] = jsonElement
        }
    }

    return result
}

// Convert a single element to DICOM JSON format
function convertElement(element: any): DicomJsonElement | null {
    if (!element || typeof element !== 'object') {
        return null
    }

    const vr = element.vr
    if (!vr) {
        return null
    }

    const result: DicomJsonElement = { vr }

    // Handle different element types
    if (element.Value !== undefined && element.Value !== null) {
        if (Array.isArray(element.Value)) {
            if (element.Value.length > 0) {
                // Handle sequences
                if (vr === 'SQ') {
                    result.Value = element.Value.map((item: any) => {
                        if (typeof item === 'object' && item !== null) {
                            return convertToJsonModel(item)
                        }
                        return item
                    })
                } else if (vr === 'PN') {
                    // PersonName
                    result.Value = element.Value.map((name: any) => {
                        if (typeof name === 'object' && name !== null) {
                            return name
                        }
                        if (typeof name === 'string') {
                            return { Alphabetic: name }
                        }
                        return name
                    })
                } else {
                    result.Value = element.Value
                }
            }
        } else {
            result.Value = [element.Value]
        }
    }

    // Handle bulk data
    if (element.BulkDataURI) {
        result.BulkDataURI = element.BulkDataURI
    }

    // Handle inline binary
    if (element.InlineBinary) {
        result.InlineBinary = element.InlineBinary
    }

    return result
}

// Extract metadata for multiple instances
export async function extractMultipleMetadata(filePaths: string[]): Promise<DicomJsonDataset[]> {
    const results: DicomJsonDataset[] = []

    for (const filePath of filePaths) {
        try {
            const metadata = await extractMetadata(filePath)
            results.push(metadata)
        } catch (error) {
            console.error(`Failed to extract metadata from ${filePath}:`, error)
            // Skip failed files but continue with others
        }
    }

    return results
}
