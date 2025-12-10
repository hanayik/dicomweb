// Multipart MIME utilities for DICOMweb

import { CONTENT_TYPES } from '../constants'
import type { MultipartPart } from '../types'

// Generate a unique boundary string
export function generateBoundary(): string {
    return `----DICOMwebBoundary${Date.now()}${Math.random().toString(36).slice(2)}`
}

// Extract boundary from Content-Type header
export function extractBoundary(contentType: string): string | null {
    const match = contentType.match(/boundary=([^;]+)/i)
    if (match) {
        // Remove quotes if present
        return match[1].replace(/^["']|["']$/g, '')
    }
    return null
}

// Build multipart/related response for DICOM files
export async function createMultipartDicomResponse(
    files: Array<{ path: string; sopInstanceUID: string; studyUID: string; seriesUID: string }>,
    baseUrl: string
): Promise<{ body: Uint8Array; boundary: string; contentType: string }> {
    const boundary = generateBoundary()
    const parts: Uint8Array[] = []
    const encoder = new TextEncoder()

    for (const file of files) {
        const fileData = await Bun.file(file.path).arrayBuffer()
        const contentLocation = `${baseUrl}/studies/${file.studyUID}/series/${file.seriesUID}/instances/${file.sopInstanceUID}`

        // Part header
        const header = [`--${boundary}`, `Content-Type: ${CONTENT_TYPES.DICOM}`, `Content-Location: ${contentLocation}`, '', ''].join('\r\n')

        parts.push(encoder.encode(header))
        parts.push(new Uint8Array(fileData))
        parts.push(encoder.encode('\r\n'))
    }

    // Final boundary
    parts.push(encoder.encode(`--${boundary}--\r\n`))

    // Concatenate all parts
    const totalLength = parts.reduce((sum, part) => sum + part.length, 0)
    const body = new Uint8Array(totalLength)
    let offset = 0
    for (const part of parts) {
        body.set(part, offset)
        offset += part.length
    }

    return {
        body,
        boundary,
        contentType: `multipart/related; type="${CONTENT_TYPES.DICOM}"; boundary=${boundary}`
    }
}

// Build multipart/related response for JSON metadata
export function createMultipartJsonResponse(
    datasets: object[],
    baseUrl: string,
    uids: Array<{ studyUID: string; seriesUID: string; sopInstanceUID: string }>
): { body: string; boundary: string; contentType: string } {
    const boundary = generateBoundary()
    const parts: string[] = []

    for (let i = 0; i < datasets.length; i++) {
        const dataset = datasets[i]
        const uid = uids[i]
        const contentLocation = `${baseUrl}/studies/${uid.studyUID}/series/${uid.seriesUID}/instances/${uid.sopInstanceUID}/metadata`

        parts.push(`--${boundary}`)
        parts.push(`Content-Type: ${CONTENT_TYPES.DICOM_JSON}`)
        parts.push(`Content-Location: ${contentLocation}`)
        parts.push('')
        parts.push(JSON.stringify(dataset))
    }

    parts.push(`--${boundary}--`)

    return {
        body: parts.join('\r\n'),
        boundary,
        contentType: `multipart/related; type="${CONTENT_TYPES.DICOM_JSON}"; boundary=${boundary}`
    }
}

// Parse multipart/related request body (for STOW-RS)
export async function parseMultipartRequest(request: Request): Promise<MultipartPart[]> {
    const contentType = request.headers.get('Content-Type')
    if (!contentType) {
        throw new Error('Missing Content-Type header')
    }

    const boundary = extractBoundary(contentType)
    if (!boundary) {
        throw new Error('Missing boundary in Content-Type header')
    }

    const body = await request.arrayBuffer()
    const bodyBytes = new Uint8Array(body)

    return parseMultipartBody(bodyBytes, boundary)
}

// Parse multipart body into parts
function parseMultipartBody(body: Uint8Array, boundary: string): MultipartPart[] {
    const parts: MultipartPart[] = []
    const encoder = new TextEncoder()
    const decoder = new TextDecoder()

    const boundaryBytes = encoder.encode(`--${boundary}`)
    const endBoundaryBytes = encoder.encode(`--${boundary}--`)

    // Find all boundary positions
    const positions: number[] = []
    for (let i = 0; i <= body.length - boundaryBytes.length; i++) {
        let match = true
        for (let j = 0; j < boundaryBytes.length; j++) {
            if (body[i + j] !== boundaryBytes[j]) {
                match = false
                break
            }
        }
        if (match) {
            positions.push(i)
        }
    }

    // Parse each part
    for (let i = 0; i < positions.length - 1; i++) {
        const start = positions[i] + boundaryBytes.length
        const end = positions[i + 1]

        // Skip CRLF after boundary
        let partStart = start
        while (partStart < end && (body[partStart] === 13 || body[partStart] === 10)) {
            partStart++
        }

        // Find header/body separator (double CRLF)
        let headerEnd = partStart
        for (let j = partStart; j < end - 3; j++) {
            if (body[j] === 13 && body[j + 1] === 10 && body[j + 2] === 13 && body[j + 3] === 10) {
                headerEnd = j
                break
            }
        }

        // Parse headers
        const headerSection = decoder.decode(body.slice(partStart, headerEnd))
        const headers: Record<string, string> = {}
        for (const line of headerSection.split(/\r?\n/)) {
            const colonIndex = line.indexOf(':')
            if (colonIndex > 0) {
                const name = line.slice(0, colonIndex).trim().toLowerCase()
                const value = line.slice(colonIndex + 1).trim()
                headers[name] = value
            }
        }

        // Extract body (skip header separator)
        const bodyStart = headerEnd + 4
        let bodyEnd = end

        // Remove trailing CRLF before next boundary
        while (bodyEnd > bodyStart && (body[bodyEnd - 1] === 13 || body[bodyEnd - 1] === 10)) {
            bodyEnd--
        }

        const partData = body.slice(bodyStart, bodyEnd)

        parts.push({
            headers,
            data: partData.buffer.slice(partData.byteOffset, partData.byteOffset + partData.byteLength)
        })
    }

    return parts
}
