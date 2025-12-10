// DICOMweb error response utilities

import { CONTENT_TYPES } from '../constants'

export enum DICOMwebErrorCode {
    NOT_FOUND = 'NOT_FOUND',
    INVALID_PARAMETER = 'INVALID_PARAMETER',
    UNSUPPORTED_MEDIA_TYPE = 'UNSUPPORTED_MEDIA_TYPE',
    PROCESSING_FAILURE = 'PROCESSING_FAILURE',
    CONFLICT = 'CONFLICT',
    BAD_REQUEST = 'BAD_REQUEST'
}

interface ErrorDetails {
    [key: string]: unknown
}

// Map error codes to HTTP status codes
function getStatusCode(errorCode: DICOMwebErrorCode): number {
    switch (errorCode) {
        case DICOMwebErrorCode.NOT_FOUND:
            return 404
        case DICOMwebErrorCode.INVALID_PARAMETER:
        case DICOMwebErrorCode.BAD_REQUEST:
            return 400
        case DICOMwebErrorCode.UNSUPPORTED_MEDIA_TYPE:
            return 415
        case DICOMwebErrorCode.CONFLICT:
            return 409
        case DICOMwebErrorCode.PROCESSING_FAILURE:
        default:
            return 503
    }
}

// Create a DICOMweb-compliant error response
export function createErrorResponse(errorCode: DICOMwebErrorCode, message: string, details?: ErrorDetails): Response {
    const body = {
        error: {
            code: errorCode,
            message,
            ...(details && { details })
        }
    }

    return Response.json(body, {
        status: getStatusCode(errorCode),
        headers: {
            'Content-Type': CONTENT_TYPES.DICOM_JSON
        }
    })
}

// Convenience functions for common errors
export function notFoundError(resourceType: 'study' | 'series' | 'instance', uid: string): Response {
    return createErrorResponse(DICOMwebErrorCode.NOT_FOUND, `${resourceType.charAt(0).toUpperCase() + resourceType.slice(1)} not found`, { [`${resourceType}UID`]: uid })
}

export function invalidParameterError(parameter: string, reason: string): Response {
    return createErrorResponse(DICOMwebErrorCode.INVALID_PARAMETER, `Invalid parameter: ${parameter}`, { parameter, reason })
}

export function unsupportedMediaTypeError(acceptHeader: string | null, supported: string[]): Response {
    return createErrorResponse(DICOMwebErrorCode.UNSUPPORTED_MEDIA_TYPE, 'Requested media type not supported', { requested: acceptHeader, supported })
}

export function processingFailureError(message: string): Response {
    return createErrorResponse(DICOMwebErrorCode.PROCESSING_FAILURE, message)
}

export function conflictError(message: string, details?: ErrorDetails): Response {
    return createErrorResponse(DICOMwebErrorCode.CONFLICT, message, details)
}

export function badRequestError(message: string): Response {
    return createErrorResponse(DICOMwebErrorCode.BAD_REQUEST, message)
}
