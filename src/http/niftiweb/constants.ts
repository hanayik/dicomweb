// Constants for NIfTI web routes

export const DEFAULT_THUMBNAIL_SIZE = 256
export const DEFAULT_JPEG_QUALITY = 90
export const DEFAULT_MODALITY = 'NI' // NIfTI modality code

// Pagination defaults
export const DEFAULT_LIMIT = 100
export const MAX_LIMIT = 1000

// Content types
export const CONTENT_TYPE_JSON = 'application/json'
export const CONTENT_TYPE_NIFTI = 'application/octet-stream'
export const CONTENT_TYPE_JPEG = 'image/jpeg'
export const CONTENT_TYPE_PNG = 'image/png'

// NIfTI datatype codes (from nifti-reader-js)
export const NIFTI_DATATYPES = {
    UINT8: 2,
    INT16: 4,
    INT32: 8,
    FLOAT32: 16,
    FLOAT64: 64,
    RGB24: 128,
    INT8: 256,
    UINT16: 512,
    UINT32: 768
} as const
