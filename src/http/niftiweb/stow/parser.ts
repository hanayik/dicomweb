// Parser for NIfTI STOW requests (multipart/form-data)

import * as nifti from 'nifti-reader-js'
import { gunzipSync } from 'zlib'
import type { UploadMetadata } from '../types'
import type { NiftiHeader } from '../utils/nifti-reader'
import { readNiftiHeader } from '../utils/nifti-reader'

export interface ParsedNiftiUpload {
    metadata: UploadMetadata
    file: {
        data: ArrayBuffer
        filename: string
        isCompressed: boolean
    }
    header: NiftiHeader
}

// Parse a NIfTI file header from ArrayBuffer (without full file read)
function parseNiftiHeaderFromBuffer(buffer: ArrayBuffer, isCompressed: boolean): NiftiHeader {
    let arrayBuffer = buffer

    if (isCompressed) {
        const decompressed = gunzipSync(Buffer.from(buffer))
        arrayBuffer = decompressed.buffer.slice(decompressed.byteOffset, decompressed.byteOffset + decompressed.byteLength)
    }

    if (!nifti.isNIFTI(arrayBuffer)) {
        throw new Error('Not a valid NIfTI file')
    }

    const header = nifti.readHeader(arrayBuffer)
    if (!header) {
        throw new Error('Failed to read NIfTI header')
    }

    return {
        dims: header.dims,
        pixDims: header.pixDims,
        datatypeCode: header.datatypeCode
    }
}

// Parse multipart/form-data request
export async function parseNiftiUploadRequest(req: Request): Promise<ParsedNiftiUpload> {
    const formData = await req.formData()

    // Get metadata field
    const metadataField = formData.get('metadata')
    let metadata: UploadMetadata = {}

    if (metadataField) {
        if (typeof metadataField === 'string') {
            try {
                metadata = JSON.parse(metadataField)
            } catch {
                throw new Error('Invalid JSON in metadata field')
            }
        } else {
            throw new Error('Metadata field must be a string (JSON)')
        }
    }

    // Get file field
    const fileField = formData.get('file')
    if (!fileField || !(fileField instanceof File)) {
        throw new Error('No file provided')
    }

    const filename = fileField.name
    const isCompressed = filename.endsWith('.gz')

    // Validate file extension
    if (!filename.endsWith('.nii') && !filename.endsWith('.nii.gz')) {
        throw new Error('File must be a NIfTI file (.nii or .nii.gz)')
    }

    const data = await fileField.arrayBuffer()

    // Parse header to extract dimensions
    const header = parseNiftiHeaderFromBuffer(data, isCompressed)

    return {
        metadata,
        file: {
            data,
            filename,
            isCompressed
        },
        header
    }
}
