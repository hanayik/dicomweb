// TypeScript interfaces for NIfTI web routes

export interface NiftiStudyRecord {
    study_uid: string
    patient_id: string | null
    patient_name: string | null
    study_date: string | null
    study_description: string | null
    accession_number: string | null
    created_at: string
}

export interface NiftiSeriesRecord {
    series_uid: string
    study_uid: string
    modality: string | null
    series_number: number | null
    series_description: string | null
    dim_x: number
    dim_y: number
    dim_z: number
    dim_t: number | null
    pix_dim_x: number
    pix_dim_y: number
    pix_dim_z: number
    datatype: number
    is_compressed: number
    file_path: string
    original_filename: string | null
    created_at: string
}

export interface UploadMetadata {
    studyUID?: string
    seriesUID?: string
    patientId?: string
    patientName?: string
    studyDate?: string
    studyDescription?: string
    accessionNumber?: string
    modality?: string
    seriesNumber?: number
    seriesDescription?: string
}

export interface NiftiStudyJson {
    studyUID: string
    patientId: string | null
    patientName: string | null
    studyDate: string | null
    studyDescription: string | null
    accessionNumber: string | null
    seriesCount: number
    retrieveURL: string
}

export interface NiftiSeriesJson {
    seriesUID: string
    studyUID: string
    modality: string | null
    seriesNumber: number | null
    seriesDescription: string | null
    dimensions: {
        x: number
        y: number
        z: number
        t: number | null
    }
    voxelSize: {
        x: number
        y: number
        z: number
    }
    datatype: number
    datatypeName: string
    isCompressed: boolean
    originalFilename: string | null
    retrieveURL: string
}

export interface Viewport {
    width: number
    height: number
}
