// HTTP content negotiation utilities for DICOMweb

import { CONTENT_TYPES } from '../constants'
import type { WadoContentType } from '../types'

interface AcceptItem {
    type: string
    quality: number
    params: Record<string, string>
}

// Parse Accept header into structured items
function parseAcceptHeader(accept: string | null): AcceptItem[] {
    if (!accept) {
        return []
    }

    const items: AcceptItem[] = []

    for (const part of accept.split(',')) {
        const [typeWithParams, ...rest] = part.trim().split(';')
        const type = typeWithParams.trim().toLowerCase()

        let quality = 1.0
        const params: Record<string, string> = {}

        for (const param of rest) {
            const [key, value] = param.trim().split('=')
            if (key === 'q') {
                quality = parseFloat(value) || 1.0
            } else if (key && value) {
                params[key.trim()] = value.trim().replace(/^"|"$/g, '')
            }
        }

        items.push({ type, quality, params })
    }

    // Sort by quality (descending)
    items.sort((a, b) => b.quality - a.quality)

    return items
}

// Check if a type matches an Accept item (handles wildcards)
function typeMatches(acceptType: string, contentType: string): boolean {
    if (acceptType === '*/*') return true

    const [acceptMain, acceptSub] = acceptType.split('/')
    const [contentMain, contentSub] = contentType.split('/')

    if (acceptMain === '*') return true
    if (acceptMain !== contentMain) return false
    if (acceptSub === '*') return true
    if (acceptSub !== contentSub) return false

    return true
}

// Negotiate the best content type for WADO-RS
export function negotiateWadoContentType(acceptHeader: string | null, supportedTypes: WadoContentType[]): WadoContentType | null {
    // Default to DICOM if no Accept header
    if (!acceptHeader) {
        const defaultType = 'multipart/related; type="application/dicom"' as WadoContentType
        if (supportedTypes.includes(defaultType)) {
            return defaultType
        }
        return supportedTypes[0] || null
    }

    const acceptItems = parseAcceptHeader(acceptHeader)

    for (const item of acceptItems) {
        // Check for multipart with type parameter
        if (item.type === 'multipart/related') {
            const typeParam = item.params.type?.toLowerCase()
            if (typeParam === 'application/dicom') {
                const match = 'multipart/related; type="application/dicom"' as WadoContentType
                if (supportedTypes.includes(match)) {
                    return match
                }
            } else if (typeParam === 'application/dicom+json') {
                const match = 'multipart/related; type="application/dicom+json"' as WadoContentType
                if (supportedTypes.includes(match)) {
                    return match
                }
            }
        }

        // Check for direct matches
        for (const supported of supportedTypes) {
            // Extract base type for comparison
            const baseType = supported.split(';')[0].trim().toLowerCase()
            if (typeMatches(item.type, baseType)) {
                return supported
            }
        }
    }

    return null
}

// Check if rendered output is requested
export function isRenderedRequest(acceptHeader: string | null): boolean {
    if (!acceptHeader) return false

    const acceptItems = parseAcceptHeader(acceptHeader)

    for (const item of acceptItems) {
        if (item.type === 'image/jpeg' || item.type === 'image/png') {
            return true
        }
    }

    return false
}

// Get the preferred image format from Accept header
export function getPreferredImageFormat(acceptHeader: string | null): 'image/jpeg' | 'image/png' | null {
    if (!acceptHeader) return null

    const acceptItems = parseAcceptHeader(acceptHeader)

    for (const item of acceptItems) {
        if (item.type === 'image/jpeg') {
            return 'image/jpeg'
        }
        if (item.type === 'image/png') {
            return 'image/png'
        }
    }

    return null
}

// Determine content type for QIDO response
export function negotiateQidoContentType(acceptHeader: string | null): 'application/dicom+json' | null {
    if (!acceptHeader) {
        return 'application/dicom+json'
    }

    const acceptItems = parseAcceptHeader(acceptHeader)

    for (const item of acceptItems) {
        if (item.type === 'application/dicom+json' || item.type === 'application/json' || item.type === '*/*') {
            return 'application/dicom+json'
        }
    }

    return null
}

// Supported types for different WADO operations
export const WADO_INSTANCE_TYPES: WadoContentType[] = ['multipart/related; type="application/dicom"', 'application/dicom+json', 'image/jpeg', 'image/png']

export const WADO_METADATA_TYPES: WadoContentType[] = ['application/dicom+json', 'multipart/related; type="application/dicom+json"']

export const WADO_BULK_TYPES: WadoContentType[] = ['multipart/related; type="application/dicom"']
