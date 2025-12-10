// DICOMweb TypeScript type definitions

// DICOM JSON Model element
export interface DicomJsonElement {
    vr: string
    Value?: (string | number | DicomJsonPersonName | DicomJsonDataset | null)[]
    BulkDataURI?: string
    InlineBinary?: string
}

// DICOM JSON dataset (keyed by hex tag)
export interface DicomJsonDataset {
    [tag: string]: DicomJsonElement
}

// PersonName in DICOM JSON format
export interface DicomJsonPersonName {
    Alphabetic?: string
    Ideographic?: string
    Phonetic?: string
}

// Database record types
export interface StudyRecord {
    study_instance_uid: string
    patient_id: string | null
    patient_name: string | null
    study_date: string | null
    study_time: string | null
    study_description: string | null
    accession_number: string | null
    created_at: string
    series_count?: number
    instance_count?: number
    modalities_in_study?: string
}

export interface SeriesRecord {
    series_instance_uid: string
    study_instance_uid: string
    modality: string | null
    series_number: number | null
    series_description: string | null
    created_at: string
    instance_count?: number
}

export interface InstanceRecord {
    sop_instance_uid: string
    series_instance_uid: string
    study_instance_uid: string
    sop_class_uid: string | null
    instance_number: number | null
    transfer_syntax_uid: string | null
    file_path: string
    created_at: string
}

// QIDO query parameters
export interface QidoQueryParams {
    PatientID?: string
    PatientName?: string
    StudyDate?: string
    StudyDescription?: string
    AccessionNumber?: string
    Modality?: string
    SeriesDescription?: string
    SeriesNumber?: string
    SOPClassUID?: string
    limit?: number
    offset?: number
    includefield?: string[]
    fuzzymatching?: boolean
}

// STOW response types
export interface StowInstanceResult {
    sopClassUID: string
    sopInstanceUID: string
    retrieveURL?: string
    failureReason?: number
}

// Rendered image options
export interface RenderOptions {
    windowCenter?: number
    windowWidth?: number
    frame?: number
    quality?: number
    format: 'image/jpeg' | 'image/png'
}

// Content negotiation types
export type WadoContentType =
    | 'multipart/related; type="application/dicom"'
    | 'multipart/related; type="application/dicom+json"'
    | 'application/dicom+json'
    | 'image/jpeg'
    | 'image/png'

// Parsed multipart part
export interface MultipartPart {
    headers: Record<string, string>
    data: ArrayBuffer
}
